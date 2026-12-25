import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import type { NoSQLBillRecord } from '../src/App';
import {
  buildGstr3bAndHsnWorkbook,
  buildGstr3bTable4Working,
  buildHsnPurchaseSummary,
  buildReconciliationReportWorkbook,
  buildSampleGstr2bFromBooks,
  buildVendorFollowUpWorkbook,
  buildVendorMailtoUrl,
  buildWhatsAppShareUrl,
  classifyBookDocument,
  formatVendorFollowUpMessage,
  groupVendorFollowUps,
  parseGstr2bExcelBuffer,
  parseGstr2bJsonString,
  reconcileBooksWithGstr2b,
} from '../src/gstr2bReconciliation';
import {
  SUBSCRIPTION_PLANS,
  canCreateAdditionalClient,
  getEffectivePlanId,
  hasPlanEntitlement,
  isPlanSufficient,
  type UserSubscriptionRecord,
} from '../src/subscriptionPlans';

function makeBill(overrides: Partial<NoSQLBillRecord>): NoSQLBillRecord {
  return {
    id: overrides.id || 'BILL-1',
    fileName: overrides.fileName || 'invoice.pdf',
    userId: 'user-1',
    shopName: overrides.shopName || 'TEST SUPPLIER PVT LTD',
    sellerGstin: overrides.sellerGstin || '24AAACS1234F1Z5',
    buyerGstin: '24BBBBB1234B1Z1',
    placeOfSupply: '24-Gujarat',
    invoiceNumber: overrides.invoiceNumber || 'INV/26-27/001',
    billDate: overrides.billDate || '2026-10-10',
    paymentMode: 'Bank Transfer',
    voucherType: overrides.voucherType || 'Purchase',
    currency: 'INR',
    subtotal: overrides.subtotal ?? 10000,
    cgstAmount: overrides.cgstAmount ?? 900,
    sgstAmount: overrides.sgstAmount ?? 900,
    igstAmount: overrides.igstAmount ?? 0,
    taxAmount: overrides.taxAmount ?? 1800,
    discountAmount: 0,
    grandTotal: overrides.grandTotal ?? 11800,
    confidenceScore: 0.98,
    items: [],
    ...overrides,
  } as NoSQLBillRecord;
}

test('parseGstr2bJsonString parses B2B, B2BA, CDNR, and CDNRA official portal sections accurately', () => {
  const payload = {
    data: {
      gstin: '24BBBBB1234B1Z1',
      rtnprd: '102026',
      docdata: {
        b2b: [
          {
            ctin: '24AAACS1234F1Z5',
            trdnm: 'Alpha Traders',
            inv: [
              {
                inum: 'INV-101',
                dt: '10-10-2026',
                pos: '24',
                typ: 'R',
                rev: 'N',
                txval: 10000,
                cgst: 900,
                sgst: 900,
                igst: 0,
                cess: 0,
                val: 11800,
                itcavl: 'Y',
              },
            ],
          },
        ],
        b2ba: [
          {
            ctin: '24AAACS1234F1Z5',
            trdnm: 'Alpha Traders',
            inv: [
              {
                oinum: 'INV-099',
                oidt: '15-09-2026',
                inum: 'INV-099-A',
                dt: '12-10-2026',
                pos: '24',
                typ: 'R',
                rev: 'N',
                items: [{ txval: 5000, cgst: 450, sgst: 450, igst: 0, cess: 0 }],
                val: 5900,
                itcavl: 'Y',
              },
            ],
          },
        ],
        cdnr: [
          {
            ctin: '27AABCU9603R1ZM',
            trdnm: 'Beta Packaging',
            nt: [
              {
                ntnum: 'CN-01',
                dt: '18-10-2026',
                typ: 'C',
                pos: '27',
                rev: 'N',
                txval: 2000,
                igst: 360,
                val: 2360,
                itcavl: 'Y',
              },
              {
                ntnum: 'DN-01',
                dt: '19-10-2026',
                typ: 'D',
                pos: '27',
                rev: 'N',
                txval: 1000,
                igst: 180,
                val: 1180,
                itcavl: 'Y',
              },
            ],
          },
        ],
        cdnra: [
          {
            ctin: '27AABCU9603R1ZM',
            trdnm: 'Beta Packaging',
            nt: [
              {
                ontnum: 'CN-OLD-7',
                ontdt: '20-09-2026',
                ntnum: 'CN-OLD-7A',
                dt: '20-10-2026',
                typ: 'C',
                pos: '27',
                rev: 'N',
                txval: 1000,
                igst: 180,
                val: 1180,
                itcavl: 'Y',
              },
            ],
          },
        ],
      },
    },
  };

  const res = parseGstr2bJsonString(JSON.stringify(payload));
  assert.equal(res.error, undefined);
  assert.equal(res.filingPeriod, '102026');
  assert.equal(res.gstin, '24BBBBB1234B1Z1');
  assert.equal(res.invoices.length, 5);
  assert.deepEqual(res.sectionCounts, { B2B: 1, B2BA: 1, CDNR: 2, CDNRA: 1 });

  const b2ba = res.invoices.find((i) => i.section === 'B2BA');
  assert.ok(b2ba);
  assert.equal(b2ba.originalInvoiceNumber, 'INV-099');
  assert.equal(b2ba.originalInvoiceDate, '2026-09-15');
  assert.equal(b2ba.taxableValue, 5000);
  assert.equal(b2ba.totalTaxAmount, 900);

  const cn = res.invoices.find((i) => i.invoiceNumber === 'CN-01');
  assert.equal(cn?.section, 'CDNR');
  assert.equal(cn?.noteType, 'C');

  const dn = res.invoices.find((i) => i.invoiceNumber === 'DN-01');
  assert.equal(dn?.section, 'CDNR');
  assert.equal(dn?.noteType, 'D');

  const cdnra = res.invoices.find((i) => i.section === 'CDNRA');
  assert.equal(cdnra?.originalInvoiceNumber, 'CN-OLD-7');
  assert.equal(cdnra?.originalInvoiceDate, '2026-09-20');
  assert.equal(cdnra?.noteType, 'C');
});

test('parseGstr2bExcelBuffer parses B2B, B2BA, CDNR, and CDNRA sheets including note types & original refs', () => {
  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['GSTIN of supplier', 'Trade/Legal name', 'Invoice number', 'Invoice type', 'Invoice Date', 'Invoice Value(₹)', 'Place of supply', 'Rate', 'Taxable Value (₹)', 'Integrated Tax(₹)', 'Central Tax(₹)', 'State/UT Tax(₹)', 'Cess(₹)', 'ITC Availability'],
      ['24AAACS1234F1Z5', 'Alpha Traders', 'INV-201', 'Regular', '10-10-2026', 11800, '24-Gujarat', 18, 10000, 0, 900, 900, 0, 'Yes'],
    ]),
    'B2B'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['GSTIN of supplier', 'Trade/Legal name', 'Original Invoice Number', 'Original Invoice Date', 'Invoice number', 'Invoice Date', 'Invoice Value(₹)', 'Place of supply', 'Taxable Value (₹)', 'Integrated Tax(₹)', 'Central Tax(₹)', 'State/UT Tax(₹)', 'Cess(₹)', 'ITC Availability'],
      ['24AAACS1234F1Z5', 'Alpha Traders', 'INV-150', '01-09-2026', 'INV-150-REV', '14-10-2026', 5900, '24-Gujarat', 5000, 0, 450, 450, 0, 'Yes'],
    ]),
    'B2BA'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['GSTIN of supplier', 'Trade/Legal name', 'Note number', 'Note type', 'Note Date', 'Note Value(₹)', 'Place of supply', 'Taxable Value (₹)', 'Integrated Tax(₹)', 'Central Tax(₹)', 'State/UT Tax(₹)', 'Cess(₹)', 'ITC Availability'],
      ['27AABCU9603R1ZM', 'Beta Packaging', 'CN-501', 'Credit Note', '18-10-2026', 2360, '27-Maharashtra', 2000, 360, 0, 0, 0, 'Yes'],
      ['27AABCU9603R1ZM', 'Beta Packaging', 'DN-502', 'Debit Note', '19-10-2026', 1180, '27-Maharashtra', 1000, 180, 0, 0, 0, 'Yes'],
    ]),
    'CDNR'
  );

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['GSTIN of supplier', 'Trade/Legal name', 'Original Note Number', 'Original Note Date', 'Note number', 'Note type', 'Note Date', 'Note Value(₹)', 'Place of supply', 'Taxable Value (₹)', 'Integrated Tax(₹)', 'Central Tax(₹)', 'State/UT Tax(₹)', 'Cess(₹)', 'ITC Availability'],
      ['24AAACS1234F1Z5', 'Alpha Traders', 'CN-008', '12-09-2026', 'CN-008A', 'C', '21-10-2026', 1180, '24-Gujarat', 1000, 0, 90, 90, 0, 'Yes'],
    ]),
    'CDNRA'
  );

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const res = parseGstr2bExcelBuffer(buf);

  assert.equal(res.error, undefined);
  assert.deepEqual(res.sectionCounts, { B2B: 1, B2BA: 1, CDNR: 2, CDNRA: 1 });
  const b2ba = res.invoices.find((i) => i.section === 'B2BA');
  assert.equal(b2ba?.originalInvoiceNumber, 'INV-150');
  assert.equal(b2ba?.invoiceNumber, 'INV-150-REV');
  const cn = res.invoices.find((i) => i.invoiceNumber === 'CN-501');
  assert.equal(cn?.noteType, 'C');
  const dn = res.invoices.find((i) => i.invoiceNumber === 'DN-502');
  assert.equal(dn?.noteType, 'D');
  const cdnra = res.invoices.find((i) => i.section === 'CDNRA');
  assert.equal(cdnra?.originalInvoiceNumber, 'CN-008');
  assert.equal(cdnra?.originalInvoiceDate, '2026-09-12');
});

test('reconcileBooksWithGstr2b matches B2BA by amended number first, then oinum fallback, and keeps Credit Notes separate from Invoices', () => {
  const books: NoSQLBillRecord[] = [
    // Exact B2BA match via amended invoice number
    makeBill({
      id: 'b-b2ba-exact',
      invoiceNumber: 'INV-10-REV',
      billDate: '2026-10-12',
      subtotal: 5000,
      cgstAmount: 450,
      sgstAmount: 450,
      taxAmount: 900,
      grandTotal: 5900,
    }),
    // Fallback B2BA match via original invoice number (oinum)
    makeBill({
      id: 'b-b2ba-orig',
      invoiceNumber: 'INV-20',
      billDate: '2026-10-12',
      subtotal: 4000,
      cgstAmount: 360,
      sgstAmount: 360,
      taxAmount: 720,
      grandTotal: 4720,
    }),
    // Regular invoice with number "001" — MUST NOT match Credit Note "001"
    makeBill({
      id: 'b-inv-1',
      invoiceNumber: '001',
      voucherType: 'Purchase',
      subtotal: 1000,
      cgstAmount: 90,
      sgstAmount: 90,
      taxAmount: 180,
      grandTotal: 1180,
    }),
    // Book Credit Note (negative amount auto-detection) matching CDNR CN
    makeBill({
      id: 'b-cn-1',
      invoiceNumber: 'CN-101',
      sellerGstin: '27AABCU9603R1ZM',
      voucherType: 'Purchase',
      subtotal: -2000,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: -360,
      taxAmount: -360,
      grandTotal: -2360,
    }),
  ];

  assert.equal(classifyBookDocument(books[3]).noteType, 'C');
  assert.equal(classifyBookDocument(books[3]).taxable, 2000);

  const portal = [
    {
      id: 'p-b2ba-exact',
      section: 'B2BA' as const,
      originalInvoiceNumber: 'INV-10',
      originalInvoiceDate: '2026-09-10',
      supplierGstin: '24AAACS1234F1Z5',
      tradeName: 'Alpha',
      invoiceNumber: 'INV-10-REV',
      invoiceDate: '2026-10-12',
      placeOfSupply: '24',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 5000,
      igstAmount: 0,
      cgstAmount: 450,
      sgstAmount: 450,
      cessAmount: 0,
      totalTaxAmount: 900,
      invoiceValue: 5900,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    {
      id: 'p-b2ba-orig',
      section: 'B2BA' as const,
      originalInvoiceNumber: 'INV-20',
      originalInvoiceDate: '2026-09-20',
      supplierGstin: '24AAACS1234F1Z5',
      tradeName: 'Alpha',
      invoiceNumber: 'INV-20-AM1',
      invoiceDate: '2026-10-12',
      placeOfSupply: '24',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 4000,
      igstAmount: 0,
      cgstAmount: 360,
      sgstAmount: 360,
      cessAmount: 0,
      totalTaxAmount: 720,
      invoiceValue: 4720,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Portal Credit Note with number "001" — must NOT match Purchase Invoice "001", and MUST add to ITC at risk
    {
      id: 'p-cn-001',
      section: 'CDNR' as const,
      noteType: 'C' as const,
      supplierGstin: '24AAACS1234F1Z5',
      tradeName: 'Alpha',
      invoiceNumber: '001',
      invoiceDate: '2026-10-10',
      placeOfSupply: '24',
      invoiceType: 'C',
      reverseCharge: 'N' as const,
      taxableValue: 1000,
      igstAmount: 0,
      cgstAmount: 90,
      sgstAmount: 90,
      cessAmount: 0,
      totalTaxAmount: 180,
      invoiceValue: 1180,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Portal Credit Note matching book negative Credit Note
    {
      id: 'p-cn-101',
      section: 'CDNR' as const,
      noteType: 'C' as const,
      supplierGstin: '27AABCU9603R1ZM',
      tradeName: 'Beta',
      invoiceNumber: 'CN-101',
      invoiceDate: '2026-10-10',
      placeOfSupply: '27',
      invoiceType: 'C',
      reverseCharge: 'N' as const,
      taxableValue: 2000,
      igstAmount: 360,
      cgstAmount: 0,
      sgstAmount: 0,
      cessAmount: 0,
      totalTaxAmount: 360,
      invoiceValue: 2360,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
  ];

  const { rows, summary } = reconcileBooksWithGstr2b(books, portal, 1);

  const exactAmendRow = rows.find((r) => r.bookBillId === 'b-b2ba-exact');
  assert.equal(exactAmendRow?.status, 'MATCHED');
  assert.equal(exactAmendRow?.section, 'B2BA');
  assert.equal(exactAmendRow?.matchedViaOriginalNo, undefined);

  const origAmendRow = rows.find((r) => r.bookBillId === 'b-b2ba-orig');
  assert.equal(origAmendRow?.status, 'MATCHED');
  assert.equal(origAmendRow?.section, 'B2BA');
  assert.equal(origAmendRow?.matchedViaOriginalNo, true);
  assert.equal(origAmendRow?.originalRefNo, 'INV-20');

  const inv001Row = rows.find((r) => r.bookBillId === 'b-inv-1');
  assert.equal(inv001Row?.status, 'IN_BOOKS_NOT_2B');

  const cn001Row = rows.find((r) => r.portalInvoiceId === 'p-cn-001');
  assert.equal(cn001Row?.status, 'IN_2B_NOT_BOOKS');

  const cn101Row = rows.find((r) => r.bookBillId === 'b-cn-1');
  assert.equal(cn101Row?.status, 'MATCHED');
  assert.equal(cn101Row?.section, 'CDNR');
  assert.equal(cn101Row?.noteType, 'C');
  assert.equal(cn101Row?.netTaxImpact2b, -360);

  // Net ITC checks:
  // Books: (900 + 720 + 180) - 360 = 1440
  assert.equal(summary.totalItcBooks, 1800);
  assert.equal(summary.creditNoteItcBooks, 360);
  assert.equal(summary.netItcBooks, 1440);

  // Portal: (900 + 720) - (180 + 360) = 1080
  assert.equal(summary.totalItc2b, 1620);
  assert.equal(summary.creditNoteItc2b, 540);
  assert.equal(summary.netItc2b, 1080);

  // ITC at Risk: unmatched invoice (180) + unbooked portal Credit Note (180) = 360
  assert.equal(summary.itcAtRisk, 360);

  // Section breakdown counts
  assert.equal(summary.sectionBreakdown.B2BA.count, 2);
  assert.equal(summary.sectionBreakdown.CDNR.count, 2);
  assert.equal(summary.sectionBreakdown.CDNR.netPortalTax, -540);
});

test('buildSampleGstr2bFromBooks and buildReconciliationReportWorkbook include all 4 GSTR-2B sections', () => {
  const books = [
    makeBill({ id: '1', invoiceNumber: 'INV-1' }),
    makeBill({ id: '2', invoiceNumber: 'INV-2' }),
    makeBill({ id: '3', invoiceNumber: 'INV-3' }),
    makeBill({ id: '4', invoiceNumber: 'INV-4' }),
  ];

  const sample = buildSampleGstr2bFromBooks(books);
  const sectionsPresent = new Set(sample.map((s) => s.section));
  assert.ok(sectionsPresent.has('B2B'));
  assert.ok(sectionsPresent.has('B2BA'));
  assert.ok(sectionsPresent.has('CDNR'));
  assert.ok(sectionsPresent.has('CDNRA'));

  const recon = reconcileBooksWithGstr2b(books, sample, 1);
  const wb = buildReconciliationReportWorkbook(recon.rows, recon.summary, 'Demo Client');

  assert.ok(wb.SheetNames.includes('Summary'));
  assert.ok(wb.SheetNames.includes('B2B_Invoices'));
  assert.ok(wb.SheetNames.includes('B2BA_Amended'));
  assert.ok(wb.SheetNames.includes('CDNR_Notes'));
  assert.ok(wb.SheetNames.includes('CDNRA_Amended_Notes'));
});

test('groupVendorFollowUps groups missing/mismatched items by GSTIN, excludes matched rows, and builds WhatsApp/email/Excel outputs', () => {
  const books = [
    makeBill({ id: 'ok', invoiceNumber: 'OK-1', sellerGstin: '24AAAAA1111A1Z1', shopName: 'Matched Vendor' }),
    makeBill({
      id: 'm1',
      invoiceNumber: 'INV-A1',
      sellerGstin: '27BBBBB2222B1Z2',
      shopName: 'Big Risk: Steel/Co [Pune]',
      subtotal: 20000,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 3600,
      taxAmount: 3600,
      grandTotal: 23600,
    }),
    makeBill({
      id: 'm2',
      invoiceNumber: 'INV-A2',
      sellerGstin: '27bbbbb2222b1z2',
      shopName: 'Big Risk: Steel/Co [Pune]',
      subtotal: 10000,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 1800,
      taxAmount: 1800,
      grandTotal: 11800,
    }),
    makeBill({
      id: 'm3',
      invoiceNumber: 'INV-C1',
      sellerGstin: '24CCCCC3333C1Z3',
      shopName: 'Small Variance Co',
      subtotal: 1000,
      cgstAmount: 90,
      sgstAmount: 90,
      igstAmount: 0,
      taxAmount: 180,
      grandTotal: 1180,
    }),
  ];

  const portal = [
    {
      id: 'p-ok',
      section: 'B2B' as const,
      supplierGstin: '24AAAAA1111A1Z1',
      tradeName: 'Matched Vendor',
      invoiceNumber: 'OK-1',
      invoiceDate: '2026-10-10',
      placeOfSupply: '24',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 10000,
      igstAmount: 0,
      cgstAmount: 900,
      sgstAmount: 900,
      cessAmount: 0,
      totalTaxAmount: 1800,
      invoiceValue: 11800,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    {
      id: 'p-m3',
      section: 'B2B' as const,
      supplierGstin: '24CCCCC3333C1Z3',
      tradeName: 'Small Variance Co',
      invoiceNumber: 'INV-C1',
      invoiceDate: '2026-10-10',
      placeOfSupply: '24',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 900,
      igstAmount: 0,
      cgstAmount: 81,
      sgstAmount: 81,
      cessAmount: 0,
      totalTaxAmount: 162,
      invoiceValue: 1062,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Unbooked Credit Note in 2B for Big Risk vendor -> adds to ITC at risk
    {
      id: 'p-cn',
      section: 'CDNR' as const,
      noteType: 'C' as const,
      supplierGstin: '27BBBBB2222B1Z2',
      tradeName: 'Big Risk: Steel/Co [Pune]',
      invoiceNumber: 'CN-99',
      invoiceDate: '2026-10-15',
      placeOfSupply: '27',
      invoiceType: 'C',
      reverseCharge: 'N' as const,
      taxableValue: 5000,
      igstAmount: 900,
      cgstAmount: 0,
      sgstAmount: 0,
      cessAmount: 0,
      totalTaxAmount: 900,
      invoiceValue: 5900,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
  ];

  const recon = reconcileBooksWithGstr2b(books, portal, 1);
  const vendors = groupVendorFollowUps(recon.rows);

  assert.equal(vendors.length, 2);
  // Sorted by highest ITC at risk first
  assert.equal(vendors[0].supplierGstin, '27BBBBB2222B1Z2');
  assert.equal(vendors[0].missingIn2bCount, 2);
  assert.equal(vendors[0].unbookedCreditNoteCount, 1);
  assert.equal(vendors[0].totalIssues, 3);
  assert.equal(vendors[0].itcAtRisk, 6300); // 3600 + 1800 + 900

  assert.equal(vendors[1].supplierGstin, '24CCCCC3333C1Z3');
  assert.equal(vendors[1].amountMismatchCount, 1);
  assert.equal(vendors[1].itcAtRisk, 18); // 180 - 162

  const wa = formatVendorFollowUpMessage(vendors[0], 'Acme Pvt Ltd', 'whatsapp', '2026-10');
  assert.ok(wa.body.includes('27BBBBB2222B1Z2'));
  assert.ok(wa.body.includes('INV-A1'));
  assert.ok(wa.body.includes('CN-99'));
  assert.ok(wa.body.includes('6,300.00'));

  const em = formatVendorFollowUpMessage(vendors[0], 'Acme Pvt Ltd', 'email', '2026-10');
  assert.ok(em.subject.includes('Acme Pvt Ltd'));
  assert.ok(em.body.includes('GSTR-3B'));

  const waUrl = buildWhatsAppShareUrl('9876543210', wa.body);
  assert.ok(waUrl.startsWith('https://wa.me/919876543210?text='));
  const waNoPhone = buildWhatsAppShareUrl('', wa.body);
  assert.ok(waNoPhone.startsWith('https://wa.me/?text='));
  const mailUrl = buildVendorMailtoUrl('ap@vendor.in', em.subject, em.body);
  assert.ok(mailUrl.startsWith('mailto:ap%40vendor.in?subject='));

  const wb = buildVendorFollowUpWorkbook(vendors, 'Acme Pvt Ltd', '2026-10');
  assert.equal(wb.SheetNames[0], 'Vendor_Summary');
  assert.equal(wb.SheetNames[1], 'All_Pending_Items');
  assert.equal(wb.SheetNames.length, 4); // 2 summary + 2 vendor sheets
  for (const name of wb.SheetNames) {
    assert.ok(name.length <= 31, `Sheet name too long: ${name}`);
    assert.ok(!/[\\/?*[\]:]/.test(name), `Invalid chars in sheet name: ${name}`);
  }
});

test('buildGstr3bTable4Working calculates 4(A)(1), 4(A)(3), 4(A)(5), 4(B)(2), 4(C), 4(D)(2), and reconciliation bridge accurately', () => {
  const books: NoSQLBillRecord[] = [
    // Regular B2B matched -> 4(A)(5)
    makeBill({
      id: 'B-B2B',
      sellerGstin: '24AAAAA1111A1Z1',
      invoiceNumber: 'INV-100',
      subtotal: 10000,
      cgstAmount: 900,
      sgstAmount: 900,
      igstAmount: 0,
      taxAmount: 1800,
      grandTotal: 11800,
    }),
    // Bill of Entry matched -> 4(A)(1)
    makeBill({
      id: 'B-BOE',
      sellerGstin: '27IMPEX1111A1Z2',
      invoiceNumber: 'BOE-501',
      isBillOfEntry: true,
      subtotal: 20000,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 3600,
      taxAmount: 3600,
      grandTotal: 23600,
    }),
    // Reverse Charge matched -> 4(A)(3)
    makeBill({
      id: 'B-RCM',
      sellerGstin: '24RCMGT1111A1Z3',
      invoiceNumber: 'GTA-77',
      subtotal: 5000,
      cgstAmount: 125,
      sgstAmount: 125,
      igstAmount: 0,
      taxAmount: 250,
      grandTotal: 5250,
    }),
    // Credit Note matched -> 4(B)(2)
    makeBill({
      id: 'B-CN',
      sellerGstin: '24AAAAA1111A1Z1',
      invoiceNumber: 'CN-10',
      voucherType: 'Credit Note',
      subtotal: -2000,
      cgstAmount: -180,
      sgstAmount: -180,
      igstAmount: 0,
      taxAmount: -360,
      grandTotal: -2360,
    }),
    // Pending in Books (Not in 2B) -> excluded from 4(A)(5), shown in pendingBooksNotIn2b
    makeBill({
      id: 'B-PEND',
      sellerGstin: '24PENDI1111A1Z4',
      invoiceNumber: 'PEND-1',
      subtotal: 4000,
      cgstAmount: 360,
      sgstAmount: 360,
      igstAmount: 0,
      taxAmount: 720,
      grandTotal: 4720,
    }),
  ];

  const portal = [
    // B2B regular
    {
      id: 'P-B2B',
      section: 'B2B' as const,
      supplierGstin: '24AAAAA1111A1Z1',
      tradeName: 'Alpha',
      invoiceNumber: 'INV-100',
      invoiceDate: '2026-10-10',
      placeOfSupply: '24-Gujarat',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 10000,
      igstAmount: 0,
      cgstAmount: 900,
      sgstAmount: 900,
      cessAmount: 100,
      totalTaxAmount: 1800,
      invoiceValue: 11800,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // B2BA amended (unbooked in books) -> 4(A)(5) + unbookedPortalItc
    {
      id: 'P-B2BA',
      section: 'B2BA' as const,
      originalInvoiceNumber: 'OLD-1',
      supplierGstin: '27UNBKD1111A1Z9',
      tradeName: 'Beta',
      invoiceNumber: 'OLD-1-REV',
      invoiceDate: '2026-10-11',
      placeOfSupply: '27-Maharashtra',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 5000,
      igstAmount: 900,
      cgstAmount: 0,
      sgstAmount: 0,
      cessAmount: 0,
      totalTaxAmount: 900,
      invoiceValue: 5900,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Debit Note (unbooked in books) -> 4(A)(5) + unbookedPortalItc
    {
      id: 'P-DN',
      section: 'CDNR' as const,
      noteType: 'D' as const,
      supplierGstin: '27UNBKD1111A1Z9',
      tradeName: 'Beta',
      invoiceNumber: 'DN-5',
      invoiceDate: '2026-10-12',
      placeOfSupply: '27-Maharashtra',
      invoiceType: 'D',
      reverseCharge: 'N' as const,
      taxableValue: 1000,
      igstAmount: 180,
      cgstAmount: 0,
      sgstAmount: 0,
      cessAmount: 0,
      totalTaxAmount: 180,
      invoiceValue: 1180,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Import Bill of Entry -> 4(A)(1)
    {
      id: 'P-BOE',
      section: 'B2B' as const,
      supplierGstin: '27IMPEX1111A1Z2',
      tradeName: 'Global Imports',
      invoiceNumber: 'BOE-501',
      invoiceDate: '2026-10-10',
      placeOfSupply: '27-Maharashtra',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 20000,
      igstAmount: 3600,
      cgstAmount: 0,
      sgstAmount: 0,
      cessAmount: 50,
      totalTaxAmount: 3600,
      invoiceValue: 23600,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Reverse charge -> 4(A)(3)
    {
      id: 'P-RCM',
      section: 'B2B' as const,
      supplierGstin: '24RCMGT1111A1Z3',
      tradeName: 'Swift GTA',
      invoiceNumber: 'GTA-77',
      invoiceDate: '2026-10-10',
      placeOfSupply: '24-Gujarat',
      invoiceType: 'R',
      reverseCharge: 'Y' as const,
      taxableValue: 5000,
      igstAmount: 0,
      cgstAmount: 125,
      sgstAmount: 125,
      cessAmount: 0,
      totalTaxAmount: 250,
      invoiceValue: 5250,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Credit Note matched (CDNR) -> 4(B)(2)
    {
      id: 'P-CN',
      section: 'CDNR' as const,
      noteType: 'C' as const,
      supplierGstin: '24AAAAA1111A1Z1',
      tradeName: 'Alpha',
      invoiceNumber: 'CN-10',
      invoiceDate: '2026-10-10',
      placeOfSupply: '24-Gujarat',
      invoiceType: 'C',
      reverseCharge: 'N' as const,
      taxableValue: 2000,
      igstAmount: 0,
      cgstAmount: 180,
      sgstAmount: 180,
      cessAmount: 10,
      totalTaxAmount: 360,
      invoiceValue: 2360,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Amended Credit Note unbooked (CDNRA) -> 4(B)(2)
    {
      id: 'P-CDNRA',
      section: 'CDNRA' as const,
      noteType: 'C' as const,
      originalInvoiceNumber: 'CN-01',
      supplierGstin: '27UNBKD1111A1Z9',
      tradeName: 'Beta',
      invoiceNumber: 'CN-01A',
      invoiceDate: '2026-10-13',
      placeOfSupply: '27-Maharashtra',
      invoiceType: 'C',
      reverseCharge: 'N' as const,
      taxableValue: 500,
      igstAmount: 90,
      cgstAmount: 0,
      sgstAmount: 0,
      cessAmount: 0,
      totalTaxAmount: 90,
      invoiceValue: 590,
      itcAvailable: 'YES' as const,
      filingPeriod: '102026',
    },
    // Ineligible ITC (itcAvailable: 'NO') -> 4(D)(2)
    {
      id: 'P-INEL',
      section: 'B2B' as const,
      supplierGstin: '24INELG1111A1Z5',
      tradeName: 'Blocked Supplies',
      invoiceNumber: 'BLK-9',
      invoiceDate: '2026-10-14',
      placeOfSupply: '24-Gujarat',
      invoiceType: 'R',
      reverseCharge: 'N' as const,
      taxableValue: 3000,
      igstAmount: 0,
      cgstAmount: 270,
      sgstAmount: 270,
      cessAmount: 0,
      totalTaxAmount: 540,
      invoiceValue: 3540,
      itcAvailable: 'NO' as const,
      filingPeriod: '102026',
    },
  ];

  const recon = reconcileBooksWithGstr2b(books, portal, 1);
  const working = buildGstr3bTable4Working(recon.rows, portal, books);

  // 4(A)(1) Import of goods
  assert.deepEqual(working.importOfGoods, {
    igst: 3600,
    cgst: 0,
    sgst: 0,
    cess: 50,
    total: 3650,
  });

  // 4(A)(3) Reverse charge
  assert.deepEqual(working.reverseChargeInward, {
    igst: 0,
    cgst: 125,
    sgst: 125,
    cess: 0,
    total: 250,
  });

  // 4(A)(5) All other eligible ITC (P-B2B + P-B2BA + P-DN)
  assert.deepEqual(working.eligibleAllOther, {
    igst: 1080, // 900 + 180
    cgst: 900,
    sgst: 900,
    cess: 100,
    total: 2980,
  });

  // 4(B)(2) Reversals (P-CN + P-CDNRA)
  assert.deepEqual(working.reversalsCreditNotes, {
    igst: 90,
    cgst: 180,
    sgst: 180,
    cess: 10,
    total: 460,
  });

  // 4(D)(2) Ineligible ITC (P-INEL)
  assert.deepEqual(working.ineligibleItc, {
    igst: 0,
    cgst: 270,
    sgst: 270,
    cess: 0,
    total: 540,
  });

  // 4(C) Net ITC = 4(A)(1) + 4(A)(3) + 4(A)(5) - 4(B)(2)
  assert.deepEqual(working.netItcAvailable, {
    igst: 4590, // 3600 + 0 + 1080 - 90
    cgst: 845,  // 0 + 125 + 900 - 180
    sgst: 845,  // 0 + 125 + 900 - 180
    cess: 140,  // 50 + 0 + 100 - 10
    total: 6420,
  });

  // Reconciliation bridge checks
  assert.equal(working.pendingBooksCount, 1);
  assert.equal(working.pendingBooksNotIn2b.total, 720);
  // Unbooked non-CN portal invoices: P-B2BA (900) + P-DN (180) + P-INEL (540) = 1620
  assert.equal(working.unbookedPortalCount, 3);
  assert.equal(working.unbookedPortalItc.total, 1620);
  // Books net ITC: 1800 + 3600 + 250 - 360 + 720 = 6010
  assert.equal(working.booksNetItc.total, 6010);
  // Variance: 4(C) - Books Net ITC
  assert.deepEqual(working.varianceVsBooks, {
    igst: 990,  // 4590 - 3600
    cgst: -360, // 845 - 1205
    sgst: -360, // 845 - 1205
    cess: 140,  // 140 - 0
    total: 410, // 6420 - 6010
  });
});

test('buildHsnPurchaseSummary aggregates items, subtracts Credit Notes, groups missing HSN last, and builds 3-sheet workbook', () => {
  const bills: NoSQLBillRecord[] = [
    makeBill({
      id: 'H-1',
      invoiceNumber: 'INV-1',
      items: [
        {
          id: 'item-1',
          itemName: 'Steel Pipes',
          hsnSac: '7304',
          quantity: 10,
          unit: 'KGS',
          unitPrice: 1000,
          discount: 0,
          taxableValue: 10000,
          gstRate: 18,
          cgstAmount: 900,
          sgstAmount: 900,
          igstAmount: 0,
          cessAmount: 0,
          lineTotal: 11800,
          extraColumns: {},
        },
        {
          id: 'item-2',
          itemName: 'Misc Charges',
          hsnSac: '',
          quantity: 1,
          unit: 'NOS',
          unitPrice: 500,
          discount: 0,
          taxableValue: 500,
          gstRate: 18,
          cgstAmount: 45,
          sgstAmount: 45,
          igstAmount: 0,
          cessAmount: 0,
          lineTotal: 590,
          extraColumns: {},
        },
      ],
    }),
    makeBill({
      id: 'H-2',
      invoiceNumber: 'INV-2',
      items: [
        {
          id: 'item-3',
          itemName: 'Steel Pipes Grade B',
          hsnSac: ' 7304 ',
          quantity: 5,
          unit: 'kgs',
          unitPrice: 1000,
          discount: 0,
          taxableValue: 5000,
          gstRate: 18,
          cgstAmount: 450,
          sgstAmount: 450,
          igstAmount: 0,
          cessAmount: 0,
          lineTotal: 5900,
          extraColumns: {},
        },
      ],
    }),
    // Credit Note subtracting from HSN 7304
    makeBill({
      id: 'H-CN',
      invoiceNumber: 'CN-1',
      voucherType: 'Credit Note',
      items: [
        {
          id: 'item-4',
          itemName: 'Returned Steel Pipes',
          hsnSac: '7304',
          quantity: 3,
          unit: 'KGS',
          unitPrice: 1000,
          discount: 0,
          taxableValue: 3000,
          gstRate: 18,
          cgstAmount: 270,
          sgstAmount: 270,
          igstAmount: 0,
          cessAmount: 0,
          lineTotal: 3540,
          extraColumns: {},
        },
      ],
    }),
    // Empty items bill -> UNSPECIFIED header fallback
    makeBill({
      id: 'H-EMPTY',
      invoiceNumber: 'INV-EMPTY',
      shopName: 'Legacy Vendor',
      subtotal: 1000,
      cgstAmount: 90,
      sgstAmount: 90,
      igstAmount: 0,
      taxAmount: 180,
      grandTotal: 1180,
      items: [],
    }),
  ];

  const hsnRows = buildHsnPurchaseSummary(bills);
  assert.equal(hsnRows.length, 2); // 7304 KGS 18% and UNSPECIFIED NOS 18%

  // First row must be 7304 (UNSPECIFIED sorted last)
  const steel = hsnRows[0];
  assert.equal(steel.hsnCode, '7304');
  assert.equal(steel.uqc, 'KGS');
  assert.equal(steel.gstRate, 18);
  assert.equal(steel.totalQty, 12); // 10 + 5 - 3
  assert.equal(steel.taxableValue, 12000); // 10000 + 5000 - 3000
  assert.equal(steel.cgst, 1080);
  assert.equal(steel.sgst, 1080);
  assert.equal(steel.totalTax, 2160);
  assert.equal(steel.invoiceValue, 14160);
  assert.equal(steel.docCount, 3);
  assert.equal(steel.noteAdjusted, true);

  // Last row must be UNSPECIFIED combining missing-HSN item + empty-items bill
  const unspecified = hsnRows[1];
  assert.equal(unspecified.hsnCode, 'UNSPECIFIED');
  assert.equal(unspecified.taxableValue, 1500); // 500 + 1000
  assert.equal(unspecified.totalTax, 270); // 90 + 180
  assert.equal(unspecified.docCount, 2);

  // Workbook generation check
  const recon = reconcileBooksWithGstr2b(bills, [], 1);
  const working = buildGstr3bTable4Working(recon.rows, [], bills);
  const wb = buildGstr3bAndHsnWorkbook(working, hsnRows, 'Acme Corp', '2026-10');
  assert.deepEqual(wb.SheetNames, ['GSTR3B_Table_4', 'HSN_Summary', 'HSN_Missing_Check']);

  const missingCheckRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets.HSN_Missing_Check
  );
  assert.equal(missingCheckRows.length, 1);
  assert.equal(missingCheckRows[0]['HSN/SAC Code'], 'UNSPECIFIED');
});

test('subscription plan gating strictly blocks free/guest users from paid features and applies ₹0 Launch Offer pricing', () => {
  // Pricing metadata: Pro (₹1,499) and Enterprise (₹3,999) are temporarily ₹0 Launch Offer
  assert.equal(SUBSCRIPTION_PLANS.starter.originalPriceInr, 0);
  assert.equal(SUBSCRIPTION_PLANS.starter.offerPriceInr, 0);
  assert.equal(SUBSCRIPTION_PLANS.starter.isLaunchOffer, false);

  assert.equal(SUBSCRIPTION_PLANS.pro.originalPriceInr, 1499);
  assert.equal(SUBSCRIPTION_PLANS.pro.offerPriceInr, 0);
  assert.equal(SUBSCRIPTION_PLANS.pro.isLaunchOffer, true);

  assert.equal(SUBSCRIPTION_PLANS.enterprise.originalPriceInr, 3999);
  assert.equal(SUBSCRIPTION_PLANS.enterprise.offerPriceInr, 0);
  assert.equal(SUBSCRIPTION_PLANS.enterprise.isLaunchOffer, true);

  // Guest user (not logged in) NEVER receives paid tier even if a stale subscription object is passed
  const enterpriseSub: UserSubscriptionRecord = {
    id: 'current',
    ownerId: 'uid-1',
    planId: 'enterprise',
    planName: 'Firm / Enterprise',
    status: 'active',
    billingCycle: 'monthly',
    originalPriceInr: 3999,
    offerPriceInr: 0,
    isLaunchOffer: true,
    paymentStatus: 'launch_offer_waived',
  };
  assert.equal(getEffectivePlanId(false, enterpriseSub), 'starter');
  assert.equal(getEffectivePlanId(true, null), 'starter');
  assert.equal(getEffectivePlanId(true, { ...enterpriseSub, planId: 'pro' }), 'pro');
  assert.equal(getEffectivePlanId(true, enterpriseSub), 'enterprise');

  // Starter (₹0): strictly locked out of Pro & Enterprise features and capped at 1 client
  assert.equal(hasPlanEntitlement('starter', 'gstr2bReconciliation'), false);
  assert.equal(hasPlanEntitlement('starter', 'zohoAndBusyExports'), false);
  assert.equal(hasPlanEntitlement('starter', 'gstr3bAndHsnWorking'), false);
  assert.equal(hasPlanEntitlement('starter', 'vendorFollowUps'), false);
  assert.equal(hasPlanEntitlement('starter', 'multiClient'), false);
  assert.equal(hasPlanEntitlement('starter', 'teamRbac'), false);
  assert.equal(hasPlanEntitlement('starter', 'apiKeysAccess'), false);
  assert.equal(canCreateAdditionalClient('starter', 0), true);
  assert.equal(canCreateAdditionalClient('starter', 1), false);

  // CA Practice Pro (₹1,499 -> ₹0 Offer): unlocks GSTR-2B, Zoho/Busy, 3B/HSN, Vendor Follow-Ups & up to 25 clients; NOT Team RBAC / API keys
  assert.equal(hasPlanEntitlement('pro', 'gstr2bReconciliation'), true);
  assert.equal(hasPlanEntitlement('pro', 'zohoAndBusyExports'), true);
  assert.equal(hasPlanEntitlement('pro', 'gstr3bAndHsnWorking'), true);
  assert.equal(hasPlanEntitlement('pro', 'vendorFollowUps'), true);
  assert.equal(hasPlanEntitlement('pro', 'multiClient'), true);
  assert.equal(hasPlanEntitlement('pro', 'teamRbac'), false);
  assert.equal(hasPlanEntitlement('pro', 'apiKeysAccess'), false);
  assert.equal(canCreateAdditionalClient('pro', 1), true);
  assert.equal(canCreateAdditionalClient('pro', 24), true);
  assert.equal(canCreateAdditionalClient('pro', 25), false);

  // Firm / Enterprise (₹3,999 -> ₹0 Offer): unlocks all features & up to 200 clients
  assert.equal(hasPlanEntitlement('enterprise', 'gstr2bReconciliation'), true);
  assert.equal(hasPlanEntitlement('enterprise', 'teamRbac'), true);
  assert.equal(hasPlanEntitlement('enterprise', 'apiKeysAccess'), true);
  assert.equal(canCreateAdditionalClient('enterprise', 199), true);
  assert.equal(canCreateAdditionalClient('enterprise', 200), false);

  // Hierarchy comparison
  assert.equal(isPlanSufficient('starter', 'pro'), false);
  assert.equal(isPlanSufficient('pro', 'pro'), true);
  assert.equal(isPlanSufficient('pro', 'enterprise'), false);
  assert.equal(isPlanSufficient('enterprise', 'pro'), true);
});
