import type { DocType, NoSQLBillItem, NoSQLBillRecord } from './App';
import {
  reconstructLineItemsFromDocument,
  stripInternalLineItemMetaForExport,
} from './lineItemReconciliation';

export type ExtractionSourceLayer =
  | 'pdf_text_layer'
  | 'gemini_vision'
  | 'tesseract_ocr'
  | 'fallback_parser'
  | 'manual_edit'
  | 'unknown';

export type ConfidenceSource =
  | 'model_reported'
  | 'tesseract_reported'
  | 'rule_derived'
  | 'unavailable';

export type EvidenceVerificationStatus =
  | 'exact_text_match'
  | 'normalized_text_match'
  | 'model_supplied_unverified'
  | 'unavailable';

export type CoordinateSystem =
  | 'pdf_points_bottom_left'
  | 'tesseract_image_pixels_top_left';

export interface EvidenceBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  coordinateSystem: CoordinateSystem;
  pageWidth?: number;
  pageHeight?: number;
}

export interface FieldEvidenceRecord {
  sourceLayer: ExtractionSourceLayer;
  pageNumber?: number;
  evidenceSnippet?: string;
  boundingBox?: EvidenceBoundingBox;
  confidenceValue?: number;
  confidenceSource: ConfidenceSource;
  isCalibrated: false;
  evidenceVerification: EvidenceVerificationStatus;
  userEdited: boolean;
  originalExtractedValue?: string;
  originalSourceLayer?: Exclude<ExtractionSourceLayer, 'manual_edit'>;
  editedAt?: string;
}

export type FieldEvidenceMap = Record<string, FieldEvidenceRecord>;

export interface PdfEvidenceChunk {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  text: string;
}

export interface PdfEvidenceLine {
  pageNumber: number;
  text: string;
  boundingBox: EvidenceBoundingBox;
  chunks?: PdfEvidenceChunk[];
}

export interface PdfPageEvidence {
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  formattedText: string;
  lines: PdfEvidenceLine[];
}

export interface TesseractEvidenceLine {
  pageNumber: number;
  text: string;
  confidence?: number;
  boundingBox?: EvidenceBoundingBox;
}

export interface TesseractPageEvidence {
  pageNumber: number;
  text: string;
  pageConfidence?: number;
  imageWidth?: number;
  imageHeight?: number;
  lines: TesseractEvidenceLine[];
}

export interface RawGeminiFieldEvidenceEntry {
  snippet?: unknown;
  evidenceSnippet?: unknown;
  pageNumber?: unknown;
  page?: unknown;
  confidence?: unknown;
  confidenceValue?: unknown;
}

export const CORE_HEADER_EVIDENCE_KEYS = [
  'shopName',
  'sellerGstin',
  'buyerName',
  'buyerGstin',
  'invoiceNumber',
  'billDate',
  'placeOfSupply',
  'voucherType',
  'paymentMode',
] as const;

export const TOTALS_EVIDENCE_KEYS = [
  'subtotal',
  'cgstAmount',
  'sgstAmount',
  'igstAmount',
  'taxAmount',
  'discountAmount',
  'grandTotal',
] as const;

export const EXTENDED_EVIDENCE_KEYS = [
  'irn',
  'ewayBillNo',
  'eInvoiceQr',
  'supplierPan',
  'supplierAddress',
  'supplierState',
  'buyerAddress',
  'buyerState',
  'poNumber',
  'dueDate',
  'paymentTerms',
  'currency',
  'otherCharges',
  'roundOff',
  'bankName',
  'bankAccountNo',
  'bankIfsc',
  'isBillOfEntry',
  'boeNumber',
  'boeDate',
  'portCode',
] as const;

export const ALL_SCALAR_EVIDENCE_KEYS = [
  ...CORE_HEADER_EVIDENCE_KEYS,
  ...TOTALS_EVIDENCE_KEYS,
  ...EXTENDED_EVIDENCE_KEYS,
] as const;

export const FIELD_LOW_CONFIDENCE_THRESHOLD = 75;
const MAX_SNIPPET_LENGTH = 180;

// ---------------------------------------------------------------------------
// Explicit, Honest Human-Readable Labels (NEVER label confidence as accuracy)
// ---------------------------------------------------------------------------

export function formatSourceLayerLabel(sourceLayer: ExtractionSourceLayer): string {
  switch (sourceLayer) {
    case 'pdf_text_layer':
      return 'Embedded PDF Text Layer';
    case 'gemini_vision':
      return 'Gemini Vision Model';
    case 'tesseract_ocr':
      return 'Tesseract OCR Engine';
    case 'fallback_parser':
      return 'Deterministic Fallback Parser';
    case 'manual_edit':
      return 'Manually corrected';
    default:
      return 'Unknown source';
  }
}

export function formatConfidenceLabel(record: Pick<FieldEvidenceRecord, 'confidenceValue' | 'confidenceSource' | 'isCalibrated'>): string {
  if (
    typeof record.confidenceValue !== 'number' ||
    !Number.isFinite(record.confidenceValue) ||
    record.confidenceSource === 'unavailable'
  ) {
    return 'Confidence unavailable';
  }
  const rounded = Number(record.confidenceValue.toFixed(1));
  switch (record.confidenceSource) {
    case 'model_reported':
      return `Model-reported confidence — uncalibrated (${rounded}/100)`;
    case 'tesseract_reported':
      return `OCR-engine confidence — not document accuracy (${rounded}/100)`;
    case 'rule_derived':
      return `Rule-derived score — uncalibrated (${rounded}/100)`;
    default:
      return 'Confidence unavailable';
  }
}

export function formatVerificationLabel(status: EvidenceVerificationStatus): string {
  switch (status) {
    case 'exact_text_match':
      return 'Verified — exact source text match';
    case 'normalized_text_match':
      return 'Verified — normalized source text match';
    case 'model_supplied_unverified':
      return 'Model-supplied snippet — not independently verified';
    default:
      return 'Evidence unavailable';
  }
}

export function formatBoundingBoxLabel(bbox: EvidenceBoundingBox): string {
  const unit = bbox.coordinateSystem === 'pdf_points_bottom_left' ? 'pt (PDF bottom-left)' : 'px (image top-left)';
  const dims =
    typeof bbox.pageWidth === 'number' && typeof bbox.pageHeight === 'number'
      ? ` on ${Math.round(bbox.pageWidth)}×${Math.round(bbox.pageHeight)}`
      : '';
  return `x=${Math.round(bbox.x)}, y=${Math.round(bbox.y)}, w=${Math.round(bbox.width)}, h=${Math.round(bbox.height)} ${unit}${dims}`;
}

// ---------------------------------------------------------------------------
// Sanitization & Normalization Helpers
// ---------------------------------------------------------------------------

function clampSnippet(text: unknown, maxLen = MAX_SNIPPET_LENGTH): string | undefined {
  if (typeof text !== 'string') return undefined;
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return undefined;
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen - 1)}…` : normalized;
}

function parseValidPageNumber(val: unknown, maxPageCount?: number): number | undefined {
  const num = typeof val === 'number' ? val : typeof val === 'string' && /^\d+$/.test(val.trim()) ? Number(val.trim()) : NaN;
  if (!Number.isInteger(num) || num < 1) return undefined;
  if (typeof maxPageCount === 'number' && maxPageCount >= 1 && num > maxPageCount) {
    return undefined;
  }
  return num;
}

/**
 * Strictly validates a supplied 0..100 confidence score.
 * - Preserves 0 as 0 when 0 is explicitly supplied.
 * - Preserves valid finite numbers in [0, 100].
 * - Rejects undefined, null, empty strings, booleans, NaN/Infinity, and out-of-range (< 0 or > 100) values as null.
 */
export function parseSuppliedConfidenceScore(val: unknown): number | null {
  if (val === undefined || val === null || val === '' || typeof val === 'boolean') {
    return null;
  }
  const num =
    typeof val === 'number'
      ? val
      : typeof val === 'string' && val.trim() !== ''
      ? Number(val.trim())
      : NaN;
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return null;
  }
  return Number(num.toFixed(1));
}

/**
 * Normalizes any global confidence score to the application's numeric contract [0, 100]:
 * - Valid supplied score in [0, 100] (including 0) is preserved.
 * - Missing, null, non-numeric, or out-of-range (< 0 or > 100) confidence becomes 0 (unavailable),
 *   never 92 or 100.
 */
export function normalizeGlobalConfidenceScore(val: unknown): number {
  const supplied = parseSuppliedConfidenceScore(val);
  return supplied !== null ? supplied : 0;
}

/**
 * Normalizes the top-level confidence on a parsed Gemini extraction payload without
 * fabricating a default score (such as 92 or 100) when confidence is omitted, null,
 * zero, non-numeric, or out-of-range.
 */
export function normalizeGeminiExtractionConfidence<T extends Record<string, unknown>>(
  rawPayload: T | null | undefined
): (Omit<T, 'confidence' | 'confidenceSource'> & {
  confidence: number;
  confidenceSource: ConfidenceSource;
}) | null {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return null;
  }
  const supplied = parseSuppliedConfidenceScore(rawPayload.confidence);
  const normalizedConfidence = supplied !== null ? supplied : 0;
  const confidenceSource: ConfidenceSource =
    supplied !== null && supplied > 0 ? 'model_reported' : 'unavailable';
  return {
    ...rawPayload,
    confidence: normalizedConfidence,
    confidenceSource,
  };
}

function parseValidConfidence(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '' || typeof val === 'boolean') {
    return undefined;
  }
  let num = typeof val === 'number' ? val : typeof val === 'string' && val.trim() ? Number(val.trim()) : NaN;
  if (!Number.isFinite(num)) return undefined;
  // Support 0..1 probability scale only if strictly between 0 and 1 (exclusive of 0 and 1)
  if (num > 0 && num < 1) {
    num = num * 100;
  }
  if (num < 0 || num > 100) return undefined;
  return Number(num.toFixed(1));
}

function sanitizeBoundingBox(raw: unknown): EvidenceBoundingBox | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const b = raw as Record<string, unknown>;
  const x = Number(b.x);
  const y = Number(b.y);
  const width = Number(b.width);
  const height = Number(b.height);
  const cs = b.coordinateSystem;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    (cs !== 'pdf_points_bottom_left' && cs !== 'tesseract_image_pixels_top_left')
  ) {
    return undefined;
  }
  const pageWidth = Number(b.pageWidth);
  const pageHeight = Number(b.pageHeight);
  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
    coordinateSystem: cs,
    ...(Number.isFinite(pageWidth) && pageWidth > 0 ? { pageWidth: Number(pageWidth.toFixed(2)) } : {}),
    ...(Number.isFinite(pageHeight) && pageHeight > 0 ? { pageHeight: Number(pageHeight.toFixed(2)) } : {}),
  };
}

function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[₹$,]/g, '')
    .replace(/[\s\-_/:.|]+/g, '')
    .trim();
}

function buildValueSearchCandidates(value: unknown): string[] {
  if (value === null || value === undefined || typeof value === 'boolean') return [];
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return [];
    const fixed2 = value.toFixed(2);
    const plain = String(value);
    const commaFormatted = value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const commaPlain = value.toLocaleString('en-IN');
    return Array.from(new Set([fixed2, plain, commaFormatted, commaPlain].filter((s) => s.length >= 2)));
  }
  const str = String(value).trim();
  if (!str) return [];
  const candidates = [str];
  // ISO date YYYY-MM-DD -> also match DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    candidates.push(`${d}/${m}/${y}`, `${d}-${m}-${y}`, `${d}.${m}.${y}`);
  }
  return candidates;
}

function matchValueAgainstLines<T extends { text: string }>(
  lines: T[],
  value: unknown,
  preferredSnippet?: string
): { line: T; verification: 'exact_text_match' | 'normalized_text_match' } | null {
  if (lines.length === 0) return null;
  const candidates = buildValueSearchCandidates(value);
  if (candidates.length === 0 && !preferredSnippet) return null;

  // 1) Exact match on preferred snippet (when provided)
  if (preferredSnippet && preferredSnippet.trim().length >= 3) {
    const trimmedPref = preferredSnippet.trim();
    const exactPref = lines.find((l) => l.text.includes(trimmedPref) || trimmedPref.includes(l.text));
    if (exactPref) {
      return { line: exactPref, verification: 'exact_text_match' };
    }
  }

  // 2) Exact substring match on candidate value
  for (const cand of candidates) {
    if (cand.length < 2) continue;
    const found = lines.find((l) => l.text.includes(cand));
    if (found) {
      return { line: found, verification: 'exact_text_match' };
    }
  }

  // 3) Case-insensitive / punctuation-normalized match
  for (const cand of candidates) {
    const normCand = normalizeForMatch(cand);
    if (normCand.length < 3) continue;
    const found = lines.find((l) => normalizeForMatch(l.text).includes(normCand));
    if (found) {
      return { line: found, verification: 'normalized_text_match' };
    }
  }

  if (preferredSnippet) {
    const normPref = normalizeForMatch(preferredSnippet);
    if (normPref.length >= 5) {
      const found = lines.find((l) => {
        const normLine = normalizeForMatch(l.text);
        return normLine.includes(normPref) || (normLine.length >= 5 && normPref.includes(normLine));
      });
      if (found) {
        return { line: found, verification: 'normalized_text_match' };
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// 1. Embedded PDF Text Layer Extractor (preserves pdfjs-dist coordinates & page dims)
// ---------------------------------------------------------------------------

export function extractStructuredPdfPageEvidence(params: {
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  items: Array<{ str?: unknown; transform?: unknown; width?: unknown; height?: unknown }>;
}): PdfPageEvidence {
  const { pageNumber, pageWidth, pageHeight, items } = params;
  const validItems = (items || []).filter(
    (it) => typeof it?.str === 'string' && it.str.length > 0 && Array.isArray(it.transform)
  );
  if (validItems.length === 0) {
    return { pageNumber, pageWidth, pageHeight, formattedText: '', lines: [] };
  }

  interface PdfChunk {
    x: number;
    y: number;
    width: number;
    height: number;
    fontSize: number;
    text: string;
  }

  interface LineBucket {
    y: number;
    fontSize: number;
    chunks: PdfChunk[];
  }

  const buckets: LineBucket[] = [];

  for (const item of validItems) {
    const text = String(item.str);
    if (!text.trim() && text.length === 0) continue;
    const transform = item.transform as number[];
    const x = Number(transform[4]) || 0;
    const y = Number(transform[5]) || 0;
    const fontSize = Math.max(6, Math.abs(Number(transform[0]) || Number(item.height) || 10));
    const width = Number(item.width) > 0 ? Number(item.width) : text.length * fontSize * 0.52;
    const height = Number(item.height) > 0 ? Number(item.height) : fontSize;

    const tolerance = Math.max(3.5, fontSize * 0.42);
    let bucket = buckets.find((b) => Math.abs(b.y - y) <= tolerance);
    if (!bucket) {
      bucket = { y, fontSize, chunks: [] };
      buckets.push(bucket);
    }
    bucket.chunks.push({ x, y, width, height, fontSize, text });
  }

  // Sort top-to-bottom (descending Y in PDF bottom-left coordinate space)
  buckets.sort((a, b) => b.y - a.y);

  const formattedLines: string[] = [];
  const evidenceLines: PdfEvidenceLine[] = [];
  let prevLineY: number | null = null;

  for (const line of buckets) {
    line.chunks.sort((a, b) => a.x - b.x);
    let lineStr = '';
    let prevRightX: number | null = null;
    let minX = Infinity;
    let minY = Infinity;
    let maxRight = -Infinity;
    let maxTop = -Infinity;

    for (const chunk of line.chunks) {
      if (prevRightX !== null) {
        const gap = chunk.x - prevRightX;
        if (gap > chunk.fontSize * 2.4) {
          lineStr += '  |  ';
        } else if (gap > chunk.fontSize * 0.22) {
          if (!lineStr.endsWith(' ') && !chunk.text.startsWith(' ')) {
            lineStr += ' ';
          }
        }
      }
      lineStr += chunk.text;
      prevRightX = chunk.x + chunk.width;
      if (chunk.text.trim().length > 0) {
        minX = Math.min(minX, chunk.x);
        minY = Math.min(minY, chunk.y);
        maxRight = Math.max(maxRight, chunk.x + chunk.width);
        maxTop = Math.max(maxTop, chunk.y + chunk.height);
      }
    }

    const trimmed = lineStr.replace(/\s+\|\s+$/g, '').trim();
    if (trimmed) {
      if (prevLineY !== null && prevLineY - line.y > line.fontSize * 2.2) {
        formattedLines.push('');
      }
      formattedLines.push(trimmed);
      prevLineY = line.y;

      const boxWidth = Math.max(1, maxRight - minX);
      const boxHeight = Math.max(1, maxTop - minY);
      if (Number.isFinite(minX) && Number.isFinite(minY)) {
        evidenceLines.push({
          pageNumber,
          text: trimmed,
          boundingBox: {
            x: Number(minX.toFixed(2)),
            y: Number(minY.toFixed(2)),
            width: Number(boxWidth.toFixed(2)),
            height: Number(boxHeight.toFixed(2)),
            coordinateSystem: 'pdf_points_bottom_left',
            ...(pageWidth > 0 ? { pageWidth: Number(pageWidth.toFixed(2)) } : {}),
            ...(pageHeight > 0 ? { pageHeight: Number(pageHeight.toFixed(2)) } : {}),
          },
          chunks: line.chunks
            .filter((ch) => ch.text.trim().length > 0)
            .map((ch) => ({
              x: Number(ch.x.toFixed(2)),
              y: Number(ch.y.toFixed(2)),
              width: Number(ch.width.toFixed(2)),
              height: Number(ch.height.toFixed(2)),
              fontSize: Number(ch.fontSize.toFixed(2)),
              text: ch.text,
            })),
        });
      }
    }
  }

  return {
    pageNumber,
    pageWidth,
    pageHeight,
    formattedText: formattedLines.join('\n'),
    lines: evidenceLines,
  };
}

// ---------------------------------------------------------------------------
// 2. Tesseract.js Evidence Normalization (actual returned confidence & bbox only)
// ---------------------------------------------------------------------------

export function buildTesseractPageEvidence(params: {
  pageNumber: number;
  data: {
    text?: string;
    confidence?: number;
    lines?: Array<{
      text?: string;
      confidence?: number;
      bbox?: { x0?: number; y0?: number; x1?: number; y1?: number };
    }>;
    words?: Array<{
      text?: string;
      confidence?: number;
      bbox?: { x0?: number; y0?: number; x1?: number; y1?: number };
    }>;
  } | null | undefined;
  imageWidth?: number;
  imageHeight?: number;
}): TesseractPageEvidence {
  const { pageNumber, data, imageWidth, imageHeight } = params;
  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  const pageConfidence = parseValidConfidence(data?.confidence);
  const lines: TesseractEvidenceLine[] = [];

  if (Array.isArray(data?.lines)) {
    for (const rawLine of data.lines) {
      const lineText = typeof rawLine?.text === 'string' ? rawLine.text.replace(/\s+/g, ' ').trim() : '';
      if (!lineText) continue;
      const conf = parseValidConfidence(rawLine.confidence);
      const b = rawLine.bbox;
      let boundingBox: EvidenceBoundingBox | undefined;
      if (
        b &&
        Number.isFinite(Number(b.x0)) &&
        Number.isFinite(Number(b.y0)) &&
        Number.isFinite(Number(b.x1)) &&
        Number.isFinite(Number(b.y1))
      ) {
        const x0 = Number(b.x0);
        const y0 = Number(b.y0);
        const x1 = Number(b.x1);
        const y1 = Number(b.y1);
        if (x1 > x0 && y1 > y0) {
          boundingBox = {
            x: Number(x0.toFixed(2)),
            y: Number(y0.toFixed(2)),
            width: Number((x1 - x0).toFixed(2)),
            height: Number((y1 - y0).toFixed(2)),
            coordinateSystem: 'tesseract_image_pixels_top_left',
            ...(typeof imageWidth === 'number' && imageWidth > 0 ? { pageWidth: imageWidth } : {}),
            ...(typeof imageHeight === 'number' && imageHeight > 0 ? { pageHeight: imageHeight } : {}),
          };
        }
      }
      lines.push({
        pageNumber,
        text: lineText,
        ...(conf !== undefined ? { confidence: conf } : {}),
        ...(boundingBox ? { boundingBox } : {}),
      });
    }
  }

  return {
    pageNumber,
    text,
    ...(pageConfidence !== undefined ? { pageConfidence } : {}),
    ...(typeof imageWidth === 'number' && imageWidth > 0 ? { imageWidth } : {}),
    ...(typeof imageHeight === 'number' && imageHeight > 0 ? { imageHeight } : {}),
    lines,
  };
}

// ---------------------------------------------------------------------------
// 3. Gemini Vision Field-Level Provenance Builder
//    - Never invents page numbers, coordinates, or confidence scores
//    - Never marks model-supplied snippet as independently verified unless
//      confirmed against an actual independent source layer (PDF text / Tesseract)
// ---------------------------------------------------------------------------

export function buildGeminiFieldEvidenceMap(params: {
  extractedValues: Record<string, unknown>;
  items: NoSQLBillItem[];
  rawModelFieldEvidence?: Record<string, RawGeminiFieldEvidenceEntry> | null;
  pdfPages?: PdfPageEvidence[];
  tesseractPages?: TesseractPageEvidence[];
  totalPages?: number;
}): FieldEvidenceMap {
  const {
    extractedValues,
    items,
    rawModelFieldEvidence,
    pdfPages = [],
    tesseractPages = [],
    totalPages,
  } = params;

  const allPdfLines: PdfEvidenceLine[] = pdfPages.flatMap((p) => p.lines);
  const allTesseractLines: TesseractEvidenceLine[] = tesseractPages.flatMap((p) => p.lines);
  const modelMap =
    rawModelFieldEvidence && typeof rawModelFieldEvidence === 'object' && !Array.isArray(rawModelFieldEvidence)
      ? rawModelFieldEvidence
      : {};

  const result: FieldEvidenceMap = {};

  const buildForField = (fieldKey: string, value: unknown) => {
    const hasValue =
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      (typeof value === 'string' && value.trim().length > 0);
    if (!hasValue) return;

    const rawEntry = modelMap[fieldKey] || undefined;
    const modelSnippet = clampSnippet(rawEntry?.snippet ?? rawEntry?.evidenceSnippet);
    const modelPage = parseValidPageNumber(rawEntry?.pageNumber ?? rawEntry?.page, totalPages);
    const modelConf = parseValidConfidence(rawEntry?.confidence ?? rawEntry?.confidenceValue);

    // 1) Cross-check against independent embedded PDF text layer if present
    if (allPdfLines.length > 0) {
      const pdfMatch = matchValueAgainstLines(allPdfLines, value, modelSnippet);
      if (pdfMatch) {
        result[fieldKey] = {
          sourceLayer: 'pdf_text_layer',
          pageNumber: pdfMatch.line.pageNumber,
          evidenceSnippet: clampSnippet(pdfMatch.line.text),
          boundingBox: pdfMatch.line.boundingBox,
          ...(modelConf !== undefined ? { confidenceValue: modelConf } : {}),
          confidenceSource: modelConf !== undefined ? 'model_reported' : 'unavailable',
          isCalibrated: false,
          evidenceVerification: pdfMatch.verification,
          userEdited: false,
        };
        return;
      }
    }

    // 2) Cross-check against independent Tesseract OCR lines if present
    if (allTesseractLines.length > 0) {
      const ocrMatch = matchValueAgainstLines(allTesseractLines, value, modelSnippet);
      if (ocrMatch) {
        const useModelConf = modelConf !== undefined;
        const useOcrConf = !useModelConf && ocrMatch.line.confidence !== undefined;
        result[fieldKey] = {
          sourceLayer: 'gemini_vision',
          pageNumber: ocrMatch.line.pageNumber,
          evidenceSnippet: clampSnippet(ocrMatch.line.text),
          ...(ocrMatch.line.boundingBox ? { boundingBox: ocrMatch.line.boundingBox } : {}),
          ...(useModelConf
            ? { confidenceValue: modelConf }
            : useOcrConf
            ? { confidenceValue: ocrMatch.line.confidence }
            : {}),
          confidenceSource: useModelConf
            ? 'model_reported'
            : useOcrConf
            ? 'tesseract_reported'
            : 'unavailable',
          isCalibrated: false,
          evidenceVerification: ocrMatch.verification,
          userEdited: false,
        };
        return;
      }
    }

    // 3) Model-only extraction (no independent PDF text layer or Tesseract confirmation).
    //    CRITICAL: Model-supplied snippets remain `model_supplied_unverified`, NEVER verified!
    result[fieldKey] = {
      sourceLayer: 'gemini_vision',
      ...(modelPage !== undefined ? { pageNumber: modelPage } : {}),
      ...(modelSnippet !== undefined ? { evidenceSnippet: modelSnippet } : {}),
      ...(modelConf !== undefined ? { confidenceValue: modelConf } : {}),
      confidenceSource: modelConf !== undefined ? 'model_reported' : 'unavailable',
      isCalibrated: false,
      evidenceVerification: modelSnippet !== undefined ? 'model_supplied_unverified' : 'unavailable',
      userEdited: false,
    };
  };

  for (const key of ALL_SCALAR_EVIDENCE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(extractedValues, key)) {
      buildForField(key, extractedValues[key]);
    }
  }

  items.forEach((item, idx) => {
    const itemKey = `items[${idx}]`;
    buildForField(itemKey, item.itemName);
  });

  return result;
}

// ---------------------------------------------------------------------------
// 4. Deterministic Fallback Parser WITH Real Supporting-Line Provenance
//    - Never fabricates confidence values
//    - Retains exact supporting line / fragment
//    - Associates real PDF coordinates or Tesseract confidence/bbox when available
// ---------------------------------------------------------------------------

export interface FallbackBillParseResult {
  docType: DocType;
  shopName: string;
  sellerGstin: string;
  buyerName: string;
  buyerGstin: string;
  invoiceNumber: string;
  billDate: string;
  placeOfSupply: string;
  voucherType: string;
  paymentMode: string;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxAmount: number;
  discountAmount: number;
  grandTotal: number;
  extraHeaderFields: Record<string, string>;
  billItems: NoSQLBillItem[];
  fieldEvidence: FieldEvidenceMap;
}

function findContainingRawLine(lines: string[], snippetOrMatch: string): string | undefined {
  const trimmed = snippetOrMatch.trim();
  if (!trimmed) return undefined;
  const exact = lines.find((l) => l.includes(trimmed));
  if (exact) return exact;
  const lower = trimmed.toLowerCase();
  return lines.find((l) => l.toLowerCase().includes(lower)) || trimmed;
}

export function buildFallbackFieldEvidence(params: {
  matchedSnippets: Record<string, string | undefined>;
  values: Record<string, unknown>;
  pdfPages?: PdfPageEvidence[];
  tesseractPages?: TesseractPageEvidence[];
  fallbackSourceLayer?: 'fallback_parser' | 'tesseract_ocr' | 'pdf_text_layer';
}): FieldEvidenceMap {
  const {
    matchedSnippets,
    values,
    pdfPages = [],
    tesseractPages = [],
    fallbackSourceLayer = 'fallback_parser',
  } = params;

  const allPdfLines = pdfPages.flatMap((p) => p.lines);
  const allTesseractLines = tesseractPages.flatMap((p) => p.lines);
  const out: FieldEvidenceMap = {};

  for (const [fieldKey, rawSnippet] of Object.entries(matchedSnippets)) {
    const snippet = clampSnippet(rawSnippet);
    const val = values[fieldKey];

    // If no supporting text matched (e.g. defaulted invoice number or today's date), mark unavailable
    if (!snippet) {
      out[fieldKey] = {
        sourceLayer: fallbackSourceLayer,
        confidenceSource: 'unavailable',
        isCalibrated: false,
        evidenceVerification: 'unavailable',
        userEdited: false,
      };
      continue;
    }

    // 1) Resolve against actual PDF text layer coordinates & page number
    if (allPdfLines.length > 0) {
      const pdfMatch = matchValueAgainstLines(allPdfLines, val, snippet);
      if (pdfMatch) {
        out[fieldKey] = {
          sourceLayer: 'pdf_text_layer',
          pageNumber: pdfMatch.line.pageNumber,
          evidenceSnippet: clampSnippet(pdfMatch.line.text),
          boundingBox: pdfMatch.line.boundingBox,
          confidenceSource: 'unavailable',
          isCalibrated: false,
          evidenceVerification: pdfMatch.verification,
          userEdited: false,
        };
        continue;
      }
    }

    // 2) Resolve against actual Tesseract OCR lines (real returned confidence & bbox only)
    if (allTesseractLines.length > 0) {
      const ocrMatch = matchValueAgainstLines(allTesseractLines, val, snippet);
      if (ocrMatch) {
        out[fieldKey] = {
          sourceLayer: 'tesseract_ocr',
          pageNumber: ocrMatch.line.pageNumber,
          evidenceSnippet: clampSnippet(ocrMatch.line.text),
          ...(ocrMatch.line.boundingBox ? { boundingBox: ocrMatch.line.boundingBox } : {}),
          ...(ocrMatch.line.confidence !== undefined ? { confidenceValue: ocrMatch.line.confidence } : {}),
          confidenceSource: ocrMatch.line.confidence !== undefined ? 'tesseract_reported' : 'unavailable',
          isCalibrated: false,
          evidenceVerification: ocrMatch.verification,
          userEdited: false,
        };
        continue;
      }
    }

    // 3) Pure deterministic fallback parser evidence (never fabricates confidence, page, or bbox)
    out[fieldKey] = {
      sourceLayer: 'fallback_parser',
      evidenceSnippet: snippet,
      confidenceSource: 'unavailable',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    };
  }

  return out;
}

export function parseFallbackBillWithEvidence(
  rawText: string,
  fileName: string,
  options?: {
    pdfPages?: PdfPageEvidence[];
    tesseractPages?: TesseractPageEvidence[];
  }
): FallbackBillParseResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const lower = rawText.toLowerCase();
  const billKeywords = [
    'invoice',
    'gstin',
    'tax',
    'total',
    'bill',
    'receipt',
    'qty',
    'rate',
    'price',
    'amount',
    'subtotal',
    'cgst',
    'sgst',
    'hsn',
    'mrp',
    'cash memo',
    'rs',
    '₹',
  ];
  let keywordHits = 0;
  for (const kw of billKeywords) {
    if (lower.includes(kw)) keywordHits++;
  }
  const docType: DocType = keywordHits >= 2 ? 'SHOP_BILL' : 'NORMAL_DOCUMENT';

  const ignoreHeaderRegex =
    /^(tax invoice|invoice|cash memo|receipt|bill of supply|original|duplicate|date|time|gstin|mobile|phone|tel|=== page|demo sample|not a real|synthetic data|shop\s*\d|\d+\s+market|plot\s*\d|unit\s*\d|civil\s*lines|fc\s*road|main\s*market)/i;

  const matchedSnippets: Record<string, string | undefined> = {};

  let shopName = '';
  for (const line of lines.slice(0, 8)) {
    const cleanedLine = line.replace(/[*_#|«»=-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (
      cleanedLine.length >= 3 &&
      !ignoreHeaderRegex.test(cleanedLine) &&
      !/demo\s*sample|not\s*a\s*real\s*invoice|synthetic\s*data/i.test(cleanedLine)
    ) {
      shopName = cleanedLine;
      matchedSnippets.shopName = line;
      break;
    }
  }
  if (!shopName) {
    shopName = fileName.replace(/\.[^.]+$/, '');
    matchedSnippets.shopName = undefined;
  }

  const gstinMatches = rawText.match(/\b\d{2}[A-Z]{5}\d{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}\b/gi) || [];
  const firstGstin = gstinMatches[0];
  let sellerGstin = firstGstin ? firstGstin.toUpperCase() : '';
  if (firstGstin) {
    matchedSnippets.sellerGstin = findContainingRawLine(lines, firstGstin);
  }
  const secondGstin = gstinMatches[1];
  const buyerGstin = secondGstin ? secondGstin.toUpperCase() : '';
  if (secondGstin) {
    matchedSnippets.buyerGstin = findContainingRawLine(lines, secondGstin);
  }
  if (!sellerGstin) {
    const fuzzyGstinMatch = rawText.match(/GSTIN\s*[:.-]?\s*([0-9A-Z)!I|l]{15})/i);
    if (fuzzyGstinMatch?.[1]) {
      sellerGstin = fuzzyGstinMatch[1]
        .toUpperCase()
        .replace(/\)/g, 'J')
        .replace(/[|!l]/g, '1');
      matchedSnippets.sellerGstin = findContainingRawLine(lines, fuzzyGstinMatch[0]);
    }
  }

  let invoiceNumber = '';
  const invMatch =
    rawText.match(
      /(?:invoice\s*(?:no|number|#)?|bill\s*(?:no|number|#)?|receipt\s*(?:no|#)?|inv\s*(?:no|#)?|voucher\s*no)\s*[:.-]\s*([A-Za-z0-9/_-]{2,25})/i
    ) || rawText.match(/(?:no|inv)\s*[:.-]\s*([A-Za-z0-9/_-]{3,20})/i);
  if (invMatch?.[1]) {
    invoiceNumber = invMatch[1].trim();
    matchedSnippets.invoiceNumber = findContainingRawLine(lines, invMatch[0]);
  } else {
    matchedSnippets.invoiceNumber = undefined;
  }

  let billDate = new Date().toISOString().slice(0, 10);
  const isoMatch = rawText.match(/\b(20\d{2}[-/.](?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12]\d|3[01]))\b/);
  const dmyMatch = rawText.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2}|\d{2})\b/);
  if (isoMatch) {
    billDate = isoMatch[1].replace(/[/.]/g, '-');
    matchedSnippets.billDate = findContainingRawLine(lines, isoMatch[0]);
  } else if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    billDate = `${year}-${month}-${day}`;
    matchedSnippets.billDate = findContainingRawLine(lines, dmyMatch[0]);
  } else {
    matchedSnippets.billDate = undefined;
  }

  const parseNum = (val?: string) => {
    if (!val) return 0;
    const m = String(val).replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    if (!m) return 0;
    const num = parseFloat(m[0]);
    return Number.isFinite(num) ? num : 0;
  };

  const billItems: NoSQLBillItem[] = [];
  const ignoreLineRegex =
    /(?:subtotal|sub\s*total|उप-योग|कुल\s*छूट|कुल\s*राशि|कुल\s*योग|total\s*tax|tax\s*\/\s*gst|tax\s*\|\s*gst|cgst|sgst|igst|vat|grand\s*total|net\s*amount|amount\s*payable|total\s*taxable|balance|change|payment|cashier|thank\s*you|धन्यवाद|gstin|invoice\s*no|invoice\s*:|bill\s*no|date\s*:|time\s*:|phone|mobile|address|discount|round\s*off|bank|ifsc|terms|signatory|demo\s*sample|not\s*a\s*real|synthetic\s*data|central\s*plaza|market\s*road|sg\s*highway|industrial\s*estate|doctor\s*:|customer\s*:|buyer\s*:|place\s*of\s*supply)/i;

  // Try Day 4 coordinate/header-aware line-item table reconstruction first when structured headers exist
  const structuredTable = reconstructLineItemsFromDocument({
    rawText,
    pdfPages: options?.pdfPages,
    tesseractPages: options?.tesseractPages,
  });
  if (structuredTable.items.length > 0) {
    structuredTable.items.forEach((it, idx) => {
      billItems.push(it);
      const prov = structuredTable.rowProvenance[idx];
      if (prov?.evidenceSnippet) {
        matchedSnippets[`items[${idx}]`] = prov.evidenceSnippet;
      }
    });
  } else {
    for (const line of lines) {
      if (ignoreLineRegex.test(line)) continue;
      if (/^(item|description|particulars|वस्तु|दवा|sl\s*no|sr\s*no|qty|quantity|rate|price|amount|hsn)\b/i.test(line)) {
        continue;
      }

      const priceTailMatch = line.match(
        /^(.+?)\s+(?:(\d{4,8})\s+)?(?:(\d+(?:\.\d+)?)|([a-zA-Z|!]{1,2}))\s*(?:x|X|\s)\s*(?:[₹$¥€£%zZxXrRsS.?]+\s*)?(\d+(?:,\d{3})*(?:\.\d{1,2}))\s+(?:[₹$¥€£%zZxXrRsS.?]+\s*)?(\d+(?:,\d{3})*(?:\.\d{1,2}))$/
      );
      if (priceTailMatch) {
        let itemName = priceTailMatch[1].replace(/^[\d.)\s-]+/, '').trim();
        let hsnSac = priceTailMatch[2] ? priceTailMatch[2].trim() : '';
        let quantity = priceTailMatch[3] ? parseNum(priceTailMatch[3]) : 0;
        let unitPrice = parseNum(priceTailMatch[5]);
        const lineTotal = parseNum(priceTailMatch[6]);

        const inlineHsn = itemName.match(/\(?\bHSN\s*[:.-]?\s*(\d{4,8})\)?/i);
        if (inlineHsn?.[1]) {
          hsnSac = hsnSac || inlineHsn[1];
          itemName = itemName.replace(inlineHsn[0], '').trim();
        }

        if (itemName.length >= 2 && /[A-Za-z\u0900-\u097F]/.test(itemName) && lineTotal > 0) {
          if (unitPrice > lineTotal && quantity >= 1) {
            const expectedRate = Number((lineTotal / quantity).toFixed(2));
            if (expectedRate > 0) unitPrice = expectedRate;
          }
          if (unitPrice > 0 && lineTotal >= unitPrice) {
            const ratio = lineTotal / unitPrice;
            if (quantity <= 0 || Math.abs(quantity * unitPrice - lineTotal) > 0.5) {
              if (Math.abs(ratio - Math.round(ratio)) < 0.02 && Math.round(ratio) >= 1 && Math.round(ratio) <= 1000) {
                quantity = Math.round(ratio);
              }
            }
          }
          if (quantity <= 0) quantity = 1;
          if (unitPrice <= 0) unitPrice = Number((lineTotal / quantity).toFixed(2));

          const itemIdx = billItems.length;
          billItems.push({
            id: `item-${Date.now()}-${itemIdx}`,
            itemName,
            hsnSac,
            quantity,
            unit: 'PCS',
            unitPrice,
            discount: 0,
            taxableValue: lineTotal,
            gstRate: 0,
            cgstAmount: 0,
            sgstAmount: 0,
            igstAmount: 0,
            lineTotal,
            extraColumns: {},
          });
          matchedSnippets[`items[${itemIdx}]`] = line;
          continue;
        }
      }

      const cols = line
        .split(/\s*\|\s*|\s{2,}/)
        .map((c) => c.trim())
        .filter(Boolean);
      if (cols.length >= 2) {
        const numericCols = cols
          .slice(1)
          .map((c) => parseNum(c))
          .filter((n) => n > 0);
        const nameCandidate = cols[0].replace(/^\d+[.)\s-]+/, '').trim();
        if (nameCandidate.length >= 2 && /[A-Za-z\u0900-\u097F]/.test(nameCandidate) && numericCols.length >= 1) {
          const lineTotal = numericCols[numericCols.length - 1];
          let qty = numericCols.length >= 2 && numericCols[0] < 1000 ? numericCols[0] : 1;
          let unitPrice =
            numericCols.length >= 3
              ? numericCols[numericCols.length - 2]
              : Number((lineTotal / (qty || 1)).toFixed(2));
          if (unitPrice > lineTotal && qty >= 1) {
            unitPrice = Number((lineTotal / qty).toFixed(2));
          }
          if (unitPrice > 0 && Math.abs(qty * unitPrice - lineTotal) > 0.5) {
            const ratio = lineTotal / unitPrice;
            if (Math.abs(ratio - Math.round(ratio)) < 0.02 && Math.round(ratio) >= 1) {
              qty = Math.round(ratio);
            }
          }
          const itemIdx = billItems.length;
          billItems.push({
            id: `item-${Date.now()}-${itemIdx}`,
            itemName: nameCandidate,
            hsnSac: '',
            quantity: qty,
            unit: 'PCS',
            unitPrice,
            discount: 0,
            taxableValue: lineTotal,
            gstRate: 0,
            cgstAmount: 0,
            sgstAmount: 0,
            igstAmount: 0,
            lineTotal,
            extraColumns: {},
          });
          matchedSnippets[`items[${itemIdx}]`] = line;
        }
      }
    }
  }

  const grandMatch = rawText.match(
    /(?:grand\s*total|कुल\s*राशि|कुल\s*योग|net\s*payable|total\s*amount|amount\s*payable)\s*[:₹$¥%xXRs.\s|-]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i
  );
  const subtotalMatch = rawText.match(
    /(?:subtotal|sub\s*total|total\s*taxable\s*value)\s*[:₹$¥%xXRs.\s|-]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i
  );
  const taxMatch = rawText.match(
    /(?:tax\s*\/\s*gst|tax\s*\|\s*gst|total\s*tax|tax\s*amount)\s*[:₹$¥%xXRs.\s|-]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i
  );
  const cgstMatch = rawText.match(/cgst(?:\s*@?\s*\(?[\d.]+%?\)?)?\s*[:₹$¥%xXRs.\s|-]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i);
  const sgstMatch = rawText.match(/sgst(?:\s*@?\s*\(?[\d.]+%?\)?)?\s*[:₹$¥%xXRs.\s|-]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i);

  if (grandMatch) matchedSnippets.grandTotal = findContainingRawLine(lines, grandMatch[0]);
  if (subtotalMatch) matchedSnippets.subtotal = findContainingRawLine(lines, subtotalMatch[0]);
  if (taxMatch) matchedSnippets.taxAmount = findContainingRawLine(lines, taxMatch[0]);
  if (cgstMatch) matchedSnippets.cgstAmount = findContainingRawLine(lines, cgstMatch[0]);
  if (sgstMatch) matchedSnippets.sgstAmount = findContainingRawLine(lines, sgstMatch[0]);

  const paymentCardMatch = rawText.match(/\bcard\b/i);
  const paymentNeftMatch = rawText.match(/\b(neft|rtgs)\b/i);
  const paymentMode = paymentCardMatch ? 'Card' : paymentNeftMatch ? 'NEFT' : 'Cash / UPI';
  if (paymentCardMatch) matchedSnippets.paymentMode = findContainingRawLine(lines, paymentCardMatch[0]);
  else if (paymentNeftMatch) matchedSnippets.paymentMode = findContainingRawLine(lines, paymentNeftMatch[0]);

  const itemsSum = Number(billItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2));
  const parsedCgst = cgstMatch ? parseNum(cgstMatch[1]) : 0;
  const parsedSgst = sgstMatch ? parseNum(sgstMatch[1]) : 0;
  const taxAmount = taxMatch ? parseNum(taxMatch[1]) : Number((parsedCgst + parsedSgst).toFixed(2));
  const subtotal = subtotalMatch ? parseNum(subtotalMatch[1]) : itemsSum;
  const grandTotal = grandMatch
    ? parseNum(grandMatch[1])
    : Number(((subtotal || itemsSum) + taxAmount).toFixed(2));

  const resolvedValues: Record<string, unknown> = {
    shopName,
    sellerGstin,
    buyerGstin,
    invoiceNumber: invoiceNumber || `INV-${Date.now().toString().slice(-5)}`,
    billDate,
    paymentMode,
    subtotal: subtotal || grandTotal,
    cgstAmount: parsedCgst || Number((taxAmount / 2).toFixed(2)),
    sgstAmount: parsedSgst || Number((taxAmount / 2).toFixed(2)),
    taxAmount,
    grandTotal,
  };
  billItems.forEach((it, idx) => {
    resolvedValues[`items[${idx}]`] = it.itemName;
  });

  const fieldEvidence = buildFallbackFieldEvidence({
    matchedSnippets,
    values: resolvedValues,
    pdfPages: options?.pdfPages,
    tesseractPages: options?.tesseractPages,
    fallbackSourceLayer:
      options?.pdfPages && options.pdfPages.length > 0
        ? 'pdf_text_layer'
        : options?.tesseractPages && options.tesseractPages.length > 0
        ? 'tesseract_ocr'
        : 'fallback_parser',
  });

  return {
    docType,
    shopName,
    sellerGstin,
    buyerName: '',
    buyerGstin,
    invoiceNumber: String(resolvedValues.invoiceNumber),
    billDate,
    placeOfSupply: '',
    voucherType: 'Tax Invoice',
    paymentMode,
    subtotal: Number(resolvedValues.subtotal),
    cgstAmount: Number(resolvedValues.cgstAmount),
    sgstAmount: Number(resolvedValues.sgstAmount),
    igstAmount: 0,
    taxAmount,
    discountAmount: 0,
    grandTotal,
    extraHeaderFields: {} as Record<string, string>,
    billItems,
    fieldEvidence,
  };
}

// ---------------------------------------------------------------------------
// 5. Manual Correction & Same-Draft Re-Scan Protection
// ---------------------------------------------------------------------------

function stringifyValueForHistory(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  return String(val).trim();
}

/**
 * Records a user manual correction on a field while preserving the original
 * extracted value and original source layer separately from the reviewed value.
 */
export function recordManualFieldEdit(params: {
  currentEvidence: FieldEvidenceMap;
  fieldKey: string;
  previousValue: unknown;
  nextValue: unknown;
  editedAt?: string;
}): FieldEvidenceMap {
  const { currentEvidence, fieldKey, previousValue, nextValue, editedAt } = params;
  const prev = currentEvidence[fieldKey];
  const prevStr = stringifyValueForHistory(previousValue);
  const nextStr = stringifyValueForHistory(nextValue);

  if (prevStr === nextStr && prev?.userEdited) {
    return currentEvidence;
  }

  const originalExtractedValue =
    prev?.originalExtractedValue !== undefined
      ? prev.originalExtractedValue
      : prevStr;

  const originalSourceLayer: Exclude<ExtractionSourceLayer, 'manual_edit'> | undefined =
    prev?.originalSourceLayer ??
    (prev?.sourceLayer && prev.sourceLayer !== 'manual_edit' ? prev.sourceLayer : undefined);

  const updated: FieldEvidenceRecord = {
    sourceLayer: 'manual_edit',
    ...(prev?.pageNumber !== undefined ? { pageNumber: prev.pageNumber } : {}),
    ...(prev?.evidenceSnippet !== undefined ? { evidenceSnippet: prev.evidenceSnippet } : {}),
    ...(prev?.boundingBox ? { boundingBox: prev.boundingBox } : {}),
    ...(prev?.confidenceValue !== undefined ? { confidenceValue: prev.confidenceValue } : {}),
    confidenceSource: prev?.confidenceSource ?? 'unavailable',
    isCalibrated: false,
    evidenceVerification: prev?.evidenceVerification ?? 'unavailable',
    userEdited: true,
    ...(originalExtractedValue !== '' ? { originalExtractedValue } : {}),
    ...(originalSourceLayer ? { originalSourceLayer } : {}),
    editedAt: editedAt || new Date().toISOString().slice(0, 19),
  };

  return {
    ...currentEvidence,
    [fieldKey]: updated,
  };
}

/**
 * Merges incoming extraction evidence into active editor evidence:
 * - New independent invoice (`isSameDraftRescan === false`): replaces previous evidence completely.
 * - Same-draft re-scan (`isSameDraftRescan === true`): protects any manually edited field
 *   (`userEdited === true`) against missing, empty, or weak/unverified re-scan evidence.
 */
export function mergeFieldEvidenceForEditor(params: {
  incoming: FieldEvidenceMap;
  current: FieldEvidenceMap;
  isSameDraftRescan: boolean;
}): FieldEvidenceMap {
  const { incoming, current, isSameDraftRescan } = params;
  if (!isSameDraftRescan) {
    return { ...incoming };
  }

  const merged: FieldEvidenceMap = { ...current };
  for (const [key, nextRec] of Object.entries(incoming)) {
    const existing = current[key];
    // Never overwrite a manually corrected field during same-draft re-scan
    if (existing?.userEdited) {
      continue;
    }
    const isIncomingWeak =
      nextRec.evidenceVerification === 'unavailable' &&
      nextRec.evidenceSnippet === undefined &&
      nextRec.confidenceValue === undefined;
    if (existing && isIncomingWeak) {
      continue;
    }
    merged[key] = nextRec;
  }
  return merged;
}

export function mergeBillFieldEvidenceForDuplicate(
  existingEvidence: FieldEvidenceMap | undefined,
  incomingEvidence: FieldEvidenceMap | undefined,
  existingItemCount = 0
): FieldEvidenceMap | undefined {
  const base = existingEvidence || {};
  const nextRaw = incomingEvidence || {};
  if (Object.keys(base).length === 0 && Object.keys(nextRaw).length === 0) {
    return undefined;
  }
  const shiftedIncoming: FieldEvidenceMap = {};
  for (const [key, rec] of Object.entries(nextRaw)) {
    const itemMatch = key.match(/^items\[(\d+)\]$/);
    if (itemMatch && existingItemCount > 0) {
      shiftedIncoming[`items[${existingItemCount + Number(itemMatch[1])}]`] = rec;
    } else {
      shiftedIncoming[key] = rec;
    }
  }
  return mergeFieldEvidenceForEditor({
    incoming: shiftedIncoming,
    current: base,
    isSameDraftRescan: true,
  });
}

// ---------------------------------------------------------------------------
// 6. Per-Field Low-Confidence Audit Helper
//    - Uses ONLY genuine supplied numeric field scores (never fabricated)
//    - Skips fields already manually verified/edited by the reviewer
// ---------------------------------------------------------------------------

export function getLowConfidenceEvidenceFields(
  evidenceMap: FieldEvidenceMap | undefined,
  threshold = FIELD_LOW_CONFIDENCE_THRESHOLD
): Array<{ fieldKey: string; confidenceValue: number; confidenceSource: ConfidenceSource }> {
  if (!evidenceMap) return [];
  const flagged: Array<{ fieldKey: string; confidenceValue: number; confidenceSource: ConfidenceSource }> = [];
  for (const [fieldKey, rec] of Object.entries(evidenceMap)) {
    if (!rec || rec.userEdited) continue;
    if (
      rec.confidenceSource !== 'unavailable' &&
      typeof rec.confidenceValue === 'number' &&
      Number.isFinite(rec.confidenceValue) &&
      rec.confidenceValue < threshold
    ) {
      flagged.push({
        fieldKey,
        confidenceValue: rec.confidenceValue,
        confidenceSource: rec.confidenceSource,
      });
    }
  }
  return flagged;
}

// ---------------------------------------------------------------------------
// 7. Compact Wire Codec for Firestore `extraHeaderFieldsJson` (<= 10,000 chars)
//    Stores ONLY concise field provenance metadata — never full document copies.
// ---------------------------------------------------------------------------

interface CompactEvidenceWireRecord {
  s: ExtractionSourceLayer;
  p?: number;
  q?: string;
  b?: [number, number, number, number, 'p' | 't', number?, number?];
  c?: number;
  cs?: ConfidenceSource;
  v?: EvidenceVerificationStatus;
  u?: 1;
  ov?: string;
  os?: Exclude<ExtractionSourceLayer, 'manual_edit'>;
  ea?: string;
}

const VALID_SOURCES = new Set<ExtractionSourceLayer>([
  'pdf_text_layer',
  'gemini_vision',
  'tesseract_ocr',
  'fallback_parser',
  'manual_edit',
  'unknown',
]);

const VALID_CONF_SOURCES = new Set<ConfidenceSource>([
  'model_reported',
  'tesseract_reported',
  'rule_derived',
  'unavailable',
]);

const VALID_VERIFICATIONS = new Set<EvidenceVerificationStatus>([
  'exact_text_match',
  'normalized_text_match',
  'model_supplied_unverified',
  'unavailable',
]);

export function encodeFieldEvidenceForWire(
  evidenceMap: FieldEvidenceMap | undefined,
  options?: { maxSnippetLen?: number; includeItemRows?: boolean; includeSnippets?: boolean }
): Record<string, CompactEvidenceWireRecord> | undefined {
  if (!evidenceMap || typeof evidenceMap !== 'object') return undefined;
  const maxSnippetLen = options?.maxSnippetLen ?? 120;
  const includeItemRows = options?.includeItemRows ?? true;
  const includeSnippets = options?.includeSnippets ?? true;

  const encoded: Record<string, CompactEvidenceWireRecord> = {};
  for (const [key, rec] of Object.entries(evidenceMap)) {
    if (!rec || typeof rec !== 'object') continue;
    if (!includeItemRows && key.startsWith('items[')) continue;

    const item: CompactEvidenceWireRecord = {
      s: VALID_SOURCES.has(rec.sourceLayer) ? rec.sourceLayer : 'unknown',
    };
    if (typeof rec.pageNumber === 'number' && Number.isInteger(rec.pageNumber) && rec.pageNumber >= 1) {
      item.p = rec.pageNumber;
    }
    if (includeSnippets && rec.evidenceSnippet) {
      const clipped = clampSnippet(rec.evidenceSnippet, maxSnippetLen);
      if (clipped) item.q = clipped;
    }
    if (rec.boundingBox) {
      const bb = rec.boundingBox;
      const csCode: 'p' | 't' = bb.coordinateSystem === 'pdf_points_bottom_left' ? 'p' : 't';
      item.b =
        typeof bb.pageWidth === 'number' && typeof bb.pageHeight === 'number'
          ? [bb.x, bb.y, bb.width, bb.height, csCode, bb.pageWidth, bb.pageHeight]
          : [bb.x, bb.y, bb.width, bb.height, csCode];
    }
    if (typeof rec.confidenceValue === 'number' && Number.isFinite(rec.confidenceValue)) {
      item.c = Number(rec.confidenceValue.toFixed(1));
    }
    if (rec.confidenceSource && rec.confidenceSource !== 'unavailable') {
      item.cs = rec.confidenceSource;
    }
    if (rec.evidenceVerification && rec.evidenceVerification !== 'unavailable') {
      item.v = rec.evidenceVerification;
    }
    if (rec.userEdited) {
      item.u = 1;
    }
    if (rec.originalExtractedValue) {
      const clippedOrig = clampSnippet(rec.originalExtractedValue, 120);
      if (clippedOrig) item.ov = clippedOrig;
    }
    if (rec.originalSourceLayer && rec.originalSourceLayer !== 'unknown') {
      item.os = rec.originalSourceLayer;
    }
    if (rec.editedAt) {
      item.ea = rec.editedAt.slice(0, 24);
    }
    encoded[key] = item;
  }

  return Object.keys(encoded).length > 0 ? encoded : undefined;
}

export function decodeFieldEvidenceFromWire(raw: unknown): FieldEvidenceMap | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: FieldEvidenceMap = {};

  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;

    // Support both compact wire keys (s/p/q/b/c/cs/v/u) and full FieldEvidenceRecord keys
    const sourceRaw = (e.s ?? e.sourceLayer) as ExtractionSourceLayer;
    const sourceLayer: ExtractionSourceLayer = VALID_SOURCES.has(sourceRaw) ? sourceRaw : 'unknown';

    const pageNumber = parseValidPageNumber(e.p ?? e.pageNumber);
    const evidenceSnippet = clampSnippet(e.q ?? e.evidenceSnippet);

    let boundingBox: EvidenceBoundingBox | undefined;
    if (Array.isArray(e.b) && e.b.length >= 5) {
      const [x, y, width, height, csCode, pageWidth, pageHeight] = e.b;
      boundingBox = sanitizeBoundingBox({
        x,
        y,
        width,
        height,
        coordinateSystem:
          csCode === 'p' ? 'pdf_points_bottom_left' : csCode === 't' ? 'tesseract_image_pixels_top_left' : undefined,
        pageWidth,
        pageHeight,
      });
    } else if (e.boundingBox) {
      boundingBox = sanitizeBoundingBox(e.boundingBox);
    }

    const confidenceValue = parseValidConfidence(e.c ?? e.confidenceValue);
    const confSourceRaw = (e.cs ?? e.confidenceSource ?? 'unavailable') as ConfidenceSource;
    const confidenceSource: ConfidenceSource =
      confidenceValue !== undefined && VALID_CONF_SOURCES.has(confSourceRaw)
        ? confSourceRaw
        : 'unavailable';

    const verRaw = (e.v ?? e.evidenceVerification ?? 'unavailable') as EvidenceVerificationStatus;
    const evidenceVerification: EvidenceVerificationStatus = VALID_VERIFICATIONS.has(verRaw)
      ? verRaw
      : 'unavailable';

    const userEdited = e.u === 1 || e.userEdited === true;
    const originalExtractedValue = clampSnippet(e.ov ?? e.originalExtractedValue, 160);
    const origSourceRaw = (e.os ?? e.originalSourceLayer) as Exclude<ExtractionSourceLayer, 'manual_edit'> | undefined;
    const originalSourceLayer =
      origSourceRaw && origSourceRaw !== ('manual_edit' as string) && VALID_SOURCES.has(origSourceRaw)
        ? origSourceRaw
        : undefined;
    const editedAt = typeof (e.ea ?? e.editedAt) === 'string' ? String(e.ea ?? e.editedAt) : undefined;

    out[key] = {
      sourceLayer,
      ...(pageNumber !== undefined ? { pageNumber } : {}),
      ...(evidenceSnippet !== undefined ? { evidenceSnippet } : {}),
      ...(boundingBox ? { boundingBox } : {}),
      ...(confidenceValue !== undefined ? { confidenceValue } : {}),
      confidenceSource,
      isCalibrated: false,
      evidenceVerification,
      userEdited,
      ...(originalExtractedValue !== undefined ? { originalExtractedValue } : {}),
      ...(originalSourceLayer !== undefined ? { originalSourceLayer } : {}),
      ...(editedAt !== undefined ? { editedAt } : {}),
    };
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Strips fieldEvidence from a bill clone when exporting accounting JSON files
 * so accounting export data contracts remain 100% unchanged.
 */
export function stripFieldEvidenceForAccountingExport(
  bill: NoSQLBillRecord
): Omit<NoSQLBillRecord, 'fieldEvidence' | 'rawOcrSnapshot'> {
  const { fieldEvidence: _omitted, rawOcrSnapshot: _omittedSnapshot, ...cleanBill } = bill;
  return {
    ...cleanBill,
    items: Array.isArray(cleanBill.items)
      ? cleanBill.items.map(stripInternalLineItemMetaForExport)
      : [],
  };
}

/**
 * Builds provenance records for spreadsheet-imported (Excel/CSV) bills.
 * Distinguishes spreadsheet-imported data from OCR-extracted data by setting
 * `confidenceSource: 'unavailable'`, `confidenceValue: undefined`, `isCalibrated: false`,
 * and `evidenceVerification: 'unavailable'` without fabricating OCR confidence.
 */
export function buildExcelImportFieldEvidence(params: {
  fileName: string;
  shopName: string;
  sellerGstin: string;
  invoiceNumber: string;
  billDate: string;
  voucherType: string;
  paymentMode: string;
  subtotal: number;
  grandTotal: number;
  items: NoSQLBillItem[];
}): FieldEvidenceMap {
  const snippet = clampSnippet(
    `Spreadsheet import (${params.fileName || 'Excel/CSV'}) — no OCR confidence`
  );
  const makeUnavailableRecord = (): FieldEvidenceRecord => ({
    sourceLayer: 'unknown',
    ...(snippet ? { evidenceSnippet: snippet } : {}),
    confidenceSource: 'unavailable',
    isCalibrated: false,
    evidenceVerification: 'unavailable',
    userEdited: false,
  });

  const evidence: FieldEvidenceMap = {
    shopName: makeUnavailableRecord(),
    invoiceNumber: makeUnavailableRecord(),
    billDate: makeUnavailableRecord(),
    voucherType: makeUnavailableRecord(),
    paymentMode: makeUnavailableRecord(),
    subtotal: makeUnavailableRecord(),
    grandTotal: makeUnavailableRecord(),
  };

  if (params.sellerGstin && params.sellerGstin.trim().length > 0) {
    evidence.sellerGstin = makeUnavailableRecord();
  }

  (params.items || []).forEach((_item, idx) => {
    evidence[`items[${idx}]`] = makeUnavailableRecord();
  });

  return evidence;
}

/**
 * Constructs a NoSQLBillRecord from an imported Excel/CSV spreadsheet row.
 * Never assigns fabricated OCR confidence (such as 100); sets `confidence: 0`
 * (unavailable) and attaches `fieldEvidence` with `confidenceSource: 'unavailable'`,
 * while preserving all imported values, arithmetic, and export contracts.
 */
export function buildImportedExcelBillRecord(params: {
  id: string;
  clientId?: string;
  fileName: string;
  shopName: string;
  sellerGstin: string;
  invoiceNumber: string;
  billDate: string;
  totalVal: number;
  items: NoSQLBillItem[];
  rawRow: Record<string, unknown>;
  createdAt: string;
}): NoSQLBillRecord {
  const voucherType = 'Imported Bill';
  const paymentMode = 'Excel';
  const fieldEvidence = buildExcelImportFieldEvidence({
    fileName: params.fileName,
    shopName: params.shopName,
    sellerGstin: params.sellerGstin,
    invoiceNumber: params.invoiceNumber,
    billDate: params.billDate,
    voucherType,
    paymentMode,
    subtotal: params.totalVal,
    grandTotal: params.totalVal,
    items: params.items,
  });

  return {
    id: params.id,
    ...(params.clientId ? { clientId: params.clientId } : {}),
    fileName: params.fileName,
    shopName: params.shopName,
    sellerGstin: params.sellerGstin,
    buyerName: '',
    buyerGstin: '',
    invoiceNumber: params.invoiceNumber,
    billDate: params.billDate,
    placeOfSupply: '',
    voucherType,
    paymentMode,
    subtotal: params.totalVal,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    taxAmount: 0,
    discountAmount: 0,
    grandTotal: params.totalVal,
    confidence: 0,
    rawText: JSON.stringify(params.rawRow, null, 2),
    createdAt: params.createdAt,
    extraHeaderFields: {},
    items: params.items,
    fieldEvidence,
  };
}

