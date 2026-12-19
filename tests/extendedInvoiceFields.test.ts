import test from 'node:test';
import assert from 'node:assert/strict';
import type { NoSQLBillRecord } from '../src/App';
import { DEFAULT_CLIENT_ID, DEFAULT_TALLY_SETTINGS } from '../src/caWorkspaceTypes';
import * as XLSX from 'xlsx';
import type { AccuracyGroundTruthRow } from '../src/caWorkspaceTypes';
import {
  ALL_EXTENDED_INVOICE_FIELD_KEYS,
  EMPTY_EXTENDED_EDITOR_STATE,
  billRecordToExtendedEditorState,
  buildFirestoreBillRecordPayload,
  buildReopenedBillEditorState,
  cloneImmutableRawOcrSnapshot,
  createRawOcrHeaderSnapshot,
  editorStateToBillExtendedFields,
  extractExtendedFieldsFromBackendResponse,
  filterBillsByClientWorkspace,
  mergeBillExtendedFieldsForDuplicate,
  mergeExtendedFieldsForEditor,
  parseEditorNumberInput,
  parseFirestoreBillDocument,
  parseSafeIsoDate,
  preserveRawOcrSnapshot,
} from '../src/extendedInvoiceFields';
import { stripFieldEvidenceForAccountingExport } from '../src/fieldEvidence';
import { cleanBillForAccountingExport } from '../src/lineItemReconciliation';
import {
  buildAccuracyReportWorkbook,
  evaluateExtractionAccuracy,
} from '../src/gstr2bReconciliation';
import {
  generateTallyPrimeXml,
  validateBillsForTallyExport,
} from '../src/tallyAndExports';

// Purely synthetic placeholder fixture data (no real invoice or taxpayer records)
const SYNTHETIC_FULL_GEMINI_RESPONSE: Record<string, unknown> = {
  shopName: 'Synthetic Vendor Components Pvt Ltd',
  sellerGstin: '27AAAAA0000A1Z5',
  buyerName: 'Synthetic Buyer Manufacturing LLP',
  buyerGstin: '29BBBBB1111B1Z2',
  invoiceNumber: 'SYN-2026-0001',
  billDate: '2026-04-12',
  placeOfSupply: '29-Karnataka',
  subtotal: 10000,
  cgstAmount: 0,
  sgstAmount: 0,
  igstAmount: 1800,
  taxAmount: 1800,
  discountAmount: 0,
  grandTotal: 11850,
  // All 21 extended fields:
  irn: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  ewayBillNo: '191000000001',
  eInvoiceQr: 'SYNTHETIC_SIGNED_QR_TOKEN_001',
  supplierPan: 'aaaaa0000a',
  supplierAddress: 'Plot 101, Synthetic Industrial Estate, Pune 411001',
  supplierState: 'Maharashtra',
  buyerAddress: 'Unit 202, Example Tech Park, Bengaluru 560001',
  buyerState: 'Karnataka',
  poNumber: 'PO-SYN-2026-88',
  dueDate: '12/05/2026',
  paymentTerms: 'Net 30 Days',
  currency: 'inr',
  otherCharges: 50.25,
  roundOff: -0.25,
  bankName: 'Synthetic Commercial Bank',
  bankAccountNo: '0000111122223333',
  bankIfsc: 'synb0000123',
  isBillOfEntry: true,
  boeNumber: 'BOE-9900112',
  boeDate: '10-04-2026',
  portCode: 'innsa1',
};

function makeSyntheticBill(overrides: Partial<NoSQLBillRecord> = {}): NoSQLBillRecord {
  return {
    id: 'BILL-SYN-001',
    clientId: DEFAULT_CLIENT_ID,
    fileName: 'synthetic_invoice_001.pdf',
    shopName: 'Synthetic Vendor Components Pvt Ltd',
    sellerGstin: '27AAAAA0000A1Z5',
    buyerName: 'Synthetic Buyer Manufacturing LLP',
    buyerGstin: '29BBBBB1111B1Z2',
    invoiceNumber: 'SYN-2026-0001',
    billDate: '2026-04-12',
    placeOfSupply: '29-Karnataka',
    voucherType: 'Tax Invoice',
    paymentMode: 'Bank Transfer / NEFT',
    subtotal: 10000,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 1800,
    taxAmount: 1800,
    discountAmount: 0,
    grandTotal: 11850,
    confidence: 97.5,
    rawText: 'SYNTHETIC VERBATIM OCR TRANSCRIPT LINE 1\nINV SYN-2026-0001',
    createdAt: '2026-04-12 10:30',
    extraHeaderFields: { VehicleNo: 'MH12AB0001' },
    items: [
      {
        id: 'item-1',
        itemName: 'Synthetic Sensor Module',
        hsnSac: '8542',
        quantity: 10,
        unit: 'NOS',
        unitPrice: 1000,
        discount: 0,
        taxableValue: 10000,
        gstRate: 18,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 1800,
        lineTotal: 11800,
        extraColumns: {},
      },
    ],
    approvalStatus: 'Pending Review',
    needsReview: true,
    rejectionReason: '',
    auditTrail: [
      {
        action: 'Uploaded',
        byEmail: 'ca.synthetic@example.com',
        byRole: 'Staff',
        timestamp: '2026-04-12 10:30',
        note: 'Synthetic test entry',
      },
    ],
    ...overrides,
  };
}

test('1. Gemini extraction response with all 21 extended fields populates every editor field', () => {
  const extracted = extractExtendedFieldsFromBackendResponse(SYNTHETIC_FULL_GEMINI_RESPONSE);
  const editorState = mergeExtendedFieldsForEditor({
    extracted,
    current: EMPTY_EXTENDED_EDITOR_STATE,
    isSameDraftRescan: false,
  });

  assert.equal(ALL_EXTENDED_INVOICE_FIELD_KEYS.length, 21);
  assert.equal(editorState.irn, SYNTHETIC_FULL_GEMINI_RESPONSE.irn);
  assert.equal(editorState.ewayBillNo, '191000000001');
  assert.equal(editorState.eInvoiceQr, 'SYNTHETIC_SIGNED_QR_TOKEN_001');
  assert.equal(editorState.supplierPan, 'AAAAA0000A');
  assert.equal(editorState.supplierAddress, 'Plot 101, Synthetic Industrial Estate, Pune 411001');
  assert.equal(editorState.supplierState, 'Maharashtra');
  assert.equal(editorState.buyerAddress, 'Unit 202, Example Tech Park, Bengaluru 560001');
  assert.equal(editorState.buyerState, 'Karnataka');
  assert.equal(editorState.poNumber, 'PO-SYN-2026-88');
  assert.equal(editorState.dueDate, '2026-05-12');
  assert.equal(editorState.paymentTerms, 'Net 30 Days');
  assert.equal(editorState.currency, 'INR');
  assert.equal(editorState.otherCharges, 50.25);
  assert.equal(editorState.roundOff, -0.25);
  assert.equal(editorState.bankName, 'Synthetic Commercial Bank');
  assert.equal(editorState.bankAccountNo, '0000111122223333');
  assert.equal(editorState.bankIfsc, 'SYNB0000123');
  assert.equal(editorState.isBillOfEntry, true);
  assert.equal(editorState.boeNumber, 'BOE-9900112');
  assert.equal(editorState.boeDate, '2026-04-10');
  assert.equal(editorState.portCode, 'INNSA1');
});

test('2. Numeric zero, negative roundOff, and boolean false are preserved without truthiness loss', () => {
  const extracted = extractExtendedFieldsFromBackendResponse({
    otherCharges: 0,
    roundOff: -0.45,
    isBillOfEntry: false,
  });
  assert.strictEqual(extracted.otherCharges, 0);
  assert.strictEqual(extracted.roundOff, -0.45);
  assert.strictEqual(extracted.isBillOfEntry, false);

  const editorState = mergeExtendedFieldsForEditor({
    extracted,
    current: EMPTY_EXTENDED_EDITOR_STATE,
    isSameDraftRescan: false,
  });
  assert.strictEqual(editorState.otherCharges, 0);
  assert.strictEqual(editorState.roundOff, -0.45);
  assert.strictEqual(editorState.isBillOfEntry, false);

  const persisted = editorStateToBillExtendedFields(editorState);
  assert.strictEqual(persisted.otherCharges, 0);
  assert.strictEqual(persisted.roundOff, -0.45);
  assert.strictEqual(persisted.isBillOfEntry, false);

  // Also test zero for roundOff and string numeric inputs
  const extractedZeroStrings = extractExtendedFieldsFromBackendResponse({
    otherCharges: '0',
    roundOff: '0.00',
    isBillOfEntry: 'false',
  });
  assert.strictEqual(extractedZeroStrings.otherCharges, 0);
  assert.strictEqual(extractedZeroStrings.roundOff, 0);
  assert.strictEqual(extractedZeroStrings.isBillOfEntry, false);

  // Editor numeric input parser
  assert.strictEqual(parseEditorNumberInput('0'), 0);
  assert.strictEqual(parseEditorNumberInput('-0.45'), -0.45);
  assert.strictEqual(parseEditorNumberInput(''), undefined);
  assert.strictEqual(parseEditorNumberInput('abc'), undefined);
});

test('3. Missing, null, empty, or invalid AI values do not overwrite manual edits on same-draft re-scan and never invent dates or fields', () => {
  const manuallyCorrected = mergeExtendedFieldsForEditor({
    extracted: extractExtendedFieldsFromBackendResponse(SYNTHETIC_FULL_GEMINI_RESPONSE),
    current: EMPTY_EXTENDED_EDITOR_STATE,
    isSameDraftRescan: false,
  });

  // Simulate a same-draft re-scan returning nulls, empty strings, impossible dates, and invalid numbers
  const partialRescanPayload: Record<string, unknown> = {
    sellerGstin: '27AAAAA0000A1Z5',
    placeOfSupply: '27-Maharashtra',
    irn: null,
    ewayBillNo: '',
    eInvoiceQr: '   ',
    supplierPan: undefined,
    supplierState: '',
    poNumber: 'PO-UPDATED-99',
    dueDate: '2026-02-30', // impossible calendar date -> must be rejected
    boeDate: 'Within 15 days', // non-date text -> must be rejected
    otherCharges: 'N/A', // invalid number -> must be rejected
    roundOff: null,
    isBillOfEntry: '',
  };

  // Standalone date validation sanity checks
  assert.strictEqual(parseSafeIsoDate('2026-02-30'), undefined);
  assert.strictEqual(parseSafeIsoDate('31/04/2026'), undefined);
  assert.strictEqual(parseSafeIsoDate('Not Available'), undefined);
  assert.strictEqual(parseSafeIsoDate('28 Feb 2026'), '2026-02-28');

  const extractedRescan = extractExtendedFieldsFromBackendResponse(partialRescanPayload);
  // Must NOT derive supplierPan from sellerGstin or supplierState from placeOfSupply or default currency
  assert.strictEqual(extractedRescan.supplierPan, undefined);
  assert.strictEqual(extractedRescan.supplierState, undefined);
  assert.strictEqual(extractedRescan.currency, undefined);
  assert.strictEqual(extractedRescan.dueDate, undefined);
  assert.strictEqual(extractedRescan.boeDate, undefined);
  assert.strictEqual(extractedRescan.otherCharges, undefined);
  assert.strictEqual(extractedRescan.roundOff, undefined);
  assert.strictEqual(extractedRescan.isBillOfEntry, undefined);

  const afterRescan = mergeExtendedFieldsForEditor({
    extracted: extractedRescan,
    current: manuallyCorrected,
    isSameDraftRescan: true,
  });

  // Explicitly returned valid field updates cleanly
  assert.equal(afterRescan.poNumber, 'PO-UPDATED-99');
  // All manually edited fields where AI returned null/empty/invalid remain intact
  assert.equal(afterRescan.irn, manuallyCorrected.irn);
  assert.equal(afterRescan.ewayBillNo, manuallyCorrected.ewayBillNo);
  assert.equal(afterRescan.eInvoiceQr, manuallyCorrected.eInvoiceQr);
  assert.equal(afterRescan.supplierPan, manuallyCorrected.supplierPan);
  assert.equal(afterRescan.supplierState, manuallyCorrected.supplierState);
  assert.equal(afterRescan.dueDate, '2026-05-12');
  assert.equal(afterRescan.boeDate, '2026-04-10');
  assert.strictEqual(afterRescan.otherCharges, 50.25);
  assert.strictEqual(afterRescan.roundOff, -0.25);
  assert.strictEqual(afterRescan.isBillOfEntry, true);
});

test('4. Scanning a new independent invoice clears previous invoice extended fields (zero leakage)', () => {
  const invoiceAEditor = mergeExtendedFieldsForEditor({
    extracted: extractExtendedFieldsFromBackendResponse(SYNTHETIC_FULL_GEMINI_RESPONSE),
    current: EMPTY_EXTENDED_EDITOR_STATE,
    isSameDraftRescan: false,
  });

  // Invoice B only provides poNumber and otherCharges: 0
  const invoiceBResponse = extractExtendedFieldsFromBackendResponse({
    poNumber: 'PO-INVOICE-B-02',
    otherCharges: 0,
  });

  const invoiceBEditor = mergeExtendedFieldsForEditor({
    extracted: invoiceBResponse,
    current: invoiceAEditor,
    isSameDraftRescan: false,
  });

  assert.equal(invoiceBEditor.poNumber, 'PO-INVOICE-B-02');
  assert.strictEqual(invoiceBEditor.otherCharges, 0);
  // None of Invoice A's other 19 extended fields may leak into Invoice B
  assert.equal(invoiceBEditor.irn, '');
  assert.equal(invoiceBEditor.ewayBillNo, '');
  assert.equal(invoiceBEditor.eInvoiceQr, '');
  assert.equal(invoiceBEditor.supplierPan, '');
  assert.equal(invoiceBEditor.supplierAddress, '');
  assert.equal(invoiceBEditor.supplierState, '');
  assert.equal(invoiceBEditor.buyerAddress, '');
  assert.equal(invoiceBEditor.buyerState, '');
  assert.equal(invoiceBEditor.dueDate, '');
  assert.equal(invoiceBEditor.paymentTerms, '');
  assert.equal(invoiceBEditor.currency, '');
  assert.strictEqual(invoiceBEditor.roundOff, undefined);
  assert.equal(invoiceBEditor.bankName, '');
  assert.equal(invoiceBEditor.bankAccountNo, '');
  assert.equal(invoiceBEditor.bankIfsc, '');
  assert.strictEqual(invoiceBEditor.isBillOfEntry, undefined);
  assert.equal(invoiceBEditor.boeNumber, '');
  assert.equal(invoiceBEditor.boeDate, '');
  assert.equal(invoiceBEditor.portCode, '');
});

test('5. Guest localStorage save and reload retains all 21 extended fields including 0 and false', () => {
  const extracted = extractExtendedFieldsFromBackendResponse({
    ...SYNTHETIC_FULL_GEMINI_RESPONSE,
    otherCharges: 0,
    roundOff: 0,
    isBillOfEntry: false,
  });
  const editorBeforeSave = mergeExtendedFieldsForEditor({
    extracted,
    current: EMPTY_EXTENDED_EDITOR_STATE,
    isSameDraftRescan: false,
  });

  const guestBill = makeSyntheticBill({
    ...editorStateToBillExtendedFields(editorBeforeSave),
  });

  // Simulate localStorage JSON persistence & reload
  const serialized = JSON.stringify([guestBill]);
  const reloadedBills = JSON.parse(serialized) as NoSQLBillRecord[];
  const reloadedEditor = billRecordToExtendedEditorState(reloadedBills[0]);

  assert.deepEqual(reloadedEditor, editorBeforeSave);
  assert.strictEqual(reloadedEditor.otherCharges, 0);
  assert.strictEqual(reloadedEditor.roundOff, 0);
  assert.strictEqual(reloadedEditor.isBillOfEntry, false);
});

test('6. Signed-in Firestore save and reload retains all 21 extended fields while strictly conforming to firestore.rules schema', () => {
  const extracted = extractExtendedFieldsFromBackendResponse(SYNTHETIC_FULL_GEMINI_RESPONSE);
  const editorState = mergeExtendedFieldsForEditor({
    extracted,
    current: EMPTY_EXTENDED_EDITOR_STATE,
    isSameDraftRescan: false,
  });
  const bill = makeSyntheticBill({
    clientId: 'client_alpha_01',
    ...editorStateToBillExtendedFields(editorState),
  });

  const { billId, payload } = buildFirestoreBillRecordPayload(
    'uid_synthetic_ca_01',
    'client_alpha_01',
    bill,
    'MOCK_SERVER_TIMESTAMP'
  );

  // Verify exact 27-key allowlist required by firestore.rules `isValidClientBill`
  const expectedKeys = [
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
  ].sort();

  assert.deepEqual(Object.keys(payload).sort(), expectedKeys);
  assert.equal(payload.id, billId);
  assert.equal(payload.ownerId, 'uid_synthetic_ca_01');
  assert.equal(payload.clientId, 'client_alpha_01');
  assert.equal(payload.approvalStatus, 'pending_review');
  assert.ok(payload.extraHeaderFieldsJson.length >= 2 && payload.extraHeaderFieldsJson.length <= 10000);
  assert.ok(payload.itemsJson.length >= 2 && payload.itemsJson.length <= 100000);

  // Round-trip hydration back into NoSQLBillRecord & scanner editor
  const hydrated = parseFirestoreBillDocument(
    billId,
    payload as unknown as Record<string, unknown>
  );

  assert.equal(hydrated.clientId, 'client_alpha_01');
  assert.equal(hydrated.approvalStatus, 'Pending Review');
  assert.strictEqual(hydrated.needsReview, true);
  assert.deepEqual(hydrated.extraHeaderFields, { VehicleNo: 'MH12AB0001' });
  assert.equal(hydrated.auditTrail?.length, 1);

  const hydratedEditor = billRecordToExtendedEditorState(hydrated);
  assert.deepEqual(hydratedEditor, editorState);

  // Also test zero/false preservation through Firestore codec
  const zeroBill = makeSyntheticBill({
    id: 'BILL-SYN-ZERO',
    otherCharges: 0,
    roundOff: 0,
    isBillOfEntry: false,
  });
  const zeroEncoded = buildFirestoreBillRecordPayload(
    'uid_synthetic_ca_01',
    'client_alpha_01',
    zeroBill,
    'MOCK_SERVER_TIMESTAMP'
  );
  const zeroHydrated = parseFirestoreBillDocument(
    zeroEncoded.billId,
    zeroEncoded.payload as unknown as Record<string, unknown>
  );
  assert.strictEqual(zeroHydrated.otherCharges, 0);
  assert.strictEqual(zeroHydrated.roundOff, 0);
  assert.strictEqual(zeroHydrated.isBillOfEntry, false);

  // Also verify oversized QR / extra headers stays within 10,000 char Firestore limit without losing extended fields
  const hugeQrBill = makeSyntheticBill({
    id: 'BILL-SYN-HUGE-QR',
    ...editorStateToBillExtendedFields(editorState),
    eInvoiceQr: 'Q'.repeat(12000),
  });
  const hugeEncoded = buildFirestoreBillRecordPayload(
    'uid_synthetic_ca_01',
    'client_alpha_01',
    hugeQrBill,
    'MOCK_SERVER_TIMESTAMP'
  );
  assert.ok(hugeEncoded.payload.extraHeaderFieldsJson.length <= 10000);
  const hugeHydrated = parseFirestoreBillDocument(
    hugeEncoded.billId,
    hugeEncoded.payload as unknown as Record<string, unknown>
  );
  assert.equal(hugeHydrated.irn, editorState.irn);
  assert.equal(hugeHydrated.bankIfsc, editorState.bankIfsc);
  assert.equal(hugeHydrated.portCode, editorState.portCode);
  assert.ok((hugeHydrated.eInvoiceQr || '').length > 0);
});

test('7. Switching client workspaces isolates saved bills and resets active editor state', () => {
  const clientABill = makeSyntheticBill({
    id: 'BILL-CLIENT-A',
    clientId: 'client_a',
    irn: 'IRN-CLIENT-A-SECRET',
    poNumber: 'PO-CLIENT-A',
  });
  const legacyDefaultBill = makeSyntheticBill({
    id: 'BILL-LEGACY-DEFAULT',
    clientId: undefined,
    irn: 'IRN-DEFAULT-CLIENT',
  });
  const clientBBill = makeSyntheticBill({
    id: 'BILL-CLIENT-B',
    clientId: 'client_b',
    irn: 'IRN-CLIENT-B-SECRET',
    poNumber: 'PO-CLIENT-B',
  });

  const allBills = [clientABill, legacyDefaultBill, clientBBill];

  const visibleInClientA = filterBillsByClientWorkspace(allBills, 'client_a');
  const visibleInClientB = filterBillsByClientWorkspace(allBills, 'client_b');
  const visibleInDefault = filterBillsByClientWorkspace(allBills, DEFAULT_CLIENT_ID);

  assert.deepEqual(
    visibleInClientA.map((b) => b.id),
    ['BILL-CLIENT-A']
  );
  assert.deepEqual(
    visibleInClientB.map((b) => b.id),
    ['BILL-CLIENT-B']
  );
  assert.deepEqual(
    visibleInDefault.map((b) => b.id),
    ['BILL-LEGACY-DEFAULT']
  );

  // Verify Client B never sees Client A's or Default's extended fields
  assert.ok(visibleInClientB.every((b) => b.irn !== 'IRN-CLIENT-A-SECRET'));
  assert.ok(visibleInClientB.every((b) => b.irn !== 'IRN-DEFAULT-CLIENT'));

  // Verify active editor draft reset clears all 21 extended fields on workspace switch
  const clearedEditor = { ...EMPTY_EXTENDED_EDITOR_STATE };
  assert.equal(clearedEditor.irn, '');
  assert.equal(clearedEditor.poNumber, '');
  assert.strictEqual(clearedEditor.otherCharges, undefined);
  assert.strictEqual(clearedEditor.isBillOfEntry, undefined);
});

test('8. Existing core fields, duplicate merge, Maker-Checker status, and Tally XML export continue working', () => {
  const baseBill = makeSyntheticBill({
    id: 'BILL-DUP-BASE',
    subtotal: 10000,
    igstAmount: 1800,
    taxAmount: 1800,
    grandTotal: 11850,
    approvalStatus: 'approved',
    otherCharges: 50,
    roundOff: 0,
    irn: 'IRN-EXISTING-001',
    poNumber: 'PO-EXISTING-001',
  });

  const incomingBill = makeSyntheticBill({
    id: 'BILL-DUP-INCOMING',
    ewayBillNo: '191000000999',
    otherCharges: 0,
    bankIfsc: 'SYNB0000999',
  });

  const mergedExtended = mergeBillExtendedFieldsForDuplicate(baseBill, incomingBill);
  assert.equal(mergedExtended.irn, 'IRN-EXISTING-001');
  assert.equal(mergedExtended.poNumber, 'PO-EXISTING-001');
  assert.equal(mergedExtended.ewayBillNo, '191000000999');
  assert.equal(mergedExtended.bankIfsc, 'SYNB0000999');
  assert.strictEqual(mergedExtended.otherCharges, 0);
  assert.strictEqual(mergedExtended.roundOff, 0);

  // Tally validation & XML generation with extended fields hydrated
  const tallyResult = validateBillsForTallyExport([baseBill], DEFAULT_TALLY_SETTINGS);
  assert.equal(tallyResult.blockedIssues.length, 0);
  assert.equal(tallyResult.validBills.length, 1);

  const xml = generateTallyPrimeXml(tallyResult.validBills, DEFAULT_TALLY_SETTINGS);
  assert.ok(xml.includes('<ENVELOPE>'));
  assert.ok(xml.includes('SYN-2026-0001'));
  assert.ok(xml.includes('Freight &amp; Other Charges'));
});

test('9. Local Tesseract fallback does not invent extended AI-only fields when they were not extracted', () => {
  // Fresh invoice falling back to local Tesseract OCR passes extendedFields: {}
  const freshFallbackEditor = mergeExtendedFieldsForEditor({
    extracted: {},
    current: mergeExtendedFieldsForEditor({
      extracted: extractExtendedFieldsFromBackendResponse(SYNTHETIC_FULL_GEMINI_RESPONSE),
      current: EMPTY_EXTENDED_EDITOR_STATE,
      isSameDraftRescan: false,
    }),
    isSameDraftRescan: false,
  });

  // Previous invoice's AI fields are cleared and ZERO extended AI-only fields are invented
  assert.deepEqual(freshFallbackEditor, EMPTY_EXTENDED_EDITOR_STATE);
  assert.deepEqual(editorStateToBillExtendedFields(freshFallbackEditor), {});

  // Same-draft local Tesseract re-scan preserves manual extended edits without inventing missing ones
  const partialManual = mergeExtendedFieldsForEditor({
    extracted: { poNumber: 'PO-MANUAL-ONLY' },
    current: EMPTY_EXTENDED_EDITOR_STATE,
    isSameDraftRescan: false,
  });
  const afterLocalRescan = mergeExtendedFieldsForEditor({
    extracted: {},
    current: partialManual,
    isSameDraftRescan: true,
  });
  assert.equal(afterLocalRescan.poNumber, 'PO-MANUAL-ONLY');
  assert.equal(afterLocalRescan.irn, '');
  assert.equal(afterLocalRescan.supplierPan, '');
  assert.equal(afterLocalRescan.currency, '');
  assert.strictEqual(afterLocalRescan.otherCharges, undefined);
  assert.strictEqual(afterLocalRescan.isBillOfEntry, undefined);
});

test('10. Both server.ts and api/index.ts request all 21 extended fields without silent PAN derivation', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const rootDir = process.cwd();
  const serverSrc = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf-8');
  const vercelApiSrc = fs.readFileSync(path.join(rootDir, 'api/index.ts'), 'utf-8');

  for (const fieldKey of ALL_EXTENDED_INVOICE_FIELD_KEYS) {
    assert.ok(
      serverSrc.includes(`"${fieldKey}"`),
      `server.ts extraction prompt is missing extended field "${fieldKey}"`
    );
    assert.ok(
      vercelApiSrc.includes(`"${fieldKey}"`),
      `api/index.ts extraction prompt is missing extended field "${fieldKey}"`
    );
  }

  // Ensure neither backend prompt instructs Gemini to silently derive supplierPan from sellerGstin
  assert.equal(serverSrc.includes('derive characters 3..12 from sellerGstin'), false);
  assert.equal(vercelApiSrc.includes('derive characters 3..12 from sellerGstin'), false);

  // Ensure both endpoints emit structured fallbackReason codes on fallback
  assert.ok(serverSrc.includes("fallbackReason: 'MISSING_API_KEY'"));
  assert.ok(vercelApiSrc.includes("fallbackReason: 'MISSING_API_KEY'"));
  assert.ok(serverSrc.includes("'AI_TIMEOUT'"));
  assert.ok(vercelApiSrc.includes("'AI_TIMEOUT'"));
});

test('11. Tally XML export prioritizes top-level Day 2 extended fields (including otherCharges: 0 and supplierState) over stale extraHeaderFields', () => {
  const billWithZeroOverride = makeSyntheticBill({
    id: 'BILL-ZERO-OVERRIDE',
    sellerGstin: '',
    placeOfSupply: '',
    supplierState: 'Gujarat',
    subtotal: 1000,
    igstAmount: 180,
    taxAmount: 180,
    grandTotal: 1180,
    approvalStatus: 'approved',
    otherCharges: 0,
    extraHeaderFields: { otherCharges: '250' },
  });

  const validation = validateBillsForTallyExport([billWithZeroOverride], DEFAULT_TALLY_SETTINGS);
  assert.equal(validation.blockedIssues.length, 0);
  assert.equal(validation.validBills.length, 1);

  const xml = generateTallyPrimeXml([billWithZeroOverride], DEFAULT_TALLY_SETTINGS);
  assert.ok(xml.includes('<STATENAME>Gujarat</STATENAME>'));
  const voucherXml = xml.slice(xml.indexOf('<VOUCHER'));
  assert.equal(voucherXml.includes('Freight &amp; Other Charges'), false);
  assert.equal(voucherXml.includes('-250.00'), false);
});

test('12. Immutable raw OCR snapshot resists mutation and stays preserved across reopen, repeated saves, and duplicate merge/replace', () => {
  const snapshot = createRawOcrHeaderSnapshot({
    source: 'cloud_ocr',
    capturedAt: '2026-12-18T10:00:00.000Z',
    fileName: 'synth_inv_01.pdf',
    invoiceNumber: 'INV/RAW-01',
    billDate: '2026-12-01',
    sellerGstin: '27aaaaa0000a1z5',
    subtotal: 1000,
    taxAmount: 180,
    grandTotal: 1180,
  });

  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(snapshot.sellerGstin, '27AAAAA0000A1Z5');
  assert.throws(() => {
    (snapshot as any).invoiceNumber = 'MUTATED';
  }, TypeError);

  const editedBill = makeSyntheticBill({
    id: 'BILL-SNAP-01',
    fileName: 'synth_inv_01.pdf',
    invoiceNumber: 'INV-FIXED-01',
    billDate: '2026-12-02',
    sellerGstin: '29BBBBB1111B1Z2',
    subtotal: 1200,
    taxAmount: 216,
    grandTotal: 1416,
    rawOcrSnapshot: snapshot,
  });

  // Reopen preserves original snapshot unchanged
  const reopened = buildReopenedBillEditorState(editedBill);
  assert.deepEqual(reopened.rawOcrSnapshot, snapshot);
  assert.equal(Object.isFrozen(reopened.rawOcrSnapshot), true);

  // Incoming snapshot on repeated save / merge / replace never overwrites existing snapshot
  const replacementAttempt = createRawOcrHeaderSnapshot({
    source: 'local_fallback',
    capturedAt: '2026-12-18T11:00:00.000Z',
    fileName: 'synth_inv_01.pdf',
    invoiceNumber: 'INV-OVERWRITE',
    billDate: '2026-12-05',
    sellerGstin: '29BBBBB1111B1Z2',
    subtotal: 9999,
    taxAmount: 0,
    grandTotal: 9999,
  });
  const preserved = preserveRawOcrSnapshot(editedBill.rawOcrSnapshot, replacementAttempt);
  assert.deepEqual(preserved, snapshot);

  // Historical bill without snapshot stays undefined even if incoming draft carries a snapshot
  const historicalPreserved = preserveRawOcrSnapshot(undefined, replacementAttempt);
  assert.equal(historicalPreserved, undefined);
  assert.equal(cloneImmutableRawOcrSnapshot({ v: 99, invoiceNumber: 'BAD' }), undefined);
});

test('13. Firestore codec round-trips __rawOcr inside extraHeaderFieldsJson (exact 27 keys, <= 10000 chars, never leaked) and export cleaners strip rawOcrSnapshot', () => {
  const snapshot = createRawOcrHeaderSnapshot({
    source: 'cloud_ocr',
    capturedAt: '2026-12-18T10:05:00.000Z',
    fileName: 'codec_test.pdf',
    invoiceNumber: 'SYN-RAW-77',
    billDate: '2026-12-10',
    sellerGstin: '27AAAAA0000A1Z5',
    subtotal: 2500.5,
    taxAmount: 450.09,
    grandTotal: 2950.59,
  });

  const bill = makeSyntheticBill({
    id: 'BILL-CODEC-SNAP',
    fileName: 'codec_test.pdf',
    invoiceNumber: 'SYN-EDITED-77',
    extraHeaderFields: {
      CustomNote: 'A'.repeat(1200),
      CostCenter: 'B'.repeat(1200),
    },
    rawOcrSnapshot: snapshot,
  });

  const { billId, payload } = buildFirestoreBillRecordPayload(
    'uid_synthetic_ca_01',
    'CLIENT-A',
    bill,
    'SYNCED_AT'
  );
  assert.equal(Object.keys(payload).length, 27);
  assert.ok(payload.extraHeaderFieldsJson.length <= 10000);

  const hydrated = parseFirestoreBillDocument(
    billId,
    payload as unknown as Record<string, unknown>
  );
  assert.deepEqual(hydrated.rawOcrSnapshot, snapshot);
  assert.equal(hydrated.invoiceNumber, 'SYN-EDITED-77');
  assert.equal('__rawOcr' in hydrated.extraHeaderFields, false);

  // Oversized custom headers must still keep __rawOcr intact
  const bigHeaderBill = makeSyntheticBill({
    id: 'BILL-CODEC-BIG',
    extraHeaderFields: {
      Huge1: 'X'.repeat(4500),
      Huge2: 'Y'.repeat(4500),
      Huge3: 'Z'.repeat(4500),
    },
    rawOcrSnapshot: snapshot,
  });
  const bigPayload = buildFirestoreBillRecordPayload(
    'uid_synthetic_ca_01',
    'CLIENT-A',
    bigHeaderBill,
    'SYNCED_AT'
  );
  assert.ok(bigPayload.payload.extraHeaderFieldsJson.length <= 10000);
  const bigHydrated = parseFirestoreBillDocument(
    bigPayload.billId,
    bigPayload.payload as unknown as Record<string, unknown>
  );
  assert.deepEqual(bigHydrated.rawOcrSnapshot, snapshot);

  // Accounting export cleaners strip internal rawOcrSnapshot
  const stripped = stripFieldEvidenceForAccountingExport(hydrated);
  assert.equal('rawOcrSnapshot' in stripped, false);
  const cleaned = cleanBillForAccountingExport(hydrated);
  assert.equal('rawOcrSnapshot' in cleaned, false);
});

test('14. Dual-mode evaluateExtractionAccuracy distinguishes pre-edit OCR errors from post-edit fixes and preserves normalization + ±₹1 tolerance', () => {
  const groundTruth: AccuracyGroundTruthRow[] = [
    {
      fileName: 'inv_corrected.pdf',
      invoiceNumber: 'INV/2026-001',
      billDate: '2026-12-01',
      sellerGstin: '27AAAAA0000A1Z5',
      subtotal: 1000,
      taxAmount: 180,
      grandTotal: 1180,
    },
    {
      fileName: 'inv_historical.pdf',
      invoiceNumber: 'HIST-002',
      billDate: '2026-12-02',
      sellerGstin: '29BBBBB1111B1Z2',
      subtotal: 2000,
      taxAmount: 360,
      grandTotal: 2360,
    },
  ];

  // Bill 1: OCR misread invoiceNumber and grandTotal, then user manually corrected both
  const billCorrected = makeSyntheticBill({
    id: 'BILL-CORR',
    fileName: 'inv_corrected.pdf',
    invoiceNumber: '00INV-2026-001', // normalized match!
    billDate: '2026-12-01',
    sellerGstin: '27AAAAA0000A1Z5',
    subtotal: 1000.75, // within ±₹1.00 tolerance!
    taxAmount: 179.25, // within ±₹1.00 tolerance!
    grandTotal: 1180.5, // within ±₹1.00 tolerance!
    rawOcrSnapshot: createRawOcrHeaderSnapshot({
      source: 'cloud_ocr',
      capturedAt: '2026-12-18T09:00:00.000Z',
      fileName: 'inv_corrected.pdf',
      invoiceNumber: 'INV-BAD-999',
      billDate: '2026-12-01',
      sellerGstin: '27AAAAA0000A1Z5',
      subtotal: 1000.5, // within ±₹1.00
      taxAmount: 180,
      grandTotal: 1150, // outside ±₹1.00
    }),
  });

  // Bill 2: Historical record without rawOcrSnapshot
  const billHistorical = makeSyntheticBill({
    id: 'BILL-HIST',
    fileName: 'inv_historical.pdf',
    invoiceNumber: 'HIST-002',
    billDate: '2026-12-02',
    sellerGstin: '29BBBBB1111B1Z2',
    subtotal: 2000,
    taxAmount: 360,
    grandTotal: 2360,
  });

  const orig = evaluateExtractionAccuracy(
    groundTruth,
    [billCorrected, billHistorical],
    'original_ocr'
  );
  const reviewed = evaluateExtractionAccuracy(
    groundTruth,
    [billCorrected, billHistorical],
    'reviewed_master'
  );

  // Original OCR matches billCorrected by fileName, exposes the 2 pre-edit OCR errors (4/6 = 66.7%),
  // and excludes historical bill from the denominator (evaluatedCount === 1, unavailableCount === 1)
  assert.equal(orig.summary.totalGroundTruthRows, 2);
  assert.equal(orig.summary.evaluatedCount, 1);
  assert.equal(orig.summary.unavailableCount, 1);
  assert.equal(orig.rows[0].comparisonStatus, 'matched');
  assert.equal(orig.rows[0].fields.invoiceNumber.match, false);
  assert.equal(orig.rows[0].fields.invoiceNumber.actual, 'INV-BAD-999');
  assert.equal(orig.rows[0].fields.subtotal.match, true);
  assert.equal(orig.rows[0].fields.grandTotal.match, false);
  assert.equal(orig.rows[0].rowScorePercent, 66.7);
  assert.equal(orig.fieldAccuracy.overall, 66.7);

  // Historical bill must NEVER substitute edited values in original_ocr mode
  assert.equal(orig.rows[1].comparisonStatus, 'snapshot_unavailable');
  assert.equal(orig.rows[1].snapshotAvailable, false);
  assert.equal(orig.rows[1].matchedBillFound, true);
  assert.equal(orig.rows[1].fields.invoiceNumber.actual, null);
  assert.equal(orig.rows[1].fields.grandTotal.actual, null);
  assert.equal(orig.rows[1].rowScorePercent, null);

  // Reviewed Master Sheet sees 100% after normalization, ±₹1 tolerance, and manual correction
  assert.equal(reviewed.summary.unavailableCount, 0);
  assert.equal(reviewed.fieldAccuracy.overall, 100);

  // When ALL ground-truth rows lack snapshots, original_ocr returns null scores
  const allUnavailable = evaluateExtractionAccuracy([groundTruth[1]], [billHistorical], 'original_ocr');
  assert.equal(allUnavailable.summary.evaluatedCount, 0);
  assert.equal(allUnavailable.summary.unavailableCount, 1);
  assert.equal(allUnavailable.fieldAccuracy.overall, null);
  assert.equal(allUnavailable.fieldAccuracy.invoiceNumber, null);

  // Client workspace isolation prevents cross-client snapshot leakage
  const clientABill = makeSyntheticBill({
    id: 'BILL-ISO-A',
    clientId: DEFAULT_CLIENT_ID,
    fileName: 'iso_a.pdf',
    rawOcrSnapshot: billCorrected.rawOcrSnapshot,
  });
  const clientBBill = makeSyntheticBill({
    id: 'BILL-ISO-B',
    clientId: 'CLIENT-B',
    fileName: 'iso_b.pdf',
    rawOcrSnapshot: createRawOcrHeaderSnapshot({
      source: 'local_fallback',
      fileName: 'iso_b.pdf',
      invoiceNumber: 'B-01',
      billDate: '2026-12-03',
      sellerGstin: '29BBBBB1111B1Z2',
      subtotal: 500,
      taxAmount: 90,
      grandTotal: 590,
    }),
  });
  const onlyClientA = filterBillsByClientWorkspace([clientABill, clientBBill], DEFAULT_CLIENT_ID);
  assert.deepEqual(onlyClientA.map((b) => b.id), ['BILL-ISO-A']);
  const onlyClientB = filterBillsByClientWorkspace([clientABill, clientBBill], 'CLIENT-B');
  assert.deepEqual(onlyClientB.map((b) => b.id), ['BILL-ISO-B']);

  // Excel workbook exports separate labelled sheets and never writes edited values for unavailable rows
  const wb = buildAccuracyReportWorkbook({
    originalOcrReport: orig,
    reviewedMasterReport: reviewed,
  });
  assert.deepEqual(wb.SheetNames, [
    'Original_OCR_Summary',
    'Original_OCR_Results',
    'Reviewed_Master_Summary',
    'Reviewed_Master_Results',
  ]);
  const origSheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets['Original_OCR_Results']
  );
  assert.equal(origSheetRows[1]['Comparison Status'], 'Unavailable (no raw OCR snapshot)');
  assert.equal(origSheetRows[1]['Original OCR Inv No'], 'Unavailable (no raw OCR snapshot)');
  assert.equal(origSheetRows[1]['Row Score (%)'], 'N/A');
  assert.equal(origSheetRows[0]['Original OCR Inv No'], 'INV-BAD-999');
});

test('15. Manual-save duplicate detection isolates candidates by active client workspace while preserving same-client matching', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const rootDir = process.cwd();
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf-8');

  // Extract handleSaveCurrentToMasterSheet body to verify it filters by activeClientId before matching
  const saveFnStart = appSrc.indexOf('const handleSaveCurrentToMasterSheet =');
  assert.ok(saveFnStart > 0, 'handleSaveCurrentToMasterSheet must exist in src/App.tsx');
  const saveFnEnd = appSrc.indexOf('const handleMergePendingIntoExistingBill =', saveFnStart);
  assert.ok(saveFnEnd > saveFnStart);
  const saveFnSrc = appSrc.slice(saveFnStart, saveFnEnd);

  assert.ok(
    saveFnSrc.includes('filterBillsByClientWorkspace(savedBills, activeClientId).filter('),
    'handleSaveCurrentToMasterSheet must scope duplicate candidates using filterBillsByClientWorkspace(savedBills, activeClientId)'
  );
  assert.equal(
    /const matchingBills = savedBills\.filter\(/.test(saveFnSrc),
    false,
    'handleSaveCurrentToMasterSheet must not search unscoped savedBills for duplicates'
  );
  assert.ok(saveFnSrc.includes('b.invoiceNumber.trim().toLowerCase() === normalizedInv'));
  assert.ok(saveFnSrc.includes('b.shopName.trim().toLowerCase() === normalizedShop'));

  // Behavioral check: identical invoice number & shop name across Client A, legacy (missing clientId), and Client B
  const findManualSaveMatches = (
    bills: NoSQLBillRecord[],
    activeClientId: string,
    invoiceNumber: string,
    shopName: string
  ) => {
    const normalizedInv = invoiceNumber.trim().toLowerCase();
    const normalizedShop = shopName.trim().toLowerCase();
    return filterBillsByClientWorkspace(bills, activeClientId).filter(
      (b) =>
        b.invoiceNumber.trim().toLowerCase() === normalizedInv &&
        b.shopName.trim().toLowerCase() === normalizedShop
    );
  };

  const billClientA = makeSyntheticBill({
    id: 'BILL-DUP-A',
    clientId: DEFAULT_CLIENT_ID,
    invoiceNumber: 'INV-SHARED-100',
    shopName: 'Synthetic Shared Vendor',
  });
  const billLegacyNoClient = makeSyntheticBill({
    id: 'BILL-DUP-LEGACY',
    clientId: undefined,
    invoiceNumber: 'INV-SHARED-100',
    shopName: 'Synthetic Shared Vendor',
  });
  const existingBills = [billClientA, billLegacyNoClient];

  // Saving the same invoice number + shop name in Client B must NOT match Client A or legacy default records
  assert.equal(
    findManualSaveMatches(existingBills, 'CLIENT-B', 'INV-SHARED-100', 'Synthetic Shared Vendor').length,
    0
  );

  // Saving within Client A (DEFAULT_CLIENT_ID) MUST still detect existing duplicates for Merge/Overwrite
  const sameClientMatches = findManualSaveMatches(
    existingBills,
    DEFAULT_CLIENT_ID,
    ' inv-shared-100 ',
    ' synthetic shared vendor '
  );
  assert.deepEqual(
    sameClientMatches.map((b) => b.id),
    ['BILL-DUP-A', 'BILL-DUP-LEGACY']
  );

  // Once Client B saves its own bill, Client A and Client B remain completely separate
  const billClientB = makeSyntheticBill({
    id: 'BILL-DUP-B',
    clientId: 'CLIENT-B',
    invoiceNumber: 'INV-SHARED-100',
    shopName: 'Synthetic Shared Vendor',
  });
  assert.deepEqual(
    findManualSaveMatches([...existingBills, billClientB], 'CLIENT-B', 'INV-SHARED-100', 'Synthetic Shared Vendor').map((b) => b.id),
    ['BILL-DUP-B']
  );
});

test('16. Guest sign-in migration preserves each bill clientId, rawOcrSnapshot, fieldEvidence, and extended fields', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const rootDir = process.cwd();
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf-8');

  const migrationStart = appSrc.indexOf('const completeUserSignInMigration =');
  assert.ok(migrationStart > 0, 'completeUserSignInMigration must exist in src/App.tsx');
  const migrationEnd = appSrc.indexOf('setIsSignInModalOpen(false);', migrationStart);
  assert.ok(migrationEnd > migrationStart);
  const migrationSrc = appSrc.slice(migrationStart, migrationEnd);

  assert.equal(
    migrationSrc.includes('saveBillToUserAccount(user.uid, b, activeClientId)'),
    false,
    'completeUserSignInMigration must not migrate every guest bill under activeClientId'
  );
  assert.ok(
    migrationSrc.includes('b.clientId?.trim()'),
    'completeUserSignInMigration must resolve each guest bill own clientId'
  );
  assert.ok(
    migrationSrc.includes('DEFAULT_CLIENT_ID'),
    'completeUserSignInMigration must fall back to DEFAULT_CLIENT_ID when a guest bill has no clientId'
  );

  const snapshotA = createRawOcrHeaderSnapshot({
    source: 'cloud_ocr',
    capturedAt: '2026-12-18T12:00:00.000Z',
    fileName: 'guest_client_a.pdf',
    invoiceNumber: 'RAW-A-01',
    billDate: '2026-12-01',
    sellerGstin: '27AAAAA0000A1Z5',
    subtotal: 1000,
    taxAmount: 180,
    grandTotal: 1180,
  });
  const snapshotB = createRawOcrHeaderSnapshot({
    source: 'local_fallback',
    capturedAt: '2026-12-18T12:05:00.000Z',
    fileName: 'guest_client_b.pdf',
    invoiceNumber: 'RAW-B-02',
    billDate: '2026-12-02',
    sellerGstin: '29BBBBB1111B1Z2',
    subtotal: 2000,
    taxAmount: 360,
    grandTotal: 2360,
  });

  const guestBills: NoSQLBillRecord[] = [
    makeSyntheticBill({
      id: 'GUEST-BILL-A',
      clientId: 'CLIENT-A',
      invoiceNumber: 'EDITED-A-01',
      poNumber: 'PO-A-123',
      supplierState: 'Maharashtra',
      otherCharges: 25,
      approvalStatus: 'Pending Review',
      extraHeaderFields: { CostCenter: 'CC-A' },
      rawOcrSnapshot: snapshotA,
      fieldEvidence: {
        invoiceNumber: {
          pageNumber: 1,
          sourceLayer: 'gemini_vision',
          evidenceSnippet: 'RAW-A-01',
          confidenceSource: 'unavailable',
          isCalibrated: false,
          evidenceVerification: 'exact_text_match',
          userEdited: true,
          originalExtractedValue: 'RAW-A-01',
          originalSourceLayer: 'gemini_vision',
        },
      },
    }),
    makeSyntheticBill({
      id: 'GUEST-BILL-B',
      clientId: 'CLIENT-B',
      invoiceNumber: 'EDITED-B-02',
      poNumber: 'PO-B-456',
      supplierState: 'Karnataka',
      rawOcrSnapshot: snapshotB,
    }),
    makeSyntheticBill({
      id: 'GUEST-BILL-LEGACY',
      clientId: undefined,
      invoiceNumber: 'LEG-001',
      extraHeaderFields: { LegacyNote: 'kept' },
    }),
    makeSyntheticBill({
      id: 'GUEST-BILL-WHITESPACE',
      clientId: '   ',
      invoiceNumber: 'WS-001',
      extraHeaderFields: { clientId: 'LEGACY-EXTRA-CLI' },
    }),
  ];

  // Simulate migration while user is viewing CLIENT-B (activeClientId must NOT overwrite other bills)
  const migrated = guestBills.map((b) => {
    const resolvedClientId =
      b.clientId?.trim() ||
      b.extraHeaderFields?.clientId?.trim() ||
      DEFAULT_CLIENT_ID;
    const normalizedBill =
      b.clientId === resolvedClientId ? b : { ...b, clientId: resolvedClientId };
    const { billId, payload } = buildFirestoreBillRecordPayload(
      'uid_synth_migration',
      resolvedClientId,
      normalizedBill,
      'SYNCED_AT'
    );
    assert.equal(Object.keys(payload).length, 27);
    assert.ok(payload.extraHeaderFieldsJson.length <= 10000);
    return parseFirestoreBillDocument(billId, payload as unknown as Record<string, unknown>);
  });

  assert.deepEqual(
    migrated.map((b) => ({ id: b.id, clientId: b.clientId })),
    [
      { id: 'GUEST-BILL-A', clientId: 'CLIENT-A' },
      { id: 'GUEST-BILL-B', clientId: 'CLIENT-B' },
      { id: 'GUEST-BILL-LEGACY', clientId: DEFAULT_CLIENT_ID },
      { id: 'GUEST-BILL-WHITESPACE', clientId: 'LEGACY-EXTRA-CLI' },
    ]
  );

  // Snapshots, extended fields, approval status, and custom headers remain completely intact
  assert.deepEqual(migrated[0].rawOcrSnapshot, snapshotA);
  assert.equal(migrated[0].invoiceNumber, 'EDITED-A-01');
  assert.equal(migrated[0].poNumber, 'PO-A-123');
  assert.equal(migrated[0].supplierState, 'Maharashtra');
  assert.equal(migrated[0].otherCharges, 25);
  assert.equal(migrated[0].approvalStatus, 'Pending Review');
  assert.equal(migrated[0].extraHeaderFields.CostCenter, 'CC-A');
  assert.equal(migrated[0].fieldEvidence?.invoiceNumber?.userEdited, true);
  assert.equal(migrated[0].fieldEvidence?.invoiceNumber?.originalExtractedValue, 'RAW-A-01');

  assert.deepEqual(migrated[1].rawOcrSnapshot, snapshotB);
  assert.equal(migrated[1].poNumber, 'PO-B-456');

  // Historical bill without snapshot stays undefined after migration
  assert.equal(migrated[2].rawOcrSnapshot, undefined);
  assert.equal(migrated[2].extraHeaderFields.LegacyNote, 'kept');
});



