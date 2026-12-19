import type { NoSQLBillItem, NoSQLBillRecord } from './App';
import type {
  EvidenceBoundingBox,
  FieldEvidenceMap,
  PdfEvidenceChunk,
  PdfPageEvidence,
  TesseractPageEvidence,
} from './fieldEvidence';

// ---------------------------------------------------------------------------
// 1. Decimal-Safe Arithmetic (BigInt-backed fixed-point — zero float drift)
// ---------------------------------------------------------------------------

const MICRO_SCALE = 1_000_000n; // 6 decimal places for qty/rate/intermediate math
const MICRO_DECIMALS = 6;

function parseDecimalToMicroBigInt(value: number | string | undefined | null): bigint {
  if (value === undefined || value === null) return 0n;
  let str = typeof value === 'number' ? (Number.isFinite(value) ? value.toFixed(MICRO_DECIMALS) : '0') : String(value).trim();
  if (!str) return 0n;
  str = str.replace(/,/g, '');
  const negative = str.startsWith('-');
  if (negative || str.startsWith('+')) {
    str = str.slice(1);
  }
  if (!/^\d+(?:\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (!Number.isFinite(num)) return 0n;
    return parseDecimalToMicroBigInt(negative ? -num : num);
  }
  const [intPartRaw, fracPartRaw = ''] = str.split('.');
  const intPart = BigInt(intPartRaw || '0');
  const paddedFrac = (fracPartRaw + '0000000').slice(0, MICRO_DECIMALS + 1);
  let fracVal = BigInt(paddedFrac.slice(0, MICRO_DECIMALS));
  const roundDigit = Number(paddedFrac[MICRO_DECIMALS] || '0');
  if (roundDigit >= 5) {
    fracVal += 1n;
  }
  const combined = intPart * MICRO_SCALE + fracVal;
  return negative ? -combined : combined;
}

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) return 0n;
  const negative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * 2n >= absDen ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

function microBigIntToNumber(micro: bigint, decimals = 2): number {
  const safeDecimals = Math.max(0, Math.min(MICRO_DECIMALS, Math.trunc(decimals)));
  const factor = 10n ** BigInt(MICRO_DECIMALS - safeDecimals);
  const scaled = divRoundHalfUp(micro, factor);
  if (scaled === 0n) return 0;
  const negative = scaled < 0n;
  const absScaled = negative ? -scaled : scaled;
  const str = absScaled.toString();
  if (safeDecimals === 0) {
    return Number(negative ? `-${str}` : str);
  }
  const padded = str.padStart(safeDecimals + 1, '0');
  const intPart = padded.slice(0, padded.length - safeDecimals);
  const fracPart = padded.slice(padded.length - safeDecimals);
  const result = Number(`${negative ? '-' : ''}${intPart}.${fracPart}`);
  return Object.is(result, -0) ? 0 : result;
}

export function roundDecimal(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  return microBigIntToNumber(parseDecimalToMicroBigInt(value), decimals);
}

export function decAdd(a: number, b: number, decimals = 2): number {
  return microBigIntToNumber(parseDecimalToMicroBigInt(a) + parseDecimalToMicroBigInt(b), decimals);
}

export function decSub(a: number, b: number, decimals = 2): number {
  return microBigIntToNumber(parseDecimalToMicroBigInt(a) - parseDecimalToMicroBigInt(b), decimals);
}

export function decMul(a: number, b: number, decimals = 2): number {
  const prod = parseDecimalToMicroBigInt(a) * parseDecimalToMicroBigInt(b);
  const micro = divRoundHalfUp(prod, MICRO_SCALE);
  return microBigIntToNumber(micro, decimals);
}

export function decDiv(a: number, b: number, decimals = 2): number {
  const den = parseDecimalToMicroBigInt(b);
  if (den === 0n) return 0;
  const num = parseDecimalToMicroBigInt(a) * MICRO_SCALE;
  const micro = divRoundHalfUp(num, den);
  return microBigIntToNumber(micro, decimals);
}

export function decPct(base: number, percent: number, decimals = 2): number {
  const prod = parseDecimalToMicroBigInt(base) * parseDecimalToMicroBigInt(percent);
  const micro = divRoundHalfUp(prod, MICRO_SCALE * 100n);
  return microBigIntToNumber(micro, decimals);
}

export function decSum(values: Array<number | undefined | null>, decimals = 2): number {
  let acc = 0n;
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      acc += parseDecimalToMicroBigInt(v);
    }
  }
  return microBigIntToNumber(acc, decimals);
}

export function decAbs(value: number, decimals = 2): number {
  const m = parseDecimalToMicroBigInt(value);
  return microBigIntToNumber(m < 0n ? -m : m, decimals);
}

export function decDiff(a: number, b: number, decimals = 2): number {
  return decAbs(decSub(a, b, Math.max(decimals, 4)), decimals);
}

// ---------------------------------------------------------------------------
// 2. Day 4 Types: 15-Field Line Items, Tax/Discount Basis & Audit Results
// ---------------------------------------------------------------------------

export type LineItemTaxMode = 'exclusive' | 'inclusive' | 'exempt' | 'zero_rated' | 'unknown';
export type LineItemDiscountBasis = 'before_tax' | 'after_tax' | 'invoice_level' | 'unknown';

export interface UomConversionSpec {
  baseUnit: string;
  factor: number;
  rawExpression?: string;
}

export interface RawExtractedLineItem {
  id?: string;
  itemName?: unknown;
  description?: unknown;
  hsnSac?: unknown;
  quantity?: unknown;
  unit?: unknown;
  unitPrice?: unknown;
  grossAmount?: unknown;
  discount?: unknown;
  discountPercent?: unknown;
  taxableValue?: unknown;
  gstRate?: unknown;
  cgstAmount?: unknown;
  sgstAmount?: unknown;
  igstAmount?: unknown;
  cessAmount?: unknown;
  cessRate?: unknown;
  lineTotal?: unknown;
  taxMode?: unknown;
  discountBasis?: unknown;
  uomConversion?: unknown;
  pageNumber?: unknown;
  extraColumns?: unknown;
}

export interface ReconstructedRowProvenance {
  rowIndex: number;
  sourceLayer: 'pdf_text_layer' | 'gemini_vision' | 'tesseract_ocr' | 'fallback_parser';
  pageNumber?: number;
  rawLines: string[];
  evidenceSnippet?: string;
  boundingBox?: EvidenceBoundingBox;
  evidenceVerification: 'exact_text_match' | 'normalized_text_match' | 'model_supplied_unverified' | 'unavailable';
  confidenceValue?: number;
  confidenceSource: 'model_reported' | 'tesseract_reported' | 'rule_derived' | 'unavailable';
  missingSourceFields: string[];
  wrappedLineCount: number;
  isPageContinuation: boolean;
}

export interface LineItemReconstructionResult {
  items: NoSQLBillItem[];
  rowProvenance: ReconstructedRowProvenance[];
  detectedTaxMode: LineItemTaxMode;
  detectedDiscountBasis: LineItemDiscountBasis;
  tableHeadersDetected: string[];
  pagesCovered: number[];
  repeatedHeadersSkipped: number;
  wrappedLinesMerged: number;
  notices: string[];
}

export interface ArithmeticCheckResult {
  ruleId: string;
  ruleFormula: string;
  field: string;
  extractedValue: number | null;
  derivedValue: number | null;
  variance: number | null;
  toleranceUsed: number;
  status: 'pass' | 'mismatch' | 'review_required';
  reason: string;
}

export interface LineItemReconciliationResult {
  itemId: string;
  rowIndex: number;
  itemName: string;
  taxMode: LineItemTaxMode;
  discountBasis: LineItemDiscountBasis;
  isCreditNoteLine: boolean;
  extracted: {
    quantity: number | null;
    unitPrice: number | null;
    grossAmount: number | null;
    discount: number | null;
    discountPercent: number | null;
    taxableValue: number | null;
    gstRate: number | null;
    cgstAmount: number | null;
    sgstAmount: number | null;
    igstAmount: number | null;
    cessAmount: number | null;
    lineTotal: number | null;
  };
  derived: {
    grossAmount: number | null;
    discountAmount: number | null;
    taxableValue: number | null;
    expectedGstTotal: number | null;
    expectedCgst: number | null;
    expectedSgst: number | null;
    expectedIgst: number | null;
    expectedCess: number | null;
    expectedLineTotal: number | null;
  };
  ruleDerivedFields: Array<{
    field: string;
    derivedValue: number;
    originalExtractedValue: number | null;
    ruleFormula: string;
    confidenceSource: 'rule_derived';
  }>;
  checks: ArithmeticCheckResult[];
  needsReview: boolean;
  reviewReasons: string[];
  missingSourceFields: string[];
  conflictingSourceFields: string[];
}

export interface InvoiceReconciliationReport {
  taxMode: LineItemTaxMode;
  discountBasis: LineItemDiscountBasis;
  supplyType: 'intra_state' | 'inter_state' | 'exempt_or_zero' | 'unknown';
  isCreditNote: boolean;
  toleranceUsed: number;
  toleranceSource: 'configured' | 'document_round_off' | 'strict_paise';
  rowResults: LineItemReconciliationResult[];
  invoiceChecks: ArithmeticCheckResult[];
  sums: {
    lineGrossSum: number;
    lineDiscountSum: number;
    lineTaxableSum: number;
    lineCgstSum: number;
    lineSgstSum: number;
    lineIgstSum: number;
    lineCessSum: number;
    lineTotalSum: number;
    expectedInvoiceGrandTotal: number;
  };
  needsReview: boolean;
  mismatchCount: number;
  reviewRowCount: number;
  summaryReasons: string[];
}

// ---------------------------------------------------------------------------
// 3. Safe Number, Currency, UOM & Credit-Note Parsers (Never Invent Missing)
// ---------------------------------------------------------------------------

export function parseInvoiceNumberToken(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return undefined;
    return Object.is(raw, -0) ? 0 : raw;
  }
  if (typeof raw !== 'string') return undefined;
  let cleaned = raw.trim();
  if (!cleaned) return undefined;
  if (/^[-–—]+$/.test(cleaned) || /^(nil|n\/a|na|exempt|exempted|none)$/i.test(cleaned)) {
    return undefined;
  }
  // Accounting parenthesis negative: "(1,250.50)" -> -1250.50
  let parenNegative = false;
  if (/^\(.+\)$/.test(cleaned)) {
    parenNegative = true;
    cleaned = cleaned.slice(1, -1).trim();
  }
  // Strip Indian currency symbols and trailing % or Cr/Dr markers
  const trailingCr = /\bCR\.?$/i.test(cleaned);
  cleaned = cleaned
    .replace(/^[₹$€£]\s*/, '')
    .replace(/^Rs\.?\s*/i, '')
    .replace(/^INR\s*/i, '')
    .replace(/\s*%$/, '')
    .replace(/\s*(?:CR|DR)\.?$/i, '')
    .replace(/,/g, '')
    .trim();

  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return undefined;
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return undefined;
  const signed = parenNegative || trailingCr ? -Math.abs(num) : num;
  return Object.is(signed, -0) ? 0 : signed;
}

export function parseExplicitUomConversion(text: string): UomConversionSpec | undefined {
  if (!text) return undefined;
  // Matches explicit conversions like "1 BOX = 12 PCS", "1 CTN = 24 NOS", "10 PCS/BOX", "(12 Nos per Pack)"
  const eqMatch = text.match(
    /\b1\s*([A-Za-z]{2,8})\s*=\s*(\d+(?:\.\d+)?)\s*([A-Za-z]{2,8})\b/i
  );
  if (eqMatch) {
    const factor = Number(eqMatch[2]);
    if (Number.isFinite(factor) && factor > 0) {
      return {
        baseUnit: eqMatch[3].toUpperCase(),
        factor,
        rawExpression: eqMatch[0],
      };
    }
  }
  const perMatch = text.match(
    /\b(\d+(?:\.\d+)?)\s*([A-Za-z]{2,8})\s*(?:\/|per)\s*([A-Za-z]{2,8})\b/i
  );
  if (perMatch) {
    const factor = Number(perMatch[1]);
    if (Number.isFinite(factor) && factor > 0) {
      return {
        baseUnit: perMatch[2].toUpperCase(),
        factor,
        rawExpression: perMatch[0],
      };
    }
  }
  return undefined;
}

export function detectDocumentTaxMode(rawText: string, explicitMode?: unknown): LineItemTaxMode {
  if (
    explicitMode === 'exclusive' ||
    explicitMode === 'inclusive' ||
    explicitMode === 'exempt' ||
    explicitMode === 'zero_rated'
  ) {
    return explicitMode;
  }
  const lower = (rawText || '').toLowerCase();
  if (/\b(?:incl\.?\s*of\s*(?:all\s*)?(?:tax|gst)|inclusive\s*of\s*(?:tax|gst)|tax\s*inclusive|rate\s*\(incl\.?\s*tax\)|mrp\s*inclusive)\b/i.test(lower)) {
    return 'inclusive';
  }
  if (/\b(?:excl\.?\s*of\s*(?:tax|gst)|exclusive\s*of\s*(?:tax|gst)|tax\s*exclusive|taxable\s*value)\b/i.test(lower)) {
    return 'exclusive';
  }
  if (/\b(?:bill\s*of\s*supply|exempted?\s*supply|nil\s*rated)\b/i.test(lower)) {
    return 'exempt';
  }
  if (/\b(?:zero\s*rated|export\s*under\s*lut|without\s*payment\s*of\s*tax)\b/i.test(lower)) {
    return 'zero_rated';
  }
  return 'unknown';
}

export function detectDocumentDiscountBasis(rawText: string, explicitBasis?: unknown): LineItemDiscountBasis {
  if (
    explicitBasis === 'before_tax' ||
    explicitBasis === 'after_tax' ||
    explicitBasis === 'invoice_level'
  ) {
    return explicitBasis;
  }
  const lower = (rawText || '').toLowerCase();
  if (/\b(?:discount\s*after\s*tax|post[\s-]*tax\s*discount|less\s*:\s*cash\s*discount\s*\(after\s*tax\)|trade\s*rebate\s*after\s*gst)\b/i.test(lower)) {
    return 'after_tax';
  }
  if (/\b(?:discount\s*before\s*tax|pre[\s-]*tax\s*discount|less\s*:\s*discount.*taxable)\b/i.test(lower)) {
    return 'before_tax';
  }
  if (/\b(?:invoice[\s-]*level\s*discount|overall\s*discount|bill\s*discount)\b/i.test(lower)) {
    return 'invoice_level';
  }
  return 'unknown';
}

// ---------------------------------------------------------------------------
// 4. Dynamic Table Header & Variable Column-Position Coordinate Reconstructor
// ---------------------------------------------------------------------------

type ColumnSemantic =
  | 'srNo'
  | 'itemName'
  | 'hsnSac'
  | 'quantity'
  | 'unit'
  | 'unitPrice'
  | 'grossAmount'
  | 'discount'
  | 'discountPercent'
  | 'taxableValue'
  | 'gstRate'
  | 'cgstAmount'
  | 'sgstAmount'
  | 'igstAmount'
  | 'cessAmount'
  | 'lineTotal';

interface DetectedColumn {
  semantic: ColumnSemantic;
  headerText: string;
  colIndex: number;
  xCenter?: number;
  xLeft?: number;
  xRight?: number;
}

const HEADER_MATCHERS: Array<{ semantic: ColumnSemantic; regex: RegExp }> = [
  { semantic: 'srNo', regex: /^(?:sr\.?(?:\s*no\.?)?|sl\.?(?:\s*no\.?)?|s\.?\s*no\.?|#|no\.?)$/i },
  { semantic: 'itemName', regex: /^(?:item(?:\s*name|\s*description)?|description(?:\s*of\s*goods(?:\/services)?)?|particulars|product(?:\s*name)?|goods\s*\/\s*services|service\s*description|वस्तु|दवा)$/i },
  { semantic: 'hsnSac', regex: /^(?:hsn(?:\/sac)?|sac(?:\/hsn)?|hsn\s*code|sac\s*code)$/i },
  { semantic: 'quantity', regex: /^(?:qty\.?|quantity|billed\s*qty|qnty|nos\.?)$/i },
  { semantic: 'unit', regex: /^(?:uom|unit|per|units?)$/i },
  { semantic: 'unitPrice', regex: /^(?:rate(?:\s*\(.*\))?|unit\s*price|unit\s*rate|price|mrp|rate\/unit)$/i },
  { semantic: 'grossAmount', regex: /^(?:gross(?:\s*amt\.?|\s*amount|\s*value)?|value\s*before\s*disc\.?)$/i },
  { semantic: 'discountPercent', regex: /^(?:disc\.?\s*%|discount\s*%|disc\s*pct)$/i },
  { semantic: 'discount', regex: /^(?:disc\.?(?:\s*amt\.?|\s*amount)?|discount(?:\s*amt\.?|\s*amount)?)$/i },
  { semantic: 'taxableValue', regex: /^(?:taxable(?:\s*val(?:ue)?|\s*amt\.?|\s*amount)?|assessable\s*value|net\s*value)$/i },
  { semantic: 'gstRate', regex: /^(?:gst\s*%|tax\s*%|gst\s*rate|tax\s*rate|rate\s*of\s*tax|igst\s*%|cgst\/sgst\s*%)$/i },
  { semantic: 'cgstAmount', regex: /^(?:cgst(?:\s*amt\.?|\s*amount|\s*\(.*\))?)$/i },
  { semantic: 'sgstAmount', regex: /^(?:sgst(?:\s*amt\.?|\s*amount|\s*\(.*\))?|utgst(?:\s*amt\.?)?)$/i },
  { semantic: 'igstAmount', regex: /^(?:igst(?:\s*amt\.?|\s*amount|\s*\(.*\))?)$/i },
  { semantic: 'cessAmount', regex: /^(?:cess(?:\s*amt\.?|\s*amount|\s*%|\s*\(.*\))?)$/i },
  { semantic: 'lineTotal', regex: /^(?:total(?:\s*amt\.?|\s*amount|\s*value)?|line\s*total|amount|net\s*amount|net\s*amt\.?|amt\.?)$/i },
];

function classifyHeaderCell(text: string): ColumnSemantic | null {
  const normalized = text.replace(/[₹()[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) return null;
  for (const m of HEADER_MATCHERS) {
    if (m.regex.test(normalized)) return m.semantic;
  }
  // Secondary partial checks for verbose Indian GST headers
  const lower = normalized.toLowerCase();
  if (lower.includes('description') || lower.includes('particulars') || lower.includes('item name')) return 'itemName';
  if (lower.includes('hsn') || lower.includes('sac')) return 'hsnSac';
  if (lower.includes('taxable')) return 'taxableValue';
  if (lower.includes('disc') && lower.includes('%')) return 'discountPercent';
  if (lower.includes('disc')) return 'discount';
  if (lower.includes('cgst') && !lower.includes('%')) return 'cgstAmount';
  if ((lower.includes('sgst') || lower.includes('utgst')) && !lower.includes('%')) return 'sgstAmount';
  if (lower.includes('igst') && !lower.includes('%')) return 'igstAmount';
  if (lower.includes('cess')) return 'cessAmount';
  if ((lower.includes('gst') || lower.includes('tax')) && (lower.includes('%') || lower.includes('rate'))) return 'gstRate';
  if (lower.includes('gross')) return 'grossAmount';
  if (lower.includes('qty') || lower.includes('quantity')) return 'quantity';
  if (lower === 'uom' || lower === 'unit') return 'unit';
  if (lower.includes('rate') || lower.includes('unit price')) return 'unitPrice';
  if (lower.includes('total') || lower.includes('amount')) return 'lineTotal';
  return null;
}

const TABLE_TERMINATOR_REGEX =
  /^(?:sub\s*total|subtotal|total\s*taxable|total\s*gst|total\s*tax|grand\s*total|net\s*payable|invoice\s*total|amount\s*payable|total\s*amount|total\s*before\s*tax|round\s*off|rounding|other\s*charges|freight|packing|insurance|less\s*:\s*(?:discount|cash\s*discount|rebate)|add\s*:\s*(?:cgst|sgst|igst|cess|freight|other)|cgst\s*@|sgst\s*@|igst\s*@|cess\s*@|amount\s*in\s*words|rupees\s+|bank\s*details|bank\s*name|account\s*no|ifsc|terms\s*&?\s*conditions|declaration|for\s+.+authorised|authorized\s*signatory|thank\s*you|e\.\s*&\s*o\.e|tax\s*summary|hsn\s*summary|hsn\/sac\s*summary)/i;

const PAGE_CONTINUATION_NOISE_REGEX =
  /^(?:===\s*page\s*\d+\s*===|page\s*\d+\s*(?:of\s*\d+)?|continued\s*(?:on|from)?\s*page|contd\.?|brought\s*forward|carried\s*forward|b\/f|c\/f|tax\s*invoice\s*\(continued\)|invoice\s*no\.?\s*:|gstin\s*:)/i;

interface SourceTableLine {
  text: string;
  pageNumber?: number;
  boundingBox?: EvidenceBoundingBox;
  chunks?: PdfEvidenceChunk[];
  sourceLayer: 'pdf_text_layer' | 'tesseract_ocr' | 'fallback_parser';
  confidence?: number;
}

function splitTextIntoVisualColumns(line: SourceTableLine): Array<{ text: string; xCenter?: number; xLeft?: number; xRight?: number }> {
  // Prefer PDF.js X-coordinates when chunks are available
  if (line.chunks && line.chunks.length > 0) {
    const sorted = [...line.chunks].sort((a, b) => a.x - b.x);
    const groups: Array<{ text: string; xLeft: number; xRight: number; fontSize: number }> = [];
    for (const ch of sorted) {
      if (!ch.text.trim()) continue;
      const last = groups[groups.length - 1];
      const gap = last ? ch.x - last.xRight : Infinity;
      const gapThreshold = Math.max(4, (last?.fontSize || ch.fontSize || 10) * 0.55);
      // Merge only same-cell words separated by a normal space (never merge distinct columns separated by >= gapThreshold or negative overlap from adjacent narrow columns)
      const isSameCellSpace = last && gap >= -1 && gap <= gapThreshold;
      if (isSameCellSpace) {
        last.text = `${last.text} ${ch.text.trim()}`.replace(/\s+/g, ' ').trim();
        last.xRight = Math.max(last.xRight, ch.x + ch.width);
      } else {
        groups.push({
          text: ch.text.trim(),
          xLeft: ch.x,
          xRight: ch.x + ch.width,
          fontSize: ch.fontSize || 10,
        });
      }
    }
    return groups.map((g) => ({
      text: g.text,
      xLeft: g.xLeft,
      xRight: g.xRight,
      xCenter: (g.xLeft + g.xRight) / 2,
    }));
  }

  // Otherwise split on pipe or multi-space delimiters
  const parts = line.text
    .split(/\s*\|\s*|\t+|\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.map((text) => ({ text }));
}

function detectHeaderRow(line: SourceTableLine): DetectedColumn[] | null {
  const cells = splitTextIntoVisualColumns(line);
  if (cells.length < 3) return null;

  const detected: DetectedColumn[] = [];
  const usedSemantics = new Set<ColumnSemantic>();
  cells.forEach((cell, idx) => {
    const sem = classifyHeaderCell(cell.text);
    if (sem && !usedSemantics.has(sem)) {
      usedSemantics.add(sem);
      detected.push({
        semantic: sem,
        headerText: cell.text,
        colIndex: idx,
        xCenter: cell.xCenter,
        xLeft: cell.xLeft,
        xRight: cell.xRight,
      });
    }
  });

  // Require at least 3 distinct table header semantics including itemName or hsnSac, plus a numeric column
  const hasDescOrHsn = usedSemantics.has('itemName') || usedSemantics.has('hsnSac');
  const hasNumericCol =
    usedSemantics.has('quantity') ||
    usedSemantics.has('unitPrice') ||
    usedSemantics.has('taxableValue') ||
    usedSemantics.has('lineTotal') ||
    usedSemantics.has('grossAmount');

  if (detected.length >= 3 && hasDescOrHsn && hasNumericCol) {
    return detected;
  }
  return null;
}

function mapCellsToColumns(
  cells: Array<{ text: string; xCenter?: number; xLeft?: number; xRight?: number }>,
  columns: DetectedColumn[]
): Partial<Record<ColumnSemantic, string>> {
  const mapped: Partial<Record<ColumnSemantic, string>> = {};
  const hasCoords = columns.every((c) => typeof c.xCenter === 'number') && cells.every((c) => typeof c.xCenter === 'number');

  if (hasCoords) {
    // Variable column alignment by nearest horizontal column boundary
    for (const cell of cells) {
      let bestCol: DetectedColumn | null = null;
      let bestDist = Infinity;
      for (const col of columns) {
        const colLeft = col.xLeft ?? col.xCenter!;
        const colRight = col.xRight ?? col.xCenter!;
        const cellCenter = cell.xCenter!;
        let dist: number;
        if (cellCenter >= colLeft - 12 && cellCenter <= colRight + 12) {
          dist = Math.abs(cellCenter - col.xCenter!) * 0.25;
        } else {
          dist = Math.abs(cellCenter - col.xCenter!);
        }
        if (dist < bestDist) {
          bestDist = dist;
          bestCol = col;
        }
      }
      if (bestCol) {
        mapped[bestCol.semantic] = mapped[bestCol.semantic]
          ? `${mapped[bestCol.semantic]} ${cell.text}`.trim()
          : cell.text;
      }
    }
    return mapped;
  }

  // Exact column-count positional mapping
  if (cells.length === columns.length) {
    columns.forEach((col, i) => {
      mapped[col.semantic] = cells[i]?.text ?? '';
    });
    return mapped;
  }

  // Handle missing blank cells when pipe/space count is slightly shorter than header count
  // Strategy: anchor leading srNo/itemName from left and numeric totals from right without guessing blindly
  let leftPtr = 0;
  let rightCellPtr = cells.length - 1;
  let rightColPtr = columns.length - 1;

  if (columns[0]?.semantic === 'srNo' && cells[0] && /^\d+[.)]?$/.test(cells[0].text)) {
    mapped.srNo = cells[0].text;
    leftPtr = 1;
  }

  const descColIdx = columns.findIndex((c) => c.semantic === 'itemName');
  if (descColIdx >= 0 && leftPtr <= rightCellPtr) {
    // If column right after srNo is itemName, assign it
    if (descColIdx === leftPtr || (descColIdx === 1 && leftPtr === 0 && !/^\d+[.)]?$/.test(cells[0].text))) {
      mapped.itemName = cells[leftPtr].text;
      leftPtr += 1;
    }
  }

  // Map remaining right-hand numeric cells backwards to numeric columns
  while (rightCellPtr >= leftPtr && rightColPtr >= 0) {
    const col = columns[rightColPtr];
    if (col.semantic === 'srNo' || col.semantic === 'itemName') {
      rightColPtr -= 1;
      continue;
    }
    const cellText = cells[rightCellPtr].text;
    // Check if cell looks like HSN (4-8 digits) when column is hsnSac
    if (col.semantic === 'hsnSac') {
      if (/^\d{4,8}$/.test(cellText.replace(/\s+/g, ''))) {
        mapped.hsnSac = cellText;
        rightCellPtr -= 1;
      }
      rightColPtr -= 1;
      continue;
    }
    if (col.semantic === 'unit') {
      if (/^[A-Za-z]{1,8}\.?$/.test(cellText)) {
        mapped.unit = cellText;
        rightCellPtr -= 1;
      }
      rightColPtr -= 1;
      continue;
    }
    mapped[col.semantic] = cellText;
    rightCellPtr -= 1;
    rightColPtr -= 1;
  }

  // Any leftover middle cell before numeric columns: check HSN or append to description
  while (leftPtr <= rightCellPtr) {
    const leftover = cells[leftPtr].text;
    if (!mapped.hsnSac && /^\d{4,8}$/.test(leftover)) {
      mapped.hsnSac = leftover;
    } else if (!mapped.unit && /^[A-Za-z]{2,6}$/.test(leftover) && columns.some((c) => c.semantic === 'unit')) {
      mapped.unit = leftover;
    } else if (!mapped.itemName) {
      mapped.itemName = leftover;
    } else {
      mapped.itemName = `${mapped.itemName} ${leftover}`.trim();
    }
    leftPtr += 1;
  }

  return mapped;
}

function mergeBoundingBoxes(a?: EvidenceBoundingBox, b?: EvidenceBoundingBox): EvidenceBoundingBox | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.coordinateSystem !== b.coordinateSystem) return a;
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxRight = Math.max(a.x + a.width, b.x + b.width);
  const maxBottom = Math.max(a.y + a.height, b.y + b.height);
  return {
    x: Number(minX.toFixed(2)),
    y: Number(minY.toFixed(2)),
    width: Number(Math.max(1, maxRight - minX).toFixed(2)),
    height: Number(Math.max(1, maxBottom - minY).toFixed(2)),
    coordinateSystem: a.coordinateSystem,
    ...(a.pageWidth ? { pageWidth: a.pageWidth } : {}),
    ...(a.pageHeight ? { pageHeight: a.pageHeight } : {}),
  };
}

function parseQtyAndUnitCell(qtyRaw?: string, unitRaw?: string): { qty?: number; unit?: string } {
  let unit = unitRaw?.trim() || undefined;
  if (!qtyRaw) return { unit };
  const trimmed = qtyRaw.trim();
  const comboMatch = trimmed.match(/^(\(?[+-]?\d+(?:,\d{3})*(?:\.\d+)?\)?)\s*([A-Za-z]{1,10}\.?)$/);
  if (comboMatch) {
    return {
      qty: parseInvoiceNumberToken(comboMatch[1]),
      unit: unit || comboMatch[2].replace(/\.$/, '').toUpperCase(),
    };
  }
  return {
    qty: parseInvoiceNumberToken(trimmed),
    unit: unit ? unit.replace(/\.$/, '').toUpperCase() : undefined,
  };
}

function parseDiscountCell(discRaw?: string, discPctRaw?: string): { discount?: number; discountPercent?: number } {
  let discount = parseInvoiceNumberToken(discRaw);
  let discountPercent = parseInvoiceNumberToken(discPctRaw);
  if (discRaw && discRaw.includes('%') && discountPercent === undefined) {
    discountPercent = parseInvoiceNumberToken(discRaw);
    discount = undefined;
  }
  return { discount, discountPercent };
}

function isLikelyContinuationLine(params: {
  line: SourceTableLine;
  cells: Array<{ text: string; xCenter?: number; xLeft?: number; xRight?: number }>;
  columns: DetectedColumn[];
  previousRowBbox?: EvidenceBoundingBox;
  previousRowPage?: number;
}): boolean {
  const { line, cells, columns, previousRowBbox, previousRowPage } = params;
  const trimmed = line.text.trim();
  if (!trimmed || cells.length === 0) return false;
  if (TABLE_TERMINATOR_REGEX.test(trimmed) || PAGE_CONTINUATION_NOISE_REGEX.test(trimmed)) return false;

  // Never merge a row that starts with a new serial number followed by text/columns
  if (/^\d+[.)]\s+[A-Za-z\u0900-\u097F]/.test(trimmed)) return false;
  if (cells.length >= 3) {
    const numericCells = cells.filter((c) => parseInvoiceNumberToken(c.text) !== undefined);
    if (numericCells.length >= 2) return false;
  }

  // Must contain alphabetic text (description continuation, model/SKU, UOM conversion note)
  if (!/[A-Za-z\u0900-\u097F]/.test(trimmed)) return false;

  // Check if line contains price/amount tail that signals an independent row
  const hasIndependentTotals =
    cells.length >= 2 &&
    cells.slice(1).some((c) => parseInvoiceNumberToken(c.text) !== undefined && /\d+\.\d{2}/.test(c.text));
  if (hasIndependentTotals) return false;

  // If coordinates exist on same page, verify proximity and horizontal alignment with description column
  if (
    previousRowBbox &&
    line.boundingBox &&
    previousRowPage === line.pageNumber &&
    previousRowBbox.coordinateSystem === line.boundingBox.coordinateSystem
  ) {
    const descCol = columns.find((c) => c.semantic === 'itemName');
    const verticalGap =
      previousRowBbox.coordinateSystem === 'pdf_points_bottom_left'
        ? previousRowBbox.y - (line.boundingBox.y + line.boundingBox.height)
        : line.boundingBox.y - (previousRowBbox.y + previousRowBbox.height);
    // Reject unrelated rows separated by a large blank vertical gap (> 26pt or > 60px)
    const maxGap = previousRowBbox.coordinateSystem === 'pdf_points_bottom_left' ? 26 : 60;
    if (verticalGap > maxGap) return false;

    if (descCol?.xLeft !== undefined && cells[0]?.xLeft !== undefined) {
      if (Math.abs(cells[0].xLeft - descCol.xLeft) > 85) return false;
    }
  }

  return cells.length <= 2;
}

function buildSourceLines(params: {
  rawText: string;
  pdfPages?: PdfPageEvidence[];
  tesseractPages?: TesseractPageEvidence[];
}): SourceTableLine[] {
  const { rawText, pdfPages = [], tesseractPages = [] } = params;
  if (pdfPages.length > 0) {
    return pdfPages.flatMap((page) =>
      page.lines.map((line) => ({
        text: line.text,
        pageNumber: line.pageNumber,
        boundingBox: line.boundingBox,
        chunks: line.chunks,
        sourceLayer: 'pdf_text_layer' as const,
      }))
    );
  }
  if (tesseractPages.length > 0 && tesseractPages.some((p) => p.lines.length > 0)) {
    return tesseractPages.flatMap((page) =>
      page.lines.map((line) => ({
        text: line.text,
        pageNumber: line.pageNumber,
        boundingBox: line.boundingBox,
        sourceLayer: 'tesseract_ocr' as const,
        confidence: line.confidence,
      }))
    );
  }

  // Fallback raw text split (tracks explicit `=== Page N ===` markers when present)
  const lines: SourceTableLine[] = [];
  let currentPage: number | undefined;
  for (const rawLine of (rawText || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const pageMarker = trimmed.match(/^===\s*Page\s*(\d+)\s*===$/i);
    if (pageMarker) {
      currentPage = Number(pageMarker[1]);
      continue;
    }
    lines.push({
      text: trimmed,
      ...(currentPage !== undefined ? { pageNumber: currentPage } : {}),
      sourceLayer: 'fallback_parser',
    });
  }
  return lines;
}

/**
 * Reconstructs structured 15-field GST line items from PDF.js coordinates,
 * Tesseract lines, raw OCR text, and/or Gemini Vision rows.
 * - Handles wrapped descriptions, repeated headers, page continuations,
 *   variable columns, decimal quantities, negative credit notes, and missing cells.
 * - Never merges unrelated rows and never invents missing values.
 */
export function reconstructLineItemsFromDocument(params: {
  rawText: string;
  pdfPages?: PdfPageEvidence[];
  tesseractPages?: TesseractPageEvidence[];
  aiItems?: RawExtractedLineItem[];
  voucherType?: string;
  explicitTaxMode?: LineItemTaxMode;
  explicitDiscountBasis?: LineItemDiscountBasis;
}): LineItemReconstructionResult {
  const {
    rawText,
    pdfPages = [],
    tesseractPages = [],
    aiItems = [],
    voucherType = '',
    explicitTaxMode,
    explicitDiscountBasis,
  } = params;

  const detectedTaxMode = detectDocumentTaxMode(rawText, explicitTaxMode);
  const detectedDiscountBasis = detectDocumentDiscountBasis(rawText, explicitDiscountBasis);
  const sourceLines = buildSourceLines({ rawText, pdfPages, tesseractPages });

  const tableItems: NoSQLBillItem[] = [];
  const tableProvenance: ReconstructedRowProvenance[] = [];
  let activeColumns: DetectedColumn[] | null = null;
  let tableHeadersDetected: string[] = [];
  let repeatedHeadersSkipped = 0;
  let wrappedLinesMerged = 0;
  let tableTerminated = false;
  let firstTablePage: number | undefined;
  const pagesSet = new Set<number>();

  for (let idx = 0; idx < sourceLines.length; idx++) {
    const line = sourceLines[idx];
    const trimmed = line.text.trim();
    if (!trimmed) continue;

    // Detect table header row (or repeated header on continuation page)
    const maybeHeader = detectHeaderRow(line);
    if (maybeHeader) {
      if (activeColumns && tableItems.length > 0) {
        repeatedHeadersSkipped += 1;
      } else {
        tableHeadersDetected = maybeHeader.map((c) => c.headerText);
      }
      activeColumns = maybeHeader;
      tableTerminated = false;
      continue;
    }

    if (!activeColumns) continue;

    if (PAGE_CONTINUATION_NOISE_REGEX.test(trimmed)) {
      continue;
    }

    if (TABLE_TERMINATOR_REGEX.test(trimmed)) {
      tableTerminated = true;
      continue;
    }

    // After a table summary/footer block, only resume if a new header appears
    if (tableTerminated) continue;

    const cells = splitTextIntoVisualColumns(line);
    if (cells.length === 0) continue;

    const prevItem = tableItems[tableItems.length - 1];
    const prevProv = tableProvenance[tableProvenance.length - 1];

    // Check wrapped description continuation BEFORE creating a new row
    if (
      prevItem &&
      prevProv &&
      isLikelyContinuationLine({
        line,
        cells,
        columns: activeColumns,
        previousRowBbox: prevProv.boundingBox,
        previousRowPage: prevProv.pageNumber,
      })
    ) {
      const extraText = cells.map((c) => c.text).join(' ').trim();
      prevItem.itemName = `${prevItem.itemName} ${extraText}`.replace(/\s+/g, ' ').trim();
      const conv = parseExplicitUomConversion(prevItem.itemName);
      if (conv && !prevItem.uomConversion) {
        prevItem.uomConversion = conv;
      }
      prevProv.rawLines.push(trimmed);
      prevProv.evidenceSnippet = prevProv.rawLines.join(' ').slice(0, 180);
      prevProv.wrappedLineCount += 1;
      if (prevProv.pageNumber === line.pageNumber) {
        prevProv.boundingBox = mergeBoundingBoxes(prevProv.boundingBox, line.boundingBox);
      }
      wrappedLinesMerged += 1;
      continue;
    }

    const mapped = mapCellsToColumns(cells, activeColumns);
    const { qty, unit } = parseQtyAndUnitCell(mapped.quantity, mapped.unit);
    const { discount, discountPercent } = parseDiscountCell(mapped.discount, mapped.discountPercent);
    const unitPrice = parseInvoiceNumberToken(mapped.unitPrice);
    const grossAmount = parseInvoiceNumberToken(mapped.grossAmount);
    const taxableValue = parseInvoiceNumberToken(mapped.taxableValue);
    const gstRateRaw = mapped.gstRate;
    const isExemptRow =
      Boolean(gstRateRaw && /^(?:exempt|exempted|nil)$/i.test(gstRateRaw.trim())) ||
      /\b(?:exempt|nil\s*rated)\b/i.test(mapped.itemName || '');
    const isZeroRatedRow =
      /\b(?:zero\s*rated|export\s*lut)\b/i.test(mapped.itemName || '') ||
      detectedTaxMode === 'zero_rated';
    const gstRate = isExemptRow ? 0 : parseInvoiceNumberToken(gstRateRaw);
    const cgstAmount = parseInvoiceNumberToken(mapped.cgstAmount);
    const sgstAmount = parseInvoiceNumberToken(mapped.sgstAmount);
    const igstAmount = parseInvoiceNumberToken(mapped.igstAmount);
    const cessAmount = parseInvoiceNumberToken(mapped.cessAmount);
    const lineTotal = parseInvoiceNumberToken(mapped.lineTotal);

    const hasAnyFinancialVal =
      qty !== undefined ||
      unitPrice !== undefined ||
      grossAmount !== undefined ||
      taxableValue !== undefined ||
      lineTotal !== undefined;

    let itemName = (mapped.itemName || '').replace(/^\d+[.)]\s+/, '').trim();
    if (!itemName && !hasAnyFinancialVal) continue;
    if (!itemName && hasAnyFinancialVal) {
      // Incomplete row with numbers but missing description -> keep honestly and flag missing description
      itemName = '';
    }

    // Inline HSN fallback if printed inside description e.g. "(HSN: 8471)"
    let hsnSac = (mapped.hsnSac || '').replace(/[^\dA-Za-z]/g, '').trim();
    if (!hsnSac && itemName) {
      const inlineHsn = itemName.match(/\(?\b(?:HSN|SAC)\s*[:.-]?\s*(\d{4,8})\)?/i);
      if (inlineHsn?.[1]) {
        hsnSac = inlineHsn[1];
        itemName = itemName.replace(inlineHsn[0], '').replace(/\s+/g, ' ').trim();
      }
    }

    const uomConversion = parseExplicitUomConversion(itemName);
    const missingSourceFields: string[] = [];
    if (!itemName) missingSourceFields.push('itemName');
    if (qty === undefined) missingSourceFields.push('quantity');
    if (unitPrice === undefined) missingSourceFields.push('unitPrice');
    if (taxableValue === undefined && grossAmount === undefined) missingSourceFields.push('taxableValue');
    if (lineTotal === undefined) missingSourceFields.push('lineTotal');

    const rowTaxMode: LineItemTaxMode = isExemptRow
      ? 'exempt'
      : isZeroRatedRow
      ? 'zero_rated'
      : detectedTaxMode;

    if (line.pageNumber !== undefined) {
      pagesSet.add(line.pageNumber);
      if (firstTablePage === undefined) firstTablePage = line.pageNumber;
    }

    const rowIndex = tableItems.length;
    const item: NoSQLBillItem = {
      id: `item-tbl-${rowIndex + 1}`,
      itemName,
      hsnSac,
      quantity: qty ?? 0,
      unit: unit || '',
      unitPrice: unitPrice ?? 0,
      ...(grossAmount !== undefined ? { grossAmount } : {}),
      discount: discount ?? 0,
      ...(discountPercent !== undefined ? { discountPercent } : {}),
      taxableValue: taxableValue ?? 0,
      gstRate: gstRate ?? 0,
      cgstAmount: cgstAmount ?? 0,
      sgstAmount: sgstAmount ?? 0,
      igstAmount: igstAmount ?? 0,
      ...(cessAmount !== undefined ? { cessAmount } : {}),
      lineTotal: lineTotal ?? 0,
      taxMode: rowTaxMode,
      discountBasis: detectedDiscountBasis,
      ...(uomConversion ? { uomConversion } : {}),
      ...(missingSourceFields.length > 0 ? { missingSourceFields } : {}),
      extraColumns: {},
    };

    tableItems.push(item);
    tableProvenance.push({
      rowIndex,
      sourceLayer: line.sourceLayer,
      ...(line.pageNumber !== undefined ? { pageNumber: line.pageNumber } : {}),
      rawLines: [trimmed],
      evidenceSnippet: trimmed.slice(0, 180),
      ...(line.boundingBox ? { boundingBox: line.boundingBox } : {}),
      evidenceVerification: 'exact_text_match',
      ...(line.confidence !== undefined ? { confidenceValue: line.confidence } : {}),
      confidenceSource: line.confidence !== undefined ? 'tesseract_reported' : 'unavailable',
      missingSourceFields,
      wrappedLineCount: 0,
      isPageContinuation:
        firstTablePage !== undefined && line.pageNumber !== undefined && line.pageNumber > firstTablePage,
    });
  }

  // Normalize AI Vision items honestly (NEVER invent missing cells!)
  const normalizedAiItems: NoSQLBillItem[] = [];
  const normalizedAiProvenance: ReconstructedRowProvenance[] = [];

  if (Array.isArray(aiItems) && aiItems.length > 0) {
    aiItems.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const itemName = String(raw.itemName ?? raw.description ?? '').replace(/\s+/g, ' ').trim();
      const hsnSac = String(raw.hsnSac ?? '').trim();
      const qty = parseInvoiceNumberToken(raw.quantity);
      const unit = typeof raw.unit === 'string' ? raw.unit.trim() : '';
      const unitPrice = parseInvoiceNumberToken(raw.unitPrice);
      const grossAmount = parseInvoiceNumberToken(raw.grossAmount);
      const discount = parseInvoiceNumberToken(raw.discount);
      const discountPercent = parseInvoiceNumberToken(raw.discountPercent);
      const taxableValue = parseInvoiceNumberToken(raw.taxableValue);
      const gstRate = parseInvoiceNumberToken(raw.gstRate);
      const cgstAmount = parseInvoiceNumberToken(raw.cgstAmount);
      const sgstAmount = parseInvoiceNumberToken(raw.sgstAmount);
      const igstAmount = parseInvoiceNumberToken(raw.igstAmount);
      const cessAmount = parseInvoiceNumberToken(raw.cessAmount);
      const cessRate = parseInvoiceNumberToken(raw.cessRate);
      const lineTotal = parseInvoiceNumberToken(raw.lineTotal);

      const extraColsObj: Record<string, string> = {};
      if (Array.isArray(raw.extraColumns)) {
        raw.extraColumns.forEach((col: any) => {
          if (col?.columnName && col?.value !== undefined) {
            extraColsObj[String(col.columnName).trim()] = String(col.value).trim();
          }
        });
      } else if (raw.extraColumns && typeof raw.extraColumns === 'object') {
        for (const [k, v] of Object.entries(raw.extraColumns as Record<string, unknown>)) {
          if (k.trim() && v !== undefined && v !== null) {
            extraColsObj[k.trim()] = String(v).trim();
          }
        }
      }

      const missingSourceFields: string[] = [];
      if (!itemName) missingSourceFields.push('itemName');
      if (qty === undefined) missingSourceFields.push('quantity');
      if (unitPrice === undefined) missingSourceFields.push('unitPrice');
      if (taxableValue === undefined && grossAmount === undefined) missingSourceFields.push('taxableValue');
      if (lineTotal === undefined) missingSourceFields.push('lineTotal');

      const rowTaxMode = detectDocumentTaxMode(itemName, raw.taxMode) !== 'unknown'
        ? detectDocumentTaxMode(itemName, raw.taxMode)
        : detectedTaxMode;
      const rowDiscountBasis = detectDocumentDiscountBasis(itemName, raw.discountBasis) !== 'unknown'
        ? detectDocumentDiscountBasis(itemName, raw.discountBasis)
        : detectedDiscountBasis;
      const uomConversion = parseExplicitUomConversion(itemName);

      const rawPage =
        typeof raw.pageNumber === 'number' && Number.isInteger(raw.pageNumber) && raw.pageNumber >= 1
          ? raw.pageNumber
          : undefined;

      // Ground AI row against actual PDF/Tesseract/text line with page-aware precedence
      // (row-level only; never allow a Page 1 prefix match to overwrite a known Page 2..10 provenance)
      const matchingSourceLine = itemName
        ? (() => {
            const fullLower = itemName.toLowerCase().trim();
            const prefix = fullLower.slice(0, Math.min(24, fullLower.length));
            if (rawPage !== undefined) {
              const exactOnPage = sourceLines.find(
                (sl) => sl.pageNumber === rawPage && sl.text.toLowerCase().includes(fullLower)
              );
              if (exactOnPage) return exactOnPage;
              const prefixOnPage = sourceLines.find(
                (sl) =>
                  sl.pageNumber === rawPage &&
                  prefix.length >= 4 &&
                  sl.text.toLowerCase().includes(prefix)
              );
              if (prefixOnPage) return prefixOnPage;
            }
            const exactAnyPage = sourceLines.find((sl) =>
              sl.text.toLowerCase().includes(fullLower)
            );
            if (exactAnyPage) return exactAnyPage;
            if (rawPage !== undefined) {
              return undefined;
            }
            return sourceLines.find((sl) => {
              const normLine = sl.text.toLowerCase();
              return prefix.length >= 4 && normLine.includes(prefix);
            });
          })()
        : undefined;

      const resolvedPage = rawPage ?? matchingSourceLine?.pageNumber;
      if (resolvedPage !== undefined) pagesSet.add(resolvedPage);

      const item: NoSQLBillItem = {
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `item-ai-${idx + 1}`,
        itemName,
        hsnSac,
        quantity: qty ?? 0,
        unit,
        unitPrice: unitPrice ?? 0,
        ...(grossAmount !== undefined ? { grossAmount } : {}),
        discount: discount ?? 0,
        ...(discountPercent !== undefined ? { discountPercent } : {}),
        taxableValue: taxableValue ?? 0,
        gstRate: gstRate ?? 0,
        cgstAmount: cgstAmount ?? 0,
        sgstAmount: sgstAmount ?? 0,
        igstAmount: igstAmount ?? 0,
        ...(cessAmount !== undefined ? { cessAmount } : {}),
        ...(cessRate !== undefined ? { cessRate } : {}),
        lineTotal: lineTotal ?? 0,
        taxMode: rowTaxMode,
        discountBasis: rowDiscountBasis,
        ...(uomConversion ? { uomConversion } : {}),
        ...(missingSourceFields.length > 0 ? { missingSourceFields } : {}),
        extraColumns: extraColsObj,
      };

      normalizedAiItems.push(item);
      normalizedAiProvenance.push({
        rowIndex: idx,
        sourceLayer: matchingSourceLine ? matchingSourceLine.sourceLayer : 'gemini_vision',
        ...(resolvedPage !== undefined ? { pageNumber: resolvedPage } : {}),
        rawLines: matchingSourceLine ? [matchingSourceLine.text] : [],
        ...(matchingSourceLine ? { evidenceSnippet: matchingSourceLine.text.slice(0, 180) } : {}),
        ...(matchingSourceLine?.boundingBox ? { boundingBox: matchingSourceLine.boundingBox } : {}),
        evidenceVerification: matchingSourceLine ? 'normalized_text_match' : 'unavailable',
        ...(matchingSourceLine?.confidence !== undefined ? { confidenceValue: matchingSourceLine.confidence } : {}),
        confidenceSource:
          matchingSourceLine?.confidence !== undefined ? 'tesseract_reported' : 'unavailable',
        missingSourceFields,
        wrappedLineCount: 0,
        isPageContinuation: Boolean(resolvedPage && resolvedPage > 1),
      });
    });
  }

  // Decide between AI items and coordinate-reconstructed table items without losing rows or tax columns
  const notices: string[] = [];
  let finalItems: NoSQLBillItem[];
  let finalProvenance: ReconstructedRowProvenance[];

  if (normalizedAiItems.length > 0 && tableItems.length === 0) {
    finalItems = normalizedAiItems;
    finalProvenance = normalizedAiProvenance;
  } else if (tableItems.length > 0 && normalizedAiItems.length === 0) {
    finalItems = tableItems;
    finalProvenance = tableProvenance;
  } else if (normalizedAiItems.length > 0 && tableItems.length > 0) {
    // If coordinate table found MORE rows (e.g. page 3+ continuation beyond Vision's 2-image cap),
    // merge missing continuation rows while preserving AI richness on matched rows.
    if (tableItems.length > normalizedAiItems.length) {
      finalItems = [...normalizedAiItems];
      finalProvenance = [...normalizedAiProvenance];
      const buildRowDedupKey = (it: NoSQLBillItem, prov?: ReconstructedRowProvenance) =>
        `${it.itemName.toLowerCase().trim()}::${it.taxableValue}::${it.lineTotal}::${prov?.pageNumber ?? ''}`;
      const existingKeys = new Set(
        normalizedAiItems.map((i, idx) => buildRowDedupKey(i, normalizedAiProvenance[idx]))
      );
      for (let i = 0; i < tableItems.length; i++) {
        const tItem = tableItems[i];
        const key = buildRowDedupKey(tItem, tableProvenance[i]);
        const nameOnlyMatchOnSamePage = normalizedAiItems.some(
          (aiIt, aiIdx) =>
            aiIt.itemName.toLowerCase().trim() === tItem.itemName.toLowerCase().trim() &&
            aiIt.lineTotal === tItem.lineTotal &&
            (normalizedAiProvenance[aiIdx]?.pageNumber === undefined ||
              tableProvenance[i]?.pageNumber === undefined ||
              normalizedAiProvenance[aiIdx]?.pageNumber === tableProvenance[i]?.pageNumber)
        );
        if (!existingKeys.has(key) && !nameOnlyMatchOnSamePage) {
          existingKeys.add(key);
          finalItems.push(tItem);
          finalProvenance.push({
            ...tableProvenance[i],
            rowIndex: finalItems.length - 1,
          });
        }
      }
      notices.push(
        `Coordinate table reconstruction appended ${finalItems.length - normalizedAiItems.length} additional row(s) found in text layer beyond AI Vision rows.`
      );
    } else {
      // Enrich AI rows with real PDF/Tesseract coordinate provenance & wrapped description if AI truncated it
      // Only pair table row i with AI row i when their page numbers are compatible (never cross-contaminate pages).
      finalItems = normalizedAiItems.map((aiItem, i) => {
        const matchedTable = tableItems[i];
        const aiProv = normalizedAiProvenance[i];
        const tProv = tableProvenance[i];
        const pageCompatible =
          aiProv?.pageNumber === undefined ||
          tProv?.pageNumber === undefined ||
          aiProv.pageNumber === tProv.pageNumber;
        if (!matchedTable || !pageCompatible) return aiItem;
        return {
          ...aiItem,
          grossAmount: aiItem.grossAmount ?? matchedTable.grossAmount,
          discountPercent: aiItem.discountPercent ?? matchedTable.discountPercent,
          cessAmount: aiItem.cessAmount ?? matchedTable.cessAmount,
          uomConversion: aiItem.uomConversion ?? matchedTable.uomConversion,
        };
      });
      finalProvenance = normalizedAiProvenance.map((prov, i) => {
        const tProv = tableProvenance[i];
        const pageCompatible =
          prov.pageNumber === undefined ||
          tProv?.pageNumber === undefined ||
          prov.pageNumber === tProv.pageNumber;
        if (!prov.boundingBox && tProv?.boundingBox && pageCompatible) {
          const mergedPage = prov.pageNumber ?? tProv.pageNumber;
          return {
            ...prov,
            sourceLayer: tProv.sourceLayer,
            ...(mergedPage !== undefined ? { pageNumber: mergedPage } : {}),
            boundingBox: tProv.boundingBox,
            evidenceSnippet: tProv.evidenceSnippet ?? prov.evidenceSnippet,
            rawLines: tProv.rawLines.length > 0 ? tProv.rawLines : prov.rawLines,
            evidenceVerification: tProv.evidenceVerification,
            wrappedLineCount: tProv.wrappedLineCount,
            isPageContinuation: Boolean(mergedPage && mergedPage > 1),
          };
        }
        return prov;
      });
    }
  } else {
    finalItems = [];
    finalProvenance = [];
  }

  if (/credit\s*note/i.test(voucherType) && finalItems.some((it) => it.lineTotal > 0)) {
    notices.push(
      'Document appears to be a Credit Note with positive line totals — verify sign convention before posting.'
    );
  }

  return {
    items: finalItems,
    rowProvenance: finalProvenance,
    detectedTaxMode,
    detectedDiscountBasis,
    tableHeadersDetected,
    pagesCovered: Array.from(pagesSet).sort((a, b) => a - b),
    repeatedHeadersSkipped,
    wrappedLinesMerged,
    notices,
  };
}

// ---------------------------------------------------------------------------
// 5. Deterministic GST Line-Item & Invoice Arithmetic Reconciliation Engine
//    - Never silently changes extracted values to force totals to match
//    - Preserves original extracted values alongside rule_derived calculations
//    - Never assumes an unknown tax treatment or discount basis
// ---------------------------------------------------------------------------

export interface InvoiceReconciliationInput {
  items: NoSQLBillItem[];
  subtotal?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  cessAmount?: number;
  taxAmount?: number;
  discountAmount?: number;
  otherCharges?: number;
  roundOff?: number;
  grandTotal?: number;
  sellerGstin?: string;
  buyerGstin?: string;
  placeOfSupply?: string;
  voucherType?: string;
  taxMode?: LineItemTaxMode;
  discountBasis?: LineItemDiscountBasis;
  /** Optional explicit tolerance from workspace/document settings. If omitted, uses strict 0.01 paise tolerance. */
  configuredTolerance?: number;
}

function inferSupplyType(input: InvoiceReconciliationInput): InvoiceReconciliationReport['supplyType'] {
  const sumCgst = decSum(input.items.map((i) => i.cgstAmount));
  const sumSgst = decSum(input.items.map((i) => i.sgstAmount));
  const sumIgst = decSum(input.items.map((i) => i.igstAmount));
  const invCgst = input.cgstAmount ?? 0;
  const invSgst = input.sgstAmount ?? 0;
  const invIgst = input.igstAmount ?? 0;

  const hasIgst = Math.abs(sumIgst) > 0 || Math.abs(invIgst) > 0;
  const hasCgstSgst = Math.abs(sumCgst) > 0 || Math.abs(sumSgst) > 0 || Math.abs(invCgst) > 0 || Math.abs(invSgst) > 0;

  if (hasIgst && !hasCgstSgst) return 'inter_state';
  if (hasCgstSgst && !hasIgst) return 'intra_state';

  const sellerState = (input.sellerGstin || '').trim().slice(0, 2);
  const buyerState = (input.buyerGstin || '').trim().slice(0, 2);
  if (/^\d{2}$/.test(sellerState) && /^\d{2}$/.test(buyerState)) {
    return sellerState === buyerState ? 'intra_state' : 'inter_state';
  }

  const allZeroRate = input.items.length > 0 && input.items.every((i) => (Number(i.gstRate) || 0) === 0);
  if (allZeroRate) return 'exempt_or_zero';
  return 'unknown';
}

export function reconcileInvoiceLineItems(input: InvoiceReconciliationInput): InvoiceReconciliationReport {
  const items = Array.isArray(input.items) ? input.items : [];
  const supplyType = inferSupplyType(input);
  const isCreditNote =
    /credit\s*note/i.test(input.voucherType || '') ||
    (typeof input.grandTotal === 'number' && input.grandTotal < 0) ||
    items.some((it) => it.quantity < 0 || it.taxableValue < 0 || it.lineTotal < 0);

  // Respect explicit configured tolerance; never invent an arbitrary hidden tolerance.
  // Default is strict ₹0.01 (1 paisa) for exact decimal rounding; explicit printed roundOff is added deterministically.
  const hasConfiguredTolerance =
    typeof input.configuredTolerance === 'number' &&
    Number.isFinite(input.configuredTolerance) &&
    input.configuredTolerance >= 0;
  const tolerance = hasConfiguredTolerance ? roundDecimal(input.configuredTolerance!, 2) : 0.01;
  const toleranceSource: InvoiceReconciliationReport['toleranceSource'] = hasConfiguredTolerance
    ? 'configured'
    : typeof input.roundOff === 'number' && Number.isFinite(input.roundOff) && input.roundOff !== 0
    ? 'document_round_off'
    : 'strict_paise';

  const docTaxMode: LineItemTaxMode = input.taxMode || 'unknown';
  const docDiscountBasis: LineItemDiscountBasis = input.discountBasis || 'unknown';

  const rowResults: LineItemReconciliationResult[] = items.map((item, rowIndex) => {
    const checks: ArithmeticCheckResult[] = [];
    const reviewReasons: string[] = [];
    const missingSourceFields: string[] = [...(item.missingSourceFields || [])];
    const conflictingSourceFields: string[] = [];
    const ruleDerivedFields: LineItemReconciliationResult['ruleDerivedFields'] = [];

    const hasQty = !missingSourceFields.includes('quantity') && Number.isFinite(item.quantity) && item.quantity !== 0;
    const hasRate = !missingSourceFields.includes('unitPrice') && Number.isFinite(item.unitPrice) && item.unitPrice !== 0;
    const hasGross = typeof item.grossAmount === 'number' && Number.isFinite(item.grossAmount);
    const hasDiscountAmt = typeof item.discount === 'number' && Number.isFinite(item.discount) && item.discount !== 0;
    const hasDiscountPct =
      typeof item.discountPercent === 'number' && Number.isFinite(item.discountPercent) && item.discountPercent !== 0;
    const hasTaxable = !missingSourceFields.includes('taxableValue') && Number.isFinite(item.taxableValue);
    const hasGstRate = Number.isFinite(item.gstRate);
    const hasCgst = Number.isFinite(item.cgstAmount);
    const hasSgst = Number.isFinite(item.sgstAmount);
    const hasIgst = Number.isFinite(item.igstAmount);
    const hasCess = typeof item.cessAmount === 'number' && Number.isFinite(item.cessAmount);
    const hasCessRate = typeof item.cessRate === 'number' && Number.isFinite(item.cessRate) && item.cessRate > 0;
    const hasLineTotal = !missingSourceFields.includes('lineTotal') && Number.isFinite(item.lineTotal);

    const qty = hasQty ? item.quantity : null;
    const rate = hasRate ? item.unitPrice : null;
    const gstRate = hasGstRate ? item.gstRate : null;
    const cgst = hasCgst ? item.cgstAmount : 0;
    const sgst = hasSgst ? item.sgstAmount : 0;
    const igst = hasIgst ? item.igstAmount : 0;
    const cess = hasCess ? item.cessAmount! : 0;
    const printedLineTotal = hasLineTotal ? item.lineTotal : null;
    const isCreditNoteLine =
      isCreditNote || (qty !== null && qty < 0) || item.taxableValue < 0 || item.lineTotal < 0;

    // Resolve taxMode honestly (never silently assume an unknown tax treatment!)
    let rowTaxMode: LineItemTaxMode = item.taxMode && item.taxMode !== 'unknown' ? item.taxMode : docTaxMode;
    const taxModeUnstated = rowTaxMode === 'unknown';
    if (rowTaxMode === 'unknown') {
      if ((gstRate === 0 || gstRate === null) && cgst === 0 && sgst === 0 && igst === 0 && cess === 0) {
        if (hasTaxable && hasLineTotal && decDiff(item.taxableValue, item.lineTotal) <= tolerance && item.taxableValue !== 0) {
          rowTaxMode = 'exempt';
        }
      }
    }

    // Resolve discount basis honestly (never silently assume an unknown discount basis!)
    const rowDiscountBasis: LineItemDiscountBasis =
      item.discountBasis && item.discountBasis !== 'unknown' ? item.discountBasis : docDiscountBasis;
    if ((hasDiscountAmt || hasDiscountPct) && rowDiscountBasis === 'unknown') {
      reviewReasons.push('Discount basis (before tax vs after tax) is not stated and requires manual CA review.');
      checks.push({
        ruleId: 'discount_basis_unknown',
        ruleFormula: 'Explicit before-tax or after-tax discount basis required',
        field: 'discount',
        extractedValue: hasDiscountAmt ? item.discount : item.discountPercent ?? null,
        derivedValue: null,
        variance: null,
        toleranceUsed: tolerance,
        status: 'review_required',
        reason: 'Unknown discount basis — manual CA verification required.',
      });
    }

    if (taxModeUnstated && (gstRate || 0) > 0) {
      reviewReasons.push('Tax treatment (tax-inclusive vs tax-exclusive) is not stated and requires manual review.');
      checks.push({
        ruleId: 'tax_mode_unknown',
        ruleFormula: 'Explicit tax-exclusive or tax-inclusive rate structure required',
        field: 'taxableValue',
        extractedValue: hasTaxable ? item.taxableValue : null,
        derivedValue: null,
        variance: null,
        toleranceUsed: tolerance,
        status: 'review_required',
        reason: 'Unknown tax treatment — manual CA verification required.',
      });
    }

    // Check missing source fields
    if (missingSourceFields.length > 0) {
      reviewReasons.push(`Missing source cells: ${missingSourceFields.join(', ')}.`);
      checks.push({
        ruleId: 'missing_source_cells',
        ruleFormula: 'All mandatory row cells must be present in source document',
        field: missingSourceFields[0],
        extractedValue: null,
        derivedValue: null,
        variance: null,
        toleranceUsed: tolerance,
        status: 'review_required',
        reason: `Row has blank/missing source cells (${missingSourceFields.join(', ')}); missing values were not invented.`,
      });
    }

    // Rule 1: Quantity × Rate = Gross Amount (accounting for explicit UOM conversion ONLY when printed on invoice)
    let derivedGross: number | null = null;
    if (qty !== null && rate !== null) {
      const directGross = decMul(qty, rate, 2);
      let usedUomFactor: number | null = null;
      if (item.uomConversion && Number.isFinite(item.uomConversion.factor) && item.uomConversion.factor > 0) {
        const convertedQty = decMul(qty, item.uomConversion.factor, 6);
        const convertedGross = decMul(convertedQty, rate, 2);
        const matchesConverted =
          (hasGross && decDiff(item.grossAmount!, convertedGross) <= tolerance) ||
          (!hasGross &&
            hasTaxable &&
            decDiff(decSub(convertedGross, item.discount || 0), item.taxableValue) <= tolerance);
        if (matchesConverted) {
          derivedGross = convertedGross;
          usedUomFactor = item.uomConversion.factor;
        } else {
          derivedGross = directGross;
        }
      } else {
        derivedGross = directGross;
      }

      const grossFormula = usedUomFactor
        ? `quantity × uomFactor(${usedUomFactor}) × unitPrice = grossAmount`
        : 'quantity × unitPrice = grossAmount';

      if (hasGross) {
        const grossVar = decDiff(item.grossAmount!, derivedGross);
        const passed = grossVar <= tolerance;
        checks.push({
          ruleId: 'qty_x_rate_gross',
          ruleFormula: grossFormula,
          field: 'grossAmount',
          extractedValue: item.grossAmount!,
          derivedValue: derivedGross,
          variance: grossVar,
          toleranceUsed: tolerance,
          status: passed ? 'pass' : 'mismatch',
          reason: passed
            ? usedUomFactor
              ? `Gross matches with explicit UOM conversion (${qty} × ${usedUomFactor} × ${rate} = ${derivedGross.toFixed(2)}).`
              : `Gross matches (${qty} × ${rate} = ${derivedGross.toFixed(2)}).`
            : `Gross mismatch: extracted ${item.grossAmount!.toFixed(2)} vs derived ${derivedGross.toFixed(2)} (diff ₹${grossVar.toFixed(2)}).`,
        });
        if (!passed) {
          conflictingSourceFields.push('grossAmount');
          reviewReasons.push(`Gross amount differs from Qty × Rate by ₹${grossVar.toFixed(2)}.`);
        }
      } else {
        ruleDerivedFields.push({
          field: 'grossAmount',
          derivedValue: derivedGross,
          originalExtractedValue: null,
          ruleFormula: usedUomFactor ? `quantity × uomFactor(${usedUomFactor}) × unitPrice` : 'quantity × unitPrice',
          confidenceSource: 'rule_derived',
        });
      }
    }

    const effectiveGross = hasGross ? item.grossAmount! : derivedGross;

    // Rule 2: Discount amount vs Discount percentage
    let derivedDiscount: number | null = null;
    if (effectiveGross !== null && hasDiscountPct) {
      derivedDiscount = decPct(effectiveGross, item.discountPercent!, 2);
      if (hasDiscountAmt) {
        const discVar = decDiff(item.discount, derivedDiscount);
        const passed = discVar <= tolerance;
        checks.push({
          ruleId: 'discount_pct_amount',
          ruleFormula: 'grossAmount × (discountPercent / 100) = discount',
          field: 'discount',
          extractedValue: item.discount,
          derivedValue: derivedDiscount,
          variance: discVar,
          toleranceUsed: tolerance,
          status: passed ? 'pass' : 'mismatch',
          reason: passed
            ? `Discount matches ${item.discountPercent}% of ₹${effectiveGross.toFixed(2)}.`
            : `Discount mismatch: extracted ₹${item.discount.toFixed(2)} vs ${item.discountPercent}% derived ₹${derivedDiscount.toFixed(2)}.`,
        });
        if (!passed) {
          conflictingSourceFields.push('discount');
          reviewReasons.push(`Line discount differs from ${item.discountPercent}% of gross by ₹${discVar.toFixed(2)}.`);
        }
      } else {
        ruleDerivedFields.push({
          field: 'discount',
          derivedValue: derivedDiscount,
          originalExtractedValue: null,
          ruleFormula: 'grossAmount × (discountPercent / 100)',
          confidenceSource: 'rule_derived',
        });
      }
    } else if (hasDiscountAmt) {
      derivedDiscount = item.discount;
    } else {
      derivedDiscount = 0;
    }

    const effectiveDiscount = hasDiscountAmt ? item.discount : derivedDiscount ?? 0;

    // Rule 3: Taxable Value (respecting tax-exclusive, tax-inclusive, and before-tax vs after-tax discount)
    let derivedTaxable: number | null = null;
    const totalTaxRate = decAdd(gstRate ?? 0, item.cessRate ?? 0, 4);

    if (effectiveGross !== null) {
      if (rowTaxMode === 'inclusive') {
        const inclusiveNetBeforeBackout =
          rowDiscountBasis === 'before_tax' ? decSub(effectiveGross, effectiveDiscount, 2) : effectiveGross;
        const divisor = decAdd(1, decDiv(totalTaxRate, 100, 6), 6);
        derivedTaxable = divisor > 0 ? decDiv(inclusiveNetBeforeBackout, divisor, 2) : inclusiveNetBeforeBackout;
        const ruleFormula =
          rowDiscountBasis === 'before_tax'
            ? '(grossAmount − discount) ÷ (1 + gstRate/100)'
            : 'grossAmount ÷ (1 + gstRate/100)';
        if (hasTaxable && item.taxableValue !== 0) {
          const taxValVar = decDiff(item.taxableValue, derivedTaxable);
          const passed = taxValVar <= Math.max(tolerance, 0.02);
          checks.push({
            ruleId: 'inclusive_taxable_backout',
            ruleFormula,
            field: 'taxableValue',
            extractedValue: item.taxableValue,
            derivedValue: derivedTaxable,
            variance: taxValVar,
            toleranceUsed: Math.max(tolerance, 0.02),
            status: passed ? 'pass' : 'mismatch',
            reason: passed
              ? `Tax-inclusive taxable value matches ₹${derivedTaxable.toFixed(2)}.`
              : `Tax-inclusive taxable value mismatch: extracted ₹${item.taxableValue.toFixed(2)} vs derived ₹${derivedTaxable.toFixed(2)}.`,
          });
          if (!passed) {
            conflictingSourceFields.push('taxableValue');
            reviewReasons.push(`Tax-inclusive taxable value differs by ₹${taxValVar.toFixed(2)}.`);
          }
        } else {
          ruleDerivedFields.push({
            field: 'taxableValue',
            derivedValue: derivedTaxable,
            originalExtractedValue: hasTaxable ? item.taxableValue : null,
            ruleFormula,
            confidenceSource: 'rule_derived',
          });
        }
      } else if (rowTaxMode === 'exclusive' || rowTaxMode === 'exempt' || rowTaxMode === 'zero_rated') {
        derivedTaxable =
          rowDiscountBasis === 'after_tax' || rowDiscountBasis === 'invoice_level'
            ? effectiveGross
            : decSub(effectiveGross, effectiveDiscount, 2);
        const ruleFormula =
          rowDiscountBasis === 'after_tax' || rowDiscountBasis === 'invoice_level'
            ? 'grossAmount (discount applied after tax / at invoice level)'
            : 'grossAmount − discount';
        if (hasTaxable && (item.taxableValue !== 0 || derivedTaxable === 0)) {
          const taxValVar = decDiff(item.taxableValue, derivedTaxable);
          const passed = taxValVar <= tolerance;
          checks.push({
            ruleId: 'exclusive_taxable_value',
            ruleFormula,
            field: 'taxableValue',
            extractedValue: item.taxableValue,
            derivedValue: derivedTaxable,
            variance: taxValVar,
            toleranceUsed: tolerance,
            status: passed ? 'pass' : 'mismatch',
            reason: passed
              ? `Taxable value matches ₹${derivedTaxable.toFixed(2)}.`
              : `Taxable value mismatch: extracted ₹${item.taxableValue.toFixed(2)} vs derived ₹${derivedTaxable.toFixed(2)} (diff ₹${taxValVar.toFixed(2)}).`,
          });
          if (!passed) {
            conflictingSourceFields.push('taxableValue');
            reviewReasons.push(`Taxable value differs from ${ruleFormula} by ₹${taxValVar.toFixed(2)}.`);
          }
        } else {
          ruleDerivedFields.push({
            field: 'taxableValue',
            derivedValue: derivedTaxable,
            originalExtractedValue: null,
            ruleFormula,
            confidenceSource: 'rule_derived',
          });
        }
      }
    }

    const baseTaxable =
      hasTaxable && item.taxableValue !== 0
        ? item.taxableValue
        : derivedTaxable ?? (hasTaxable ? item.taxableValue : null);

    // Rule 4: Applicable GST = taxableValue × gstRate / 100, and CGST+SGST / IGST split
    let expectedGstTotal: number | null = null;
    let expectedCgst: number | null = null;
    let expectedSgst: number | null = null;
    let expectedIgst: number | null = null;

    if (baseTaxable !== null && gstRate !== null) {
      if (rowTaxMode === 'exempt' || rowTaxMode === 'zero_rated') {
        expectedGstTotal = 0;
        expectedCgst = 0;
        expectedSgst = 0;
        expectedIgst = 0;
        const actualGst = decSum([cgst, sgst, igst]);
        if (Math.abs(actualGst) > tolerance) {
          conflictingSourceFields.push('gstRate');
          reviewReasons.push(`Exempt/zero-rated row carries non-zero GST of ₹${actualGst.toFixed(2)}.`);
          checks.push({
            ruleId: 'exempt_zero_tax_check',
            ruleFormula: 'exempt / zero-rated line GST must be 0.00',
            field: 'gstRate',
            extractedValue: actualGst,
            derivedValue: 0,
            variance: decAbs(actualGst),
            toleranceUsed: tolerance,
            status: 'mismatch',
            reason: `Exempt/zero-rated line has non-zero GST ₹${actualGst.toFixed(2)}.`,
          });
        } else {
          checks.push({
            ruleId: 'exempt_zero_tax_check',
            ruleFormula: 'exempt / zero-rated line GST = 0.00',
            field: 'gstRate',
            extractedValue: actualGst,
            derivedValue: 0,
            variance: 0,
            toleranceUsed: tolerance,
            status: 'pass',
            reason: 'Exempt / zero-rated line carries ₹0.00 GST.',
          });
        }
      } else {
        expectedGstTotal = decPct(baseTaxable, gstRate, 2);
        const actualRowIgstPresent = Math.abs(igst) > 0;
        const actualRowCgstSgstPresent = Math.abs(cgst) > 0 || Math.abs(sgst) > 0;

        if (actualRowIgstPresent && actualRowCgstSgstPresent) {
          conflictingSourceFields.push('igstAmount');
          reviewReasons.push('Row contains both IGST and CGST/SGST simultaneously.');
          checks.push({
            ruleId: 'tax_split_conflict',
            ruleFormula: 'A line item must use either CGST+SGST (intra-state) OR IGST (inter-state), never both',
            field: 'igstAmount',
            extractedValue: decSum([cgst, sgst, igst]),
            derivedValue: expectedGstTotal,
            variance: decDiff(decSum([cgst, sgst, igst]), expectedGstTotal),
            toleranceUsed: tolerance,
            status: 'mismatch',
            reason: 'Conflicting tax heads: both IGST and CGST/SGST are populated on the same row.',
          });
        } else if (actualRowIgstPresent || supplyType === 'inter_state') {
          expectedIgst = expectedGstTotal;
          expectedCgst = 0;
          expectedSgst = 0;
          const igstVar = decDiff(igst, expectedIgst);
          const passed = igstVar <= Math.max(tolerance, 0.02);
          checks.push({
            ruleId: 'igst_inter_state_check',
            ruleFormula: 'taxableValue × (gstRate / 100) = igstAmount',
            field: 'igstAmount',
            extractedValue: igst,
            derivedValue: expectedIgst,
            variance: igstVar,
            toleranceUsed: Math.max(tolerance, 0.02),
            status: passed ? 'pass' : 'mismatch',
            reason: passed
              ? `IGST @ ${gstRate}% matches ₹${expectedIgst.toFixed(2)}.`
              : `IGST mismatch: extracted ₹${igst.toFixed(2)} vs expected ₹${expectedIgst.toFixed(2)} (${gstRate}% of ₹${baseTaxable.toFixed(2)}).`,
          });
          if (!passed) {
            conflictingSourceFields.push('igstAmount');
            reviewReasons.push(`IGST differs from ${gstRate}% of taxable value by ₹${igstVar.toFixed(2)}.`);
          }
        } else if (actualRowCgstSgstPresent || supplyType === 'intra_state') {
          const halfRate = decDiv(gstRate, 2, 4);
          expectedCgst = decPct(baseTaxable, halfRate, 2);
          expectedSgst = decSub(expectedGstTotal, expectedCgst, 2);
          expectedIgst = 0;
          const actualIntra = decAdd(cgst, sgst, 2);
          const intraVar = decDiff(actualIntra, expectedGstTotal);
          const splitSkew = decDiff(cgst, sgst);
          const passed = intraVar <= Math.max(tolerance, 0.02) && splitSkew <= 0.02;
          checks.push({
            ruleId: 'cgst_sgst_intra_state_check',
            ruleFormula: 'CGST + SGST = taxableValue × (gstRate / 100) with equal 50/50 split',
            field: 'cgstAmount',
            extractedValue: actualIntra,
            derivedValue: expectedGstTotal,
            variance: intraVar,
            toleranceUsed: Math.max(tolerance, 0.02),
            status: passed ? 'pass' : 'mismatch',
            reason: passed
              ? `CGST (₹${cgst.toFixed(2)}) + SGST (₹${sgst.toFixed(2)}) matches ${gstRate}% GST (₹${expectedGstTotal.toFixed(2)}).`
              : `CGST+SGST mismatch: extracted ₹${actualIntra.toFixed(2)} (CGST ₹${cgst.toFixed(2)}, SGST ₹${sgst.toFixed(2)}) vs expected ₹${expectedGstTotal.toFixed(2)}.`,
          });
          if (!passed) {
            conflictingSourceFields.push('cgstAmount', 'sgstAmount');
            reviewReasons.push(`CGST+SGST differs from ${gstRate}% GST by ₹${intraVar.toFixed(2)}.`);
          }
        } else if (gstRate > 0) {
          // GST rate stated, but neither CGST/SGST nor IGST extracted
          ruleDerivedFields.push({
            field: 'expectedGstTotal',
            derivedValue: expectedGstTotal,
            originalExtractedValue: 0,
            ruleFormula: 'taxableValue × (gstRate / 100)',
            confidenceSource: 'rule_derived',
          });
          reviewReasons.push(`GST rate ${gstRate}% stated but CGST/SGST/IGST columns are blank or zero.`);
          checks.push({
            ruleId: 'gst_amount_missing',
            ruleFormula: 'taxableValue × (gstRate / 100) = applicable GST',
            field: 'gstRate',
            extractedValue: 0,
            derivedValue: expectedGstTotal,
            variance: decAbs(expectedGstTotal),
            toleranceUsed: tolerance,
            status: 'review_required',
            reason: `GST rate is ${gstRate}% (expected ₹${expectedGstTotal.toFixed(2)}) but extracted tax split is ₹0.00.`,
          });
        }
      }
    }

    // Rule 5: Cess check
    let expectedCess: number | null = null;
    if (baseTaxable !== null && hasCessRate) {
      expectedCess = decPct(baseTaxable, item.cessRate!, 2);
      const cessVar = decDiff(cess, expectedCess);
      const passed = cessVar <= Math.max(tolerance, 0.02);
      checks.push({
        ruleId: 'cess_rate_check',
        ruleFormula: 'taxableValue × (cessRate / 100) = cessAmount',
        field: 'cessAmount',
        extractedValue: cess,
        derivedValue: expectedCess,
        variance: cessVar,
        toleranceUsed: Math.max(tolerance, 0.02),
        status: passed ? 'pass' : 'mismatch',
        reason: passed
          ? `Cess @ ${item.cessRate}% matches ₹${expectedCess.toFixed(2)}.`
          : `Cess mismatch: extracted ₹${cess.toFixed(2)} vs expected ₹${expectedCess.toFixed(2)}.`,
      });
      if (!passed) {
        conflictingSourceFields.push('cessAmount');
        reviewReasons.push(`Cess amount differs from ${item.cessRate}% of taxable value by ₹${cessVar.toFixed(2)}.`);
      }
    } else if (hasCess) {
      expectedCess = cess;
    }

    // Rule 6: Line Total check
    let expectedLineTotal: number | null = null;
    if (baseTaxable !== null) {
      const actualRowTaxSum = decSum([cgst, sgst, igst, cess]);
      const effectiveTaxSum =
        actualRowTaxSum !== 0 || (expectedGstTotal ?? 0) === 0
          ? actualRowTaxSum
          : decAdd(expectedGstTotal ?? 0, expectedCess ?? 0, 2);

      if (rowDiscountBasis === 'after_tax') {
        expectedLineTotal = decSub(decAdd(baseTaxable, effectiveTaxSum, 2), effectiveDiscount, 2);
      } else {
        expectedLineTotal = decAdd(baseTaxable, effectiveTaxSum, 2);
      }

      if (printedLineTotal !== null) {
        const lineTol = rowTaxMode === 'inclusive' ? Math.max(tolerance, 0.02) : tolerance;
        const lineVar = decDiff(printedLineTotal, expectedLineTotal);
        const passed = lineVar <= lineTol;
        const ruleFormula =
          rowDiscountBasis === 'after_tax'
            ? 'taxableValue + CGST + SGST + IGST + Cess − afterTaxDiscount = lineTotal'
            : 'taxableValue + CGST + SGST + IGST + Cess = lineTotal';
        checks.push({
          ruleId: 'line_total_check',
          ruleFormula,
          field: 'lineTotal',
          extractedValue: printedLineTotal,
          derivedValue: expectedLineTotal,
          variance: lineVar,
          toleranceUsed: lineTol,
          status: passed ? 'pass' : 'mismatch',
          reason: passed
            ? `Line total verified at ₹${printedLineTotal.toFixed(2)}.`
            : `Line total conflict: printed ₹${printedLineTotal.toFixed(2)} vs derived ₹${expectedLineTotal.toFixed(2)} (diff ₹${lineVar.toFixed(2)}).`,
        });
        if (!passed) {
          conflictingSourceFields.push('lineTotal');
          reviewReasons.push(`Printed line total ₹${printedLineTotal.toFixed(2)} conflicts with calculated ₹${expectedLineTotal.toFixed(2)}.`);
        }
      } else {
        ruleDerivedFields.push({
          field: 'lineTotal',
          derivedValue: expectedLineTotal,
          originalExtractedValue: null,
          ruleFormula: 'taxableValue + CGST + SGST + IGST + Cess',
          confidenceSource: 'rule_derived',
        });
      }
    }

    const needsReview =
      reviewReasons.length > 0 || checks.some((c) => c.status === 'mismatch' || c.status === 'review_required');

    return {
      itemId: item.id,
      rowIndex,
      itemName: item.itemName,
      taxMode: rowTaxMode,
      discountBasis: rowDiscountBasis,
      isCreditNoteLine,
      extracted: {
        quantity: qty,
        unitPrice: rate,
        grossAmount: hasGross ? item.grossAmount! : null,
        discount: hasDiscountAmt ? item.discount : null,
        discountPercent: hasDiscountPct ? item.discountPercent! : null,
        taxableValue: hasTaxable ? item.taxableValue : null,
        gstRate,
        cgstAmount: hasCgst ? cgst : null,
        sgstAmount: hasSgst ? sgst : null,
        igstAmount: hasIgst ? igst : null,
        cessAmount: hasCess ? cess : null,
        lineTotal: printedLineTotal,
      },
      derived: {
        grossAmount: derivedGross,
        discountAmount: derivedDiscount,
        taxableValue: derivedTaxable,
        expectedGstTotal,
        expectedCgst,
        expectedSgst,
        expectedIgst,
        expectedCess,
        expectedLineTotal,
      },
      ruleDerivedFields,
      checks,
      needsReview,
      reviewReasons: Array.from(new Set(reviewReasons)),
      missingSourceFields: Array.from(new Set(missingSourceFields)),
      conflictingSourceFields: Array.from(new Set(conflictingSourceFields)),
    };
  });

  // Invoice-Level Rollup Checks
  const lineGrossSum = decSum(
    items.map((it, i) => it.grossAmount ?? rowResults[i]?.derived.grossAmount ?? it.taxableValue)
  );
  const lineDiscountSum = decSum(items.map((it) => it.discount));
  const lineTaxableSum = decSum(items.map((it) => it.taxableValue));
  const lineCgstSum = decSum(items.map((it) => it.cgstAmount));
  const lineSgstSum = decSum(items.map((it) => it.sgstAmount));
  const lineIgstSum = decSum(items.map((it) => it.igstAmount));
  const lineCessSum = decSum(items.map((it) => it.cessAmount ?? 0));
  const lineTotalSum = decSum(items.map((it) => it.lineTotal));

  const invoiceChecks: ArithmeticCheckResult[] = [];
  const summaryReasons: string[] = [];

  if (items.length > 0 && typeof input.subtotal === 'number' && Number.isFinite(input.subtotal)) {
    const invDisc = typeof input.discountAmount === 'number' && Number.isFinite(input.discountAmount) ? input.discountAmount : 0;
    const subTol = Math.max(tolerance, 0.02);
    const matchesRawLines = decDiff(input.subtotal, lineTaxableSum) <= subTol;
    const netAfterInvDisc = decSub(lineTaxableSum, invDisc, 2);
    const matchesNetInvDisc = docDiscountBasis === 'invoice_level' && invDisc !== 0 && decDiff(input.subtotal, netAfterInvDisc) <= subTol;
    const expectedSubtotalFromLines = matchesNetInvDisc ? netAfterInvDisc : lineTaxableSum;
    const subVar = decDiff(input.subtotal, expectedSubtotalFromLines);
    const passed = matchesRawLines || matchesNetInvDisc;
    invoiceChecks.push({
      ruleId: 'invoice_subtotal_vs_lines',
      ruleFormula: matchesNetInvDisc
        ? 'sum(line.taxableValue) − invoiceDiscount = invoice.subtotal'
        : 'sum(line.taxableValue) = invoice.subtotal',
      field: 'subtotal',
      extractedValue: input.subtotal,
      derivedValue: expectedSubtotalFromLines,
      variance: subVar,
      toleranceUsed: subTol,
      status: passed ? 'pass' : 'mismatch',
      reason: passed
        ? `Invoice taxable subtotal matches sum of lines (₹${expectedSubtotalFromLines.toFixed(2)}).`
        : `Invoice taxable subtotal ₹${input.subtotal.toFixed(2)} differs from line sum ₹${expectedSubtotalFromLines.toFixed(2)} by ₹${subVar.toFixed(2)}.`,
    });
    if (!passed) {
      summaryReasons.push(`Invoice subtotal differs from sum of line taxable values by ₹${subVar.toFixed(2)}.`);
    }
  }

  const expectedTaxFromLines = decSum([lineCgstSum, lineSgstSum, lineIgstSum, lineCessSum]);
  if (items.length > 0 && typeof input.taxAmount === 'number' && Number.isFinite(input.taxAmount)) {
    // Only flag line-vs-header tax mismatch when line items actually carry tax split OR header tax is 0
    const linesCarryTax = expectedTaxFromLines !== 0 || input.taxAmount === 0;
    if (linesCarryTax) {
      const taxVar = decDiff(input.taxAmount, expectedTaxFromLines);
      const passed = taxVar <= Math.max(tolerance, 0.02);
      invoiceChecks.push({
        ruleId: 'invoice_tax_vs_lines',
        ruleFormula: 'sum(line.CGST + SGST + IGST + Cess) = invoice.taxAmount',
        field: 'taxAmount',
        extractedValue: input.taxAmount,
        derivedValue: expectedTaxFromLines,
        variance: taxVar,
        toleranceUsed: Math.max(tolerance, 0.02),
        status: passed ? 'pass' : 'mismatch',
        reason: passed
          ? `Total GST matches sum of line taxes (₹${expectedTaxFromLines.toFixed(2)}).`
          : `Invoice tax ₹${input.taxAmount.toFixed(2)} differs from sum of line taxes ₹${expectedTaxFromLines.toFixed(2)}.`,
      });
      if (!passed) {
        summaryReasons.push(`Invoice total GST differs from sum of line taxes by ₹${taxVar.toFixed(2)}.`);
      }
    }
  }

  // Invoice Grand Total Check:
  // subtotal + totalTax + otherCharges + roundOff - (afterTax/invoice-level discount if not already subtracted)
  const effectiveSub =
    typeof input.subtotal === 'number' && Number.isFinite(input.subtotal) ? input.subtotal : lineTaxableSum;
  const headerTaxParts = decSum([
    input.cgstAmount ?? 0,
    input.sgstAmount ?? 0,
    input.igstAmount ?? 0,
    input.cessAmount ?? lineCessSum,
  ]);
  const effectiveTax =
    typeof input.taxAmount === 'number' && Number.isFinite(input.taxAmount) && input.taxAmount !== 0
      ? decAdd(
          input.taxAmount,
          // Add cess if taxAmount only includes CGST+SGST+IGST and does not already include cess
          input.cessAmount && Math.abs(decSub(headerTaxParts, input.taxAmount)) > 0.01 &&
            Math.abs(decSub(decAdd(input.taxAmount, input.cessAmount), headerTaxParts)) <= 0.02
            ? input.cessAmount
            : 0,
          2
        )
      : headerTaxParts || expectedTaxFromLines;

  const otherCharges = typeof input.otherCharges === 'number' && Number.isFinite(input.otherCharges) ? input.otherCharges : 0;
  const roundOff = typeof input.roundOff === 'number' && Number.isFinite(input.roundOff) ? input.roundOff : 0;
  const invoiceDiscount =
    typeof input.discountAmount === 'number' && Number.isFinite(input.discountAmount) ? input.discountAmount : 0;

  // Avoid double-subtracting discount when subtotal is already net of line/invoice discount
  let discountToSubtractAtGrand = 0;
  if (invoiceDiscount !== 0) {
    if (docDiscountBasis === 'after_tax') {
      discountToSubtractAtGrand = invoiceDiscount;
    } else if (docDiscountBasis === 'invoice_level') {
      // Only subtract at grand if subtotal wasn't already reduced by invoiceDiscount
      const subAlreadyNet = items.length > 0 && decDiff(decSub(lineTaxableSum, invoiceDiscount), effectiveSub) <= 0.02;
      if (!subAlreadyNet) {
        discountToSubtractAtGrand = invoiceDiscount;
      }
    } else if (items.length === 0) {
      discountToSubtractAtGrand = invoiceDiscount;
    }
  }

  const expectedInvoiceGrandTotal = decSub(
    decSum([effectiveSub, effectiveTax, otherCharges, roundOff]),
    discountToSubtractAtGrand,
    2
  );

  if (typeof input.grandTotal === 'number' && Number.isFinite(input.grandTotal)) {
    const grandVar = decDiff(input.grandTotal, expectedInvoiceGrandTotal);
    const passed = grandVar <= tolerance;
    const ruleFormula =
      discountToSubtractAtGrand !== 0
        ? 'subtotal + totalGST + otherCharges + roundOff − postTaxDiscount = grandTotal'
        : 'subtotal + totalGST + otherCharges + roundOff = grandTotal';
    invoiceChecks.push({
      ruleId: 'invoice_grand_total',
      ruleFormula,
      field: 'grandTotal',
      extractedValue: input.grandTotal,
      derivedValue: expectedInvoiceGrandTotal,
      variance: grandVar,
      toleranceUsed: tolerance,
      status: passed ? 'pass' : 'mismatch',
      reason: passed
        ? `Grand Total ₹${input.grandTotal.toFixed(2)} reconciles deterministically.`
        : `Grand Total mismatch: printed ₹${input.grandTotal.toFixed(2)} vs calculated ₹${expectedInvoiceGrandTotal.toFixed(2)} (diff ₹${grandVar.toFixed(2)}).`,
    });
    if (!passed) {
      summaryReasons.push(
        `Invoice Grand Total ₹${input.grandTotal.toFixed(2)} differs from calculated ₹${expectedInvoiceGrandTotal.toFixed(2)} by ₹${grandVar.toFixed(2)}.`
      );
    }
  }

  // Also check sum(line.lineTotal) + otherCharges + roundOff - invoiceDiscount vs grandTotal when line totals are present
  if (
    items.length > 0 &&
    items.every((it) => !(it.missingSourceFields || []).includes('lineTotal')) &&
    typeof input.grandTotal === 'number' &&
    Number.isFinite(input.grandTotal)
  ) {
    const expectedFromLineTotals = decSub(
      decSum([lineTotalSum, otherCharges, roundOff]),
      docDiscountBasis === 'invoice_level' || docDiscountBasis === 'after_tax'
        ? // If lines already subtracted after-tax discount, don't double-subtract
          decDiff(lineDiscountSum, invoiceDiscount) <= 0.02
          ? 0
          : invoiceDiscount
        : 0,
      2
    );
    const sumLinesVar = decDiff(input.grandTotal, expectedFromLineTotals);
    const passed = sumLinesVar <= Math.max(tolerance, 0.02);
    invoiceChecks.push({
      ruleId: 'sum_line_totals_vs_grand',
      ruleFormula: 'sum(line.lineTotal) + otherCharges + roundOff = invoice.grandTotal',
      field: 'grandTotal',
      extractedValue: input.grandTotal,
      derivedValue: expectedFromLineTotals,
      variance: sumLinesVar,
      toleranceUsed: Math.max(tolerance, 0.02),
      status: passed ? 'pass' : 'mismatch',
      reason: passed
        ? `Sum of line totals + charges + round-off matches Grand Total ₹${input.grandTotal.toFixed(2)}.`
        : `Sum of line totals + charges + round-off (₹${expectedFromLineTotals.toFixed(2)}) differs from printed Grand Total (₹${input.grandTotal.toFixed(2)}) by ₹${sumLinesVar.toFixed(2)}.`,
    });
    if (!passed) {
      summaryReasons.push(
        `Sum of line totals + charges + round-off differs from Grand Total by ₹${sumLinesVar.toFixed(2)}.`
      );
    }
  }

  const mismatchCount =
    rowResults.reduce((acc, r) => acc + r.checks.filter((c) => c.status === 'mismatch').length, 0) +
    invoiceChecks.filter((c) => c.status === 'mismatch').length;
  const reviewRowCount = rowResults.filter((r) => r.needsReview).length;
  const needsReview =
    mismatchCount > 0 ||
    reviewRowCount > 0 ||
    invoiceChecks.some((c) => c.status === 'review_required');

  return {
    taxMode: docTaxMode,
    discountBasis: docDiscountBasis,
    supplyType,
    isCreditNote,
    toleranceUsed: tolerance,
    toleranceSource,
    rowResults,
    invoiceChecks,
    sums: {
      lineGrossSum,
      lineDiscountSum,
      lineTaxableSum,
      lineCgstSum,
      lineSgstSum,
      lineIgstSum,
      lineCessSum,
      lineTotalSum,
      expectedInvoiceGrandTotal,
    },
    needsReview,
    mismatchCount,
    reviewRowCount,
    summaryReasons: Array.from(new Set(summaryReasons)),
  };
}

// ---------------------------------------------------------------------------
// 6. Evidence Integration & Manual Edit / Re-Scan Protection for Line Items
// ---------------------------------------------------------------------------

/**
 * Merges Day 4 row provenance and rule-derived annotations into the existing
 * Day 3 FieldEvidenceMap without fabricating cell-level evidence or coordinates.
 */
export function mergeLineItemProvenanceIntoEvidence(params: {
  baseEvidence: FieldEvidenceMap;
  rowProvenance: ReconstructedRowProvenance[];
  reconciliation: InvoiceReconciliationReport;
}): FieldEvidenceMap {
  const { baseEvidence, rowProvenance, reconciliation } = params;
  const next: FieldEvidenceMap = { ...baseEvidence };

  for (const prov of rowProvenance) {
    const rowKey = `items[${prov.rowIndex}]`;
    const existing = next[rowKey];
    if (existing?.userEdited) continue;

    next[rowKey] = {
      sourceLayer: prov.sourceLayer,
      ...(prov.pageNumber !== undefined ? { pageNumber: prov.pageNumber } : {}),
      ...(prov.evidenceSnippet ? { evidenceSnippet: prov.evidenceSnippet } : {}),
      ...(prov.boundingBox ? { boundingBox: prov.boundingBox } : {}),
      ...(prov.confidenceValue !== undefined ? { confidenceValue: prov.confidenceValue } : {}),
      confidenceSource: prov.confidenceSource,
      isCalibrated: false,
      evidenceVerification: prov.evidenceVerification,
      userEdited: false,
    };
  }

  // Record explicit rule_derived entries for deterministically calculated values
  for (const rowRes of reconciliation.rowResults) {
    for (const derived of rowRes.ruleDerivedFields) {
      const cellKey = `items[${rowRes.rowIndex}].${derived.field}`;
      if (next[cellKey]?.userEdited) continue;
      next[cellKey] = {
        sourceLayer: 'fallback_parser',
        confidenceSource: 'rule_derived',
        isCalibrated: false,
        evidenceVerification: 'unavailable',
        userEdited: false,
        ...(derived.originalExtractedValue !== null
          ? { originalExtractedValue: String(derived.originalExtractedValue) }
          : {}),
        evidenceSnippet: `Rule derived: ${derived.ruleFormula} = ${derived.derivedValue.toFixed(2)}`,
      };
    }
  }

  return next;
}

/**
 * Protects manually corrected or reviewer-approved line items during same-draft re-scans.
 * - On new independent invoices (`isSameDraftRescan === false`), returns incoming items cleanly.
 * - On same-draft re-scan (`isSameDraftRescan === true`):
 *   - Never overwrites an approved row (`approvedByReviewer === true`).
 *   - Never overwrites a manually edited row (`fieldEvidence['items[i]']?.userEdited`)
 *     or individually edited cell (`manualEditedFields`).
 */
export function mergeReconstructedItemsWithManualEdits(params: {
  incomingItems: NoSQLBillItem[];
  currentItems: NoSQLBillItem[];
  currentEvidence: FieldEvidenceMap;
  isSameDraftRescan: boolean;
  billApproved?: boolean;
}): NoSQLBillItem[] {
  const { incomingItems, currentItems, currentEvidence, isSameDraftRescan, billApproved } = params;
  if (!isSameDraftRescan) {
    return incomingItems;
  }
  if (billApproved && currentItems.length > 0) {
    return currentItems;
  }

  const maxLen = Math.max(incomingItems.length, currentItems.length);
  const merged: NoSQLBillItem[] = [];

  for (let i = 0; i < maxLen; i++) {
    const existing = currentItems[i];
    const incoming = incomingItems[i];
    const rowEvidence = currentEvidence[`items[${i}]`];

    if (existing && (existing.approvedByReviewer || rowEvidence?.userEdited)) {
      // Preserve manually corrected or approved row completely
      if (existing.approvedByReviewer || !incoming) {
        merged.push(existing);
        continue;
      }
      // If specific fields were edited, preserve edited fields and fill only blank unedited fields
      const editedSet = new Set(existing.manualEditedFields || []);
      if (editedSet.size === 0) {
        merged.push(existing);
        continue;
      }
      const nextRow: NoSQLBillItem = { ...incoming, id: existing.id };
      for (const fieldKey of editedSet) {
        (nextRow as any)[fieldKey] = (existing as any)[fieldKey];
      }
      nextRow.manualEditedFields = Array.from(editedSet);
      merged.push(nextRow);
      continue;
    }

    if (incoming) {
      merged.push(incoming);
    } else if (existing) {
      merged.push(existing);
    }
  }

  return merged;
}

/**
 * Strips internal Day 4 review/edit tracking properties from line items
 * before exporting clean accounting payloads (JSON/Tally/CSV/Excel).
 */
export function stripInternalLineItemMetaForExport(item: NoSQLBillItem): NoSQLBillItem {
  const {
    manualEditedFields: _m,
    approvedByReviewer: _a,
    missingSourceFields: _ms,
    ...clean
  } = item;
  return clean;
}

/**
 * Compact serializer for Firestore `itemsJson` respecting the strict [2..100000] byte limit
 * in `firestore.rules` without losing any of the 15 accounting line-item fields.
 */
export function serializeItemsForFirestoreJson(items: NoSQLBillItem[] | undefined): string {
  const list = Array.isArray(items) ? items.slice(0, 100) : [];
  if (list.length === 0) return '[]';

  try {
    const full = JSON.stringify(list);
    if (full.length >= 2 && full.length <= 100000) return full;
  } catch {
    // fall through
  }

  // Attempt 2: strip internal transient metadata & cap long descriptions to stay <= 100,000 chars
  try {
    const compact = list.map((it) => {
      const clean = stripInternalLineItemMetaForExport(it);
      return {
        ...clean,
        itemName: clean.itemName.slice(0, 300),
      };
    });
    const str = JSON.stringify(compact);
    if (str.length >= 2 && str.length <= 100000) return str;
  } catch {
    // fall through
  }

  // Attempt 3: trim item count until within 100,000 chars
  for (let count = Math.min(list.length, 60); count >= 1; count -= 10) {
    try {
      const subset = list.slice(0, count).map((it) => ({
        ...stripInternalLineItemMetaForExport(it),
        itemName: it.itemName.slice(0, 160),
        extraColumns: {},
      }));
      const str = JSON.stringify(subset);
      if (str.length >= 2 && str.length <= 100000) return str;
    } catch {
      // continue
    }
  }

  return '[]';
}

export function cleanBillForAccountingExport(
  bill: NoSQLBillRecord
): Omit<NoSQLBillRecord, 'fieldEvidence' | 'rawOcrSnapshot'> {
  const { fieldEvidence: _omitted, rawOcrSnapshot: _omittedSnapshot, ...rest } = bill;
  return {
    ...rest,
    items: (rest.items || []).map(stripInternalLineItemMetaForExport),
  };
}
