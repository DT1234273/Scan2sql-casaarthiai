import test from 'node:test';
import assert from 'node:assert/strict';
import type { QRCode } from 'jsqr';
import {
  MAX_QR_DECODE_ATTEMPTS,
  QR_SIGNATURE_UNVERIFIED_STATUS,
  classifyAndParseQrPayload,
  compareQrEvidenceWithOcr,
  decodeQrCodesFromImageData,
  type JsQrDecoderFn,
  type PageQrEvidence,
} from '../src/einvoiceQrEvidence';
import {
  buildBoundaryInputsFromMultipageResult,
  detectInvoiceBoundaries,
  type InvoiceBoundaryPageInput,
} from '../src/invoiceBoundaryDetection';
import { processMultipagePdfDocument } from '../src/multipagePdfProcessor';
import {
  mergeReconstructedItemsWithManualEdits,
  reconcileInvoiceLineItems,
} from '../src/lineItemReconciliation';

/**
 * Helper to synthesize a documented NIC/GSTN IRP Signed QR compact JWS string
 * (header.payload.signature) using synthetic test data ONLY (no real customer data,
 * no real cryptographic key — signature segment is an unverified synthetic placeholder).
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
  const syntheticUnverifiedSig = 'c3ludGhldGljX3VudmVyaWZpZWRfc2lnbmF0dXJl';
  return `${header}.${payload}.${syntheticUnverifiedSig}`;
}

const SYNTHETIC_IRN_A =
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SYNTHETIC_IRN_B =
  'f9e8d7c6b5a4938271605f4e3d2c1b0af9e8d7c6b5a4938271605f4e3d2c1b0a';

const SUPPLIER_GSTIN_A = '27AABCU9603R1ZM';
const SUPPLIER_GSTIN_B = '24AAECS1234F1Z5';
const BUYER_GSTIN_A = '29AADCB2230M1Z3';
const BUYER_GSTIN_B = '07AAACB5343E1Z8';

function makeMockQrCodeResult(data: string, x = 10, y = 10, size = 30): QRCode {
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

// ============================================================================
// SCENARIO 1: One invoice spanning two pages
// ============================================================================
test('1. [Synthetic] One invoice spanning two pages stays in a single draft group', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-single-2page.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: [
          'TAX INVOICE',
          'Synthetic Alpha Steel Pvt Ltd',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_A}`,
          `Buyer GSTIN: ${BUYER_GSTIN_A}`,
          'Invoice No: INV-2026-001',
          'Invoice Date: 15/04/2026',
          'Page 1 of 2',
          '1 | Steel Rod 12mm | 7214 | 10 NOS | 500.00 | 5000.00',
        ].join('\n'),
      },
      {
        pageNumber: 2,
        rawText: [
          'Continued from Page 1',
          'Invoice No: INV-2026-001',
          'Page 2 of 2',
          '2 | Steel Angle 25mm | 7216 | 5 NOS | 800.00 | 4000.00',
          'Subtotal: 9000.00 | IGST 18%: 1620.00 | Grand Total: 10620.00',
        ].join('\n'),
      },
    ],
  });

  assert.equal(result.proposedGroups.length, 1);
  assert.equal(result.hasMultipleInvoiceGroups, false);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1, 2]);
  assert.equal(result.proposedGroups[0].boundaryDecision, 'single_invoice');
  assert.equal(result.proposedGroups[0].pageDecisions[1].decision, 'continuation');
  assert.equal(result.proposedGroups[0].needsReview, false);
  assert.equal(result.proposedGroups[0].isDraftOnly, true);
  assert.equal(result.proposedGroups[0].autoSaved, false);
  assert.equal(result.proposedGroups[0].autoApproved, false);
  assert.equal(result.proposedGroups[0].autoPosted, false);
});

// ============================================================================
// SCENARIO 2: Two separate one-page invoices in a PDF
// ============================================================================
test('2. [Synthetic] Two separate one-page invoices split into two draft groups', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-two-1page-invoices.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: [
          'TAX INVOICE',
          'Synthetic Alpha Traders',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_A}`,
          `Buyer GSTIN: ${BUYER_GSTIN_A}`,
          'Invoice No: ALP-2026-101',
          'Invoice Date: 10/04/2026',
          '1 | Industrial Valve | 8481 | 2 NOS | 1000.00 | 2000.00',
          'Grand Total: 2360.00',
        ].join('\n'),
      },
      {
        pageNumber: 2,
        rawText: [
          'TAX INVOICE',
          'Synthetic Beta Chemicals Ltd',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_B}`,
          `Buyer GSTIN: ${BUYER_GSTIN_B}`,
          'Invoice No: BET-2026-202',
          'Invoice Date: 12/04/2026',
          '1 | Industrial Solvent | 2905 | 5 LTR | 400.00 | 2000.00',
          'Grand Total: 2360.00',
        ].join('\n'),
      },
    ],
  });

  assert.equal(result.proposedGroups.length, 2);
  assert.equal(result.hasMultipleInvoiceGroups, true);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1]);
  assert.deepEqual(result.proposedGroups[1].sourcePageNumbers, [2]);
  assert.equal(result.proposedGroups[0].detectedHeaderSummary.invoiceNumber, 'ALP-2026-101');
  assert.equal(result.proposedGroups[1].detectedHeaderSummary.invoiceNumber, 'BET-2026-202');
  assert.equal(result.proposedGroups[1].boundaryDecision, 'new_invoice_start');
  assert.ok(result.proposedGroups[1].supportingSignals.includes('new_invoice_number'));
  assert.ok(result.proposedGroups[1].supportingSignals.includes('changed_supplier_gstin'));
  assert.equal(result.proposedGroups[0].autoSaved, false);
  assert.equal(result.proposedGroups[1].autoApproved, false);
});

// ============================================================================
// SCENARIO 3: Two multi-page invoices in one PDF
// ============================================================================
test('3. [Synthetic] Two multi-page invoices in one PDF produce [1,2] and [3,4] draft groups', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-two-multipage.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nInvoice No: MP-001\nInvoice Date: 01/05/2026\nPage 1 of 2\n1 | Item A1 | 8471 | 2 NOS | 1000 | 2000`,
      },
      {
        pageNumber: 2,
        rawText: `Continued\nPage 2 of 2\n2 | Item A2 | 8471 | 3 NOS | 1000 | 3000\nGrand Total: 5900.00`,
      },
      {
        pageNumber: 3,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_B}\nInvoice No: MP-002\nInvoice Date: 03/05/2026\nPage 1 of 2\n1 | Item B1 | 8504 | 4 NOS | 500 | 2000`,
      },
      {
        pageNumber: 4,
        rawText: `Contd.\nPage 2 of 2\n2 | Item B2 | 8504 | 1 NOS | 500 | 500\nGrand Total: 2950.00`,
      },
    ],
  });

  assert.equal(result.proposedGroups.length, 2);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1, 2]);
  assert.deepEqual(result.proposedGroups[1].sourcePageNumbers, [3, 4]);
  assert.equal(result.proposedGroups[0].detectedHeaderSummary.invoiceNumber, 'MP-001');
  assert.equal(result.proposedGroups[1].detectedHeaderSummary.invoiceNumber, 'MP-002');
});

// ============================================================================
// SCENARIO 4: Same supplier, different invoice numbers
// ============================================================================
test('4. [Synthetic] Same supplier with different invoice numbers and coherent header splits cleanly', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-same-supplier-diff-inv.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_A}\nInvoice No: SUPA/26-27/001\nInvoice Date: 10/06/2026\nGrand Total: 1180.00`,
      },
      {
        pageNumber: 2,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_B}\nInvoice No: SUPA/26-27/002\nInvoice Date: 10/06/2026\nGrand Total: 2360.00`,
      },
    ],
  });

  assert.equal(result.proposedGroups.length, 2);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1]);
  assert.deepEqual(result.proposedGroups[1].sourcePageNumbers, [2]);
  assert.ok(result.proposedGroups[1].supportingSignals.includes('new_invoice_number'));
  assert.ok(result.proposedGroups[1].supportingSignals.includes('new_document_heading'));
});

// ============================================================================
// SCENARIO 5: Same supplier and buyer, different invoice dates and numbers
// ============================================================================
test('5. [Synthetic] Same supplier and buyer with different invoice dates and numbers split into separate drafts', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-same-parties-diff-dates.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_A}\nInvoice No: SB-001\nInvoice Date: 01/07/2026\nGrand Total: 5900.00`,
      },
      {
        pageNumber: 2,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_A}\nInvoice No: SB-002\nInvoice Date: 18/07/2026\nGrand Total: 8260.00`,
      },
    ],
  });

  assert.equal(result.proposedGroups.length, 2);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1]);
  assert.deepEqual(result.proposedGroups[1].sourcePageNumbers, [2]);
  assert.ok(result.proposedGroups[1].supportingSignals.includes('new_invoice_number'));
  assert.ok(result.proposedGroups[1].supportingSignals.includes('new_invoice_date'));
});

// ============================================================================
// SCENARIO 6: Continuation page with no repeated header
// ============================================================================
test('6. [Synthetic] Continuation page with no repeated header remains grouped with Page 1', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-no-header-continuation.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nInvoice No: CONT-500\nInvoice Date: 20/07/2026\n1 | Hydraulic Pump | 8413 | 1 NOS | 15000.00 | 15000.00`,
      },
      {
        pageNumber: 2,
        rawText: [
          '2 | Pressure Gauge | 9026 | 2 NOS | 1500.00 | 3000.00',
          '3 | Flexible Hose | 4009 | 4 MTR | 500.00 | 2000.00',
          'Subtotal: 20000.00',
          'CGST 9%: 1800.00 | SGST 9%: 1800.00',
          'Grand Total: 23600.00',
          'Authorized Signatory',
        ].join('\n'),
      },
    ],
  });

  assert.equal(result.proposedGroups.length, 1);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1, 2]);
  assert.equal(result.proposedGroups[0].pageDecisions[1].decision, 'continuation');
  assert.ok(
    result.proposedGroups[0].pageDecisions[1].supportingSignals.includes('no_new_invoice_header')
  );
  assert.equal(result.proposedGroups[0].needsReview, false);
});

// ============================================================================
// SCENARIO 7: Misleading repeated "Tax Invoice" heading
// ============================================================================
test('7. [Synthetic] Misleading repeated "Tax Invoice" heading and repeated supplier GSTIN do NOT split the invoice', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-repeated-tax-invoice-heading.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: [
          'TAX INVOICE',
          'Synthetic ERP Motors Pvt Ltd',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_A}`,
          `Buyer GSTIN: ${BUYER_GSTIN_A}`,
          'Invoice No: ERP/2026/077',
          'Invoice Date: 22/07/2026',
          '1 | Bearing Kit | 8482 | 10 NOS | 200.00 | 2000.00',
        ].join('\n'),
      },
      {
        pageNumber: 2,
        rawText: [
          'TAX INVOICE',
          'Synthetic ERP Motors Pvt Ltd',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_A}`,
          'Invoice No: ERP/2026/077',
          '2 | Shaft Seal | 8484 | 5 NOS | 100.00 | 500.00',
          'Grand Total: 2950.00',
        ].join('\n'),
      },
    ],
  });

  assert.equal(result.proposedGroups.length, 1);
  assert.equal(result.hasMultipleInvoiceGroups, false);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1, 2]);
  assert.equal(result.proposedGroups[0].pageDecisions[1].decision, 'continuation');
  assert.ok(
    result.proposedGroups[0].pageDecisions[1].supportingSignals.includes('consistent_invoice_number')
  );

  // Also test variant where Page 2 repeats "TAX INVOICE" + supplier GSTIN without repeating invoice number
  const resultNoInvOnPage2 = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-repeated-heading-no-invno.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nInvoice No: ERP/2026/078\nInvoice Date: 22/07/2026\n1 | Gearbox Oil | 2710 | 2 LTR | 500 | 1000`,
      },
      {
        pageNumber: 2,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\n2 | Filter Cartridge | 8421 | 2 NOS | 250 | 500\nSubtotal: 1500.00\nGrand Total: 1770.00`,
      },
    ],
  });

  assert.equal(resultNoInvOnPage2.proposedGroups.length, 1);
  assert.deepEqual(resultNoInvOnPage2.proposedGroups[0].sourcePageNumbers, [1, 2]);
  assert.equal(resultNoInvOnPage2.proposedGroups[0].pageDecisions[1].decision, 'continuation');
});

// ============================================================================
// SCENARIO 8: Blank or unreadable page between invoices
// ============================================================================
test('8. [Synthetic] Blank or unreadable page between invoices is preserved in order and flagged Needs Review', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-blank-page-between.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nInvoice No: BLK-001\nInvoice Date: 01/08/2026\nGrand Total: 1180.00`,
      },
      {
        pageNumber: 2,
        rawText: '   \n   ',
        pageStatus: 'Failed',
      },
      {
        pageNumber: 3,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_B}\nInvoice No: BLK-002\nInvoice Date: 02/08/2026\nGrand Total: 2360.00`,
      },
    ],
  });

  assert.deepEqual(result.preservedPageNumbers, [1, 2, 3]);
  assert.equal(result.hasBlankOrUnreadablePages, true);
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.proposedGroups.length, 3);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1]);
  assert.deepEqual(result.proposedGroups[1].sourcePageNumbers, [2]);
  assert.deepEqual(result.proposedGroups[2].sourcePageNumbers, [3]);
  assert.equal(result.proposedGroups[1].boundaryDecision, 'ambiguous_needs_review');
  assert.equal(result.proposedGroups[1].needsReview, true);
  assert.equal(result.proposedGroups[1].hasBlankOrUnreadablePage, true);
  assert.equal(result.proposedGroups[0].detectedHeaderSummary.invoiceNumber, 'BLK-001');
  assert.equal(result.proposedGroups[2].detectedHeaderSummary.invoiceNumber, 'BLK-002');
});

// ============================================================================
// SCENARIO 9: Possible second invoice beginning on the same page
// ============================================================================
test('9. [Synthetic] Possible second invoice beginning on the same page returns Needs Review with page number and evidence without cropping', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-two-invoices-same-page.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: [
          'TAX INVOICE',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_A}`,
          'Invoice No: HALF-101',
          'Invoice Date: 05/08/2026',
          '1 | Paper Ream | 4802 | 2 NOS | 300.00 | 600.00',
          'Grand Total: 708.00',
          '--------------------------------------------',
          'TAX INVOICE',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_B}`,
          'Invoice No: HALF-102',
          'Invoice Date: 05/08/2026',
          '1 | Toner Cartridge | 8443 | 1 NOS | 1500.00 | 1500.00',
          'Grand Total: 1770.00',
        ].join('\n'),
      },
    ],
  });

  assert.equal(result.hasMultipleInvoicesOnSamePage, true);
  assert.equal(result.requiresManualReview, true);
  assert.equal(result.proposedGroups.length, 1);
  assert.equal(result.proposedGroups[0].possibleMultipleInvoicesOnSamePage, true);
  assert.equal(
    result.proposedGroups[0].boundaryDecision,
    'multiple_invoices_on_page_needs_review'
  );
  assert.equal(result.proposedGroups[0].needsReview, true);
  assert.ok(
    result.proposedGroups[0].reviewReasons.some(
      (r) => r.includes('Page 1') && r.includes('HALF-101') && r.includes('HALF-102')
    )
  );
});

// ============================================================================
// SCENARIO 10: Missing invoice number and ambiguous boundaries
// ============================================================================
test('10. [Synthetic] Missing invoice number and ambiguous boundaries return Needs Review and do not invent a boundary', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-missing-invno-ambiguous.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: [
          'TAX INVOICE',
          'Synthetic Ambiguous Supplies',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_A}`,
          'Invoice Date: 10/08/2026',
          '1 | Assorted Fasteners | 7318 | 100 NOS | 10.00 | 1000.00',
        ].join('\n'),
      },
      {
        pageNumber: 2,
        rawText: [
          'TAX INVOICE',
          'Synthetic Ambiguous Supplies',
          `Supplier GSTIN: ${SUPPLIER_GSTIN_A}`,
          'Invoice Date: 14/08/2026',
          '1 | Washers Pack | 7318 | 50 NOS | 12.00 | 600.00',
        ].join('\n'),
      },
    ],
  });

  // Must NOT invent a boundary — preserve all pages together and mark Needs Review
  assert.equal(result.proposedGroups.length, 1);
  assert.deepEqual(result.proposedGroups[0].sourcePageNumbers, [1, 2]);
  assert.equal(result.proposedGroups[0].boundaryDecision, 'ambiguous_needs_review');
  assert.equal(result.proposedGroups[0].decisionCategory, 'ambiguous');
  assert.equal(result.proposedGroups[0].needsReview, true);
  assert.equal(result.requiresManualReview, true);
  assert.ok(
    result.proposedGroups[0].reviewReasons.some((r) => /missing invoice number/i.test(r))
  );
});

// ============================================================================
// SCENARIO 11: Correctly decoded IRP QR candidate
// ============================================================================
test('11. [Synthetic] Documented NIC IRP QR candidate decodes fields, matches OCR, and explicitly marks signature NOT verified', () => {
  const irpJwt = buildSyntheticIrpJwt({
    SellerGstin: SUPPLIER_GSTIN_A,
    BuyerGstin: BUYER_GSTIN_A,
    DocNo: 'INV-IRP-2026-011',
    DocTyp: 'INV',
    DocDt: '15/08/2026',
    TotInvVal: 11800,
    ItemCnt: 2,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_A,
    IrnDt: '2026-08-15 11:25:00',
  });

  const candidate = classifyAndParseQrPayload(irpJwt, { pageNumber: 1, regionLabel: 'top_right' });

  assert.equal(candidate.category, 'irp_einvoice_candidate');
  assert.equal(candidate.signatureVerified, false);
  assert.equal(candidate.statusLabel, QR_SIGNATURE_UNVERIFIED_STATUS);
  assert.equal(candidate.irpFields?.supplierGstin, SUPPLIER_GSTIN_A);
  assert.equal(candidate.irpFields?.recipientGstin, BUYER_GSTIN_A);
  assert.equal(candidate.irpFields?.invoiceNumber, 'INV-IRP-2026-011');
  assert.equal(candidate.irpFields?.invoiceDateRaw, '15/08/2026');
  assert.equal(candidate.irpFields?.invoiceDateNormalized, '2026-08-15');
  assert.equal(candidate.irpFields?.documentTypeCode, 'INV');
  assert.equal(candidate.irpFields?.documentTypeLabel, 'Tax Invoice');
  assert.equal(candidate.irpFields?.mainHsnCode, '8471');
  assert.equal(candidate.irpFields?.irn, SYNTHETIC_IRN_A);
  assert.equal(candidate.irpFields?.irnGenerationDate, '2026-08-15 11:25:00');
  assert.equal(candidate.irpFields?.lineItemCount, 2);
  assert.equal(candidate.irpFields?.invoiceValue, 11800);

  const comparison = compareQrEvidenceWithOcr({
    qrCandidates: [candidate],
    ocrFields: {
      supplierGstin: SUPPLIER_GSTIN_A,
      buyerGstin: BUYER_GSTIN_A,
      invoiceNumber: 'INV-IRP-2026-011',
      invoiceDate: '2026-08-15',
      documentType: 'Tax Invoice',
      irn: SYNTHETIC_IRN_A,
      grandTotal: 11800,
      hsnCodes: ['8471'],
    },
  });

  assert.equal(comparison.status, 'matched');
  assert.equal(comparison.signatureVerified, false);
  assert.equal(comparison.needsReview, false);
  assert.equal(comparison.conflictingFields.length, 0);
  assert.ok(comparison.matchedFields.includes('supplierGstin'));
  assert.ok(comparison.matchedFields.includes('invoiceNumber'));
  assert.ok(comparison.matchedFields.includes('irn'));
  assert.ok(comparison.summaryMessage.includes(QR_SIGNATURE_UNVERIFIED_STATUS));
  assert.ok(!/cryptographically verified|irp-verified|authentic/i.test(comparison.summaryMessage));
});

// ============================================================================
// SCENARIO 12: UPI QR must not be classified as an IRP QR
// ============================================================================
test('12. [Synthetic] UPI payment QR is classified as upi_payment and never as IRP e-invoice QR', () => {
  const upiCandidate = classifyAndParseQrPayload(
    'upi://pay?pa=syntheticmerchant@okaxis&pn=Synthetic%20Traders&am=1180.00&cu=INR&tn=INV001',
    { pageNumber: 1, regionLabel: 'bottom_left' }
  );

  assert.equal(upiCandidate.category, 'upi_payment');
  assert.equal(upiCandidate.irpFields, undefined);
  assert.equal(upiCandidate.signatureVerified, false);

  const bharatQrCandidate = classifyAndParseQrPayload(
    '00020101021226380010A0000005240120merchant@icici5204541153033565802IN5912SYNTHETIC6006MUMBAI6304ABCD',
    { pageNumber: 1 }
  );
  assert.equal(bharatQrCandidate.category, 'upi_payment');
  assert.equal(bharatQrCandidate.irpFields, undefined);
});

// ============================================================================
// SCENARIO 13: Unknown QR payload (plain text, URL, and arbitrary non-IRP JSON)
// ============================================================================
test('13. [Synthetic] Unknown QR payloads and arbitrary non-IRP JSON are classified as other_or_unknown', () => {
  const urlQr = classifyAndParseQrPayload('https://example.invalid/warranty/serial/99812');
  assert.equal(urlQr.category, 'other_or_unknown');
  assert.equal(urlQr.irpFields, undefined);

  // Arbitrary JSON MUST NOT be treated as an authenticated IRP e-invoice QR!
  const arbitraryJsonQr = classifyAndParseQrPayload(
    JSON.stringify({
      SellerGstin: SUPPLIER_GSTIN_A,
      DocNo: 'INV-FAKE-01',
      Irn: SYNTHETIC_IRN_A,
    })
  );
  assert.equal(arbitraryJsonQr.category, 'other_or_unknown');
  assert.equal(arbitraryJsonQr.irpFields, undefined);

  // Malformed JWT missing required IRP fields must also be rejected as other_or_unknown
  const nonIrpJwt = buildSyntheticIrpJwt({
    customInvoiceNo: 'INV-999',
    vendorTaxId: SUPPLIER_GSTIN_A,
  });
  const nonIrpJwtCandidate = classifyAndParseQrPayload(nonIrpJwt);
  assert.equal(nonIrpJwtCandidate.category, 'other_or_unknown');
  assert.equal(nonIrpJwtCandidate.irpFields, undefined);
});

// ============================================================================
// SCENARIO 14: QR/OCR GSTIN mismatch
// ============================================================================
test('14. [Synthetic] QR/OCR GSTIN mismatch preserves printed OCR and QR values separately and marks Needs Review', () => {
  const irpJwt = buildSyntheticIrpJwt({
    SellerGstin: SUPPLIER_GSTIN_B, // Conflicts with printed SUPPLIER_GSTIN_A
    BuyerGstin: BUYER_GSTIN_A,
    DocNo: 'INV-MM-014',
    DocTyp: 'INV',
    DocDt: '18/08/2026',
    TotInvVal: 5900,
    ItemCnt: 1,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_A,
    IrnDt: '2026-08-18 09:00:00',
  });
  const qrCandidate = classifyAndParseQrPayload(irpJwt, { pageNumber: 1 });
  const pageQrEvidence: PageQrEvidence = {
    pageNumber: 1,
    attemptsUsed: 1,
    maxAttempts: MAX_QR_DECODE_ATTEMPTS,
    candidates: [qrCandidate],
    irpCandidates: [qrCandidate],
    hasMultipleIrpCandidates: false,
    transientOnly: true,
  };

  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-qr-gstin-mismatch.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_A}\nInvoice No: INV-MM-014\nInvoice Date: 18/08/2026\nGrand Total: 5900.00`,
        qrEvidence: pageQrEvidence,
      },
    ],
  });

  const group = result.proposedGroups[0];
  assert.equal(result.hasQrMismatch, true);
  assert.equal(result.requiresManualReview, true);
  assert.equal(group.needsReview, true);
  assert.equal(group.qrOcrComparison.status, 'mismatch');
  assert.equal(group.qrOcrComparison.signatureVerified, false);
  // Printed OCR GSTIN is preserved — NEVER overwritten by QR value
  assert.equal(group.detectedHeaderSummary.supplierGstin, SUPPLIER_GSTIN_A);
  const gstinConflict = group.qrOcrComparison.conflictingFields.find(
    (c) => c.field === 'supplierGstin'
  );
  assert.ok(gstinConflict);
  assert.equal(gstinConflict.printedValue, SUPPLIER_GSTIN_A);
  assert.equal(gstinConflict.qrValue, SUPPLIER_GSTIN_B);
  assert.ok(group.reviewReasons.some((r) => r.includes('supplierGstin')));
});

// ============================================================================
// SCENARIO 15: QR/OCR invoice-number mismatch
// ============================================================================
test('15. [Synthetic] QR/OCR invoice-number mismatch preserves both values separately and flags Needs Review', () => {
  const irpJwt = buildSyntheticIrpJwt({
    SellerGstin: SUPPLIER_GSTIN_A,
    BuyerGstin: BUYER_GSTIN_A,
    DocNo: 'INV-QR-999', // Conflicts with printed INV-OCR-015
    DocTyp: 'INV',
    DocDt: '19/08/2026',
    TotInvVal: 4720,
    ItemCnt: 1,
    MainHsnCode: '8504',
    Irn: SYNTHETIC_IRN_A,
    IrnDt: '2026-08-19 10:15:00',
  });
  const qrCandidate = classifyAndParseQrPayload(irpJwt, { pageNumber: 1 });
  const pageQrEvidence: PageQrEvidence = {
    pageNumber: 1,
    attemptsUsed: 1,
    maxAttempts: MAX_QR_DECODE_ATTEMPTS,
    candidates: [qrCandidate],
    irpCandidates: [qrCandidate],
    hasMultipleIrpCandidates: false,
    transientOnly: true,
  };

  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-qr-invno-mismatch.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_A}\nInvoice No: INV-OCR-015\nInvoice Date: 19/08/2026\nGrand Total: 4720.00`,
        qrEvidence: pageQrEvidence,
      },
    ],
  });

  const group = result.proposedGroups[0];
  assert.equal(result.hasQrMismatch, true);
  assert.equal(group.needsReview, true);
  assert.equal(group.detectedHeaderSummary.invoiceNumber, 'INV-OCR-015');
  const invConflict = group.qrOcrComparison.conflictingFields.find(
    (c) => c.field === 'invoiceNumber'
  );
  assert.ok(invConflict);
  assert.equal(invConflict.printedValue, 'INV-OCR-015');
  assert.equal(invConflict.qrValue, 'INV-QR-999');
  assert.ok(group.reviewReasons.some((r) => r.includes('invoiceNumber')));
});

// ============================================================================
// SCENARIO 16: Multiple QR candidates on a page (bounded decoding + classification)
// ============================================================================
test('16. [Synthetic] Multiple QR candidates on a page: (a) IRP + UPI handled cleanly with bounded attempts; (b) two distinct IRP QRs trigger Needs Review', () => {
  const irpJwt1 = buildSyntheticIrpJwt({
    SellerGstin: SUPPLIER_GSTIN_A,
    BuyerGstin: BUYER_GSTIN_A,
    DocNo: 'INV-MULTIQR-01',
    DocTyp: 'INV',
    DocDt: '20/08/2026',
    TotInvVal: 1180,
    ItemCnt: 1,
    MainHsnCode: '8471',
    Irn: SYNTHETIC_IRN_A,
    IrnDt: '2026-08-20 12:00:00',
  });
  const upiUri = 'upi://pay?pa=alpha@okhdfcbank&pn=Alpha&am=1180&cu=INR';

  // (a) Test bounded decodeQrCodesFromImageData detecting both IRP QR and UPI QR on the same canvas buffer
  let decoderCalls = 0;
  const mockMultiDecoder: JsQrDecoderFn = () => {
    decoderCalls++;
    if (decoderCalls === 1) return makeMockQrCodeResult(irpJwt1, 100, 10, 40);
    if (decoderCalls === 2) return makeMockQrCodeResult(upiUri, 10, 100, 40);
    return null;
  };
  const syntheticRgba = new Uint8ClampedArray(200 * 200 * 4).fill(255);
  const pageQr = decodeQrCodesFromImageData(
    { data: syntheticRgba, width: 200, height: 200 },
    { pageNumber: 1, maxAttempts: 5, decoder: mockMultiDecoder }
  );

  assert.ok(pageQr.attemptsUsed <= 5);
  assert.ok(pageQr.attemptsUsed <= MAX_QR_DECODE_ATTEMPTS);
  assert.equal(pageQr.candidates.length, 2);
  assert.equal(pageQr.irpCandidates.length, 1);
  assert.equal(pageQr.hasMultipleIrpCandidates, false);
  assert.equal(pageQr.candidates[0].category, 'irp_einvoice_candidate');
  assert.equal(pageQr.candidates[1].category, 'upi_payment');
  assert.equal(pageQr.transientOnly, true);

  const cleanResult = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-irp-plus-upi.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_A}\nInvoice No: INV-MULTIQR-01\nInvoice Date: 20/08/2026\nGrand Total: 1180.00`,
        qrEvidence: pageQr,
      },
    ],
  });
  assert.equal(cleanResult.proposedGroups[0].qrOcrComparison.status, 'matched');
  assert.equal(cleanResult.proposedGroups[0].needsReview, false);

  // (b) Two distinct IRP e-invoice QRs on the SAME page must trigger Needs Review & same-page multi-invoice flag
  const irpJwt2 = buildSyntheticIrpJwt({
    SellerGstin: SUPPLIER_GSTIN_B,
    BuyerGstin: BUYER_GSTIN_B,
    DocNo: 'INV-MULTIQR-02',
    DocTyp: 'INV',
    DocDt: '20/08/2026',
    TotInvVal: 2360,
    ItemCnt: 1,
    MainHsnCode: '8504',
    Irn: SYNTHETIC_IRN_B,
    IrnDt: '2026-08-20 12:05:00',
  });
  const twoIrpQrPage: PageQrEvidence = {
    pageNumber: 1,
    attemptsUsed: 2,
    maxAttempts: MAX_QR_DECODE_ATTEMPTS,
    candidates: [
      classifyAndParseQrPayload(irpJwt1, { pageNumber: 1, candidateIndex: 0 }),
      classifyAndParseQrPayload(irpJwt2, { pageNumber: 1, candidateIndex: 1 }),
    ],
    irpCandidates: [
      classifyAndParseQrPayload(irpJwt1, { pageNumber: 1, candidateIndex: 0 }),
      classifyAndParseQrPayload(irpJwt2, { pageNumber: 1, candidateIndex: 1 }),
    ],
    hasMultipleIrpCandidates: true,
    transientOnly: true,
  };

  const conflictMultiIrp = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-two-irp-qrs-same-page.pdf',
    pages: [
      {
        pageNumber: 1,
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nInvoice No: INV-MULTIQR-01\nInvoice Date: 20/08/2026\nGrand Total: 1180.00`,
        qrEvidence: twoIrpQrPage,
      },
    ],
  });
  assert.equal(conflictMultiIrp.hasMultipleInvoicesOnSamePage, true);
  assert.equal(conflictMultiIrp.hasQrMismatch, true);
  assert.equal(conflictMultiIrp.requiresManualReview, true);
  assert.equal(conflictMultiIrp.proposedGroups[0].needsReview, true);
  assert.equal(conflictMultiIrp.proposedGroups[0].qrOcrComparison.status, 'multiple_irp_qrs');
});

// ============================================================================
// SCENARIO 17: Page-order preservation and source-page provenance
// ============================================================================
test('17. [Synthetic] Page-order preservation, verbatim raw OCR retention, and source-page line-item provenance', () => {
  const rawP1 = `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nInvoice No: PROV-1\nInvoice Date: 01/09/2026\n1 | Widget One | 8471 | 1 NOS | 1000 | 1000`;
  const rawP2 = `Continued\nInvoice No: PROV-1\n2 | Widget Two | 8471 | 2 NOS | 500 | 1000\nGrand Total: 2360.00`;
  const rawP3 = `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_B}\nInvoice No: PROV-2\nInvoice Date: 02/09/2026\n1 | Cable Drum | 8544 | 1 NOS | 2000 | 2000\nGrand Total: 2360.00`;

  // Pass pages intentionally out-of-order to prove sorting & provenance preservation
  const unorderedPages: InvoiceBoundaryPageInput[] = [
    {
      pageNumber: 3,
      rawText: rawP3,
      lineItemProvenance: [{ pageNumber: 3, rowIndex: 2, itemName: 'Cable Drum', hsnSac: '8544' }],
    },
    {
      pageNumber: 1,
      rawText: rawP1,
      lineItemProvenance: [{ pageNumber: 1, rowIndex: 0, itemName: 'Widget One', hsnSac: '8471' }],
    },
    {
      pageNumber: 2,
      rawText: rawP2,
      lineItemProvenance: [{ pageNumber: 2, rowIndex: 1, itemName: 'Widget Two', hsnSac: '8471' }],
    },
  ];

  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-provenance-pack.pdf',
    sourceFileId: 'file-id-synth-17',
    pages: unorderedPages,
  });

  assert.deepEqual(result.preservedPageNumbers, [1, 2, 3]);
  assert.equal(result.proposedGroups.length, 2);

  const g1 = result.proposedGroups[0];
  const g2 = result.proposedGroups[1];
  assert.equal(g1.sourceFileName, 'synthetic-provenance-pack.pdf');
  assert.equal(g1.sourceFileId, 'file-id-synth-17');
  assert.deepEqual(g1.sourcePageNumbers, [1, 2]);
  assert.equal(g1.pageRawTexts[1], rawP1);
  assert.equal(g1.pageRawTexts[2], rawP2);
  assert.deepEqual(
    g1.lineItemProvenance.map((li) => ({ page: li.pageNumber, name: li.itemName })),
    [
      { page: 1, name: 'Widget One' },
      { page: 2, name: 'Widget Two' },
    ]
  );

  assert.equal(g2.sourceFileName, 'synthetic-provenance-pack.pdf');
  assert.deepEqual(g2.sourcePageNumbers, [3]);
  assert.equal(g2.pageRawTexts[3], rawP3);
  assert.deepEqual(
    g2.lineItemProvenance.map((li) => ({ page: li.pageNumber, name: li.itemName })),
    [{ page: 3, name: 'Cable Drum' }]
  );
});

// ============================================================================
// SCENARIO 18: Manual review is required when confidence is insufficient
// ============================================================================
test('18. [Synthetic] Manual review is required when page status is Needs Review or boundary confidence is insufficient', () => {
  const result = detectInvoiceBoundaries({
    sourceFileName: 'synthetic-low-confidence.pdf',
    pages: [
      {
        pageNumber: 1,
        pageStatus: 'Needs Review',
        extractionSource: 'tesseract_fallback',
        rawText: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nInvoice No: LOWCONF-01\nInvoice Date: 10/09/2026\n1 | Noisy Scan Item | 8471 | 1 NOS | 500 | 500`,
      },
      {
        pageNumber: 2,
        pageStatus: 'Completed',
        extractionSource: 'embedded_pdf_text',
        rawText: `Continued\nInvoice No: LOWCONF-01\nGrand Total: 590.00`,
      },
    ],
  });

  assert.equal(result.requiresManualReview, true);
  assert.equal(result.proposedGroups[0].needsReview, true);
  assert.equal(result.proposedGroups[0].decisionCategory, 'low');
  assert.ok(
    result.proposedGroups[0].reviewReasons.some((r) => r.includes('Page 1 (Needs Review)'))
  );
});

// ============================================================================
// INVARIANT CHECK: Day 5 integration + manual edits + Day 4 math protection
// ============================================================================
test('19. [Synthetic] Day 5 multipage output integrates cleanly without overwriting raw OCR, manual edits, or Day 4 line-item math', async () => {
  const pageTexts: Record<number, string> = {
    1: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_A}\nBuyer GSTIN: ${BUYER_GSTIN_A}\nInvoice No: INT-2026-01\nInvoice Date: 25/09/2026\n1 | Synthetic Component A | 8471 | 2 NOS | 1000.00 | 2000.00`,
    2: `TAX INVOICE\nSupplier GSTIN: ${SUPPLIER_GSTIN_B}\nBuyer GSTIN: ${BUYER_GSTIN_B}\nInvoice No: INT-2026-02\nInvoice Date: 26/09/2026\n1 | Synthetic Component B | 8504 | 1 NOS | 3000.00 | 3000.00`,
  };

  const multipageResult = await processMultipagePdfDocument(
    {
      getPageCount: () => 2,
      extractEmbeddedPage: async (pageNumber) => ({
        pageEvidence: {
          pageNumber,
          pageWidth: 595,
          pageHeight: 842,
          coordinateSystem: 'pdf_points_bottom_left',
          tokens: [],
          lines: [
            {
              pageNumber,
              text: pageTexts[pageNumber],
              y: 700,
              boundingBox: {
                x: 40,
                y: 700,
                width: 480,
                height: 14,
                coordinateSystem: 'pdf_points_bottom_left',
                pageWidth: 595,
                pageHeight: 842,
              },
              tokens: [],
            },
          ],
          formattedText: pageTexts[pageNumber],
        },
        formattedText: pageTexts[pageNumber],
      }),
      renderPageToImage: async () => {
        throw new Error('Should not render image for embedded-text pages');
      },
    },
    {
      fileName: 'synthetic-day5-day6-bridge.pdf',
      callCloudOcrForPage: async () => {
        throw new Error('Should not call Cloud OCR for embedded-text pages');
      },
      runLocalTesseractForPage: async () => {
        throw new Error('Should not call Tesseract for embedded-text pages');
      },
    }
  );

  const boundaryInput = buildBoundaryInputsFromMultipageResult({
    multipageResult,
    items: [
      { itemName: 'Synthetic Component A', hsnSac: '8471', taxableValue: 2000, lineTotal: 2360 },
      { itemName: 'Synthetic Component B', hsnSac: '8504', taxableValue: 3000, lineTotal: 3540 },
    ],
    rowProvenance: [
      {
        rowIndex: 0,
        sourceLayer: 'pdf_text_layer',
        pageNumber: 1,
        rawLines: ['1 | Synthetic Component A | 8471 | 2 NOS | 1000.00 | 2000.00'],
        evidenceVerification: 'exact_text_match',
        confidenceSource: 'unavailable',
        missingSourceFields: [],
        wrappedLineCount: 0,
        isPageContinuation: false,
      },
      {
        rowIndex: 1,
        sourceLayer: 'pdf_text_layer',
        pageNumber: 2,
        rawLines: ['1 | Synthetic Component B | 8504 | 1 NOS | 3000.00 | 3000.00'],
        evidenceVerification: 'exact_text_match',
        confidenceSource: 'unavailable',
        missingSourceFields: [],
        wrappedLineCount: 0,
        isPageContinuation: true,
      },
    ],
  });

  const boundaryResult = detectInvoiceBoundaries(boundaryInput);
  assert.equal(boundaryResult.proposedGroups.length, 2);
  // Raw OCR text from Day 5 is untouched and preserved verbatim
  assert.equal(boundaryResult.proposedGroups[0].pageRawTexts[1], pageTexts[1]);
  assert.equal(boundaryResult.proposedGroups[1].pageRawTexts[2], pageTexts[2]);
  assert.equal(boundaryResult.transientOnly, true);

  // Verify manually edited items are still preserved by Day 4 helper
  const manuallyEditedItems = [
    {
      id: 'item-1',
      itemName: 'Manually Approved Component A',
      hsnSac: '8471',
      quantity: 2,
      unit: 'NOS',
      unitPrice: 1000,
      discount: 0,
      taxableValue: 2000,
      gstRate: 18,
      cgstAmount: 180,
      sgstAmount: 180,
      igstAmount: 0,
      lineTotal: 2360,
      extraColumns: {},
    },
  ];
  const merged = mergeReconstructedItemsWithManualEdits({
    incomingItems: [
      {
        ...manuallyEditedItems[0],
        itemName: 'Rescanned Raw Component A',
      },
    ],
    currentItems: manuallyEditedItems,
    currentEvidence: {
      'items[0]': {
        sourceLayer: 'manual_edit',
        evidenceVerification: 'unavailable',
        confidenceSource: 'unavailable',
        isCalibrated: false,
        userEdited: true,
      },
    },
    isSameDraftRescan: true,
  });
  assert.equal(merged[0].itemName, 'Manually Approved Component A');

  // Verify deterministic GST arithmetic remains intact
  const recon = reconcileInvoiceLineItems({
    items: manuallyEditedItems,
    subtotal: 2000,
    cgstAmount: 180,
    sgstAmount: 180,
    igstAmount: 0,
    taxAmount: 360,
    grandTotal: 2360,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });
  assert.equal(recon.needsReview, false);
  assert.equal(recon.mismatchCount, 0);
  assert.equal(recon.sums.expectedInvoiceGrandTotal, 2360);
});
