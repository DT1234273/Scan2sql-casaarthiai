import type { NoSQLBillRecord } from './App';
import type {
  AccuracyComparisonMode,
  AccuracyEvaluationResult,
  AccuracyGroundTruthRow,
} from './caWorkspaceTypes';
import {
  evaluateExtractionAccuracy,
  normalizeDateToYYYYMMDD,
  normalizeInvoiceNoForRecon,
} from './gstr2bReconciliation';

export const BENCHMARK_SCHEMA_VERSION = 1 as const;

export type BenchmarkDocumentType =
  | 'printed_gst_pdf'
  | 'mobile_photo'
  | 'hindi_mixed'
  | 'complex_line_items'
  | 'multipage_multi_invoice'
  | 'einvoice_qr'
  | 'handwritten'
  | 'other';

export type BenchmarkFileFormat = 'pdf' | 'jpg' | 'jpeg' | 'png' | 'webp' | 'other';

export type BenchmarkExtractionChannel = 'raw_ocr' | 'reviewed_master';

export type BenchmarkExtractionStatus =
  | 'succeeded'
  | 'partial_success'
  | 'timeout'
  | 'failed'
  | 'raw_unavailable'
  | 'not_run';

export type BenchmarkFailureCategory =
  | 'none'
  | 'timeout'
  | 'network_error'
  | 'model_parse_error'
  | 'quota_or_rate_limit'
  | 'page_limit_exceeded'
  | 'invalid_payload'
  | 'empty_extraction'
  | 'raw_snapshot_unavailable'
  | 'unknown_error';

export type BenchmarkFieldOutcome =
  | 'exact_match'
  | 'within_tolerance'
  | 'missing'
  | 'incorrect'
  | 'hallucinated'
  | 'not_applicable';

export type BenchmarkLineItemStatus =
  | 'matched_exact'
  | 'matched_with_errors'
  | 'missing'
  | 'duplicate'
  | 'hallucinated';

export type BenchmarkBoundaryErrorType =
  | 'none'
  | 'over_split'
  | 'under_split'
  | 'misaligned'
  | 'unavailable'
  | 'not_applicable';

export interface BenchmarkHeaderData {
  invoiceNumber?: string | null;
  billDate?: string | null;
  sellerGstin?: string | null;
  sellerPan?: string | null;
  subtotal?: number | null;
  taxAmount?: number | null;
  cgstAmount?: number | null;
  sgstAmount?: number | null;
  igstAmount?: number | null;
  grandTotal?: number | null;
}

export interface BenchmarkLineItemData {
  description?: string | null;
  /** Optional alias matching NoSQLBillItem.itemName */
  itemName?: string | null;
  hsnSac?: string | null;
  quantity?: number | null;
  unit?: string | null;
  rate?: number | null;
  /** Optional alias matching NoSQLBillItem.unitPrice */
  unitPrice?: number | null;
  discount?: number | null;
  taxableValue?: number | null;
  taxRate?: number | null;
  /** Optional alias matching NoSQLBillItem.gstRate */
  gstRate?: number | null;
  taxAmount?: number | null;
  cgstAmount?: number | null;
  sgstAmount?: number | null;
  igstAmount?: number | null;
}

export interface BenchmarkGroundTruthDocument {
  /** Anonymised identifier only — never use real client names, GSTINs, or invoice numbers */
  anonymizedDocId: string;
  documentType: BenchmarkDocumentType;
  fileFormat: BenchmarkFileFormat;
  pageCount: number;
  header: BenchmarkHeaderData;
  lineItems: BenchmarkLineItemData[];
  /** Expected invoice page groupings, e.g. [[1, 2], [3]] for a 3-page PDF with 2 invoices */
  expectedInvoiceGroups?: number[][];
}

export interface BenchmarkDataset {
  schemaVersion: typeof BENCHMARK_SCHEMA_VERSION;
  datasetId: string;
  /** Must be true for synthetic unit-test fixtures so results are never mistaken for real accuracy */
  isSynthetic?: boolean;
  description?: string;
  documents: BenchmarkGroundTruthDocument[];
}

export interface BenchmarkChannelOutput {
  header?: BenchmarkHeaderData | null;
  lineItems?: BenchmarkLineItemData[] | null;
  /** 1-based page numbers that yielded extracted output */
  pagesExtracted?: number[];
  /** 1-based page numbers that explicitly failed extraction */
  pagesFailed?: number[];
  /** Predicted invoice page groupings, e.g. [[1, 2], [3]] */
  invoiceGroups?: number[][];
  extractionStatus?: BenchmarkExtractionStatus;
  failureCategory?: BenchmarkFailureCategory;
  latencyMs?: number | null;
  source?: 'cloud_ocr' | 'local_fallback' | 'manual_review' | 'unknown';
}

export interface BenchmarkPredictionRecord {
  anonymizedDocId: string;
  /** Pre-edit raw OCR output — scored independently as extraction accuracy */
  rawOcr?: BenchmarkChannelOutput | null;
  /** Post-edit reviewed/saved record — scored separately, never substituted for rawOcr */
  reviewedMaster?: BenchmarkChannelOutput | null;
}

export interface BenchmarkPredictionsFile {
  schemaVersion: typeof BENCHMARK_SCHEMA_VERSION;
  runId: string;
  datasetId: string;
  label?: string;
  generatedAt?: string;
  records: BenchmarkPredictionRecord[];
}

export interface BenchmarkScoringConfig {
  /** Monetary tolerance for header totals (matches existing 6-field scorer: ±₹1.00) */
  headerMoneyTolerance: number;
  /** Monetary tolerance for line-item amounts (default: ±₹0.50) */
  lineMoneyTolerance: number;
  /** Quantity tolerance for line items (default: ±0.01) */
  quantityTolerance: number;
  /** Tax-rate percentage-point tolerance for line items (default: ±0.01) */
  taxRateTolerance: number;
  /** Minimum similarity score (0–1) for matching a line item to an expected item */
  lineItemMatchThreshold: number;
  /** Minimum similarity score (0–1) for classifying an extra line item as duplicate vs hallucinated */
  duplicateLineThreshold: number;
}

export const DEFAULT_BENCHMARK_CONFIG: Readonly<BenchmarkScoringConfig> = Object.freeze({
  headerMoneyTolerance: 1.0,
  lineMoneyTolerance: 0.5,
  quantityTolerance: 0.01,
  taxRateTolerance: 0.01,
  lineItemMatchThreshold: 0.45,
  duplicateLineThreshold: 0.75,
});

export const BENCHMARK_HEADER_FIELDS = [
  'invoiceNumber',
  'billDate',
  'sellerGstin',
  'sellerPan',
  'subtotal',
  'taxAmount',
  'cgstAmount',
  'sgstAmount',
  'igstAmount',
  'grandTotal',
] as const;

export type BenchmarkHeaderFieldName = (typeof BENCHMARK_HEADER_FIELDS)[number];

export const BENCHMARK_LINE_ITEM_FIELDS = [
  'description',
  'hsnSac',
  'quantity',
  'unit',
  'rate',
  'discount',
  'taxableValue',
  'taxRate',
  'taxAmount',
] as const;

export type BenchmarkLineItemFieldName = (typeof BENCHMARK_LINE_ITEM_FIELDS)[number];

export const LEGACY_SIX_HEADER_FIELDS = [
  'invoiceNumber',
  'billDate',
  'sellerGstin',
  'subtotal',
  'taxAmount',
  'grandTotal',
] as const;

export interface BenchmarkFieldResult {
  field: string;
  outcome: BenchmarkFieldOutcome;
  passed: boolean;
  /** Absolute numeric delta when both expected & actual are numeric */
  numericDiff: number | null;
  /** Normalization rule applied (safe metadata — no invoice content) */
  normalizationRule: string;
}

export interface BenchmarkLineItemResult {
  status: BenchmarkLineItemStatus;
  expectedIndex: number | null;
  actualIndex: number | null;
  similarity: number | null;
  duplicateOfExpectedIndex: number | null;
  fields: Record<BenchmarkLineItemFieldName, BenchmarkFieldResult>;
  passedFieldCount: number;
  applicableFieldCount: number;
}

export interface BenchmarkPageCoverageResult {
  expectedPageCount: number;
  pagesExtractedCount: number;
  pagesFailedCount: number;
  duplicatePageCount: number;
  missingPages: number[];
  coveragePercent: number | null;
}

export interface BenchmarkBoundaryResult {
  applicable: boolean;
  expectedGroupCount: number;
  actualGroupCount: number | null;
  exactMatch: boolean | null;
  errorType: BenchmarkBoundaryErrorType;
}

export interface BenchmarkDocumentResult {
  anonymizedDocId: string;
  documentType: BenchmarkDocumentType;
  fileFormat: BenchmarkFileFormat;
  pageCount: number;
  channel: BenchmarkExtractionChannel;
  extractionStatus: BenchmarkExtractionStatus;
  failureCategory: BenchmarkFailureCategory;
  latencyMs: number | null;
  headerFields: Record<BenchmarkHeaderFieldName, BenchmarkFieldResult>;
  headerPassedCount: number;
  headerApplicableCount: number;
  headerScorePercent: number | null;
  legacySixHeaderScorePercent: number | null;
  lineItems: BenchmarkLineItemResult[];
  lineItemCounts: {
    expected: number;
    actual: number;
    matchedExact: number;
    matchedWithErrors: number;
    missing: number;
    duplicate: number;
    hallucinated: number;
  };
  lineItemFieldPassPercent: number | null;
  pageCoverage: BenchmarkPageCoverageResult;
  boundary: BenchmarkBoundaryResult;
  documentAllHeaderPass: boolean;
  documentAllLineItemsPass: boolean;
  documentFullPass: boolean;
}

export interface BenchmarkFieldAggregate {
  evaluated: number;
  exactMatch: number;
  withinTolerance: number;
  missing: number;
  incorrect: number;
  hallucinated: number;
  notApplicable: number;
  accuracyPercent: number | null;
  exactMatchPercent: number | null;
}

export interface BenchmarkLatencySummary {
  sampleCount: number;
  minMs: number | null;
  maxMs: number | null;
  meanMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
}

export interface BenchmarkChannelSummary {
  channel: BenchmarkExtractionChannel;
  totalDocuments: number;
  evaluatedDocuments: number;
  unavailableDocuments: number;
  notRunDocuments: number;
  succeededDocuments: number;
  partialSuccessDocuments: number;
  timeoutDocuments: number;
  failedDocuments: number;
  failureCategoryCounts: Record<BenchmarkFailureCategory, number>;
  headerFieldAggregates: Record<BenchmarkHeaderFieldName, BenchmarkFieldAggregate>;
  overallHeaderAccuracyPercent: number | null;
  legacySixFieldOverallPercent: number | null;
  lineItemCounts: {
    expected: number;
    actual: number;
    matchedExact: number;
    matchedWithErrors: number;
    missing: number;
    duplicate: number;
    hallucinated: number;
    recallPercent: number | null;
    precisionPercent: number | null;
    exactMatchRatePercent: number | null;
  };
  lineItemFieldAggregates: Record<BenchmarkLineItemFieldName, BenchmarkFieldAggregate>;
  overallLineItemFieldAccuracyPercent: number | null;
  pageCoverage: {
    totalExpectedPages: number;
    totalExtractedPages: number;
    totalFailedPages: number;
    averageCoveragePercent: number | null;
  };
  boundaries: {
    applicableDocuments: number;
    exactMatchDocuments: number;
    exactMatchPercent: number | null;
    errorTypeCounts: Record<BenchmarkBoundaryErrorType, number>;
  };
  documentPassRates: {
    allHeaderPassCount: number;
    allHeaderPassPercent: number | null;
    allLineItemsPassCount: number;
    allLineItemsPassPercent: number | null;
    fullPassCount: number;
    fullPassPercent: number | null;
  };
  latency: BenchmarkLatencySummary;
  documents: BenchmarkDocumentResult[];
}

export interface BenchmarkReport {
  schemaVersion: typeof BENCHMARK_SCHEMA_VERSION;
  datasetId: string;
  runId: string;
  label?: string;
  isSyntheticDataset: boolean;
  generatedAt: string;
  config: BenchmarkScoringConfig;
  normalizationNotes: {
    invoiceNumber: string;
    billDate: string;
    sellerGstinAndPan: string;
    description: string;
    hsnSac: string;
    unit: string;
    monetaryAmounts: string;
    quantityAndTaxRate: string;
    blankExpectations: string;
  };
  rawOcr: BenchmarkChannelSummary;
  reviewedMaster: BenchmarkChannelSummary | null;
}

export interface BenchmarkDeltaReport {
  datasetIdMatch: boolean;
  baselineRunId: string;
  candidateRunId: string;
  warning?: string;
  rawOcrDeltas: {
    overallHeaderAccuracyPp: number | null;
    legacySixFieldOverallPp: number | null;
    lineItemRecallPp: number | null;
    lineItemPrecisionPp: number | null;
    overallLineItemFieldAccuracyPp: number | null;
    pageCoveragePp: number | null;
    boundaryExactMatchPp: number | null;
    fullPassPp: number | null;
    timeoutCountDelta: number;
    failedCountDelta: number;
    latencyP50MsDelta: number | null;
    latencyP95MsDelta: number | null;
  };
  documentChanges: Array<{
    anonymizedDocId: string;
    baselineHeaderPercent: number | null;
    candidateHeaderPercent: number | null;
    headerDeltaPp: number | null;
    baselineStatus: BenchmarkExtractionStatus;
    candidateStatus: BenchmarkExtractionStatus;
    direction: 'improved' | 'regressed' | 'unchanged' | 'unavailable';
  }>;
}

// ---------------------------------------------------------------------------
// Normalization Rules (documented & deterministic)
// ---------------------------------------------------------------------------

const UNIT_CANONICAL_MAP: Readonly<Record<string, string>> = Object.freeze({
  KGS: 'KG',
  KILO: 'KG',
  KILOGRAM: 'KG',
  KILOGRAMS: 'KG',
  GMS: 'GM',
  GRAM: 'GM',
  GRAMS: 'GM',
  LTRS: 'LTR',
  LITRE: 'LTR',
  LITRES: 'LTR',
  LITER: 'LTR',
  LITERS: 'LTR',
  MTRS: 'MTR',
  METRE: 'MTR',
  METRES: 'MTR',
  METER: 'MTR',
  METERS: 'MTR',
  PCS: 'PCS',
  PC: 'PCS',
  PIECE: 'PCS',
  PIECES: 'PCS',
  NOS: 'NOS',
  NO: 'NOS',
  NUM: 'NOS',
  NUMBER: 'NOS',
  NUMBERS: 'NOS',
  BOXES: 'BOX',
  BAGS: 'BAG',
  SETS: 'SET',
  PAIRS: 'PAIR',
});

function isBlankString(v: unknown): boolean {
  return typeof v !== 'string' || v.trim().length === 0;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function roundPct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Number(((num / den) * 100).toFixed(1));
}

function roundDelta(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null;
  return Number((b - a).toFixed(1));
}

export function normalizeBenchmarkDescription(raw: string | null | undefined): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBenchmarkHsn(raw: string | null | undefined): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[\s.\-_]/g, '')
    .trim();
}

export function normalizeBenchmarkUnit(raw: string | null | undefined): string {
  const cleaned = String(raw ?? '')
    .toUpperCase()
    .replace(/[.\s]+/g, '')
    .trim();
  if (!cleaned) return '';
  return UNIT_CANONICAL_MAP[cleaned] ?? cleaned;
}

export function normalizeBenchmarkTaxId(raw: string | null | undefined): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .trim();
}

function tokenJaccardSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;
  const setA = new Set(a.split(' ').filter(Boolean));
  const setB = new Set(b.split(' ').filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

// ---------------------------------------------------------------------------
// Field Comparators
// ---------------------------------------------------------------------------

function scoreStringField(
  field: string,
  expected: string | null | undefined,
  actual: string | null | undefined,
  normalize: (v: string) => string,
  normalizationRule: string
): BenchmarkFieldResult {
  const expBlank = isBlankString(expected);
  const actBlank = isBlankString(actual);

  if (expBlank && actBlank) {
    return { field, outcome: 'not_applicable', passed: true, numericDiff: null, normalizationRule };
  }
  if (expBlank && !actBlank) {
    return { field, outcome: 'hallucinated', passed: false, numericDiff: null, normalizationRule };
  }
  if (!expBlank && actBlank) {
    return { field, outcome: 'missing', passed: false, numericDiff: null, normalizationRule };
  }

  const rawExp = String(expected).trim();
  const rawAct = String(actual).trim();
  if (rawExp === rawAct) {
    return { field, outcome: 'exact_match', passed: true, numericDiff: null, normalizationRule };
  }
  const normExp = normalize(rawExp);
  const normAct = normalize(rawAct);
  if (normExp && normExp === normAct) {
    return {
      field,
      outcome: 'within_tolerance',
      passed: true,
      numericDiff: null,
      normalizationRule,
    };
  }
  return { field, outcome: 'incorrect', passed: false, numericDiff: null, normalizationRule };
}

function scoreNumericField(
  field: string,
  expected: number | null | undefined,
  actual: number | null | undefined,
  tolerance: number,
  normalizationRule: string
): BenchmarkFieldResult {
  if (!isFiniteNumber(expected) && !isFiniteNumber(actual)) {
    return { field, outcome: 'not_applicable', passed: true, numericDiff: null, normalizationRule };
  }
  if (!isFiniteNumber(expected)) {
    return { field, outcome: 'hallucinated', passed: false, numericDiff: null, normalizationRule };
  }
  if (!isFiniteNumber(actual)) {
    return { field, outcome: 'missing', passed: false, numericDiff: null, normalizationRule };
  }

  const diff = Number(Math.abs(expected - actual).toFixed(4));
  if (diff <= 1e-6) {
    return { field, outcome: 'exact_match', passed: true, numericDiff: 0, normalizationRule };
  }
  if (diff <= tolerance) {
    return { field, outcome: 'within_tolerance', passed: true, numericDiff: diff, normalizationRule };
  }
  return { field, outcome: 'incorrect', passed: false, numericDiff: diff, normalizationRule };
}

function resolveLineItemDescription(item: BenchmarkLineItemData): string | null | undefined {
  return item.description !== undefined ? item.description : item.itemName;
}

function resolveLineItemRate(item: BenchmarkLineItemData): number | null | undefined {
  return item.rate !== undefined ? item.rate : item.unitPrice;
}

function resolveLineItemTaxRate(item: BenchmarkLineItemData): number | null | undefined {
  return item.taxRate !== undefined ? item.taxRate : item.gstRate;
}

function resolveLineItemTaxAmount(item: BenchmarkLineItemData): number | null | undefined {
  if (item.taxAmount !== undefined) return item.taxAmount;
  const parts = [item.cgstAmount, item.sgstAmount, item.igstAmount];
  if (parts.some((p) => isFiniteNumber(p))) {
    return Number(parts.reduce<number>((sum, p) => sum + (isFiniteNumber(p) ? p : 0), 0).toFixed(2));
  }
  return undefined;
}

function resolveHeaderTotalTax(header: BenchmarkHeaderData): number | null | undefined {
  return header.taxAmount;
}

function computeLineItemSimilarity(
  expected: BenchmarkLineItemData,
  actual: BenchmarkLineItemData,
  config: BenchmarkScoringConfig
): number {
  const expDesc = normalizeBenchmarkDescription(resolveLineItemDescription(expected));
  const actDesc = normalizeBenchmarkDescription(resolveLineItemDescription(actual));
  const descSim = expDesc || actDesc ? tokenJaccardSimilarity(expDesc, actDesc) : 0;

  const expHsn = normalizeBenchmarkHsn(expected.hsnSac);
  const actHsn = normalizeBenchmarkHsn(actual.hsnSac);
  const hsnScore = expHsn && actHsn ? (expHsn === actHsn ? 1 : 0) : null;

  const expTaxable = expected.taxableValue;
  const actTaxable = actual.taxableValue;
  let amountScore: number | null = null;
  if (isFiniteNumber(expTaxable) && isFiniteNumber(actTaxable)) {
    const diff = Math.abs(expTaxable - actTaxable);
    amountScore = diff <= config.lineMoneyTolerance ? 1 : Math.max(0, 1 - diff / Math.max(1, Math.abs(expTaxable)));
  }

  let weighted = descSim * 0.6;
  let totalWeight = 0.6;
  if (hsnScore !== null) {
    weighted += hsnScore * 0.2;
    totalWeight += 0.2;
  }
  if (amountScore !== null) {
    weighted += amountScore * 0.2;
    totalWeight += 0.2;
  }
  return totalWeight > 0 ? Number((weighted / totalWeight).toFixed(4)) : 0;
}

function compareLineItemFields(
  expected: BenchmarkLineItemData,
  actual: BenchmarkLineItemData,
  config: BenchmarkScoringConfig
): {
  fields: Record<BenchmarkLineItemFieldName, BenchmarkFieldResult>;
  passedFieldCount: number;
  applicableFieldCount: number;
} {
  const fields: Record<BenchmarkLineItemFieldName, BenchmarkFieldResult> = {
    description: scoreStringField(
      'description',
      resolveLineItemDescription(expected),
      resolveLineItemDescription(actual),
      normalizeBenchmarkDescription,
      'lowercase_collapse_ws_strip_punct'
    ),
    hsnSac: scoreStringField(
      'hsnSac',
      expected.hsnSac,
      actual.hsnSac,
      normalizeBenchmarkHsn,
      'uppercase_strip_separators'
    ),
    quantity: scoreNumericField(
      'quantity',
      expected.quantity,
      actual.quantity,
      config.quantityTolerance,
      `abs_diff<=${config.quantityTolerance}`
    ),
    unit: scoreStringField(
      'unit',
      expected.unit,
      actual.unit,
      normalizeBenchmarkUnit,
      'uppercase_canonical_unit_alias'
    ),
    rate: scoreNumericField(
      'rate',
      resolveLineItemRate(expected),
      resolveLineItemRate(actual),
      config.lineMoneyTolerance,
      `abs_diff<=${config.lineMoneyTolerance}`
    ),
    discount: scoreNumericField(
      'discount',
      expected.discount,
      actual.discount,
      config.lineMoneyTolerance,
      `abs_diff<=${config.lineMoneyTolerance}`
    ),
    taxableValue: scoreNumericField(
      'taxableValue',
      expected.taxableValue,
      actual.taxableValue,
      config.lineMoneyTolerance,
      `abs_diff<=${config.lineMoneyTolerance}`
    ),
    taxRate: scoreNumericField(
      'taxRate',
      resolveLineItemTaxRate(expected),
      resolveLineItemTaxRate(actual),
      config.taxRateTolerance,
      `abs_diff<=${config.taxRateTolerance}`
    ),
    taxAmount: scoreNumericField(
      'taxAmount',
      resolveLineItemTaxAmount(expected),
      resolveLineItemTaxAmount(actual),
      config.lineMoneyTolerance,
      `abs_diff<=${config.lineMoneyTolerance}`
    ),
  };

  let passedFieldCount = 0;
  let applicableFieldCount = 0;
  for (const key of BENCHMARK_LINE_ITEM_FIELDS) {
    const f = fields[key];
    if (f.outcome !== 'not_applicable') {
      applicableFieldCount++;
      if (f.passed) passedFieldCount++;
    }
  }
  return { fields, passedFieldCount, applicableFieldCount };
}

function buildEmptyLineItemFields(
  outcome: 'missing' | 'hallucinated',
  item: BenchmarkLineItemData
): Record<BenchmarkLineItemFieldName, BenchmarkFieldResult> {
  const mk = (field: BenchmarkLineItemFieldName, hasValue: boolean): BenchmarkFieldResult => ({
    field,
    outcome: hasValue ? outcome : 'not_applicable',
    passed: !hasValue,
    numericDiff: null,
    normalizationRule: 'line_item_unmatched',
  });
  return {
    description: mk('description', !isBlankString(resolveLineItemDescription(item))),
    hsnSac: mk('hsnSac', !isBlankString(item.hsnSac)),
    quantity: mk('quantity', isFiniteNumber(item.quantity)),
    unit: mk('unit', !isBlankString(item.unit)),
    rate: mk('rate', isFiniteNumber(resolveLineItemRate(item))),
    discount: mk('discount', isFiniteNumber(item.discount)),
    taxableValue: mk('taxableValue', isFiniteNumber(item.taxableValue)),
    taxRate: mk('taxRate', isFiniteNumber(resolveLineItemTaxRate(item))),
    taxAmount: mk('taxAmount', isFiniteNumber(resolveLineItemTaxAmount(item))),
  };
}

function scoreLineItems(
  expectedItems: BenchmarkLineItemData[],
  actualItems: BenchmarkLineItemData[],
  config: BenchmarkScoringConfig
): BenchmarkLineItemResult[] {
  const candidatePairs: Array<{ eIdx: number; aIdx: number; sim: number }> = [];
  for (let eIdx = 0; eIdx < expectedItems.length; eIdx++) {
    for (let aIdx = 0; aIdx < actualItems.length; aIdx++) {
      const sim = computeLineItemSimilarity(expectedItems[eIdx], actualItems[aIdx], config);
      if (sim >= config.lineItemMatchThreshold) {
        candidatePairs.push({ eIdx, aIdx, sim });
      }
    }
  }
  // Deterministic highest-similarity greedy assignment with stable index tie-breaking
  candidatePairs.sort((p, q) => {
    if (q.sim !== p.sim) return q.sim - p.sim;
    if (p.eIdx !== q.eIdx) return p.eIdx - q.eIdx;
    return p.aIdx - q.aIdx;
  });

  const matchedExpected = new Map<number, { aIdx: number; sim: number }>();
  const matchedActual = new Set<number>();
  for (const pair of candidatePairs) {
    if (matchedExpected.has(pair.eIdx) || matchedActual.has(pair.aIdx)) continue;
    matchedExpected.set(pair.eIdx, { aIdx: pair.aIdx, sim: pair.sim });
    matchedActual.add(pair.aIdx);
  }

  const results: BenchmarkLineItemResult[] = [];

  for (let eIdx = 0; eIdx < expectedItems.length; eIdx++) {
    const match = matchedExpected.get(eIdx);
    if (!match) {
      const fields = buildEmptyLineItemFields('missing', expectedItems[eIdx]);
      let applicable = 0;
      for (const k of BENCHMARK_LINE_ITEM_FIELDS) {
        if (fields[k].outcome !== 'not_applicable') applicable++;
      }
      results.push({
        status: 'missing',
        expectedIndex: eIdx,
        actualIndex: null,
        similarity: null,
        duplicateOfExpectedIndex: null,
        fields,
        passedFieldCount: 0,
        applicableFieldCount: applicable,
      });
      continue;
    }

    const compared = compareLineItemFields(expectedItems[eIdx], actualItems[match.aIdx], config);
    const allPassed = compared.passedFieldCount === compared.applicableFieldCount;
    results.push({
      status: allPassed ? 'matched_exact' : 'matched_with_errors',
      expectedIndex: eIdx,
      actualIndex: match.aIdx,
      similarity: match.sim,
      duplicateOfExpectedIndex: null,
      ...compared,
    });
  }

  // Classify unmatched actual line items as either duplicate (of an expected item) or hallucinated
  for (let aIdx = 0; aIdx < actualItems.length; aIdx++) {
    if (matchedActual.has(aIdx)) continue;
    let bestExpIdx: number | null = null;
    let bestSim = 0;
    for (let eIdx = 0; eIdx < expectedItems.length; eIdx++) {
      const sim = computeLineItemSimilarity(expectedItems[eIdx], actualItems[aIdx], config);
      if (sim > bestSim) {
        bestSim = sim;
        bestExpIdx = eIdx;
      }
    }
    const isDuplicate = bestExpIdx !== null && bestSim >= config.duplicateLineThreshold;
    const fields = buildEmptyLineItemFields('hallucinated', actualItems[aIdx]);
    let applicable = 0;
    for (const k of BENCHMARK_LINE_ITEM_FIELDS) {
      if (fields[k].outcome !== 'not_applicable') applicable++;
    }
    results.push({
      status: isDuplicate ? 'duplicate' : 'hallucinated',
      expectedIndex: null,
      actualIndex: aIdx,
      similarity: bestSim > 0 ? bestSim : null,
      duplicateOfExpectedIndex: isDuplicate ? bestExpIdx : null,
      fields,
      passedFieldCount: 0,
      applicableFieldCount: applicable,
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Page Coverage & Multi-Invoice Boundary Scoring
// ---------------------------------------------------------------------------

function normalizeGroups(groups: number[][] | undefined): number[][] {
  if (!Array.isArray(groups)) return [];
  return groups
    .map((g) => Array.from(new Set(g.filter((n) => Number.isInteger(n) && n > 0))).sort((a, b) => a - b))
    .filter((g) => g.length > 0)
    .sort((a, b) => a[0] - b[0]);
}

function scorePageCoverage(
  expectedPageCount: number,
  pagesExtracted: number[] | undefined,
  pagesFailed: number[] | undefined
): BenchmarkPageCoverageResult {
  const safeExpected = Math.max(0, Math.floor(expectedPageCount));
  const rawExtracted = Array.isArray(pagesExtracted)
    ? pagesExtracted.filter((n) => Number.isInteger(n) && n > 0)
    : [];
  const uniqueExtracted = new Set(rawExtracted);
  const duplicatePageCount = Math.max(0, rawExtracted.length - uniqueExtracted.size);

  const uniqueFailed = new Set(
    Array.isArray(pagesFailed) ? pagesFailed.filter((n) => Number.isInteger(n) && n > 0) : []
  );

  const missingPages: number[] = [];
  let inRangeExtracted = 0;
  for (let p = 1; p <= safeExpected; p++) {
    if (uniqueExtracted.has(p)) {
      inRangeExtracted++;
    } else {
      missingPages.push(p);
    }
  }

  return {
    expectedPageCount: safeExpected,
    pagesExtractedCount: inRangeExtracted,
    pagesFailedCount: uniqueFailed.size,
    duplicatePageCount,
    missingPages,
    coveragePercent: safeExpected > 0 ? roundPct(inRangeExtracted, safeExpected) : null,
  };
}

function scoreInvoiceBoundaries(
  expectedGroupsRaw: number[][] | undefined,
  actualGroupsRaw: number[][] | undefined
): BenchmarkBoundaryResult {
  const expectedGroups = normalizeGroups(expectedGroupsRaw);
  if (expectedGroups.length === 0) {
    return {
      applicable: false,
      expectedGroupCount: 0,
      actualGroupCount: null,
      exactMatch: null,
      errorType: 'not_applicable',
    };
  }
  if (!Array.isArray(actualGroupsRaw)) {
    return {
      applicable: true,
      expectedGroupCount: expectedGroups.length,
      actualGroupCount: null,
      exactMatch: false,
      errorType: 'unavailable',
    };
  }

  const actualGroups = normalizeGroups(actualGroupsRaw);
  const exact = JSON.stringify(expectedGroups) === JSON.stringify(actualGroups);
  if (exact) {
    return {
      applicable: true,
      expectedGroupCount: expectedGroups.length,
      actualGroupCount: actualGroups.length,
      exactMatch: true,
      errorType: 'none',
    };
  }

  let errorType: BenchmarkBoundaryErrorType = 'misaligned';
  if (actualGroups.length > expectedGroups.length) errorType = 'over_split';
  else if (actualGroups.length < expectedGroups.length) errorType = 'under_split';

  return {
    applicable: true,
    expectedGroupCount: expectedGroups.length,
    actualGroupCount: actualGroups.length,
    exactMatch: false,
    errorType,
  };
}

// ---------------------------------------------------------------------------
// Document & Channel Aggregation
// ---------------------------------------------------------------------------

function createEmptyAggregate(): BenchmarkFieldAggregate {
  return {
    evaluated: 0,
    exactMatch: 0,
    withinTolerance: 0,
    missing: 0,
    incorrect: 0,
    hallucinated: 0,
    notApplicable: 0,
    accuracyPercent: null,
    exactMatchPercent: null,
  };
}

function recordFieldIntoAggregate(agg: BenchmarkFieldAggregate, field: BenchmarkFieldResult): void {
  if (field.outcome === 'not_applicable') {
    agg.notApplicable++;
    return;
  }
  agg.evaluated++;
  if (field.outcome === 'exact_match') agg.exactMatch++;
  else if (field.outcome === 'within_tolerance') agg.withinTolerance++;
  else if (field.outcome === 'missing') agg.missing++;
  else if (field.outcome === 'incorrect') agg.incorrect++;
  else if (field.outcome === 'hallucinated') agg.hallucinated++;
}

function finalizeAggregate(agg: BenchmarkFieldAggregate): void {
  agg.accuracyPercent = roundPct(agg.exactMatch + agg.withinTolerance, agg.evaluated);
  agg.exactMatchPercent = roundPct(agg.exactMatch, agg.evaluated);
}

function computePercentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function computeLatencySummary(values: number[]): BenchmarkLatencySummary {
  const sorted = values.filter((n) => isFiniteNumber(n) && n >= 0).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { sampleCount: 0, minMs: null, maxMs: null, meanMs: null, p50Ms: null, p95Ms: null };
  }
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    sampleCount: sorted.length,
    minMs: Number(sorted[0].toFixed(1)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(1)),
    meanMs: Number((sum / sorted.length).toFixed(1)),
    p50Ms: computePercentile(sorted, 50),
    p95Ms: computePercentile(sorted, 95),
  };
}

function evaluateDocumentChannel(
  doc: BenchmarkGroundTruthDocument,
  output: BenchmarkChannelOutput | null | undefined,
  channel: BenchmarkExtractionChannel,
  config: BenchmarkScoringConfig
): BenchmarkDocumentResult {
  const missingChannelStatus: BenchmarkExtractionStatus =
    output === null || output === undefined
      ? channel === 'raw_ocr'
        ? 'raw_unavailable'
        : 'not_run'
      : output.extractionStatus ?? 'succeeded';

  const isUnavailable =
    missingChannelStatus === 'raw_unavailable' || missingChannelStatus === 'not_run';

  const header: BenchmarkHeaderData = isUnavailable ? {} : output?.header ?? {};
  const actualItems: BenchmarkLineItemData[] = isUnavailable ? [] : output?.lineItems ?? [];

  const headerFields: Record<BenchmarkHeaderFieldName, BenchmarkFieldResult> = {
    invoiceNumber: scoreStringField(
      'invoiceNumber',
      doc.header.invoiceNumber,
      header.invoiceNumber,
      normalizeInvoiceNoForRecon,
      'uppercase_strip_punct_leading_zeros'
    ),
    billDate: scoreStringField(
      'billDate',
      doc.header.billDate,
      header.billDate,
      normalizeDateToYYYYMMDD,
      'iso_yyyy_mm_dd'
    ),
    sellerGstin: scoreStringField(
      'sellerGstin',
      doc.header.sellerGstin,
      header.sellerGstin,
      normalizeBenchmarkTaxId,
      'uppercase_strip_ws'
    ),
    sellerPan: scoreStringField(
      'sellerPan',
      doc.header.sellerPan,
      header.sellerPan,
      normalizeBenchmarkTaxId,
      'uppercase_strip_ws'
    ),
    subtotal: scoreNumericField(
      'subtotal',
      doc.header.subtotal,
      header.subtotal,
      config.headerMoneyTolerance,
      `abs_diff<=${config.headerMoneyTolerance}`
    ),
    taxAmount: scoreNumericField(
      'taxAmount',
      resolveHeaderTotalTax(doc.header),
      resolveHeaderTotalTax(header),
      config.headerMoneyTolerance,
      `abs_diff<=${config.headerMoneyTolerance}`
    ),
    cgstAmount: scoreNumericField(
      'cgstAmount',
      doc.header.cgstAmount,
      header.cgstAmount,
      config.headerMoneyTolerance,
      `abs_diff<=${config.headerMoneyTolerance}`
    ),
    sgstAmount: scoreNumericField(
      'sgstAmount',
      doc.header.sgstAmount,
      header.sgstAmount,
      config.headerMoneyTolerance,
      `abs_diff<=${config.headerMoneyTolerance}`
    ),
    igstAmount: scoreNumericField(
      'igstAmount',
      doc.header.igstAmount,
      header.igstAmount,
      config.headerMoneyTolerance,
      `abs_diff<=${config.headerMoneyTolerance}`
    ),
    grandTotal: scoreNumericField(
      'grandTotal',
      doc.header.grandTotal,
      header.grandTotal,
      config.headerMoneyTolerance,
      `abs_diff<=${config.headerMoneyTolerance}`
    ),
  };

  let headerPassedCount = 0;
  let headerApplicableCount = 0;
  for (const field of BENCHMARK_HEADER_FIELDS) {
    const res = headerFields[field];
    if (res.outcome !== 'not_applicable') {
      headerApplicableCount++;
      if (res.passed) headerPassedCount++;
    }
  }

  let legacyPassed = 0;
  let legacyApplicable = 0;
  for (const field of LEGACY_SIX_HEADER_FIELDS) {
    const res = headerFields[field];
    if (res.outcome !== 'not_applicable') {
      legacyApplicable++;
      if (res.passed) legacyPassed++;
    }
  }

  const lineItems = isUnavailable ? [] : scoreLineItems(doc.lineItems, actualItems, config);
  const lineItemCounts = {
    expected: doc.lineItems.length,
    actual: actualItems.length,
    matchedExact: lineItems.filter((l) => l.status === 'matched_exact').length,
    matchedWithErrors: lineItems.filter((l) => l.status === 'matched_with_errors').length,
    missing: lineItems.filter((l) => l.status === 'missing').length,
    duplicate: lineItems.filter((l) => l.status === 'duplicate').length,
    hallucinated: lineItems.filter((l) => l.status === 'hallucinated').length,
  };

  let lineFieldsPassed = 0;
  let lineFieldsApplicable = 0;
  for (const li of lineItems) {
    lineFieldsPassed += li.passedFieldCount;
    lineFieldsApplicable += li.applicableFieldCount;
  }

  const pageCoverage = scorePageCoverage(
    doc.pageCount,
    isUnavailable ? [] : output?.pagesExtracted,
    isUnavailable ? [] : output?.pagesFailed
  );
  const boundary = scoreInvoiceBoundaries(
    doc.expectedInvoiceGroups,
    isUnavailable ? undefined : output?.invoiceGroups
  );

  const failureCategory: BenchmarkFailureCategory = isUnavailable
    ? channel === 'raw_ocr'
      ? 'raw_snapshot_unavailable'
      : 'none'
    : output?.failureCategory ??
      (missingChannelStatus === 'timeout'
        ? 'timeout'
        : missingChannelStatus === 'failed'
        ? 'unknown_error'
        : 'none');

  const documentAllHeaderPass =
    !isUnavailable && headerApplicableCount > 0 && headerPassedCount === headerApplicableCount;
  const documentAllLineItemsPass =
    !isUnavailable &&
    lineItemCounts.missing === 0 &&
    lineItemCounts.duplicate === 0 &&
    lineItemCounts.hallucinated === 0 &&
    lineItemCounts.matchedWithErrors === 0;
  const documentFullPass =
    !isUnavailable &&
    missingChannelStatus === 'succeeded' &&
    documentAllHeaderPass &&
    documentAllLineItemsPass &&
    (pageCoverage.expectedPageCount === 0 || pageCoverage.coveragePercent === 100) &&
    (!boundary.applicable || boundary.exactMatch === true);

  return {
    anonymizedDocId: doc.anonymizedDocId,
    documentType: doc.documentType,
    fileFormat: doc.fileFormat,
    pageCount: doc.pageCount,
    channel,
    extractionStatus: missingChannelStatus,
    failureCategory,
    latencyMs: isUnavailable || !isFiniteNumber(output?.latencyMs) ? null : output!.latencyMs!,
    headerFields,
    headerPassedCount,
    headerApplicableCount,
    headerScorePercent: isUnavailable ? null : roundPct(headerPassedCount, headerApplicableCount),
    legacySixHeaderScorePercent: isUnavailable ? null : roundPct(legacyPassed, legacyApplicable),
    lineItems,
    lineItemCounts,
    lineItemFieldPassPercent: isUnavailable ? null : roundPct(lineFieldsPassed, lineFieldsApplicable),
    pageCoverage,
    boundary,
    documentAllHeaderPass,
    documentAllLineItemsPass,
    documentFullPass,
  };
}

function summarizeChannel(
  channel: BenchmarkExtractionChannel,
  documents: BenchmarkDocumentResult[]
): BenchmarkChannelSummary {
  const failureCategoryCounts: Record<BenchmarkFailureCategory, number> = {
    none: 0,
    timeout: 0,
    network_error: 0,
    model_parse_error: 0,
    quota_or_rate_limit: 0,
    page_limit_exceeded: 0,
    invalid_payload: 0,
    empty_extraction: 0,
    raw_snapshot_unavailable: 0,
    unknown_error: 0,
  };

  const headerFieldAggregates = {} as Record<BenchmarkHeaderFieldName, BenchmarkFieldAggregate>;
  for (const field of BENCHMARK_HEADER_FIELDS) {
    headerFieldAggregates[field] = createEmptyAggregate();
  }

  const lineItemFieldAggregates = {} as Record<BenchmarkLineItemFieldName, BenchmarkFieldAggregate>;
  for (const field of BENCHMARK_LINE_ITEM_FIELDS) {
    lineItemFieldAggregates[field] = createEmptyAggregate();
  }

  const boundaryErrorCounts: Record<BenchmarkBoundaryErrorType, number> = {
    none: 0,
    over_split: 0,
    under_split: 0,
    misaligned: 0,
    unavailable: 0,
    not_applicable: 0,
  };

  let evaluatedDocuments = 0;
  let unavailableDocuments = 0;
  let notRunDocuments = 0;
  let succeededDocuments = 0;
  let partialSuccessDocuments = 0;
  let timeoutDocuments = 0;
  let failedDocuments = 0;

  let expectedLines = 0;
  let actualLines = 0;
  let matchedExactLines = 0;
  let matchedErrLines = 0;
  let missingLines = 0;
  let duplicateLines = 0;
  let hallucinatedLines = 0;

  let totalExpectedPages = 0;
  let totalExtractedPages = 0;
  let totalFailedPages = 0;

  let boundaryApplicableDocs = 0;
  let boundaryExactDocs = 0;

  let allHeaderPassCount = 0;
  let allLineItemsPassCount = 0;
  let fullPassCount = 0;

  const latencies: number[] = [];

  for (const doc of documents) {
    failureCategoryCounts[doc.failureCategory]++;

    if (doc.extractionStatus === 'raw_unavailable') {
      unavailableDocuments++;
      continue;
    }
    if (doc.extractionStatus === 'not_run') {
      notRunDocuments++;
      continue;
    }

    evaluatedDocuments++;
    if (doc.extractionStatus === 'succeeded') succeededDocuments++;
    else if (doc.extractionStatus === 'partial_success') partialSuccessDocuments++;
    else if (doc.extractionStatus === 'timeout') timeoutDocuments++;
    else if (doc.extractionStatus === 'failed') failedDocuments++;

    if (doc.latencyMs !== null) latencies.push(doc.latencyMs);

    for (const field of BENCHMARK_HEADER_FIELDS) {
      recordFieldIntoAggregate(headerFieldAggregates[field], doc.headerFields[field]);
    }

    expectedLines += doc.lineItemCounts.expected;
    actualLines += doc.lineItemCounts.actual;
    matchedExactLines += doc.lineItemCounts.matchedExact;
    matchedErrLines += doc.lineItemCounts.matchedWithErrors;
    missingLines += doc.lineItemCounts.missing;
    duplicateLines += doc.lineItemCounts.duplicate;
    hallucinatedLines += doc.lineItemCounts.hallucinated;

    for (const li of doc.lineItems) {
      for (const field of BENCHMARK_LINE_ITEM_FIELDS) {
        recordFieldIntoAggregate(lineItemFieldAggregates[field], li.fields[field]);
      }
    }

    totalExpectedPages += doc.pageCoverage.expectedPageCount;
    totalExtractedPages += doc.pageCoverage.pagesExtractedCount;
    totalFailedPages += doc.pageCoverage.pagesFailedCount;

    boundaryErrorCounts[doc.boundary.errorType]++;
    if (doc.boundary.applicable) {
      boundaryApplicableDocs++;
      if (doc.boundary.exactMatch) boundaryExactDocs++;
    }

    if (doc.documentAllHeaderPass) allHeaderPassCount++;
    if (doc.documentAllLineItemsPass) allLineItemsPassCount++;
    if (doc.documentFullPass) fullPassCount++;
  }

  let headerPassedTotal = 0;
  let headerEvalTotal = 0;
  for (const field of BENCHMARK_HEADER_FIELDS) {
    finalizeAggregate(headerFieldAggregates[field]);
    headerPassedTotal +=
      headerFieldAggregates[field].exactMatch + headerFieldAggregates[field].withinTolerance;
    headerEvalTotal += headerFieldAggregates[field].evaluated;
  }

  let legacyPassedTotal = 0;
  let legacyEvalTotal = 0;
  for (const field of LEGACY_SIX_HEADER_FIELDS) {
    legacyPassedTotal +=
      headerFieldAggregates[field].exactMatch + headerFieldAggregates[field].withinTolerance;
    legacyEvalTotal += headerFieldAggregates[field].evaluated;
  }

  let lineFieldPassedTotal = 0;
  let lineFieldEvalTotal = 0;
  for (const field of BENCHMARK_LINE_ITEM_FIELDS) {
    finalizeAggregate(lineItemFieldAggregates[field]);
    lineFieldPassedTotal +=
      lineItemFieldAggregates[field].exactMatch + lineItemFieldAggregates[field].withinTolerance;
    lineFieldEvalTotal += lineItemFieldAggregates[field].evaluated;
  }

  const totalMatchedLines = matchedExactLines + matchedErrLines;

  return {
    channel,
    totalDocuments: documents.length,
    evaluatedDocuments,
    unavailableDocuments,
    notRunDocuments,
    succeededDocuments,
    partialSuccessDocuments,
    timeoutDocuments,
    failedDocuments,
    failureCategoryCounts,
    headerFieldAggregates,
    overallHeaderAccuracyPercent: roundPct(headerPassedTotal, headerEvalTotal),
    legacySixFieldOverallPercent: roundPct(legacyPassedTotal, legacyEvalTotal),
    lineItemCounts: {
      expected: expectedLines,
      actual: actualLines,
      matchedExact: matchedExactLines,
      matchedWithErrors: matchedErrLines,
      missing: missingLines,
      duplicate: duplicateLines,
      hallucinated: hallucinatedLines,
      recallPercent: roundPct(totalMatchedLines, expectedLines),
      precisionPercent: roundPct(totalMatchedLines, actualLines),
      exactMatchRatePercent: roundPct(matchedExactLines, expectedLines),
    },
    lineItemFieldAggregates,
    overallLineItemFieldAccuracyPercent: roundPct(lineFieldPassedTotal, lineFieldEvalTotal),
    pageCoverage: {
      totalExpectedPages,
      totalExtractedPages,
      totalFailedPages,
      averageCoveragePercent: roundPct(totalExtractedPages, totalExpectedPages),
    },
    boundaries: {
      applicableDocuments: boundaryApplicableDocs,
      exactMatchDocuments: boundaryExactDocs,
      exactMatchPercent: roundPct(boundaryExactDocs, boundaryApplicableDocs),
      errorTypeCounts: boundaryErrorCounts,
    },
    documentPassRates: {
      allHeaderPassCount,
      allHeaderPassPercent: roundPct(allHeaderPassCount, evaluatedDocuments),
      allLineItemsPassCount,
      allLineItemsPassPercent: roundPct(allLineItemsPassCount, evaluatedDocuments),
      fullPassCount,
      fullPassPercent: roundPct(fullPassCount, evaluatedDocuments),
    },
    latency: computeLatencySummary(latencies),
    documents,
  };
}

// ---------------------------------------------------------------------------
// Main Benchmark Evaluator
// ---------------------------------------------------------------------------

export function evaluateOcrBenchmark(
  dataset: BenchmarkDataset,
  predictions: BenchmarkPredictionsFile,
  configOverrides?: Partial<BenchmarkScoringConfig>
): BenchmarkReport {
  const config: BenchmarkScoringConfig = {
    ...DEFAULT_BENCHMARK_CONFIG,
    ...(configOverrides ?? {}),
  };

  const predByDocId = new Map<string, BenchmarkPredictionRecord>();
  for (const rec of predictions.records) {
    predByDocId.set(rec.anonymizedDocId, rec);
  }

  const rawResults: BenchmarkDocumentResult[] = [];
  const reviewedResults: BenchmarkDocumentResult[] = [];
  let hasAnyReviewed = false;

  for (const doc of dataset.documents) {
    const rec = predByDocId.get(doc.anonymizedDocId);
    rawResults.push(evaluateDocumentChannel(doc, rec?.rawOcr ?? null, 'raw_ocr', config));

    if (rec?.reviewedMaster !== undefined && rec?.reviewedMaster !== null) {
      hasAnyReviewed = true;
    }
    reviewedResults.push(
      evaluateDocumentChannel(doc, rec?.reviewedMaster ?? null, 'reviewed_master', config)
    );
  }

  return {
    schemaVersion: BENCHMARK_SCHEMA_VERSION,
    datasetId: dataset.datasetId,
    runId: predictions.runId,
    ...(predictions.label ? { label: predictions.label } : {}),
    isSyntheticDataset: Boolean(dataset.isSynthetic),
    generatedAt: predictions.generatedAt ?? new Date().toISOString(),
    config,
    normalizationNotes: {
      invoiceNumber: 'Uses normalizeInvoiceNoForRecon (trim, uppercase, strip whitespace/punctuation, strip leading zeros).',
      billDate: 'Uses normalizeDateToYYYYMMDD (ISO YYYY-MM-DD and DD/MM/YYYY normalized to YYYY-MM-DD).',
      sellerGstinAndPan: 'Trim, uppercase, strip whitespace.',
      description: 'Lowercase, strip punctuation, collapse whitespace; matched via token Jaccard similarity.',
      hsnSac: 'Uppercase, strip spaces/dots/hyphens/underscores.',
      unit: 'Uppercase with canonical unit aliases (e.g. KGS->KG, PC->PCS, NO->NOS, LTRS->LTR).',
      monetaryAmounts: `Exact if |diff| <= 1e-6; within_tolerance if <= ${config.headerMoneyTolerance} (header) or <= ${config.lineMoneyTolerance} (line items).`,
      quantityAndTaxRate: `Exact if |diff| <= 1e-6; within_tolerance if <= ${config.quantityTolerance} (qty) or <= ${config.taxRateTolerance} (tax rate).`,
      blankExpectations: 'Blank expected + blank actual -> not_applicable (excluded from denominator). Blank expected + non-blank actual -> hallucinated.',
    },
    rawOcr: summarizeChannel('raw_ocr', rawResults),
    reviewedMaster: hasAnyReviewed ? summarizeChannel('reviewed_master', reviewedResults) : null,
  };
}

// ---------------------------------------------------------------------------
// Before/After Regression Comparison
// ---------------------------------------------------------------------------

export function compareBenchmarkReports(
  baseline: BenchmarkReport,
  candidate: BenchmarkReport
): BenchmarkDeltaReport {
  const datasetIdMatch = baseline.datasetId === candidate.datasetId;
  const baseById = new Map(baseline.rawOcr.documents.map((d) => [d.anonymizedDocId, d]));
  const candById = new Map(candidate.rawOcr.documents.map((d) => [d.anonymizedDocId, d]));
  const allDocIds = Array.from(new Set([...baseById.keys(), ...candById.keys()])).sort();

  const documentChanges = allDocIds.map((anonymizedDocId) => {
    const b = baseById.get(anonymizedDocId);
    const c = candById.get(anonymizedDocId);
    const bPct = b?.headerScorePercent ?? null;
    const cPct = c?.headerScorePercent ?? null;
    const delta = roundDelta(bPct, cPct);
    const direction: 'improved' | 'regressed' | 'unchanged' | 'unavailable' =
      delta === null ? 'unavailable' : delta > 0 ? 'improved' : delta < 0 ? 'regressed' : 'unchanged';

    return {
      anonymizedDocId,
      baselineHeaderPercent: bPct,
      candidateHeaderPercent: cPct,
      headerDeltaPp: delta,
      baselineStatus: b?.extractionStatus ?? 'not_run',
      candidateStatus: c?.extractionStatus ?? 'not_run',
      direction,
    };
  });

  return {
    datasetIdMatch,
    baselineRunId: baseline.runId,
    candidateRunId: candidate.runId,
    ...(!datasetIdMatch
      ? {
          warning: `Dataset ID mismatch: baseline="${baseline.datasetId}" vs candidate="${candidate.datasetId}". Compare results cautiously.`,
        }
      : {}),
    rawOcrDeltas: {
      overallHeaderAccuracyPp: roundDelta(
        baseline.rawOcr.overallHeaderAccuracyPercent,
        candidate.rawOcr.overallHeaderAccuracyPercent
      ),
      legacySixFieldOverallPp: roundDelta(
        baseline.rawOcr.legacySixFieldOverallPercent,
        candidate.rawOcr.legacySixFieldOverallPercent
      ),
      lineItemRecallPp: roundDelta(
        baseline.rawOcr.lineItemCounts.recallPercent,
        candidate.rawOcr.lineItemCounts.recallPercent
      ),
      lineItemPrecisionPp: roundDelta(
        baseline.rawOcr.lineItemCounts.precisionPercent,
        candidate.rawOcr.lineItemCounts.precisionPercent
      ),
      overallLineItemFieldAccuracyPp: roundDelta(
        baseline.rawOcr.overallLineItemFieldAccuracyPercent,
        candidate.rawOcr.overallLineItemFieldAccuracyPercent
      ),
      pageCoveragePp: roundDelta(
        baseline.rawOcr.pageCoverage.averageCoveragePercent,
        candidate.rawOcr.pageCoverage.averageCoveragePercent
      ),
      boundaryExactMatchPp: roundDelta(
        baseline.rawOcr.boundaries.exactMatchPercent,
        candidate.rawOcr.boundaries.exactMatchPercent
      ),
      fullPassPp: roundDelta(
        baseline.rawOcr.documentPassRates.fullPassPercent,
        candidate.rawOcr.documentPassRates.fullPassPercent
      ),
      timeoutCountDelta: candidate.rawOcr.timeoutDocuments - baseline.rawOcr.timeoutDocuments,
      failedCountDelta: candidate.rawOcr.failedDocuments - baseline.rawOcr.failedDocuments,
      latencyP50MsDelta: roundDelta(baseline.rawOcr.latency.p50Ms, candidate.rawOcr.latency.p50Ms),
      latencyP95MsDelta: roundDelta(baseline.rawOcr.latency.p95Ms, candidate.rawOcr.latency.p95Ms),
    },
    documentChanges,
  };
}

// ---------------------------------------------------------------------------
// Privacy-Safe Summary & Log Sanitiser (never emits invoice text or IDs)
// ---------------------------------------------------------------------------

export function sanitizeBenchmarkReportForLog(report: BenchmarkReport) {
  const summarize = (ch: BenchmarkChannelSummary) => ({
    channel: ch.channel,
    totalDocuments: ch.totalDocuments,
    evaluatedDocuments: ch.evaluatedDocuments,
    unavailableDocuments: ch.unavailableDocuments,
    succeededDocuments: ch.succeededDocuments,
    partialSuccessDocuments: ch.partialSuccessDocuments,
    timeoutDocuments: ch.timeoutDocuments,
    failedDocuments: ch.failedDocuments,
    overallHeaderAccuracyPercent: ch.overallHeaderAccuracyPercent,
    legacySixFieldOverallPercent: ch.legacySixFieldOverallPercent,
    lineItemRecallPercent: ch.lineItemCounts.recallPercent,
    lineItemPrecisionPercent: ch.lineItemCounts.precisionPercent,
    overallLineItemFieldAccuracyPercent: ch.overallLineItemFieldAccuracyPercent,
    averagePageCoveragePercent: ch.pageCoverage.averageCoveragePercent,
    boundaryExactMatchPercent: ch.boundaries.exactMatchPercent,
    fullPassPercent: ch.documentPassRates.fullPassPercent,
    latency: ch.latency,
    failureCategoryCounts: ch.failureCategoryCounts,
  });

  return {
    schemaVersion: report.schemaVersion,
    datasetId: report.datasetId,
    runId: report.runId,
    isSyntheticDataset: report.isSyntheticDataset,
    generatedAt: report.generatedAt,
    rawOcr: summarize(report.rawOcr),
    reviewedMaster: report.reviewedMaster ? summarize(report.reviewedMaster) : null,
  };
}

function fmtPct(val: number | null): string {
  return val === null ? 'N/A' : `${val.toFixed(1)}%`;
}

export function formatBenchmarkSummaryText(report: BenchmarkReport): string {
  const syntheticTag = report.isSyntheticDataset ? ' [SYNTHETIC FIXTURE — NOT REAL ACCURACY]' : '';
  const r = report.rawOcr;
  const lines = [
    `OCR Benchmark Report (${report.runId})${syntheticTag}`,
    `Dataset: ${report.datasetId} | Docs: ${r.evaluatedDocuments}/${r.totalDocuments} evaluated (${r.unavailableDocuments} raw_unavailable)`,
    `Raw OCR (pre-edit):`,
    `  Header (10-field): ${fmtPct(r.overallHeaderAccuracyPercent)} | Legacy 6-field: ${fmtPct(r.legacySixFieldOverallPercent)}`,
    `  Line items: recall ${fmtPct(r.lineItemCounts.recallPercent)} | precision ${fmtPct(r.lineItemCounts.precisionPercent)} | field acc ${fmtPct(r.overallLineItemFieldAccuracyPercent)} (missing=${r.lineItemCounts.missing}, dup=${r.lineItemCounts.duplicate}, hall=${r.lineItemCounts.hallucinated})`,
    `  Pages: ${r.pageCoverage.totalExtractedPages}/${r.pageCoverage.totalExpectedPages} (${fmtPct(r.pageCoverage.averageCoveragePercent)}) | Boundaries exact: ${fmtPct(r.boundaries.exactMatchPercent)}`,
    `  Status: ok=${r.succeededDocuments}, partial=${r.partialSuccessDocuments}, timeout=${r.timeoutDocuments}, failed=${r.failedDocuments}`,
    `  Latency (ms): p50=${r.latency.p50Ms ?? 'N/A'}, p95=${r.latency.p95Ms ?? 'N/A'}, mean=${r.latency.meanMs ?? 'N/A'}`,
  ];

  if (report.reviewedMaster) {
    const m = report.reviewedMaster;
    lines.push(
      `Reviewed Master (post-edit — NOT OCR accuracy):`,
      `  Header (10-field): ${fmtPct(m.overallHeaderAccuracyPercent)} | Legacy 6-field: ${fmtPct(m.legacySixFieldOverallPercent)} | Line-item field acc: ${fmtPct(m.overallLineItemFieldAccuracyPercent)}`
    );
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Backward-Compatible Legacy 6-Field Delegate
// ---------------------------------------------------------------------------

export function evaluateLegacySixFieldBenchmark(
  groundTruthRows: AccuracyGroundTruthRow[],
  extractedBills: NoSQLBillRecord[],
  mode: AccuracyComparisonMode = 'original_ocr'
): AccuracyEvaluationResult {
  return evaluateExtractionAccuracy(groundTruthRows, extractedBills, mode);
}
