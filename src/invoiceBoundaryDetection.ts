import {
  compareQrEvidenceWithOcr,
  normalizeQrDateToIso,
  type DecodedQrCandidate,
  type PageQrEvidence,
  type QrOcrComparisonResult,
  type QrOcrPrintedFields,
} from './einvoiceQrEvidence';
import type {
  MultipageDocumentProcessingResult,
  PageExtractionSource,
  PdfPageProcessingStatus,
} from './multipagePdfProcessor';
import type { ReconstructedRowProvenance } from './lineItemReconciliation';

/**
 * Day 6 — Multi-Invoice PDF Boundary Detection & Draft Grouping Module
 *
 * Operates strictly on Day 5 page-processing output and optional transient QR evidence.
 * - Produces draft invoice groups ONLY (never auto-saves, auto-approves, or posts vouchers).
 * - Preserves original source file identity, original 1-based PDF page numbers,
 *   verbatim page-level OCR text, and page-level line-item provenance.
 * - Never discards blank/unreadable pages or invents invoice boundaries on ambiguity.
 * - Never attempts risky automatic page cropping or image segmentation when
 *   multiple invoices appear on a single page; returns Needs Review instead.
 */

export type BoundaryDecisionType =
  | 'single_invoice'
  | 'new_invoice_start'
  | 'continuation'
  | 'ambiguous_needs_review'
  | 'multiple_invoices_on_page_needs_review';

export type BoundaryConfidenceCategory = 'high' | 'medium' | 'low' | 'ambiguous';

export interface PageInvoiceHeaderFields {
  supplierName?: string;
  supplierGstin?: string;
  buyerName?: string;
  buyerGstin?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  documentType?: string;
  irn?: string;
  grandTotal?: number;
  hsnCodes?: string[];
}

export interface PageLineItemProvenanceRef {
  pageNumber: number;
  rowIndex?: number;
  itemName: string;
  hsnSac?: string;
  taxableValue?: number;
  lineTotal?: number;
  rawLines?: string[];
}

export interface InvoiceBoundaryPageInput {
  pageNumber: number;
  rawText: string;
  pageStatus?: PdfPageProcessingStatus;
  extractionSource?: PageExtractionSource;
  headerFields?: PageInvoiceHeaderFields;
  qrEvidence?: PageQrEvidence;
  lineItemProvenance?: PageLineItemProvenanceRef[];
}

export interface InvoiceBoundaryDetectionInput {
  sourceFileName: string;
  sourceFileId?: string;
  pages: InvoiceBoundaryPageInput[];
}

export interface PageOfTotalIndicator {
  current: number;
  total: number;
  rawMatch: string;
}

export interface SamePageMultipleInvoiceDetection {
  detected: boolean;
  pageNumber: number;
  distinctInvoiceNumbers: string[];
  distinctIrns: string[];
  distinctHeadingCount: number;
  distinctIrpQrCount: number;
  reasons: string[];
}

export interface ExtractedPageBoundarySignals {
  pageNumber: number;
  isBlankOrUnreadable: boolean;
  meaningfulCharCount: number;
  supplierName?: string;
  supplierGstin?: string;
  buyerName?: string;
  buyerGstin?: string;
  invoiceNumber?: string;
  invoiceNumbersFound: string[];
  invoiceDateRaw?: string;
  invoiceDateNormalized?: string;
  documentType?: string;
  documentHeadings: string[];
  hasTopDocumentHeading: boolean;
  irn?: string;
  irnsFound: string[];
  grandTotal?: number;
  hsnCodes: string[];
  hasContinuationLabel: boolean;
  continuationLabelsFound: string[];
  pageOfTotal?: PageOfTotalIndicator;
  hasLineItemOrFooterContext: boolean;
  hasCoherentHeaderBlock: boolean;
  samePageMultipleInvoices: SamePageMultipleInvoiceDetection;
  qrCandidates: DecodedQrCandidate[];
  irpQrCandidates: DecodedQrCandidate[];
}

export interface PageBoundaryDecisionRecord {
  pageNumber: number;
  decision: BoundaryDecisionType;
  confidenceCategory: BoundaryConfidenceCategory;
  supportingSignals: string[];
  reasons: string[];
  needsReview: boolean;
  possibleMultipleInvoicesOnSamePage: boolean;
}

export interface ProposedInvoiceDraftGroup {
  groupId: string;
  groupIndex: number;
  sourceFileName: string;
  sourceFileId?: string;
  sourcePageNumbers: number[];
  boundaryDecision: BoundaryDecisionType;
  decisionCategory: BoundaryConfidenceCategory;
  needsReview: boolean;
  possibleMultipleInvoicesOnSamePage: boolean;
  hasBlankOrUnreadablePage: boolean;
  reasons: string[];
  supportingSignals: string[];
  reviewReasons: string[];
  detectedHeaderSummary: PageInvoiceHeaderFields;
  pageDecisions: PageBoundaryDecisionRecord[];
  pageRawTexts: Record<number, string>;
  combinedRawText: string;
  lineItemProvenance: PageLineItemProvenanceRef[];
  qrCandidates: DecodedQrCandidate[];
  qrOcrComparison: QrOcrComparisonResult;
  isDraftOnly: true;
  autoSaved: false;
  autoApproved: false;
  autoPosted: false;
}

export interface MultiInvoiceBoundaryAnalysisResult {
  sourceFileName: string;
  sourceFileId?: string;
  totalPages: number;
  preservedPageNumbers: number[];
  proposedGroups: ProposedInvoiceDraftGroup[];
  hasMultipleInvoiceGroups: boolean;
  requiresManualReview: boolean;
  hasQrMismatch: boolean;
  hasMultipleInvoicesOnSamePage: boolean;
  hasBlankOrUnreadablePages: boolean;
  reviewSummaryReasons: string[];
  transientOnly: true;
}

const GSTIN_GLOBAL_REGEX = /\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}\b/gi;
const IRN_GLOBAL_REGEX = /\b[0-9a-f]{64}\b/gi;
const DOC_HEADING_REGEX =
  /\b(TAX\s+INVOICE(?:\s+CUM\s+RECEIPT)?|CREDIT\s+NOTE|DEBIT\s+NOTE|BILL\s+OF\s+SUPPLY|GST\s+INVOICE|RETAIL\s+INVOICE|PROFORMA\s+INVOICE)\b/gi;
const CONTINUATION_LABEL_REGEX =
  /\b(continued(?:\s+from\s+page\s*\d+)?|contd\.?|cont\.\s*from|brought\s+forward|carried\s+forward|b\/f|c\/f|annexure(?:\s*-\s*[a-z0-9]+)?|continuation\s+sheet)\b/gi;
const PAGE_OF_TOTAL_REGEX = /\bpage\s*(?:no\.?\s*)?(\d{1,2})\s*(?:of|\/)\s*(\d{1,2})\b/i;

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  sept: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function normalizeInvoiceId(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function normalizeDateString(raw: string | undefined): string | undefined {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return undefined;

  const basicIso = normalizeQrDateToIso(cleaned);
  if (basicIso) return basicIso;

  // DD-MMM-YYYY or DD MMM YYYY (e.g. 15-Apr-2026)
  const dMonY = cleaned.match(/^(\d{1,2})[\s\/.-]([A-Za-z]{3,4})[\s\/.,-]+(\d{4})$/);
  if (dMonY) {
    const day = Number(dMonY[1]);
    const mon = MONTH_MAP[dMonY[2].toLowerCase()];
    const year = Number(dMonY[3]);
    if (mon && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${mon}-${String(day).padStart(2, '0')}`;
    }
  }

  return undefined;
}

function canonicalizeDocumentType(raw: string | undefined): string | undefined {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return undefined;
  if (/CREDIT\s*NOTE|\bCRN\b/.test(s)) return 'Credit Note';
  if (/DEBIT\s*NOTE|\bDBN\b/.test(s)) return 'Debit Note';
  if (/BILL\s*OF\s*SUPPLY/.test(s)) return 'Bill of Supply';
  if (/TAX\s*INVOICE|GST\s*INVOICE|INVOICE|\bINV\b/.test(s)) return 'Tax Invoice';
  return raw?.trim();
}

function isPlausibleInvoiceNumber(candidate: string): boolean {
  const clean = candidate.trim();
  if (clean.length < 2 || clean.length > 40) return false;
  if (!/[0-9]/.test(clean)) return false;
  // Reject dates like 15/04/2026 or 2026-04-15
  if (/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(clean)) return false;
  if (/^\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}$/.test(clean)) return false;
  // Reject 15-char GSTINs
  if (/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i.test(clean)) return false;
  // Reject pure generic label words
  if (/^(date|no|number|page|gstin|irn|hsn|sac|total|rs|inr)$/i.test(clean)) return false;
  return true;
}

function extractLabeledInvoiceNumbers(rawText: string): Array<{ value: string; lineIndex: number }> {
  const results: Array<{ value: string; lineIndex: number }> = [];
  const seen = new Set<string>();
  const lines = rawText.split(/\r?\n/);

  const invoiceNoRegex =
    /(?:tax\s+invoice|invoice|inv|bill|credit\s+note|debit\s+note|doc(?:ument)?)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-_.]{1,35})/gi;

  lines.forEach((line, lineIndex) => {
    let match: RegExpExecArray | null;
    invoiceNoRegex.lastIndex = 0;
    while ((match = invoiceNoRegex.exec(line)) !== null) {
      const candidate = match[1].replace(/[.,;:|]+$/, '').trim();
      if (isPlausibleInvoiceNumber(candidate)) {
        const norm = normalizeInvoiceId(candidate);
        if (!seen.has(norm)) {
          seen.add(norm);
          results.push({ value: candidate, lineIndex });
        }
      }
    }
  });

  return results;
}

function extractInvoiceDateFromText(rawText: string): { raw?: string; normalized?: string } {
  const labeledDateRegex =
    /(?:invoice\s*date|inv\.?\s*date|bill\s*date|doc(?:ument)?\s*date|dated|date)\s*[:\-]?\s*(\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}|\d{1,2}[\s\/.-][A-Za-z]{3,4}[\s\/.,-]+\d{4})/i;
  const match = rawText.match(labeledDateRegex);
  if (match?.[1]) {
    const raw = match[1].trim();
    const normalized = normalizeDateString(raw);
    if (normalized) {
      return { raw, normalized };
    }
  }
  return {};
}

function extractGstinsFromText(rawText: string): {
  supplierGstin?: string;
  buyerGstin?: string;
  allGstins: string[];
} {
  const allMatches = rawText.match(GSTIN_GLOBAL_REGEX) || [];
  const uniqueGstins: string[] = [];
  for (const g of allMatches) {
    const up = g.toUpperCase();
    if (!uniqueGstins.includes(up)) uniqueGstins.push(up);
  }

  let supplierGstin: string | undefined;
  let buyerGstin: string | undefined;

  const supplierMatch = rawText.match(
    /(?:supplier|seller|vendor|from)[\s\S]{0,60}?gstin(?:\s*\/\s*uin)?\s*[:\-]?\s*([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})/i
  );
  if (supplierMatch?.[1]) {
    supplierGstin = supplierMatch[1].toUpperCase();
  }

  const buyerMatch = rawText.match(
    /(?:buyer|recipient|bill\s*to|customer|consignee|billed\s*to)[\s\S]{0,80}?gstin(?:\s*\/\s*uin)?\s*[:\-]?\s*([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})/i
  );
  if (buyerMatch?.[1]) {
    buyerGstin = buyerMatch[1].toUpperCase();
  }

  if (!supplierGstin && uniqueGstins.length >= 1) {
    supplierGstin = uniqueGstins[0];
  }
  if (!buyerGstin && uniqueGstins.length >= 2) {
    buyerGstin = uniqueGstins.find((g) => g !== supplierGstin);
  }

  return { supplierGstin, buyerGstin, allGstins: uniqueGstins };
}

function extractGrandTotalFromText(rawText: string): number | undefined {
  const totalRegex =
    /(?:grand\s*total|invoice\s*total|net\s*payable|total\s*invoice\s*value)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([0-9,]+(?:\.\d{1,2})?)/i;
  const match = rawText.match(totalRegex);
  if (match?.[1]) {
    const num = Number(match[1].replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) return num;
  }
  return undefined;
}

/**
 * Extracts deterministic page-level boundary signals without mutating or discarding rawText.
 */
export function extractPageBoundarySignals(
  page: InvoiceBoundaryPageInput
): ExtractedPageBoundarySignals {
  const rawText = String(page.rawText || '');
  const trimmed = rawText.trim();
  const meaningfulCharCount = (trimmed.match(/[A-Za-z0-9\u0900-\u097F]/g) || []).length;
  const isBlankOrUnreadable =
    page.pageStatus === 'Failed' || trimmed.length < 15 || meaningfulCharCount < 10;

  const lines = rawText.split(/\r?\n/);
  const headingMatches: Array<{ label: string; lineIndex: number }> = [];
  lines.forEach((line, lineIndex) => {
    DOC_HEADING_REGEX.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DOC_HEADING_REGEX.exec(line)) !== null) {
      headingMatches.push({ label: m[1].trim(), lineIndex });
    }
  });

  const documentHeadings = headingMatches.map((h) => h.label);
  const topLineThreshold = Math.max(6, Math.ceil(lines.length * 0.35));
  const hasTopDocumentHeading = headingMatches.some((h) => h.lineIndex < topLineThreshold);

  const labeledInvNumbers = extractLabeledInvoiceNumbers(rawText);
  const invoiceNumbersFound = labeledInvNumbers.map((x) => x.value);

  const hf = page.headerFields || {};
  const explicitInvNo = hf.invoiceNumber?.trim();
  if (explicitInvNo && !invoiceNumbersFound.some((n) => normalizeInvoiceId(n) === normalizeInvoiceId(explicitInvNo))) {
    invoiceNumbersFound.unshift(explicitInvNo);
  }
  const invoiceNumber = explicitInvNo || invoiceNumbersFound[0];

  const textDate = extractInvoiceDateFromText(rawText);
  const invoiceDateRaw = hf.invoiceDate?.trim() || textDate.raw;
  const invoiceDateNormalized =
    normalizeDateString(hf.invoiceDate) || textDate.normalized;

  const textGstins = extractGstinsFromText(rawText);
  const supplierGstin = hf.supplierGstin?.trim().toUpperCase() || textGstins.supplierGstin;
  const buyerGstin = hf.buyerGstin?.trim().toUpperCase() || textGstins.buyerGstin;

  const textIrns = Array.from(
    new Set((rawText.match(IRN_GLOBAL_REGEX) || []).map((s) => s.toLowerCase()))
  );
  const explicitIrn = hf.irn?.trim().toLowerCase();
  if (explicitIrn && /^[0-9a-f]{64}$/.test(explicitIrn) && !textIrns.includes(explicitIrn)) {
    textIrns.unshift(explicitIrn);
  }
  const irn = (explicitIrn && /^[0-9a-f]{64}$/.test(explicitIrn) ? explicitIrn : undefined) || textIrns[0];

  const documentType =
    canonicalizeDocumentType(hf.documentType) ||
    canonicalizeDocumentType(documentHeadings[0]);

  const grandTotal =
    typeof hf.grandTotal === 'number' && Number.isFinite(hf.grandTotal) && hf.grandTotal > 0
      ? hf.grandTotal
      : extractGrandTotalFromText(rawText);

  const hsnCodes = Array.from(
    new Set([
      ...(Array.isArray(hf.hsnCodes) ? hf.hsnCodes : []),
      ...(Array.isArray(page.lineItemProvenance)
        ? page.lineItemProvenance.map((li) => li.hsnSac || '').filter(Boolean)
        : []),
    ])
  );

  const contMatches = rawText.match(CONTINUATION_LABEL_REGEX) || [];
  const continuationLabelsFound = Array.from(new Set(contMatches.map((s) => s.trim())));

  let pageOfTotal: PageOfTotalIndicator | undefined;
  const potMatch = rawText.match(PAGE_OF_TOTAL_REGEX);
  if (potMatch) {
    const cur = Number(potMatch[1]);
    const tot = Number(potMatch[2]);
    if (cur >= 1 && tot >= 1 && cur <= tot) {
      pageOfTotal = { current: cur, total: tot, rawMatch: potMatch[0] };
    }
  }

  const hasContinuationLabel =
    continuationLabelsFound.length > 0 || Boolean(pageOfTotal && pageOfTotal.current > 1);

  const hasLineItemOrFooterContext =
    /(?:sr\.?\s*no|hsn|sac|qty|quantity|rate|taxable|cgst|sgst|igst|sub\s*total|grand\s*total|round\s*off|bank\s*details|ifsc|authorized\s*signatory|for\s+[a-z])/i.test(
      rawText
    ) || Boolean(page.lineItemProvenance && page.lineItemProvenance.length > 0);

  let headerFieldCount = 0;
  if (hasTopDocumentHeading) headerFieldCount++;
  if (invoiceNumber) headerFieldCount++;
  if (invoiceDateNormalized) headerFieldCount++;
  if (supplierGstin) headerFieldCount++;
  if (irn) headerFieldCount++;
  const hasCoherentHeaderBlock = headerFieldCount >= 2;

  const qrCandidates = page.qrEvidence?.candidates ?? [];
  const irpQrCandidates = qrCandidates.filter(
    (c) => c.category === 'irp_einvoice_candidate' && c.irpFields
  );

  // Rule D: Detect possible multiple invoices starting on the SAME page
  const distinctIrpQrKeys = new Set(
    irpQrCandidates.map(
      (c) =>
        `${(c.irpFields?.irn || '').toLowerCase()}::${normalizeInvoiceId(c.irpFields?.invoiceNumber)}`
    )
  );
  const samePageReasons: string[] = [];

  if (distinctIrpQrKeys.size >= 2) {
    samePageReasons.push(
      `Page ${page.pageNumber} contains ${distinctIrpQrKeys.size} distinct IRP e-invoice QR candidates (different IRN/DocNo).`
    );
  }
  if (textIrns.length >= 2) {
    samePageReasons.push(
      `Page ${page.pageNumber} contains ${textIrns.length} distinct 64-character IRN values.`
    );
  }
  if (labeledInvNumbers.length >= 2) {
    const lineSpan =
      labeledInvNumbers[labeledInvNumbers.length - 1].lineIndex - labeledInvNumbers[0].lineIndex;
    const hasMultipleHeadings = headingMatches.length >= 2;
    if (hasMultipleHeadings || lineSpan >= 2) {
      samePageReasons.push(
        `Page ${page.pageNumber} contains ${labeledInvNumbers.length} distinct invoice numbers (${labeledInvNumbers
          .map((x) => x.value)
          .join(', ')})${hasMultipleHeadings ? ` and ${headingMatches.length} invoice headings` : ''}.`
      );
    }
  } else if (headingMatches.length >= 2) {
    const headingLineGap =
      headingMatches[headingMatches.length - 1].lineIndex - headingMatches[0].lineIndex;
    if (headingLineGap >= 4) {
      samePageReasons.push(
        `Page ${page.pageNumber} contains ${headingMatches.length} separated invoice headings (${headingMatches
          .map((h) => h.label)
          .join(', ')}).`
      );
    }
  }

  const samePageMultipleInvoices: SamePageMultipleInvoiceDetection = {
    detected: samePageReasons.length > 0,
    pageNumber: page.pageNumber,
    distinctInvoiceNumbers: labeledInvNumbers.map((x) => x.value),
    distinctIrns: textIrns,
    distinctHeadingCount: headingMatches.length,
    distinctIrpQrCount: distinctIrpQrKeys.size,
    reasons: samePageReasons,
  };

  return {
    pageNumber: page.pageNumber,
    isBlankOrUnreadable,
    meaningfulCharCount,
    supplierName: hf.supplierName?.trim() || undefined,
    supplierGstin,
    buyerName: hf.buyerName?.trim() || undefined,
    buyerGstin,
    invoiceNumber,
    invoiceNumbersFound,
    invoiceDateRaw,
    invoiceDateNormalized,
    documentType,
    documentHeadings,
    hasTopDocumentHeading,
    irn,
    irnsFound: textIrns,
    grandTotal,
    hsnCodes,
    hasContinuationLabel,
    continuationLabelsFound,
    pageOfTotal,
    hasLineItemOrFooterContext,
    hasCoherentHeaderBlock,
    samePageMultipleInvoices,
    qrCandidates,
    irpQrCandidates,
  };
}

interface WorkingGroupAccumulator {
  pages: InvoiceBoundaryPageInput[];
  signals: ExtractedPageBoundarySignals[];
  pageDecisions: PageBoundaryDecisionRecord[];
  isBlankSegment: boolean;
  // Last known invoice identifiers for this group
  supplierName?: string;
  supplierGstin?: string;
  buyerName?: string;
  buyerGstin?: string;
  invoiceNumber?: string;
  invoiceDateRaw?: string;
  invoiceDateNormalized?: string;
  documentType?: string;
  irn?: string;
  qrInvoiceNumber?: string;
  qrIrn?: string;
  lastPageOfTotal?: PageOfTotalIndicator;
}

function updateGroupIdentityFromSignals(
  group: WorkingGroupAccumulator,
  sig: ExtractedPageBoundarySignals
): void {
  if (!group.supplierName && sig.supplierName) group.supplierName = sig.supplierName;
  if (!group.supplierGstin && sig.supplierGstin) group.supplierGstin = sig.supplierGstin;
  if (!group.buyerName && sig.buyerName) group.buyerName = sig.buyerName;
  if (!group.buyerGstin && sig.buyerGstin) group.buyerGstin = sig.buyerGstin;
  if (!group.invoiceNumber && sig.invoiceNumber) group.invoiceNumber = sig.invoiceNumber;
  if (!group.invoiceDateRaw && sig.invoiceDateRaw) group.invoiceDateRaw = sig.invoiceDateRaw;
  if (!group.invoiceDateNormalized && sig.invoiceDateNormalized) {
    group.invoiceDateNormalized = sig.invoiceDateNormalized;
  }
  if (!group.documentType && sig.documentType) group.documentType = sig.documentType;
  if (!group.irn && sig.irn) group.irn = sig.irn;
  if (!group.qrInvoiceNumber && sig.irpQrCandidates[0]?.irpFields?.invoiceNumber) {
    group.qrInvoiceNumber = sig.irpQrCandidates[0].irpFields.invoiceNumber;
  }
  if (!group.qrIrn && sig.irpQrCandidates[0]?.irpFields?.irn) {
    group.qrIrn = sig.irpQrCandidates[0].irpFields.irn;
  }
  if (sig.pageOfTotal) {
    group.lastPageOfTotal = sig.pageOfTotal;
  }
}

interface TransitionEvaluation {
  action: 'start_new_group' | 'continue_group' | 'ambiguous_keep_together';
  decision: BoundaryDecisionType;
  confidenceCategory: BoundaryConfidenceCategory;
  supportingSignals: string[];
  reasons: string[];
  needsReview: boolean;
}

function evaluateTransitionFromReferenceGroup(
  refGroup: WorkingGroupAccumulator,
  nextSig: ExtractedPageBoundarySignals,
  hadBlankPageBetween: boolean
): TransitionEvaluation {
  const startSignals: string[] = [];
  const startReasons: string[] = [];
  const contSignals: string[] = [];
  const contReasons: string[] = [];

  const prevInvNorm = normalizeInvoiceId(refGroup.invoiceNumber);
  const nextInvNorm = normalizeInvoiceId(nextSig.invoiceNumber);
  const sameInvoiceNumber = Boolean(prevInvNorm && nextInvNorm && prevInvNorm === nextInvNorm);
  const differentInvoiceNumber = Boolean(prevInvNorm && nextInvNorm && prevInvNorm !== nextInvNorm);

  const prevIrnNorm = (refGroup.irn || '').toLowerCase();
  const nextIrnNorm = (nextSig.irn || '').toLowerCase();
  const sameIrn = Boolean(prevIrnNorm && nextIrnNorm && prevIrnNorm === nextIrnNorm);
  const differentIrn = Boolean(prevIrnNorm && nextIrnNorm && prevIrnNorm !== nextIrnNorm);

  const nextQrIrp = nextSig.irpQrCandidates[0]?.irpFields;
  const prevQrInvNorm = normalizeInvoiceId(refGroup.qrInvoiceNumber || refGroup.invoiceNumber);
  const nextQrInvNorm = normalizeInvoiceId(nextQrIrp?.invoiceNumber);
  const prevQrIrnNorm = (refGroup.qrIrn || refGroup.irn || '').toLowerCase();
  const nextQrIrnNorm = (nextQrIrp?.irn || '').toLowerCase();
  const differentQrIdentity = Boolean(
    (prevQrInvNorm && nextQrInvNorm && prevQrInvNorm !== nextQrInvNorm) ||
      (prevQrIrnNorm && nextQrIrnNorm && prevQrIrnNorm !== nextQrIrnNorm)
  );
  const sameQrIdentity = Boolean(
    (prevQrInvNorm && nextQrInvNorm && prevQrInvNorm === nextQrInvNorm) ||
      (prevQrIrnNorm && nextQrIrnNorm && prevQrIrnNorm === nextQrIrnNorm)
  );

  const sameSupplierGstin = Boolean(
    refGroup.supplierGstin &&
      nextSig.supplierGstin &&
      refGroup.supplierGstin === nextSig.supplierGstin
  );
  const changedSupplierGstin = Boolean(
    refGroup.supplierGstin &&
      nextSig.supplierGstin &&
      refGroup.supplierGstin !== nextSig.supplierGstin
  );
  const changedBuyerGstin = Boolean(
    refGroup.buyerGstin && nextSig.buyerGstin && refGroup.buyerGstin !== nextSig.buyerGstin
  );
  const differentDate = Boolean(
    refGroup.invoiceDateNormalized &&
      nextSig.invoiceDateNormalized &&
      refGroup.invoiceDateNormalized !== nextSig.invoiceDateNormalized
  );
  const differentDocType = Boolean(
    refGroup.documentType &&
      nextSig.documentType &&
      refGroup.documentType !== nextSig.documentType
  );
  const pageNumberResetTo1 = Boolean(nextSig.pageOfTotal && nextSig.pageOfTotal.current === 1);
  const pageNumberContinuation = Boolean(
    nextSig.pageOfTotal &&
      nextSig.pageOfTotal.current > 1 &&
      (!refGroup.lastPageOfTotal || nextSig.pageOfTotal.current >= refGroup.lastPageOfTotal.current)
  );

  // Gather continuation signals
  if (sameInvoiceNumber) {
    contSignals.push('consistent_invoice_number');
    contReasons.push(`Invoice number "${nextSig.invoiceNumber}" matches the active invoice.`);
  }
  if (sameIrn) {
    contSignals.push('consistent_irn');
    contReasons.push('IRN matches the active invoice.');
  }
  if (sameQrIdentity) {
    contSignals.push('consistent_qr_identity');
    contReasons.push('Decoded IRP QR identity matches the active invoice.');
  }
  if (nextSig.continuationLabelsFound.length > 0) {
    contSignals.push('continuation_label');
    contReasons.push(
      `Continuation label detected (${nextSig.continuationLabelsFound.join(', ')}).`
    );
  }
  if (pageNumberContinuation && nextSig.pageOfTotal) {
    contSignals.push('page_numbering_continuation');
    contReasons.push(`Page numbering indicates continuation (${nextSig.pageOfTotal.rawMatch}).`);
  }
  if (!nextSig.hasTopDocumentHeading && !nextSig.hasCoherentHeaderBlock) {
    contSignals.push('no_new_invoice_header');
    contReasons.push('Page lacks a credible new invoice header block.');
  }
  if (nextSig.hasLineItemOrFooterContext) {
    contSignals.push('line_item_or_footer_context');
    contReasons.push('Line-item or invoice summary/footer context continues from previous page.');
  }

  // Gather independent new-invoice start signals
  if (differentInvoiceNumber) {
    startSignals.push('new_invoice_number');
    startReasons.push(
      `New invoice number "${nextSig.invoiceNumber}" differs from previous "${refGroup.invoiceNumber}".`
    );
  }
  if (differentIrn) {
    startSignals.push('new_irn');
    startReasons.push('New 64-character IRN differs from the previous invoice.');
  }
  if (differentQrIdentity) {
    startSignals.push('new_qr_identity');
    startReasons.push('Decoded IRP QR identifies a different invoice number or IRN.');
  }
  if (differentDate) {
    startSignals.push('new_invoice_date');
    startReasons.push(
      `New invoice date "${nextSig.invoiceDateNormalized}" differs from previous "${refGroup.invoiceDateNormalized}".`
    );
  }
  if (changedSupplierGstin) {
    startSignals.push('changed_supplier_gstin');
    startReasons.push(
      `Supplier GSTIN changed from "${refGroup.supplierGstin}" to "${nextSig.supplierGstin}".`
    );
  }
  if (changedBuyerGstin) {
    startSignals.push('changed_buyer_gstin');
    startReasons.push(
      `Buyer GSTIN changed from "${refGroup.buyerGstin}" to "${nextSig.buyerGstin}".`
    );
  }
  if (differentDocType) {
    startSignals.push('changed_document_type');
    startReasons.push(
      `Document type changed from "${refGroup.documentType}" to "${nextSig.documentType}".`
    );
  }
  if (nextSig.hasTopDocumentHeading) {
    startSignals.push('new_document_heading');
    startReasons.push(`Document heading "${nextSig.documentHeadings[0]}" appears at top of page.`);
  }
  if (nextSig.hasCoherentHeaderBlock && !sameInvoiceNumber && !sameIrn) {
    startSignals.push('coherent_new_header_block');
    startReasons.push('Page contains a coherent invoice header block.');
  }
  if (pageNumberResetTo1 && nextSig.pageOfTotal) {
    startSignals.push('page_numbering_reset_to_1');
    startReasons.push(`Page numbering resets to "${nextSig.pageOfTotal.rawMatch}".`);
  }

  // -------------------------------------------------------------------------
  // Priority 1: Explicit same invoice identifier -> ALWAYS keep together (Rule B)
  // Handles Scenario 7 (repeated "Tax Invoice" heading + repeated supplier GSTIN on same invoice)
  // -------------------------------------------------------------------------
  if ((sameInvoiceNumber || sameIrn) && !differentInvoiceNumber && !differentIrn && !differentQrIdentity) {
    if (nextSig.hasTopDocumentHeading || sameSupplierGstin) {
      contSignals.push('repeated_header_same_invoice');
      contReasons.push(
        'Repeated heading or supplier details ignored for splitting because invoice identifier is unchanged.'
      );
    }
    return {
      action: 'continue_group',
      decision: 'continuation',
      confidenceCategory: 'high',
      supportingSignals: contSignals,
      reasons: contReasons,
      needsReview: hadBlankPageBetween,
    };
  }

  // -------------------------------------------------------------------------
  // Priority 2: Multiple independent new-invoice start signals (Rule A)
  // Require >= 2 independent signals AND at least one primary identity change
  // (new invoice number, new IRN, new QR identity, or changed supplier GSTIN + header + date/reset).
  // NEVER split merely because supplier name/GSTIN or "Tax Invoice" heading repeats.
  // -------------------------------------------------------------------------
  const hasPrimaryIdentityChange =
    differentInvoiceNumber ||
    differentIrn ||
    differentQrIdentity ||
    (changedSupplierGstin &&
      (nextSig.hasTopDocumentHeading || nextSig.hasCoherentHeaderBlock) &&
      (differentDate || pageNumberResetTo1 || Boolean(nextSig.invoiceNumber && !refGroup.invoiceNumber)));

  if (hasPrimaryIdentityChange && startSignals.length >= 2) {
    const isHighConfidence =
      (differentInvoiceNumber || differentIrn || differentQrIdentity) && startSignals.length >= 2;
    return {
      action: 'start_new_group',
      decision: 'new_invoice_start',
      confidenceCategory: isHighConfidence ? 'high' : 'medium',
      supportingSignals: startSignals,
      reasons: startReasons,
      needsReview: false,
    };
  }

  // Single strong invoice number change without any other header/date signal -> split with review?
  // Wait: Rule A requires multiple independent signals; if ONLY a new invoice number appears with
  // continuation markers or without any header block, mark ambiguous!
  if (differentInvoiceNumber && startSignals.length === 1) {
    return {
      action: 'ambiguous_keep_together',
      decision: 'ambiguous_needs_review',
      confidenceCategory: 'ambiguous',
      supportingSignals: [...startSignals, ...contSignals],
      reasons: [
        `Page ${nextSig.pageNumber} shows a different invoice number ("${nextSig.invoiceNumber}") without supporting header/date/GSTIN signals; boundary is ambiguous and kept together for manual review.`,
      ],
      needsReview: true,
    };
  }

  // -------------------------------------------------------------------------
  // Priority 3: Continuation signals with NO primary identity conflict (Rule B)
  // -------------------------------------------------------------------------
  const hasExplicitContinuation =
    nextSig.continuationLabelsFound.length > 0 || pageNumberContinuation;

  if (
    hasExplicitContinuation &&
    !differentInvoiceNumber &&
    !differentIrn &&
    !differentQrIdentity &&
    !changedSupplierGstin &&
    !differentDate
  ) {
    return {
      action: 'continue_group',
      decision: 'continuation',
      confidenceCategory: 'high',
      supportingSignals: contSignals,
      reasons: contReasons,
      needsReview: hadBlankPageBetween,
    };
  }

  // Scenario 6: Continuation page with NO repeated header (no heading, no invoice number, no IRN, no GSTIN change)
  if (
    !nextSig.hasTopDocumentHeading &&
    !nextSig.invoiceNumber &&
    !nextSig.irn &&
    !changedSupplierGstin &&
    !changedBuyerGstin &&
    !differentDate &&
    !pageNumberResetTo1
  ) {
    // Wait: if the PREVIOUS invoice ALSO had no invoice number AND no heading AND we have no line-item/footer context,
    // treat as ambiguous; otherwise a clean continuation page with line items/totals stays together cleanly!
    if (nextSig.hasLineItemOrFooterContext || refGroup.invoiceNumber) {
      return {
        action: 'continue_group',
        decision: 'continuation',
        confidenceCategory: 'medium',
        supportingSignals: contSignals,
        reasons: contReasons,
        needsReview: hadBlankPageBetween,
      };
    }
  }

  // Scenario 7 variant: Repeated "Tax Invoice" heading + same supplier GSTIN, NO new invoice number,
  // NO date change, NO buyer change, NO page-1 reset, and active group ALREADY has a known invoice number
  if (
    nextSig.hasTopDocumentHeading &&
    !nextSig.invoiceNumber &&
    !differentIrn &&
    !differentQrIdentity &&
    !changedSupplierGstin &&
    !changedBuyerGstin &&
    !differentDate &&
    !pageNumberResetTo1 &&
    (sameSupplierGstin || nextSig.hasLineItemOrFooterContext) &&
    Boolean(refGroup.invoiceNumber)
  ) {
    contSignals.push('misleading_repeated_heading_without_new_invoice_number');
    contReasons.push(
      'Repeated "Tax Invoice" heading without a new invoice number, date, or party change; kept together as continuation.'
    );
    return {
      action: 'continue_group',
      decision: 'continuation',
      confidenceCategory: 'medium',
      supportingSignals: contSignals,
      reasons: contReasons,
      needsReview: hadBlankPageBetween,
    };
  }

  // -------------------------------------------------------------------------
  // Priority 4: Rule C — Ambiguous documents (missing invoice numbers / conflicting weak clues)
  // Never invent an invoice boundary! Preserve all pages together and mark Needs Review.
  // -------------------------------------------------------------------------
  const ambiguityReasons: string[] = [];
  if (!refGroup.invoiceNumber || !nextSig.invoiceNumber) {
    ambiguityReasons.push(
      `Missing invoice number on ${
        !refGroup.invoiceNumber && !nextSig.invoiceNumber
          ? `both active group and page ${nextSig.pageNumber}`
          : !refGroup.invoiceNumber
          ? 'previous invoice page'
          : `page ${nextSig.pageNumber}`
      }.`
    );
  }
  if (startReasons.length > 0) {
    ambiguityReasons.push(...startReasons);
  }
  ambiguityReasons.push(
    `Insufficient independent evidence to confirm a new invoice boundary at page ${nextSig.pageNumber}; pages preserved together for manual review without inventing a split.`
  );

  return {
    action: 'ambiguous_keep_together',
    decision: 'ambiguous_needs_review',
    confidenceCategory: 'ambiguous',
    supportingSignals: Array.from(new Set([...startSignals, ...contSignals, 'ambiguous_boundary'])),
    reasons: ambiguityReasons,
    needsReview: true,
  };
}

/**
 * Detects multi-invoice boundaries across an ordered set of PDF pages,
 * produces draft-only invoice groups with preserved provenance, and
 * cross-checks independent IRP QR evidence against printed OCR fields.
 */
export function detectInvoiceBoundaries(
  input: InvoiceBoundaryDetectionInput
): MultiInvoiceBoundaryAnalysisResult {
  const sortedPages = [...input.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const preservedPageNumbers = sortedPages.map((p) => p.pageNumber);

  if (sortedPages.length === 0) {
    return {
      sourceFileName: input.sourceFileName,
      ...(input.sourceFileId ? { sourceFileId: input.sourceFileId } : {}),
      totalPages: 0,
      preservedPageNumbers: [],
      proposedGroups: [],
      hasMultipleInvoiceGroups: false,
      requiresManualReview: false,
      hasQrMismatch: false,
      hasMultipleInvoicesOnSamePage: false,
      hasBlankOrUnreadablePages: false,
      reviewSummaryReasons: [],
      transientOnly: true,
    };
  }

  const pageSignalsList = sortedPages.map((p) => extractPageBoundarySignals(p));
  const accumulators: WorkingGroupAccumulator[] = [];
  let lastReadableAccumulator: WorkingGroupAccumulator | null = null;
  let sawBlankSinceLastReadable = false;

  for (let i = 0; i < sortedPages.length; i++) {
    const page = sortedPages[i];
    const sig = pageSignalsList[i];
    const samePageMulti = sig.samePageMultipleInvoices.detected;

    // Handle blank or unreadable page: preserve it in exact page order, mark Needs Review,
    // and never silently discard it or corrupt neighboring invoice groups.
    if (sig.isBlankOrUnreadable) {
      sawBlankSinceLastReadable = true;
      const blankDecision: PageBoundaryDecisionRecord = {
        pageNumber: page.pageNumber,
        decision: 'ambiguous_needs_review',
        confidenceCategory: 'ambiguous',
        supportingSignals: ['blank_or_unreadable_page'],
        reasons: [
          `Page ${page.pageNumber} is blank or unreadable (${sig.meaningfulCharCount} meaningful chars); preserved in original order for manual review.`,
        ],
        needsReview: true,
        possibleMultipleInvoicesOnSamePage: false,
      };

      accumulators.push({
        pages: [page],
        signals: [sig],
        pageDecisions: [blankDecision],
        isBlankSegment: true,
      });
      continue;
    }

    // First readable page in document (or first readable page after leading blank page)
    if (!lastReadableAccumulator) {
      const startSignals: string[] = [];
      const startReasons: string[] = [];
      if (sig.hasTopDocumentHeading) {
        startSignals.push('new_document_heading');
        startReasons.push(`Document heading "${sig.documentHeadings[0]}" detected on page ${page.pageNumber}.`);
      }
      if (sig.invoiceNumber) {
        startSignals.push('invoice_number_present');
        startReasons.push(`Invoice number "${sig.invoiceNumber}" detected.`);
      }
      if (sig.supplierGstin) {
        startSignals.push('supplier_gstin_present');
      }
      if (sig.irn) {
        startSignals.push('irn_present');
      }
      if (samePageMulti) {
        startSignals.push('multiple_invoices_on_same_page');
        startReasons.push(...sig.samePageMultipleInvoices.reasons);
      }
      if (startReasons.length === 0) {
        startReasons.push(`Initial readable page ${page.pageNumber} starts the first draft group.`);
      }

      const missingInvWarning = !sig.invoiceNumber && sortedPages.length > 1;
      const firstDecision: PageBoundaryDecisionRecord = {
        pageNumber: page.pageNumber,
        decision: samePageMulti
          ? 'multiple_invoices_on_page_needs_review'
          : 'single_invoice',
        confidenceCategory: samePageMulti
          ? 'ambiguous'
          : sig.hasCoherentHeaderBlock
          ? 'high'
          : 'medium',
        supportingSignals: startSignals,
        reasons: startReasons,
        needsReview:
          samePageMulti ||
          page.pageStatus === 'Needs Review' ||
          sawBlankSinceLastReadable ||
          missingInvWarning,
        possibleMultipleInvoicesOnSamePage: samePageMulti,
      };

      const acc: WorkingGroupAccumulator = {
        pages: [page],
        signals: [sig],
        pageDecisions: [firstDecision],
        isBlankSegment: false,
      };
      updateGroupIdentityFromSignals(acc, sig);
      accumulators.push(acc);
      lastReadableAccumulator = acc;
      sawBlankSinceLastReadable = false;
      continue;
    }

    // Subsequent readable page: compare against the last readable invoice group
    const transition = evaluateTransitionFromReferenceGroup(
      lastReadableAccumulator,
      sig,
      sawBlankSinceLastReadable
    );

    const decisionRecord: PageBoundaryDecisionRecord = {
      pageNumber: page.pageNumber,
      decision: samePageMulti
        ? 'multiple_invoices_on_page_needs_review'
        : transition.decision,
      confidenceCategory: samePageMulti ? 'ambiguous' : transition.confidenceCategory,
      supportingSignals: samePageMulti
        ? Array.from(new Set([...transition.supportingSignals, 'multiple_invoices_on_same_page']))
        : transition.supportingSignals,
      reasons: samePageMulti
        ? [...transition.reasons, ...sig.samePageMultipleInvoices.reasons]
        : transition.reasons,
      needsReview:
        transition.needsReview ||
        samePageMulti ||
        page.pageStatus === 'Needs Review',
      possibleMultipleInvoicesOnSamePage: samePageMulti,
    };

    if (transition.action === 'start_new_group') {
      const newAcc: WorkingGroupAccumulator = {
        pages: [page],
        signals: [sig],
        pageDecisions: [decisionRecord],
        isBlankSegment: false,
      };
      updateGroupIdentityFromSignals(newAcc, sig);
      accumulators.push(newAcc);
      lastReadableAccumulator = newAcc;
      sawBlankSinceLastReadable = false;
    } else if (sawBlankSinceLastReadable) {
      // A blank/unreadable page occurred immediately before this continuation/ambiguous page.
      // Preserve strict monotonic page ordering by attaching the blank page segment into this group
      // ONLY if this page is a continuation of the previous readable group, while keeping Needs Review!
      const prevBlankAcc = accumulators[accumulators.length - 1];
      if (prevBlankAcc && prevBlankAcc.isBlankSegment) {
        accumulators.pop();
        lastReadableAccumulator.pages.push(...prevBlankAcc.pages, page);
        lastReadableAccumulator.signals.push(...prevBlankAcc.signals, sig);
        lastReadableAccumulator.pageDecisions.push(...prevBlankAcc.pageDecisions, {
          ...decisionRecord,
          needsReview: true,
          reasons: [
            ...decisionRecord.reasons,
            `Blank or unreadable page(s) (${prevBlankAcc.pages
              .map((p) => p.pageNumber)
              .join(', ')}) appeared before page ${page.pageNumber}; manual verification required.`,
          ],
        });
      } else {
        lastReadableAccumulator.pages.push(page);
        lastReadableAccumulator.signals.push(sig);
        lastReadableAccumulator.pageDecisions.push(decisionRecord);
      }
      updateGroupIdentityFromSignals(lastReadableAccumulator, sig);
      sawBlankSinceLastReadable = false;
    } else {
      lastReadableAccumulator.pages.push(page);
      lastReadableAccumulator.signals.push(sig);
      lastReadableAccumulator.pageDecisions.push(decisionRecord);
      updateGroupIdentityFromSignals(lastReadableAccumulator, sig);
    }
  }

  // Finalize proposed draft groups with full provenance + QR/OCR cross-check
  const readableGroupCount = accumulators.filter((a) => !a.isBlankSegment).length;
  const proposedGroups: ProposedInvoiceDraftGroup[] = accumulators.map((acc, idx) => {
    const sourcePageNumbers = acc.pages.map((p) => p.pageNumber).sort((a, b) => a - b);
    const pageRawTexts: Record<number, string> = {};
    const combinedRawParts: string[] = [];
    const lineItemProvenance: PageLineItemProvenanceRef[] = [];
    const groupQrCandidates: DecodedQrCandidate[] = [];
    const groupHsnCodes = new Set<string>();
    let groupGrandTotal: number | undefined;

    for (let pIdx = 0; pIdx < acc.pages.length; pIdx++) {
      const p = acc.pages[pIdx];
      const sig = acc.signals[pIdx];
      // Preserve verbatim raw OCR text per page — NEVER discard or overwrite
      pageRawTexts[p.pageNumber] = p.rawText;
      if (p.rawText.trim()) {
        combinedRawParts.push(
          sourcePageNumbers.length > 1
            ? `=== Page ${p.pageNumber} ===\n${p.rawText.trim()}`
            : p.rawText.trim()
        );
      }
      if (Array.isArray(p.lineItemProvenance)) {
        for (const li of p.lineItemProvenance) {
          lineItemProvenance.push({
            ...li,
            pageNumber: li.pageNumber ?? p.pageNumber,
          });
        }
      }
      for (const qr of sig.qrCandidates) {
        groupQrCandidates.push(qr);
      }
      for (const hsn of sig.hsnCodes) {
        groupHsnCodes.add(hsn);
      }
      if (typeof sig.grandTotal === 'number' && Number.isFinite(sig.grandTotal)) {
        groupGrandTotal = sig.grandTotal;
      }
    }

    const detectedHeaderSummary: PageInvoiceHeaderFields = {
      ...(acc.supplierName ? { supplierName: acc.supplierName } : {}),
      ...(acc.supplierGstin ? { supplierGstin: acc.supplierGstin } : {}),
      ...(acc.buyerName ? { buyerName: acc.buyerName } : {}),
      ...(acc.buyerGstin ? { buyerGstin: acc.buyerGstin } : {}),
      ...(acc.invoiceNumber ? { invoiceNumber: acc.invoiceNumber } : {}),
      ...(acc.invoiceDateNormalized || acc.invoiceDateRaw
        ? { invoiceDate: acc.invoiceDateNormalized || acc.invoiceDateRaw }
        : {}),
      ...(acc.documentType ? { documentType: acc.documentType } : {}),
      ...(acc.irn ? { irn: acc.irn } : {}),
      ...(groupGrandTotal !== undefined ? { grandTotal: groupGrandTotal } : {}),
      ...(groupHsnCodes.size > 0 ? { hsnCodes: Array.from(groupHsnCodes) } : {}),
    };

    const qrOcrComparison = compareQrEvidenceWithOcr({
      qrCandidates: groupQrCandidates,
      ocrFields: {
        supplierGstin: detectedHeaderSummary.supplierGstin,
        buyerGstin: detectedHeaderSummary.buyerGstin,
        invoiceNumber: detectedHeaderSummary.invoiceNumber,
        invoiceDate: detectedHeaderSummary.invoiceDate,
        documentType: detectedHeaderSummary.documentType,
        irn: detectedHeaderSummary.irn,
        grandTotal: detectedHeaderSummary.grandTotal,
        hsnCodes: detectedHeaderSummary.hsnCodes,
      },
    });

    const possibleMultipleInvoicesOnSamePage = acc.pageDecisions.some(
      (d) => d.possibleMultipleInvoicesOnSamePage
    );
    const hasBlankOrUnreadablePage =
      acc.isBlankSegment || acc.signals.some((s) => s.isBlankOrUnreadable);
    const hasAmbiguousDecision = acc.pageDecisions.some(
      (d) => d.decision === 'ambiguous_needs_review' || d.confidenceCategory === 'ambiguous'
    );
    const hasLowConfidencePage = acc.pages.some(
      (p) => p.pageStatus === 'Needs Review' || p.pageStatus === 'Failed'
    );

    // Determine group-level boundaryDecision
    let boundaryDecision: BoundaryDecisionType;
    if (possibleMultipleInvoicesOnSamePage) {
      boundaryDecision = 'multiple_invoices_on_page_needs_review';
    } else if (acc.isBlankSegment || hasAmbiguousDecision) {
      boundaryDecision = 'ambiguous_needs_review';
    } else if (readableGroupCount > 1) {
      boundaryDecision = 'new_invoice_start';
    } else {
      boundaryDecision = 'single_invoice';
    }

    // Refine first page decision label when multiple groups exist
    if (readableGroupCount > 1 && !acc.isBlankSegment && acc.pageDecisions[0]?.decision === 'single_invoice') {
      acc.pageDecisions[0].decision = 'new_invoice_start';
    }

    // Determine group-level confidenceCategory
    let decisionCategory: BoundaryConfidenceCategory = 'high';
    if (acc.isBlankSegment || hasAmbiguousDecision || possibleMultipleInvoicesOnSamePage) {
      decisionCategory = 'ambiguous';
    } else if (
      acc.pageDecisions.some((d) => d.confidenceCategory === 'low') ||
      hasLowConfidencePage
    ) {
      decisionCategory = 'low';
    } else if (acc.pageDecisions.some((d) => d.confidenceCategory === 'medium')) {
      decisionCategory = 'medium';
    }

    const reviewReasons: string[] = [];
    if (acc.isBlankSegment) {
      reviewReasons.push(
        `Blank or unreadable page (${sourcePageNumbers.join(', ')}) detected between invoices; preserved for manual review.`
      );
    } else if (hasBlankOrUnreadablePage) {
      const blankPages = acc.signals
        .filter((s) => s.isBlankOrUnreadable)
        .map((s) => s.pageNumber);
      reviewReasons.push(
        `Blank or unreadable page(s) (${blankPages.join(', ')}) included inside draft group; verify no invoice data was missed.`
      );
    }
    if (possibleMultipleInvoicesOnSamePage) {
      for (const sig of acc.signals) {
        if (sig.samePageMultipleInvoices.detected) {
          reviewReasons.push(...sig.samePageMultipleInvoices.reasons);
        }
      }
      reviewReasons.push(
        'Automatic page cropping/image segmentation is disabled — review and split manually.'
      );
    }
    if (hasAmbiguousDecision && !acc.isBlankSegment) {
      for (const pd of acc.pageDecisions) {
        if (pd.decision === 'ambiguous_needs_review') {
          reviewReasons.push(...pd.reasons);
        }
      }
    }
    if (qrOcrComparison.needsReview) {
      reviewReasons.push(...qrOcrComparison.warnings);
    }
    if (hasLowConfidencePage) {
      const flaggedPages = acc.pages
        .filter((p) => p.pageStatus === 'Needs Review' || p.pageStatus === 'Failed')
        .map((p) => `Page ${p.pageNumber} (${p.pageStatus})`);
      reviewReasons.push(`Page extraction requires review: ${flaggedPages.join(', ')}.`);
    }

    const needsReview =
      reviewReasons.length > 0 ||
      acc.pageDecisions.some((d) => d.needsReview) ||
      qrOcrComparison.needsReview ||
      decisionCategory === 'ambiguous' ||
      decisionCategory === 'low';

    const allSupportingSignals = Array.from(
      new Set(acc.pageDecisions.flatMap((d) => d.supportingSignals))
    );
    const allReasons = Array.from(new Set(acc.pageDecisions.flatMap((d) => d.reasons)));

    return {
      groupId: `draft-group-${idx + 1}`,
      groupIndex: idx,
      sourceFileName: input.sourceFileName,
      ...(input.sourceFileId ? { sourceFileId: input.sourceFileId } : {}),
      sourcePageNumbers,
      boundaryDecision,
      decisionCategory,
      needsReview,
      possibleMultipleInvoicesOnSamePage,
      hasBlankOrUnreadablePage,
      reasons: allReasons,
      supportingSignals: allSupportingSignals,
      reviewReasons: Array.from(new Set(reviewReasons)),
      detectedHeaderSummary,
      pageDecisions: acc.pageDecisions,
      pageRawTexts,
      combinedRawText: combinedRawParts.join('\n\n').trim(),
      lineItemProvenance,
      qrCandidates: groupQrCandidates,
      qrOcrComparison,
      isDraftOnly: true,
      autoSaved: false,
      autoApproved: false,
      autoPosted: false,
    };
  });

  const hasMultipleInvoiceGroups = readableGroupCount > 1;
  const hasQrMismatch = proposedGroups.some(
    (g) => g.qrOcrComparison.status === 'mismatch' || g.qrOcrComparison.status === 'multiple_irp_qrs'
  );
  const hasMultipleInvoicesOnSamePage = proposedGroups.some(
    (g) => g.possibleMultipleInvoicesOnSamePage
  );
  const hasBlankOrUnreadablePages = proposedGroups.some((g) => g.hasBlankOrUnreadablePage);

  const reviewSummaryReasons: string[] = [];
  if (hasMultipleInvoiceGroups) {
    reviewSummaryReasons.push(
      `Detected ${readableGroupCount} separate invoice draft groups across ${sortedPages.length} pages — created as drafts only (not auto-saved or auto-approved).`
    );
  }
  for (const g of proposedGroups) {
    if (g.reviewReasons.length > 0) {
      reviewSummaryReasons.push(...g.reviewReasons);
    }
  }

  const requiresManualReview =
    hasMultipleInvoiceGroups ||
    hasQrMismatch ||
    hasMultipleInvoicesOnSamePage ||
    hasBlankOrUnreadablePages ||
    proposedGroups.some((g) => g.needsReview);

  return {
    sourceFileName: input.sourceFileName,
    ...(input.sourceFileId ? { sourceFileId: input.sourceFileId } : {}),
    totalPages: sortedPages.length,
    preservedPageNumbers,
    proposedGroups,
    hasMultipleInvoiceGroups,
    requiresManualReview,
    hasQrMismatch,
    hasMultipleInvoicesOnSamePage,
    hasBlankOrUnreadablePages,
    reviewSummaryReasons: Array.from(new Set(reviewSummaryReasons)),
    transientOnly: true,
  };
}

/**
 * Convenience adapter: converts Day 5 `MultipageDocumentProcessingResult` + optional
 * Day 4 line-item provenance + optional transient page QR evidence into Day 6 boundary inputs.
 */
export function buildBoundaryInputsFromMultipageResult(params: {
  multipageResult: MultipageDocumentProcessingResult;
  sourceFileId?: string;
  pageQrEvidenceMap?: Map<number, PageQrEvidence>;
  rowProvenance?: ReconstructedRowProvenance[];
  items?: Array<{
    itemName: string;
    hsnSac?: string;
    taxableValue?: number;
    lineTotal?: number;
  }>;
}): InvoiceBoundaryDetectionInput {
  const { multipageResult, sourceFileId, pageQrEvidenceMap, rowProvenance, items } = params;

  const provByPage = new Map<number, PageLineItemProvenanceRef[]>();
  if (Array.isArray(rowProvenance)) {
    rowProvenance.forEach((prov, idx) => {
      const pageNum = prov.pageNumber ?? 1;
      const item = items?.[prov.rowIndex ?? idx];
      const list = provByPage.get(pageNum) || [];
      list.push({
        pageNumber: pageNum,
        rowIndex: prov.rowIndex ?? idx,
        itemName: item?.itemName || prov.evidenceSnippet || `Row ${idx + 1}`,
        ...(item?.hsnSac ? { hsnSac: item.hsnSac } : {}),
        ...(typeof item?.taxableValue === 'number' ? { taxableValue: item.taxableValue } : {}),
        ...(typeof item?.lineTotal === 'number' ? { lineTotal: item.lineTotal } : {}),
        ...(prov.rawLines?.length ? { rawLines: [...prov.rawLines] } : {}),
      });
      provByPage.set(pageNum, list);
    });
  }

  const pages: InvoiceBoundaryPageInput[] = multipageResult.orderedPages.map((p) => {
    const ai = p.aiData as Record<string, unknown> | undefined;
    const headerFields: PageInvoiceHeaderFields | undefined = ai
      ? {
          ...(typeof ai.shopName === 'string' && ai.shopName.trim()
            ? { supplierName: ai.shopName.trim() }
            : {}),
          ...(typeof ai.sellerGstin === 'string' && ai.sellerGstin.trim()
            ? { supplierGstin: ai.sellerGstin.trim() }
            : {}),
          ...(typeof ai.buyerName === 'string' && ai.buyerName.trim()
            ? { buyerName: ai.buyerName.trim() }
            : {}),
          ...(typeof ai.buyerGstin === 'string' && ai.buyerGstin.trim()
            ? { buyerGstin: ai.buyerGstin.trim() }
            : {}),
          ...(typeof ai.invoiceNumber === 'string' && ai.invoiceNumber.trim()
            ? { invoiceNumber: ai.invoiceNumber.trim() }
            : {}),
          ...(typeof ai.billDate === 'string' && ai.billDate.trim()
            ? { invoiceDate: ai.billDate.trim() }
            : {}),
          ...(typeof ai.voucherType === 'string' && ai.voucherType.trim()
            ? { documentType: ai.voucherType.trim() }
            : {}),
          ...(typeof ai.irn === 'string' && ai.irn.trim() ? { irn: ai.irn.trim() } : {}),
          ...(typeof ai.grandTotal === 'number' && Number.isFinite(ai.grandTotal) && ai.grandTotal > 0
            ? { grandTotal: ai.grandTotal }
            : {}),
        }
      : undefined;

    return {
      pageNumber: p.pageNumber,
      rawText: p.text,
      pageStatus: p.state.status,
      extractionSource: p.state.source,
      ...(headerFields ? { headerFields } : {}),
      ...(pageQrEvidenceMap?.has(p.pageNumber)
        ? { qrEvidence: pageQrEvidenceMap.get(p.pageNumber) }
        : {}),
      ...(provByPage.has(p.pageNumber)
        ? { lineItemProvenance: provByPage.get(p.pageNumber) }
        : {}),
    };
  });

  return {
    sourceFileName: multipageResult.fileName,
    ...(sourceFileId ? { sourceFileId } : {}),
    pages,
  };
}

// ============================================================================
// Day 6 Release Gate: Central Deterministic Persistence & Approval Predicate
// ============================================================================

export type Day6PersistenceAction = 'auto_save' | 'manual_save' | 'approval' | 'export';

export type Day6ReviewBlockCategory =
  | 'allowed'
  | 'multiple_invoice_groups'
  | 'qr_ocr_mismatch'
  | 'multiple_invoices_on_same_page'
  | 'ambiguous_boundaries';

export interface Day6PersistenceGateResult {
  blocked: boolean;
  allowed: boolean;
  action: Day6PersistenceAction;
  primaryBlockCategory: Day6ReviewBlockCategory;
  blockingCategories: Day6ReviewBlockCategory[];
  blockingFlags: {
    hasMultipleInvoiceGroups: boolean;
    hasQrMismatch: boolean;
    hasMultipleInvoicesOnSamePage: boolean;
    hasUnresolvedAmbiguousBoundaries: boolean;
  };
  reasons: string[];
  userFacingMessage: string;
}

/**
 * Central, deterministic Day 6 review-blocking predicate applied across ALL persistence,
 * duplicate resolution, approval, and export entry points.
 *
 * Blocks persistence/approval whenever ANY of the four release-gate conditions hold:
 *  1. Multiple invoice draft groups detected in one PDF (cannot save combined record).
 *  2. Unresolved QR/OCR mismatch or multiple distinct IRP QRs in the same invoice scope.
 *  3. Multiple invoices detected on the same page (requires manual review/split).
 *  4. Unresolved ambiguous invoice boundaries (must not be saved as a single invoice).
 *
 * Ordinary single-invoice scans (1 readable group, no QR mismatch, no same-page multi-invoice,
 * no ambiguous boundaries — including matching IRP QR, UPI QR, unknown QR, or no QR) are allowed.
 */
export function evaluateDay6PersistenceGate(
  analysis: MultiInvoiceBoundaryAnalysisResult | null | undefined,
  options?: { action?: Day6PersistenceAction }
): Day6PersistenceGateResult {
  const action: Day6PersistenceAction = options?.action ?? 'manual_save';

  if (!analysis) {
    return {
      blocked: false,
      allowed: true,
      action,
      primaryBlockCategory: 'allowed',
      blockingCategories: [],
      blockingFlags: {
        hasMultipleInvoiceGroups: false,
        hasQrMismatch: false,
        hasMultipleInvoicesOnSamePage: false,
        hasUnresolvedAmbiguousBoundaries: false,
      },
      reasons: [],
      userFacingMessage: '',
    };
  }

  const readableGroupCount = analysis.proposedGroups.filter(
    (g) => !g.hasBlankOrUnreadablePage || g.combinedRawText.trim().length > 0
  ).length;

  const hasMultipleInvoiceGroups =
    Boolean(analysis.hasMultipleInvoiceGroups) || readableGroupCount > 1;

  const hasQrMismatch =
    Boolean(analysis.hasQrMismatch) ||
    analysis.proposedGroups.some(
      (g) =>
        g.qrOcrComparison.status === 'mismatch' ||
        g.qrOcrComparison.status === 'multiple_irp_qrs'
    );

  const hasMultipleInvoicesOnSamePage =
    Boolean(analysis.hasMultipleInvoicesOnSamePage) ||
    analysis.proposedGroups.some((g) => g.possibleMultipleInvoicesOnSamePage);

  const hasUnresolvedAmbiguousBoundaries = analysis.proposedGroups.some(
    (g) =>
      g.boundaryDecision === 'ambiguous_needs_review' ||
      g.decisionCategory === 'ambiguous' ||
      g.pageDecisions.some((pd) => pd.decision === 'ambiguous_needs_review')
  );

  const blockingCategories: Day6ReviewBlockCategory[] = [];
  const reasons: string[] = [];

  if (hasMultipleInvoiceGroups) {
    blockingCategories.push('multiple_invoice_groups');
    reasons.push(
      `Multiple invoice draft groups detected (${Math.max(readableGroupCount, 2)} separate invoices in one PDF). Individual invoice review is required — combined multi-invoice data cannot be saved or approved as a single invoice.`
    );
  }

  if (hasMultipleInvoicesOnSamePage) {
    blockingCategories.push('multiple_invoices_on_same_page');
    reasons.push(
      'Multiple invoices were detected on the same page. Manual review and splitting are required before saving or approving.'
    );
  }

  if (hasUnresolvedAmbiguousBoundaries) {
    blockingCategories.push('ambiguous_boundaries');
    reasons.push(
      'Ambiguous invoice boundaries detected across pages. Verify invoice boundaries before saving or approving as a single invoice.'
    );
  }

  if (hasQrMismatch) {
    blockingCategories.push('qr_ocr_mismatch');
    const conflictFields = Array.from(
      new Set(
        analysis.proposedGroups.flatMap((g) =>
          g.qrOcrComparison.conflictingFields.map((c) => c.field)
        )
      )
    );
    const hasMultiIrp = analysis.proposedGroups.some(
      (g) => g.qrOcrComparison.status === 'multiple_irp_qrs'
    );
    if (conflictFields.length > 0) {
      reasons.push(
        `QR/OCR mismatch detected on ${conflictFields.join(', ')}. Review and reconcile the highlighted invoice field(s) before saving or approving.`
      );
    } else if (hasMultiIrp) {
      reasons.push(
        'Multiple distinct IRP e-invoice QR codes detected in the same invoice scope. Manual review is required before saving or approving.'
      );
    } else {
      reasons.push(
        'QR/OCR discrepancy detected. Review the invoice fields before saving or approving.'
      );
    }
  }

  const blocked = blockingCategories.length > 0;
  const actionVerb =
    action === 'approval'
      ? 'Approval blocked'
      : action === 'export'
      ? 'Export blocked'
      : action === 'auto_save'
      ? 'Auto-save blocked'
      : 'Saving blocked';

  const userFacingMessage = blocked ? `${actionVerb}: ${reasons.join(' ')}` : '';

  return {
    blocked,
    allowed: !blocked,
    action,
    primaryBlockCategory: blocked ? blockingCategories[0] : 'allowed',
    blockingCategories,
    blockingFlags: {
      hasMultipleInvoiceGroups,
      hasQrMismatch,
      hasMultipleInvoicesOnSamePage,
      hasUnresolvedAmbiguousBoundaries,
    },
    reasons,
    userFacingMessage,
  };
}

/**
 * Re-evaluates QR/OCR comparison against live reviewer-edited single-invoice fields
 * so that correcting a misread OCR field (e.g., GSTIN or invoice number) on a single
 * invoice resolves the QR mismatch cleanly without weakening multi-invoice, same-page,
 * or ambiguous-boundary blocks.
 */
export function reevaluateBoundaryAnalysisWithEditorFields(
  analysis: MultiInvoiceBoundaryAnalysisResult | null,
  editorFields: QrOcrPrintedFields
): MultiInvoiceBoundaryAnalysisResult | null {
  if (!analysis) return null;

  const hasStructuralBlock =
    analysis.hasMultipleInvoiceGroups ||
    analysis.hasMultipleInvoicesOnSamePage ||
    analysis.proposedGroups.some(
      (g) =>
        g.boundaryDecision === 'ambiguous_needs_review' ||
        g.decisionCategory === 'ambiguous' ||
        g.pageDecisions.some((pd) => pd.decision === 'ambiguous_needs_review')
    );

  // Never allow single-editor field edits to clear multi-invoice, same-page, or ambiguous blocks
  if (hasStructuralBlock || analysis.proposedGroups.length !== 1) {
    return analysis;
  }

  const group = analysis.proposedGroups[0];
  if (!group || group.qrCandidates.length === 0) {
    return analysis;
  }

  const updatedComparison = compareQrEvidenceWithOcr({
    qrCandidates: group.qrCandidates,
    ocrFields: {
      supplierGstin: editorFields.supplierGstin || group.detectedHeaderSummary.supplierGstin,
      buyerGstin: editorFields.buyerGstin || group.detectedHeaderSummary.buyerGstin,
      invoiceNumber: editorFields.invoiceNumber || group.detectedHeaderSummary.invoiceNumber,
      invoiceDate: editorFields.invoiceDate || group.detectedHeaderSummary.invoiceDate,
      documentType: editorFields.documentType || group.detectedHeaderSummary.documentType,
      irn: editorFields.irn || group.detectedHeaderSummary.irn,
      grandTotal:
        typeof editorFields.grandTotal === 'number' && editorFields.grandTotal > 0
          ? editorFields.grandTotal
          : group.detectedHeaderSummary.grandTotal,
      hsnCodes:
        editorFields.hsnCodes && editorFields.hsnCodes.length > 0
          ? editorFields.hsnCodes
          : group.detectedHeaderSummary.hsnCodes,
    },
  });

  const nonQrReviewReasons = group.reviewReasons.filter(
    (r) => !/QR\/OCR mismatch|Multiple distinct IRP e-invoice QR/i.test(r)
  );
  const nextGroupReviewReasons = updatedComparison.needsReview
    ? Array.from(new Set([...nonQrReviewReasons, ...updatedComparison.warnings]))
    : nonQrReviewReasons;

  const nextGroupNeedsReview =
    nextGroupReviewReasons.length > 0 ||
    group.pageDecisions.some((d) => d.needsReview) ||
    updatedComparison.needsReview ||
    group.decisionCategory === 'ambiguous' ||
    group.decisionCategory === 'low';

  const updatedGroup: ProposedInvoiceDraftGroup = {
    ...group,
    qrOcrComparison: updatedComparison,
    reviewReasons: nextGroupReviewReasons,
    needsReview: nextGroupNeedsReview,
  };

  const nextHasQrMismatch =
    updatedComparison.status === 'mismatch' || updatedComparison.status === 'multiple_irp_qrs';
  const nextRequiresManualReview =
    analysis.hasMultipleInvoiceGroups ||
    nextHasQrMismatch ||
    analysis.hasMultipleInvoicesOnSamePage ||
    analysis.hasBlankOrUnreadablePages ||
    updatedGroup.needsReview;

  return {
    ...analysis,
    proposedGroups: [updatedGroup],
    hasQrMismatch: nextHasQrMismatch,
    requiresManualReview: nextRequiresManualReview,
    reviewSummaryReasons: nextGroupReviewReasons,
  };
}

// ============================================================================
// Phase 3: Batch Queue Persistence Outcome Resolution
// ============================================================================

export type BatchPersistenceOutcome =
  | 'saved'
  | 'manual_review_required'
  | 'save_blocked'
  | 'partially_completed'
  | 'failed';

export interface BatchItemResolution {
  status: 'completed' | 'completed_with_warnings' | 'error';
  persistenceOutcome: BatchPersistenceOutcome;
  savedToMaster: boolean;
  stageLabel: string;
  reviewReasons: string[];
}

/**
 * Deterministically derives batch queue status, persistence outcome, and user-facing
 * stage label from actual persistence results and Day 6 review-gate evaluation.
 *
 * Guarantees `"Added to Master Excel Sheet"` is NEVER emitted unless persistence
 * actually succeeded and the Day 6 review gate did not block the document.
 */
export function resolveBatchPersistenceOutcome(params: {
  shouldAutoSave: boolean;
  persistedToMaster: boolean;
  completedPages: number;
  failedPages: number;
  totalPages?: number;
  completedWithWarnings: boolean;
  boundaryAnalysis?: MultiInvoiceBoundaryAnalysisResult | null;
  errorMessage?: string;
}): BatchItemResolution {
  const {
    shouldAutoSave,
    persistedToMaster,
    completedPages,
    failedPages,
    completedWithWarnings,
    boundaryAnalysis,
    errorMessage,
  } = params;

  if (errorMessage || (completedPages === 0 && failedPages > 0)) {
    return {
      status: 'error',
      persistenceOutcome: 'failed',
      savedToMaster: false,
      stageLabel: errorMessage ? `OCR failed: ${errorMessage}` : 'OCR failed — no readable pages extracted',
      reviewReasons: errorMessage ? [errorMessage] : ['No readable pages extracted.'],
    };
  }

  const gate = evaluateDay6PersistenceGate(boundaryAnalysis, { action: 'auto_save' });
  const reviewReasons = Array.from(
    new Set([
      ...gate.reasons,
      ...(boundaryAnalysis?.reviewSummaryReasons || []),
    ])
  );

  // Blocked by Day 6 gate (multi-invoice, QR mismatch, same-page multi-invoice, ambiguous boundaries)
  if (gate.blocked) {
    const shortTag =
      gate.primaryBlockCategory === 'multiple_invoice_groups'
        ? 'multiple invoices detected'
        : gate.primaryBlockCategory === 'qr_ocr_mismatch'
        ? 'QR/OCR mismatch'
        : gate.primaryBlockCategory === 'multiple_invoices_on_same_page'
        ? 'multiple invoices on same page'
        : 'ambiguous invoice boundaries';

    if (failedPages > 0) {
      return {
        status: 'completed_with_warnings',
        persistenceOutcome: 'partially_completed',
        savedToMaster: false,
        stageLabel: `OCR partially completed (${completedPages} extracted, ${failedPages} failed) — save blocked pending review (${shortTag})`,
        reviewReasons,
      };
    }

    return {
      status: 'completed_with_warnings',
      persistenceOutcome: 'save_blocked',
      savedToMaster: false,
      stageLabel: `OCR completed — save blocked pending review (${shortTag})`,
      reviewReasons,
    };
  }

  // Partially completed multipage PDF (some pages failed)
  if (failedPages > 0) {
    return {
      status: 'completed_with_warnings',
      persistenceOutcome: 'partially_completed',
      savedToMaster: Boolean(persistedToMaster),
      stageLabel: persistedToMaster
        ? `OCR partially completed (${completedPages} extracted, ${failedPages} failed) — saved as Pending Review`
        : `OCR partially completed (${completedPages} extracted, ${failedPages} failed) — manual review required`,
      reviewReasons,
    };
  }

  // Completed with non-blocking warnings (e.g. blank page notice or local fallback OCR)
  if (completedWithWarnings || boundaryAnalysis?.requiresManualReview) {
    return {
      status: 'completed_with_warnings',
      persistenceOutcome: 'manual_review_required',
      savedToMaster: Boolean(persistedToMaster),
      stageLabel: persistedToMaster
        ? 'OCR completed — manual review required (saved as Pending Review)'
        : 'OCR completed — manual review required (not saved yet)',
      reviewReasons,
    };
  }

  // Cleanly saved to Master Sheet
  if (persistedToMaster) {
    return {
      status: 'completed',
      persistenceOutcome: 'saved',
      savedToMaster: true,
      stageLabel: 'Added to Master Excel Sheet',
      reviewReasons: [],
    };
  }

  // Clean OCR without auto-save enabled
  return {
    status: 'completed',
    persistenceOutcome: 'manual_review_required',
    savedToMaster: false,
    stageLabel: shouldAutoSave
      ? 'OCR completed — manual review required (not saved)'
      : 'OCR completed — manual review required (auto-save off)',
    reviewReasons: [],
  };
}

// ============================================================================
// Phase 4: Read-Only Batch Inspection Isolation Contract
// ============================================================================

export interface InspectedBatchBoundarySelection {
  itemId: string;
  fileName: string;
  analysis: MultiInvoiceBoundaryAnalysisResult;
}

export interface BatchInspectionIsolationState {
  editorBoundaryAnalysis: MultiInvoiceBoundaryAnalysisResult | null;
  inspectedBatchItem: InspectedBatchBoundarySelection | null;
}

/**
 * Pure state transition helper ensuring that clicking "Inspect N Draft Group(s)"
 * on any item in the Batch Queue populates only the read-only `inspectedBatchItem`
 * view state and NEVER mutates or replaces the active editor's `editorBoundaryAnalysis`
 * (or its derived `evaluateDay6PersistenceGate` blocking verdict).
 */
export function selectBatchItemForInspection(
  state: BatchInspectionIsolationState,
  selection: InspectedBatchBoundarySelection | null
): BatchInspectionIsolationState {
  return {
    editorBoundaryAnalysis: state.editorBoundaryAnalysis,
    inspectedBatchItem: selection,
  };
}


