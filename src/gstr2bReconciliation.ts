import * as XLSX from 'xlsx';
import type { NoSQLBillRecord } from './App';
import type {
  Gstr2bNoteType,
  Gstr2bPortalInvoice,
  Gstr2bSection,
  Gstr2bSectionSummary,
  ReconciliationRow,
  ReconciliationStatus,
  ReconciliationSummary,
  VendorFollowUpSummary,
  TaxHeadTotals,
  Gstr3bTable4Row,
  Gstr3bTable4Working,
  HsnSummaryRow,
  AccuracyGroundTruthRow,
  AccuracyComparisonRow,
  AccuracyComparisonMode,
  AccuracyComparisonStatus,
  AccuracyEvaluationResult,
  AccuracyFieldScores,
  RawOcrHeaderSnapshot,
} from './caWorkspaceTypes';

export const GSTR2B_SECTIONS: Gstr2bSection[] = ['B2B', 'B2BA', 'CDNR', 'CDNRA'];

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function emptySectionCounts(): Record<Gstr2bSection, number> {
  return { B2B: 0, B2BA: 0, CDNR: 0, CDNRA: 0 };
}

function emptySectionSummary(): Gstr2bSectionSummary {
  return {
    count: 0,
    portalTaxable: 0,
    portalTax: 0,
    netPortalTax: 0,
    booksTax: 0,
    netBooksTax: 0,
    matched: 0,
    mismatch: 0,
    missingIn2b: 0,
    missingInBooks: 0,
  };
}

export function isNoteSection(section?: Gstr2bSection): boolean {
  return section === 'CDNR' || section === 'CDNRA';
}

function normalizeNoteType(raw: unknown): Gstr2bNoteType {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'D' || s === 'DN' || s === 'DEBIT' || s === 'DEBIT NOTE' || s.startsWith('DEBIT')) {
    return 'D';
  }
  return 'C';
}

function normalizeItcAvailable(raw: unknown): 'YES' | 'NO' | 'PARTIAL' {
  const s = String(raw ?? 'Y').trim().toUpperCase();
  if (s === 'N' || s === 'NO' || s.startsWith('N')) return 'NO';
  if (s === 'P' || s === 'PARTIAL' || s.startsWith('P')) return 'PARTIAL';
  return 'YES';
}

function extractAmountsFromDoc(doc: any): {
  txval: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
  val: number;
} {
  let txval = Math.abs(Number(doc?.txval ?? doc?.taxableValue ?? 0) || 0);
  let igst = Math.abs(Number(doc?.igst ?? doc?.igstAmount ?? 0) || 0);
  let cgst = Math.abs(Number(doc?.cgst ?? doc?.cgstAmount ?? 0) || 0);
  let sgst = Math.abs(Number(doc?.sgst ?? doc?.sgstAmount ?? 0) || 0);
  let cess = Math.abs(Number(doc?.cess ?? doc?.cessAmount ?? 0) || 0);

  if (
    Array.isArray(doc?.items) &&
    doc.items.length > 0 &&
    txval === 0 &&
    igst === 0 &&
    cgst === 0 &&
    sgst === 0 &&
    cess === 0
  ) {
    txval = Math.abs(doc.items.reduce((s: number, it: any) => s + (Number(it?.txval) || 0), 0));
    igst = Math.abs(doc.items.reduce((s: number, it: any) => s + (Number(it?.igst ?? it?.iamt) || 0), 0));
    cgst = Math.abs(doc.items.reduce((s: number, it: any) => s + (Number(it?.cgst ?? it?.camt) || 0), 0));
    sgst = Math.abs(doc.items.reduce((s: number, it: any) => s + (Number(it?.sgst ?? it?.samt) || 0), 0));
    cess = Math.abs(doc.items.reduce((s: number, it: any) => s + (Number(it?.cess ?? it?.csamt) || 0), 0));
  }

  const totalTax = round2(igst + cgst + sgst + cess);
  const rawVal = doc?.val ?? doc?.invoiceValue;
  const val = rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== ''
    ? Math.abs(Number(rawVal) || 0)
    : round2(txval + totalTax);

  return {
    txval: round2(txval),
    igst: round2(igst),
    cgst: round2(cgst),
    sgst: round2(sgst),
    cess: round2(cess),
    totalTax,
    val: round2(val),
  };
}

/**
 * Classifies a Purchase Register book record as a regular B2B invoice or a Credit/Debit Note.
 */
export function classifyBookDocument(book: NoSQLBillRecord): {
  section: Gstr2bSection;
  noteType?: Gstr2bNoteType;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  grandTotal: number;
} {
  const vType = String((book as any).voucherType || (book as any).documentType || '').trim().toUpperCase();
  const hasCreditKeyword =
    vType.includes('CREDIT') || vType === 'CN' || vType === 'C/N' || vType.includes('CR NOTE') || vType.includes('CDNR-C');
  const hasDebitKeyword =
    vType.includes('DEBIT') || vType === 'DN' || vType === 'D/N' || vType.includes('DR NOTE') || vType.includes('CDNR-D');

  const rawTaxable = Number(book.subtotal) || 0;
  const rawCgst = Number(book.cgstAmount) || 0;
  const rawSgst = Number(book.sgstAmount) || 0;
  const rawIgst = Number(book.igstAmount) || 0;
  const rawTax = Number(book.taxAmount) || rawCgst + rawSgst + rawIgst;
  const rawGrand = Number(book.grandTotal) || 0;
  const isNegative = rawGrand < 0 || rawTaxable < 0 || rawTax < 0;

  let section: Gstr2bSection = 'B2B';
  let noteType: Gstr2bNoteType | undefined;

  if (hasCreditKeyword || (!hasDebitKeyword && isNegative)) {
    section = 'CDNR';
    noteType = 'C';
  } else if (hasDebitKeyword) {
    section = 'CDNR';
    noteType = 'D';
  }

  return {
    section,
    noteType,
    taxable: round2(Math.abs(rawTaxable)),
    cgst: round2(Math.abs(rawCgst)),
    sgst: round2(Math.abs(rawSgst)),
    igst: round2(Math.abs(rawIgst)),
    totalTax: round2(Math.abs(rawTax)),
    grandTotal: round2(Math.abs(rawGrand)),
  };
}

export function normalizeInvoiceNoForRecon(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[\s/\\\-_.,#]+/g, '')
    .replace(/^0+/, '');
}

export function normalizeDateToYYYYMMDD(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return s;
}

function normalizeExcelDateCell(cell: unknown): string {
  if (typeof cell === 'number' && Number.isFinite(cell) && cell > 25000 && cell < 80000) {
    const parsed = XLSX.SSF.parse_date_code(cell);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y)}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  return normalizeDateToYYYYMMDD(String(cell ?? ''));
}

function formatSectionLabel(section: Gstr2bSection, noteType?: Gstr2bNoteType): string {
  if (section === 'CDNR') return noteType === 'D' ? 'CDNR (Debit Note)' : 'CDNR (Credit Note)';
  if (section === 'CDNRA') return noteType === 'D' ? 'CDNRA (Amended DN)' : 'CDNRA (Amended CN)';
  if (section === 'B2BA') return 'B2BA (Amended)';
  return 'B2B';
}

function signedFactorFor(section?: Gstr2bSection, noteType?: Gstr2bNoteType): 1 | -1 {
  return isNoteSection(section) && noteType === 'C' ? -1 : 1;
}

/**
 * Parses official GST Portal GSTR-2B JSON download covering B2B, B2BA, CDNR, and CDNRA sections
 * (handles `data.docdata.{b2b,b2ba,cdnr,cdnra}`, `docdata.*`, root-level keys, and flat JSON arrays).
 */
export function parseGstr2bJsonString(rawJson: string): {
  invoices: Gstr2bPortalInvoice[];
  filingPeriod: string;
  gstin: string;
  sectionCounts: Record<Gstr2bSection, number>;
  error?: string;
} {
  const sectionCounts = emptySectionCounts();
  let parsed: any;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      invoices: [],
      filingPeriod: '',
      gstin: '',
      sectionCounts,
      error: `Invalid JSON file: ${err instanceof Error ? err.message : 'Unable to parse JSON syntax.'}`,
    };
  }

  const root = parsed?.data || parsed;
  const filingPeriod = String(root?.rtnprd || root?.fp || parsed?.rtnprd || '');
  const buyerGstin = String(root?.gstin || parsed?.gstin || '');
  const docdata = root?.docdata || root;

  const b2bList = Array.isArray(docdata?.b2b) ? docdata.b2b : Array.isArray(root) ? root : [];
  const b2baList = Array.isArray(docdata?.b2ba) ? docdata.b2ba : [];
  const cdnrList = Array.isArray(docdata?.cdnr) ? docdata.cdnr : [];
  const cdnraList = Array.isArray(docdata?.cdnra) ? docdata.cdnra : [];

  const hasRecognizedSection =
    Array.isArray(docdata?.b2b) ||
    Array.isArray(docdata?.b2ba) ||
    Array.isArray(docdata?.cdnr) ||
    Array.isArray(docdata?.cdnra) ||
    Array.isArray(root);

  if (!hasRecognizedSection) {
    return {
      invoices: [],
      filingPeriod,
      gstin: buyerGstin,
      sectionCounts,
      error:
        'Unrecognized GSTR-2B JSON structure: Could not locate b2b, b2ba, cdnr, or cdnra arrays under "data.docdata" or root.',
    };
  }

  const invoices: Gstr2bPortalInvoice[] = [];

  const parseInvoiceSection = (list: any[], section: 'B2B' | 'B2BA') => {
    list.forEach((supplierEntry: any, sIdx: number) => {
      if (Array.isArray(supplierEntry?.inv)) {
        const ctin = String(supplierEntry.ctin || supplierEntry.supplierGstin || '').trim().toUpperCase();
        const trdnm = String(supplierEntry.trdnm || supplierEntry.tradeName || 'Registered Supplier').trim();

        supplierEntry.inv.forEach((inv: any, iIdx: number) => {
          const amt = extractAmountsFromDoc(inv);
          const docNo = String(inv.inum || inv.invoiceNumber || '').trim();
          const origNo = String(inv.oinum || inv.originalInvoiceNumber || '').trim();
          const origDt = normalizeDateToYYYYMMDD(String(inv.oidt || inv.originalInvoiceDate || ''));

          invoices.push({
            id: `${section}-${sIdx + 1}-${iIdx + 1}-${docNo || iIdx}`,
            section,
            originalInvoiceNumber: origNo || undefined,
            originalInvoiceDate: origDt || undefined,
            supplierGstin: ctin,
            tradeName: trdnm,
            invoiceNumber: docNo,
            invoiceDate: normalizeDateToYYYYMMDD(String(inv.dt || inv.idt || inv.invoiceDate || '')),
            placeOfSupply: String(inv.pos || ''),
            invoiceType: String(inv.typ || 'R'),
            reverseCharge: String(inv.rev || 'N').toUpperCase() === 'Y' ? 'Y' : 'N',
            taxableValue: amt.txval,
            igstAmount: amt.igst,
            cgstAmount: amt.cgst,
            sgstAmount: amt.sgst,
            cessAmount: amt.cess,
            totalTaxAmount: amt.totalTax,
            invoiceValue: amt.val,
            itcAvailable: normalizeItcAvailable(inv.itcavl ?? inv.itcAvailable),
            filingPeriod: String(supplierEntry.supfildt || filingPeriod || ''),
          });
          sectionCounts[section] += 1;
        });
      } else if (supplierEntry && (supplierEntry.inum || supplierEntry.invoiceNumber)) {
        const flatSection: Gstr2bSection =
          String(supplierEntry.section || '').toUpperCase() === 'B2BA' || supplierEntry.oinum
            ? 'B2BA'
            : String(supplierEntry.section || '').toUpperCase() === 'CDNRA' || supplierEntry.ontnum
            ? 'CDNRA'
            : String(supplierEntry.section || '').toUpperCase() === 'CDNR' || supplierEntry.ntnum
            ? 'CDNR'
            : section;
        const ctin = String(supplierEntry.ctin || supplierEntry.supplierGstin || '').trim().toUpperCase();
        const amt = extractAmountsFromDoc(supplierEntry);
        const origNo = String(
          supplierEntry.oinum || supplierEntry.ontnum || supplierEntry.originalInvoiceNumber || ''
        ).trim();
        const origDt = normalizeDateToYYYYMMDD(
          String(supplierEntry.oidt || supplierEntry.ontdt || supplierEntry.originalInvoiceDate || '')
        );
        const noteType = isNoteSection(flatSection)
          ? normalizeNoteType(supplierEntry.typ || supplierEntry.noteType)
          : undefined;

        invoices.push({
          id: `${flatSection}-FLAT-${sIdx + 1}`,
          section: flatSection,
          noteType,
          originalInvoiceNumber: origNo || undefined,
          originalInvoiceDate: origDt || undefined,
          supplierGstin: ctin,
          tradeName: String(supplierEntry.trdnm || supplierEntry.tradeName || 'Supplier'),
          invoiceNumber: String(supplierEntry.inum || supplierEntry.ntnum || supplierEntry.invoiceNumber || '').trim(),
          invoiceDate: normalizeDateToYYYYMMDD(
            String(supplierEntry.dt || supplierEntry.idt || supplierEntry.invoiceDate || '')
          ),
          placeOfSupply: String(supplierEntry.pos || ''),
          invoiceType: String(supplierEntry.typ || 'R'),
          reverseCharge: String(supplierEntry.rev || 'N').toUpperCase() === 'Y' ? 'Y' : 'N',
          taxableValue: amt.txval,
          igstAmount: amt.igst,
          cgstAmount: amt.cgst,
          sgstAmount: amt.sgst,
          cessAmount: amt.cess,
          totalTaxAmount: amt.totalTax,
          invoiceValue: amt.val,
          itcAvailable: normalizeItcAvailable(supplierEntry.itcavl ?? supplierEntry.itcAvailable),
          filingPeriod: String(supplierEntry.supfildt || filingPeriod || ''),
        });
        sectionCounts[flatSection] += 1;
      }
    });
  };

  const parseNoteSection = (list: any[], section: 'CDNR' | 'CDNRA') => {
    list.forEach((supplierEntry: any, sIdx: number) => {
      const notes = Array.isArray(supplierEntry?.nt)
        ? supplierEntry.nt
        : Array.isArray(supplierEntry?.inv)
        ? supplierEntry.inv
        : [];
      const ctin = String(supplierEntry?.ctin || supplierEntry?.supplierGstin || '').trim().toUpperCase();
      const trdnm = String(supplierEntry?.trdnm || supplierEntry?.tradeName || 'Registered Supplier').trim();

      notes.forEach((nt: any, nIdx: number) => {
        const amt = extractAmountsFromDoc(nt);
        const noteNo = String(nt.ntnum || nt.inum || nt.noteNumber || '').trim();
        const noteType = normalizeNoteType(nt.typ ?? nt.noteType ?? 'C');
        const origNo = String(nt.ontnum || nt.oinum || nt.originalInvoiceNumber || '').trim();
        const origDt = normalizeDateToYYYYMMDD(
          String(nt.ontdt || nt.oidt || nt.originalInvoiceDate || '')
        );

        invoices.push({
          id: `${section}-${sIdx + 1}-${nIdx + 1}-${noteNo || nIdx}`,
          section,
          noteType,
          originalInvoiceNumber: origNo || undefined,
          originalInvoiceDate: origDt || undefined,
          supplierGstin: ctin,
          tradeName: trdnm,
          invoiceNumber: noteNo,
          invoiceDate: normalizeDateToYYYYMMDD(String(nt.dt || nt.idt || nt.noteDate || '')),
          placeOfSupply: String(nt.pos || ''),
          invoiceType: String(nt.suptyp || nt.inv_typ || noteType),
          reverseCharge: String(nt.rev || 'N').toUpperCase() === 'Y' ? 'Y' : 'N',
          taxableValue: amt.txval,
          igstAmount: amt.igst,
          cgstAmount: amt.cgst,
          sgstAmount: amt.sgst,
          cessAmount: amt.cess,
          totalTaxAmount: amt.totalTax,
          invoiceValue: amt.val,
          itcAvailable: normalizeItcAvailable(nt.itcavl ?? nt.itcAvailable),
          filingPeriod: String(supplierEntry.supfildt || filingPeriod || ''),
        });
        sectionCounts[section] += 1;
      });
    });
  };

  parseInvoiceSection(b2bList, 'B2B');
  parseInvoiceSection(b2baList, 'B2BA');
  parseNoteSection(cdnrList, 'CDNR');
  parseNoteSection(cdnraList, 'CDNRA');

  if (invoices.length === 0) {
    return {
      invoices: [],
      filingPeriod,
      gstin: buyerGstin,
      sectionCounts,
      error: 'No B2B, B2BA, CDNR, or CDNRA records found in the uploaded GSTR-2B JSON file.',
    };
  }

  return { invoices, filingPeriod, gstin: buyerGstin, sectionCounts };
}

function classifyExcelSheetName(name: string): Gstr2bSection | null {
  const upper = name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, ' ');
  if (upper.includes('CDNRA') || (upper.includes('CDNR') && upper.includes('AMEND'))) return 'CDNRA';
  if (upper.includes('CDNR') || upper.includes('CREDIT NOTE') || upper.includes('DEBIT NOTE')) return 'CDNR';
  if (upper.includes('B2BA') || (upper.includes('B2B') && upper.includes('AMEND'))) return 'B2BA';
  if (upper.includes('B2B')) return 'B2B';
  return null;
}

function parseGstr2bSheetRows(
  rows: any[][],
  section: Gstr2bSection,
  sheetName: string
): Gstr2bPortalInvoice[] {
  if (!Array.isArray(rows) || rows.length < 2) return [];

  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(14, rows.length); i++) {
    const joined = (rows[i] || []).map((c) => String(c || '').toUpperCase()).join(' | ');
    if (
      joined.includes('GSTIN') &&
      (joined.includes('INVOICE') ||
        joined.includes('NOTE') ||
        joined.includes('INUM') ||
        joined.includes('NTNUM') ||
        joined.includes('TAXABLE'))
    ) {
      headerRowIdx = i;
      break;
    }
  }
  if (headerRowIdx === -1) headerRowIdx = 0;

  // Support GST Portal two-row merged headers by merging headerRowIdx and headerRowIdx + 1 when the next row has text sub-headers
  const row0 = rows[headerRowIdx] || [];
  const row1 = rows[headerRowIdx + 1] || [];
  const row1Joined = row1.map((c) => String(c || '').toUpperCase()).join(' ');
  const hasSubHeader =
    headerRowIdx + 1 < rows.length &&
    (row1Joined.includes('NUMBER') ||
      row1Joined.includes('DATE') ||
      row1Joined.includes('VALUE') ||
      row1Joined.includes('CENTRAL TAX') ||
      row1Joined.includes('INTEGRATED TAX'));

  const headers = row0.map((h, idx) => {
    const a = String(h || '').trim().toUpperCase();
    const b = hasSubHeader ? String(row1[idx] || '').trim().toUpperCase() : '';
    return b && !a.includes(b) ? `${a} ${b}`.trim() : a || b;
  });

  const dataStartRow = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;

  const findCol = (keywords: string[], fallback = -1, exclude: string[] = []): number => {
    for (const kw of keywords) {
      const idx = headers.findIndex(
        (h) => h.includes(kw) && !exclude.some((ex) => h.includes(ex))
      );
      if (idx !== -1) return idx;
    }
    return fallback;
  };

  const isNotes = isNoteSection(section);
  const gstinCol = findCol(['GSTIN OF SUPPLIER', 'SUPPLIER GSTIN', 'GSTIN', 'CTIN'], 0);
  const nameCol = findCol(['TRADE/LEGAL NAME', 'TRADE NAME', 'SUPPLIER NAME', 'PARTY NAME', 'LEGAL NAME'], 1);

  const origNoCol = findCol(
    ['ORIGINAL NOTE NUMBER', 'ORIGINAL NOTE NO', 'ORIGINAL INVOICE NUMBER', 'ORIGINAL INVOICE NO', 'OINUM', 'ONTNUM', 'ORIG NOTE', 'ORIG INV'],
    -1
  );
  const origDateCol = findCol(
    ['ORIGINAL NOTE DATE', 'ORIGINAL INVOICE DATE', 'OIDT', 'ONTDT', 'ORIG NOTE DATE', 'ORIG INV DATE'],
    -1
  );

  const docNoCol = findCol(
    isNotes
      ? ['NOTE NUMBER', 'NOTE NO', 'NTNUM', 'INVOICE NUMBER', 'INVOICE NO', 'BILL NO', 'INUM']
      : ['INVOICE NUMBER', 'INVOICE NO', 'BILL NO', 'INUM', 'NOTE NUMBER', 'NTNUM'],
    2,
    ['ORIGINAL', 'ORIG ']
  );
  const noteTypeCol = isNotes
    ? findCol(['NOTE TYPE', 'NT TYPE', 'DOC TYPE', 'DOCUMENT TYPE', 'TYPE (C/D)', 'TYP'], -1, ['SUPPLY', 'INVOICE'])
    : -1;
  const docDateCol = findCol(
    isNotes
      ? ['NOTE DATE', 'INVOICE DATE', 'BILL DATE', 'IDT', 'DATE']
      : ['INVOICE DATE', 'BILL DATE', 'IDT', 'DATE'],
    4,
    ['ORIGINAL', 'ORIG ', 'FILING']
  );
  const valCol = findCol(['NOTE VALUE', 'INVOICE VALUE', 'GRAND TOTAL', 'TOTAL VALUE', 'VAL'], 5);
  const posCol = findCol(['PLACE OF SUPPLY', 'POS'], 6);
  const taxableCol = findCol(['TAXABLE VALUE', 'TAXABLE', 'TXVAL'], 8);
  const igstCol = findCol(['INTEGRATED TAX', 'IGST'], 9);
  const cgstCol = findCol(['CENTRAL TAX', 'CGST'], 10);
  const sgstCol = findCol(['STATE/UT TAX', 'SGST', 'UTGST'], 11);
  const cessCol = findCol(['CESS'], 12);
  const itcCol = findCol(['ITC AVAILABILITY', 'ITC AVAILABLE', 'ITC'], -1);

  const parseNum = (v: any): number => {
    const cleaned = String(v ?? '').replace(/[₹,\s]/g, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? round2(Math.abs(n)) : 0;
  };

  const out: Gstr2bPortalInvoice[] = [];

  for (let r = dataStartRow; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length === 0) continue;
    const gstin = String(row[gstinCol] || '').trim().toUpperCase();
    const docNo = String(row[docNoCol] || '').trim();
    if (!gstin && !docNo) continue;
    if (gstin.includes('TOTAL') || docNo.toUpperCase().includes('TOTAL')) continue;
    if (gstin === 'GSTIN OF SUPPLIER' || docNo.toUpperCase().includes('INVOICE NUMBER')) continue;

    const taxable = taxableCol >= 0 ? parseNum(row[taxableCol]) : 0;
    const igst = igstCol >= 0 ? parseNum(row[igstCol]) : 0;
    const cgst = cgstCol >= 0 ? parseNum(row[cgstCol]) : 0;
    const sgst = sgstCol >= 0 ? parseNum(row[sgstCol]) : 0;
    const cess = cessCol >= 0 ? parseNum(row[cessCol]) : 0;
    const totalTax = round2(igst + cgst + sgst + cess);
    const rawInvVal = valCol >= 0 ? parseNum(row[valCol]) : 0;
    const invVal = rawInvVal > 0 ? rawInvVal : round2(taxable + totalTax);
    const origNo = origNoCol >= 0 ? String(row[origNoCol] || '').trim() : '';
    const origDate = origDateCol >= 0 ? normalizeExcelDateCell(row[origDateCol]) : '';
    const noteType = isNotes
      ? normalizeNoteType(noteTypeCol >= 0 ? row[noteTypeCol] : 'C')
      : undefined;

    out.push({
      id: `${section}-XLS-${sheetName}-${r}`,
      section,
      noteType,
      originalInvoiceNumber: origNo || undefined,
      originalInvoiceDate: origDate || undefined,
      supplierGstin: gstin,
      tradeName: String(row[nameCol] || 'Supplier').trim(),
      invoiceNumber: docNo,
      invoiceDate: docDateCol >= 0 ? normalizeExcelDateCell(row[docDateCol]) : '',
      placeOfSupply: posCol >= 0 ? String(row[posCol] || '') : '',
      invoiceType: isNotes ? noteType || 'C' : 'R',
      reverseCharge: 'N',
      taxableValue: taxable,
      igstAmount: igst,
      cgstAmount: cgst,
      sgstAmount: sgst,
      cessAmount: cess,
      totalTaxAmount: totalTax,
      invoiceValue: invVal,
      itcAvailable: itcCol >= 0 ? normalizeItcAvailable(row[itcCol]) : 'YES',
      filingPeriod: '',
    });
  }

  return out;
}

/**
 * Parses GST Portal GSTR-2B Excel (.xlsx/.xls/.csv) workbook buffer across B2B, B2BA, CDNR, and CDNRA sheets.
 */
export function parseGstr2bExcelBuffer(buffer: ArrayBuffer): {
  invoices: Gstr2bPortalInvoice[];
  sectionCounts: Record<Gstr2bSection, number>;
  error?: string;
} {
  const sectionCounts = emptySectionCounts();
  try {
    const wb = XLSX.read(buffer, { type: 'array' });
    if (wb.SheetNames.length === 0) {
      return { invoices: [], sectionCounts, error: 'Excel workbook contains no sheets.' };
    }

    const matchedSheets: Array<{ sheetName: string; section: Gstr2bSection }> = [];
    for (const sheetName of wb.SheetNames) {
      const section = classifyExcelSheetName(sheetName);
      if (section) {
        matchedSheets.push({ sheetName, section });
      }
    }

    // Backwards compatibility: if no named GST sheet matched, parse the first sheet as B2B
    if (matchedSheets.length === 0) {
      matchedSheets.push({ sheetName: wb.SheetNames[0], section: 'B2B' });
    }

    const invoices: Gstr2bPortalInvoice[] = [];
    for (const { sheetName, section } of matchedSheets) {
      const sheet = wb.Sheets[sheetName];
      const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      const parsed = parseGstr2bSheetRows(rows, section, sheetName);
      invoices.push(...parsed);
      sectionCounts[section] += parsed.length;
    }

    if (invoices.length === 0) {
      return {
        invoices: [],
        sectionCounts,
        error:
          'Could not extract any B2B, B2BA, CDNR, or CDNRA rows from the uploaded Excel file. Please verify GSTIN and Invoice/Note Number columns.',
      };
    }

    return { invoices, sectionCounts };
  } catch (err) {
    return {
      invoices: [],
      sectionCounts,
      error: `Failed to parse GSTR-2B Excel file: ${err instanceof Error ? err.message : 'Corrupted workbook'}`,
    };
  }
}

/**
 * Generates sample GSTR-2B portal data across all 4 sections (B2B, B2BA, CDNR, CDNRA)
 * based on existing saved bills plus realistic GST audit edge cases so CAs can test end-to-end in 1 click.
 */
export function buildSampleGstr2bFromBooks(bookBills: NoSQLBillRecord[]): Gstr2bPortalInvoice[] {
  const samplePortal: Gstr2bPortalInvoice[] = [];
  const today = new Date().toISOString().slice(0, 10);

  bookBills.forEach((b, idx) => {
    const doc = classifyBookDocument(b);
    const gstin = (b.sellerGstin || '24AAACS1234F1Z5').trim().toUpperCase();
    const baseDate = normalizeDateToYYYYMMDD(b.billDate) || today;

    if (idx === 0) {
      samplePortal.push({
        id: `2B-DEMO-${idx + 1}`,
        section: doc.section,
        noteType: doc.noteType,
        supplierGstin: gstin,
        tradeName: b.shopName,
        invoiceNumber: b.invoiceNumber,
        invoiceDate: baseDate,
        placeOfSupply: b.placeOfSupply || '24-Gujarat',
        invoiceType: doc.noteType || 'R',
        reverseCharge: 'N',
        taxableValue: doc.taxable,
        igstAmount: doc.igst,
        cgstAmount: doc.cgst,
        sgstAmount: doc.sgst,
        cessAmount: 0,
        totalTaxAmount: doc.totalTax,
        invoiceValue: doc.grandTotal,
        itcAvailable: 'YES',
        filingPeriod: '102026',
      });
    } else if (idx === 1) {
      const delta = 145;
      samplePortal.push({
        id: `2B-DEMO-${idx + 1}`,
        section: doc.section,
        noteType: doc.noteType,
        supplierGstin: gstin,
        tradeName: b.shopName,
        invoiceNumber: b.invoiceNumber,
        invoiceDate: baseDate,
        placeOfSupply: b.placeOfSupply || '27-Maharashtra',
        invoiceType: doc.noteType || 'R',
        reverseCharge: 'N',
        taxableValue: Math.max(0, round2(doc.taxable - delta)),
        igstAmount: doc.igst,
        cgstAmount: doc.cgst,
        sgstAmount: doc.sgst,
        cessAmount: 0,
        totalTaxAmount: doc.totalTax,
        invoiceValue: Math.max(0, round2(doc.grandTotal - delta)),
        itcAvailable: 'YES',
        filingPeriod: '102026',
      });
    } else if (idx === 2) {
      // Probable Invoice Number Mismatch
      samplePortal.push({
        id: `2B-DEMO-${idx + 1}`,
        section: doc.section,
        noteType: doc.noteType,
        supplierGstin: gstin,
        tradeName: b.shopName,
        invoiceNumber: `FY26/${b.invoiceNumber}A`,
        invoiceDate: baseDate,
        placeOfSupply: b.placeOfSupply || '24-Gujarat',
        invoiceType: doc.noteType || 'R',
        reverseCharge: 'N',
        taxableValue: doc.taxable,
        igstAmount: doc.igst,
        cgstAmount: doc.cgst,
        sgstAmount: doc.sgst,
        cessAmount: 0,
        totalTaxAmount: doc.totalTax,
        invoiceValue: doc.grandTotal,
        itcAvailable: 'YES',
        filingPeriod: '102026',
      });
    } else if (idx === 3 && doc.section === 'B2B') {
      // Realistic B2BA amendment referencing the book bill's original invoice number (oinum)
      samplePortal.push({
        id: `B2BA-DEMO-${idx + 1}`,
        section: 'B2BA',
        originalInvoiceNumber: b.invoiceNumber,
        originalInvoiceDate: baseDate,
        supplierGstin: gstin,
        tradeName: b.shopName,
        invoiceNumber: `${b.invoiceNumber}-AM1`,
        invoiceDate: today,
        placeOfSupply: b.placeOfSupply || '24-Gujarat',
        invoiceType: 'R',
        reverseCharge: 'N',
        taxableValue: doc.taxable,
        igstAmount: doc.igst,
        cgstAmount: doc.cgst,
        sgstAmount: doc.sgst,
        cessAmount: 0,
        totalTaxAmount: doc.totalTax,
        invoiceValue: doc.grandTotal,
        itcAvailable: 'YES',
        filingPeriod: '102026',
      });
    }
  });

  // Always include realistic B2B, B2BA, CDNR (Credit Note), and CDNRA sample portal entries
  samplePortal.push({
    id: '2B-DEMO-PORTAL-ONLY-1',
    section: 'B2B',
    supplierGstin: '27AABCU9603R1ZM',
    tradeName: 'MAHARASHTRA INDUSTRIAL PACKAGING PVT LTD',
    invoiceNumber: 'MIP/26-27/4419',
    invoiceDate: today,
    placeOfSupply: '27-Maharashtra',
    invoiceType: 'R',
    reverseCharge: 'N',
    taxableValue: 28500,
    igstAmount: 5130,
    cgstAmount: 0,
    sgstAmount: 0,
    cessAmount: 0,
    totalTaxAmount: 5130,
    invoiceValue: 33630,
    itcAvailable: 'YES',
    filingPeriod: '102026',
  });

  if (!samplePortal.some((p) => p.section === 'B2BA')) {
    samplePortal.push({
      id: 'B2BA-DEMO-PORTAL-1',
      section: 'B2BA',
      originalInvoiceNumber: 'GSR/26-27/0812',
      originalInvoiceDate: '2026-09-18',
      supplierGstin: '24AAECG7742B1Z8',
      tradeName: 'GUJARAT STEEL ROLLINGS LLP',
      invoiceNumber: 'GSR/26-27/0812-REV',
      invoiceDate: today,
      placeOfSupply: '24-Gujarat',
      invoiceType: 'R',
      reverseCharge: 'N',
      taxableValue: 18000,
      igstAmount: 0,
      cgstAmount: 1620,
      sgstAmount: 1620,
      cessAmount: 0,
      totalTaxAmount: 3240,
      invoiceValue: 21240,
      itcAvailable: 'YES',
      filingPeriod: '102026',
    });
  }

  samplePortal.push({
    id: 'CDNR-DEMO-CN-1',
    section: 'CDNR',
    noteType: 'C',
    supplierGstin: '27AABCU9603R1ZM',
    tradeName: 'MAHARASHTRA INDUSTRIAL PACKAGING PVT LTD',
    invoiceNumber: 'CN/26-27/019',
    invoiceDate: today,
    placeOfSupply: '27-Maharashtra',
    invoiceType: 'C',
    reverseCharge: 'N',
    taxableValue: 5000,
    igstAmount: 900,
    cgstAmount: 0,
    sgstAmount: 0,
    cessAmount: 0,
    totalTaxAmount: 900,
    invoiceValue: 5900,
    itcAvailable: 'YES',
    filingPeriod: '102026',
  });

  samplePortal.push({
    id: 'CDNRA-DEMO-CN-1',
    section: 'CDNRA',
    noteType: 'C',
    originalInvoiceNumber: 'CN/26-27/007',
    originalInvoiceDate: '2026-09-22',
    supplierGstin: '24AAACS1234F1Z5',
    tradeName: 'AHMEDABAD POLYMER TRADERS',
    invoiceNumber: 'CN/26-27/007A',
    invoiceDate: today,
    placeOfSupply: '24-Gujarat',
    invoiceType: 'C',
    reverseCharge: 'N',
    taxableValue: 2000,
    igstAmount: 0,
    cgstAmount: 180,
    sgstAmount: 180,
    cessAmount: 0,
    totalTaxAmount: 360,
    invoiceValue: 2360,
    itcAvailable: 'YES',
    filingPeriod: '102026',
  });

  return samplePortal;
}

function isCompatibleFamily(
  bookSection: Gstr2bSection,
  bookNoteType: Gstr2bNoteType | undefined,
  portal: Gstr2bPortalInvoice
): boolean {
  const portalSection: Gstr2bSection = portal.section || 'B2B';
  const bookIsNote = isNoteSection(bookSection);
  const portalIsNote = isNoteSection(portalSection);
  if (bookIsNote !== portalIsNote) return false;
  if (bookIsNote && bookNoteType && portal.noteType && bookNoteType !== portal.noteType) {
    return false;
  }
  return true;
}

export function reconcileBooksWithGstr2b(
  bookBills: NoSQLBillRecord[],
  portalInvoices: Gstr2bPortalInvoice[],
  amountToleranceRs = 1.0,
  manualOverrides: Record<string, { status?: ReconciliationStatus; note?: string }> = {}
): {
  rows: ReconciliationRow[];
  summary: ReconciliationSummary;
} {
  const matchedBookIds = new Set<string>();
  const matchedPortalIds = new Set<string>();
  const rows: ReconciliationRow[] = [];

  const bookEntries = bookBills.map((book) => ({
    book,
    classified: classifyBookDocument(book),
    gstin: (book.sellerGstin || '').trim().toUpperCase(),
    normInv: normalizeInvoiceNoForRecon(book.invoiceNumber),
    normDate: normalizeDateToYYYYMMDD(book.billDate),
  }));

  const buildMatchedRow = (
    entry: (typeof bookEntries)[number],
    portal: Gstr2bPortalInvoice,
    passType: 'EXACT' | 'AMENDED_ORIG' | 'FUZZY'
  ): ReconciliationRow => {
    const { book, classified, gstin: bookGstin, normDate: bookNormDate } = entry;
    const portalSection: Gstr2bSection = portal.section || 'B2B';
    const noteType = portal.noteType || classified.noteType;
    const taxableDiff = round2(classified.taxable - portal.taxableValue);
    const taxDiff = round2(classified.totalTax - portal.totalTaxAmount);
    const totalDiff = round2(classified.grandTotal - portal.invoiceValue);
    const portalNormDate = normalizeDateToYYYYMMDD(portal.invoiceDate);

    let status: ReconciliationStatus = 'MATCHED';
    let matchReason = '';

    const hasAmountVariance =
      Math.abs(taxableDiff) > amountToleranceRs ||
      Math.abs(taxDiff) > amountToleranceRs ||
      Math.abs(totalDiff) > amountToleranceRs;

    if (passType === 'FUZZY') {
      status = 'INVOICE_NO_MISMATCH';
      matchReason = `Probable Match: Same Supplier GSTIN, Date & Amount, but ${
        isNoteSection(portalSection) ? 'Note' : 'Invoice'
      } No differs ("${book.invoiceNumber}" vs "${portal.invoiceNumber}")`;
    } else if (passType === 'AMENDED_ORIG') {
      if (hasAmountVariance) {
        status = 'AMOUNT_MISMATCH';
        matchReason = `Amended Match via original ref "${portal.originalInvoiceNumber}" (${portalSection} amended to "${portal.invoiceNumber}") — Amount variance exceeds ₹${amountToleranceRs.toFixed(2)} (Tax Diff: ₹${taxDiff.toFixed(2)}, Total Diff: ₹${totalDiff.toFixed(2)})`;
      } else if (bookNormDate && portalNormDate && bookNormDate !== portalNormDate) {
        status = 'DATE_MISMATCH';
        matchReason = `Amended Match via original ref "${portal.originalInvoiceNumber}" (${portalSection} amended to "${portal.invoiceNumber}") — Books Date (${bookNormDate}) differs from 2B Date (${portalNormDate})`;
      } else {
        status = 'MATCHED';
        matchReason = `Amended Match via original ref "${portal.originalInvoiceNumber}" (${portalSection} amended to "${portal.invoiceNumber}") — Amount within tolerance`;
      }
    } else if (hasAmountVariance) {
      status = 'AMOUNT_MISMATCH';
      matchReason = `${formatSectionLabel(portalSection, noteType)}: Amount variance exceeds ₹${amountToleranceRs.toFixed(2)} (Tax Diff: ₹${taxDiff.toFixed(2)}, Total Diff: ₹${totalDiff.toFixed(2)})`;
    } else if (bookNormDate && portalNormDate && bookNormDate !== portalNormDate) {
      status = 'DATE_MISMATCH';
      matchReason = `${formatSectionLabel(portalSection, noteType)}: Books Date (${bookNormDate}) differs from GSTR-2B Date (${portalNormDate})`;
    } else {
      matchReason =
        portalSection === 'B2B'
          ? 'Exact GSTIN + Normalized Invoice No, Date & Amount within tolerance'
          : `Exact ${formatSectionLabel(portalSection, noteType)} GSTIN + Normalized Ref No, Date & Amount within tolerance`;
    }

    const rowPrefix =
      passType === 'FUZZY' ? 'RECON_FUZZY' : passType === 'AMENDED_ORIG' ? 'RECON_AMEND' : 'RECON';
    const rowId = `${rowPrefix}_${book.id}_${portal.id}`;
    const override = manualOverrides[rowId];
    const sign = signedFactorFor(portalSection, noteType);

    return {
      id: rowId,
      section: portalSection,
      noteType,
      originalRefNo: portal.originalInvoiceNumber,
      originalRefDate: portal.originalInvoiceDate,
      matchedViaOriginalNo: passType === 'AMENDED_ORIG' ? true : undefined,
      netTaxImpactBooks: round2(classified.totalTax * sign),
      netTaxImpact2b: round2(portal.totalTaxAmount * sign),
      status: override?.status || status,
      manualOverrideStatus: override?.status,
      bookBillId: book.id,
      portalInvoiceId: portal.id,
      supplierGstin: portal.supplierGstin || bookGstin,
      supplierName: book.shopName || portal.tradeName,
      bookInvoiceNo: book.invoiceNumber,
      portalInvoiceNo: portal.invoiceNumber,
      bookDate: bookNormDate,
      portalDate: portalNormDate,
      bookTaxable: classified.taxable,
      portalTaxable: portal.taxableValue,
      bookCgst: classified.cgst,
      portalCgst: portal.cgstAmount,
      bookSgst: classified.sgst,
      portalSgst: portal.sgstAmount,
      bookIgst: classified.igst,
      portalIgst: portal.igstAmount,
      bookTotalTax: classified.totalTax,
      portalTotalTax: portal.totalTaxAmount,
      bookGrandTotal: classified.grandTotal,
      portalGrandTotal: portal.invoiceValue,
      taxableDiff,
      taxDiff,
      totalDiff,
      itcAvailable: portal.itcAvailable,
      note: override?.note || '',
      matchReason,
    };
  };

  // Pass 1A: Exact GSTIN + Normalized primary invoice/note number within compatible section family
  for (const entry of bookEntries) {
    if (!entry.normInv) continue;
    const exactPortal = portalInvoices.find((p) => {
      if (matchedPortalIds.has(p.id)) return false;
      if (!isCompatibleFamily(entry.classified.section, entry.classified.noteType, p)) return false;
      const pGstin = (p.supplierGstin || '').trim().toUpperCase();
      if (entry.gstin && pGstin && entry.gstin !== pGstin) return false;
      return normalizeInvoiceNoForRecon(p.invoiceNumber) === entry.normInv;
    });

    if (exactPortal) {
      matchedBookIds.add(entry.book.id);
      matchedPortalIds.add(exactPortal.id);
      rows.push(buildMatchedRow(entry, exactPortal, 'EXACT'));
    }
  }

  // Pass 1B: B2BA / CDNRA fallback — match Books number against Portal originalInvoiceNumber (oinum / ontnum)
  for (const entry of bookEntries) {
    if (matchedBookIds.has(entry.book.id) || !entry.normInv) continue;
    const amendedPortal = portalInvoices.find((p) => {
      if (matchedPortalIds.has(p.id)) return false;
      if (p.section !== 'B2BA' && p.section !== 'CDNRA') return false;
      if (!p.originalInvoiceNumber) return false;
      if (!isCompatibleFamily(entry.classified.section, entry.classified.noteType, p)) return false;
      const pGstin = (p.supplierGstin || '').trim().toUpperCase();
      if (entry.gstin && pGstin && entry.gstin !== pGstin) return false;
      return normalizeInvoiceNoForRecon(p.originalInvoiceNumber) === entry.normInv;
    });

    if (amendedPortal) {
      matchedBookIds.add(entry.book.id);
      matchedPortalIds.add(amendedPortal.id);
      rows.push(buildMatchedRow(entry, amendedPortal, 'AMENDED_ORIG'));
    }
  }

  // Pass 2: Fuzzy Fallback on GSTIN + Amount (within tolerance) + Date within compatible section family
  for (const entry of bookEntries) {
    if (matchedBookIds.has(entry.book.id)) continue;
    const fuzzyPortal = portalInvoices.find((p) => {
      if (matchedPortalIds.has(p.id)) return false;
      if (!isCompatibleFamily(entry.classified.section, entry.classified.noteType, p)) return false;
      const pGstin = (p.supplierGstin || '').trim().toUpperCase();
      if (entry.gstin && pGstin && entry.gstin !== pGstin) return false;
      const totalClose =
        Math.abs(entry.classified.grandTotal - p.invoiceValue) <= Math.max(amountToleranceRs, 2);
      const taxableClose =
        Math.abs(entry.classified.taxable - p.taxableValue) <= Math.max(amountToleranceRs, 2);
      const pDate = normalizeDateToYYYYMMDD(p.invoiceDate);
      const dateMatch = !entry.normDate || !pDate || entry.normDate === pDate;
      return (totalClose || taxableClose) && dateMatch;
    });

    if (fuzzyPortal) {
      matchedBookIds.add(entry.book.id);
      matchedPortalIds.add(fuzzyPortal.id);
      rows.push(buildMatchedRow(entry, fuzzyPortal, 'FUZZY'));
    }
  }

  // Pass 3: Remaining Unmatched Book Bills -> IN_BOOKS_NOT_2B
  for (const entry of bookEntries) {
    if (matchedBookIds.has(entry.book.id)) continue;
    const { book, classified, gstin, normDate } = entry;
    const rowId = `RECON_BOOK_ONLY_${book.id}`;
    const override = manualOverrides[rowId];
    const sign = signedFactorFor(classified.section, classified.noteType);
    const isCN = isNoteSection(classified.section) && classified.noteType === 'C';

    rows.push({
      id: rowId,
      section: classified.section,
      noteType: classified.noteType,
      netTaxImpactBooks: round2(classified.totalTax * sign),
      netTaxImpact2b: 0,
      status: override?.status || 'IN_BOOKS_NOT_2B',
      manualOverrideStatus: override?.status,
      bookBillId: book.id,
      portalInvoiceId: null,
      supplierGstin: gstin,
      supplierName: book.shopName,
      bookInvoiceNo: book.invoiceNumber,
      portalInvoiceNo: '-',
      bookDate: normDate,
      portalDate: '-',
      bookTaxable: classified.taxable,
      portalTaxable: 0,
      bookCgst: classified.cgst,
      portalCgst: 0,
      bookSgst: classified.sgst,
      portalSgst: 0,
      bookIgst: classified.igst,
      portalIgst: 0,
      bookTotalTax: classified.totalTax,
      portalTotalTax: 0,
      bookGrandTotal: classified.grandTotal,
      portalGrandTotal: 0,
      taxableDiff: classified.taxable,
      taxDiff: classified.totalTax,
      totalDiff: classified.grandTotal,
      itcAvailable: 'NO',
      note: override?.note || '',
      matchReason: isCN
        ? 'Credit Note recorded in Purchase Books, missing in GSTR-2B (verify supplier note filing & reversal timing)'
        : 'Present in Purchase Books, missing in uploaded GSTR-2B statement (Supplier not filed / GSTR-1 pending)',
    });
  }

  // Pass 4: Remaining Unmatched Portal Invoices -> IN_2B_NOT_BOOKS
  for (const portal of portalInvoices) {
    if (matchedPortalIds.has(portal.id)) continue;
    const portalSection: Gstr2bSection = portal.section || 'B2B';
    const rowId = `RECON_2B_ONLY_${portal.id}`;
    const override = manualOverrides[rowId];
    const sign = signedFactorFor(portalSection, portal.noteType);
    const isCN = isNoteSection(portalSection) && portal.noteType === 'C';

    rows.push({
      id: rowId,
      section: portalSection,
      noteType: portal.noteType,
      originalRefNo: portal.originalInvoiceNumber,
      originalRefDate: portal.originalInvoiceDate,
      netTaxImpactBooks: 0,
      netTaxImpact2b: round2(portal.totalTaxAmount * sign),
      status: override?.status || 'IN_2B_NOT_BOOKS',
      manualOverrideStatus: override?.status,
      bookBillId: null,
      portalInvoiceId: portal.id,
      supplierGstin: portal.supplierGstin,
      supplierName: portal.tradeName,
      bookInvoiceNo: '-',
      portalInvoiceNo: portal.invoiceNumber,
      bookDate: '-',
      portalDate: normalizeDateToYYYYMMDD(portal.invoiceDate),
      bookTaxable: 0,
      portalTaxable: portal.taxableValue,
      bookCgst: 0,
      portalCgst: portal.cgstAmount,
      bookSgst: 0,
      portalSgst: portal.sgstAmount,
      bookIgst: 0,
      portalIgst: portal.igstAmount,
      bookTotalTax: 0,
      portalTotalTax: portal.totalTaxAmount,
      bookGrandTotal: 0,
      portalGrandTotal: portal.invoiceValue,
      taxableDiff: -portal.taxableValue,
      taxDiff: -portal.totalTaxAmount,
      totalDiff: -portal.invoiceValue,
      itcAvailable: portal.itcAvailable,
      note: override?.note || '',
      matchReason: isCN
        ? `${formatSectionLabel(portalSection, portal.noteType)} in GSTR-2B but not in Books — unbooked Credit Note requires ITC reversal`
        : portalSection === 'B2BA'
        ? `Amended invoice (B2BA${portal.originalInvoiceNumber ? `, orig: ${portal.originalInvoiceNumber}` : ''}) in GSTR-2B but not matched in Purchase Books`
        : 'Present in GSTR-2B portal, but not recorded in Purchase Register (Unbooked invoice)',
    });
  }

  const countsByStatus: Record<ReconciliationStatus, number> = {
    MATCHED: 0,
    AMOUNT_MISMATCH: 0,
    DATE_MISMATCH: 0,
    INVOICE_NO_MISMATCH: 0,
    IN_BOOKS_NOT_2B: 0,
    IN_2B_NOT_BOOKS: 0,
  };

  const amountsByStatus: Record<ReconciliationStatus, number> = {
    MATCHED: 0,
    AMOUNT_MISMATCH: 0,
    DATE_MISMATCH: 0,
    INVOICE_NO_MISMATCH: 0,
    IN_BOOKS_NOT_2B: 0,
    IN_2B_NOT_BOOKS: 0,
  };

  const sectionBreakdown: Record<Gstr2bSection, Gstr2bSectionSummary> = {
    B2B: emptySectionSummary(),
    B2BA: emptySectionSummary(),
    CDNR: emptySectionSummary(),
    CDNRA: emptySectionSummary(),
  };

  let totalItcBooks = 0;
  let totalItc2b = 0;
  let creditNoteItcBooks = 0;
  let creditNoteItc2b = 0;
  let debitNoteItcBooks = 0;
  let debitNoteItc2b = 0;
  let netItcBooks = 0;
  let netItc2b = 0;
  let eligibleItc2b = 0;
  let netEligibleItc2b = 0;
  let itcAtRisk = 0;

  for (const r of rows) {
    const sec: Gstr2bSection = r.section || 'B2B';
    const isCN = isNoteSection(sec) && r.noteType === 'C';
    const isDN = isNoteSection(sec) && r.noteType === 'D';
    const sign = isCN ? -1 : 1;

    countsByStatus[r.status] += 1;
    const refAmount = r.bookGrandTotal > 0 ? r.bookGrandTotal : r.portalGrandTotal;
    amountsByStatus[r.status] = round2(amountsByStatus[r.status] + refAmount);

    // Section breakdown
    const sb = sectionBreakdown[sec];
    sb.count += 1;
    sb.portalTaxable = round2(sb.portalTaxable + r.portalTaxable);
    sb.portalTax = round2(sb.portalTax + r.portalTotalTax);
    sb.netPortalTax = round2(sb.netPortalTax + r.portalTotalTax * sign);
    sb.booksTax = round2(sb.booksTax + r.bookTotalTax);
    sb.netBooksTax = round2(sb.netBooksTax + r.bookTotalTax * sign);
    if (r.status === 'MATCHED') sb.matched += 1;
    else if (r.status === 'IN_BOOKS_NOT_2B') sb.missingIn2b += 1;
    else if (r.status === 'IN_2B_NOT_BOOKS') sb.missingInBooks += 1;
    else sb.mismatch += 1;

    // Gross & Credit/Debit Note totals
    if (isCN) {
      creditNoteItcBooks = round2(creditNoteItcBooks + r.bookTotalTax);
      creditNoteItc2b = round2(creditNoteItc2b + r.portalTotalTax);
    } else if (isDN) {
      debitNoteItcBooks = round2(debitNoteItcBooks + r.bookTotalTax);
      debitNoteItc2b = round2(debitNoteItc2b + r.portalTotalTax);
      totalItcBooks = round2(totalItcBooks + r.bookTotalTax);
      totalItc2b = round2(totalItc2b + r.portalTotalTax);
    } else {
      totalItcBooks = round2(totalItcBooks + r.bookTotalTax);
      totalItc2b = round2(totalItc2b + r.portalTotalTax);
    }

    netItcBooks = round2(netItcBooks + r.bookTotalTax * sign);
    netItc2b = round2(netItc2b + r.portalTotalTax * sign);

    if (r.itcAvailable === 'YES') {
      if (!isCN) {
        eligibleItc2b = round2(eligibleItc2b + r.portalTotalTax);
      }
      netEligibleItc2b = round2(netEligibleItc2b + r.portalTotalTax * sign);
    }

    // ITC at Risk calculation across invoices, B2BA, and Credit/Debit Notes
    if (r.status === 'IN_BOOKS_NOT_2B' && !isCN) {
      itcAtRisk = round2(itcAtRisk + r.bookTotalTax);
    } else if (r.status === 'IN_2B_NOT_BOOKS' && isCN) {
      // Unbooked supplier Credit Note reduces eligible ITC and must be reversed
      itcAtRisk = round2(itcAtRisk + r.portalTotalTax);
    } else if (r.status === 'AMOUNT_MISMATCH') {
      if (!isCN && r.taxDiff > 0) {
        itcAtRisk = round2(itcAtRisk + r.taxDiff);
      } else if (isCN && r.taxDiff < 0) {
        // Portal Credit Note tax is larger than Books reversal
        itcAtRisk = round2(itcAtRisk + Math.abs(r.taxDiff));
      }
    }
  }

  return {
    rows,
    summary: {
      totalRows: rows.length,
      countsByStatus,
      amountsByStatus,
      totalItcBooks,
      totalItc2b,
      creditNoteItcBooks,
      creditNoteItc2b,
      debitNoteItcBooks,
      debitNoteItc2b,
      netItcBooks,
      netItc2b,
      eligibleItc2b,
      netEligibleItc2b,
      itcAtRisk,
      sectionBreakdown,
    },
  };
}

export function buildReconciliationReportWorkbook(
  rows: ReconciliationRow[],
  summary: ReconciliationSummary,
  clientName = 'Client'
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // 1. Summary Sheet (Net ITC + B2B/B2BA/CDNR/CDNRA + Status breakdown)
  const summaryRows = [
    { Metric: 'Client Name', Count: '', 'Amount / Value (₹)': clientName },
    { Metric: 'Total Documents Evaluated', Count: summary.totalRows, 'Amount / Value (₹)': '' },
    { Metric: '--- NET ITC SUMMARY ---', Count: '', 'Amount / Value (₹)': '' },
    { Metric: 'Gross ITC as per Books (B2B + B2BA + Debit Notes)', Count: '', 'Amount / Value (₹)': summary.totalItcBooks },
    { Metric: 'Less: Credit Notes in Books (CDNR / CDNRA)', Count: '', 'Amount / Value (₹)': -summary.creditNoteItcBooks },
    { Metric: 'Net ITC as per Purchase Books', Count: '', 'Amount / Value (₹)': summary.netItcBooks },
    { Metric: 'Gross ITC as per GSTR-2B (B2B + B2BA + Debit Notes)', Count: '', 'Amount / Value (₹)': summary.totalItc2b },
    { Metric: 'Less: Credit Notes in GSTR-2B (CDNR / CDNRA)', Count: '', 'Amount / Value (₹)': -summary.creditNoteItc2b },
    { Metric: 'Net ITC as per GSTR-2B Portal', Count: '', 'Amount / Value (₹)': summary.netItc2b },
    { Metric: 'Net Eligible ITC in GSTR-2B', Count: '', 'Amount / Value (₹)': summary.netEligibleItc2b },
    { Metric: 'ITC at Risk (Missing in 2B + Excess Tax + Unbooked 2B Credit Notes)', Count: '', 'Amount / Value (₹)': summary.itcAtRisk },
    { Metric: '--- SECTION BREAKDOWN ---', Count: '', 'Amount / Value (₹)': '' },
    ...GSTR2B_SECTIONS.map((sec) => ({
      Metric: `${sec} (Net 2B Tax)`,
      Count: summary.sectionBreakdown[sec]?.count ?? 0,
      'Amount / Value (₹)': summary.sectionBreakdown[sec]?.netPortalTax ?? 0,
    })),
    { Metric: '--- STATUS BREAKDOWN ---', Count: '', 'Amount / Value (₹)': '' },
    { Metric: '1. Matched', Count: summary.countsByStatus.MATCHED, 'Amount / Value (₹)': summary.amountsByStatus.MATCHED },
    {
      Metric: '2. Amount Mismatch',
      Count: summary.countsByStatus.AMOUNT_MISMATCH,
      'Amount / Value (₹)': summary.amountsByStatus.AMOUNT_MISMATCH,
    },
    {
      Metric: '3. Date Mismatch',
      Count: summary.countsByStatus.DATE_MISMATCH,
      'Amount / Value (₹)': summary.amountsByStatus.DATE_MISMATCH,
    },
    {
      Metric: '4. Invoice Number Mismatch (Probable)',
      Count: summary.countsByStatus.INVOICE_NO_MISMATCH,
      'Amount / Value (₹)': summary.amountsByStatus.INVOICE_NO_MISMATCH,
    },
    {
      Metric: '5. In Books but Not in GSTR-2B',
      Count: summary.countsByStatus.IN_BOOKS_NOT_2B,
      'Amount / Value (₹)': summary.amountsByStatus.IN_BOOKS_NOT_2B,
    },
    {
      Metric: '6. In GSTR-2B but Not in Books',
      Count: summary.countsByStatus.IN_2B_NOT_BOOKS,
      'Amount / Value (₹)': summary.amountsByStatus.IN_2B_NOT_BOOKS,
    },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const formatRowForSheet = (r: ReconciliationRow) => ({
    Section: r.section || 'B2B',
    'Note Type': r.noteType ? (r.noteType === 'C' ? 'Credit Note (C)' : 'Debit Note (D)') : '-',
    Status: r.status,
    'Supplier GSTIN': r.supplierGstin,
    'Supplier Name': r.supplierName,
    'Books Ref No': r.bookInvoiceNo,
    '2B Ref No': r.portalInvoiceNo,
    'Original Ref No (oinum/ontnum)': r.originalRefNo || '-',
    'Original Ref Date': r.originalRefDate || '-',
    'Books Date': r.bookDate,
    '2B Date': r.portalDate,
    'Books Taxable (₹)': r.bookTaxable,
    '2B Taxable (₹)': r.portalTaxable,
    'Taxable Diff (₹)': r.taxableDiff,
    'Books Total GST (₹)': r.bookTotalTax,
    '2B Total GST (₹)': r.portalTotalTax,
    'GST Diff (₹)': r.taxDiff,
    'Net Tax Impact - Books (₹)': r.netTaxImpactBooks ?? r.bookTotalTax,
    'Net Tax Impact - 2B (₹)': r.netTaxImpact2b ?? r.portalTotalTax,
    'Books Grand Total (₹)': r.bookGrandTotal,
    '2B Invoice/Note Value (₹)': r.portalGrandTotal,
    'Total Diff (₹)': r.totalDiff,
    'ITC Available in 2B': r.itcAvailable,
    'Audit Note': r.note,
    'Match Analysis': r.matchReason,
  });

  const statusSheets: Array<{ status: ReconciliationStatus; sheetName: string }> = [
    { status: 'MATCHED', sheetName: 'Matched' },
    { status: 'AMOUNT_MISMATCH', sheetName: 'Amount_Mismatch' },
    { status: 'DATE_MISMATCH', sheetName: 'Date_Mismatch' },
    { status: 'INVOICE_NO_MISMATCH', sheetName: 'Inv_No_Mismatch' },
    { status: 'IN_BOOKS_NOT_2B', sheetName: 'In_Books_Not_2B' },
    { status: 'IN_2B_NOT_BOOKS', sheetName: 'In_2B_Not_Books' },
  ];

  for (const st of statusSheets) {
    const filtered = rows.filter((r) => r.status === st.status).map(formatRowForSheet);
    const ws = XLSX.utils.json_to_sheet(
      filtered.length > 0 ? filtered : [{ Status: st.status, Note: 'No records in this status category' }]
    );
    XLSX.utils.book_append_sheet(wb, ws, st.sheetName);
  }

  const sectionSheets: Array<{ section: Gstr2bSection; sheetName: string }> = [
    { section: 'B2B', sheetName: 'B2B_Invoices' },
    { section: 'B2BA', sheetName: 'B2BA_Amended' },
    { section: 'CDNR', sheetName: 'CDNR_Notes' },
    { section: 'CDNRA', sheetName: 'CDNRA_Amended_Notes' },
  ];

  for (const sec of sectionSheets) {
    const filtered = rows.filter((r) => (r.section || 'B2B') === sec.section).map(formatRowForSheet);
    const ws = XLSX.utils.json_to_sheet(
      filtered.length > 0 ? filtered : [{ Section: sec.section, Note: 'No records in this section' }]
    );
    XLSX.utils.book_append_sheet(wb, ws, sec.sheetName);
  }

  return wb;
}

export function exportReconciliationReportToExcel(
  rows: ReconciliationRow[],
  summary: ReconciliationSummary,
  clientName = 'Client',
  filename = `CASaarthiAI_GSTR2B_Reconciliation_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const wb = buildReconciliationReportWorkbook(rows, summary, clientName);
  XLSX.writeFile(wb, filename);
}

// ---------------------------------------------------------------------------
// Vendor-Wise GSTR-2B Follow-Up Center (WhatsApp, Email, Excel)
// ---------------------------------------------------------------------------

function rowItcAtRisk(r: ReconciliationRow): number {
  const isCN = isNoteSection(r.section) && r.noteType === 'C';
  if (r.status === 'IN_BOOKS_NOT_2B' && !isCN) return round2(r.bookTotalTax);
  if (r.status === 'IN_2B_NOT_BOOKS' && isCN) return round2(r.portalTotalTax);
  if (r.status === 'AMOUNT_MISMATCH') {
    if (!isCN && r.taxDiff > 0) return round2(r.taxDiff);
    if (isCN && r.taxDiff < 0) return round2(Math.abs(r.taxDiff));
  }
  return 0;
}

function isActionableFollowUpRow(r: ReconciliationRow): boolean {
  const isCN = isNoteSection(r.section) && r.noteType === 'C';
  if (
    r.status === 'IN_BOOKS_NOT_2B' ||
    r.status === 'AMOUNT_MISMATCH' ||
    r.status === 'DATE_MISMATCH' ||
    r.status === 'INVOICE_NO_MISMATCH'
  ) {
    return true;
  }
  return r.status === 'IN_2B_NOT_BOOKS' && isCN;
}

/**
 * Groups missing and mismatched GSTR-2B reconciliation rows by supplier GSTIN
 * (falling back to normalized supplier name when GSTIN is unavailable), sorted by highest ITC at Risk.
 */
export function groupVendorFollowUps(rows: ReconciliationRow[]): VendorFollowUpSummary[] {
  const map = new Map<string, VendorFollowUpSummary>();

  for (const r of rows) {
    if (!isActionableFollowUpRow(r)) continue;
    const cleanGstin = String(r.supplierGstin || '').trim().toUpperCase();
    const cleanName = String(r.supplierName || 'Unnamed Supplier').trim();
    const vendorKey = cleanGstin || `NAME:${cleanName.toUpperCase().replace(/\s+/g, ' ')}`;
    const isCN = isNoteSection(r.section) && r.noteType === 'C';

    let entry = map.get(vendorKey);
    if (!entry) {
      entry = {
        vendorKey,
        supplierGstin: cleanGstin,
        supplierName: cleanName,
        totalIssues: 0,
        missingIn2bCount: 0,
        amountMismatchCount: 0,
        dateMismatchCount: 0,
        invoiceNoMismatchCount: 0,
        unbookedCreditNoteCount: 0,
        itcAtRisk: 0,
        rows: [],
      };
      map.set(vendorKey, entry);
    } else if ((!entry.supplierName || entry.supplierName === 'Unnamed Supplier') && cleanName) {
      entry.supplierName = cleanName;
    }

    entry.totalIssues += 1;
    if (r.status === 'IN_BOOKS_NOT_2B') entry.missingIn2bCount += 1;
    else if (r.status === 'AMOUNT_MISMATCH') entry.amountMismatchCount += 1;
    else if (r.status === 'DATE_MISMATCH') entry.dateMismatchCount += 1;
    else if (r.status === 'INVOICE_NO_MISMATCH') entry.invoiceNoMismatchCount += 1;
    else if (r.status === 'IN_2B_NOT_BOOKS' && isCN) entry.unbookedCreditNoteCount += 1;

    entry.itcAtRisk = round2(entry.itcAtRisk + rowItcAtRisk(r));
    entry.rows.push(r);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.itcAtRisk !== a.itcAtRisk) return b.itcAtRisk - a.itcAtRisk;
    if (b.totalIssues !== a.totalIssues) return b.totalIssues - a.totalIssues;
    return a.supplierName.localeCompare(b.supplierName);
  });
}

function formatInr(amount: number): string {
  return `₹${round2(amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function describeRowAction(r: ReconciliationRow): string {
  const sec = r.section || 'B2B';
  const isCN = isNoteSection(sec) && r.noteType === 'C';
  switch (r.status) {
    case 'IN_BOOKS_NOT_2B':
      return isCN
        ? 'Credit Note in Books, missing in GSTR-2B'
        : 'Missing in GSTR-2B (please file/amend in GSTR-1)';
    case 'AMOUNT_MISMATCH':
      return `Amount mismatch (Tax diff: ${formatInr(r.taxDiff)})`;
    case 'DATE_MISMATCH':
      return `Date mismatch (Books: ${r.bookDate || '-'} vs 2B: ${r.portalDate || '-'})`;
    case 'INVOICE_NO_MISMATCH':
      return `Ref no mismatch (Books: ${r.bookInvoiceNo || '-'} vs 2B: ${r.portalInvoiceNo || '-'})`;
    case 'IN_2B_NOT_BOOKS':
      return isCN
        ? 'Unbooked Credit Note in GSTR-2B (please share copy for reversal)'
        : 'Not recorded in Books';
    default:
      return r.status;
  }
}

export function formatVendorFollowUpMessage(
  vendor: VendorFollowUpSummary,
  clientName = 'Client',
  channel: 'whatsapp' | 'email' = 'whatsapp',
  periodLabel?: string
): { subject: string; body: string } {
  const periodPart = periodLabel && periodLabel !== 'ALL' ? ` (${periodLabel})` : '';
  const subject = `GSTR-2B Reconciliation Discrepancies – ${clientName}${periodPart} – ${vendor.supplierName}`;
  const MAX_LINES = 25;
  const shownRows = vendor.rows.slice(0, MAX_LINES);
  const remaining = vendor.rows.length - shownRows.length;

  const lines = shownRows.map((r, idx) => {
    const ref =
      r.bookInvoiceNo && r.bookInvoiceNo !== '-'
        ? r.bookInvoiceNo
        : r.portalInvoiceNo || r.originalRefNo || '-';
    const dt = r.bookDate && r.bookDate !== '-' ? r.bookDate : r.portalDate || '-';
    const secTag = r.section && r.section !== 'B2B' ? ` [${r.section}${r.noteType ? `-${r.noteType}` : ''}]` : '';
    const risk = rowItcAtRisk(r);
    const riskStr = risk > 0 ? ` | ITC impact: ${formatInr(risk)}` : '';
    return `${idx + 1}. ${ref}${secTag} (${dt}) – ${describeRowAction(r)}${riskStr}`;
  });

  if (remaining > 0) {
    lines.push(`...and ${remaining} more item(s) listed in the attached Excel sheet.`);
  }

  if (channel === 'whatsapp') {
    const header = [
      `Dear *${vendor.supplierName}* Team,`,
      ``,
      `During GSTR-2B reconciliation for *${clientName}*${periodPart}, we found *${vendor.totalIssues} discrepancy item(s)*${
        vendor.supplierGstin ? ` for GSTIN *${vendor.supplierGstin}*` : ''
      }.`,
      vendor.itcAtRisk > 0 ? `*Total ITC at Risk:* ${formatInr(vendor.itcAtRisk)}` : '',
      ``,
      ...lines,
      ``,
      `Kindly upload/amend these documents in your GSTR-1 (or share the Credit Note copy) at the earliest to protect timely ITC compliance.`,
      `Thank you.`,
    ].filter((l, i, arr) => !(l === '' && arr[i - 1] === ''));
    return { subject, body: header.join('\n') };
  }

  const emailLines = [
    `Dear ${vendor.supplierName} Team,`,
    ``,
    `During our GSTR-2B vs Purchase Register reconciliation for ${clientName}${periodPart}${
      vendor.supplierGstin ? ` (Supplier GSTIN: ${vendor.supplierGstin})` : ''
    }, we noticed ${vendor.totalIssues} pending discrepancy item(s)${
      vendor.itcAtRisk > 0 ? ` involving ITC at risk of ${formatInr(vendor.itcAtRisk)}` : ''
    }:`,
    ``,
    ...lines,
    ``,
    `Kindly review the above details and file/amend the pending entries in your upcoming GSTR-1 return (or share the relevant Credit/Debit Note copies) so our client can claim accurate Input Tax Credit in GSTR-3B.`,
    ``,
    `Please reply with confirmation or updated filing details.`,
    ``,
    `Regards,`,
    `GST Compliance Team (${clientName})`,
  ];

  return { subject, body: emailLines.join('\n') };
}

export function buildWhatsAppShareUrl(phoneRaw: string, messageBody: string): string {
  const digits = String(phoneRaw || '').replace(/\D+/g, '');
  const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
  const encoded = encodeURIComponent(messageBody);
  return normalizedPhone ? `https://wa.me/${normalizedPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildVendorMailtoUrl(emailRaw: string, subject: string, body: string): string {
  const cleanEmail = String(emailRaw || '').trim();
  return `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function sanitizeExcelSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = String(raw || 'Vendor')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Vendor';
  let candidate = cleaned.slice(0, 31).trim() || 'Vendor';
  let suffix = 2;
  while (usedNames.has(candidate.toUpperCase())) {
    const tail = `_${suffix}`;
    candidate = `${cleaned.slice(0, Math.max(1, 31 - tail.length)).trim()}${tail}`;
    suffix += 1;
  }
  usedNames.add(candidate.toUpperCase());
  return candidate;
}

function formatFollowUpRowForSheet(r: ReconciliationRow) {
  return {
    'Supplier GSTIN': r.supplierGstin || '-',
    'Supplier Name': r.supplierName,
    Section: r.section || 'B2B',
    'Note Type': r.noteType ? (r.noteType === 'C' ? 'Credit Note (C)' : 'Debit Note (D)') : '-',
    Status: r.status,
    'Books Ref No': r.bookInvoiceNo,
    '2B Ref No': r.portalInvoiceNo,
    'Original Ref No': r.originalRefNo || '-',
    'Books Date': r.bookDate,
    '2B Date': r.portalDate,
    'Books Taxable (₹)': r.bookTaxable,
    '2B Taxable (₹)': r.portalTaxable,
    'Books Total GST (₹)': r.bookTotalTax,
    '2B Total GST (₹)': r.portalTotalTax,
    'Tax Diff (₹)': r.taxDiff,
    'ITC at Risk (₹)': rowItcAtRisk(r),
    'Action Required': describeRowAction(r),
    'Audit Note': r.note,
  };
}

export function buildVendorFollowUpWorkbook(
  vendors: VendorFollowUpSummary[],
  clientName = 'Client',
  periodLabel?: string
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>(['VENDOR_SUMMARY', 'ALL_PENDING_ITEMS']);

  const summaryRows = vendors.map((v) => ({
    Client: clientName,
    Period: periodLabel || 'ALL',
    'Supplier GSTIN': v.supplierGstin || '-',
    'Supplier Name': v.supplierName,
    'Total Issues': v.totalIssues,
    'Missing in 2B': v.missingIn2bCount,
    'Amount Mismatch': v.amountMismatchCount,
    'Date Mismatch': v.dateMismatchCount,
    'Invoice No Mismatch': v.invoiceNoMismatchCount,
    'Unbooked 2B Credit Notes': v.unbookedCreditNoteCount,
    'ITC at Risk (₹)': v.itcAtRisk,
  }));

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      summaryRows.length > 0 ? summaryRows : [{ Client: clientName, Note: 'No pending vendor discrepancies' }]
    ),
    'Vendor_Summary'
  );

  const allPending = vendors.flatMap((v) => v.rows.map(formatFollowUpRowForSheet));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      allPending.length > 0 ? allPending : [{ Client: clientName, Note: 'All records matched' }]
    ),
    'All_Pending_Items'
  );

  // Add one dedicated sheet per top defaulting vendor (capped at 25 sheets for workbook safety)
  for (const v of vendors.slice(0, 25)) {
    const label = v.supplierGstin ? `${v.supplierName.slice(0, 14)}_${v.supplierGstin.slice(-4)}` : v.supplierName;
    const sheetName = sanitizeExcelSheetName(label, usedNames);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(v.rows.map(formatFollowUpRowForSheet)), sheetName);
  }

  return wb;
}

export function exportVendorFollowUpExcel(
  vendors: VendorFollowUpSummary[],
  clientName = 'Client',
  periodLabel?: string,
  filename = `CASaarthiAI_Vendor_FollowUps_${clientName.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`
): void {
  const wb = buildVendorFollowUpWorkbook(vendors, clientName, periodLabel);
  XLSX.writeFile(wb, filename);
}

export function exportSingleVendorExcel(
  vendor: VendorFollowUpSummary,
  clientName = 'Client',
  periodLabel?: string,
  filename?: string
): void {
  const wb = buildVendorFollowUpWorkbook([vendor], clientName, periodLabel);
  const safeVendor = (vendor.supplierGstin || vendor.supplierName).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  const safeClient = clientName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  XLSX.writeFile(wb, filename || `GSTR2B_FollowUp_${safeClient}_${safeVendor}.xlsx`);
}

// ---------------------------------------------------------------------------
// GSTR-3B Table 4 ITC Working & HSN-Wise Purchase Summary Report
// ---------------------------------------------------------------------------

function emptyTaxHeads(): TaxHeadTotals {
  return { igst: 0, cgst: 0, sgst: 0, cess: 0, total: 0 };
}

function addTaxHeads(target: TaxHeadTotals, igst: number, cgst: number, sgst: number, cess = 0): void {
  target.igst = round2(target.igst + igst);
  target.cgst = round2(target.cgst + cgst);
  target.sgst = round2(target.sgst + sgst);
  target.cess = round2(target.cess + cess);
  target.total = round2(target.igst + target.cgst + target.sgst + target.cess);
}

function subtractTaxHeads(a: TaxHeadTotals, b: TaxHeadTotals): TaxHeadTotals {
  const igst = round2(a.igst - b.igst);
  const cgst = round2(a.cgst - b.cgst);
  const sgst = round2(a.sgst - b.sgst);
  const cess = round2(a.cess - b.cess);
  return { igst, cgst, sgst, cess, total: round2(igst + cgst + sgst + cess) };
}

function combineTaxHeads(a: TaxHeadTotals, b: TaxHeadTotals, c: TaxHeadTotals): TaxHeadTotals {
  const igst = round2(a.igst + b.igst + c.igst);
  const cgst = round2(a.cgst + b.cgst + c.cgst);
  const sgst = round2(a.sgst + b.sgst + c.sgst);
  const cess = round2(a.cess + b.cess + c.cess);
  return { igst, cgst, sgst, cess, total: round2(igst + cgst + sgst + cess) };
}

/**
 * Computes a draft GSTR-3B Table 4 ITC working paper directly from GSTR-2B reconciliation output
 * and portal records, separating Table 4(A)(1) Import of Goods, 4(A)(3) Reverse Charge (RCM),
 * 4(A)(5) All Other Eligible ITC, 4(B)(2) Credit Note Reversals, 4(C) Net ITC Available,
 * 4(D)(2) Ineligible ITC in 2B, plus the Books reconciliation bridge.
 */
export function buildGstr3bTable4Working(
  rows: ReconciliationRow[],
  portalInvoices: Gstr2bPortalInvoice[] = [],
  bookBills: NoSQLBillRecord[] = []
): Gstr3bTable4Working {
  const importOfGoods = emptyTaxHeads();
  const reverseChargeInward = emptyTaxHeads();
  const eligibleAllOther = emptyTaxHeads();
  const reversalsCreditNotes = emptyTaxHeads();
  const ineligibleItc = emptyTaxHeads();
  const pendingBooksNotIn2b = emptyTaxHeads();
  const unbookedPortalItc = emptyTaxHeads();
  const booksNetItc = emptyTaxHeads();

  let importCount = 0;
  let rcmCount = 0;
  let eligibleCount = 0;
  let reversalCount = 0;
  let ineligibleCount = 0;
  let pendingBooksCount = 0;
  let unbookedPortalCount = 0;

  const portalById = new Map<string, Gstr2bPortalInvoice>();
  for (const p of portalInvoices) portalById.set(p.id, p);

  const bookById = new Map<string, NoSQLBillRecord>();
  for (const b of bookBills) bookById.set(b.id, b);

  // Track which portal records are represented in reconciliation rows so we never double-count
  const seenPortalIds = new Set<string>();

  for (const r of rows) {
    const sec = r.section || 'B2B';
    const isCN = isNoteSection(sec) && r.noteType === 'C';
    const sign = isCN ? -1 : 1;

    // Books Net ITC bridge (signed)
    if (r.bookBillId) {
      addTaxHeads(
        booksNetItc,
        r.bookIgst * sign,
        r.bookCgst * sign,
        r.bookSgst * sign,
        0
      );
    }

    // Pending in Books but not in 2B (not yet eligible to claim in GSTR-3B)
    if (r.status === 'IN_BOOKS_NOT_2B' && !isCN) {
      addTaxHeads(pendingBooksNotIn2b, r.bookIgst, r.bookCgst, r.bookSgst, 0);
      pendingBooksCount += 1;
    }

    // Unbooked in GSTR-2B but not in Books
    if (r.status === 'IN_2B_NOT_BOOKS' && !isCN) {
      const p = r.portalInvoiceId ? portalById.get(r.portalInvoiceId) : undefined;
      addTaxHeads(unbookedPortalItc, r.portalIgst, r.portalCgst, r.portalSgst, p?.cessAmount || 0);
      unbookedPortalCount += 1;
    }

    // Classify portal ITC into GSTR-3B Table 4 buckets
    if (r.portalInvoiceId) {
      seenPortalIds.add(r.portalInvoiceId);
      const p = portalById.get(r.portalInvoiceId);
      const linkedBook = r.bookBillId ? bookById.get(r.bookBillId) : undefined;
      const cess = p?.cessAmount || 0;
      const itcAvl = p?.itcAvailable ?? r.itcAvailable;
      const isRcm = p?.reverseCharge === 'Y';
      const isImport = Boolean(linkedBook?.isBillOfEntry);

      if (itcAvl === 'NO') {
        if (!isCN) {
          addTaxHeads(ineligibleItc, r.portalIgst, r.portalCgst, r.portalSgst, cess);
          ineligibleCount += 1;
        }
      } else if (isCN) {
        addTaxHeads(reversalsCreditNotes, r.portalIgst, r.portalCgst, r.portalSgst, cess);
        reversalCount += 1;
      } else if (isImport) {
        addTaxHeads(importOfGoods, r.portalIgst, r.portalCgst, r.portalSgst, cess);
        importCount += 1;
      } else if (isRcm) {
        addTaxHeads(reverseChargeInward, r.portalIgst, r.portalCgst, r.portalSgst, cess);
        rcmCount += 1;
      } else {
        addTaxHeads(eligibleAllOther, r.portalIgst, r.portalCgst, r.portalSgst, cess);
        eligibleCount += 1;
      }
    }
  }

  // Include any portal invoices not yet in rows (e.g., if caller passed portalInvoices directly)
  for (const p of portalInvoices) {
    if (seenPortalIds.has(p.id)) continue;
    const isCN = isNoteSection(p.section) && p.noteType === 'C';
    if (p.itcAvailable === 'NO') {
      if (!isCN) {
        addTaxHeads(ineligibleItc, p.igstAmount, p.cgstAmount, p.sgstAmount, p.cessAmount);
        ineligibleCount += 1;
      }
    } else if (isCN) {
      addTaxHeads(reversalsCreditNotes, p.igstAmount, p.cgstAmount, p.sgstAmount, p.cessAmount);
      reversalCount += 1;
    } else if (p.reverseCharge === 'Y') {
      addTaxHeads(reverseChargeInward, p.igstAmount, p.cgstAmount, p.sgstAmount, p.cessAmount);
      rcmCount += 1;
    } else {
      addTaxHeads(eligibleAllOther, p.igstAmount, p.cgstAmount, p.sgstAmount, p.cessAmount);
      eligibleCount += 1;
    }
  }

  const grossEligible = combineTaxHeads(importOfGoods, reverseChargeInward, eligibleAllOther);
  const netItcAvailable = subtractTaxHeads(grossEligible, reversalsCreditNotes);
  const varianceVsBooks = subtractTaxHeads(netItcAvailable, booksNetItc);

  const tableRows: Gstr3bTable4Row[] = [
    {
      code: '4(A)(1)',
      label: '4(A)(1) Import of goods',
      description: 'Eligible ITC on Bill of Entry / imported goods matched in Books',
      tax: importOfGoods,
      docCount: importCount,
    },
    {
      code: '4(A)(3)',
      label: '4(A)(3) Inward supplies liable to reverse charge (RCM)',
      description: 'GSTR-2B supplies marked Reverse Charge (Y) with eligible ITC',
      tax: reverseChargeInward,
      docCount: rcmCount,
    },
    {
      code: '4(A)(5)',
      label: '4(A)(5) All other ITC (B2B, B2BA, Debit Notes)',
      description: 'Eligible ITC from regular B2B, amended B2BA, and CDNR/CDNRA debit notes',
      tax: eligibleAllOther,
      docCount: eligibleCount,
    },
    {
      code: '4(B)(2)',
      label: '4(B)(2) Others — ITC reversed (Credit Notes)',
      description: 'Less: Eligible Credit Notes in GSTR-2B (CDNR / CDNRA)',
      tax: reversalsCreditNotes,
      docCount: reversalCount,
      isDeduction: true,
    },
    {
      code: '4(C)',
      label: '4(C) Net ITC Available [(A) − (B)]',
      description: 'Draft net claimable Input Tax Credit for GSTR-3B Table 4(C)',
      tax: netItcAvailable,
      docCount: importCount + rcmCount + eligibleCount + reversalCount,
      isSummary: true,
    },
    {
      code: '4(D)(2)',
      label: '4(D)(2) Ineligible ITC (as per GSTR-2B)',
      description: 'Portal entries flagged ITC Available = NO (excluded from 4(C))',
      tax: ineligibleItc,
      docCount: ineligibleCount,
    },
  ];

  return {
    rows: tableRows,
    importOfGoods,
    reverseChargeInward,
    eligibleAllOther,
    reversalsCreditNotes,
    netItcAvailable,
    ineligibleItc,
    pendingBooksNotIn2b,
    pendingBooksCount,
    unbookedPortalItc,
    unbookedPortalCount,
    booksNetItc,
    varianceVsBooks,
  };
}

/**
 * Aggregates Purchase Register bills into an HSN/SAC-wise summary grouped by HSN Code, UQC, and GST Rate.
 * Credit Notes cleanly subtract quantity, taxable value, and tax totals.
 */
export function buildHsnPurchaseSummary(bookBills: NoSQLBillRecord[]): HsnSummaryRow[] {
  const map = new Map<string, HsnSummaryRow & { docIds: Set<string> }>();

  for (const bill of bookBills) {
    const doc = classifyBookDocument(bill);
    const isCN = isNoteSection(doc.section) && doc.noteType === 'C';
    const sign = isCN ? -1 : 1;
    const billItems = Array.isArray(bill.items) ? bill.items : [];

    if (billItems.length === 0) {
      const derivedRate =
        doc.taxable > 0 ? round2((doc.totalTax / doc.taxable) * 100) : 0;
      const key = `UNSPECIFIED||NOS||${derivedRate}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          hsnCode: 'UNSPECIFIED',
          description: bill.shopName ? `Invoice header (${bill.shopName})` : 'No line-item HSN extracted',
          uqc: 'NOS',
          gstRate: derivedRate,
          totalQty: 0,
          taxableValue: 0,
          igst: 0,
          cgst: 0,
          sgst: 0,
          cess: 0,
          totalTax: 0,
          invoiceValue: 0,
          docCount: 0,
          noteAdjusted: false,
          docIds: new Set<string>(),
        };
        map.set(key, entry);
      }
      entry.taxableValue = round2(entry.taxableValue + doc.taxable * sign);
      entry.igst = round2(entry.igst + doc.igst * sign);
      entry.cgst = round2(entry.cgst + doc.cgst * sign);
      entry.sgst = round2(entry.sgst + doc.sgst * sign);
      entry.totalTax = round2(entry.totalTax + doc.totalTax * sign);
      entry.invoiceValue = round2(entry.invoiceValue + doc.grandTotal * sign);
      if (isCN) entry.noteAdjusted = true;
      entry.docIds.add(bill.id);
      continue;
    }

    for (const item of billItems) {
      const rawHsn = String(item.hsnSac || '').replace(/\s+/g, '').toUpperCase();
      const hsnCode = rawHsn || 'UNSPECIFIED';
      const uqc = String(item.unit || 'NOS').trim().toUpperCase() || 'NOS';
      const itemTaxable = Math.abs(Number(item.taxableValue) || 0);
      const itemCgst = Math.abs(Number(item.cgstAmount) || 0);
      const itemSgst = Math.abs(Number(item.sgstAmount) || 0);
      const itemIgst = Math.abs(Number(item.igstAmount) || 0);
      const itemCess = Math.abs(Number(item.cessAmount) || 0);
      const itemTax = round2(itemCgst + itemSgst + itemIgst + itemCess);
      const gstRate = round2(
        Number(item.gstRate) ||
          (itemTaxable > 0 ? ((itemCgst + itemSgst + itemIgst) / itemTaxable) * 100 : 0)
      );
      const qty = Math.abs(Number(item.quantity) || 0);
      const lineTotal = Math.abs(Number(item.lineTotal) || itemTaxable + itemTax);

      const key = `${hsnCode}||${uqc}||${gstRate}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          hsnCode,
          description: String(item.itemName || (hsnCode === 'UNSPECIFIED' ? 'Missing HSN' : '')).trim(),
          uqc,
          gstRate,
          totalQty: 0,
          taxableValue: 0,
          igst: 0,
          cgst: 0,
          sgst: 0,
          cess: 0,
          totalTax: 0,
          invoiceValue: 0,
          docCount: 0,
          noteAdjusted: false,
          docIds: new Set<string>(),
        };
        map.set(key, entry);
      } else if (!entry.description && item.itemName) {
        entry.description = String(item.itemName).trim();
      }

      entry.totalQty = round2(entry.totalQty + qty * sign);
      entry.taxableValue = round2(entry.taxableValue + itemTaxable * sign);
      entry.igst = round2(entry.igst + itemIgst * sign);
      entry.cgst = round2(entry.cgst + itemCgst * sign);
      entry.sgst = round2(entry.sgst + itemSgst * sign);
      entry.cess = round2(entry.cess + itemCess * sign);
      entry.totalTax = round2(entry.totalTax + itemTax * sign);
      entry.invoiceValue = round2(entry.invoiceValue + lineTotal * sign);
      if (isCN) entry.noteAdjusted = true;
      entry.docIds.add(bill.id);
    }
  }

  return Array.from(map.values())
    .map(({ docIds, ...rest }) => ({
      ...rest,
      docCount: docIds.size,
    }))
    .sort((a, b) => {
      if (a.hsnCode === 'UNSPECIFIED' && b.hsnCode !== 'UNSPECIFIED') return 1;
      if (b.hsnCode === 'UNSPECIFIED' && a.hsnCode !== 'UNSPECIFIED') return -1;
      return Math.abs(b.taxableValue) - Math.abs(a.taxableValue);
    });
}

export function buildGstr3bAndHsnWorkbook(
  working: Gstr3bTable4Working,
  hsnRows: HsnSummaryRow[],
  clientName = 'Client',
  periodLabel?: string
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const periodText = periodLabel && periodLabel !== 'ALL' ? periodLabel : 'All Periods';

  const table4SheetRows = [
    {
      'Table Row': `Client: ${clientName}`,
      Description: `Period: ${periodText} (Draft Working Paper — verify before portal filing)`,
      Docs: '',
      'IGST (₹)': '',
      'CGST (₹)': '',
      'SGST/UTGST (₹)': '',
      'Cess (₹)': '',
      'Total Tax (₹)': '',
    },
    ...working.rows.map((r) => ({
      'Table Row': r.label,
      Description: r.description,
      Docs: r.docCount,
      'IGST (₹)': r.tax.igst,
      'CGST (₹)': r.tax.cgst,
      'SGST/UTGST (₹)': r.tax.sgst,
      'Cess (₹)': r.tax.cess,
      'Total Tax (₹)': r.tax.total,
    })),
    {
      'Table Row': '--- RECONCILIATION BRIDGE ---',
      Description: '',
      Docs: '',
      'IGST (₹)': '',
      'CGST (₹)': '',
      'SGST/UTGST (₹)': '',
      'Cess (₹)': '',
      'Total Tax (₹)': '',
    },
    {
      'Table Row': 'Pending in Books (Not in 2B - Hold)',
      Description: 'Bills in Purchase Register not yet reflected in GSTR-2B',
      Docs: working.pendingBooksCount,
      'IGST (₹)': working.pendingBooksNotIn2b.igst,
      'CGST (₹)': working.pendingBooksNotIn2b.cgst,
      'SGST/UTGST (₹)': working.pendingBooksNotIn2b.sgst,
      'Cess (₹)': working.pendingBooksNotIn2b.cess,
      'Total Tax (₹)': working.pendingBooksNotIn2b.total,
    },
    {
      'Table Row': 'Unbooked in GSTR-2B (Not in Books)',
      Description: 'Invoices in GSTR-2B not yet recorded in Purchase Register',
      Docs: working.unbookedPortalCount,
      'IGST (₹)': working.unbookedPortalItc.igst,
      'CGST (₹)': working.unbookedPortalItc.cgst,
      'SGST/UTGST (₹)': working.unbookedPortalItc.sgst,
      'Cess (₹)': working.unbookedPortalItc.cess,
      'Total Tax (₹)': working.unbookedPortalItc.total,
    },
    {
      'Table Row': 'Net ITC as per Purchase Books',
      Description: 'Books total (net of Credit Notes)',
      Docs: '',
      'IGST (₹)': working.booksNetItc.igst,
      'CGST (₹)': working.booksNetItc.cgst,
      'SGST/UTGST (₹)': working.booksNetItc.sgst,
      'Cess (₹)': working.booksNetItc.cess,
      'Total Tax (₹)': working.booksNetItc.total,
    },
    {
      'Table Row': 'Variance [3B 4(C) − Books Net ITC]',
      Description: 'Reconciliation difference between 3B claimable ITC and Books',
      Docs: '',
      'IGST (₹)': working.varianceVsBooks.igst,
      'CGST (₹)': working.varianceVsBooks.cgst,
      'SGST/UTGST (₹)': working.varianceVsBooks.sgst,
      'Cess (₹)': working.varianceVsBooks.cess,
      'Total Tax (₹)': working.varianceVsBooks.total,
    },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(table4SheetRows), 'GSTR3B_Table_4');

  const formatHsn = (r: HsnSummaryRow) => ({
    'HSN/SAC Code': r.hsnCode,
    Description: r.description,
    UQC: r.uqc,
    'GST Rate (%)': r.gstRate,
    'Total Qty': r.totalQty,
    'Taxable Value (₹)': r.taxableValue,
    'IGST (₹)': r.igst,
    'CGST (₹)': r.cgst,
    'SGST/UTGST (₹)': r.sgst,
    'Cess (₹)': r.cess,
    'Total Tax (₹)': r.totalTax,
    'Total Value (₹)': r.invoiceValue,
    'Documents Count': r.docCount,
    'CN Adjusted': r.noteAdjusted ? 'Yes' : 'No',
  });

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      hsnRows.length > 0 ? hsnRows.map(formatHsn) : [{ Note: 'No Purchase Register bills available for HSN summary' }]
    ),
    'HSN_Summary'
  );

  const missingHsn = hsnRows.filter((r) => r.hsnCode === 'UNSPECIFIED').map(formatHsn);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      missingHsn.length > 0 ? missingHsn : [{ Status: 'OK', Note: 'All extracted line items have HSN/SAC codes' }]
    ),
    'HSN_Missing_Check'
  );

  return wb;
}

export function exportGstr3bAndHsnExcel(
  working: Gstr3bTable4Working,
  hsnRows: HsnSummaryRow[],
  clientName = 'Client',
  periodLabel?: string,
  filename?: string
): void {
  const wb = buildGstr3bAndHsnWorkbook(working, hsnRows, clientName, periodLabel);
  const safeClient = clientName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28);
  const periodTag = periodLabel && periodLabel !== 'ALL' ? `_${periodLabel.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  XLSX.writeFile(wb, filename || `CASaarthiAI_GSTR3B_Table4_HSN_${safeClient}${periodTag}.xlsx`);
}

// ---------------------------------------------------------------------------
// PART 5.5: Accuracy Test Benchmark Evaluator (Ground Truth Excel vs Extracted)
// ---------------------------------------------------------------------------
export function parseGroundTruthExcel(buffer: ArrayBuffer): {
  rows: AccuracyGroundTruthRow[];
  error?: string;
} {
  try {
    const wb = XLSX.read(buffer, { type: 'array' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rawRows: Record<string, any>[] = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
    if (rawRows.length === 0) {
      return { rows: [], error: 'Ground truth Excel sheet is empty.' };
    }

    const result: AccuracyGroundTruthRow[] = rawRows.map((r) => {
      const getVal = (keys: string[]): string => {
        for (const k of Object.keys(r)) {
          const upper = k.trim().toUpperCase();
          if (keys.some((kw) => upper.includes(kw))) {
            return String(r[k] ?? '').trim();
          }
        }
        return '';
      };
      const parseNum = (s: string): number => {
        const n = parseFloat(s.replace(/[₹,\s]/g, ''));
        return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
      };

      return {
        fileName: getVal(['FILE', 'DOCUMENT', 'BILL / FILE']),
        invoiceNumber: getVal(['INVOICE', 'BILL NO', 'INV NO']),
        billDate: normalizeDateToYYYYMMDD(getVal(['DATE', 'BILL DATE'])),
        sellerGstin: getVal(['SELLER GSTIN', 'SUPPLIER GSTIN', 'GSTIN']).toUpperCase(),
        subtotal: parseNum(getVal(['TAXABLE', 'SUBTOTAL', 'NET'])),
        taxAmount: parseNum(getVal(['TAX', 'GST AMT', 'TOTAL GST'])),
        grandTotal: parseNum(getVal(['GRAND TOTAL', 'TOTAL COST', 'INVOICE VALUE', 'TOTAL'])),
      };
    });

    return { rows: result.filter((r) => r.fileName || r.invoiceNumber) };
  } catch (err) {
    return {
      rows: [],
      error: `Failed to parse Ground Truth Excel: ${err instanceof Error ? err.message : 'Invalid file'}`,
    };
  }
}

function getValidSnapshotFromBill(bill: NoSQLBillRecord): RawOcrHeaderSnapshot | null {
  const snap = bill.rawOcrSnapshot;
  if (!snap || typeof snap !== 'object') return null;
  if (snap.v !== 1) return null;
  if (snap.source !== 'cloud_ocr' && snap.source !== 'local_fallback') return null;
  if (
    typeof snap.invoiceNumber !== 'string' ||
    typeof snap.billDate !== 'string' ||
    typeof snap.sellerGstin !== 'string' ||
    typeof snap.subtotal !== 'number' ||
    !Number.isFinite(snap.subtotal) ||
    typeof snap.taxAmount !== 'number' ||
    !Number.isFinite(snap.taxAmount) ||
    typeof snap.grandTotal !== 'number' ||
    !Number.isFinite(snap.grandTotal)
  ) {
    return null;
  }
  return snap;
}

function matchesByFileOrInvoice(
  gt: AccuracyGroundTruthRow,
  candidateFileName: string,
  candidateInvoiceNumber: string
): boolean {
  const gtFile = (gt.fileName || '').trim().toLowerCase();
  const candFile = (candidateFileName || '').trim().toLowerCase();
  if (gtFile && candFile && candFile.includes(gtFile)) {
    return true;
  }
  const gtNormInv = normalizeInvoiceNoForRecon(gt.invoiceNumber);
  const candNormInv = normalizeInvoiceNoForRecon(candidateInvoiceNumber);
  if (gtNormInv && candNormInv && candNormInv === gtNormInv) {
    return true;
  }
  return false;
}

export function evaluateExtractionAccuracy(
  groundTruth: AccuracyGroundTruthRow[],
  extractedBills: NoSQLBillRecord[],
  mode: AccuracyComparisonMode = 'reviewed_master'
): AccuracyEvaluationResult {
  const rows: AccuracyComparisonRow[] = [];
  let invHits = 0;
  let dateHits = 0;
  let gstinHits = 0;
  let subHits = 0;
  let taxHits = 0;
  let totalHits = 0;
  let unavailableCount = 0;
  let unmatchedCount = 0;

  for (const gt of groundTruth) {
    const label = gt.fileName || gt.invoiceNumber;

    if (mode === 'original_ocr') {
      // Match against immutable raw OCR snapshots first so bills whose invoiceNumber
      // was manually corrected still match by original fileName or original invoiceNumber.
      const matchedSnapshotBill = extractedBills.find((b) => {
        const snap = getValidSnapshotFromBill(b);
        if (!snap) return false;
        return matchesByFileOrInvoice(gt, snap.fileName || b.fileName, snap.invoiceNumber);
      });

      if (matchedSnapshotBill) {
        const snap = getValidSnapshotFromBill(matchedSnapshotBill)!;
        const actualInv = snap.invoiceNumber;
        const actualDate = normalizeDateToYYYYMMDD(snap.billDate);
        const actualGstin = (snap.sellerGstin || '').trim().toUpperCase();
        const actualSub = snap.subtotal;
        const actualTax = snap.taxAmount;
        const actualTotal = snap.grandTotal;

        const invMatch =
          normalizeInvoiceNoForRecon(gt.invoiceNumber) === normalizeInvoiceNoForRecon(actualInv);
        const dateMatch = gt.billDate === actualDate;
        const gstinMatch = gt.sellerGstin.trim().toUpperCase() === actualGstin;
        const subMatch = Math.abs(gt.subtotal - actualSub) <= 1.0;
        const taxMatch = Math.abs(gt.taxAmount - actualTax) <= 1.0;
        const totalMatch = Math.abs(gt.grandTotal - actualTotal) <= 1.0;

        if (invMatch) invHits++;
        if (dateMatch) dateHits++;
        if (gstinMatch) gstinHits++;
        if (subMatch) subHits++;
        if (taxMatch) taxHits++;
        if (totalMatch) totalHits++;

        const hits = [invMatch, dateMatch, gstinMatch, subMatch, taxMatch, totalMatch].filter(
          Boolean
        ).length;

        rows.push({
          fileName: label,
          comparisonMode: 'original_ocr',
          matchedBillFound: true,
          snapshotAvailable: true,
          comparisonStatus: 'matched',
          snapshotSource: snap.source,
          snapshotCapturedAt: snap.capturedAt,
          fields: {
            invoiceNumber: { expected: gt.invoiceNumber, actual: actualInv, match: invMatch },
            billDate: { expected: gt.billDate, actual: actualDate, match: dateMatch },
            sellerGstin: { expected: gt.sellerGstin, actual: actualGstin, match: gstinMatch },
            subtotal: { expected: gt.subtotal, actual: actualSub, match: subMatch },
            taxAmount: { expected: gt.taxAmount, actual: actualTax, match: taxMatch },
            grandTotal: { expected: gt.grandTotal, actual: actualTotal, match: totalMatch },
          },
          rowScorePercent: Number(((hits / 6) * 100).toFixed(1)),
        });
        continue;
      }

      // Detect historical Master Sheet record that has no immutable raw OCR snapshot.
      // Never substitute edited Master Sheet values and call them original OCR.
      const historicalBillWithoutSnapshot = extractedBills.find((b) =>
        matchesByFileOrInvoice(gt, b.fileName, b.invoiceNumber)
      );

      if (historicalBillWithoutSnapshot) {
        unavailableCount++;
        rows.push({
          fileName: label,
          comparisonMode: 'original_ocr',
          matchedBillFound: true,
          snapshotAvailable: false,
          comparisonStatus: 'snapshot_unavailable',
          fields: {
            invoiceNumber: { expected: gt.invoiceNumber, actual: null, match: false },
            billDate: { expected: gt.billDate, actual: null, match: false },
            sellerGstin: { expected: gt.sellerGstin, actual: null, match: false },
            subtotal: { expected: gt.subtotal, actual: null, match: false },
            taxAmount: { expected: gt.taxAmount, actual: null, match: false },
            grandTotal: { expected: gt.grandTotal, actual: null, match: false },
          },
          rowScorePercent: null,
        });
        continue;
      }

      unmatchedCount++;
      rows.push({
        fileName: label,
        comparisonMode: 'original_ocr',
        matchedBillFound: false,
        snapshotAvailable: false,
        comparisonStatus: 'bill_not_found',
        fields: {
          invoiceNumber: { expected: gt.invoiceNumber, actual: null, match: false },
          billDate: { expected: gt.billDate, actual: null, match: false },
          sellerGstin: { expected: gt.sellerGstin, actual: null, match: false },
          subtotal: { expected: gt.subtotal, actual: null, match: false },
          taxAmount: { expected: gt.taxAmount, actual: null, match: false },
          grandTotal: { expected: gt.grandTotal, actual: null, match: false },
        },
        rowScorePercent: 0,
      });
      continue;
    }

    // 'reviewed_master' mode: compares against saved/reviewed Master Sheet values
    const matchedBill = extractedBills.find((b) =>
      matchesByFileOrInvoice(gt, b.fileName, b.invoiceNumber)
    );
    const hasSnapshot = matchedBill ? getValidSnapshotFromBill(matchedBill) !== null : false;
    const status: AccuracyComparisonStatus = matchedBill ? 'matched' : 'bill_not_found';

    if (!matchedBill) {
      unmatchedCount++;
      rows.push({
        fileName: label,
        comparisonMode: 'reviewed_master',
        matchedBillFound: false,
        snapshotAvailable: false,
        comparisonStatus: status,
        fields: {
          invoiceNumber: { expected: gt.invoiceNumber, actual: null, match: false },
          billDate: { expected: gt.billDate, actual: null, match: false },
          sellerGstin: { expected: gt.sellerGstin, actual: null, match: false },
          subtotal: { expected: gt.subtotal, actual: null, match: false },
          taxAmount: { expected: gt.taxAmount, actual: null, match: false },
          grandTotal: { expected: gt.grandTotal, actual: null, match: false },
        },
        rowScorePercent: 0,
      });
      continue;
    }

    const actualInv = matchedBill.invoiceNumber || '';
    const actualDate = normalizeDateToYYYYMMDD(matchedBill.billDate);
    const actualGstin = (matchedBill.sellerGstin || '').trim().toUpperCase();
    const actualSub = matchedBill.subtotal ?? 0;
    const actualTax = matchedBill.taxAmount ?? 0;
    const actualTotal = matchedBill.grandTotal ?? 0;

    const invMatch =
      normalizeInvoiceNoForRecon(gt.invoiceNumber) === normalizeInvoiceNoForRecon(actualInv);
    const dateMatch = gt.billDate === actualDate;
    const gstinMatch = gt.sellerGstin.trim().toUpperCase() === actualGstin;
    const subMatch = Math.abs(gt.subtotal - actualSub) <= 1.0;
    const taxMatch = Math.abs(gt.taxAmount - actualTax) <= 1.0;
    const totalMatch = Math.abs(gt.grandTotal - actualTotal) <= 1.0;

    if (invMatch) invHits++;
    if (dateMatch) dateHits++;
    if (gstinMatch) gstinHits++;
    if (subMatch) subHits++;
    if (taxMatch) taxHits++;
    if (totalMatch) totalHits++;

    const hits = [invMatch, dateMatch, gstinMatch, subMatch, taxMatch, totalMatch].filter(
      Boolean
    ).length;

    rows.push({
      fileName: label,
      comparisonMode: 'reviewed_master',
      matchedBillFound: true,
      snapshotAvailable: hasSnapshot,
      comparisonStatus: status,
      fields: {
        invoiceNumber: { expected: gt.invoiceNumber, actual: actualInv, match: invMatch },
        billDate: { expected: gt.billDate, actual: actualDate, match: dateMatch },
        sellerGstin: { expected: gt.sellerGstin, actual: actualGstin, match: gstinMatch },
        subtotal: { expected: gt.subtotal, actual: actualSub, match: subMatch },
        taxAmount: { expected: gt.taxAmount, actual: actualTax, match: taxMatch },
        grandTotal: { expected: gt.grandTotal, actual: actualTotal, match: totalMatch },
      },
      rowScorePercent: Number(((hits / 6) * 100).toFixed(1)),
    });
  }

  const totalGroundTruthRows = groundTruth.length;
  const evaluatedCount = totalGroundTruthRows - unavailableCount;

  const fieldAccuracy: AccuracyFieldScores =
    mode === 'original_ocr' && totalGroundTruthRows > 0 && evaluatedCount === 0
      ? {
          invoiceNumber: null,
          billDate: null,
          sellerGstin: null,
          subtotal: null,
          taxAmount: null,
          grandTotal: null,
          overall: null,
        }
      : (() => {
          const denom =
            mode === 'original_ocr'
              ? Math.max(1, evaluatedCount)
              : Math.max(1, totalGroundTruthRows);
          const pct = (hits: number) => Number(((hits / denom) * 100).toFixed(1));
          const overall = Number(
            (((invHits + dateHits + gstinHits + subHits + taxHits + totalHits) / (denom * 6)) * 100).toFixed(1)
          );
          return {
            invoiceNumber: totalGroundTruthRows === 0 ? 0 : pct(invHits),
            billDate: totalGroundTruthRows === 0 ? 0 : pct(dateHits),
            sellerGstin: totalGroundTruthRows === 0 ? 0 : pct(gstinHits),
            subtotal: totalGroundTruthRows === 0 ? 0 : pct(subHits),
            taxAmount: totalGroundTruthRows === 0 ? 0 : pct(taxHits),
            grandTotal: totalGroundTruthRows === 0 ? 0 : pct(totalHits),
            overall: totalGroundTruthRows === 0 ? 0 : overall,
          };
        })();

  return {
    mode,
    rows,
    fieldAccuracy,
    summary: {
      totalGroundTruthRows,
      evaluatedCount,
      unavailableCount,
      unmatchedCount,
    },
  };
}

function formatScoreForExport(val: number | null): number | string {
  return val === null ? 'N/A (no raw OCR snapshot)' : val;
}

function buildSummarySheetRows(report: AccuracyEvaluationResult, label: string) {
  return [
    { Metric: 'Comparison Mode', Value: label },
    { Metric: 'Total Ground-Truth Rows', Value: report.summary.totalGroundTruthRows },
    { Metric: 'Evaluated Rows (in denominator)', Value: report.summary.evaluatedCount },
    { Metric: 'Unavailable (no raw OCR snapshot)', Value: report.summary.unavailableCount },
    { Metric: 'Unmatched (bill not found)', Value: report.summary.unmatchedCount },
    { Metric: 'Invoice Number Accuracy (%)', Value: formatScoreForExport(report.fieldAccuracy.invoiceNumber) },
    { Metric: 'Invoice Date Accuracy (%)', Value: formatScoreForExport(report.fieldAccuracy.billDate) },
    { Metric: 'Seller GSTIN Accuracy (%)', Value: formatScoreForExport(report.fieldAccuracy.sellerGstin) },
    { Metric: 'Taxable Subtotal Accuracy (%)', Value: formatScoreForExport(report.fieldAccuracy.subtotal) },
    { Metric: 'Total GST / Tax Accuracy (%)', Value: formatScoreForExport(report.fieldAccuracy.taxAmount) },
    { Metric: 'Grand Total Accuracy (%)', Value: formatScoreForExport(report.fieldAccuracy.grandTotal) },
    { Metric: 'OVERALL FIELD ACCURACY (%)', Value: formatScoreForExport(report.fieldAccuracy.overall) },
  ];
}

function buildDetailSheetRows(rows: AccuracyComparisonRow[], actualColumnPrefix: string) {
  return rows.map((r) => {
    const isUnavailable = r.comparisonStatus === 'snapshot_unavailable';
    const isNotFound = r.comparisonStatus === 'bill_not_found';
    const statusLabel = isUnavailable
      ? 'Unavailable (no raw OCR snapshot)'
      : isNotFound
      ? 'Bill Not Found'
      : 'Evaluated';
    const formatActual = (v: string | number | null): string | number => {
      if (isUnavailable) return 'Unavailable (no raw OCR snapshot)';
      if (isNotFound || v === null) return 'N/A';
      return v;
    };
    const formatMatch = (m: boolean): string => {
      if (isUnavailable) return 'UNAVAILABLE';
      return m ? 'PASS' : 'FAIL';
    };

    return {
      'File / Bill': r.fileName,
      'Comparison Status': statusLabel,
      'Bill Matched': r.matchedBillFound ? 'YES' : 'NO',
      'Snapshot Available': r.snapshotAvailable ? 'YES' : 'NO',
      ...(r.comparisonMode === 'original_ocr'
        ? {
            'Snapshot Source': r.snapshotSource || (isUnavailable ? 'Unavailable' : 'N/A'),
          }
        : {}),
      'Expected Inv No': r.fields.invoiceNumber.expected,
      [`${actualColumnPrefix} Inv No`]: formatActual(r.fields.invoiceNumber.actual),
      'Inv No Match': formatMatch(r.fields.invoiceNumber.match),
      'Expected Date': r.fields.billDate.expected,
      [`${actualColumnPrefix} Date`]: formatActual(r.fields.billDate.actual),
      'Date Match': formatMatch(r.fields.billDate.match),
      'Expected GSTIN': r.fields.sellerGstin.expected,
      [`${actualColumnPrefix} GSTIN`]: formatActual(r.fields.sellerGstin.actual),
      'GSTIN Match': formatMatch(r.fields.sellerGstin.match),
      'Expected Taxable': r.fields.subtotal.expected,
      [`${actualColumnPrefix} Taxable`]: formatActual(r.fields.subtotal.actual),
      'Taxable Match': formatMatch(r.fields.subtotal.match),
      'Expected Tax': r.fields.taxAmount.expected,
      [`${actualColumnPrefix} Tax`]: formatActual(r.fields.taxAmount.actual),
      'Tax Match': formatMatch(r.fields.taxAmount.match),
      'Expected Total': r.fields.grandTotal.expected,
      [`${actualColumnPrefix} Total`]: formatActual(r.fields.grandTotal.actual),
      'Total Match': formatMatch(r.fields.grandTotal.match),
      'Row Score (%)': isUnavailable || r.rowScorePercent === null ? 'N/A' : r.rowScorePercent,
    };
  });
}

export function buildAccuracyReportWorkbook(params: {
  originalOcrReport: AccuracyEvaluationResult;
  reviewedMasterReport: AccuracyEvaluationResult;
}): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      buildSummarySheetRows(
        params.originalOcrReport,
        'Original OCR Snapshot (Pre-Edit Extraction)'
      )
    ),
    'Original_OCR_Summary'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      buildDetailSheetRows(params.originalOcrReport.rows, 'Original OCR')
    ),
    'Original_OCR_Results'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      buildSummarySheetRows(
        params.reviewedMasterReport,
        'Saved / Reviewed Master Sheet (Post-Edit)'
      )
    ),
    'Reviewed_Master_Summary'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      buildDetailSheetRows(params.reviewedMasterReport.rows, 'Master Sheet')
    ),
    'Reviewed_Master_Results'
  );
  return wb;
}

export function exportAccuracyReportToExcel(
  comparisonRowsOrReports:
    | AccuracyComparisonRow[]
    | {
        originalOcrReport: AccuracyEvaluationResult;
        reviewedMasterReport: AccuracyEvaluationResult;
      },
  fieldAccuracyOrFilename?: AccuracyFieldScores | string,
  filename = `CASaarthiAI_Accuracy_Test_Report_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  if (!Array.isArray(comparisonRowsOrReports)) {
    const outName =
      typeof fieldAccuracyOrFilename === 'string' ? fieldAccuracyOrFilename : filename;
    const wb = buildAccuracyReportWorkbook(comparisonRowsOrReports);
    XLSX.writeFile(wb, outName);
    return;
  }

  const fieldAccuracy = (fieldAccuracyOrFilename && typeof fieldAccuracyOrFilename === 'object'
    ? fieldAccuracyOrFilename
    : {
        invoiceNumber: 0,
        billDate: 0,
        sellerGstin: 0,
        subtotal: 0,
        taxAmount: 0,
        grandTotal: 0,
        overall: 0,
      }) as AccuracyFieldScores;

  const wb = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.json_to_sheet([
    { Field: 'Invoice Number', 'Accuracy (%)': formatScoreForExport(fieldAccuracy.invoiceNumber) },
    { Field: 'Invoice Date', 'Accuracy (%)': formatScoreForExport(fieldAccuracy.billDate) },
    { Field: 'Seller GSTIN', 'Accuracy (%)': formatScoreForExport(fieldAccuracy.sellerGstin) },
    { Field: 'Taxable Subtotal', 'Accuracy (%)': formatScoreForExport(fieldAccuracy.subtotal) },
    { Field: 'Total GST / Tax', 'Accuracy (%)': formatScoreForExport(fieldAccuracy.taxAmount) },
    { Field: 'Grand Total', 'Accuracy (%)': formatScoreForExport(fieldAccuracy.grandTotal) },
    { Field: 'OVERALL FIELD ACCURACY', 'Accuracy (%)': formatScoreForExport(fieldAccuracy.overall) },
  ]);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Accuracy_Summary');

  const detailSheet = XLSX.utils.json_to_sheet(
    buildDetailSheetRows(comparisonRowsOrReports, 'Extracted')
  );
  XLSX.utils.book_append_sheet(wb, detailSheet, 'Invoice_Level_Results');
  XLSX.writeFile(wb, filename);
}

