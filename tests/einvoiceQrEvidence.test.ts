import test from 'node:test';
import assert from 'node:assert/strict';
import type { QRCode } from 'jsqr';
import {
  MAX_QR_DECODE_ATTEMPTS,
  QR_SIGNATURE_UNVERIFIED_STATUS,
  classifyAndParseQrPayload,
  compareQrEvidenceWithOcr,
  decodeQrCodesFromImageData,
  normalizeQrDateToIso,
  type JsQrDecoderFn,
} from '../src/einvoiceQrEvidence';
import { detectInvoiceBoundaries } from '../src/invoiceBoundaryDetection';

/**
 * Dedicated synthetic unit & regression tests for src/einvoiceQrEvidence.ts.
 * Uses synthetic fixtures ONLY — no real customer invoices, no real keys, no external IRP calls.
 */

function buildSyntheticIrpJwt(irpData: Record<string, unknown>): string {
  const toBase64Url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

  const header = toBase64Url({ alg: 'RS256', typ: 'JWT' });
  const payload = toBase64Url({
    iss: 'NIC',
    data: JSON.stringify(irpData),
  });
  const syntheticUnverifiedSignature = 'c3ludGhldGljX25vdF92ZXJpZmllZF9zaWc';
  return `${header}.${payload}.${syntheticUnverifiedSignature}`;
}

function makeMockQrCode(data: string, x = 12, y = 12, size = 32): QRCode {
  return {
    binaryData: [],
    data,
    chunks: [],
    version: 5,
    location: {
      topLeftCorner: { x, y },
      topRightCorner: { x: x + size, y },
      bottomLeftCorner: { x, y: y + size },
      bottomRightCorner: { x: x + size, y: y + size },
      topLeftFinderPattern: { x: x + 2, y: y + 2 },
      topRightFinderPattern: { x: x + size - 2, y: y + 2 },
      bottomLeftFinderPattern: { x: x + 2, y: y + size - 2 },
    },
  };
}

const SYNTHETIC_IRN_1 =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const SYNTHETIC_IRN_2 =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

const SELLER_GSTIN_1 = '27AABCU9603R1ZM';
const SELLER_GSTIN_2 = '24AAECS1234F1Z5';
const BUYER_GSTIN_1 = '29AADCB2230M1Z3';
const BUYER_GSTIN_2 = '07AAACB5343E1Z8';

test('1. [Synthetic] IRP e-invoice QR candidate extracts documented NIC schema fields cleanly', () => {
  const jwt = buildSyntheticIrpJwt({
    SellerGstin: SELLER_GSTIN_1,
    BuyerGstin: BUYER_GSTIN_1,
    DocNo: 'SYN/26-27/001',
    DocTyp: 'INV',
    DocDt: '14/05/2026',
    TotInvVal: 23600.5,
    ItemCnt: 3,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_1,
    IrnDt: '2026-05-14 10:30:00',
  });

  const candidate = classifyAndParseQrPayload(jwt, {
    pageNumber: 2,
    candidateIndex: 0,
    regionLabel: 'top_right',
  });

  assert.equal(candidate.category, 'irp_einvoice_candidate');
  assert.equal(candidate.pageNumber, 2);
  assert.equal(candidate.regionLabel, 'top_right');
  assert.equal(candidate.signatureVerified, false);
  assert.equal(candidate.statusLabel, QR_SIGNATURE_UNVERIFIED_STATUS);
  assert.equal(candidate.irpFields?.supplierGstin, SELLER_GSTIN_1);
  assert.equal(candidate.irpFields?.recipientGstin, BUYER_GSTIN_1);
  assert.equal(candidate.irpFields?.invoiceNumber, 'SYN/26-27/001');
  assert.equal(candidate.irpFields?.invoiceDateRaw, '14/05/2026');
  assert.equal(candidate.irpFields?.invoiceDateNormalized, '2026-05-14');
  assert.equal(candidate.irpFields?.documentTypeCode, 'INV');
  assert.equal(candidate.irpFields?.documentTypeLabel, 'Tax Invoice');
  assert.equal(candidate.irpFields?.mainHsnCode, '8471');
  assert.equal(candidate.irpFields?.irn, SYNTHETIC_IRN_1);
  assert.equal(candidate.irpFields?.irnGenerationDate, '2026-05-14 10:30:00');
  assert.equal(candidate.irpFields?.lineItemCount, 3);
  assert.equal(candidate.irpFields?.invoiceValue, 23600.5);
});

test('2. [Synthetic] UPI payment QR and BharatQR are classified as upi_payment, never IRP', () => {
  const upiPay = classifyAndParseQrPayload(
    'upi://pay?pa=synthetic@okicici&pn=Synthetic%20Vendor&am=1180.00&cu=INR'
  );
  assert.equal(upiPay.category, 'upi_payment');
  assert.equal(upiPay.irpFields, undefined);
  assert.equal(upiPay.signatureVerified, false);

  const upiMandate = classifyAndParseQrPayload(
    'UPI://mandate?pa=synthetic@oksbi&pn=Synthetic%20Co&am=500'
  );
  assert.equal(upiMandate.category, 'upi_payment');
  assert.equal(upiMandate.irpFields, undefined);

  const bharatQr = classifyAndParseQrPayload(
    '00020101021226380010A0000005240118demo@hdfcbank5204541153033565802IN630412AB'
  );
  assert.equal(bharatQr.category, 'upi_payment');
  assert.equal(bharatQr.irpFields, undefined);
});

test('3. [Synthetic] Unknown QR payloads (URL, plain text, arbitrary JSON) are classified as other_or_unknown', () => {
  const urlQr = classifyAndParseQrPayload('https://example.invalid/track/12345');
  assert.equal(urlQr.category, 'other_or_unknown');
  assert.equal(urlQr.irpFields, undefined);
  assert.equal(urlQr.signatureVerified, false);

  const plainQr = classifyAndParseQrPayload('WAREHOUSE-BIN-A12-LOT-99');
  assert.equal(plainQr.category, 'other_or_unknown');
  assert.equal(plainQr.irpFields, undefined);

  // Arbitrary JSON must NOT be accepted as an IRP e-invoice payload
  const rawJsonQr = classifyAndParseQrPayload(
    JSON.stringify({
      SellerGstin: SELLER_GSTIN_1,
      DocNo: 'SYN-RAW-JSON',
      Irn: SYNTHETIC_IRN_1,
    })
  );
  assert.equal(rawJsonQr.category, 'other_or_unknown');
  assert.equal(rawJsonQr.irpFields, undefined);
});

test('4. [Synthetic] Invalid and malformed QR payloads fail safely to other_or_unknown or empty evidence', () => {
  const emptyRes = classifyAndParseQrPayload('');
  assert.equal(emptyRes.category, 'other_or_unknown');
  assert.equal(emptyRes.payloadByteLength, 0);
  assert.equal(emptyRes.signatureVerified, false);

  const truncatedJwt = classifyAndParseQrPayload('eyJhbGciOiJSUzI1NiJ9.eyJkYXRhIjoie30ifQ');
  assert.equal(truncatedJwt.category, 'other_or_unknown');
  assert.equal(truncatedJwt.irpFields, undefined);

  const badBase64Jwt = classifyAndParseQrPayload('!!!.@@@.###');
  assert.equal(badBase64Jwt.category, 'other_or_unknown');
  assert.equal(badBase64Jwt.irpFields, undefined);

  // Valid JWS structure but corrupt JSON inside data string
  const badDataJwt = [
    Buffer.from('{"alg":"RS256"}').toString('base64url'),
    Buffer.from(JSON.stringify({ data: '{not-valid-json' })).toString('base64url'),
    'sig',
  ].join('.');
  assert.equal(classifyAndParseQrPayload(badDataJwt).category, 'other_or_unknown');

  // Valid JWS structure with short invalid IRN and invalid GSTIN
  const invalidFieldsJwt = buildSyntheticIrpJwt({
    SellerGstin: 'INVALID-GSTIN',
    DocNo: 'SYN-001',
    Irn: 'short-irn-not-64-hex',
  });
  assert.equal(classifyAndParseQrPayload(invalidFieldsJwt).category, 'other_or_unknown');

  // Undersized RGBA buffer returns empty evidence without throwing
  const emptyImg = decodeQrCodesFromImageData({
    data: new Uint8ClampedArray(10),
    width: 100,
    height: 100,
  });
  assert.equal(emptyImg.attemptsUsed, 0);
  assert.equal(emptyImg.candidates.length, 0);
  assert.equal(emptyImg.transientOnly, true);

  // Invalid date strings return undefined safely
  assert.equal(normalizeQrDateToIso('99/99/2026'), undefined);
  assert.equal(normalizeQrDateToIso('not-a-date'), undefined);
});

test('5. [Synthetic] GSTIN mismatch (supplier & recipient) preserves printed OCR and QR values separately and flags Needs Review', () => {
  const jwt = buildSyntheticIrpJwt({
    SellerGstin: SELLER_GSTIN_2,
    BuyerGstin: BUYER_GSTIN_2,
    DocNo: 'SYN-GST-005',
    DocTyp: 'INV',
    DocDt: '15/05/2026',
    TotInvVal: 5900,
    ItemCnt: 1,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_1,
    IrnDt: '2026-05-15 11:00:00',
  });
  const candidate = classifyAndParseQrPayload(jwt);

  const ocrPrinted = {
    supplierGstin: SELLER_GSTIN_1,
    buyerGstin: BUYER_GSTIN_1,
    invoiceNumber: 'SYN-GST-005',
    invoiceDate: '2026-05-15',
    documentType: 'Tax Invoice',
    irn: SYNTHETIC_IRN_1,
    grandTotal: 5900,
  };

  const result = compareQrEvidenceWithOcr({
    qrCandidates: [candidate],
    ocrFields: ocrPrinted,
  });

  assert.equal(result.status, 'mismatch');
  assert.equal(result.needsReview, true);
  assert.equal(result.signatureVerified, false);
  // Input printed OCR object must never be mutated
  assert.equal(ocrPrinted.supplierGstin, SELLER_GSTIN_1);
  assert.equal(ocrPrinted.buyerGstin, BUYER_GSTIN_1);

  const supplierConflict = result.conflictingFields.find((c) => c.field === 'supplierGstin');
  const buyerConflict = result.conflictingFields.find((c) => c.field === 'recipientGstin');
  assert.ok(supplierConflict);
  assert.equal(supplierConflict.printedValue, SELLER_GSTIN_1);
  assert.equal(supplierConflict.qrValue, SELLER_GSTIN_2);
  assert.ok(buyerConflict);
  assert.equal(buyerConflict.printedValue, BUYER_GSTIN_1);
  assert.equal(buyerConflict.qrValue, BUYER_GSTIN_2);
  assert.ok(result.warnings.some((w) => w.includes('supplierGstin')));
  assert.ok(result.warnings.some((w) => w.includes('recipientGstin')));
});

test('6. [Synthetic] Invoice-number mismatch preserves both values separately and flags Needs Review', () => {
  const jwt = buildSyntheticIrpJwt({
    SellerGstin: SELLER_GSTIN_1,
    BuyerGstin: BUYER_GSTIN_1,
    DocNo: 'SYN-QR-999',
    DocTyp: 'INV',
    DocDt: '16/05/2026',
    TotInvVal: 1180,
    ItemCnt: 1,
    MainHsnCode: '8504',
    Irn: SYNTHETIC_IRN_1,
    IrnDt: '2026-05-16 09:30:00',
  });
  const candidate = classifyAndParseQrPayload(jwt);

  const result = compareQrEvidenceWithOcr({
    qrCandidates: [candidate],
    ocrFields: {
      supplierGstin: SELLER_GSTIN_1,
      buyerGstin: BUYER_GSTIN_1,
      invoiceNumber: 'SYN-OCR-006',
      invoiceDate: '2026-05-16',
      documentType: 'Tax Invoice',
      grandTotal: 1180,
    },
  });

  assert.equal(result.status, 'mismatch');
  assert.equal(result.needsReview, true);
  assert.equal(result.signatureVerified, false);
  const invConflict = result.conflictingFields.find((c) => c.field === 'invoiceNumber');
  assert.ok(invConflict);
  assert.equal(invConflict.printedValue, 'SYN-OCR-006');
  assert.equal(invConflict.qrValue, 'SYN-QR-999');
  assert.ok(result.summaryMessage.includes('invoiceNumber'));
  assert.ok(result.summaryMessage.includes(QR_SIGNATURE_UNVERIFIED_STATUS));
});

test('7. [Synthetic] Multiple QR candidates: bounded attempts, IRP+UPI separation, and multiple distinct IRP QRs warning', () => {
  const irp1 = buildSyntheticIrpJwt({
    SellerGstin: SELLER_GSTIN_1,
    BuyerGstin: BUYER_GSTIN_1,
    DocNo: 'SYN-MQR-01',
    DocTyp: 'INV',
    DocDt: '17/05/2026',
    TotInvVal: 1180,
    ItemCnt: 1,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_1,
    IrnDt: '2026-05-17 12:00:00',
  });
  const irp2 = buildSyntheticIrpJwt({
    SellerGstin: SELLER_GSTIN_2,
    BuyerGstin: BUYER_GSTIN_2,
    DocNo: 'SYN-MQR-02',
    DocTyp: 'CRN',
    DocDt: '17/05/2026',
    TotInvVal: 2360,
    ItemCnt: 2,
    MainHsnCode: '8504',
    Irn: SYNTHETIC_IRN_2,
    IrnDt: '2026-05-17 12:05:00',
  });
  const upi = 'upi://pay?pa=vendor@okaxis&pn=Vendor&am=1180&cu=INR';

  // (a) Bounded attempts check: even if caller requests maxAttempts=99, hard-capped at MAX_QR_DECODE_ATTEMPTS
  let callCount = 0;
  const mockDecoder: JsQrDecoderFn = () => {
    callCount++;
    if (callCount === 1) return makeMockQrCode(irp1, 100, 10, 30);
    if (callCount === 2) return makeMockQrCode(upi, 10, 100, 30);
    if (callCount === 3) return makeMockQrCode(irp2, 10, 10, 30);
    return null;
  };
  const rgba = new Uint8ClampedArray(200 * 200 * 4).fill(255);
  const evidence = decodeQrCodesFromImageData(
    { data: rgba, width: 200, height: 200 },
    { pageNumber: 1, maxAttempts: 99, decoder: mockDecoder }
  );

  assert.equal(evidence.maxAttempts, MAX_QR_DECODE_ATTEMPTS);
  assert.ok(evidence.attemptsUsed <= MAX_QR_DECODE_ATTEMPTS);
  assert.equal(evidence.candidates.length, 3);
  assert.equal(evidence.irpCandidates.length, 2);
  assert.equal(evidence.hasMultipleIrpCandidates, true);

  // Comparing multiple distinct IRP QRs flags multiple_irp_qrs & Needs Review
  const cmp = compareQrEvidenceWithOcr({
    qrCandidates: evidence.candidates,
    ocrFields: {
      supplierGstin: SELLER_GSTIN_1,
      invoiceNumber: 'SYN-MQR-01',
    },
  });
  assert.equal(cmp.status, 'multiple_irp_qrs');
  assert.equal(cmp.needsReview, true);
  assert.equal(cmp.signatureVerified, false);
  assert.ok(cmp.warnings.some((w) => /Multiple distinct IRP e-invoice QR/i.test(w)));
});

test('8. [Synthetic] Empty QR result returns no candidates and no_irp_qr without flagging review', () => {
  // Run real default jsqr decoder on a blank white RGBA image
  const blankRgba = new Uint8ClampedArray(128 * 128 * 4).fill(255);
  const pageQr = decodeQrCodesFromImageData(
    { data: blankRgba, width: 128, height: 128 },
    { pageNumber: 1 }
  );

  assert.equal(pageQr.pageNumber, 1);
  assert.ok(pageQr.attemptsUsed >= 1 && pageQr.attemptsUsed <= MAX_QR_DECODE_ATTEMPTS);
  assert.equal(pageQr.candidates.length, 0);
  assert.equal(pageQr.irpCandidates.length, 0);
  assert.equal(pageQr.hasMultipleIrpCandidates, false);
  assert.equal(pageQr.transientOnly, true);

  const cmp = compareQrEvidenceWithOcr({
    qrCandidates: pageQr.candidates,
    ocrFields: {
      supplierGstin: SELLER_GSTIN_1,
      invoiceNumber: 'SYN-EMPTY-008',
    },
  });
  assert.equal(cmp.status, 'no_irp_qr');
  assert.equal(cmp.needsReview, false);
  assert.equal(cmp.signatureVerified, false);
  assert.equal(cmp.conflictingFields.length, 0);
});

test('9. [Synthetic] Matching QR and OCR values report matched status without blocking normal single-invoice workflow', () => {
  const jwt = buildSyntheticIrpJwt({
    SellerGstin: SELLER_GSTIN_1,
    BuyerGstin: BUYER_GSTIN_1,
    DocNo: 'SYN-MATCH-009',
    DocTyp: 'INV',
    DocDt: '18/05/2026',
    TotInvVal: 11800,
    ItemCnt: 2,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_1,
    IrnDt: '2026-05-18 14:10:00',
  });
  const irpCandidate = classifyAndParseQrPayload(jwt, { pageNumber: 1 });
  const upiCandidate = classifyAndParseQrPayload(
    'upi://pay?pa=synthetic@okhdfcbank&pn=Synthetic&am=11800&cu=INR',
    { pageNumber: 1 }
  );

  const cmp = compareQrEvidenceWithOcr({
    qrCandidates: [irpCandidate, upiCandidate],
    ocrFields: {
      supplierGstin: SELLER_GSTIN_1,
      buyerGstin: BUYER_GSTIN_1,
      invoiceNumber: 'SYN-MATCH-009',
      invoiceDate: '2026-05-18',
      documentType: 'Tax Invoice',
      irn: SYNTHETIC_IRN_1,
      grandTotal: 11800,
      hsnCodes: ['8471'],
    },
  });

  assert.equal(cmp.status, 'matched');
  assert.equal(cmp.needsReview, false);
  assert.equal(cmp.signatureVerified, false);
  assert.equal(cmp.conflictingFields.length, 0);
  assert.ok(cmp.matchedFields.includes('supplierGstin'));
  assert.ok(cmp.matchedFields.includes('recipientGstin'));
  assert.ok(cmp.matchedFields.includes('invoiceNumber'));
  assert.ok(cmp.matchedFields.includes('invoiceDate'));
  assert.ok(cmp.matchedFields.includes('documentType'));
  assert.ok(cmp.matchedFields.includes('irn'));
  assert.ok(cmp.matchedFields.includes('invoiceValue'));
  assert.ok(cmp.matchedFields.includes('mainHsnCode'));
  assert.ok(cmp.summaryMessage.includes(QR_SIGNATURE_UNVERIFIED_STATUS));

  // Verify ordinary single-invoice boundary evaluation does NOT trigger save/approval blocking
  const ordinarySingleInvoice = detectInvoiceBoundaries({
    sourceFileName: 'ordinary-single-invoice.pdf',
    pages: [
      {
        pageNumber: 1,
        pageStatus: 'Completed',
        rawText: [
          'TAX INVOICE',
          'Synthetic Ordinary Supplier',
          `Supplier GSTIN: ${SELLER_GSTIN_1}`,
          `Buyer GSTIN: ${BUYER_GSTIN_1}`,
          'Invoice No: SYN-MATCH-009',
          'Invoice Date: 18/05/2026',
          `IRN: ${SYNTHETIC_IRN_1}`,
          'Grand Total: 11800.00',
        ].join('\n'),
        qrEvidence: {
          pageNumber: 1,
          attemptsUsed: 2,
          maxAttempts: MAX_QR_DECODE_ATTEMPTS,
          candidates: [irpCandidate, upiCandidate],
          irpCandidates: [irpCandidate],
          hasMultipleIrpCandidates: false,
          transientOnly: true,
        },
      },
    ],
  });

  assert.equal(ordinarySingleInvoice.hasMultipleInvoiceGroups, false);
  assert.equal(ordinarySingleInvoice.hasQrMismatch, false);
  assert.equal(ordinarySingleInvoice.hasMultipleInvoicesOnSamePage, false);
  assert.equal(ordinarySingleInvoice.requiresManualReview, false);
});

test('10. [Synthetic] Signature verification is ALWAYS false across all QR categories and comparison results', () => {
  const irp = classifyAndParseQrPayload(
    buildSyntheticIrpJwt({
      SellerGstin: SELLER_GSTIN_1,
      DocNo: 'SYN-SIG-010',
      Irn: SYNTHETIC_IRN_1,
    })
  );
  const upi = classifyAndParseQrPayload('upi://pay?pa=test@okaxis&pn=Test');
  const unknown = classifyAndParseQrPayload('PLAIN_TEXT_QR');

  for (const cand of [irp, upi, unknown]) {
    assert.strictEqual(cand.signatureVerified, false);
    assert.ok(!/cryptographically verified|irp-verified|signature verified|authentic/i.test(cand.statusLabel));
  }

  const matchedCmp = compareQrEvidenceWithOcr({
    qrCandidates: [irp],
    ocrFields: { supplierGstin: SELLER_GSTIN_1, invoiceNumber: 'SYN-SIG-010', irn: SYNTHETIC_IRN_1 },
  });
  const mismatchCmp = compareQrEvidenceWithOcr({
    qrCandidates: [irp],
    ocrFields: { supplierGstin: SELLER_GSTIN_2, invoiceNumber: 'SYN-DIFF' },
  });
  const emptyCmp = compareQrEvidenceWithOcr({ qrCandidates: [], ocrFields: {} });

  for (const res of [matchedCmp, mismatchCmp, emptyCmp]) {
    assert.strictEqual(res.signatureVerified, false);
    assert.ok(!/cryptographically verified|irp-verified|signature verified|authentic/i.test(res.trustStatusLabel));
    assert.ok(!/cryptographically verified|irp-verified|signature verified|authentic/i.test(res.summaryMessage));
  }
});

test('11. [Synthetic] Zero console logging and zero raw QR payload leakage in returned structures', () => {
  const irpJwt = buildSyntheticIrpJwt({
    SellerGstin: SELLER_GSTIN_1,
    BuyerGstin: BUYER_GSTIN_1,
    DocNo: 'SYN-NOLOG-011',
    DocTyp: 'INV',
    DocDt: '20/05/2026',
    TotInvVal: 5900,
    ItemCnt: 1,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_1,
    IrnDt: '2026-05-20 15:00:00',
  });
  const upiPayload = 'upi://pay?pa=secret-synthetic@okaxis&pn=SecretSynthetic&am=5900';

  const originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const capturedCalls: Array<{ method: string; args: unknown[] }> = [];

  console.log = (...args: unknown[]) => capturedCalls.push({ method: 'log', args });
  console.info = (...args: unknown[]) => capturedCalls.push({ method: 'info', args });
  console.warn = (...args: unknown[]) => capturedCalls.push({ method: 'warn', args });
  console.error = (...args: unknown[]) => capturedCalls.push({ method: 'error', args });
  console.debug = (...args: unknown[]) => capturedCalls.push({ method: 'debug', args });

  try {
    let idx = 0;
    const decoder: JsQrDecoderFn = () => {
      idx++;
      if (idx === 1) return makeMockQrCode(irpJwt, 10, 10, 30);
      if (idx === 2) return makeMockQrCode(upiPayload, 80, 80, 30);
      return null;
    };
    const rgba = new Uint8ClampedArray(160 * 160 * 4).fill(255);
    const pageQr = decodeQrCodesFromImageData(
      { data: rgba, width: 160, height: 160 },
      { pageNumber: 1, decoder }
    );
    const cmp = compareQrEvidenceWithOcr({
      qrCandidates: pageQr.candidates,
      ocrFields: {
        supplierGstin: SELLER_GSTIN_2,
        invoiceNumber: 'SYN-DIFF-011',
      },
    });

    assert.equal(capturedCalls.length, 0, 'Expected zero console logging during QR decoding and comparison');

    // Verify raw JWT / raw UPI string is never stored on returned transient evidence objects
    const serialized = JSON.stringify({ pageQr, cmp });
    assert.ok(!serialized.includes(irpJwt), 'Raw JWT string must not be retained in evidence output');
    assert.ok(!serialized.includes(upiPayload), 'Raw UPI payload string must not be retained in evidence output');
  } finally {
    console.log = originalConsole.log;
    console.info = originalConsole.info;
    console.warn = originalConsole.warn;
    console.error = originalConsole.error;
    console.debug = originalConsole.debug;
  }
});
