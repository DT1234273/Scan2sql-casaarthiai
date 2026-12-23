import * as XLSX from 'xlsx';
import type { NoSQLBillRecord } from './App';
import { validateIndianGstin } from './caValidation';
import type { TallySettings } from './caWorkspaceTypes';
import { decDiff, decSub, decSum, roundDecimal } from './lineItemReconciliation';

export interface TallyBillValidationIssue {
  billId: string;
  invoiceNumber: string;
  shopName: string;
  billDate: string;
  grandTotal: number;
  reasons: string[];
  canSkip: boolean;
}

export function escapeXml(unsafe: string | number | undefined | null): string {
  const str = String(unsafe ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatTallyDateYYYYMMDD(dateInput: string): string {
  const raw = (dateInput || '').trim();
  // Match YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}${m}${d}`;
  }
  // Match DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    return `${y}${m}${d}`;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function formatBusyDateDDMMYYYY(dateInput: string): string {
  const ymd = formatTallyDateYYYYMMDD(dateInput);
  return `${ymd.slice(6, 8)}-${ymd.slice(4, 6)}-${ymd.slice(0, 4)}`;
}

export function validateBillsForTallyExport(
  bills: NoSQLBillRecord[],
  settings: TallySettings
): {
  validBills: NoSQLBillRecord[];
  blockedIssues: TallyBillValidationIssue[];
} {
  const validBills: NoSQLBillRecord[] = [];
  const blockedIssues: TallyBillValidationIssue[] = [];

  for (const bill of bills) {
    const reasons: string[] = [];

    if (!bill.invoiceNumber || !bill.invoiceNumber.trim()) {
      reasons.push('Missing Invoice Number');
    }

    if (!bill.billDate || !bill.billDate.trim()) {
      reasons.push('Missing Invoice Date');
    } else {
      const hasValidFormat =
        /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(bill.billDate.trim()) ||
        /^\d{1,2}[-/]\d{1,2}[-/]\d{4}/.test(bill.billDate.trim());
      if (!hasValidFormat) {
        reasons.push(`Unrecognized Date Format ("${bill.billDate}")`);
      }
    }

    if (bill.sellerGstin && bill.sellerGstin.trim().length > 0) {
      const gstCheck = validateIndianGstin(bill.sellerGstin);
      if (!gstCheck.isValid) {
        reasons.push(`Invalid Seller GSTIN (${gstCheck.message})`);
      }
    }

    const sub = Number(bill.subtotal) || 0;
    const cgst = Number(bill.cgstAmount) || 0;
    const sgst = Number(bill.sgstAmount) || 0;
    const igst = Number(bill.igstAmount) || 0;
    const cess = decSum((bill.items || []).map((i) => i.cessAmount ?? 0));
    const gstWithoutCess = decSum([cgst, sgst, igst]);
    const rawTax = Number(bill.taxAmount) || 0;
    const totalTax =
      rawTax !== 0
        ? cess !== 0 && decDiff(rawTax, gstWithoutCess, 2) <= 0.02
          ? decSum([rawTax, cess])
          : rawTax
        : decSum([cgst, sgst, igst, cess]);
    const disc = Number(bill.discountAmount) || 0;
    const lineTaxableSum = decSum((bill.items || []).map((i) => i.taxableValue ?? 0));
    const lineDiscountSum = decSum((bill.items || []).map((i) => i.discount ?? 0));
    // If subtotal already equals sum(line.taxableValue) and lines already deducted the discount before tax, do not subtract disc a second time
    const subAlreadyNetOfLineDisc =
      (bill.items || []).length > 0 &&
      disc !== 0 &&
      decDiff(sub, lineTaxableSum, 2) <= 0.02 &&
      decDiff(disc, lineDiscountSum, 2) <= 0.02 &&
      !(bill.items || []).some((i) => i.discountBasis === 'after_tax');
    const effectiveHeaderDisc = subAlreadyNetOfLineDisc ? 0 : disc;
    const rawOtherCharges =
      bill.otherCharges !== undefined ? bill.otherCharges : bill.extraHeaderFields?.otherCharges;
    const otherCharges = Number(rawOtherCharges || 0) || 0;
    const roundOff = typeof bill.roundOff === 'number' && Number.isFinite(bill.roundOff) ? bill.roundOff : 0;
    const grand = Number(bill.grandTotal) || 0;
    const isCreditNote = /credit\s*note/i.test(bill.voucherType || '') || grand < 0;

    const expectedGrand = decSub(decSum([sub, totalTax, otherCharges, roundOff]), effectiveHeaderDisc, 2);
    const diff = decDiff(grand, expectedGrand, 2);
    if (!isCreditNote && grand <= 0) {
      reasons.push('Grand Total is zero or negative');
    } else if (isCreditNote && grand === 0) {
      reasons.push('Credit Note Grand Total is zero');
    } else if (diff > 2.0) {
      reasons.push(
        `Tax Math Mismatch: Taxable (₹${sub.toFixed(2)}) + Tax (₹${totalTax.toFixed(2)}) = ₹${expectedGrand.toFixed(2)}, but Grand Total is ₹${grand.toFixed(2)} (Diff: ₹${diff.toFixed(2)})`
      );
    }

    const rawApprovalStatus = String((bill as any).approvalStatus || 'approved').trim();
    const approvalStatus = rawApprovalStatus.toLowerCase();
    if (settings.onlyExportApprovedBills && approvalStatus !== 'approved') {
      reasons.push(`Bill status is "${rawApprovalStatus}" (Only Approved bills enabled)`);
    }

    if (reasons.length > 0) {
      blockedIssues.push({
        billId: bill.id,
        invoiceNumber: bill.invoiceNumber || '(No Invoice No)',
        shopName: bill.shopName || 'Unnamed Supplier',
        billDate: bill.billDate || '(No Date)',
        grandTotal: grand,
        reasons,
        canSkip: true,
      });
    } else {
      validBills.push(bill);
    }
  }

  return { validBills, blockedIssues };
}

/**
 * Generates TallyPrime-importable XML adhering strictly to Tally XML Schema:
 * ENVELOPE > HEADER (TALLYREQUEST Import Data) > BODY > IMPORTDATA >
 * REQUESTDESC (REPORTNAME Vouchers, STATICVARIABLES SVCURRENTCOMPANY) >
 * REQUESTDATA > TALLYMESSAGE > VOUCHER VCHTYPE="Purchase" ACTION="Create"
 *
 * Sign conventions in Tally XML:
 * - DEBIT entry: <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE> and <AMOUNT>-100.00</AMOUNT>
 * - CREDIT entry: <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE> and <AMOUNT>100.00</AMOUNT>
 */
export function generateTallyPrimeXml(bills: NoSQLBillRecord[], settings: TallySettings): string {
  const vchType = settings.defaultVoucherType?.trim() || 'Purchase';
  const companyName = settings.companyName?.trim() || 'CA Saarthi AI Client Books';
  const purchaseLedger = settings.purchaseLedgerName?.trim() || 'Purchase Account';
  const cgstLedger = settings.cgstLedgerName?.trim() || 'Input CGST';
  const sgstLedger = settings.sgstLedgerName?.trim() || 'Input SGST';
  const igstLedger = settings.igstLedgerName?.trim() || 'Input IGST';
  const roundOffLedger = settings.roundOffLedgerName?.trim() || 'Round Off';
  const otherChargesLedger = settings.otherChargesLedgerName?.trim() || 'Freight & Other Charges';

  const xmlLines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ENVELOPE>',
    '  <HEADER>',
    '    <TALLYREQUEST>Import Data</TALLYREQUEST>',
    '  </HEADER>',
    '  <BODY>',
    '    <IMPORTDATA>',
    '      <REQUESTDESC>',
    '        <REPORTNAME>Vouchers</REPORTNAME>',
    '        <STATICVARIABLES>',
    `          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>`,
    '        </STATICVARIABLES>',
    '      </REQUESTDESC>',
    '      <REQUESTDATA>',
  ];

  // Optional: Auto-create missing Party Ledgers & Tax Ledgers
  if (settings.autoCreateMissingPartyLedgers) {
    const uniqueSuppliers = new Map<string, { name: string; gstin: string; stateName: string }>();
    for (const bill of bills) {
      const partyName = (bill.shopName || 'Sundry Creditor').trim();
      if (!uniqueSuppliers.has(partyName.toUpperCase())) {
        const gstCheck = validateIndianGstin(bill.sellerGstin);
        uniqueSuppliers.set(partyName.toUpperCase(), {
          name: partyName,
          gstin: gstCheck.normalized || (bill.sellerGstin || '').trim(),
          stateName: gstCheck.stateName || bill.supplierState || bill.placeOfSupply || '',
        });
      }
    }

    // Standard Purchase & Tax Ledgers
    const hasAnyCess = bills.some((b) =>
      (b.items || []).some((i) => Math.abs(Number(i.cessAmount) || 0) > 0)
    );
    const systemLedgers: Array<{ name: string; parent: string }> = [
      { name: purchaseLedger, parent: 'Purchase Accounts' },
      { name: cgstLedger, parent: 'Duties & Taxes' },
      { name: sgstLedger, parent: 'Duties & Taxes' },
      { name: igstLedger, parent: 'Duties & Taxes' },
      ...(hasAnyCess ? [{ name: 'Input GST Cess', parent: 'Duties & Taxes' }] : []),
      { name: roundOffLedger, parent: 'Indirect Expenses' },
      { name: otherChargesLedger, parent: 'Indirect Expenses' },
    ];

    for (const sysLed of systemLedgers) {
      xmlLines.push(
        '        <TALLYMESSAGE xmlns:UDF="TallyUDF">',
        `          <LEDGER NAME="${escapeXml(sysLed.name)}" ACTION="Create">`,
        '            <NAME.LIST>',
        `              <NAME>${escapeXml(sysLed.name)}</NAME>`,
        '            </NAME.LIST>',
        `            <PARENT>${escapeXml(sysLed.parent)}</PARENT>`,
        '            <ISBILLWISEON>No</ISBILLWISEON>',
        '          </LEDGER>',
        '        </TALLYMESSAGE>'
      );
    }

    for (const supplier of uniqueSuppliers.values()) {
      const regType = supplier.gstin.length === 15 ? 'Regular' : 'Unregistered';
      xmlLines.push(
        '        <TALLYMESSAGE xmlns:UDF="TallyUDF">',
        `          <LEDGER NAME="${escapeXml(supplier.name)}" ACTION="Create">`,
        '            <NAME.LIST>',
        `              <NAME>${escapeXml(supplier.name)}</NAME>`,
        '            </NAME.LIST>',
        '            <PARENT>Sundry Creditors</PARENT>',
        '            <ISBILLWISEON>Yes</ISBILLWISEON>',
        `            <GSTREGISTRATIONTYPE>${regType}</GSTREGISTRATIONTYPE>`,
        supplier.gstin ? `            <PARTYGSTIN>${escapeXml(supplier.gstin)}</PARTYGSTIN>` : '',
        supplier.stateName ? `            <LEDSTATENAME>${escapeXml(supplier.stateName)}</LEDSTATENAME>` : '',
        '          </LEDGER>',
        '        </TALLYMESSAGE>'
      );
    }
  }

  // Generate Voucher Messages
  bills.forEach((bill, idx) => {
    const tallyDate = formatTallyDateYYYYMMDD(bill.billDate);
    const partyName = (bill.shopName || 'Cash / Sundry Creditor').trim();
    const invoiceNo = (bill.invoiceNumber || `VCH-${idx + 1}`).trim();
    const gstCheck = validateIndianGstin(bill.sellerGstin);
    const partyGstin = gstCheck.normalized || (bill.sellerGstin || '').trim();
    const stateName = gstCheck.stateName || bill.supplierState || bill.placeOfSupply || '';

    const subtotal = roundDecimal(Number(bill.subtotal) || 0, 2);
    let cgst = roundDecimal(Number(bill.cgstAmount) || 0, 2);
    let sgst = roundDecimal(Number(bill.sgstAmount) || 0, 2);
    let igst = roundDecimal(Number(bill.igstAmount) || 0, 2);
    const cess = decSum((bill.items || []).map((i) => i.cessAmount ?? 0));
    const rawTax = roundDecimal(Number(bill.taxAmount) || 0, 2);

    // If only total tax was populated without split, split into CGST + SGST equally (preserving sign)
    if (cgst === 0 && sgst === 0 && igst === 0 && Math.abs(rawTax) > 0) {
      cgst = roundDecimal(rawTax / 2, 2);
      sgst = decSub(rawTax, cgst, 2);
    }

    const rawOtherCharges =
      bill.otherCharges !== undefined ? bill.otherCharges : bill.extraHeaderFields?.otherCharges;
    const otherCharges = roundDecimal(Number(rawOtherCharges || 0) || 0, 2);
    const discount = roundDecimal(Number(bill.discountAmount) || 0, 2);
    const grandTotal = roundDecimal(Number(bill.grandTotal) || 0, 2);

    const isCreditNote = /credit\s*note/i.test(bill.voucherType || '') || grandTotal < 0;
    const billVchType = isCreditNote
      ? 'Credit Note'
      : /debit\s*note/i.test(bill.voucherType || '')
      ? 'Debit Note'
      : vchType;

    const itemSummary =
      bill.items && bill.items.length > 0
        ? bill.items.map((i) => `${i.itemName} (${i.quantity} ${i.unit || 'NOS'})`).join(', ')
        : isCreditNote
        ? 'Credit Note'
        : 'Purchase Bill';
    const narration = isCreditNote
      ? `Being credit note recorded against Ref No. ${invoiceNo} dtd ${bill.billDate} from ${partyName}. Items: ${itemSummary.slice(0, 220)}`
      : `Being purchase recorded against Invoice No. ${invoiceNo} dtd ${bill.billDate} from ${partyName}. Items: ${itemSummary.slice(0, 220)}`;

    // Tally sign convention:
    // - Regular Purchase: Party CREDIT (+), Purchase & Taxes DEBIT (-)
    // - Credit Note reversal: Party DEBIT (-), Purchase & Taxes CREDIT (+)
    const partyIsDebit = isCreditNote;
    const taxIsDebit = !isCreditNote;
    const absGrand = roundDecimal(Math.abs(grandTotal), 2);
    const lineTaxableSum = decSum((bill.items || []).map((i) => i.taxableValue ?? 0));
    const lineDiscountSum = decSum((bill.items || []).map((i) => i.discount ?? 0));
    const subAlreadyNetOfLineDisc =
      (bill.items || []).length > 0 &&
      discount !== 0 &&
      decDiff(subtotal, lineTaxableSum, 2) <= 0.02 &&
      decDiff(discount, lineDiscountSum, 2) <= 0.02 &&
      !(bill.items || []).some((i) => i.discountBasis === 'after_tax');
    const effectiveHeaderDiscount = subAlreadyNetOfLineDisc ? 0 : discount;
    const absNetTaxable = roundDecimal(
      Math.max(0, decSub(Math.abs(subtotal), Math.abs(effectiveHeaderDiscount), 2)),
      2
    );
    const absCgst = roundDecimal(Math.abs(cgst), 2);
    const absSgst = roundDecimal(Math.abs(sgst), 2);
    const absIgst = roundDecimal(Math.abs(igst), 2);
    const absCess = roundDecimal(Math.abs(cess), 2);
    const absOther = roundDecimal(Math.abs(otherCharges), 2);

    const sumCounterBeforeRound = decSum(
      [absNetTaxable, absCgst, absSgst, absIgst, absCess, absOther],
      2
    );
    // Difference needed on counter-side (DEBIT for Purchase, CREDIT for Credit Note) so sum(all amounts) === 0
    const computedRoundOff = decSub(absGrand, sumCounterBeforeRound, 2);

    const formatTallyEntryAmount = (amt: number, isDebit: boolean): string =>
      isDebit ? `-${Math.abs(amt).toFixed(2)}` : Math.abs(amt).toFixed(2);

    xmlLines.push(
      '        <TALLYMESSAGE xmlns:UDF="TallyUDF">',
      `          <VOUCHER VCHTYPE="${escapeXml(billVchType)}" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
      `            <DATE>${tallyDate}</DATE>`,
      `            <EFFECTIVEDATE>${tallyDate}</EFFECTIVEDATE>`,
      `            <VOUCHERTYPENAME>${escapeXml(billVchType)}</VOUCHERTYPENAME>`,
      `            <VOUCHERNUMBER>${escapeXml(invoiceNo)}</VOUCHERNUMBER>`,
      `            <REFERENCE>${escapeXml(invoiceNo)}</REFERENCE>`,
      `            <REFERENCEDATE>${tallyDate}</REFERENCEDATE>`,
      `            <PARTYLEDGERNAME>${escapeXml(partyName)}</PARTYLEDGERNAME>`,
      `            <PARTYNAME>${escapeXml(partyName)}</PARTYNAME>`,
      partyGstin ? `            <PARTYGSTIN>${escapeXml(partyGstin)}</PARTYGSTIN>` : '',
      stateName ? `            <STATENAME>${escapeXml(stateName)}</STATENAME>` : '',
      stateName ? `            <PLACEOFSUPPLY>${escapeXml(stateName)}</PLACEOFSUPPLY>` : '',
      `            <NARRATION>${escapeXml(narration)}</NARRATION>`,
      '            <ISINVOICE>No</ISINVOICE>',
      '            <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>',
      '',
      `            <!-- 1. Party Ledger Entry (${partyIsDebit ? 'DEBIT: ISDEEMEDPOSITIVE=Yes, Negative Amount' : 'CREDIT: ISDEEMEDPOSITIVE=No, Positive Amount'}) -->`,
      '            <ALLLEDGERENTRIES.LIST>',
      `              <LEDGERNAME>${escapeXml(partyName)}</LEDGERNAME>`,
      `              <ISDEEMEDPOSITIVE>${partyIsDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
      '              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>',
      `              <AMOUNT>${formatTallyEntryAmount(absGrand, partyIsDebit)}</AMOUNT>`,
      '              <BILLALLOCATIONS.LIST>',
      `                <NAME>${escapeXml(invoiceNo)}</NAME>`,
      '                <BILLTYPE>New Ref</BILLTYPE>',
      `                <AMOUNT>${formatTallyEntryAmount(absGrand, partyIsDebit)}</AMOUNT>`,
      '              </BILLALLOCATIONS.LIST>',
      '            </ALLLEDGERENTRIES.LIST>',
      '',
      `            <!-- 2. Purchase Ledger Entry (${taxIsDebit ? 'DEBIT: ISDEEMEDPOSITIVE=Yes, Negative Amount' : 'CREDIT: ISDEEMEDPOSITIVE=No, Positive Amount'}) -->`,
      '            <ALLLEDGERENTRIES.LIST>',
      `              <LEDGERNAME>${escapeXml(purchaseLedger)}</LEDGERNAME>`,
      `              <ISDEEMEDPOSITIVE>${taxIsDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
      '              <ISPARTYLEDGER>No</ISPARTYLEDGER>',
      `              <AMOUNT>${formatTallyEntryAmount(absNetTaxable, taxIsDebit)}</AMOUNT>`,
      '            </ALLLEDGERENTRIES.LIST>'
    );

    if (absCgst > 0) {
      xmlLines.push(
        '            <ALLLEDGERENTRIES.LIST>',
        `              <LEDGERNAME>${escapeXml(cgstLedger)}</LEDGERNAME>`,
        `              <ISDEEMEDPOSITIVE>${taxIsDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
        '              <ISPARTYLEDGER>No</ISPARTYLEDGER>',
        `              <AMOUNT>${formatTallyEntryAmount(absCgst, taxIsDebit)}</AMOUNT>`,
        '            </ALLLEDGERENTRIES.LIST>'
      );
    }

    if (absSgst > 0) {
      xmlLines.push(
        '            <ALLLEDGERENTRIES.LIST>',
        `              <LEDGERNAME>${escapeXml(sgstLedger)}</LEDGERNAME>`,
        `              <ISDEEMEDPOSITIVE>${taxIsDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
        '              <ISPARTYLEDGER>No</ISPARTYLEDGER>',
        `              <AMOUNT>${formatTallyEntryAmount(absSgst, taxIsDebit)}</AMOUNT>`,
        '            </ALLLEDGERENTRIES.LIST>'
      );
    }

    if (absIgst > 0) {
      xmlLines.push(
        '            <ALLLEDGERENTRIES.LIST>',
        `              <LEDGERNAME>${escapeXml(igstLedger)}</LEDGERNAME>`,
        `              <ISDEEMEDPOSITIVE>${taxIsDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
        '              <ISPARTYLEDGER>No</ISPARTYLEDGER>',
        `              <AMOUNT>${formatTallyEntryAmount(absIgst, taxIsDebit)}</AMOUNT>`,
        '            </ALLLEDGERENTRIES.LIST>'
      );
    }

    if (absCess > 0) {
      xmlLines.push(
        '            <ALLLEDGERENTRIES.LIST>',
        '              <LEDGERNAME>Input GST Cess</LEDGERNAME>',
        `              <ISDEEMEDPOSITIVE>${taxIsDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
        '              <ISPARTYLEDGER>No</ISPARTYLEDGER>',
        `              <AMOUNT>${formatTallyEntryAmount(absCess, taxIsDebit)}</AMOUNT>`,
        '            </ALLLEDGERENTRIES.LIST>'
      );
    }

    if (absOther > 0) {
      xmlLines.push(
        '            <ALLLEDGERENTRIES.LIST>',
        `              <LEDGERNAME>${escapeXml(otherChargesLedger)}</LEDGERNAME>`,
        `              <ISDEEMEDPOSITIVE>${taxIsDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
        '              <ISPARTYLEDGER>No</ISPARTYLEDGER>',
        `              <AMOUNT>${formatTallyEntryAmount(absOther, taxIsDebit)}</AMOUNT>`,
        '            </ALLLEDGERENTRIES.LIST>'
      );
    }

    if (Math.abs(computedRoundOff) >= 0.01) {
      const isDebitRoundOff = taxIsDebit ? computedRoundOff > 0 : computedRoundOff < 0;
      xmlLines.push(
        '            <ALLLEDGERENTRIES.LIST>',
        `              <LEDGERNAME>${escapeXml(roundOffLedger)}</LEDGERNAME>`,
        `              <ISDEEMEDPOSITIVE>${isDebitRoundOff ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
        '              <ISPARTYLEDGER>No</ISPARTYLEDGER>',
        `              <AMOUNT>${formatTallyEntryAmount(Math.abs(computedRoundOff), isDebitRoundOff)}</AMOUNT>`,
        '            </ALLLEDGERENTRIES.LIST>'
      );
    }

    xmlLines.push('          </VOUCHER>', '        </TALLYMESSAGE>');
  });

  xmlLines.push(
    '      </REQUESTDATA>',
    '    </IMPORTDATA>',
    '  </BODY>',
    '</ENVELOPE>'
  );

  return xmlLines.filter((line) => line !== '').join('\r\n');
}

export function downloadTallyPrimeXml(
  bills: NoSQLBillRecord[],
  settings: TallySettings,
  filename = `CASaarthiAI_TallyPrime_Vouchers_${new Date().toISOString().slice(0, 10)}.xml`
): void {
  const xml = generateTallyPrimeXml(bills, settings);
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Zoho Books Bills Import CSV
 * Documented Column Mapping:
 * Bill Number, Bill Date, Due Date, Vendor Name, Vendor GSTIN, GST Treatment,
 * Source of Supply, Destination of Supply, Item Name, HSN/SAC, Account,
 * Quantity, Rate, Discount, Tax Name, Tax Percentage, CGST Amount, SGST Amount, IGST Amount,
 * Item Total, Currency Code, Notes
 */
export const ZOHO_BOOKS_COLUMN_MAPPING_DOCS = [
  { column: 'Bill Number', source: 'invoiceNumber', description: 'Supplier Tax Invoice Number' },
  { column: 'Bill Date', source: 'billDate (YYYY-MM-DD)', description: 'Invoice Date' },
  { column: 'Due Date', source: 'dueDate || billDate', description: 'Payment Due Date' },
  { column: 'Vendor Name', source: 'shopName', description: 'Supplier / Party Name' },
  { column: 'Vendor GSTIN', source: 'sellerGstin', description: '15-char Supplier GSTIN' },
  { column: 'GST Treatment', source: 'Auto (vat_registered / unregistered)', description: 'Zoho GST classification' },
  { column: 'Source of Supply', source: 'Seller State Code', description: '2-letter or State Code from GSTIN' },
  { column: 'Item Name', source: 'item.itemName', description: 'Line item description' },
  { column: 'HSN/SAC', source: 'item.hsnSac', description: 'HSN or SAC code' },
  { column: 'Account', source: 'Purchase Account', description: 'Expense / Purchase Ledger' },
  { column: 'Quantity', source: 'item.quantity', description: 'Billed Quantity' },
  { column: 'Rate', source: 'item.unitPrice', description: 'Unit Price before Tax' },
  { column: 'Tax Percentage', source: 'item.gstRate', description: 'Applicable GST % (e.g. 18)' },
  { column: 'Item Total', source: 'item.lineTotal', description: 'Total line amount' },
];

export function exportZohoBooksCsv(
  bills: NoSQLBillRecord[],
  filename = `CASaarthiAI_ZohoBooks_Bills_${new Date().toISOString().slice(0, 10)}.csv`
): void {
  const headers = [
    'Bill Number',
    'Bill Date',
    'Due Date',
    'Vendor Name',
    'Vendor GSTIN',
    'GST Treatment',
    'Source of Supply',
    'Destination of Supply',
    'PurchaseOrder',
    'Item Name',
    'HSN/SAC',
    'Account',
    'Quantity',
    'Usage unit',
    'Rate',
    'Discount',
    'Tax Name',
    'Tax Percentage',
    'CGST Amount',
    'SGST Amount',
    'IGST Amount',
    'Item Total',
    'Currency Code',
    'Notes',
  ];

  const escapeCsv = (val: string | number | undefined): string => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows: string[] = [headers.map(escapeCsv).join(',')];

  for (const bill of bills) {
    const sellerGst = validateIndianGstin(bill.sellerGstin);
    const buyerGst = validateIndianGstin(bill.buyerGstin);
    const gstTreatment = sellerGst.isValid ? 'vat_registered' : 'unregistered';
    const sourceState = sellerGst.stateCode || bill.supplierState || bill.placeOfSupply || '';
    const destState = buyerGst.stateCode || bill.buyerState || sourceState || '';
    const dueDate = bill.dueDate || bill.extraHeaderFields?.dueDate || bill.billDate;
    const poNumber = bill.poNumber || bill.extraHeaderFields?.poNumber || '';
    const currency = bill.currency || bill.extraHeaderFields?.currency || 'INR';

    const items =
      bill.items && bill.items.length > 0
        ? bill.items
        : [
            {
              id: `${bill.id}-1`,
              itemName: bill.shopName || 'Purchase Item',
              hsnSac: '',
              quantity: 1,
              unit: 'PCS',
              unitPrice: bill.subtotal,
              discount: bill.discountAmount,
              taxableValue: bill.subtotal,
              gstRate: bill.subtotal > 0 ? Number(((bill.taxAmount / bill.subtotal) * 100).toFixed(0)) : 0,
              cgstAmount: bill.cgstAmount,
              sgstAmount: bill.sgstAmount,
              igstAmount: bill.igstAmount,
              lineTotal: bill.grandTotal,
              extraColumns: {},
            },
          ];

    for (const item of items) {
      const itemIgst = Number(item.igstAmount) || 0;
      const itemCgst = Number(item.cgstAmount) || 0;
      const itemSgst = Number(item.sgstAmount) || 0;
      const isIgst =
        Math.abs(itemIgst) > 0 ||
        (Math.abs(itemCgst) === 0 && Math.abs(itemSgst) === 0 && Math.abs(Number(bill.igstAmount) || 0) > 0);
      const gstRate = Number(item.gstRate) || 0;
      const taxName = gstRate > 0 ? (isIgst ? `IGST${gstRate}` : `GST${gstRate}`) : 'Exempt';
      const qtyNum = Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 0;
      const rateNum = Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : 0;
      const lineTotalNum = Number.isFinite(Number(item.lineTotal)) ? Number(item.lineTotal) : 0;

      const line = [
        bill.invoiceNumber,
        bill.billDate,
        dueDate,
        bill.shopName,
        sellerGst.normalized || bill.sellerGstin,
        gstTreatment,
        sourceState,
        destState,
        poNumber,
        item.itemName,
        item.hsnSac,
        'Cost of Goods Sold',
        qtyNum,
        item.unit || 'PCS',
        rateNum.toFixed(2),
        Number(item.discount || 0).toFixed(2),
        taxName,
        gstRate,
        itemCgst.toFixed(2),
        itemSgst.toFixed(2),
        itemIgst.toFixed(2),
        lineTotalNum.toFixed(2),
        currency,
        `Imported from CA Saarthi AI (${bill.fileName})`,
      ];
      rows.push(line.map(escapeCsv).join(','));
    }
  }

  const csvContent = '\uFEFF' + rows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Busy Accounting Software Excel Export (.xlsx)
 * Documented Column Mapping for Busy Data Import (Purchase Vouchers):
 */
export const BUSY_EXCEL_COLUMN_MAPPING_DOCS = [
  { column: 'Vch Series', source: 'Main', description: 'Busy Voucher Series Name' },
  { column: 'Vch Date', source: 'billDate (DD-MM-YYYY)', description: 'Voucher Date in DD-MM-YYYY' },
  { column: 'Vch Type', source: 'Purchase', description: 'Busy Voucher Type' },
  { column: 'Purc Type', source: 'L/GST-18% or I/GST-18%', description: 'Local (CGST+SGST) or Central (IGST) Purchase Type' },
  { column: 'Party Name', source: 'shopName', description: 'Supplier Account Master Name' },
  { column: 'Party GSTIN', source: 'sellerGstin', description: '15-char Supplier GSTIN' },
  { column: 'Bill No.', source: 'invoiceNumber', description: 'Original Purchase Bill No.' },
  { column: 'Item Name', source: 'item.itemName', description: 'Item Master Name' },
  { column: 'HSN Code', source: 'item.hsnSac', description: 'HSN/SAC Code' },
  { column: 'Qty / Unit / Price / Amount', source: 'Line Item Fields', description: 'Quantity, UOM, Unit Price & Taxable Amount' },
  { column: 'CGST / SGST / IGST Amt', source: 'Tax Split Fields', description: 'Tax Breakup Columns' },
  { column: 'Total Bill Amt', source: 'grandTotal', description: 'Final Voucher Total' },
];

export function buildBusyExcelRows(bills: NoSQLBillRecord[]): Record<string, string | number>[] {
  const busyRows: Record<string, string | number>[] = [];

  for (const bill of bills) {
    const sellerGst = validateIndianGstin(bill.sellerGstin);
    const vchDate = formatBusyDateDDMMYYYY(bill.billDate);
    const isCreditNote = /credit\s*note/i.test(bill.voucherType || '') || Number(bill.grandTotal) < 0;
    const isInterState = Math.abs(Number(bill.igstAmount) || 0) > 0;
    const absSub = Math.abs(Number(bill.subtotal) || 0);
    const absTax = Math.abs(Number(bill.taxAmount) || 0);
    const effRate = absSub > 0 ? Math.round((absTax / absSub) * 100) : 0;
    const purcType =
      absTax > 0 ? `${isInterState ? 'I' : 'L'}/GST-${effRate}%` : 'Exempt';

    const items =
      bill.items && bill.items.length > 0
        ? bill.items
        : [
            {
              id: `${bill.id}-1`,
              itemName: bill.shopName || 'General Purchase',
              hsnSac: '',
              quantity: isCreditNote ? -1 : 1,
              unit: 'PCS',
              unitPrice: bill.subtotal,
              discount: bill.discountAmount,
              taxableValue: bill.subtotal,
              gstRate: effRate,
              cgstAmount: bill.cgstAmount,
              sgstAmount: bill.sgstAmount,
              igstAmount: bill.igstAmount,
              cessAmount: 0,
              lineTotal: bill.grandTotal,
              extraColumns: {},
            },
          ];

    items.forEach((item, itemIdx) => {
      const rowRate = Number.isFinite(Number(item.gstRate)) ? Number(item.gstRate) : 0;
      const rowIgst = Number(item.igstAmount) || 0;
      const rowCgst = Number(item.cgstAmount) || 0;
      const rowSgst = Number(item.sgstAmount) || 0;
      const rowInterState =
        Math.abs(rowIgst) > 0 || (Math.abs(rowCgst) === 0 && Math.abs(rowSgst) === 0 && isInterState);

      busyRows.push({
        'Vch Series': 'Main',
        'Vch Date': vchDate,
        'Vch Type': isCreditNote ? 'Credit Note' : 'Purchase',
        'Purc Type': purcType,
        'Party Name': bill.shopName,
        'Party GSTIN': sellerGst.normalized || bill.sellerGstin,
        'Party State': sellerGst.stateName || bill.supplierState || bill.placeOfSupply || '',
        'Bill No.': bill.invoiceNumber,
        'Bill Date': vchDate,
        'Item Name': item.itemName,
        'HSN Code': item.hsnSac || '',
        Qty: Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 0,
        Unit: item.unit || 'PCS',
        Price: Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : 0,
        'Taxable Amount': Number.isFinite(Number(item.taxableValue)) ? Number(item.taxableValue) : 0,
        'CGST %': rowInterState ? 0 : rowRate / 2,
        'CGST Amt': rowCgst,
        'SGST %': rowInterState ? 0 : rowRate / 2,
        'SGST Amt': rowSgst,
        'IGST %': rowInterState ? rowRate : 0,
        'IGST Amt': rowIgst,
        'Cess Amt': Number(item.cessAmount) || 0,
        'Round Off':
          itemIdx === 0 && typeof bill.roundOff === 'number' && Number.isFinite(bill.roundOff)
            ? bill.roundOff
            : 0,
        'Total Bill Amt': Number.isFinite(Number(item.lineTotal)) ? Number(item.lineTotal) : 0,
        Narration: `Imported via CA Saarthi AI from ${bill.fileName}`,
      });
    });
  }

  return busyRows;
}

export function exportBusyCompatibleExcel(
  bills: NoSQLBillRecord[],
  filename = `CASaarthiAI_Busy_Purchase_Import_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const busyRows = buildBusyExcelRows(bills);

  const wb = XLSX.utils.book_new();
  const wsData = XLSX.utils.json_to_sheet(busyRows);
  XLSX.utils.book_append_sheet(wb, wsData, 'Busy_Purchase_Vouchers');

  const wsMapping = XLSX.utils.json_to_sheet(BUSY_EXCEL_COLUMN_MAPPING_DOCS);
  XLSX.utils.book_append_sheet(wb, wsMapping, 'Column_Mapping_Guide');

  XLSX.writeFile(wb, filename);
}
