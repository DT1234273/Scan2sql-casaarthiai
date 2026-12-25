export const SITE_DOMAIN = 'https://www.casaarthiai.in';
export const BRAND_NAME = 'CA Saarthi AI';
export const DEFAULT_OG_IMAGE = `${SITE_DOMAIN}/og-default.png`;
export const DEFAULT_OG_IMAGE_ALT =
  'CA Saarthi AI — GST Invoice OCR, TallyPrime XML Export & GSTR-2B Reconciliation for Indian CA Firms';

export const BRAND_ALTERNATE_NAMES = ['CA Sarthi', 'CA Sarthi AI', 'CA Saarthi'] as const;

export const DEFAULT_CA_AUTHOR = {
  name: 'CA Saarthi AI Editorial Team',
  credentials: 'GST & Accounting Workflow Documentation Team',
  bio: 'Maintained by the CA Saarthi AI product and tax-automation engineering team for Indian CA practices.',
  url: `${SITE_DOMAIN}/about`,
};

export interface RelatedWorkflowLink {
  href: string;
  label: string;
}

const DEFAULT_RELATED_WORKFLOW_LINKS: RelatedWorkflowLink[] = [
  { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
  { href: '/gstr-2b-reconciliation-excel', label: 'GSTR-2B Reconciliation in Excel Tool' },
  { href: '/gst-invoice-to-tally', label: 'GST Invoice to TallyPrime XML' },
];

const ARTICLE_RELATED_WORKFLOW_LINKS: Record<string, RelatedWorkflowLink[]> = {
  'gstr-2b-reconciliation-in-excel-step-by-step': [
    { href: '/gstr-2b-reconciliation-excel', label: 'GSTR-2B Reconciliation in Excel Tool' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
    {
      href: '/blog/how-to-find-duplicate-purchase-invoices-before-filing-gst',
      label: 'Find Duplicate Purchase Invoices Before GST',
    },
  ],
  'how-to-import-purchase-invoices-into-tallyprime-from-pdf': [
    { href: '/gst-invoice-to-tally', label: 'GST Invoice to TallyPrime XML' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
    { href: '/gstr-2b-reconciliation-excel', label: 'GSTR-2B Reconciliation in Excel Tool' },
  ],
  'ocr-for-gst-invoices-complete-guide': [
    { href: '/document-scanning-software', label: 'Document Scanning Software for CA Firms' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
    { href: '/invoice-ocr-for-ca', label: 'Invoice OCR for CA Firms' },
  ],
  'convert-purchase-bills-to-excel-accounting': [
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
    { href: '/gstr-2b-reconciliation-excel', label: 'GSTR-2B Reconciliation in Excel Tool' },
    { href: '/gst-invoice-to-tally', label: 'GST Invoice to TallyPrime XML' },
  ],
  'how-to-find-duplicate-purchase-invoices-before-filing-gst': [
    { href: '/gstr-2b-reconciliation-excel', label: 'GSTR-2B Reconciliation in Excel Tool' },
    { href: '/gst-invoice-to-tally', label: 'GST Invoice to TallyPrime XML' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
  ],
  'automate-invoice-data-entry-ca-firms': [
    { href: '/invoice-ocr-for-ca', label: 'Invoice OCR for CA Firms' },
    { href: '/bulk-invoice-processing-for-ca', label: 'Bulk Invoice Processing for CA Firms' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
  ],
  'common-errors-manual-invoice-entry': [
    { href: '/invoice-ocr-for-ca', label: 'Invoice OCR for CA Firms' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
    { href: '/gst-invoice-to-tally', label: 'GST Invoice to TallyPrime XML' },
  ],
  'digital-document-workflow-chartered-accountants': [
    { href: '/document-scanning-software', label: 'Document Scanning Software for CA Firms' },
    { href: '/bulk-invoice-processing-for-ca', label: 'Bulk Invoice Processing for CA Firms' },
    { href: '/invoice-ocr-for-ca', label: 'Invoice OCR for CA Firms' },
  ],
  'gst-invoice-fields-checklist-verification': [
    { href: '/gst-invoice-data-extraction', label: 'GST Invoice Data Extraction' },
    { href: '/invoice-ocr-for-ca', label: 'Invoice OCR for CA Firms' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
  ],
  'ai-document-processing-for-tax-consultants': [
    { href: '/invoice-automation-for-accountants', label: 'Invoice Automation for Accountants' },
    { href: '/pdf-invoice-to-excel', label: 'PDF Invoice to Excel (.XLSX) Converter' },
    { href: '/gstr-2b-reconciliation-excel', label: 'GSTR-2B Reconciliation in Excel Tool' },
  ],
  'organize-client-bills-monthly-gst-compliance': [
    { href: '/bulk-invoice-processing-for-ca', label: 'Bulk Invoice Processing for CA Firms' },
    { href: '/document-scanning-software', label: 'Document Scanning Software for CA Firms' },
    { href: '/gstr-2b-reconciliation-excel', label: 'GSTR-2B Reconciliation in Excel Tool' },
  ],
};

export function getRelatedWorkflowLinks(slug: string): RelatedWorkflowLink[] {
  return ARTICLE_RELATED_WORKFLOW_LINKS[slug] ?? DEFAULT_RELATED_WORKFLOW_LINKS;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface ResourceArticleSpec {
  slug: string;
  path: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  category: string;
  readTime: string;
  publishedDate: string;
  modifiedDate?: string;
  summary: string;
  keyTakeaways: string[];
  sections: Array<{
    heading: string;
    paragraphs: string[];
    checklist?: string[];
    externalSources?: Array<{
      label: string;
      url: string;
      sourceName?: string;
    }>;
  }>;
  faqs: FaqItem[];
}

export const RESOURCE_ARTICLES: ResourceArticleSpec[] = [
  {
    slug: 'how-to-import-purchase-invoices-into-tallyprime-from-pdf',
    path: '/blog/how-to-import-purchase-invoices-into-tallyprime-from-pdf',
    title: 'How to Import Purchase Invoices into TallyPrime from PDF (XML Guide)',
    metaTitle: 'Import PDF Invoices to TallyPrime (XML) | CA Saarthi AI',
    metaDescription:
      'Convert PDF purchase bills into downloadable TallyPrime XML vouchers (Alt + O > Import > Vouchers). GST mapping, duplicate checks & Day Book review.',
    category: 'TallyPrime Automation',
    readTime: '9 min read',
    publishedDate: '2026-11-02',
    modifiedDate: '2026-12-03',
    summary:
      'Learn how to extract structured GST data from PDF purchase invoices, validate 15-character GSTINs and tax splits, understand downloadable XML vs. local Tally connectors, and import vouchers cleanly into TallyPrime using Alt + O > Import > Vouchers.',
    keyTakeaways: [
      'TallyPrime natively imports vouchers wrapped in the standard ENVELOPE > IMPORTDATA > Vouchers XML schema via Alt + O (Import) > Vouchers.',
      'CA Saarthi AI generates downloadable TallyPrime XML files in the browser after a Pre-Export Validation check—it does not require installing a background Windows connector on Tally port 9000.',
      'Map your exact Purchase, Input CGST, Input SGST, Input IGST, Freight/Other Charges, and Round-Off ledger names per client workspace before generating XML.',
      'Enable optional automatic party ledger creation so new suppliers under Sundry Creditors (with PARTYGSTIN and LEDSTATENAME) are created in the same XML import pass.',
    ],
    sections: [
      {
        heading: '1. Why Typing PDF Purchase Bills into TallyPrime Takes Too Long',
        paragraphs: [
          'For Indian Chartered Accountants and bookkeeping teams, recording purchase vouchers (F9) in TallyPrime is a monthly bottleneck. Clients send invoices as digital ERP PDFs, scanned multi-page PDF statements (up to 10 pages per file), or mobile camera photos. Entering each bill manually requires checking whether the supplier ledger exists under Sundry Creditors, verifying the 15-character GSTIN and Mod-36 checksum, typing the supplier invoice number and date in the Supplier Invoice No / Reference fields, and splitting taxable values across CGST, SGST, IGST, Cess, and Round-Off ledgers.',
          'When a single typo occurs in a ledger name, GSTIN, or tax calculation, either TallyPrime rejects the entry during import or your GSTR-3B working papers drift out of sync with GSTR-2B.',
        ],
      },
      {
        heading: '2. Downloadable TallyPrime XML vs. Direct Local Tally Connector Sync',
        paragraphs: [
          'Accounting tools integrate with TallyPrime in one of two ways: (a) a background desktop connector utility that talks directly to a running Tally instance over HTTP ODBC/XML port 9000, or (b) generating a standards-compliant Tally XML voucher file that the accountant imports via TallyPrime’s built-in Alt + O > Import > Vouchers menu.',
          'CA Saarthi AI uses the downloadable XML file workflow (`generateTallyPrimeXml`). For CA firms managing multiple client companies, this provides an explicit human audit boundary: your review team inspects the Pre-Export Validation screen, downloads the `.xml` file (`CASaarthiAI_TallyPrime_Vouchers_YYYY-MM-DD.xml`), opens the target client company in TallyPrime, and imports the verified batch without exposing local Tally ports or allowing unreviewed background pushes into client books.',
        ],
      },
      {
        heading: '3. Inside TallyPrime’s XML Voucher Import Structure & Sign Conventions',
        paragraphs: [
          'A valid TallyPrime voucher import file uses `<ENVELOPE>` containing `<HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>` and `<BODY><IMPORTDATA>`. Inside `<REQUESTDESC>`, `<REPORTNAME>Vouchers</REPORTNAME>` and `<STATICVARIABLES><SVCURRENTCOMPANY>` tell TallyPrime which open company receives the vouchers.',
          'Each bill is emitted inside `<TALLYMESSAGE xmlns:UDF="TallyUDF">` as `<VOUCHER VCHTYPE="Purchase" ACTION="Create" OBJVIEW="Accounting Voucher View">` (or `VCHTYPE="Credit Note"` / `"Debit Note"` when detected) in accounting voucher mode (`<ISINVOICE>No</ISINVOICE>`). Dates (`<DATE>`, `<EFFECTIVEDATE>`, `<REFERENCEDATE>`) are formatted strictly as `YYYYMMDD`.',
          'Crucially, Tally XML enforces strict `ISDEEMEDPOSITIVE` and sign conventions so every voucher balances to zero: on a regular Purchase voucher, the Party Credit entry uses `<ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>` with a positive amount (`11800.00`) and a `<BILLALLOCATIONS.LIST>` New Ref node for bill-wise tracking, whereas the Purchase Account, Input CGST, Input SGST, Input IGST, Input GST Cess, and Freight & Other Charges Debit entries use `<ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>` with negative amounts (`-10000.00`, `-900.00`, `-900.00`). On a Credit Note reversal, CA Saarthi AI automatically flips the signs (`partyIsDebit = true`, `taxIsDebit = false`) so the Credit Note balances in TallyPrime.',
        ],
        checklist: [
          'Ensure dates are formatted strictly as YYYYMMDD (e.g. 20261115 for 15-Nov-2026).',
          'Escape XML special characters (&amp;, &lt;, &gt;, &quot;, &apos;) in supplier names such as "M/s Shah & Sons".',
          'Include an automatic Round-Off ledger entry whenever Net Taxable + GST + Cess + Other Charges differs from Grand Total by ₹0.01 or more.',
          'Keep `<SVCURRENTCOMPANY>` aligned with the exact company name open in TallyPrime.',
        ],
      },
      {
        heading: '4. Step-by-Step PDF-to-TallyPrime Workflow in CA Saarthi AI',
        paragraphs: [
          'Step 1 — Select Client Workspace & Upload PDFs: Choose your client profile in the header, then drop single or batch PDF invoices (up to 10 pages per PDF, 20 MB max upload size) into the Scanner or Batch Queue.',
          'Step 2 — Side-by-Side GST & Line-Item Review: Verify the extracted Seller GSTIN (checked against 37 state codes and Mod-36 checksum), invoice number, date, line items, and tax math. If a PDF contains multiple distinct invoices, an unresolved e-invoice QR/OCR mismatch, or an ambiguous page boundary, CA Saarthi AI blocks persistence until reviewed so combined or mismatched records never enter your Tally export.',
          'Step 3 — Configure Tally Ledger Mapping: In the Merged Excel Sheet tab, click "Export to Tally (XML)" and open the Tally Settings tab. Confirm your Tally Company Name, Purchase Ledger (`Purchase Account`), CGST (`Input CGST`), SGST (`Input SGST`), IGST (`Input IGST`), and Round-Off (`Round Off`) ledger names, and keep "Auto-create missing Supplier Party Ledgers under Sundry Creditors" checked if new vendors appear in the batch.',
          'Step 4 — Run Pre-Export Validation & Import in TallyPrime: The Pre-Export Validation gate checks every bill for missing invoice numbers, unrecognized dates, invalid Seller GSTINs, Grand Total <= 0 (for non-Credit Notes), tax math variance > ₹2.00, or unapproved status when "Only Approved bills" is enabled. Fix or skip any blocked bills, download the `.xml` file, open TallyPrime, press Alt + O (Import) > Vouchers, and select the downloaded XML file.',
        ],
      },
      {
        heading: '5. Duplicate-Import Handling, Day Book Verification & Known Limitations',
        paragraphs: [
          'Before importing into a live client company, always take a TallyPrime company backup (Alt + Y > Backup) or test the XML file in a copy of the company first. Keep these duplicate-import checks and post-import verification steps in your team SOP:',
        ],
        checklist: [
          'Accounting Voucher View vs. Item Invoice View: Generated XML posts ledger-level accounting vouchers (`<ISINVOICE>No</ISINVOICE>`) with item descriptions summarized in `<NARRATION>`, rather than creating stock item masters in Tally inventory.',
          'Ledger Name Matching: If "Auto-create missing Supplier Party Ledgers" is turned off, every supplier name and tax ledger in the XML must already exist in TallyPrime with the exact spelling.',
          'Prevent Duplicate Voucher Imports: Re-importing the same XML file creates duplicate vouchers in TallyPrime unless controlled. Use TallyPrime’s import duplicate check option ("Ignore duplicates" where applicable for master/voucher matching) and maintain a clear import cutoff log per client batch—never import the same dated `.xml` batch twice into the same company.',
          'Check Supplier Invoice Number Duplicates: In TallyPrime, configure the Purchase voucher type to warn or prevent duplicate Supplier Invoice Numbers if your workflow supports it, and clear any duplicate warnings in CA Saarthi AI’s Pre-Export Validation gate before downloading XML.',
          'Post-Import Day Book Verification: Immediately after importing, press Alt + G (Go To) > Day Book (or Gateway of Tally > Display More Reports > Day Book), press Alt + F2 to filter the batch period, and press F4 (Voucher Type) > Purchase (or Credit Note / Debit Note). Confirm the voucher count, supplier party ledger, Supplier Invoice No., taxable value, CGST/SGST/IGST/Cess amounts, and net grand total match your CA Saarthi AI export summary before closing the review.',
          'Spot-Check Purchase Register & GSTR-2B Alignment: Open a few sample vouchers from Day Book (Enter) to inspect bill-wise New Ref allocations and GST ledger splits, then export or keep the same purchase batch ready for monthly GSTR-2B reconciliation.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What happens if a supplier name has an ampersand (&) like "A & B Traders"?',
        answer:
          'CA Saarthi AI automatically escapes all XML special characters (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`) so TallyPrime parses the XML without syntax errors.',
      },
      {
        question: 'Does CA Saarthi AI connect directly to TallyPrime over port 9000 or generate an XML file?',
        answer:
          'CA Saarthi AI generates a downloadable TallyPrime XML file after running a pre-export validation check. You import that file directly into TallyPrime using Alt + O > Import > Vouchers.',
      },
      {
        question: 'How does the XML handle Credit Notes and GST Compensation Cess?',
        answer:
          'Credit Notes automatically emit VCHTYPE="Credit Note" with reversed Debit/Credit signs (`ISDEEMEDPOSITIVE`), and bills containing line-item Cess include an "Input GST Cess" ledger entry under Duties & Taxes.',
      },
    ],
  },
  {
    slug: 'gstr-2b-reconciliation-in-excel-step-by-step',
    path: '/blog/gstr-2b-reconciliation-in-excel-step-by-step',
    title: 'GSTR-2B Reconciliation in Excel: Step-by-Step 2B vs Books Guide for CA Firms',
    metaTitle: 'GSTR-2B Reconciliation in Excel Guide | CA Saarthi AI',
    metaDescription:
      'Step-by-step GSTR-2B vs purchase books reconciliation in Excel. Copy normalization & XLOOKUP formulas, handle B2B/B2BA/CDNR sheets, and export 7-sheet .xlsx.',
    category: 'GST Reconciliation',
    readTime: '10 min read',
    publishedDate: '2026-11-03',
    modifiedDate: '2026-12-03',
    summary:
      'A practical guide for Indian Chartered Accountants and GST practitioners on reconciling GSTR-2B vs purchase books in Excel, understanding why raw VLOOKUP formulas fail on supplier invoice numbers, resolving 6 mismatch categories, and exporting a 7-sheet Excel working paper.',
    keyTakeaways: [
      'Normalize invoice numbers by stripping spaces, slashes, hyphens, and leading zeros before comparing Purchase Books vs. GSTR-2B.',
      'Use a configurable rupee rounding tolerance (default ₹1.00) so minor paise differences do not hide genuine matches.',
      'Separate discrepancies into 6 actionable statuses: Matched, Amount Mismatch, Date Mismatch, Invoice Number Mismatch (Probable), In Books but Not in GSTR-2B, and In GSTR-2B but Not in Books.',
      'Download a structured 7-sheet `.xlsx` working paper (`Summary`, `Matched`, `Amount_Mismatch`, `Date_Mismatch`, `Inv_No_Mismatch`, `In_Books_Not_2B`, `In_2B_Not_Books`) with exact 19-column side-by-side variance rows.',
    ],
    sections: [
      {
        heading: '1. Why GSTR-2B vs. Purchase Books Reconciliation Is Essential Before Filing GSTR-3B',
        paragraphs: [
          'Under Section 16(2)(aa) of the CGST Act read with Rule 36(4) of the CGST Rules, Input Tax Credit (ITC) can only be availed when the supplier has furnished the invoice or debit note in their GSTR-1 / IFF and the details have been communicated to the recipient in Form GSTR-2B.',
          'On the GST Portal, an automated return-compliance intimation in Form GST DRC-01C is generated when the ITC claimed in Form GSTR-3B / 3BQ exceeds the ITC available in Form GSTR-2B beyond the prescribed threshold. When DRC-01C is issued, the taxpayer must file a response in Part B explaining the difference or paying the excess ITC via DRC-03; as documented by the GST Portal, failure to file Part B of DRC-01C restricts filing of subsequent GSTR-1 / IFF returns. Reconciling GSTR-2B with your purchase books every month prevents accidental excess ITC claims while ensuring eligible supplier invoices present in GSTR-2B are not missed in your books.',
        ],
        externalSources: [
          {
            label: 'GST Portal Manual: Return Compliance — ITC Mismatch (DRC-01C)',
            url: 'https://tutorial.gst.gov.in/userguide/returns/Manual_Return_Compliance_ITC.htm',
            sourceName: 'Official GST Portal (tutorial.gst.gov.in)',
          },
          {
            label: 'GST Portal Advisory & FAQs on Form GSTR-2B Auto-Drafted ITC Statement',
            url: 'https://tutorial.gst.gov.in/userguide/returns/index.htm',
            sourceName: 'Goods and Services Tax Portal (gst.gov.in)',
          },
        ],
      },
      {
        heading: '2. Difference Between GSTR-2B, Purchase Register, and Books of Account',
        paragraphs: [
          'Before starting reconciliation in Excel, article assistants and client accountants should distinguish the three records involved in monthly GST working papers:',
        ],
        checklist: [
          'Form GSTR-2B (Portal Statement): A static, month-wise auto-drafted ITC statement generated by the GST Portal (typically on the 14th of the following month) from your suppliers’ filed GSTR-1, IFF, GSTR-5, and GSTR-6 returns. It indicates whether ITC is Available (YES/NO) and whether Reverse Charge applies.',
          'Purchase Register (Invoice-Wise Working Sheet): The structured invoice-by-invoice schedule of B2B purchase bills and credit notes for the tax period—containing Supplier GSTIN, Invoice No, Invoice Date, Taxable Value, IGST, CGST, SGST, and Total Invoice Value. In CA Saarthi AI, you can build this register by scanning PDF/image bills via OCR or by importing an existing Excel register.',
          'Books of Account (TallyPrime / ERP Ledgers): The double-entry accounting ledgers (Purchase Accounts, Input CGST/SGST/IGST, and Sundry Creditors) where vouchers are posted. An invoice may exist in physical folders or GSTR-2B without yet being booked in Tally, or it may be booked in Tally under a slightly different voucher date or truncated reference number.',
        ],
      },
      {
        heading: '3. Why Standard Excel VLOOKUP and XLOOKUP Formulas Break on GSTR-2B Data',
        paragraphs: [
          'When CA teams run a simple exact-match `VLOOKUP` or `XLOOKUP` on `Supplier GSTIN + Invoice Number` in Excel, a large share of genuinely matching invoices fail to match because suppliers format invoice numbers differently when filing GSTR-1 than what appears on the printed PDF bill:',
          'For example, a printed tax invoice may show `INV/2026-27/00458`, whereas the supplier’s accountant uploaded `458` or `INV-26-27-458` in GSTR-1. Similarly, ₹0.40 rounding differences between line-item tax sums and portal totals cause rigid spreadsheet equality checks to mark valid bills as mismatched.',
        ],
        checklist: [
          'Pass 1 — Exact GSTIN + Normalized Invoice Number: Convert both Books and GSTR-2B invoice numbers to uppercase and strip spaces, slashes (/), hyphens (-), and leading zeros (`normalizeInvoiceNoForRecon`), then compare Taxable Value, Total GST, and Invoice Value within a configurable rupee tolerance (default ₹1.00).',
          'Pass 2 — Fuzzy Fallback on Supplier GSTIN + Amount + Date: For remaining unmatched rows from the same 15-character Supplier GSTIN, check whether Taxable Value or Grand Total matches within tolerance (`max(tolerance, ₹2.00)`) on the same normalized date (`YYYY-MM-DD`) to catch probable invoice-number typos (`INVOICE_NO_MISMATCH`).',
          'Pass 3 — Unmatched Bucket Segregation: Classify remaining unmatched book bills as `IN_BOOKS_NOT_2B` (ITC at risk—follow up with vendor) and remaining unmatched portal records as `IN_2B_NOT_BOOKS` (verify if bill is unbooked or belongs to another branch/period).',
        ],
      },
      {
        heading: '4. Copy-Pasteable Excel Formulas for GSTR-2B vs. Books Reconciliation',
        paragraphs: [
          'If you are building a manual reconciliation sheet in Microsoft Excel before running automated checks, lay out both your `PurchaseRegister` sheet and your `GSTR2B` sheet with identical columns (row 2 as the first data row): `A` = Supplier GSTIN, `B` = Invoice Number, `C` = Invoice Date, and `D` = Total GST (used here as a simplified tax-only example). Use identical normalization and composite-key formulas in columns `E`, `F`, and `G` on **both** sheets so every supplier key aligns safely and blank rows never collide.',
          'Important scope note: the lookup and tolerance formulas in columns `H`–`J` below compare **Total GST only** as a simplified spreadsheet example and do **not** perform a complete GSTR-2B reconciliation on their own. By contrast, CA Saarthi AI’s Pass 1 engine (`reconcileBooksWithGstr2b`) checks **all three amounts**—Taxable Value, Total GST, and Invoice Value—against your configurable tolerance (default `±₹1.00`), checks Invoice Date differences (`DATE_MISMATCH`), and then runs Pass 2 fuzzy fallback (`max(tolerance, ₹2.00)`) on Taxable Value or Grand Total with matching/blank dates.',
        ],
        checklist: [
          'Optional Helper Column `E` — Strip Separators & Uppercase (matches `normalizeInvoiceNoForRecon` regex `[\\s/\\\\\\-_.,#]+`, plus `CLEAN` & `CHAR(160)` for non-breaking spaces; put on BOTH sheets): `=IF(TRIM(B2)="","",UPPER(TRIM(CLEAN(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(B2,"/",""),"\\",""),"-",""),"_",""),".",""),",",""),"#","")," ",""),CHAR(160),"")))))`',
          'Helper Column `F` — Strip Leading Zeros Safely (no `VALUE()`, works on blank, numeric, all-zero, and alphanumeric strings in Excel 2016–365 & Google Sheets without Ctrl+Shift+Enter; put on BOTH sheets): `=IF(E2="","",IFERROR(MID(E2,MATCH(TRUE,INDEX(MID(E2,ROW(INDIRECT("1:"&LEN(E2))),1)<>"0",0),0),LEN(E2)),""))` — this mirrors `.replace(/^0+/, "")` exactly (`00458` → `458`, `00INV/01` → `INV01`, `INV/00458` → `INV00458`, `000` → blank `""`, blank → blank `""`). Note: Excel automatically drops leading zeros if an invoice number is entered as a plain numeric cell; format column `B` as Text if you need raw leading zeros preserved visually.',
          'Composite Key Column `G` — GSTIN + Normalized Invoice Number (put on BOTH `PurchaseRegister` and `GSTR2B`; returns blank `""` if either GSTIN or normalized invoice number is blank so blank rows never create `"|"` keys or falsely match): `=IF(OR(TRIM(A2)="",F2=""),"",UPPER(TRIM(A2))&"|"&F2)`',
          'Lookup 2B Tax Amount Column `H` — Excel 365 / Excel 2021 (`XLOOKUP`, returns blank `""` for blank rows): `=IF(G2="","",IFERROR(XLOOKUP(G2,GSTR2B!$G$2:$G$5000,GSTR2B!$D$2:$D$5000,"Not in 2B"),"Check"))`',
          'Lookup 2B Tax Amount Column `H` — Classic Excel 2016 / 2019 (`INDEX/MATCH` alternative using the exact same `G` composite key): `=IF(G2="","",IFERROR(INDEX(GSTR2B!$D$2:$D$5000,MATCH(G2,GSTR2B!$G$2:$G$5000,0)),"Not in 2B"))`',
          'Simplified Tax Difference Column `I` (Tax diff only — verify Taxable Value and Invoice Value separately when reconciling manually): `=IF(AND(G2<>"",ISNUMBER(H2)),D2-H2,"")`',
          'Simplified `±₹1.00` Rounding Tolerance Status Column `J` (blank rows return `""` and are never marked matched): `=IF(G2="","",IF(NOT(ISNUMBER(H2)),"In Books Not 2B",IF(ABS(D2-H2)<=1,"Matched (Within Rs 1)","Amount Mismatch")))` — replace `1` with your firm’s chosen rupee tolerance. Remember to check Taxable Value, Invoice Value, and Invoice Date separately in manual Excel sheets; CA Saarthi AI automates all three amount checks plus Pass 2 fuzzy fallback (`max(tolerance, ₹2.00)` on the same normalized date).',
        ],
      },
      {
        heading: '5. Handling B2B, B2BA, and CDNR Sheets in Your Portal GSTR-2B Download',
        paragraphs: [
          'The official GST portal GSTR-2B Excel workbook separates supplier entries into distinct worksheets. Review each section carefully before finalizing GSTR-3B Table 4 figures—and note that CA Saarthi AI’s automated GSTR-2B parser matches the regular `B2B` (`docdata.b2b`) supplier invoice section, so `B2BA`, `CDNR`, and `ISD` entries require separate manual review in your Excel working paper.',
        ],
        checklist: [
          'B2B (Regular Invoices): Primary schedule of supplier tax invoices and debit notes. Match this tab against your Purchase Register using the GSTIN + normalized invoice number composite key above.',
          'B2BA (Amended B2B Invoices): Revisions filed by suppliers for prior-period invoices. Cross-reference each amended row against its original invoice reference so you adjust the earlier entry rather than double-counting both the original and amended invoice values.',
          'CDNR (Credit and Debit Notes): Keep sign conventions consistent—credit notes reduce eligible ITC and should be treated as negative values (or reconciled in a dedicated CDNR tab), whereas debit notes increase ITC. Do not mix unsigned credit note totals into positive purchase invoice sums.',
        ],
      },
      {
        heading: '6. Common GSTR-2B vs. Books Mismatch Cases & Practical CA Resolution',
        paragraphs: [
          'Every reconciliation row in CA Saarthi AI falls into one of 6 deterministic status buckets, each requiring a specific accounting or compliance action before filing GSTR-3B:',
        ],
        checklist: [
          '1. Matched (`MATCHED`): Supplier GSTIN, normalized Invoice Number, Invoice Date, Taxable Value, and GST match within your rupee tolerance. Action: Claim eligible ITC in GSTR-3B Table 4(A)(5).',
          '2. Amount Mismatch (`AMOUNT_MISMATCH`): GSTIN and Invoice Number match, but Taxable Value, GST, or Grand Total differs by more than the configured tolerance (e.g., supplier uploaded pre-discount value or omitted a credit adjustment). Action: Claim only the lower/verified eligible amount, record an Audit Note, and ask the supplier to issue an amendment or credit/debit note.',
          '3. Date Mismatch (`DATE_MISMATCH`): GSTIN, Invoice Number, and amounts match within tolerance, but the Books date differs from the portal GSTR-2B invoice date (often due to booking the goods-receipt date instead of the printed invoice date). Action: Update the voucher reference date in your books and mark as verified.',
          '4. Invoice Number Mismatch — Probable (`INVOICE_NO_MISMATCH`): Same Supplier GSTIN, same date, and matching invoice amount within tolerance, but the invoice number string differs (e.g., `BILL-104` vs `26-27/104`). Action: Inspect side-by-side in the working sheet and click "Force Match" with a CA audit note once confirmed.',
          '5. In Books but Not in GSTR-2B (`IN_BOOKS_NOT_2B`): Purchase bill is recorded in your books, but the supplier has not filed GSTR-1/IFF or filed after the 2B cutoff date. Action: Treat as ITC at Risk—defer claiming ITC until it reflects in a subsequent GSTR-2B statement and follow up with the supplier.',
          '6. In GSTR-2B but Not in Books (`IN_2B_NOT_BOOKS`): Invoice appears in the client’s GSTR-2B portal download, but no corresponding bill exists in the purchase register. Action: Check with the client for missing physical/email bills; if genuine business purchase and goods/services were received, book the voucher via PDF OCR before claiming ITC.',
        ],
      },
      {
        heading: '7. Inside the 7-Sheet GSTR-2B Reconciliation Excel Workbook (.XLSX)',
        paragraphs: [
          'In the CA Saarthi AI workspace, open the "GSTR-2B Reconciliation (JSON / Excel)" tab. You can upload your official GST portal GSTR-2B `.json` file (`docdata.b2b` structure) or portal `.xlsx` / `.xls` workbook—or click "Simulate 2B from Current Books" to test the workflow immediately with a realistic synthetic dataset.',
          'When you click "Export Multi-Sheet Report (.xlsx)" (`exportReconciliationReportToExcel`), CA Saarthi AI generates and downloads `CASaarthiAI_GSTR2B_Reconciliation_<ClientName>.xlsx` containing 7 structured worksheets:',
        ],
        checklist: [
          'Sheet 1 — `Summary`: Client Name, Total Invoices Evaluated, Total ITC as per Books, Total ITC as per GSTR-2B Portal, Eligible ITC in GSTR-2B, ITC at Risk (In Books Not in 2B + Excess Tax), and count + rupee value breakdown across all 6 status categories.',
          'Sheets 2 to 7 — `Matched`, `Amount_Mismatch`, `Date_Mismatch`, `Inv_No_Mismatch`, `In_Books_Not_2B`, and `In_2B_Not_Books`: Six status-specific tabs, each formatted with 19 audit columns: `Status`, `Supplier GSTIN`, `Supplier Name`, `Books Inv No`, `2B Inv No`, `Books Date`, `2B Date`, `Books Taxable (₹)`, `2B Taxable (₹)`, `Taxable Diff (₹)`, `Books Total GST (₹)`, `2B Total GST (₹)`, `GST Diff (₹)`, `Books Grand Total (₹)`, `2B Invoice Value (₹)`, `Total Diff (₹)`, `ITC Available in 2B`, `Audit Note`, and `Match Analysis`.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I reconcile against GSTR-2A or GSTR-2B for monthly ITC claims?',
        answer:
          'Always reconcile against the static GSTR-2B statement generated on the 14th of the following month for monthly GSTR-3B ITC claims under Section 16(2)(aa).',
      },
      {
        question: 'Can I upload both the GST portal GSTR-2B JSON and Excel files into the reconciliation utility?',
        answer:
          'Yes. The GSTR-2B Reconciliation tab natively parses both the official GST portal GSTR-2B `.json` download (`docdata.b2b`) and `.xlsx` / `.xls` workbooks.',
      },
      {
        question: 'How many sheets and columns are included in the downloaded GSTR-2B reconciliation Excel file?',
        answer:
          'The exported `.xlsx` workbook contains 7 worksheets: 1 `Summary` sheet and 6 status sheets (`Matched`, `Amount_Mismatch`, `Date_Mismatch`, `Inv_No_Mismatch`, `In_Books_Not_2B`, `In_2B_Not_Books`), with 19 side-by-side comparison and variance columns per row.',
      },
      {
        question: 'What if my client only has PDF or photo bills and does not have an Excel purchase register yet?',
        answer:
          'Scan the client’s PDF or photo bills first in the Scanner / Batch Queue tab (or import an existing Excel sheet), then switch to the GSTR-2B Reconciliation tab in the same client workspace to match those extracted bills directly against the portal GSTR-2B file.',
      },
    ],
  },
  {
    slug: 'how-to-find-duplicate-purchase-invoices-before-filing-gst',
    path: '/blog/how-to-find-duplicate-purchase-invoices-before-filing-gst',
    title: 'How to Find Duplicate Purchase Invoices Before Filing GST (GSTR-3B Audit Guide)',
    metaTitle: 'How to Find Duplicate Purchase Invoices Before Filing GST | CA Saarthi AI',
    metaDescription:
      'Prevent double Input Tax Credit (ITC) claims before filing GSTR-3B. Learn how CA firms detect duplicate purchase bills across PDFs, WhatsApp photos, and Excel sheets.',
    category: 'GST Audit Controls',
    readTime: '7 min read',
    publishedDate: '2026-11-04',
    modifiedDate: '2026-12-03',
    summary:
      'Duplicate purchase vouchers are a frequent trigger for excess ITC claims and GSTR-2B reconciliation discrepancies. Here is how CA firms detect duplicate bills across WhatsApp photos, multi-page PDFs, and Excel registers before exporting to TallyPrime.',
    keyTakeaways: [
      'Clients frequently send both a WhatsApp camera photo and an email PDF of the same supplier invoice in a monthly folder.',
      'Check for collisions on normalized (Invoice Number + Supplier Name / Seller GSTIN) before adding rows to your master purchase register.',
      'Use deterministic duplicate resolution: Merge Line Items (for separately scanned pages of one bill), Overwrite the existing record, or Save as a separate entry.',
      'Keep multi-invoice combined PDFs blocked from auto-saving until each invoice is separated so two bills never merge into one corrupted row.',
    ],
    sections: [
      {
        heading: '1. How Duplicate Purchase Bills Sneak into Client Books',
        paragraphs: [
          'In most small and medium Indian businesses, purchase bills arrive through multiple channels: a store manager snaps a WhatsApp photo when goods arrive at the godown, while the supplier emails a tax invoice PDF at the end of the week. At month-end, both files get dropped into the CA firm’s Google Drive folder.',
          'If two different article assistants process those files—or if a batch is imported into Excel or TallyPrime without collision checks—the same tax invoice gets booked twice. During GSTR-2B vs. Purchase Books reconciliation, the first entry matches the portal 2B record while the duplicate entry sits in "In Books but Not in GSTR-2B", risking excess Input Tax Credit claims if not caught.',
        ],
      },
      {
        heading: '2. Deterministic Duplicate Detection & Three-Way Resolution in CA Saarthi AI',
        paragraphs: [
          'Whenever you scan a bill in CA Saarthi AI, the real-time CA Audit Engine compares the active draft against all bills saved in the selected client workspace. Furthermore, when you click "Add Bill Row to Sheet", the system checks `savedBills` for any existing record sharing the same normalized `invoiceNumber` and `shopName` / `sellerGstin` and pauses persistence with three explicit resolution choices:',
        ],
        checklist: [
          'Option 1 — Merge Items into Existing Bill: Ideal when Page 1 and Page 2 of the same invoice were photographed separately; appends the new line items, sums taxable and GST amounts using decimal-safe arithmetic, and preserves field provenance.',
          'Option 2 — Overwrite Existing Record: Ideal when re-scanning a clearer PDF copy of a previously photographed blurred bill.',
          'Option 3 — Save as Separate Duplicate Entry: Keeps both entries separate if two genuinely distinct transactions happen to share a generic bill number.',
        ],
      },
      {
        heading: '3. Protecting Multi-Page and Multi-Invoice PDFs from Accidental Merging',
        paragraphs: [
          'A related risk occurs when a client scans two different supplier invoices into a single 2-page PDF file, or when a single invoice spans multiple pages with repeated "Tax Invoice" headings. CA Saarthi AI evaluates page-level signals (Invoice Number, 64-character IRN, decoded IRP QR code fields, Seller/Buyer GSTIN, and page numbering):',
        ],
        checklist: [
          'Repeated Heading on Same Invoice: If Page 1 and Page 2 share the same Invoice Number or IRN, they remain grouped as one multi-page invoice and repeated table headers are deduplicated automatically.',
          'Multiple Distinct Invoices in One PDF: If Page 1 and Page 2 carry different Invoice Numbers or Seller GSTINs, CA Saarthi AI flags multiple draft groups and blocks auto-save, manual save, and duplicate merge so a combined multi-invoice record cannot pollute your Master Sheet or Tally XML export.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does CA Saarthi AI also flag duplicates inside the CA Validation panel before saving?',
        answer:
          'Yes. Even before clicking Save, the real-time CA Audit Engine checks your active draft against all saved bills in the current client workspace and displays a Duplicate Invoice alert.',
      },
      {
        question: 'How do duplicate purchase entries appear during GSTR-2B reconciliation?',
        answer:
          'Because GSTR-2B pairs each portal invoice once during Pass 1 matching, a duplicate entry in your purchase books remains unmatched and is flagged under "In Books but Not in GSTR-2B" (ITC at Risk).',
      },
    ],
  },
  {
    slug: 'automate-invoice-data-entry-ca-firms',
    path: '/blog/automate-invoice-data-entry-ca-firms',
    title: 'How to Automate Invoice Data Entry in a CA Firm: A Practical Step-by-Step Guide',
    metaTitle: 'Automate Invoice Data Entry for CA Firms | CA Saarthi AI',
    metaDescription:
      'Learn how Indian Chartered Accountant firms automate purchase bill data entry using AI OCR, GSTIN validation, and Excel exports. Read the guide now.',
    category: 'CA Practice Management',
    readTime: '7 min read',
    publishedDate: '2026-10-15',
    summary:
      'A practical blueprint for Indian CA practices to transition from manual voucher typing to AI-assisted document capture, exception-based review, and standardized Excel/SQL exports.',
    keyTakeaways: [
      'Standardize how clients submit bills (PDF folders vs WhatsApp photos) before the 5th of every month.',
      'Use hybrid OCR + coordinate parsing to extract headers and line items without manual typing.',
      'Shift article assistants from data entry operators to exception reviewers focusing on GSTIN and tax math.',
    ],
    sections: [
      {
        heading: '1. Why Manual Voucher Entry Is the Biggest Bottleneck in CA Firms',
        paragraphs: [
          'Every month between the 1st and the 20th, Chartered Accountant offices across India face the same operational crunch: hundreds of client purchase bills, expense vouchers, and sales invoices arrive in mixed formats—scanned PDFs, camera photos, and loose thermal receipts.',
          'When article assistants and junior accountants type every invoice number, date, supplier GSTIN, and tax split manually into spreadsheets, two things happen: valuable audit time is lost, and human fatigue leads to transposition errors in 15-character GSTINs or invoice values.',
        ],
      },
      {
        heading: '2. The 4-Stage Automated Invoice Workflow for CA Practices',
        paragraphs: [
          'Modernizing your practice does not require replacing your core accounting software. Instead, introduce an intelligent pre-accounting extraction layer between raw client documents and your final register:',
        ],
        checklist: [
          'Stage 1 — Centralized Intake: Collect client PDFs and images in monthly batch folders.',
          'Stage 2 — Hybrid OCR Extraction: Run automated extraction to capture Supplier Name, Seller GSTIN, Invoice No, Date, HSN, Taxable Value, and CGST/SGST/IGST.',
          'Stage 3 — Exception-Only Audit: Review only those bills flagged for invalid GSTIN format, duplicate invoice numbers, or tax math variance.',
          'Stage 4 — Standardized Export: Export the verified register to Excel (.xlsx), CSV, or SQL for final return preparation.',
        ],
      },
      {
        heading: '3. Choosing Between 1-Bill-Per-Row Summary and Line-Item Detail',
        paragraphs: [
          'Not every client requires the same level of granularity. For small traders or composition dealers, a "1 Bill = 1 Row" summary with auto-expanding product columns keeps the spreadsheet clean. For manufacturing and wholesale B2B audits, line-item HSN and GST rate breakdowns provide the detail needed for GSTR-1 and ITC verification.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How much time can a CA firm save by automating purchase bill entry?',
        answer:
          'By eliminating manual typing of routine fields and reviewing only flagged exceptions, teams drastically cut down voucher preparation time while improving GSTIN accuracy.',
      },
    ],
  },
  {
    slug: 'ocr-for-gst-invoices-complete-guide',
    path: '/blog/ocr-for-gst-invoices-complete-guide',
    title: 'OCR for GST Invoices: Complete Technical & Compliance Guide for Indian Accountants',
    metaTitle: 'OCR for GST Invoices in India: CA Firm Technical Guide | CA Saarthi AI',
    metaDescription:
      'Learn how GST invoice OCR software extracts 15-digit GSTINs, HSN/SAC line items, e-invoice QR data, and CGST/SGST/IGST splits for TallyPrime and Excel.',
    category: 'GST Technology',
    readTime: '9 min read',
    publishedDate: '2026-10-18',
    modifiedDate: '2026-12-18',
    summary:
      'Explore how modern hybrid OCR engines combine PDF coordinate extraction, 2.0x High-DPI image preprocessing, e-invoice QR code cross-checking, and Indian GST rules to parse complex tax invoices.',
    keyTakeaways: [
      'Traditional OCR struggles with multi-column GST tables unless paired with X/Y coordinate reconstruction and BigInt fixed-point decimal reconciliation.',
      'Automated 15-digit GSTIN Mod-36 checksum validation and 37-state code lookup catch OCR character confusions (such as 0 vs O, 1 vs I, or 8 vs B).',
      'Independent e-invoice QR code decoding via `jsqr` cross-checks Seller GSTIN, Buyer GSTIN, Invoice Number, Date, and Grand Total against printed OCR text—blocking save on QR/OCR mismatch while keeping QR signature status marked unverified.',
      'Workspace PDF scanning processes up to 10 pages sequentially (20 MB file upload guard, per-page retry, partial-failure visibility, and local Tesseract `eng+hin` fallback), whereas unauthenticated guest cloud demos are capped at 4 MB, 1 image per request, and 3 cloud scans/day.',
    ],
    sections: [
      {
        heading: '1. Why Indian GST Invoices Are Challenging for Generic OCR Tools',
        paragraphs: [
          'Unlike simple Western receipts that only show a subtotal and a single sales tax line, Indian GST invoices contain dense tabular structures: 15-character alphanumeric GSTINs for both supplier and buyer, 4-to-8 digit HSN/SAC codes, quantity and UOM columns, discounts (before-tax or after-tax), taxable values, and split tax columns (CGST % + CGST Amt + SGST % + SGST Amt, IGST, and GST Compensation Cess).',
          'Generic OCR tools built for overseas markets frequently merge adjacent tax columns, lose line items across multi-page continuations, or misidentify the buyer’s GSTIN as the seller’s GSTIN.',
        ],
      },
      {
        heading: '2. How Hybrid Coordinate + Vision OCR + QR Evidence Solves GST Extraction',
        paragraphs: [
          'CA Saarthi AI uses a multi-layered extraction and verification architecture tailored to Indian GST documents: for digital ERP PDFs, it extracts exact X/Y coordinates from the PDF text layer and groups text fragments into horizontal baseline buckets. For scanned PDFs and camera photos in the workspace, pages are rendered sequentially at 2.0x High-DPI, normalized for luminance contrast, and processed with AI Vision plus per-page transient retry, explicit per-page failure visibility if a page cannot be decoded, and local browser Tesseract.js (`eng+hin`) fallback.',
          'Workflow limits differ between signed-in workspace scanning and unauthenticated guest demos: signed-in workspace sessions support a 20 MB file upload guard and sequential processing of up to 10 pages per PDF (rejecting 11+ page PDFs without silent truncation, up to 15 MB per cloud request and 30 requests/minute per account). By contrast, the unauthenticated guest cloud demo is limited to 4 MB and 1 image per request (3 cloud scans/day and 2 requests/minute enforced server-side) before falling back to local browser Tesseract.js (`eng+hin`) OCR—which handles up to 10 pages/PDF in the workspace or uploaded images on the homepage demo.',
          'When a page carries a QR code, CA Saarthi AI decodes the QR payload independently via `jsqr`, classifies whether it is an NIC IRP e-invoice candidate or a UPI payment QR, and compares decoded fields against printed OCR values. QR cryptographic signatures remain unverified (`QR decoded — signature not verified`), and any detected QR/OCR mismatch blocks saving or approval until a reviewer inspects and resolves the conflicting field.',
        ],
        checklist: [
          'Validates 2-digit State Code against all 37 Indian GST states and Union Territories plus Mod-36 check digit.',
          'Verifies embedded 10-character PAN format and entity constitution code inside the 15-character GSTIN.',
          'Reconciles line-item Qty × Rate − Discount = Taxable Value and Taxable + CGST + SGST + IGST + Cess + Round-Off = Grand Total using BigInt fixed-point math.',
        ],
      },
      {
        heading: '3. Checking Header Field Matches in Workspace > QA & API Keys',
        paragraphs: [
          'Instead of publishing unverified accuracy percentages, CA Saarthi AI provides a built-in Ground-Truth Accuracy Test inside `Workspace > QA & API Keys`. You can import a ground-truth spreadsheet in `.xlsx`, `.xls`, or `.csv` format (or download the `.xlsx` template) and compare it against your saved Master Sheet records.',
          'The tool evaluates six header fields per invoice: Invoice Number (using normalized invoice-number comparison), Bill Date (`YYYY-MM-DD`), Seller GSTIN, Taxable Subtotal, Tax Amount, and Grand Total. Monetary values (`subtotal`, `taxAmount`, and `grandTotal`) are checked with a `±₹1` tolerance (`±₹1.00`) against the saved Master Sheet records, and results can be exported to `.xlsx`.',
          'Keep the scope and limitations of this check in mind: because comparisons run against saved Master Sheet bills rather than an immutable pre-edit OCR snapshot, any manual edits you save to Master Sheet records will affect the comparison results. In addition, line-item accuracy, individual tax splits (CGST, SGST, IGST, and Cess), false-acceptance rates, and review rates are NOT currently measured by this tool.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Can OCR read both English and Hindi text on the same bill?',
        answer:
          'Yes, when configured with bilingual English + Devanagari (`eng+hin`) language models, the engine can read bilingual shop headers and item descriptions.',
      },
      {
        question: 'What does the Ground-Truth Accuracy Test in Workspace > QA & API Keys measure?',
        answer:
          'It imports a `.xlsx`, `.xls`, or `.csv` ground-truth sheet and compares six header fields—Invoice Number (normalized), Bill Date, Seller GSTIN, Taxable Subtotal, Tax Amount, and Grand Total (with `±₹1` monetary tolerance)—against saved Master Sheet records. Manual edits saved to Master Sheet rows affect the comparison, and line-item accuracy, individual tax splits (CGST/SGST/IGST/Cess), false-acceptance rates, and review rates are not currently measured.',
      },
      {
        question: 'How can an Indian SMB or CA firm make old paper invoices searchable?',
        answer:
          'Scan or photograph the paper invoices and upload them in batch to CA Saarthi AI. Every processed document produces both a structured Excel/SQL row (indexed by Supplier Name, GSTIN, Invoice Number, Date, and HSN items) and a verbatim searchable text transcript in the Exact_Extracted_Text worksheet and .TXT export.',
      },
    ],
  },
  {
    slug: 'convert-purchase-bills-to-excel-accounting',
    path: '/blog/convert-purchase-bills-to-excel-accounting',
    title: 'How to Convert Client Purchase Bills into Clean Excel Sheets for Accounting',
    metaTitle: 'Convert Purchase Bills to Excel for CAs | CA Saarthi AI',
    metaDescription:
      'Step-by-step guide to converting PDF and image purchase bills into structured, formula-ready Excel (.xlsx) registers without broken columns. Read more.',
    category: 'Excel & Bookkeeping',
    readTime: '6 min read',
    publishedDate: '2026-10-20',
    summary:
      'Learn how to structure your Excel purchase register so single-cost bills and multi-product bills coexist cleanly in one workbook.',
    keyTakeaways: [
      'Avoid creating 15 separate rows for a single retail expense bill unless line-item HSN reporting is required.',
      'Use dynamic horizontal product columns (Product 1, Product 2...) for multi-item retail bills.',
      'Always keep a second worksheet with verbatim extracted text for audit trail verification.',
    ],
    sections: [
      {
        heading: '1. Structuring the Ideal Excel Purchase Register',
        paragraphs: [
          'When preparing a monthly purchase sheet in Excel, consistency is everything. Every row should clearly identify Which Bill (File Name), Bill Date, Invoice Number, Shop/Party Name, Seller GSTIN, Taxable Value, GST Amount, and Grand Total.',
        ],
      },
      {
        heading: '2. Appending New Bills to an Existing Excel File',
        paragraphs: [
          'Instead of creating dozens of separate Excel files for each batch of bills a client sends over the month, use an append workflow. Import your existing `.xlsx` register, scan the new bills, and export a unified workbook with updated column totals.',
        ],
        checklist: [
          'Select only the columns relevant to your client’s accounting workflow.',
          'Verify the automatic SUM footer row before exporting to `.xlsx`.',
          'Use Supplier-Wise Summary view to cross-check vendor totals.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does the exported Excel file contain real numeric cells for totals?',
        answer:
          'Yes. Taxable Value, CGST, SGST, IGST, and Grand Total are exported as numeric values with an automatic summary row at the bottom.',
      },
    ],
  },
  {
    slug: 'common-errors-manual-invoice-entry',
    path: '/blog/common-errors-manual-invoice-entry',
    title: '7 Costly Errors in Manual Invoice Data Entry (And How CA Firms Prevent Them)',
    metaTitle: '7 Manual Invoice Entry Errors in CA Firms | CA Saarthi AI',
    metaDescription:
      'Discover the 7 most common manual invoice data entry mistakes in Indian accounting practices—from GSTIN typos to duplicate ITC claims. Read the guide.',
    category: 'Audit & Risk Control',
    readTime: '6 min read',
    publishedDate: '2026-10-22',
    summary:
      'From transposed GSTIN digits to duplicate voucher entry, here are the seven data entry pitfalls that trigger GST reconciliation mismatches and audit exceptions.',
    keyTakeaways: [
      'Duplicate invoice numbers from the same supplier can lead to excess ITC claims and interest penalties.',
      'Confusing Seller GSTIN with Buyer GSTIN invalidates B2B purchase register entries.',
      'Automated math checks catch bills where printed tax totals do not match line-item sums.',
    ],
    sections: [
      {
        heading: '1. The Hidden Cost of Keystroke Mistakes in Tax Compliance',
        paragraphs: [
          'Even a 99% accurate data entry operator will make mistakes when typing thousands of 15-character GSTINs, invoice dates, and decimal values under tight filing deadlines.',
        ],
        checklist: [
          'Error 1: Transposing characters in the 15-digit Seller GSTIN.',
          'Error 2: Entering the Buyer’s own GSTIN in the Supplier GSTIN column.',
          'Error 3: Recording the same purchase bill twice when a client sends both a WhatsApp photo and a PDF copy.',
          'Error 4: Swapping DD/MM/YYYY and MM/DD/YYYY invoice dates across tax periods.',
          'Error 5: Misallocating IGST to CGST/SGST on inter-state purchases.',
          'Error 6: Skipping line items on multi-page invoices.',
          'Error 7: Ignoring rounding-off or discount deductions in the taxable value.',
        ],
      },
      {
        heading: '2. Implementing Automated Pre-Filing Validation Controls',
        paragraphs: [
          'CA Saarthi AI runs deterministic validation rules on every extracted invoice—highlighting invalid GSTIN formats, duplicate invoice numbers, and tax math variances before you export your sheet.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How does duplicate invoice detection work?',
        answer:
          'CA Saarthi AI compares the normalized Invoice Number and Seller GSTIN (or Supplier Name) against all bills already present in your active sheet and flags any collision immediately.',
      },
    ],
  },
  {
    slug: 'digital-document-workflow-chartered-accountants',
    path: '/blog/digital-document-workflow-chartered-accountants',
    title: 'Designing a Modern Digital Document Workflow for Chartered Accountants',
    metaTitle: 'Digital Document Workflow for CA Firms | CA Saarthi AI',
    metaDescription:
      'Build a paperless, audit-ready digital document workflow for your CA firm. Standardize document collection, OCR extraction, and archival. Read guide.',
    category: 'Digital Practice',
    readTime: '7 min read',
    publishedDate: '2026-10-25',
    summary:
      'How progressive CA firms are moving from physical voucher box files to structured digital document pipelines with full text searchability.',
    keyTakeaways: [
      'Pair every structured spreadsheet row with its source file name and verbatim OCR text.',
      'Use role-appropriate views: Normal User view for client staff, CA Audit Mode for review teams.',
      'Export both `.xlsx` working papers and `.sql`/`.json` backups for long-term retention.',
    ],
    sections: [
      {
        heading: '1. Moving Beyond Unsearchable PDF Folders',
        paragraphs: [
          'Storing client bills as `IMG_0042.jpg` or `Scan_12.pdf` inside nested folders is not true digitization. True digital workflow means every document’s text is searchable and its financial attributes are indexed in a structured table.',
        ],
      },
      {
        heading: '2. Bridging Client Staff and CA Audit Teams',
        paragraphs: [
          'When clients or junior staff upload bills in Normal User Mode, they see a simple 1-row-per-bill summary. When the CA switches the same workspace to CA / GST Audit Mode, full GSTIN, HSN, and tax breakup columns appear immediately.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Can we export both Excel and SQL from the same scanned bills?',
        answer:
          'Yes. Once bills are scanned into your workspace, you can export `.xlsx`, `.csv`, `.json`, and `.sql` at any time without rescanning.',
      },
    ],
  },
  {
    slug: 'gst-invoice-fields-checklist-verification',
    path: '/blog/gst-invoice-fields-checklist-verification',
    title: 'Mandatory GST Invoice Fields Checklist: What Every CA Must Verify Under Rule 46',
    metaTitle: 'Mandatory GST Invoice Fields (Rule 46) | CA Saarthi AI',
    metaDescription:
      'Complete checklist of mandatory fields required on a valid Indian GST Tax Invoice under CGST Rule 46 for claiming Input Tax Credit. View checklist now.',
    category: 'GST Compliance',
    readTime: '8 min read',
    publishedDate: '2026-10-27',
    summary:
      'A practical audit checklist covering the mandatory particulars of a GST Tax Invoice under Rule 46 of the CGST Rules and how to verify them rapidly.',
    keyTakeaways: [
      'A valid 15-character Supplier GSTIN and consecutive Invoice Number are mandatory for B2B ITC.',
      'Verify Place of Supply to confirm whether CGST+SGST or IGST applies.',
      'Ensure HSN/SAC codes and tax rate splits match the taxable value.',
    ],
    sections: [
      {
        heading: '1. Why Rule 46 Invoice Verification Matters for Input Tax Credit',
        paragraphs: [
          'Under Section 16(2) of the CGST Act read with Rule 36 and Rule 46 of the CGST Rules, a registered person cannot claim Input Tax Credit unless they possess a tax invoice containing prescribed particulars.',
        ],
        checklist: [
          'Name, address, and 15-character GSTIN of the supplier.',
          'Consecutive serial invoice number (not exceeding 16 characters).',
          'Date of issue of the tax invoice.',
          'Name, address, and GSTIN/UIN of the recipient (for registered buyers).',
          'HSN code for goods or SAC code for services.',
          'Description of goods or services, quantity, and unit (UOM).',
          'Total value of supply and taxable value after discount/abatement.',
          'Applicable rate of tax and amount of tax charged (CGST, SGST/UTGST, or IGST).',
          'Place of supply along with state name for inter-state supplies.',
        ],
      },
      {
        heading: '2. Automating Rule 46 Field Checks with CA Saarthi AI',
        paragraphs: [
          'Instead of visually hunting for each of these fields across different invoice templates, CA Saarthi AI extracts them into dedicated fields and highlights missing mandatory GST attributes automatically.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What if a vendor invoice is missing the Seller GSTIN?',
        answer:
          'CA Saarthi AI flags "Seller GSTIN" in the Missing Mandatory Fields badge so your audit team can classify it as an unregistered B2C purchase.',
      },
    ],
  },
  {
    slug: 'ai-document-processing-for-tax-consultants',
    path: '/blog/ai-document-processing-for-tax-consultants',
    title: 'AI Document Processing for Tax Consultants: Practical Use Cases & Safeguards',
    metaTitle: 'AI Document Processing for Tax Consultants | CA Saarthi AI',
    metaDescription:
      'How Indian tax consultants and GST practitioners use AI document processing with deterministic validation rules to speed up return filing. Read guide.',
    category: 'AI in Accounting',
    readTime: '6 min read',
    publishedDate: '2026-10-29',
    summary:
      'Why the best accounting automation combines AI Vision extraction with deterministic rule checks and human-in-the-loop editing.',
    keyTakeaways: [
      'Never rely on black-box AI alone for accounting—always pair extraction with deterministic math and GSTIN validation.',
      'Keep side-by-side document preview active so reviewers can verify any flagged figure in seconds.',
      'Use fallback client-side OCR so work never stops even if cloud connectivity fluctuates.',
    ],
    sections: [
      {
        heading: '1. Why "AI + Deterministic Rules" Beats Pure Black-Box Automation',
        paragraphs: [
          'In tax and audit work, accuracy is non-negotiable. While AI Vision models excel at understanding diverse invoice layouts, deterministic code is unbeatable at checking 15-character GSTIN regular expressions, summing line items, and flagging duplicate invoice numbers.',
          'CA Saarthi AI combines both: intelligent extraction followed by strict mathematical and regulatory validation.',
        ],
      },
      {
        heading: '2. Human-in-the-Loop Control for Tax Practitioners',
        paragraphs: [
          'Every field extracted by CA Saarthi AI remains transparently editable alongside the original document image and verbatim raw text.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What happens if an invoice has unusual custom columns like Batch No or Expiry Date?',
        answer:
          'CA Saarthi AI automatically discovers dynamic extra columns and includes them in your selectable column list.',
      },
    ],
  },
  {
    slug: 'organize-client-bills-monthly-gst-compliance',
    path: '/blog/organize-client-bills-monthly-gst-compliance',
    title: 'How to Organize Client Bills for Stress-Free Monthly GST Compliance',
    metaTitle: 'Organize Client Bills for Monthly GST | CA Saarthi AI',
    metaDescription:
      'A practical system for CA firms and accountants to organize, scan, and reconcile client purchase and sales bills before GST deadlines. Read the guide.',
    category: 'GST Workflow',
    readTime: '7 min read',
    publishedDate: '2026-11-01',
    summary:
      'Stop the last-minute scramble on the 10th and 19th of every month with a structured weekly bill scanning and supplier reconciliation routine.',
    keyTakeaways: [
      'Process client bills weekly using the Append-to-Excel workflow rather than waiting until month-end.',
      'Use Supplier-Wise Summary view to reconcile vendor totals against GSTR-2B in minutes.',
      'Maintain a clean monthly spend and GST trend dashboard for client advisory.',
    ],
    sections: [
      {
        heading: '1. Breaking the Month-End Filing Bottleneck',
        paragraphs: [
          'When clients drop 300 bills two days before the GSTR-3B deadline, thorough verification becomes nearly impossible. By encouraging clients or staff to scan batches weekly and append them into a running `.xlsx` register, 80% of the month’s data is already structured before the 1st of the following month.',
        ],
      },
      {
        heading: '2. Using Supplier-Wise Rollups for Rapid GSTR-2B Matching',
        paragraphs: [
          'Instead of matching 200 individual bills one by one against the portal, switch to CA Saarthi AI’s Supplier-Wise Summary view first. If a vendor’s total invoice count and total GST match the portal summary, you can approve that vendor’s batch immediately and focus only on vendors with discrepancies.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I filter bills by date or supplier name during reconciliation?',
        answer:
          'Yes. The Merged Excel Sheet includes instant search and date filtering so you can isolate any vendor or date range immediately.',
      },
    ],
  },
];

export function normalizeBlogPathname(rawPathname: string): string {
  const pathOnly = rawPathname.split('?')[0].split('#')[0] || '/';
  const collapsed = pathOnly.replace(/\/+/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1).toLowerCase();
  }
  return (collapsed || '/').toLowerCase();
}

export function findBlogArticleByPath(pathname: string): ResourceArticleSpec | undefined {
  const clean = normalizeBlogPathname(pathname);
  return RESOURCE_ARTICLES.find(
    (a) => a.path === clean || `/blog/${a.slug}` === clean || `/resources/${a.slug}` === clean
  );
}

export function isBlogRoutePath(pathname: string): boolean {
  const clean = normalizeBlogPathname(pathname);
  if (clean === '/blog' || clean === '/resources') return true;
  if (clean.startsWith('/blog/') || clean.startsWith('/resources/')) {
    return Boolean(findBlogArticleByPath(clean));
  }
  return false;
}

export function getCanonicalBlogPath(pathname: string): string {
  const clean = normalizeBlogPathname(pathname);
  if (clean === '/resources') return '/blog';
  const article = findBlogArticleByPath(clean);
  if (article) return article.path;
  return clean;
}

export function syncBlogDocumentSeoTags(pathname: string): void {
  if (typeof document === 'undefined') return;
  const canonicalPath = getCanonicalBlogPath(pathname);
  const article = findBlogArticleByPath(canonicalPath);

  const canonicalUrl = `${SITE_DOMAIN}${canonicalPath}`;
  const title = article
    ? article.metaTitle
    : 'GST & TallyPrime Guides for CA Firms | CA Saarthi AI';
  const description = article
    ? article.metaDescription
    : 'Step-by-step guides and tutorials for Indian CA firms on GST invoice OCR, TallyPrime XML voucher import, and GSTR-2B reconciliation. Read guides.';

  document.title = title;
  document.documentElement.lang = 'en-IN';

  const setMetaTag = (
    selector: string,
    attrName: 'name' | 'property',
    attrValue: string,
    content: string
  ) => {
    let el = document.head.querySelector<HTMLMetaElement>(selector);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attrName, attrValue);
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  };

  setMetaTag('meta[name="description"]', 'name', 'description', description);
  setMetaTag('meta[name="robots"]', 'name', 'robots', 'index, follow');
  setMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
  setMetaTag('meta[property="og:description"]', 'property', 'og:description', description);
  setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  setMetaTag('meta[property="og:type"]', 'property', 'og:type', article ? 'article' : 'website');
  setMetaTag('meta[property="og:site_name"]', 'property', 'og:site_name', BRAND_NAME);
  setMetaTag('meta[property="og:image"]', 'property', 'og:image', DEFAULT_OG_IMAGE);
  setMetaTag('meta[property="og:image:alt"]', 'property', 'og:image:alt', DEFAULT_OG_IMAGE_ALT);
  setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', description);
  setMetaTag('meta[name="twitter:image"]', 'name', 'twitter:image', DEFAULT_OG_IMAGE);

  let canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonicalLink) {
    canonicalLink = document.createElement('link');
    canonicalLink.setAttribute('rel', 'canonical');
    document.head.appendChild(canonicalLink);
  }
  canonicalLink.setAttribute('href', canonicalUrl);

  const graph: Array<Record<string, unknown>> = [
    {
      '@type': 'Organization',
      '@id': `${SITE_DOMAIN}/#organization`,
      name: BRAND_NAME,
      alternateName: [...BRAND_ALTERNATE_NAMES],
      url: `${SITE_DOMAIN}/`,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE_DOMAIN}/icon-512.png`,
        width: 512,
        height: 512,
      },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: article
        ? [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_DOMAIN}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_DOMAIN}/blog` },
            { '@type': 'ListItem', position: 3, name: article.title, item: canonicalUrl },
          ]
        : [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_DOMAIN}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: canonicalUrl },
          ],
    },
  ];

  if (article) {
    graph.push({
      '@type': 'BlogPosting',
      headline: article.title,
      description: article.metaDescription,
      image: DEFAULT_OG_IMAGE,
      datePublished: article.publishedDate,
      dateModified: article.modifiedDate || article.publishedDate,
      author: {
        '@type': 'Organization',
        '@id': `${SITE_DOMAIN}/#organization`,
        name: DEFAULT_CA_AUTHOR.name,
        url: DEFAULT_CA_AUTHOR.url,
      },
      publisher: { '@id': `${SITE_DOMAIN}/#organization` },
      mainEntityOfPage: canonicalUrl,
    });
    if (article.faqs.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: article.faqs.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
      });
    }
  }

  let jsonLdScript = document.getElementById('ledgersutra-jsonld') as HTMLScriptElement | null;
  if (!jsonLdScript) {
    jsonLdScript = document.createElement('script');
    jsonLdScript.id = 'ledgersutra-jsonld';
    jsonLdScript.type = 'application/ld+json';
    document.head.appendChild(jsonLdScript);
  }
  jsonLdScript.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
}
