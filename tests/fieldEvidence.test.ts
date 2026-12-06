import test from 'node:test';
import assert from 'node:assert/strict';
import type { NoSQLBillItem, NoSQLBillRecord } from '../src/App';
import { DEFAULT_CLIENT_ID, DEFAULT_TALLY_SETTINGS } from '../src/caWorkspaceTypes';
import {
  buildFirestoreBillRecordPayload,
  buildReopenedBillEditorState,
  filterBillsByClientWorkspace,
  parseFirestoreBillDocument,
} from '../src/extendedInvoiceFields';
import {
  auditBillDraftOrRecord,
  evaluateBillSaveReviewRouting,
} from '../src/caValidation';
import {
  FIELD_LOW_CONFIDENCE_THRESHOLD,
  type FieldEvidenceMap,
  type FieldEvidenceRecord,
  buildExcelImportFieldEvidence,
  buildGeminiFieldEvidenceMap,
  buildImportedExcelBillRecord,
  buildTesseractPageEvidence,
  extractStructuredPdfPageEvidence,
  formatConfidenceLabel,
  formatSourceLayerLabel,
  formatVerificationLabel,
  getLowConfidenceEvidenceFields,
  mergeBillFieldEvidenceForDuplicate,
  mergeFieldEvidenceForEditor,
  normalizeGeminiExtractionConfidence,
  normalizeGlobalConfidenceScore,
  parseFallbackBillWithEvidence,
  parseSuppliedConfidenceScore,
  recordManualFieldEdit,
  stripFieldEvidenceForAccountingExport,
} from '../src/fieldEvidence';
import { mergeOrderedPageAiData, type ProcessedPageOutput } from '../src/multipagePdfProcessor';
import { generateTallyPrimeXml, validateBillsForTallyExport } from '../src/tallyAndExports';

// Purely synthetic placeholder fixtures (no real taxpayer, vendor, or invoice records)
const SAMPLE_ITEMS: NoSQLBillItem[] = [
  {
    id: 'item-syn-1',
    itemName: 'Synthetic Calibration Widget',
    hsnSac: '8471',
    quantity: 2,
    unit: 'PCS',
    unitPrice: 500,
    discount: 0,
    taxableValue: 1000,
    gstRate: 18,
    cgstAmount: 90,
    sgstAmount: 90,
    igstAmount: 0,
    lineTotal: 1180,
    extraColumns: {},
  },
];

function makeSyntheticBill(overrides: Partial<NoSQLBillRecord> = {}): NoSQLBillRecord {
  return {
    id: 'BILL-EV-001',
    clientId: DEFAULT_CLIENT_ID,
    fileName: 'synthetic_ev_invoice.pdf',
    shopName: 'Synthetic Supply Corp',
    sellerGstin: '27AAAAA0000A1Z5',
    buyerName: 'Synthetic Client LLP',
    buyerGstin: '27BBBBB1111B1Z2',
    invoiceNumber: 'SYN-EV-2026-01',
    billDate: '2026-04-18',
    placeOfSupply: '27-Maharashtra',
    voucherType: 'Tax Invoice',
    paymentMode: 'NEFT',
    subtotal: 1000,
    cgstAmount: 90,
    sgstAmount: 90,
    igstAmount: 0,
    taxAmount: 180,
    discountAmount: 0,
    grandTotal: 1180,
    confidence: 96,
    rawText: 'Synthetic Supply Corp\nInvoice No: SYN-EV-2026-01\nGrand Total: 1180.00',
    createdAt: '2026-04-18 11:00',
    extraHeaderFields: { Transporter: 'SYN-LOGISTICS' },
    items: SAMPLE_ITEMS,
    approvalStatus: 'Pending Review',
    needsReview: true,
    rejectionReason: '',
    auditTrail: [
      {
        action: 'Uploaded',
        byEmail: 'reviewer.synthetic@example.com',
        byRole: 'Staff',
        timestamp: '2026-04-18 11:00',
        note: 'Synthetic test record',
      },
    ],
    ...overrides,
  };
}

// 1. PDF embedded text evidence associated with the correct 1-based page & coordinates
test('1. PDF embedded text evidence records exact 1-based page, pdf_points_bottom_left bbox and page dimensions', () => {
  const page1 = extractStructuredPdfPageEvidence({
    pageNumber: 1,
    pageWidth: 595,
    pageHeight: 842,
    items: [
      { str: 'Synthetic Supply Corp', transform: [14, 0, 0, 14, 42, 780], width: 165, height: 14 },
      { str: 'GSTIN:', transform: [10, 0, 0, 10, 42, 755], width: 38, height: 10 },
      { str: '27AAAAA0000A1Z5', transform: [10, 0, 0, 10, 86, 755], width: 110, height: 10 },
      { str: 'Invoice No: SYN-EV-2026-01', transform: [10, 0, 0, 10, 42, 735], width: 140, height: 10 },
    ],
  });
  const page2 = extractStructuredPdfPageEvidence({
    pageNumber: 2,
    pageWidth: 595,
    pageHeight: 842,
    items: [
      { str: 'Synthetic Calibration Widget', transform: [10, 0, 0, 10, 42, 620], width: 160, height: 10 },
      { str: '2', transform: [10, 0, 0, 10, 320, 620], width: 8, height: 10 },
      { str: '500.00', transform: [10, 0, 0, 10, 390, 620], width: 35, height: 10 },
      { str: '1000.00', transform: [10, 0, 0, 10, 480, 620], width: 42, height: 10 },
      { str: 'Grand Total: 1180.00', transform: [11, 0, 0, 11, 380, 120], width: 130, height: 11 },
    ],
  });

  const combinedText = `${page1.formattedText}\n\n${page2.formattedText}`;
  const parsed = parseFallbackBillWithEvidence(combinedText, 'synthetic_multipage.pdf', {
    pdfPages: [page1, page2],
  });

  assert.equal(parsed.fieldEvidence.shopName.sourceLayer, 'pdf_text_layer');
  assert.equal(parsed.fieldEvidence.shopName.pageNumber, 1);
  assert.equal(parsed.fieldEvidence.shopName.evidenceVerification, 'exact_text_match');
  assert.equal(parsed.fieldEvidence.shopName.boundingBox?.coordinateSystem, 'pdf_points_bottom_left');
  assert.equal(parsed.fieldEvidence.shopName.boundingBox?.pageWidth, 595);
  assert.equal(parsed.fieldEvidence.shopName.boundingBox?.pageHeight, 842);
  assert.equal(parsed.fieldEvidence.shopName.boundingBox?.x, 42);
  assert.equal(parsed.fieldEvidence.shopName.boundingBox?.y, 780);
  assert.equal(parsed.fieldEvidence.shopName.confidenceValue, undefined);
  assert.equal(parsed.fieldEvidence.shopName.confidenceSource, 'unavailable');

  // Grand total is on page 2 — verify page association is page 2, not defaulted to 1
  assert.equal(parsed.fieldEvidence.grandTotal.sourceLayer, 'pdf_text_layer');
  assert.equal(parsed.fieldEvidence.grandTotal.pageNumber, 2);
  assert.equal(parsed.fieldEvidence.grandTotal.boundingBox?.y, 120);
  assert.match(parsed.fieldEvidence.grandTotal.evidenceSnippet || '', /1180\.00/);
});

// 2. Gemini model-supplied snippet remains model_supplied_unverified without independent confirmation
test('2. Gemini field exposes model-supplied snippet as model_supplied_unverified and never fabricates coordinates', () => {
  const evidence = buildGeminiFieldEvidenceMap({
    extractedValues: {
      shopName: 'Synthetic Vision Vendor',
      invoiceNumber: 'VIS-2026-09',
      irn: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
      bankIfsc: 'SYNB0000123',
    },
    items: SAMPLE_ITEMS,
    rawModelFieldEvidence: {
      shopName: { snippet: 'SYNTHETIC VISION VENDOR', pageNumber: 1, confidence: 94 },
      invoiceNumber: { snippet: 'Inv No: VIS-2026-09', pageNumber: 1, confidence: 88 },
      irn: { snippet: 'IRN: abcdef0123456789...', pageNumber: 2, confidence: 68 },
      // bankIfsc intentionally omitted from model evidence
    },
    totalPages: 2,
  });

  assert.equal(evidence.shopName.sourceLayer, 'gemini_vision');
  assert.equal(evidence.shopName.evidenceVerification, 'model_supplied_unverified');
  assert.equal(evidence.shopName.evidenceSnippet, 'SYNTHETIC VISION VENDOR');
  assert.equal(evidence.shopName.pageNumber, 1);
  assert.equal(evidence.shopName.boundingBox, undefined);
  assert.equal(evidence.shopName.confidenceSource, 'model_reported');
  assert.equal(evidence.shopName.confidenceValue, 94);
  assert.equal(evidence.shopName.isCalibrated, false);

  assert.equal(evidence.irn.pageNumber, 2);
  assert.equal(evidence.irn.evidenceVerification, 'model_supplied_unverified');
  assert.equal(evidence.irn.confidenceValue, 68);

  // Field extracted without model evidence stays explicitly unavailable
  assert.equal(evidence.bankIfsc.sourceLayer, 'gemini_vision');
  assert.equal(evidence.bankIfsc.evidenceVerification, 'unavailable');
  assert.equal(evidence.bankIfsc.evidenceSnippet, undefined);
  assert.equal(evidence.bankIfsc.pageNumber, undefined);
  assert.equal(evidence.bankIfsc.confidenceValue, undefined);
  assert.equal(evidence.bankIfsc.confidenceSource, 'unavailable');
});

// 3. Tesseract evidence uses ONLY actual returned confidence and bbox
test('3. Tesseract evidence uses actual returned confidence & bbox and omits them when absent', () => {
  const pageWithMetrics = buildTesseractPageEvidence({
    pageNumber: 1,
    imageWidth: 1200,
    imageHeight: 1600,
    data: {
      text: 'Synthetic OCR Mart\nInvoice No: OCR-101\nGrand Total: 500.00',
      confidence: 81.4,
      lines: [
        {
          text: 'Synthetic OCR Mart',
          confidence: 89.2,
          bbox: { x0: 50, y0: 40, x1: 410, y1: 82 },
        },
        {
          // Missing confidence & bbox intentionally — must NOT be fabricated
          text: 'Invoice No: OCR-101',
        },
        {
          text: 'Grand Total: 500.00',
          confidence: 62.5,
          bbox: { x0: 680, y0: 1410, x1: 1090, y1: 1455 },
        },
      ],
    },
  });

  const parsed = parseFallbackBillWithEvidence(pageWithMetrics.text, 'scan.jpg', {
    tesseractPages: [pageWithMetrics],
  });

  assert.equal(parsed.fieldEvidence.shopName.sourceLayer, 'tesseract_ocr');
  assert.equal(parsed.fieldEvidence.shopName.pageNumber, 1);
  assert.equal(parsed.fieldEvidence.shopName.confidenceSource, 'tesseract_reported');
  assert.equal(parsed.fieldEvidence.shopName.confidenceValue, 89.2);
  assert.equal(parsed.fieldEvidence.shopName.isCalibrated, false);
  assert.deepEqual(parsed.fieldEvidence.shopName.boundingBox, {
    x: 50,
    y: 40,
    width: 360,
    height: 42,
    coordinateSystem: 'tesseract_image_pixels_top_left',
    pageWidth: 1200,
    pageHeight: 1600,
  });

  // Invoice line had no confidence or bbox from Tesseract — verify NOT fabricated
  assert.equal(parsed.fieldEvidence.invoiceNumber.sourceLayer, 'tesseract_ocr');
  assert.equal(parsed.fieldEvidence.invoiceNumber.confidenceValue, undefined);
  assert.equal(parsed.fieldEvidence.invoiceNumber.confidenceSource, 'unavailable');
  assert.equal(parsed.fieldEvidence.invoiceNumber.boundingBox, undefined);

  // Low-confidence OCR line (62.5 < 75) is preserved faithfully
  assert.equal(parsed.fieldEvidence.grandTotal.confidenceValue, 62.5);
  assert.equal(parsed.fieldEvidence.grandTotal.confidenceSource, 'tesseract_reported');
});

// 4. Deterministic fallback parser evidence points to real supporting line & never fabricates confidence
test('4. Deterministic fallback parser captures real supporting text lines and never fabricates confidence or page numbers', () => {
  const rawText = [
    'Synthetic Hardware Traders',
    'GSTIN: 27AAAAA0000A1Z5',
    'Invoice No: FB-2026-77',
    'Date: 15/04/2026',
    'Steel Bolt Pack  2  150.00  300.00',
    'CGST 9%: 27.00',
    'SGST 9%: 27.00',
    'Grand Total: 354.00',
  ].join('\n');

  const parsed = parseFallbackBillWithEvidence(rawText, 'fallback.txt');

  assert.equal(parsed.shopName, 'Synthetic Hardware Traders');
  assert.equal(parsed.fieldEvidence.shopName.sourceLayer, 'fallback_parser');
  assert.equal(parsed.fieldEvidence.shopName.evidenceSnippet, 'Synthetic Hardware Traders');
  assert.equal(parsed.fieldEvidence.shopName.evidenceVerification, 'exact_text_match');
  assert.equal(parsed.fieldEvidence.shopName.confidenceValue, undefined);
  assert.equal(parsed.fieldEvidence.shopName.confidenceSource, 'unavailable');
  assert.equal(parsed.fieldEvidence.shopName.pageNumber, undefined);
  assert.equal(parsed.fieldEvidence.shopName.boundingBox, undefined);

  assert.equal(parsed.fieldEvidence.invoiceNumber.evidenceSnippet, 'Invoice No: FB-2026-77');
  assert.equal(parsed.fieldEvidence.billDate.evidenceSnippet, 'Date: 15/04/2026');
  assert.equal(parsed.fieldEvidence['items[0]'].evidenceSnippet, 'Steel Bolt Pack 2 150.00 300.00');
  assert.equal(parsed.fieldEvidence.grandTotal.evidenceSnippet, 'Grand Total: 354.00');
  assert.equal(parsed.fieldEvidence.grandTotal.confidenceValue, undefined);
});

// 5. Missing evidence remains unavailable rather than fabricated
test('5. Missing or defaulted fields remain explicitly unavailable without fabricated snippets, pages, or scores', () => {
  const sparseText = 'Unstructured memo without invoice number or date\nTotal Amount: 200.00';
  const parsed = parseFallbackBillWithEvidence(sparseText, 'sparse.txt');

  assert.equal(parsed.fieldEvidence.invoiceNumber.evidenceVerification, 'unavailable');
  assert.equal(parsed.fieldEvidence.invoiceNumber.evidenceSnippet, undefined);
  assert.equal(parsed.fieldEvidence.invoiceNumber.pageNumber, undefined);
  assert.equal(parsed.fieldEvidence.invoiceNumber.confidenceValue, undefined);
  assert.equal(parsed.fieldEvidence.invoiceNumber.confidenceSource, 'unavailable');

  assert.equal(parsed.fieldEvidence.billDate.evidenceVerification, 'unavailable');
  assert.equal(parsed.fieldEvidence.billDate.evidenceSnippet, undefined);
  assert.equal(formatVerificationLabel(parsed.fieldEvidence.billDate.evidenceVerification), 'Evidence unavailable');
});

// 6. Confidence provenance labels are explicitly honest and never claim accuracy
test('6. Confidence labels explicitly distinguish uncalibrated model-reported and OCR-engine scores without claiming accuracy', () => {
  const modelLabel = formatConfidenceLabel({
    confidenceValue: 92,
    confidenceSource: 'model_reported',
    isCalibrated: false,
  });
  const ocrLabel = formatConfidenceLabel({
    confidenceValue: 71.5,
    confidenceSource: 'tesseract_reported',
    isCalibrated: false,
  });
  const unavailableLabel = formatConfidenceLabel({
    confidenceValue: undefined,
    confidenceSource: 'unavailable',
    isCalibrated: false,
  });

  assert.equal(modelLabel, 'Model-reported confidence — uncalibrated (92/100)');
  assert.equal(ocrLabel, 'OCR-engine confidence — not document accuracy (71.5/100)');
  assert.equal(unavailableLabel, 'Confidence unavailable');
  assert.equal(/% accuracy/i.test(modelLabel), false);
  assert.equal(/% accuracy/i.test(ocrLabel), false);
  assert.equal(formatSourceLayerLabel('manual_edit'), 'Manually corrected');
});

// 7. Manually edited values retain review history & are protected on same-draft re-scan
test('7. Manual edits preserve original extracted value & source layer and survive same-draft re-scans', () => {
  const initialEvidence: FieldEvidenceMap = {
    sellerGstin: {
      sourceLayer: 'gemini_vision',
      pageNumber: 1,
      evidenceSnippet: 'GSTIN: 27AAAAA0000A1Z0',
      confidenceValue: 64,
      confidenceSource: 'model_reported',
      isCalibrated: false,
      evidenceVerification: 'model_supplied_unverified',
      userEdited: false,
    },
    invoiceNumber: {
      sourceLayer: 'gemini_vision',
      pageNumber: 1,
      evidenceSnippet: 'Inv: SYN-001',
      confidenceValue: 91,
      confidenceSource: 'model_reported',
      isCalibrated: false,
      evidenceVerification: 'model_supplied_unverified',
      userEdited: false,
    },
  };

  // Reviewer edits sellerGstin twice — original extracted value must remain the FIRST extracted value!
  const afterFirstEdit = recordManualFieldEdit({
    currentEvidence: initialEvidence,
    fieldKey: 'sellerGstin',
    previousValue: '27AAAAA0000A1Z0',
    nextValue: '27AAAAA0000A1Z4',
    editedAt: '2026-04-18T11:10:00',
  });
  const afterSecondEdit = recordManualFieldEdit({
    currentEvidence: afterFirstEdit,
    fieldKey: 'sellerGstin',
    previousValue: '27AAAAA0000A1Z4',
    nextValue: '27AAAAA0000A1Z5',
    editedAt: '2026-04-18T11:11:00',
  });

  assert.equal(afterSecondEdit.sellerGstin.sourceLayer, 'manual_edit');
  assert.equal(afterSecondEdit.sellerGstin.userEdited, true);
  assert.equal(afterSecondEdit.sellerGstin.originalExtractedValue, '27AAAAA0000A1Z0');
  assert.equal(afterSecondEdit.sellerGstin.originalSourceLayer, 'gemini_vision');
  assert.equal(afterSecondEdit.sellerGstin.editedAt, '2026-04-18T11:11:00');

  // Same-draft re-scan must NOT overwrite the manually edited sellerGstin
  const rescanIncoming: FieldEvidenceMap = {
    sellerGstin: {
      sourceLayer: 'tesseract_ocr',
      pageNumber: 1,
      evidenceSnippet: 'GSTIN: 27AAAAA0000A1Z0',
      confidenceValue: 55,
      confidenceSource: 'tesseract_reported',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    },
    invoiceNumber: {
      sourceLayer: 'tesseract_ocr',
      pageNumber: 1,
      evidenceSnippet: 'Invoice No: SYN-001',
      confidenceValue: 86,
      confidenceSource: 'tesseract_reported',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    },
  };

  const mergedSameDraft = mergeFieldEvidenceForEditor({
    incoming: rescanIncoming,
    current: afterSecondEdit,
    isSameDraftRescan: true,
  });
  assert.equal(mergedSameDraft.sellerGstin.userEdited, true);
  assert.equal(mergedSameDraft.sellerGstin.sourceLayer, 'manual_edit');
  assert.equal(mergedSameDraft.sellerGstin.originalExtractedValue, '27AAAAA0000A1Z0');
  // Unedited field CAN be updated by same-draft re-scan
  assert.equal(mergedSameDraft.invoiceNumber.sourceLayer, 'tesseract_ocr');

  // New independent invoice replaces previous evidence completely (no stale bleed)
  const freshInvoiceEvidence = mergeFieldEvidenceForEditor({
    incoming: { invoiceNumber: rescanIncoming.invoiceNumber },
    current: afterSecondEdit,
    isSameDraftRescan: false,
  });
  assert.equal(freshInvoiceEvidence.sellerGstin, undefined);
  assert.equal(freshInvoiceEvidence.invoiceNumber.sourceLayer, 'tesseract_ocr');
});

// 8. Save/reload preserves provenance in guest localStorage AND Firestore (within firestore.rules 27-key & 10k char limits)
test('8. Provenance survives guest JSON round-trip and Firestore payload round-trip within firestore.rules limits', () => {
  const fieldEvidence: FieldEvidenceMap = {
    shopName: {
      sourceLayer: 'pdf_text_layer',
      pageNumber: 1,
      evidenceSnippet: 'Synthetic Supply Corp',
      boundingBox: {
        x: 42,
        y: 780,
        width: 165,
        height: 14,
        coordinateSystem: 'pdf_points_bottom_left',
        pageWidth: 595,
        pageHeight: 842,
      },
      confidenceSource: 'unavailable',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    },
    sellerGstin: {
      sourceLayer: 'manual_edit',
      pageNumber: 1,
      evidenceSnippet: 'GSTIN: 27AAAAA0000A1Z0',
      confidenceValue: 64,
      confidenceSource: 'model_reported',
      isCalibrated: false,
      evidenceVerification: 'model_supplied_unverified',
      userEdited: true,
      originalExtractedValue: '27AAAAA0000A1Z0',
      originalSourceLayer: 'gemini_vision',
      editedAt: '2026-04-18T11:15:00',
    },
    'items[0]': {
      sourceLayer: 'tesseract_ocr',
      pageNumber: 2,
      evidenceSnippet: 'Synthetic Calibration Widget 2 500.00 1000.00',
      boundingBox: {
        x: 30,
        y: 410,
        width: 720,
        height: 28,
        coordinateSystem: 'tesseract_image_pixels_top_left',
        pageWidth: 1200,
        pageHeight: 1600,
      },
      confidenceValue: 84.5,
      confidenceSource: 'tesseract_reported',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    },
  };

  const bill = makeSyntheticBill({
    irn: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    bankIfsc: 'SYNB0000123',
    fieldEvidence,
  });

  // A) Guest localStorage JSON round-trip
  const guestHydrated = JSON.parse(JSON.stringify(bill)) as NoSQLBillRecord;
  assert.deepEqual(guestHydrated.fieldEvidence, fieldEvidence);

  // B) Signed-in Firestore payload + rules compliance + hydration
  const { billId, payload: firestorePayload } = buildFirestoreBillRecordPayload(
    'uid_synthetic_ca_01',
    DEFAULT_CLIENT_ID,
    bill,
    'MOCK_SERVER_TIMESTAMP'
  );
  const ALLOWED_FIRESTORE_KEYS = new Set([
    'id',
    'ownerId',
    'clientId',
    'approvalStatus',
    'fileName',
    'shopName',
    'sellerGstin',
    'buyerName',
    'buyerGstin',
    'invoiceNumber',
    'billDate',
    'placeOfSupply',
    'voucherType',
    'paymentMode',
    'subtotal',
    'cgstAmount',
    'sgstAmount',
    'igstAmount',
    'taxAmount',
    'discountAmount',
    'grandTotal',
    'confidence',
    'rawText',
    'createdAt',
    'extraHeaderFieldsJson',
    'itemsJson',
    'syncedAt',
  ]);
  for (const key of Object.keys(firestorePayload)) {
    assert.equal(ALLOWED_FIRESTORE_KEYS.has(key), true, `Unexpected Firestore key: ${key}`);
  }
  assert.ok(firestorePayload.extraHeaderFieldsJson.length >= 2);
  assert.ok(firestorePayload.extraHeaderFieldsJson.length <= 10000);

  const hydratedFromFirestore = parseFirestoreBillDocument(
    billId,
    firestorePayload as unknown as Record<string, unknown>
  );
  assert.equal(hydratedFromFirestore.extraHeaderFields.Transporter, 'SYN-LOGISTICS');
  // Internal metadata keys must NOT leak into user-facing extraHeaderFields
  assert.equal(Object.prototype.hasOwnProperty.call(hydratedFromFirestore.extraHeaderFields, '__ev'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(hydratedFromFirestore.extraHeaderFields, '__ext'), false);

  assert.deepEqual(hydratedFromFirestore.fieldEvidence?.shopName, fieldEvidence.shopName);
  assert.deepEqual(hydratedFromFirestore.fieldEvidence?.sellerGstin, fieldEvidence.sellerGstin);
  assert.deepEqual(hydratedFromFirestore.fieldEvidence?.['items[0]'], fieldEvidence['items[0]']);

  // C) Stress test: oversized evidence map stays strictly <= 10,000 chars without throwing
  const hugeEvidence: FieldEvidenceMap = {};
  for (let i = 0; i < 80; i++) {
    hugeEvidence[`items[${i}]`] = {
      sourceLayer: 'pdf_text_layer',
      pageNumber: 1,
      evidenceSnippet: `Synthetic item line ${i} ${'X'.repeat(140)}`,
      boundingBox: {
        x: 20,
        y: 100 + i * 5,
        width: 400,
        height: 12,
        coordinateSystem: 'pdf_points_bottom_left',
        pageWidth: 595,
        pageHeight: 842,
      },
      confidenceSource: 'unavailable',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    };
  }
  const { payload: oversizedPayload } = buildFirestoreBillRecordPayload(
    'uid_synthetic_ca_01',
    DEFAULT_CLIENT_ID,
    makeSyntheticBill({ fieldEvidence: hugeEvidence }),
    'MOCK_SERVER_TIMESTAMP'
  );
  assert.ok(oversizedPayload.extraHeaderFieldsJson.length <= 10000);

  // D) Duplicate merge offsets incoming line-item evidence indices properly
  const mergedDupEv = mergeBillFieldEvidenceForDuplicate(
    { 'items[0]': fieldEvidence['items[0]'] },
    { 'items[0]': fieldEvidence.shopName, invoiceNumber: fieldEvidence.sellerGstin },
    1
  );
  assert.ok(mergedDupEv?.['items[0]']);
  assert.ok(mergedDupEv?.['items[1]']);
  assert.equal(mergedDupEv?.invoiceNumber?.userEdited, true);
});

// 9. Switching client workspaces isolates bill provenance cleanly
test('9. Client workspace switching isolates saved bill provenance across workspaces', () => {
  const clientABill = makeSyntheticBill({
    id: 'BILL-CLIENT-A',
    clientId: 'client-alpha',
    fieldEvidence: {
      shopName: {
        sourceLayer: 'pdf_text_layer',
        pageNumber: 1,
        evidenceSnippet: 'Alpha Workspace Vendor',
        confidenceSource: 'unavailable',
        isCalibrated: false,
        evidenceVerification: 'exact_text_match',
        userEdited: false,
      },
    },
  });
  const clientBBill = makeSyntheticBill({
    id: 'BILL-CLIENT-B',
    clientId: 'client-beta',
    fieldEvidence: {
      shopName: {
        sourceLayer: 'gemini_vision',
        pageNumber: 1,
        evidenceSnippet: 'Beta Workspace Vendor',
        confidenceValue: 82,
        confidenceSource: 'model_reported',
        isCalibrated: false,
        evidenceVerification: 'model_supplied_unverified',
        userEdited: false,
      },
    },
  });

  const alphaBills = filterBillsByClientWorkspace([clientABill, clientBBill], 'client-alpha');
  const betaBills = filterBillsByClientWorkspace([clientABill, clientBBill], 'client-beta');

  assert.equal(alphaBills.length, 1);
  assert.equal(alphaBills[0].fieldEvidence?.shopName.evidenceSnippet, 'Alpha Workspace Vendor');
  assert.equal(betaBills.length, 1);
  assert.equal(betaBills[0].fieldEvidence?.shopName.evidenceSnippet, 'Beta Workspace Vendor');
});

// 10. Existing GST validation, Maker-Checker safety, and accounting exports stay intact
test('10. GST validation flags genuine low-confidence fields, never lets high confidence override GST/math errors, and keeps exports clean', () => {
  // A) Genuine low-confidence field triggers review warning
  const lowFieldEvidence: FieldEvidenceMap = {
    sellerGstin: {
      sourceLayer: 'tesseract_ocr',
      pageNumber: 1,
      evidenceSnippet: 'GSTIN: 27AAAAA0000A1Z5',
      confidenceValue: 61.5,
      confidenceSource: 'tesseract_reported',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    },
    grandTotal: {
      sourceLayer: 'fallback_parser',
      evidenceSnippet: 'Grand Total: 1180.00',
      confidenceSource: 'unavailable',
      isCalibrated: false,
      evidenceVerification: 'exact_text_match',
      userEdited: false,
    },
  };
  assert.equal(getLowConfidenceEvidenceFields(lowFieldEvidence, FIELD_LOW_CONFIDENCE_THRESHOLD).length, 1);

  const reviewAudit = auditBillDraftOrRecord(
    {
      shopName: 'Synthetic Supply Corp',
      sellerGstin: '27AAAAA0000A1Z5',
      buyerGstin: '27BBBBB1111B1Z2',
      invoiceNumber: 'SYN-EV-2026-01',
      billDate: '2026-04-18',
      subtotal: 1000,
      taxAmount: 180,
      discountAmount: 0,
      grandTotal: 1180,
      confidence: 95,
      fieldEvidence: lowFieldEvidence,
    },
    []
  );
  assert.equal(reviewAudit.status, 'NEEDS_REVIEW');
  assert.equal(reviewAudit.lowConfidenceFields.length, 1);
  assert.ok(reviewAudit.flags.some((f) => f.label.includes('Low Field Score')));

  // B) High model-reported confidence (99/100) MUST NEVER override GSTIN format error or math mismatch
  const highConfBrokenAudit = auditBillDraftOrRecord(
    {
      shopName: 'Synthetic Supply Corp',
      sellerGstin: 'INVALID-GSTIN',
      buyerGstin: '',
      invoiceNumber: 'SYN-EV-2026-02',
      billDate: '2026-04-18',
      subtotal: 1000,
      taxAmount: 180,
      discountAmount: 0,
      grandTotal: 1999, // Wrong total!
      confidence: 99,
      fieldEvidence: {
        sellerGstin: {
          sourceLayer: 'gemini_vision',
          evidenceSnippet: 'GSTIN: INVALID-GSTIN',
          confidenceValue: 99,
          confidenceSource: 'model_reported',
          isCalibrated: false,
          evidenceVerification: 'model_supplied_unverified',
          userEdited: false,
        },
      },
    },
    []
  );
  assert.equal(highConfBrokenAudit.status, 'EXCEPTION');
  assert.equal(highConfBrokenAudit.isTaxMathConsistent, false);
  assert.ok(highConfBrokenAudit.flags.some((f) => f.severity === 'error' && f.label.includes('GSTIN')));
  assert.ok(highConfBrokenAudit.flags.some((f) => f.severity === 'warning' && f.label.includes('Tax Math Variance')));

  // C) Exports use final reviewed values & strip provenance metadata from accounting JSON / TallyPrime XML
  const reviewedBill = makeSyntheticBill({
    approvalStatus: 'Approved',
    needsReview: false,
    fieldEvidence: lowFieldEvidence,
  });

  const tallyValidation = validateBillsForTallyExport([reviewedBill], DEFAULT_TALLY_SETTINGS);
  assert.equal(tallyValidation.validBills.length, 1);
  assert.equal(tallyValidation.blockedIssues.length, 0);

  const tallyXml = generateTallyPrimeXml([reviewedBill], DEFAULT_TALLY_SETTINGS);
  assert.match(tallyXml, /SYN-EV-2026-01/);
  assert.match(tallyXml, /Synthetic Supply Corp/);
  assert.equal(tallyXml.includes('fieldEvidence'), false);
  assert.equal(tallyXml.includes('model_reported'), false);
  assert.equal(tallyXml.includes('tesseract_reported'), false);

  const sanitizedForJsonExport = stripFieldEvidenceForAccountingExport(reviewedBill);
  assert.equal(sanitizedForJsonExport.invoiceNumber, 'SYN-EV-2026-01');
  assert.equal(Object.prototype.hasOwnProperty.call(sanitizedForJsonExport, 'fieldEvidence'), false);
});

// 11. Zero-Confidence Manual Save & Review-Routing Regression Matrix (9 cases + Maker-Checker + boundary gate)
test('11. Manual save and review routing handle confidence 0, undefined, null, invalid, 74, 79, 84, 85, and 100 without turning 0 or missing into 100', () => {
  const makeCleanAuditForConfidence = (rawConf: unknown) =>
    auditBillDraftOrRecord(
      {
        shopName: 'Synthetic Supply Corp',
        sellerGstin: '27AAAAA0000A1Z5',
        buyerGstin: '27BBBBB1111B1Z2',
        invoiceNumber: 'SYN-CONF-2026-01',
        billDate: '2026-04-18',
        subtotal: 1000,
        cgstAmount: 90,
        sgstAmount: 90,
        igstAmount: 0,
        taxAmount: 180,
        discountAmount: 0,
        grandTotal: 1180,
        confidence: rawConf as number,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        items: SAMPLE_ITEMS,
      },
      []
    );

  // Case 1: confidence 0 -> never becomes 100, requires review, routes to Pending Review
  const audit0 = makeCleanAuditForConfidence(0);
  const route0 = evaluateBillSaveReviewRouting({
    rawConfidence: 0,
    auditStatus: audit0.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(route0.normalizedConfidence, 0);
  assert.notEqual(route0.normalizedConfidence, 100);
  assert.equal(route0.confidenceAvailable, false);
  assert.equal(route0.confidencePassedReviewGate, false);
  assert.equal(route0.autoNeedsReview, true);
  assert.equal(route0.initialApproval, 'Pending Review');

  // Case 2: confidence undefined -> never becomes 100, requires review, routes to Pending Review
  const auditUndefined = makeCleanAuditForConfidence(undefined);
  const routeUndefined = evaluateBillSaveReviewRouting({
    rawConfidence: undefined,
    auditStatus: auditUndefined.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(routeUndefined.normalizedConfidence, 0);
  assert.notEqual(routeUndefined.normalizedConfidence, 100);
  assert.equal(routeUndefined.confidenceAvailable, false);
  assert.equal(routeUndefined.confidencePassedReviewGate, false);
  assert.equal(routeUndefined.autoNeedsReview, true);
  assert.equal(routeUndefined.initialApproval, 'Pending Review');

  // Case 3: confidence null -> never becomes 100, requires review, routes to Pending Review
  const auditNull = makeCleanAuditForConfidence(null);
  const routeNull = evaluateBillSaveReviewRouting({
    rawConfidence: null,
    auditStatus: auditNull.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(routeNull.normalizedConfidence, 0);
  assert.notEqual(routeNull.normalizedConfidence, 100);
  assert.equal(routeNull.confidenceAvailable, false);
  assert.equal(routeNull.confidencePassedReviewGate, false);
  assert.equal(routeNull.autoNeedsReview, true);
  assert.equal(routeNull.initialApproval, 'Pending Review');

  // Case 4: invalid numeric confidence (NaN, non-numeric string, negative, > 100, Infinity)
  for (const invalidVal of [Number.NaN, 'not-a-number', -10, 150, Number.POSITIVE_INFINITY]) {
    const auditInvalid = makeCleanAuditForConfidence(invalidVal);
    const routeInvalid = evaluateBillSaveReviewRouting({
      rawConfidence: invalidVal,
      auditStatus: auditInvalid.status,
      firmRole: 'Owner/CA',
    });
    assert.strictEqual(routeInvalid.normalizedConfidence, 0);
    assert.equal(routeInvalid.confidenceAvailable, false);
    assert.equal(routeInvalid.confidencePassedReviewGate, false);
    assert.equal(routeInvalid.autoNeedsReview, true);
    assert.equal(routeInvalid.initialApproval, 'Pending Review');
  }

  // Case 5: confidence 74 (< 75 and < 80 and < 85) -> low global confidence warning + Pending Review
  const audit74 = makeCleanAuditForConfidence(74);
  assert.equal(audit74.isLowConfidence, true);
  assert.equal(audit74.status, 'NEEDS_REVIEW');
  const route74 = evaluateBillSaveReviewRouting({
    rawConfidence: 74,
    auditStatus: audit74.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(route74.normalizedConfidence, 74);
  assert.equal(route74.confidenceAvailable, true);
  assert.equal(route74.confidencePassedReviewGate, false);
  assert.equal(route74.autoNeedsReview, true);
  assert.equal(route74.initialApproval, 'Pending Review');

  // Case 6: confidence 79 (< 80 and < 85) -> low global confidence warning + Pending Review
  const audit79 = makeCleanAuditForConfidence(79);
  assert.equal(audit79.isLowConfidence, true);
  assert.equal(audit79.status, 'NEEDS_REVIEW');
  const route79 = evaluateBillSaveReviewRouting({
    rawConfidence: 79,
    auditStatus: audit79.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(route79.normalizedConfidence, 79);
  assert.equal(route79.confidenceAvailable, true);
  assert.equal(route79.confidencePassedReviewGate, false);
  assert.equal(route79.autoNeedsReview, true);
  assert.equal(route79.initialApproval, 'Pending Review');

  // Case 7: confidence 84 (>= 80 so no <80 audit flag, but < 85 review gate) -> autoNeedsReview: true, Pending Review
  const audit84 = makeCleanAuditForConfidence(84);
  assert.equal(audit84.isLowConfidence, false);
  assert.equal(audit84.status, 'VERIFIED');
  const route84 = evaluateBillSaveReviewRouting({
    rawConfidence: 84,
    auditStatus: audit84.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(route84.normalizedConfidence, 84);
  assert.equal(route84.confidenceAvailable, true);
  assert.equal(route84.confidencePassedReviewGate, false);
  assert.equal(route84.autoNeedsReview, true);
  assert.equal(route84.initialApproval, 'Pending Review');

  // Case 8: confidence 85 (>= 85 threshold) -> passes confidence gate when audit is VERIFIED
  const audit85 = makeCleanAuditForConfidence(85);
  assert.equal(audit85.isLowConfidence, false);
  assert.equal(audit85.status, 'VERIFIED');
  const route85Owner = evaluateBillSaveReviewRouting({
    rawConfidence: 85,
    auditStatus: audit85.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(route85Owner.normalizedConfidence, 85);
  assert.equal(route85Owner.confidenceAvailable, true);
  assert.equal(route85Owner.confidencePassedReviewGate, true);
  assert.equal(route85Owner.autoNeedsReview, false);
  assert.equal(route85Owner.initialApproval, 'Approved');

  // Preserve Maker-Checker: Staff role always routes to Pending Review even at confidence 85
  const route85Staff = evaluateBillSaveReviewRouting({
    rawConfidence: 85,
    auditStatus: audit85.status,
    firmRole: 'Staff',
  });
  assert.equal(route85Staff.autoNeedsReview, false);
  assert.equal(route85Staff.initialApproval, 'Pending Review');

  // Preserve boundary-analysis & auditCheck fail-closed conditions at confidence 85
  const route85BoundaryReview = evaluateBillSaveReviewRouting({
    rawConfidence: 85,
    auditStatus: 'VERIFIED',
    firmRole: 'Owner/CA',
    boundaryRequiresManualReview: true,
  });
  assert.equal(route85BoundaryReview.autoNeedsReview, true);
  assert.equal(route85BoundaryReview.initialApproval, 'Pending Review');

  // Case 9: confidence 100 -> passes confidence gate when audit is VERIFIED; respects Staff & audit exceptions
  const audit100 = makeCleanAuditForConfidence(100);
  assert.equal(audit100.isLowConfidence, false);
  assert.equal(audit100.status, 'VERIFIED');
  const route100Owner = evaluateBillSaveReviewRouting({
    rawConfidence: 100,
    auditStatus: audit100.status,
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(route100Owner.normalizedConfidence, 100);
  assert.equal(route100Owner.confidenceAvailable, true);
  assert.equal(route100Owner.confidencePassedReviewGate, true);
  assert.equal(route100Owner.autoNeedsReview, false);
  assert.equal(route100Owner.initialApproval, 'Approved');

  const route100AuditWarning = evaluateBillSaveReviewRouting({
    rawConfidence: 100,
    auditStatus: 'NEEDS_REVIEW',
    firmRole: 'Owner/CA',
  });
  assert.equal(route100AuditWarning.autoNeedsReview, true);
  assert.equal(route100AuditWarning.initialApproval, 'Pending Review');
});

// 12. Remove Fabricated Gemini Confidence Default (single-page and multi-page)
test('12. Gemini extraction confidence normalization never defaults missing, null, zero, non-numeric, or out-of-range scores to 92 or 100 across single-page and multi-page processing', () => {
  // Single-page Gemini payload normalization checks
  const missingPayload = normalizeGeminiExtractionConfidence({ shopName: 'Vendor A' });
  assert.ok(missingPayload);
  assert.strictEqual(missingPayload.confidence, 0);
  assert.notEqual(missingPayload.confidence, 92);
  assert.equal(missingPayload.confidenceSource, 'unavailable');

  const nullPayload = normalizeGeminiExtractionConfidence({ shopName: 'Vendor A', confidence: null });
  assert.ok(nullPayload);
  assert.strictEqual(nullPayload.confidence, 0);
  assert.equal(nullPayload.confidenceSource, 'unavailable');

  const zeroPayload = normalizeGeminiExtractionConfidence({ shopName: 'Vendor A', confidence: 0 });
  assert.ok(zeroPayload);
  assert.strictEqual(zeroPayload.confidence, 0);
  assert.equal(zeroPayload.confidenceSource, 'unavailable');
  assert.strictEqual(parseSuppliedConfidenceScore(0), 0);

  const nonNumericPayload = normalizeGeminiExtractionConfidence({
    shopName: 'Vendor A',
    confidence: 'high',
  });
  assert.ok(nonNumericPayload);
  assert.strictEqual(nonNumericPayload.confidence, 0);
  assert.equal(nonNumericPayload.confidenceSource, 'unavailable');

  const validPayload = normalizeGeminiExtractionConfidence({
    shopName: 'Vendor A',
    confidence: 88.4,
  });
  assert.ok(validPayload);
  assert.strictEqual(validPayload.confidence, 88.4);
  assert.equal(validPayload.confidenceSource, 'model_reported');

  for (const outOfRange of [-1, -25, 100.5, 150, 999]) {
    const oorPayload = normalizeGeminiExtractionConfidence({
      shopName: 'Vendor A',
      confidence: outOfRange,
    });
    assert.ok(oorPayload);
    assert.strictEqual(oorPayload.confidence, 0);
    assert.notEqual(oorPayload.confidence, 100);
    assert.notEqual(oorPayload.confidence, 92);
    assert.equal(oorPayload.confidenceSource, 'unavailable');
    assert.strictEqual(normalizeGlobalConfidenceScore(outOfRange), 0);
  }

  // Multi-page processing checks via mergeOrderedPageAiData
  const makeAiPage = (pageNumber: number, aiData: Record<string, unknown>): ProcessedPageOutput => ({
    pageNumber,
    state: {
      pageNumber,
      status: 'Completed',
      source: 'gemini_vision',
      attemptCount: 1,
      retryCount: 0,
      latencyMs: 12,
      requestPayloadBytes: 256,
      extractedCharCount: 24,
    },
    text: `Page ${pageNumber} text`,
    aiData,
  });

  // Multi-page: all pages missing / null / non-numeric / out-of-range -> merged confidence is 0 (never 92 or 100)
  const mergedUnavailable = mergeOrderedPageAiData(
    [
      makeAiPage(1, { shopName: 'Multi Vendor' }),
      makeAiPage(2, { confidence: null }),
      makeAiPage(3, { confidence: 'N/A' }),
      makeAiPage(4, { confidence: 145 }),
    ],
    'Page 1..4'
  );
  assert.ok(mergedUnavailable);
  assert.strictEqual(mergedUnavailable.confidence, 0);

  // Multi-page: Page 1 has valid 90, Page 2 has explicit 0 -> zero is preserved in average (45.0, not 90)
  const mergedWithZeroPage = mergeOrderedPageAiData(
    [
      makeAiPage(1, { shopName: 'Multi Vendor', confidence: 90 }),
      makeAiPage(2, { confidence: 0 }),
    ],
    'Page 1..2'
  );
  assert.ok(mergedWithZeroPage);
  assert.strictEqual(mergedWithZeroPage.confidence, 45);

  // Multi-page: Page 1 has 92, Page 2 has 84 -> average is 88.0
  const mergedValidPages = mergeOrderedPageAiData(
    [
      makeAiPage(1, { shopName: 'Multi Vendor', confidence: 92 }),
      makeAiPage(2, { confidence: 84 }),
    ],
    'Page 1..2'
  );
  assert.ok(mergedValidPages);
  assert.strictEqual(mergedValidPages.confidence, 88);
});

// 13. Excel Import Confidence Semantics
test('13. Excel-imported records receive unavailable OCR confidence (0 + confidenceSource unavailable) without changing imported values, arithmetic, or exports', () => {
  const importedBill = buildImportedExcelBillRecord({
    id: 'XLSX-TEST-001',
    clientId: DEFAULT_CLIENT_ID,
    fileName: 'Purchase_Register_April.xlsx',
    shopName: 'Synthetic Spreadsheet Supplier',
    sellerGstin: '27AAAAA0000A1Z5',
    invoiceNumber: 'IMP-2026-001',
    billDate: '2026-04-19',
    totalVal: 4500,
    items: SAMPLE_ITEMS,
    rawRow: {
      'Bill Date': '2026-04-19',
      'Invoice No': 'IMP-2026-001',
      'Shop Name': 'Synthetic Spreadsheet Supplier',
      GSTIN: '27AAAAA0000A1Z5',
      'Total Cost': 4500,
    },
    createdAt: '2026-04-19 11:00',
  });

  // Never fabricated as 100 or 92
  assert.strictEqual(importedBill.confidence, 0);
  assert.notEqual(importedBill.confidence, 100);
  assert.equal(importedBill.voucherType, 'Imported Bill');
  assert.equal(importedBill.paymentMode, 'Excel');
  assert.equal(importedBill.subtotal, 4500);
  assert.equal(importedBill.grandTotal, 4500);
  assert.equal(importedBill.items.length, 1);

  const importedEvidence: FieldEvidenceMap | undefined = importedBill.fieldEvidence;
  assert.ok(importedEvidence);
  for (const key of [
    'shopName',
    'sellerGstin',
    'invoiceNumber',
    'billDate',
    'voucherType',
    'paymentMode',
    'subtotal',
    'grandTotal',
    'items[0]',
  ]) {
    const rec: FieldEvidenceRecord | undefined = importedEvidence[key];
    assert.ok(rec, `Expected fieldEvidence for "${key}" on Excel import`);
    assert.equal(rec.confidenceSource, 'unavailable');
    assert.strictEqual(rec.confidenceValue, undefined);
    assert.strictEqual(rec.isCalibrated, false);
    assert.equal(rec.evidenceVerification, 'unavailable');
    assert.equal(formatConfidenceLabel(rec), 'Confidence unavailable');
  }

  // Review routing treats unavailable Excel OCR confidence as requiring review (never silently passing >=85 gate)
  const routing = evaluateBillSaveReviewRouting({
    rawConfidence: importedBill.confidence,
    auditStatus: 'VERIFIED',
    firmRole: 'Owner/CA',
  });
  assert.strictEqual(routing.normalizedConfidence, 0);
  assert.equal(routing.confidenceAvailable, false);
  assert.equal(routing.autoNeedsReview, true);
  assert.equal(routing.initialApproval, 'Pending Review');
});

// 14. Restore Global Confidence When Reopening a Saved Invoice
test('14. Reopening saved invoices restores each invoice global confidence (including 0 and unavailable) without retaining previous invoice confidence and preserves manual-edit provenance', () => {
  const editedEvidence = recordManualFieldEdit({
    currentEvidence: {
      invoiceNumber: {
        sourceLayer: 'gemini_vision',
        pageNumber: 1,
        evidenceSnippet: 'Invoice No: SYN-RAW-01',
        confidenceValue: 91,
        confidenceSource: 'model_reported',
        isCalibrated: false,
        evidenceVerification: 'model_supplied_unverified',
        userEdited: false,
      },
    },
    fieldKey: 'invoiceNumber',
    previousValue: 'SYN-RAW-01',
    nextValue: 'SYN-CORRECTED-01',
    editedAt: '2026-04-19T12:00:00',
  });

  const billHigh = makeSyntheticBill({
    id: 'BILL-REOPEN-HIGH',
    invoiceNumber: 'SYN-CORRECTED-01',
    confidence: 95.5,
    fieldEvidence: editedEvidence,
  });

  const billLow = makeSyntheticBill({
    id: 'BILL-REOPEN-LOW',
    invoiceNumber: 'SYN-LOW-02',
    confidence: 68.4,
  });

  const billZero = makeSyntheticBill({
    id: 'BILL-REOPEN-ZERO',
    invoiceNumber: 'SYN-ZERO-03',
    confidence: 0,
  });

  const billInvalid = makeSyntheticBill({
    id: 'BILL-REOPEN-INVALID',
    invoiceNumber: 'SYN-INVALID-04',
    confidence: undefined as unknown as number,
  });

  // 1. Open high-confidence invoice with manual edit history
  const stateHigh = buildReopenedBillEditorState(billHigh);
  assert.strictEqual(stateHigh.confidenceScore, 95.5);
  assert.equal(stateHigh.activeAutoSavedBillId, 'BILL-REOPEN-HIGH');
  assert.equal(stateHigh.fieldEvidence.invoiceNumber.userEdited, true);
  assert.equal(stateHigh.fieldEvidence.invoiceNumber.originalExtractedValue, 'SYN-RAW-01');
  assert.equal(stateHigh.fieldEvidence.invoiceNumber.originalSourceLayer, 'gemini_vision');
  assert.equal(stateHigh.fieldEvidence.invoiceNumber.confidenceValue, 91);

  // 2. Switch to low-confidence invoice -> must update to 68.4, never retaining 95.5
  const stateLow = buildReopenedBillEditorState(billLow);
  assert.strictEqual(stateLow.confidenceScore, 68.4);
  assert.equal(stateLow.activeAutoSavedBillId, 'BILL-REOPEN-LOW');

  // 3. Switch to zero-confidence invoice -> must update to 0, never retaining 68.4 or turning into 100
  const stateZero = buildReopenedBillEditorState(billZero);
  assert.strictEqual(stateZero.confidenceScore, 0);
  assert.notEqual(stateZero.confidenceScore, 100);
  assert.equal(stateZero.activeAutoSavedBillId, 'BILL-REOPEN-ZERO');

  // 4. Switch to invoice with missing/unavailable confidence -> must become 0, never retaining previous score or 100
  const stateInvalid = buildReopenedBillEditorState(billInvalid);
  assert.strictEqual(stateInvalid.confidenceScore, 0);
  assert.notEqual(stateInvalid.confidenceScore, 100);

  // 5. Verify Firestore codec round-trip preserves confidence: 0 (never turning 0 or missing into 100)
  const firestoreZero = buildFirestoreBillRecordPayload(
    'uid_test_01',
    DEFAULT_CLIENT_ID,
    billZero,
    'MOCK_TS'
  );
  assert.strictEqual(firestoreZero.payload.confidence, 0);
  const hydratedZero = parseFirestoreBillDocument(
    firestoreZero.billId,
    firestoreZero.payload as unknown as Record<string, unknown>
  );
  assert.strictEqual(hydratedZero.confidence, 0);
});

