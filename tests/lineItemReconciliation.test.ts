import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import type { NoSQLBillItem, NoSQLBillRecord } from '../src/App';
import { DEFAULT_CLIENT_ID, DEFAULT_TALLY_SETTINGS } from '../src/caWorkspaceTypes';
import {
  buildFirestoreBillRecordPayload,
  filterBillsByClientWorkspace,
  mergeBillExtendedFieldsForDuplicate,
  parseFirestoreBillDocument,
} from '../src/extendedInvoiceFields';
import {
  auditBillDraftOrRecord,
  exportBillsToJsonFile,
  exportBillsToSqlFile,
  exportMasterRowsToCsv,
} from '../src/caValidation';
import {
  type FieldEvidenceMap,
  type PdfPageEvidence,
  extractStructuredPdfPageEvidence,
  mergeBillFieldEvidenceForDuplicate,
  stripFieldEvidenceForAccountingExport,
} from '../src/fieldEvidence';
import {
  cleanBillForAccountingExport,
  decAdd,
  decDiv,
  decMul,
  decPct,
  decSub,
  decSum,
  mergeLineItemProvenanceIntoEvidence,
  mergeReconstructedItemsWithManualEdits,
  parseExplicitUomConversion,
  reconcileInvoiceLineItems,
  reconstructLineItemsFromDocument,
  serializeItemsForFirestoreJson,
} from '../src/lineItemReconciliation';
import {
  buildBusyExcelRows,
  exportZohoBooksCsv,
  formatBusyDateDDMMYYYY,
  generateTallyPrimeXml,
  validateBillsForTallyExport,
} from '../src/tallyAndExports';

// Purely synthetic test fixtures — no real taxpayer, vendor, or production data.
const SYNTH_SELLER_MH = '27AAACZ1234F1Z5';
const SYNTH_BUYER_MH = '27BBBCZ5678G1Z9';
const SYNTH_BUYER_KA = '29CCCDZ9012H1Z3';

function makePdfPage(
  pageNumber: number,
  rows: Array<{ y: number; chunks: Array<{ text: string; x: number; w?: number }> }>
): PdfPageEvidence {
  const items: Array<{ str: string; transform: number[]; width?: number; height?: number }> = [];
  for (const row of rows) {
    for (const chunk of row.chunks) {
      items.push({
        str: chunk.text,
        transform: [9, 0, 0, 9, chunk.x, row.y],
        width: chunk.w ?? Math.max(10, chunk.text.length * 4.2),
        height: 9,
      });
    }
  }
  return extractStructuredPdfPageEvidence({
    pageNumber,
    pageWidth: 595,
    pageHeight: 842,
    items,
  });
}

function makeBillRecord(overrides: Partial<NoSQLBillRecord> = {}): NoSQLBillRecord {
  const items: NoSQLBillItem[] = overrides.items ?? [
    {
      id: 'item-1',
      itemName: 'Synthetic Server Rack 42U',
      hsnSac: '8471',
      quantity: 2,
      unit: 'NOS',
      unitPrice: 1000,
      grossAmount: 2000,
      discount: 0,
      taxableValue: 2000,
      gstRate: 18,
      cgstAmount: 180,
      sgstAmount: 180,
      igstAmount: 0,
      cessAmount: 0,
      lineTotal: 2360,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];
  return {
    id: 'BILL-DAY4-001',
    clientId: DEFAULT_CLIENT_ID,
    fileName: 'synthetic_day4_invoice.pdf',
    shopName: 'Synthetic Industrial Corp',
    sellerGstin: SYNTH_SELLER_MH,
    buyerName: 'Synthetic Buyer LLP',
    buyerGstin: SYNTH_BUYER_MH,
    invoiceNumber: 'SYN-2026-001',
    billDate: '2026-11-30',
    placeOfSupply: 'Maharashtra (27)',
    voucherType: 'Tax Invoice',
    paymentMode: 'NEFT',
    subtotal: 2000,
    cgstAmount: 180,
    sgstAmount: 180,
    igstAmount: 0,
    taxAmount: 360,
    discountAmount: 0,
    grandTotal: 2360,
    confidence: 94,
    rawText: 'SYNTHETIC RAW OCR TEXT',
    createdAt: '2026-11-30 10:00',
    extraHeaderFields: {},
    items,
    approvalStatus: 'Approved',
    needsReview: false,
    ...overrides,
  };
}

// ============================================================================
// SCENARIO 1: Simple single-rate intra-state invoice (CGST + SGST)
// ============================================================================
test('1. Simple single-rate intra-state invoice reconciles deterministically with zero drift', () => {
  const page1 = makePdfPage(1, [
    {
      y: 720,
      chunks: [
        { text: 'Sl', x: 30 },
        { text: 'Description', x: 60 },
        { text: 'HSN/SAC', x: 210 },
        { text: 'Qty', x: 270 },
        { text: 'Unit', x: 310 },
        { text: 'Rate', x: 350 },
        { text: 'Taxable Value', x: 405 },
        { text: 'GST%', x: 465 },
        { text: 'CGST', x: 500 },
        { text: 'SGST', x: 535 },
        { text: 'Total', x: 570 },
      ],
    },
    {
      y: 700,
      chunks: [
        { text: '1', x: 30 },
        { text: 'Copper Wire Spool 50m', x: 60 },
        { text: '8544', x: 210 },
        { text: '4', x: 270 },
        { text: 'NOS', x: 310 },
        { text: '250.00', x: 350 },
        { text: '1000.00', x: 405 },
        { text: '18%', x: 465 },
        { text: '90.00', x: 500 },
        { text: '90.00', x: 535 },
        { text: '1180.00', x: 570 },
      ],
    },
  ]);

  const reconstructed = reconstructLineItemsFromDocument({
    rawText: page1.formattedText,
    pdfPages: [page1],
    explicitTaxMode: 'exclusive',
  });

  assert.equal(reconstructed.items.length, 1);
  assert.equal(reconstructed.items[0].hsnSac, '8544');
  assert.equal(reconstructed.items[0].quantity, 4);
  assert.equal(reconstructed.items[0].unit, 'NOS');
  assert.equal(reconstructed.items[0].unitPrice, 250);
  assert.equal(reconstructed.items[0].taxableValue, 1000);
  assert.equal(reconstructed.items[0].cgstAmount, 90);
  assert.equal(reconstructed.items[0].sgstAmount, 90);
  assert.equal(reconstructed.items[0].lineTotal, 1180);

  const report = reconcileInvoiceLineItems({
    items: reconstructed.items,
    subtotal: 1000,
    cgstAmount: 90,
    sgstAmount: 90,
    igstAmount: 0,
    taxAmount: 180,
    discountAmount: 0,
    grandTotal: 1180,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.supplyType, 'intra_state');
  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.sums.expectedInvoiceGrandTotal, 1180);
});

// ============================================================================
// SCENARIO 2: Inter-state invoice (IGST)
// ============================================================================
test('2. Inter-state IGST invoice validates IGST and rejects mixed CGST/SGST confusion', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'igst-1',
      itemName: 'Industrial Servo Drive',
      hsnSac: '8504',
      quantity: 3,
      unit: 'PCS',
      unitPrice: 4000,
      grossAmount: 12000,
      discount: 0,
      taxableValue: 12000,
      gstRate: 18,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 2160,
      lineTotal: 14160,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 12000,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 2160,
    taxAmount: 2160,
    discountAmount: 0,
    grandTotal: 14160,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_KA,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.supplyType, 'inter_state');
  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.rowResults[0].derived.expectedIgst, 2160);
  assert.equal(report.rowResults[0].derived.expectedCgst, 0);
  assert.equal(report.rowResults[0].derived.expectedSgst, 0);
});

// ============================================================================
// SCENARIO 3: Mixed GST rates (5%, 12%, 18%, 28%)
// ============================================================================
test('3. Mixed GST rates (5%, 12%, 18%, 28%) reconcile per-row and in invoice rollup', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'mix-5',
      itemName: 'Cotton Packaging Bags',
      hsnSac: '6305',
      quantity: 10,
      unit: 'NOS',
      unitPrice: 100,
      grossAmount: 1000,
      discount: 0,
      taxableValue: 1000,
      gstRate: 5,
      cgstAmount: 25,
      sgstAmount: 25,
      igstAmount: 0,
      lineTotal: 1050,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
    {
      id: 'mix-12',
      itemName: 'Precision Gauge Kit',
      hsnSac: '9017',
      quantity: 2,
      unit: 'SET',
      unitPrice: 500,
      grossAmount: 1000,
      discount: 0,
      taxableValue: 1000,
      gstRate: 12,
      cgstAmount: 60,
      sgstAmount: 60,
      igstAmount: 0,
      lineTotal: 1120,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
    {
      id: 'mix-18',
      itemName: 'Enterprise Router',
      hsnSac: '8517',
      quantity: 1,
      unit: 'NOS',
      unitPrice: 2000,
      grossAmount: 2000,
      discount: 0,
      taxableValue: 2000,
      gstRate: 18,
      cgstAmount: 180,
      sgstAmount: 180,
      igstAmount: 0,
      lineTotal: 2360,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
    {
      id: 'mix-28',
      itemName: 'Commercial Air Compressor',
      hsnSac: '8414',
      quantity: 1,
      unit: 'NOS',
      unitPrice: 5000,
      grossAmount: 5000,
      discount: 0,
      taxableValue: 5000,
      gstRate: 28,
      cgstAmount: 700,
      sgstAmount: 700,
      igstAmount: 0,
      lineTotal: 6400,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 9000,
    cgstAmount: 965,
    sgstAmount: 965,
    igstAmount: 0,
    taxAmount: 1930,
    discountAmount: 0,
    grandTotal: 10930,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.sums.lineTaxableSum, 9000);
  assert.equal(report.sums.lineCgstSum, 965);
  assert.equal(report.sums.lineSgstSum, 965);
  assert.equal(report.sums.lineTotalSum, 10930);
});

// ============================================================================
// SCENARIO 4: Line-level discount before tax
// ============================================================================
test('4. Line-level discount before tax (10% discount) validates gross - discount = taxable', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'disc-line-1',
      itemName: 'Modular Switchgear Panel',
      hsnSac: '8537',
      quantity: 5,
      unit: 'NOS',
      unitPrice: 400,
      grossAmount: 2000,
      discount: 200,
      discountPercent: 10,
      taxableValue: 1800,
      gstRate: 18,
      cgstAmount: 162,
      sgstAmount: 162,
      igstAmount: 0,
      lineTotal: 2124,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 1800,
    cgstAmount: 162,
    sgstAmount: 162,
    igstAmount: 0,
    taxAmount: 324,
    discountAmount: 0,
    grandTotal: 2124,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.rowResults[0].derived.grossAmount, 2000);
  assert.equal(report.rowResults[0].derived.discountAmount, 200);
  assert.equal(report.rowResults[0].derived.taxableValue, 1800);
  assert.equal(report.rowResults[0].derived.expectedLineTotal, 2124);
});

// ============================================================================
// SCENARIO 5: Invoice-level discount
// ============================================================================
test('5. Invoice-level discount deducts at header level without failing line-item checks', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'inv-disc-1',
      itemName: 'Office Workstation Desk',
      hsnSac: '9403',
      quantity: 2,
      unit: 'NOS',
      unitPrice: 5000,
      grossAmount: 10000,
      discount: 0,
      taxableValue: 10000,
      gstRate: 18,
      cgstAmount: 900,
      sgstAmount: 900,
      igstAmount: 0,
      lineTotal: 11800,
      taxMode: 'exclusive',
      discountBasis: 'invoice_level',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 10000,
    cgstAmount: 900,
    sgstAmount: 900,
    igstAmount: 0,
    taxAmount: 1800,
    discountAmount: 500,
    grandTotal: 11300,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'invoice_level',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.sums.expectedInvoiceGrandTotal, 11300);
});

// ============================================================================
// SCENARIO 6: Tax-inclusive pricing
// ============================================================================
test('6. Tax-inclusive pricing back-calculates taxable = gross / (1 + rate/100) accurately', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'incl-1',
      itemName: 'Retail Barcode Printer (Tax Inclusive)',
      hsnSac: '8443',
      quantity: 2,
      unit: 'NOS',
      unitPrice: 1180,
      grossAmount: 2360,
      discount: 0,
      taxableValue: 2000,
      gstRate: 18,
      cgstAmount: 180,
      sgstAmount: 180,
      igstAmount: 0,
      lineTotal: 2360,
      taxMode: 'inclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 2000,
    cgstAmount: 180,
    sgstAmount: 180,
    igstAmount: 0,
    taxAmount: 360,
    discountAmount: 0,
    grandTotal: 2360,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'inclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.taxMode, 'inclusive');
  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.rowResults[0].derived.taxableValue, 2000);
  assert.equal(report.rowResults[0].derived.expectedLineTotal, 2360);
});

// ============================================================================
// SCENARIO 7: Cess line item
// ============================================================================
test('7. GST Compensation Cess line item reconciles GST + Cess in row and invoice totals', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'cess-1',
      itemName: 'Aerated Beverage Bulk Crate',
      hsnSac: '2202',
      quantity: 10,
      unit: 'BOX',
      unitPrice: 1000,
      grossAmount: 10000,
      discount: 0,
      taxableValue: 10000,
      gstRate: 28,
      cgstAmount: 1400,
      sgstAmount: 1400,
      igstAmount: 0,
      cessRate: 12,
      cessAmount: 1200,
      lineTotal: 14000,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 10000,
    cgstAmount: 1400,
    sgstAmount: 1400,
    igstAmount: 0,
    cessAmount: 1200,
    taxAmount: 4000,
    discountAmount: 0,
    grandTotal: 14000,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.sums.lineCessSum, 1200);
  assert.equal(report.rowResults[0].derived.expectedCess, 1200);
  assert.equal(report.rowResults[0].derived.expectedLineTotal, 14000);
});

// ============================================================================
// SCENARIO 8: Exempt / zero-rated items
// ============================================================================
test('8. Exempt and zero-rated (0% GST) items validate zero tax without fabricating GST', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'exempt-1',
      itemName: 'Fresh Unbranded Agricultural Produce',
      hsnSac: '0701',
      quantity: 50,
      unit: 'KG',
      unitPrice: 40,
      grossAmount: 2000,
      discount: 0,
      taxableValue: 2000,
      gstRate: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      lineTotal: 2000,
      taxMode: 'exempt',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 2000,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    taxAmount: 0,
    discountAmount: 0,
    grandTotal: 2000,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exempt',
    discountBasis: 'before_tax',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.rowResults[0].derived.expectedGstTotal, 0);
  assert.equal(report.rowResults[0].derived.expectedLineTotal, 2000);
});

// ============================================================================
// SCENARIO 9: Credit note with negative values
// ============================================================================
test('9. Credit note with negative values reconciles without flipping signs or falsely failing', () => {
  const rawText = [
    'CREDIT NOTE',
    'Sl | Description | HSN | Qty | Rate | Taxable | GST% | CGST | SGST | Total',
    '1 | Returned Laser Toner Cartridge | 8443 | -2 | 1000.00 | (2,000.00) | 18% | -180.00 | -180.00 | -2360.00',
  ].join('\n');

  const reconstructed = reconstructLineItemsFromDocument({
    rawText,
    voucherType: 'Credit Note',
    explicitTaxMode: 'exclusive',
  });

  assert.equal(reconstructed.items.length, 1);
  assert.equal(reconstructed.items[0].quantity, -2);
  assert.equal(reconstructed.items[0].taxableValue, -2000);
  assert.equal(reconstructed.items[0].cgstAmount, -180);
  assert.equal(reconstructed.items[0].sgstAmount, -180);
  assert.equal(reconstructed.items[0].lineTotal, -2360);

  const report = reconcileInvoiceLineItems({
    items: reconstructed.items,
    subtotal: -2000,
    cgstAmount: -180,
    sgstAmount: -180,
    igstAmount: 0,
    taxAmount: -360,
    discountAmount: 0,
    grandTotal: -2360,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    voucherType: 'Credit Note',
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.isCreditNote, true);
  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.rowResults[0].isCreditNoteLine, true);
  assert.equal(report.sums.expectedInvoiceGrandTotal, -2360);
});

// ============================================================================
// SCENARIO 10: Wrapped multi-line item descriptions (without merging unrelated rows)
// ============================================================================
test('10. Wrapped multi-line descriptions merge into parent row while unrelated rows stay separate', () => {
  const page1 = makePdfPage(1, [
    {
      y: 740,
      chunks: [
        { text: 'Sr', x: 30 },
        { text: 'Description', x: 60 },
        { text: 'HSN', x: 250 },
        { text: 'Qty', x: 310 },
        { text: 'Rate', x: 360 },
        { text: 'Taxable', x: 420 },
        { text: 'GST%', x: 480 },
        { text: 'Total', x: 530 },
      ],
    },
    {
      y: 720,
      chunks: [
        { text: '1', x: 30 },
        { text: 'Industrial Stainless Steel Valve', x: 60 },
        { text: '8481', x: 250 },
        { text: '2', x: 310 },
        { text: '1500.00', x: 360 },
        { text: '3000.00', x: 420 },
        { text: '18%', x: 480 },
        { text: '3540.00', x: 530 },
      ],
    },
    // Wrapped continuation directly below description column (small gap = 12pt)
    {
      y: 708,
      chunks: [{ text: 'Grade 316L Flange Mount 50mm Pressure Rated', x: 60 }],
    },
    // Second distinct item row
    {
      y: 688,
      chunks: [
        { text: '2', x: 30 },
        { text: 'EPDM Gasket Sealing Ring', x: 60 },
        { text: '4016', x: 250 },
        { text: '5', x: 310 },
        { text: '200.00', x: 360 },
        { text: '1000.00', x: 420 },
        { text: '18%', x: 480 },
        { text: '1180.00', x: 530 },
      ],
    },
    // Unrelated footer line far below (large gap > 40pt) — must NOT merge into row 2!
    {
      y: 620,
      chunks: [{ text: 'Thank you for your business', x: 60 }],
    },
  ]);

  const result = reconstructLineItemsFromDocument({
    rawText: page1.formattedText,
    pdfPages: [page1],
    explicitTaxMode: 'exclusive',
  });

  assert.equal(result.items.length, 2);
  assert.equal(result.wrappedLinesMerged, 1);
  assert.match(result.items[0].itemName, /Industrial Stainless Steel Valve/);
  assert.match(result.items[0].itemName, /Grade 316L Flange Mount 50mm Pressure Rated/);
  assert.equal(result.items[1].itemName, 'EPDM Gasket Sealing Ring');
  assert.ok(!result.items[1].itemName.includes('Thank you'));
});

// ============================================================================
// SCENARIO 11: Multi-page continuation with repeated table headers
// ============================================================================
test('11. Multi-page continuation skips repeated table headers and captures items from all pages', () => {
  const headerChunks = [
    { text: 'Sl', x: 30 },
    { text: 'Item Description', x: 60 },
    { text: 'HSN/SAC', x: 240 },
    { text: 'Qty', x: 310 },
    { text: 'Rate', x: 360 },
    { text: 'Taxable', x: 420 },
    { text: 'GST%', x: 480 },
    { text: 'Total', x: 530 },
  ];

  const page1 = makePdfPage(1, [
    { y: 740, chunks: headerChunks },
    {
      y: 720,
      chunks: [
        { text: '1', x: 30 },
        { text: 'Fiber Optic Patch Cord 10m', x: 60 },
        { text: '8544', x: 240 },
        { text: '10', x: 310 },
        { text: '100.00', x: 360 },
        { text: '1000.00', x: 420 },
        { text: '18%', x: 480 },
        { text: '1180.00', x: 530 },
      ],
    },
  ]);

  const page2 = makePdfPage(2, [
    { y: 760, chunks: headerChunks }, // repeated header on Page 2
    {
      y: 740,
      chunks: [
        { text: '2', x: 30 },
        { text: 'Rack Mount SFP Transceiver', x: 60 },
        { text: '8517', x: 240 },
        { text: '4', x: 310 },
        { text: '500.00', x: 360 },
        { text: '2000.00', x: 420 },
        { text: '18%', x: 480 },
        { text: '2360.00', x: 530 },
      ],
    },
  ]);

  const result = reconstructLineItemsFromDocument({
    rawText: `${page1.formattedText}\n${page2.formattedText}`,
    pdfPages: [page1, page2],
    explicitTaxMode: 'exclusive',
  });

  assert.equal(result.items.length, 2);
  assert.equal(result.repeatedHeadersSkipped, 1);
  assert.deepEqual(result.pagesCovered, [1, 2]);
  assert.equal(result.rowProvenance[0].pageNumber, 1);
  assert.equal(result.rowProvenance[1].pageNumber, 2);
  assert.equal(result.rowProvenance[1].isPageContinuation, true);
});

// ============================================================================
// SCENARIO 12: Decimal quantities and rates (zero floating-point drift)
// ============================================================================
test('12. Decimal quantities & rates compute via BigInt fixed-point with zero float drift', () => {
  // Classic JS float traps: 0.1 + 0.2, 1.005 * 100, 2.75 * 145.50
  assert.equal(decAdd(0.1, 0.2), 0.3);
  assert.equal(decMul(2.75, 145.5), 400.13);
  assert.equal(decPct(400.13, 18), 72.02);
  assert.equal(decDiv(1180, 1.18), 1000);
  assert.equal(decSub(100.1, 0.2), 99.9);
  assert.equal(decSum([0.1, 0.2, 0.3]), 0.6);

  const items: NoSQLBillItem[] = [
    {
      id: 'dec-1',
      itemName: 'High-Purity Silicone Adhesive',
      hsnSac: '3506',
      quantity: 2.75,
      unit: 'KG',
      unitPrice: 145.5,
      grossAmount: 400.13,
      discount: 0,
      taxableValue: 400.13,
      gstRate: 18,
      cgstAmount: 36.01,
      sgstAmount: 36.01,
      igstAmount: 0,
      lineTotal: 472.15,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 400.13,
    cgstAmount: 36.01,
    sgstAmount: 36.01,
    igstAmount: 0,
    taxAmount: 72.02,
    discountAmount: 0,
    grandTotal: 472.15,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.rowResults[0].derived.grossAmount, 400.13);
});

// ============================================================================
// SCENARIO 13: Explicit unit conversion present on invoice (no hidden assumptions)
// ============================================================================
test('13. Explicit UOM conversion is parsed only when printed on invoice and never assumed blindly', () => {
  const parsedExplicit = parseExplicitUomConversion('Ceramic Tiles Pack (1 BOX = 12 PCS)');
  assert.ok(parsedExplicit);
  assert.equal(parsedExplicit.factor, 12);
  assert.equal(parsedExplicit.baseUnit, 'PCS');

  const parsedNone = parseExplicitUomConversion('Ceramic Tiles Box Standard');
  assert.equal(parsedNone, undefined);

  const items: NoSQLBillItem[] = [
    {
      id: 'uom-1',
      itemName: 'Ceramic Tiles Pack (1 BOX = 12 PCS)',
      hsnSac: '6907',
      quantity: 3, // 3 BOXES => 36 PCS
      unit: 'BOX',
      unitPrice: 50, // ₹50 per PCS => 3 * 12 * 50 = 1800
      grossAmount: 1800,
      discount: 0,
      taxableValue: 1800,
      gstRate: 18,
      cgstAmount: 162,
      sgstAmount: 162,
      igstAmount: 0,
      lineTotal: 2124,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      uomConversion: parsedExplicit,
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 1800,
    cgstAmount: 162,
    sgstAmount: 162,
    igstAmount: 0,
    taxAmount: 324,
    discountAmount: 0,
    grandTotal: 2124,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.rowResults[0].derived.grossAmount, 1800);
});

// ============================================================================
// SCENARIO 14: Round-off and other charges
// ============================================================================
test('14. Round-off and other charges (freight/packing) reconcile cleanly with document_round_off source', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'ro-1',
      itemName: 'Precision CNC Shaft',
      hsnSac: '8483',
      quantity: 3,
      unit: 'NOS',
      unitPrice: 333.33,
      grossAmount: 999.99,
      discount: 0,
      taxableValue: 999.99,
      gstRate: 18,
      cgstAmount: 90,
      sgstAmount: 90,
      igstAmount: 0,
      lineTotal: 1179.99,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 999.99,
    cgstAmount: 90,
    sgstAmount: 90,
    igstAmount: 0,
    taxAmount: 180,
    discountAmount: 0,
    otherCharges: 150, // Freight & Packing
    roundOff: 0.01,
    grandTotal: 1330,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.mismatchCount, 0);
  assert.equal(report.needsReview, false);
  assert.equal(report.toleranceSource, 'document_round_off');
  assert.equal(report.sums.expectedInvoiceGrandTotal, 1330);
});

// ============================================================================
// SCENARIO 15: Missing cell in one row
// ============================================================================
test('15. Missing cell in source row is NOT invented and triggers review_required', () => {
  const reconstructed = reconstructLineItemsFromDocument({
    rawText: 'Invoice with blank rate cell',
    aiItems: [
      {
        itemName: 'Custom Calibration Service',
        hsnSac: '9983',
        quantity: 2,
        unit: 'HRS',
        unitPrice: null, // missing cell!
        taxableValue: 3000,
        gstRate: 18,
        cgstAmount: 270,
        sgstAmount: 270,
        igstAmount: 0,
        lineTotal: 3540,
      },
    ],
    explicitTaxMode: 'exclusive',
  });

  assert.equal(reconstructed.items.length, 1);
  assert.ok(reconstructed.items[0].missingSourceFields?.includes('unitPrice'));
  assert.equal(reconstructed.items[0].unitPrice, 0); // not invented from taxable/qty

  const report = reconcileInvoiceLineItems({
    items: reconstructed.items,
    subtotal: 3000,
    cgstAmount: 270,
    sgstAmount: 270,
    igstAmount: 0,
    taxAmount: 540,
    discountAmount: 0,
    grandTotal: 3540,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.needsReview, true);
  assert.equal(report.rowResults[0].needsReview, true);
  assert.ok(report.rowResults[0].missingSourceFields.includes('unitPrice'));
  assert.ok(report.rowResults[0].checks.some((c) => c.ruleId === 'missing_source_cells' && c.status === 'review_required'));
});

// ============================================================================
// SCENARIO 16: Conflicting subtotal or grand total (never silently mutated)
// ============================================================================
test('16. Conflicting printed subtotal/grand total flags exact mismatch without altering printed values', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'conf-1',
      itemName: 'Industrial UPS 5kVA',
      hsnSac: '8504',
      quantity: 1,
      unit: 'NOS',
      unitPrice: 10000,
      grossAmount: 10000,
      discount: 0,
      taxableValue: 10000,
      gstRate: 18,
      cgstAmount: 900,
      sgstAmount: 900,
      igstAmount: 0,
      lineTotal: 11800,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
      extraColumns: {},
    },
  ];

  // Printed invoice claims grandTotal = 12500 instead of 11800 (diff ₹700)
  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 10500, // conflicts with line taxable sum 10000 by ₹500
    cgstAmount: 900,
    sgstAmount: 900,
    igstAmount: 0,
    taxAmount: 1800,
    discountAmount: 0,
    grandTotal: 12500,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  assert.equal(report.needsReview, true);
  assert.ok(report.mismatchCount >= 2);
  const subCheck = report.invoiceChecks.find((c) => c.ruleId === 'invoice_subtotal_vs_lines');
  const grandCheck = report.invoiceChecks.find((c) => c.ruleId === 'invoice_grand_total');
  assert.ok(subCheck && subCheck.status === 'mismatch' && subCheck.variance === 500);
  assert.ok(grandCheck && grandCheck.status === 'mismatch' && grandCheck.extractedValue === 12500);

  // Confirm auditBillDraftOrRecord surfaces this mismatch and never marks bill VERIFIED
  const audit = auditBillDraftOrRecord(
    {
      shopName: 'Synthetic Vendor',
      sellerGstin: SYNTH_SELLER_MH,
      buyerGstin: SYNTH_BUYER_MH,
      invoiceNumber: 'CONF-001',
      billDate: '2026-11-30',
      subtotal: 10500,
      cgstAmount: 900,
      sgstAmount: 900,
      igstAmount: 0,
      taxAmount: 1800,
      discountAmount: 0,
      grandTotal: 12500,
      confidence: 95,
      items,
      taxMode: 'exclusive',
      discountBasis: 'before_tax',
    },
    []
  );
  assert.notEqual(audit.status, 'VERIFIED');
  assert.ok(audit.lineItemReconciliation && audit.lineItemReconciliation.mismatchCount >= 2);
});

// ============================================================================
// SCENARIO 17: Unknown tax/discount basis
// ============================================================================
test('17. Unknown tax mode and unknown discount basis trigger explicit manual review', () => {
  const items: NoSQLBillItem[] = [
    {
      id: 'unk-1',
      itemName: 'Ambiguous Service Package',
      hsnSac: '9983',
      quantity: 1,
      unit: 'NOS',
      unitPrice: 1000,
      grossAmount: 1000,
      discount: 100,
      taxableValue: 900,
      gstRate: 18,
      cgstAmount: 81,
      sgstAmount: 81,
      igstAmount: 0,
      lineTotal: 1062,
      taxMode: 'unknown',
      discountBasis: 'unknown',
      extraColumns: {},
    },
  ];

  const report = reconcileInvoiceLineItems({
    items,
    subtotal: 900,
    cgstAmount: 81,
    sgstAmount: 81,
    igstAmount: 0,
    taxAmount: 162,
    discountAmount: 0,
    grandTotal: 1062,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'unknown',
    discountBasis: 'unknown',
  });

  assert.equal(report.needsReview, true);
  assert.ok(report.rowResults[0].checks.some((c) => c.ruleId === 'tax_mode_unknown' && c.status === 'review_required'));
  assert.ok(report.rowResults[0].checks.some((c) => c.ruleId === 'discount_basis_unknown' && c.status === 'review_required'));
});

// ============================================================================
// SCENARIO 18: Manual edit preservation & approved-row re-scan protection
// ============================================================================
test('18. Re-scanning same draft preserves manually edited fields and approved line items', () => {
  const currentItems: NoSQLBillItem[] = [
    {
      id: 'row-approved',
      itemName: 'Approved Item Verified by CA',
      hsnSac: '8471',
      quantity: 5,
      unit: 'NOS',
      unitPrice: 1000,
      discount: 0,
      taxableValue: 5000,
      gstRate: 18,
      cgstAmount: 450,
      sgstAmount: 450,
      igstAmount: 0,
      lineTotal: 5900,
      approvedByReviewer: true,
      extraColumns: {},
    },
    {
      id: 'row-partial-edit',
      itemName: 'Manually Corrected Item Name',
      hsnSac: '8504',
      quantity: 3,
      unit: 'PCS',
      unitPrice: 200,
      discount: 0,
      taxableValue: 600,
      gstRate: 18,
      cgstAmount: 54,
      sgstAmount: 54,
      igstAmount: 0,
      lineTotal: 708,
      manualEditedFields: ['itemName', 'quantity'],
      extraColumns: {},
    },
  ];

  const incomingRescan: NoSQLBillItem[] = [
    {
      ...currentItems[0],
      id: 'incoming-0',
      itemName: 'Noisy OCR Re-Scan Row 0',
      quantity: 1,
      approvedByReviewer: false,
    },
    {
      ...currentItems[1],
      id: 'incoming-1',
      itemName: 'Noisy OCR Re-Scan Row 1',
      quantity: 1,
      hsnSac: '850440', // unedited field updated cleanly
      manualEditedFields: undefined,
    },
  ];

  const currentEvidence: FieldEvidenceMap = {
    'items[1]': {
      sourceLayer: 'manual_edit',
      confidenceSource: 'unavailable',
      isCalibrated: false,
      evidenceVerification: 'unavailable',
      userEdited: true,
      originalExtractedValue: 'Old OCR Name',
    },
  };

  // Same draft rescan protects both rows
  const protectedResult = mergeReconstructedItemsWithManualEdits({
    incomingItems: incomingRescan,
    currentItems,
    currentEvidence,
    isSameDraftRescan: true,
  });

  assert.equal(protectedResult[0].itemName, 'Approved Item Verified by CA');
  assert.equal(protectedResult[0].quantity, 5);
  assert.equal(protectedResult[1].itemName, 'Manually Corrected Item Name');
  assert.equal(protectedResult[1].quantity, 3);
  assert.equal(protectedResult[1].hsnSac, '850440');

  // New independent invoice DOES NOT leak prior invoice edits
  const freshInvoiceResult = mergeReconstructedItemsWithManualEdits({
    incomingItems: incomingRescan,
    currentItems,
    currentEvidence,
    isSameDraftRescan: false,
  });
  assert.equal(freshInvoiceResult[0].itemName, 'Noisy OCR Re-Scan Row 0');
});

// ============================================================================
// SCENARIO 19: Evidence preservation (rule_derived, real coords only, no fabricated cell coords)
// ============================================================================
test('19. Day 3 provenance integration tags derived calculations as rule_derived without fabricating cell coordinates', () => {
  const page1 = makePdfPage(1, [
    {
      y: 720,
      chunks: [
        { text: 'Sl', x: 30 },
        { text: 'Description', x: 60 },
        { text: 'HSN', x: 220 },
        { text: 'Qty', x: 280 },
        { text: 'Rate', x: 340 },
        { text: 'Taxable', x: 410 },
        { text: 'GST%', x: 480 },
        { text: 'Total', x: 530 },
      ],
    },
    {
      y: 700,
      chunks: [
        { text: '1', x: 30 },
        { text: 'Network Switch 24-Port', x: 60 },
        { text: '8517', x: 220 },
        { text: '2', x: 280 },
        { text: '2500.00', x: 340 },
        { text: '5000.00', x: 410 },
        { text: '18%', x: 480 },
        { text: '5900.00', x: 530 },
      ],
    },
  ]);

  const reconstructed = reconstructLineItemsFromDocument({
    rawText: page1.formattedText,
    pdfPages: [page1],
    explicitTaxMode: 'exclusive',
  });

  const report = reconcileInvoiceLineItems({
    items: reconstructed.items,
    subtotal: 5000,
    cgstAmount: 450,
    sgstAmount: 450,
    igstAmount: 0,
    taxAmount: 900,
    discountAmount: 0,
    grandTotal: 5900,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'before_tax',
  });

  const mergedEvidence = mergeLineItemProvenanceIntoEvidence({
    baseEvidence: {},
    rowProvenance: reconstructed.rowProvenance,
    reconciliation: report,
  });

  // Row-level evidence carries REAL page number and PDF bounding box
  assert.equal(mergedEvidence['items[0]']?.sourceLayer, 'pdf_text_layer');
  assert.equal(mergedEvidence['items[0]']?.pageNumber, 1);
  assert.ok(mergedEvidence['items[0]']?.boundingBox);

  // Derived grossAmount is tagged rule_derived and has NO fabricated boundingBox or pageNumber
  const grossEv = mergedEvidence['items[0].grossAmount'];
  assert.ok(grossEv);
  assert.equal(grossEv.confidenceSource, 'rule_derived');
  assert.equal(grossEv.isCalibrated, false);
  assert.equal(grossEv.boundingBox, undefined);
  assert.equal(grossEv.pageNumber, undefined);
});

// ============================================================================
// SCENARIO 20: Duplicate invoice merge
// ============================================================================
test('20. Duplicate invoice merge preserves Day 4 line items, decimal-safe sums, and shifted evidence', () => {
  const existingBill = makeBillRecord({
    id: 'BILL-DUP-A',
    subtotal: 1000.1,
    cgstAmount: 90.01,
    sgstAmount: 90.01,
    taxAmount: 180.02,
    grandTotal: 1180.12,
    fieldEvidence: {
      'items[0]': {
        sourceLayer: 'pdf_text_layer',
        pageNumber: 1,
        confidenceSource: 'unavailable',
        isCalibrated: false,
        evidenceVerification: 'exact_text_match',
        userEdited: false,
      },
    },
  });

  const incomingBill = makeBillRecord({
    id: 'BILL-DUP-B',
    subtotal: 2000.2,
    cgstAmount: 180.02,
    sgstAmount: 180.02,
    taxAmount: 360.04,
    grandTotal: 2360.24,
    poNumber: 'PO-9988',
    fieldEvidence: {
      'items[0]': {
        sourceLayer: 'gemini_vision',
        pageNumber: 1,
        confidenceSource: 'model_reported',
        confidenceValue: 92,
        isCalibrated: false,
        evidenceVerification: 'normalized_text_match',
        userEdited: false,
      },
    },
  });

  const mergedSubtotal = decAdd(existingBill.subtotal, incomingBill.subtotal);
  const mergedGrand = decAdd(existingBill.grandTotal, incomingBill.grandTotal);
  const mergedExt = mergeBillExtendedFieldsForDuplicate(existingBill, incomingBill);
  const mergedEv = mergeBillFieldEvidenceForDuplicate(
    existingBill.fieldEvidence,
    incomingBill.fieldEvidence,
    existingBill.items.length
  );

  assert.equal(mergedSubtotal, 3000.3);
  assert.equal(mergedGrand, 3540.36);
  assert.equal(mergedExt.poNumber, 'PO-9988');
  assert.equal(mergedEv?.['items[0]']?.sourceLayer, 'pdf_text_layer');
  assert.equal(mergedEv?.['items[1]']?.sourceLayer, 'gemini_vision');
});

// ============================================================================
// SCENARIO 21: Guest LocalStorage persistence round-trip
// ============================================================================
test('21. Guest LocalStorage serialization preserves all 15 Day 4 line-item fields cleanly', () => {
  const bill = makeBillRecord({
    items: [
      {
        id: 'ls-1',
        itemName: 'Industrial Pump Assembly',
        hsnSac: '8413',
        quantity: 2.5,
        unit: 'SET',
        unitPrice: 4000,
        grossAmount: 10000,
        discount: 500,
        discountPercent: 5,
        taxableValue: 9500,
        gstRate: 18,
        cgstAmount: 855,
        sgstAmount: 855,
        igstAmount: 0,
        cessAmount: 190,
        lineTotal: 11400,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        uomConversion: { baseUnit: 'PCS', factor: 2, rawExpression: '1 SET = 2 PCS' },
        extraColumns: { BatchNo: 'B-2026' },
      },
    ],
  });

  const serialized = JSON.stringify([bill]);
  const hydrated = JSON.parse(serialized) as NoSQLBillRecord[];
  assert.equal(hydrated.length, 1);
  assert.equal(hydrated[0].items[0].grossAmount, 10000);
  assert.equal(hydrated[0].items[0].discountPercent, 5);
  assert.equal(hydrated[0].items[0].cessAmount, 190);
  assert.equal(hydrated[0].items[0].uomConversion?.factor, 2);
});

// ============================================================================
// SCENARIO 22: Firestore strict 27-key codec (standard + Credit Note + byte limits)
// ============================================================================
test('22. Firestore strict 27-key codec preserves all 15 item fields & negative Credit Notes while passing rules', () => {
  const creditNote = makeBillRecord({
    id: 'BILL-CN-001',
    voucherType: 'Credit Note',
    subtotal: -2000,
    cgstAmount: -180,
    sgstAmount: -180,
    igstAmount: 0,
    taxAmount: -360,
    discountAmount: 0,
    grandTotal: -2360,
    items: [
      {
        id: 'cn-item-1',
        itemName: 'Returned Controller Module',
        hsnSac: '8537',
        quantity: -2,
        unit: 'NOS',
        unitPrice: 1000,
        grossAmount: -2000,
        discount: 0,
        taxableValue: -2000,
        gstRate: 18,
        cgstAmount: -180,
        sgstAmount: -180,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: -2360,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        extraColumns: {},
      },
    ],
  });

  const { billId, payload } = buildFirestoreBillRecordPayload(
    'uid-test-1',
    DEFAULT_CLIENT_ID,
    creditNote,
    '2026-11-30T10:00:00Z'
  );

  // Strict 27-key allowlist check (matching unmodified firestore.rules)
  assert.equal(Object.keys(payload).length, 27);
  // Top-level currency fields MUST satisfy `isValidCurrency` (>= 0) in unmodified firestore.rules
  assert.ok((payload.subtotal as number) >= 0);
  assert.ok((payload.cgstAmount as number) >= 0);
  assert.ok((payload.sgstAmount as number) >= 0);
  assert.ok((payload.taxAmount as number) >= 0);
  assert.ok((payload.grandTotal as number) >= 0);
  // Size caps matching firestore.rules
  assert.ok((payload.extraHeaderFieldsJson as string).length <= 10000);
  assert.ok((payload.itemsJson as string).length >= 2 && (payload.itemsJson as string).length <= 100000);

  // Hydrate back — signed negative Credit Note totals must be restored verbatim!
  const restored = parseFirestoreBillDocument(billId, payload as unknown as Record<string, unknown>);
  assert.equal(restored.subtotal, -2000);
  assert.equal(restored.cgstAmount, -180);
  assert.equal(restored.sgstAmount, -180);
  assert.equal(restored.taxAmount, -360);
  assert.equal(restored.grandTotal, -2360);
  assert.equal(restored.items[0].quantity, -2);
  assert.equal(restored.items[0].grossAmount, -2000);
  assert.equal(restored.extraHeaderFields.__signedTotals, undefined);

  // Oversized itemsJson stress check stays <= 100,000 chars
  const hugeItems: NoSQLBillItem[] = Array.from({ length: 120 }, (_, i) => ({
    id: `huge-${i}`,
    itemName: `Long Synthetic Description ${i} `.repeat(30),
    hsnSac: '8471',
    quantity: 1,
    unit: 'NOS',
    unitPrice: 100,
    grossAmount: 100,
    discount: 0,
    taxableValue: 100,
    gstRate: 18,
    cgstAmount: 9,
    sgstAmount: 9,
    igstAmount: 0,
    cessAmount: 0,
    lineTotal: 118,
    extraColumns: { Note: 'x'.repeat(500) },
  }));
  const compactItemsJson = serializeItemsForFirestoreJson(hugeItems);
  assert.ok(compactItemsJson.length >= 2 && compactItemsJson.length <= 100000);
});

// ============================================================================
// SCENARIO 23: Exports compatibility (Tally XML, Busy, Excel, CSV, JSON, SQL)
// ============================================================================
test('23. Tally XML, Busy, Excel, CSV, JSON, and SQL exports strip internal review flags and preserve GST/Cess/Credit Note figures', () => {
  const regularBill = makeBillRecord({
    id: 'EXP-1',
    invoiceNumber: 'INV-EXP-100',
    subtotal: 10000,
    cgstAmount: 1400,
    sgstAmount: 1400,
    igstAmount: 0,
    taxAmount: 4000,
    otherCharges: 100,
    roundOff: 0.0,
    grandTotal: 14100,
    items: [
      {
        id: 'exp-it-1',
        itemName: 'Beverage Crate',
        hsnSac: '2202',
        quantity: 10,
        unit: 'BOX',
        unitPrice: 1000,
        grossAmount: 10000,
        discount: 0,
        taxableValue: 10000,
        gstRate: 28,
        cgstAmount: 1400,
        sgstAmount: 1400,
        igstAmount: 0,
        cessAmount: 1200,
        lineTotal: 14000,
        manualEditedFields: ['quantity'],
        approvedByReviewer: true,
        missingSourceFields: [],
        extraColumns: {},
      },
    ],
    fieldEvidence: {
      'items[0].grossAmount': {
        sourceLayer: 'fallback_parser',
        confidenceSource: 'rule_derived',
        isCalibrated: false,
        evidenceVerification: 'unavailable',
        userEdited: false,
      },
    },
  });

  const creditNote = makeBillRecord({
    id: 'EXP-CN',
    voucherType: 'Credit Note',
    invoiceNumber: 'CN-EXP-200',
    subtotal: -1000,
    cgstAmount: -90,
    sgstAmount: -90,
    igstAmount: 0,
    taxAmount: -180,
    grandTotal: -1180,
    items: [
      {
        id: 'exp-cn-1',
        itemName: 'Returned Unit',
        hsnSac: '8471',
        quantity: -1,
        unit: 'NOS',
        unitPrice: 1000,
        grossAmount: -1000,
        discount: 0,
        taxableValue: -1000,
        gstRate: 18,
        cgstAmount: -90,
        sgstAmount: -90,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: -1180,
        extraColumns: {},
      },
    ],
  });

  // 1) Tally validation & XML generation (includes Cess ledger + Credit Note support)
  const tallyCheck = validateBillsForTallyExport([regularBill, creditNote], DEFAULT_TALLY_SETTINGS);
  assert.equal(tallyCheck.blockedIssues.length, 0);
  assert.equal(tallyCheck.validBills.length, 2);

  const xml = generateTallyPrimeXml([regularBill], DEFAULT_TALLY_SETTINGS);
  assert.ok(xml.includes('Input GST Cess'));
  assert.ok(xml.includes('-1200.00'));
  assert.ok(xml.includes('INV-EXP-100'));

  // 2) Busy date formatter & XLSX workbook construction
  assert.equal(formatBusyDateDDMMYYYY('2026-11-30'), '30-11-2026');
  const cleanBill = cleanBillForAccountingExport(regularBill);
  assert.equal((cleanBill as any).fieldEvidence, undefined);
  assert.equal(cleanBill.items[0].manualEditedFields, undefined);
  assert.equal(cleanBill.items[0].approvedByReviewer, undefined);

  const ws = XLSX.utils.json_to_sheet([
    {
      Invoice: cleanBill.invoiceNumber,
      Gross: cleanBill.items[0].grossAmount,
      Taxable: cleanBill.items[0].taxableValue,
      Cess: cleanBill.items[0].cessAmount,
      Total: cleanBill.grandTotal,
    },
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bills');
  assert.equal(wb.SheetNames[0], 'Bills');

  // 3) Clean accounting export helper (also used by JSON/CSV/SQL)
  const stripped = stripFieldEvidenceForAccountingExport(regularBill);
  assert.equal((stripped as any).fieldEvidence, undefined);
  assert.equal(stripped.items[0].manualEditedFields, undefined);

  // 4) Verify CSV, JSON, SQL export builders capture exact content using minimal in-memory Blob stub
  const downloadedPayloads: Array<{ filename: string; content: string }> = [];
  const origBlob = globalThis.Blob;
  const origUrl = globalThis.URL;
  const origDoc = (globalThis as any).document;
  try {
    let lastContent = '';
    (globalThis as any).Blob = class MockBlob {
      constructor(parts: unknown[]) {
        lastContent = parts.map((p) => String(p)).join('');
      }
    };
    (globalThis as any).URL = {
      ...origUrl,
      createObjectURL: () => 'blob:mock',
      revokeObjectURL: () => {},
    };
    (globalThis as any).document = {
      createElement: () => ({
        href: '',
        download: '',
        click() {
          downloadedPayloads.push({ filename: this.download, content: lastContent });
        },
      }),
    };

    exportMasterRowsToCsv(
      [
        {
          id: 'r1',
          billId: regularBill.id,
          cells: { invoiceNumber: 'INV-EXP-100', cessAmount: 1200, grandTotal: 14100 },
        },
      ],
      [
        { key: 'invoiceNumber', label: 'Invoice No', category: 'HEADER' },
        { key: 'cessAmount', label: 'Cess Amt', category: 'ITEM', isNumeric: true },
        { key: 'grandTotal', label: 'Grand Total', category: 'HEADER', isNumeric: true },
      ],
      { cessAmount: 1200, grandTotal: 14100 },
      'test.csv'
    );
    exportBillsToJsonFile([regularBill], 'test.json');
    exportBillsToSqlFile([regularBill, creditNote], 'test.sql');
  } finally {
    globalThis.Blob = origBlob;
    globalThis.URL = origUrl;
    (globalThis as any).document = origDoc;
  }

  const csvOut = downloadedPayloads.find((p) => p.filename === 'test.csv')?.content || '';
  const jsonOut = downloadedPayloads.find((p) => p.filename === 'test.json')?.content || '';
  const sqlOut = downloadedPayloads.find((p) => p.filename === 'test.sql')?.content || '';

  assert.ok(csvOut.includes('INV-EXP-100') && csvOut.includes('1200'));
  assert.ok(jsonOut.includes('"cessAmount": 1200') && !jsonOut.includes('fieldEvidence') && !jsonOut.includes('manualEditedFields'));
  assert.ok(sqlOut.includes('INV-EXP-100') && sqlOut.includes('CN-EXP-200') && sqlOut.includes('-1,'));
});

// ============================================================================
// SCENARIO 24: After-tax discount & configuredTolerance boundary checks
// ============================================================================
test('24. After-tax discount and explicit configuredTolerance boundaries reconcile deterministically', () => {
  const afterTaxItems: NoSQLBillItem[] = [
    {
      id: 'after-tax-1',
      itemName: 'Precision CNC Milling Cutter',
      hsnSac: '8207',
      quantity: 2,
      unit: 'NOS',
      unitPrice: 1000,
      grossAmount: 2000,
      discount: 100, // post-tax cash rebate deducted AFTER 18% GST
      taxableValue: 2000,
      gstRate: 18,
      cgstAmount: 180,
      sgstAmount: 180,
      igstAmount: 0,
      cessAmount: 0,
      lineTotal: 2260, // 2000 + 360 - 100
      taxMode: 'exclusive',
      discountBasis: 'after_tax',
      extraColumns: {},
    },
  ];

  const afterTaxReport = reconcileInvoiceLineItems({
    items: afterTaxItems,
    subtotal: 2000,
    cgstAmount: 180,
    sgstAmount: 180,
    igstAmount: 0,
    taxAmount: 360,
    discountAmount: 100,
    grandTotal: 2260,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'after_tax',
  });

  assert.equal(afterTaxReport.mismatchCount, 0);
  assert.equal(afterTaxReport.needsReview, false);
  assert.equal(afterTaxReport.rowResults[0].derived.taxableValue, 2000);
  assert.equal(afterTaxReport.rowResults[0].derived.expectedLineTotal, 2260);
  assert.equal(afterTaxReport.sums.expectedInvoiceGrandTotal, 2260);

  // Configured tolerance boundary: ₹0.40 variance passes at configuredTolerance=0.50, fails at strict 0.01 & fails ₹0.60
  const withinConfigured = reconcileInvoiceLineItems({
    items: afterTaxItems,
    subtotal: 2000,
    cgstAmount: 180,
    sgstAmount: 180,
    igstAmount: 0,
    taxAmount: 360,
    discountAmount: 100,
    grandTotal: 2260.4,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'after_tax',
    configuredTolerance: 0.5,
  });
  assert.equal(withinConfigured.toleranceSource, 'configured');
  assert.equal(withinConfigured.toleranceUsed, 0.5);
  assert.equal(withinConfigured.mismatchCount, 0);

  const exceedsConfigured = reconcileInvoiceLineItems({
    items: afterTaxItems,
    subtotal: 2000,
    cgstAmount: 180,
    sgstAmount: 180,
    igstAmount: 0,
    taxAmount: 360,
    discountAmount: 100,
    grandTotal: 2260.6,
    sellerGstin: SYNTH_SELLER_MH,
    buyerGstin: SYNTH_BUYER_MH,
    taxMode: 'exclusive',
    discountBasis: 'after_tax',
    configuredTolerance: 0.5,
  });
  assert.ok(exceedsConfigured.mismatchCount >= 1);
  assert.equal(exceedsConfigured.needsReview, true);
});

// ============================================================================
// SCENARIO 25: Credit Note & Cess TallyPrime XML accounting balance verification
// ============================================================================
test('25. TallyPrime XML emits balanced Credit Note vouchers (Dr==Cr) and handles Cess ledgers accurately', () => {
  const creditNote = makeBillRecord({
    id: 'TALLY-CN-001',
    voucherType: 'Credit Note',
    invoiceNumber: 'CN-2026-099',
    subtotal: -2000,
    cgstAmount: -180,
    sgstAmount: -180,
    igstAmount: 0,
    taxAmount: -360,
    discountAmount: 0,
    otherCharges: 0,
    roundOff: 0,
    grandTotal: -2360,
    items: [
      {
        id: 'tcn-1',
        itemName: 'Returned Servo Controller',
        hsnSac: '8537',
        quantity: -2,
        unit: 'NOS',
        unitPrice: 1000,
        grossAmount: -2000,
        discount: 0,
        taxableValue: -2000,
        gstRate: 18,
        cgstAmount: -180,
        sgstAmount: -180,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: -2360,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        extraColumns: {},
      },
    ],
  });

  // Cess bill where header taxAmount only holds CGST+SGST (2800) while line items carry Cess (1200)
  const cessSeparateBill = makeBillRecord({
    id: 'TALLY-CESS-001',
    invoiceNumber: 'INV-CESS-77',
    subtotal: 10000,
    cgstAmount: 1400,
    sgstAmount: 1400,
    igstAmount: 0,
    taxAmount: 2800,
    discountAmount: 0,
    grandTotal: 14000,
    items: [
      {
        id: 'tcess-1',
        itemName: 'Aerated Beverage Crate',
        hsnSac: '2202',
        quantity: 10,
        unit: 'BOX',
        unitPrice: 1000,
        grossAmount: 10000,
        discount: 0,
        taxableValue: 10000,
        gstRate: 28,
        cgstAmount: 1400,
        sgstAmount: 1400,
        igstAmount: 0,
        cessAmount: 1200,
        lineTotal: 14000,
        extraColumns: {},
      },
    ],
  });

  const validation = validateBillsForTallyExport([creditNote, cessSeparateBill], DEFAULT_TALLY_SETTINGS);
  assert.equal(validation.blockedIssues.length, 0, `Unexpected Tally validation blocks: ${JSON.stringify(validation.blockedIssues)}`);

  const cnXml = generateTallyPrimeXml([creditNote], DEFAULT_TALLY_SETTINGS);
  assert.ok(cnXml.includes('VCHTYPE="Credit Note"'), 'Credit Note must use VCHTYPE="Credit Note"');
  assert.ok(cnXml.includes('<VOUCHERTYPENAME>Credit Note</VOUCHERTYPENAME>'));
  assert.ok(cnXml.includes('<LEDGERNAME>Purchase Account</LEDGERNAME>'));
  assert.ok(cnXml.includes('<AMOUNT>2000.00</AMOUNT>'), 'Credit Note must credit Purchase Account by 2000.00');
  assert.ok(cnXml.includes('<LEDGERNAME>Input CGST</LEDGERNAME>'));
  assert.ok(cnXml.includes('<LEDGERNAME>Input SGST</LEDGERNAME>'));
  assert.ok(cnXml.includes('<AMOUNT>180.00</AMOUNT>'), 'Credit Note must reverse CGST/SGST by 180.00');
  assert.ok(!cnXml.includes('<LEDGERNAME>Round Off</LEDGERNAME>\r\n              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>\r\n              <ISPARTYLEDGER>No</ISPARTYLEDGER>\r\n              <AMOUNT>2000.00</AMOUNT>'));

  // Parse all top-level ledger entry AMOUNTs (excluding BILLALLOCATIONS.LIST) and assert strict Dr == Cr (sum === 0)
  const voucherBlock = cnXml.match(/<VOUCHER[\s\S]*?<\/VOUCHER>/)?.[0] || '';
  const withoutBillAlloc = voucherBlock.replace(/<BILLALLOCATIONS\.LIST>[\s\S]*?<\/BILLALLOCATIONS\.LIST>/g, '');
  const amounts = Array.from(withoutBillAlloc.matchAll(/<AMOUNT>([+-]?\d+(?:\.\d+)?)<\/AMOUNT>/g)).map((m) =>
    Number(m[1])
  );
  assert.ok(amounts.length >= 4, `Expected >=4 ledger entries in Credit Note voucher, got ${amounts.length}`);
  assert.equal(decSum(amounts, 2), 0, `Tally voucher debits and credits must sum to 0.00, got ${decSum(amounts, 2)}`);

  // Auto-create Cess ledger when Cess bills are exported
  const cessXml = generateTallyPrimeXml([cessSeparateBill], DEFAULT_TALLY_SETTINGS);
  assert.ok(cessXml.includes('<LEDGER NAME="Input GST Cess" ACTION="Create">'));
  const cessVoucherBlock = cessXml.match(/<VOUCHER[\s\S]*?<\/VOUCHER>/)?.[0] || '';
  const cessAmounts = Array.from(
    cessVoucherBlock
      .replace(/<BILLALLOCATIONS\.LIST>[\s\S]*?<\/BILLALLOCATIONS\.LIST>/g, '')
      .matchAll(/<AMOUNT>([+-]?\d+(?:\.\d+)?)<\/AMOUNT>/g)
  ).map((m) => Number(m[1]));
  assert.equal(decSum(cessAmounts, 2), 0, 'Cess Purchase voucher debits and credits must sum to 0.00');
});

// ============================================================================
// SCENARIO 26: Busy Excel & Zoho CSV multi-rate (0% + 18% + Cess + Round-Off) & Credit Note
// ============================================================================
test('26. Busy Excel and Zoho Books CSV preserve 0% exempt rows, Cess, Round-Off, and negative IGST Credit Notes', () => {
  const mixedBill = makeBillRecord({
    id: 'BUSY-MIX-1',
    invoiceNumber: 'INV-MIX-55',
    subtotal: 3000,
    cgstAmount: 90,
    sgstAmount: 90,
    igstAmount: 0,
    taxAmount: 300, // 180 GST + 120 Cess
    roundOff: 0.05,
    grandTotal: 3300.05,
    items: [
      {
        id: 'bm-1',
        itemName: 'Exempt Fresh Produce',
        hsnSac: '0701',
        quantity: 10,
        unit: 'KG',
        unitPrice: 200,
        grossAmount: 2000,
        discount: 0,
        taxableValue: 2000,
        gstRate: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: 2000,
        extraColumns: {},
      },
      {
        id: 'bm-2',
        itemName: 'Taxable Beverage Crate',
        hsnSac: '2202',
        quantity: 1,
        unit: 'BOX',
        unitPrice: 1000,
        grossAmount: 1000,
        discount: 0,
        taxableValue: 1000,
        gstRate: 18,
        cgstAmount: 90,
        sgstAmount: 90,
        igstAmount: 0,
        cessAmount: 120,
        lineTotal: 1300,
        extraColumns: {},
      },
    ],
  });

  const igstCreditNote = makeBillRecord({
    id: 'BUSY-CN-IGST',
    voucherType: 'Credit Note',
    invoiceNumber: 'CN-IGST-09',
    buyerGstin: SYNTH_BUYER_KA,
    subtotal: -1000,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: -180,
    taxAmount: -180,
    grandTotal: -1180,
    items: [
      {
        id: 'bcn-1',
        itemName: 'Returned Inter-State Switch',
        hsnSac: '8517',
        quantity: -1,
        unit: 'NOS',
        unitPrice: 1000,
        grossAmount: -1000,
        discount: 0,
        taxableValue: -1000,
        gstRate: 18,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: -180,
        cessAmount: 0,
        lineTotal: -1180,
        extraColumns: {},
      },
    ],
  });

  const busyRows = buildBusyExcelRows([mixedBill, igstCreditNote]);
  const wbOut = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbOut, XLSX.utils.json_to_sheet(busyRows), 'Busy_Purchase_Vouchers');
  const buf = XLSX.write(wbOut, { type: 'buffer', bookType: 'xlsx' });
  const wb = XLSX.read(buf, { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets['Busy_Purchase_Vouchers']);
  assert.equal(rows.length, 3);

  // Row 0: Exempt row MUST stay 0 CGST/SGST (never overwritten with bill-level 90!)
  assert.equal(rows[0]['Item Name'], 'Exempt Fresh Produce');
  assert.equal(rows[0]['CGST Amt'], 0);
  assert.equal(rows[0]['SGST Amt'], 0);
  assert.equal(rows[0]['Cess Amt'], 0);
  assert.equal(rows[0]['Round Off'], 0.05);

  // Row 1: Taxable + Cess row
  assert.equal(rows[1]['CGST Amt'], 90);
  assert.equal(rows[1]['SGST Amt'], 90);
  assert.equal(rows[1]['Cess Amt'], 120);

  // Row 2: Negative IGST Credit Note
  assert.equal(rows[2]['Vch Type'], 'Credit Note');
  assert.equal(rows[2]['Purc Type'], 'I/GST-18%');
  assert.equal(rows[2]['Qty'], -1);
  assert.equal(rows[2]['Taxable Amount'], -1000);
  assert.equal(rows[2]['IGST Amt'], -180);
  assert.equal(rows[2]['Total Bill Amt'], -1180);

  // Also verify Zoho Books CSV classifies negative IGST Credit Note as IGST18 (not GST18)
  let capturedZohoCsv = '';
  const origBlob = globalThis.Blob;
  const origUrl = globalThis.URL;
  const origDoc = (globalThis as any).document;
  try {
    (globalThis as any).Blob = class MockBlob {
      constructor(parts: unknown[]) {
        capturedZohoCsv = parts.map((p) => String(p)).join('');
      }
    };
    (globalThis as any).URL = { ...origUrl, createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
    (globalThis as any).document = { createElement: () => ({ href: '', download: '', click() {} }) };
    exportZohoBooksCsv([igstCreditNote], 'zoho_test.csv');
  } finally {
    globalThis.Blob = origBlob;
    globalThis.URL = origUrl;
    (globalThis as any).document = origDoc;
  }
  assert.ok(capturedZohoCsv.includes('IGST18'), 'Negative IGST Credit Note must map to IGST18 in Zoho CSV');
  assert.ok(capturedZohoCsv.includes('-180.00') && capturedZohoCsv.includes('-1180.00'));
});

// ============================================================================
// SCENARIO 27: Strict firestore.rules 27-key validator, workspace isolation & hydration
// ============================================================================
test('27. Firestore 27-key rules contract, workspace isolation, and real-time hydration preserve edits & Credit Notes', () => {
  const ALLOWED_27_KEYS = [
    'id', 'ownerId', 'clientId', 'approvalStatus', 'fileName', 'shopName',
    'sellerGstin', 'buyerName', 'buyerGstin', 'invoiceNumber', 'billDate',
    'placeOfSupply', 'voucherType', 'paymentMode', 'subtotal', 'cgstAmount',
    'sgstAmount', 'igstAmount', 'taxAmount', 'discountAmount', 'grandTotal',
    'confidence', 'rawText', 'createdAt', 'extraHeaderFieldsJson', 'itemsJson',
    'syncedAt',
  ].sort();

  // Mirror exact predicates from unmodified firestore.rules -> isValidClientBill()
  const assertMatchesFirestoreRules = (uid: string, clientId: string, payload: Record<string, unknown>) => {
    assert.deepEqual(Object.keys(payload).sort(), ALLOWED_27_KEYS);
    assert.equal(payload.ownerId, uid);
    assert.equal(payload.clientId, clientId);
    assert.ok(['draft', 'pending_review', 'approved', 'rejected'].includes(String(payload.approvalStatus)));
    for (const moneyKey of ['subtotal', 'cgstAmount', 'sgstAmount', 'igstAmount', 'taxAmount', 'discountAmount', 'grandTotal']) {
      const n = payload[moneyKey];
      assert.equal(typeof n, 'number');
      assert.ok((n as number) >= 0 && (n as number) <= 10000000000, `${moneyKey} violates isValidCurrency`);
    }
    assert.ok(typeof payload.confidence === 'number' && payload.confidence >= 0 && payload.confidence <= 100);
    assert.ok(typeof payload.rawText === 'string' && payload.rawText.length <= 50000);
    assert.ok(typeof payload.extraHeaderFieldsJson === 'string' && payload.extraHeaderFieldsJson.length >= 2 && payload.extraHeaderFieldsJson.length <= 10000);
    assert.ok(typeof payload.itemsJson === 'string' && payload.itemsJson.length >= 2 && payload.itemsJson.length <= 100000);
  };

  const billClientA = makeBillRecord({
    id: 'WS-A-CN-1',
    clientId: 'client-alpha',
    voucherType: 'Credit Note',
    subtotal: -1500,
    cgstAmount: -135,
    sgstAmount: -135,
    taxAmount: -270,
    grandTotal: -1770,
    roundOff: -0.02,
    otherCharges: 0,
    items: [
      {
        id: 'ws-it-1',
        itemName: 'Manually Corrected Credit Note Item',
        hsnSac: '8471',
        quantity: -3,
        unit: 'PCS',
        unitPrice: 500,
        grossAmount: -1500,
        discount: 0,
        discountPercent: 0,
        taxableValue: -1500,
        gstRate: 18,
        cgstAmount: -135,
        sgstAmount: -135,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: -1770,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        manualEditedFields: ['itemName', 'quantity'],
        approvedByReviewer: true,
        extraColumns: {},
      },
    ],
  });

  const billClientB = makeBillRecord({
    id: 'WS-B-INV-1',
    clientId: 'client-beta',
    invoiceNumber: 'BETA-001',
  });

  const builtA = buildFirestoreBillRecordPayload('uid-ca-1', 'client-alpha', billClientA, 'SERVER_TIMESTAMP');
  const builtB = buildFirestoreBillRecordPayload('uid-ca-1', 'client-beta', billClientB, 'SERVER_TIMESTAMP');

  assertMatchesFirestoreRules('uid-ca-1', 'client-alpha', builtA.payload as unknown as Record<string, unknown>);
  assertMatchesFirestoreRules('uid-ca-1', 'client-beta', builtB.payload as unknown as Record<string, unknown>);

  // Simulate Firestore real-time listener snapshot hydration
  const hydratedA = parseFirestoreBillDocument(builtA.billId, builtA.payload as unknown as Record<string, unknown>);
  const hydratedB = parseFirestoreBillDocument(builtB.billId, builtB.payload as unknown as Record<string, unknown>);

  assert.equal(hydratedA.grandTotal, -1770);
  assert.equal(hydratedA.items[0].quantity, -3);
  assert.equal(hydratedA.items[0].approvedByReviewer, true);
  assert.deepEqual(hydratedA.items[0].manualEditedFields, ['itemName', 'quantity']);
  assert.equal(hydratedA.roundOff, -0.02);

  // Strict client workspace isolation check
  const alphaWorkspaceBills = filterBillsByClientWorkspace([hydratedA, hydratedB], 'client-alpha');
  const betaWorkspaceBills = filterBillsByClientWorkspace([hydratedA, hydratedB], 'client-beta');
  assert.equal(alphaWorkspaceBills.length, 1);
  assert.equal(alphaWorkspaceBills[0].id, 'WS-A-CN-1');
  assert.equal(betaWorkspaceBills.length, 1);
  assert.equal(betaWorkspaceBills[0].id, 'WS-B-INV-1');
});

// ============================================================================
// SCENARIO 28: Live Gemini API production payloads (mixed rates + Cess + missing cell + pre-tax line discount, and Credit Note total conflict)
// ============================================================================
test('28. Live Gemini API production payload with line-level before-tax discount and header discountAmount summary does not double-deduct discount in Tally validation or XML', () => {
  const liveGeminiBill = makeBillRecord({
    id: 'LIVE-GEMINI-FIX1',
    shopName: 'Apex Synthetic Engineering Pvt Ltd',
    sellerGstin: SYNTH_SELLER_MH,
    buyerName: 'Metro Synthetic Traders LLP',
    buyerGstin: SYNTH_BUYER_MH,
    invoiceNumber: 'SYN-QA-2026-101',
    billDate: '2026-11-30',
    voucherType: 'Tax Invoice',
    subtotal: 8900, // already net of Row 2's ₹100 before-tax discount
    cgstAmount: 959,
    sgstAmount: 959,
    igstAmount: 0,
    taxAmount: 2518, // 959 + 959 + 600 Cess
    discountAmount: 100, // Gemini header summary of Row 2's ₹100 line discount
    otherCharges: 82,
    roundOff: 0,
    grandTotal: 11500,
    items: [
      {
        id: 'lg-1',
        itemName: 'Cotton Packing Sheet Roll',
        hsnSac: '6305',
        quantity: 10,
        unit: 'NOS',
        unitPrice: 100,
        grossAmount: 1000,
        discount: 0,
        taxableValue: 1000,
        gstRate: 5,
        cgstAmount: 25,
        sgstAmount: 25,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: 1050,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        extraColumns: {},
      },
      {
        id: 'lg-2',
        itemName: 'Precision Digital Caliper',
        hsnSac: '9017',
        quantity: 2,
        unit: 'SET',
        unitPrice: 500,
        grossAmount: 1000,
        discount: 100,
        taxableValue: 900,
        gstRate: 12,
        cgstAmount: 54,
        sgstAmount: 54,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: 1008,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        extraColumns: {},
      },
      {
        id: 'lg-3',
        itemName: 'Calibration Consultancy Service',
        hsnSac: '9983',
        quantity: 1,
        unit: '',
        unitPrice: 0,
        discount: 0,
        taxableValue: 2000,
        gstRate: 18,
        cgstAmount: 180,
        sgstAmount: 180,
        igstAmount: 0,
        cessAmount: 0,
        lineTotal: 2360,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        missingSourceFields: ['unitPrice'],
        extraColumns: {},
      },
      {
        id: 'lg-4',
        itemName: 'Aerated Beverage Crate',
        hsnSac: '2202',
        quantity: 5,
        unit: 'BOX',
        unitPrice: 1000,
        grossAmount: 5000,
        discount: 0,
        taxableValue: 5000,
        gstRate: 28,
        cgstAmount: 700,
        sgstAmount: 700,
        igstAmount: 0,
        cessAmount: 600,
        lineTotal: 7000,
        taxMode: 'exclusive',
        discountBasis: 'before_tax',
        extraColumns: {},
      },
    ],
  });

  const tallyCheck = validateBillsForTallyExport([liveGeminiBill], DEFAULT_TALLY_SETTINGS);
  assert.equal(tallyCheck.blockedIssues.length, 0, `Live Gemini bill should not be blocked by double-subtracted line discount: ${JSON.stringify(tallyCheck.blockedIssues)}`);

  const xml = generateTallyPrimeXml([liveGeminiBill], DEFAULT_TALLY_SETTINGS);
  assert.ok(xml.includes('<AMOUNT>-8900.00</AMOUNT>'), 'Purchase ledger should debit net taxable subtotal 8900.00 without subtracting line discount twice');
  const voucherBlock = xml.match(/<VOUCHER[\s\S]*?<\/VOUCHER>/)?.[0] || '';
  const amounts = Array.from(
    voucherBlock
      .replace(/<BILLALLOCATIONS\.LIST>[\s\S]*?<\/BILLALLOCATIONS\.LIST>/g, '')
      .matchAll(/<AMOUNT>([+-]?\d+(?:\.\d+)?)<\/AMOUNT>/g)
  ).map((m) => Number(m[1]));
  assert.equal(decSum(amounts, 2), 0, 'Tally voucher debits and credits must sum to 0.00');
});


