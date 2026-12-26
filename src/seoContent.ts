import {
  SITE_DOMAIN,
  BRAND_NAME,
  BRAND_ALTERNATE_NAMES,
  DEFAULT_OG_IMAGE,
  DEFAULT_OG_IMAGE_ALT,
  DEFAULT_CA_AUTHOR,
  RESOURCE_ARTICLES,
  getRelatedWorkflowLinks,
  type FaqItem,
  type ResourceArticleSpec,
} from './blogData';

export {
  SITE_DOMAIN,
  BRAND_NAME,
  BRAND_ALTERNATE_NAMES,
  DEFAULT_OG_IMAGE,
  DEFAULT_OG_IMAGE_ALT,
  DEFAULT_CA_AUTHOR,
  RESOURCE_ARTICLES,
  getRelatedWorkflowLinks,
  type FaqItem,
  type ResourceArticleSpec,
};

export const BRAND_TAGLINE = 'GST Invoice OCR, TallyPrime XML & GSTR-2B Reconciliation for Indian CA Firms';

export interface SeoLandingPageSpec {
  slug: string;
  path: string;
  badge: string;
  h1: string;
  subtitle: string;
  metaTitle: string;
  metaDescription: string;
  primaryKeywords: string[];
  problemStatement: string;
  longFormParagraphs?: string[];
  workflowSteps: Array<{ title: string; detail: string }>;
  keyCapabilities: Array<{ title: string; description: string }>;
  extractedFields: string[];
  caUseCases: string[];
  faqs: FaqItem[];
}

export const HOMEPAGE_FAQS: FaqItem[] = [
  {
    question: 'What is the extraction accuracy on Indian GST invoices?',
    answer:
      'Extraction accuracy depends on invoice print and scan quality (digital PDF vs. low-light WhatsApp photo). Rather than publishing fixed marketing percentages, CA Saarthi AI provides a built-in Accuracy Test tool where you can upload your own client invoices and a ground-truth Excel sheet to measure field-level accuracy on your real documents.',
  },
  {
    question: 'What document formats, page limits, and payload sizes are supported?',
    answer:
      'CA Saarthi AI supports PDF, JPG, JPEG, PNG, and WEBP invoices, Bill of Entry documents, and e-invoice QR images, with distinct limits per workflow: Guest cloud demo (5-minute in-memory server-signed token) allows up to 4 MB and 1 image per request with 3 cloud scans/day and 2 requests/minute enforced server-side (plus a matching 3/day browser-local counter on the homepage demo widget); Signed-in workspace OCR accepts files up to 20 MB in the browser, processes multi-page PDFs sequentially up to 10 pages per PDF (11+ page PDFs are rejected without silent truncation), and allows up to 15 MB per /api/extract-document request (up to 10 images/call, 30 requests/minute per account); Local browser OCR fallback (PDF.js + Tesseract.js eng+hin) runs in the workspace up to 10 pages per PDF (20 MB upload guard) with no cloud daily quota, while the homepage quick demo runs local Tesseract fallback on uploaded images; Public REST API (POST /api/v1/extract) accepts a single file up to 15 MB per request (30 requests/minute per active API key).',
  },
  {
    question: 'Does CA Saarthi AI work on handwritten or faded thermal invoices?',
    answer:
      'Accuracy depends on handwriting legibility and ink contrast. Printed, computer-generated, and clear thermal GST invoices extract reliably, while handwritten or heavily smudged bills are automatically flagged with a "Needs Review" status so your staff can verify fields side-by-side.',
  },
  {
    question: 'Is the XML export directly compatible with TallyPrime?',
    answer:
      'Yes. CA Saarthi AI generates TallyPrime-importable XML using the standard ENVELOPE > IMPORTDATA > Vouchers schema with configurable Purchase, CGST, SGST, IGST, and Round-Off ledger names, plus an option to auto-create missing supplier ledgers.',
  },
  {
    question: 'How does the GSTR-2B reconciliation engine work?',
    answer:
      'Upload the GSTR-2B JSON or Excel file downloaded from the GST portal. CA Saarthi AI matches portal B2B invoices against your scanned purchase register by Supplier GSTIN and normalized invoice number, then falls back to fuzzy amount + date matching with a configurable tolerance (default ₹1).',
  },
  {
    question: 'How is client financial data secured and stored?',
    answer:
      'Authentication uses Google Sign-In via Firebase Authentication. Raw uploaded PDF/image binaries are held in server memory only during OCR extraction and are not written to server disk; however, extracted structured invoice records and verbatim OCR text transcripts (rawText / extractedText) ARE persistently stored in per-user Cloud Firestore workspaces (when signed in) and in browser localStorage (for guest/offline persistence and client cache) until you delete them. You can delete individual bills, any client workspace, or your entire account data at any time.',
  },
  {
    question: 'What are the pricing plans and is there a CA-firm pilot?',
    answer:
      'We offer three structured practice tiers: Starter / Trial (₹0 / month), CA Practice Pro (₹1,499 / month), and Firm / Enterprise (₹3,999 / month). Early-access pricing — locked for pilot firms.',
  },
  {
    question: 'How many invoices can I upload in a single batch?',
    answer:
      'The batch processing queue lets you select and process dozens of PDFs and images sequentially with per-file progress bars, retry controls, and automatic Master Sheet insertion without reloading the browser. Each workspace file is subject to the 20 MB upload guard and 10-page-per-PDF limit (11+ page PDFs are explicitly rejected without truncation).',
  },
  {
    question: 'Can I manage multiple clients separately for my CA practice?',
    answer:
      'Yes. You can create separate Client profiles (Name, GSTIN, PAN, Financial Year, Notes) and switch between clients from the header. All scanning, Master Sheet views, GSTR-2B reconciliation, and Tally XML exports stay strictly scoped to the active client.',
  },
  {
    question: 'Do you support team access and maker-checker approval workflows?',
    answer:
      'Yes. Firm owners can assign Owner/CA, Reviewer, and Staff (upload-only) roles. Staff can scan and submit bills for review, while only Owners and Reviewers can mark bills as Approved or Rejected, with a per-bill audit trail.',
  },
  {
    question: 'Is there an API for integrating invoice extraction into our own ERP or practice tool?',
    answer:
      'Yes. Signed-in users can generate SHA-256 hashed API keys (ls_live_...) in Workspace (/app) > QA & API and call POST /api/v1/extract with multipart/form-data or JSON base64 (max 15 MB payload, 30 requests/minute per API key hash). An active API key in Authorization: Bearer <key> or x-api-key is strictly required—there is no unauthenticated or default sandbox key fallback (missing/invalid/revoked keys return HTTP 403; unconfigured key storage fails closed with HTTP 503).',
  },
  {
    question: 'Which languages and support channels are available?',
    answer:
      'Our hybrid OCR pipeline supports English and Devanagari Hindi (eng+hin) for regional bills. Support and CA onboarding assistance are available via the Contact page.',
  },
];

export const HOMEPAGE_FAQS_HI: FaqItem[] = [
  {
    question: 'भारतीय GST इनवॉइस पर डेटा एक्सट्रैक्शन की सटीकता (accuracy) क्या है?',
    answer:
      'एक्सट्रैक्शन की सटीकता इनवॉइस के प्रिंट और स्कैन की गुणवत्ता (डिजिटल PDF बनाम कम रोशनी वाला WhatsApp फोटो) पर निर्भर करती है। काल्पनिक मार्केटिंग प्रतिशत का दावा करने के बजाय, CA Saarthi AI में एक इन-बिल्ट Accuracy Test टूल दिया गया है जहाँ आप अपने क्लाइंट इनवॉइस और ग्राउंड-ट्रूथ Excel शीट अपलोड करके वास्तविक दस्तावेज़ों पर फ़ील्ड-स्तरीय सटीकता माप सकते हैं।',
  },
  {
    question: 'कौन-कौन से दस्तावेज़ फ़ॉर्मेट, पेज सीमाएं और पेलोड आकार समर्थित हैं?',
    answer:
      'CA Saarthi AI PDF, JPG, JPEG, PNG और WEBP इनवॉइस, Bill of Entry दस्तावेज़ और ई-इनवॉइस QR इमेज को सपोर्ट करता है, और हर वर्कफ़्लो की सीमा अलग है: गेस्ट क्लाउड डेमो (5-मिनट इन-मेमोरी सर्वर-हस्ताक्षरित टोकन) प्रति अनुरोध 4 MB और 1 इमेज तक सीमित है (प्रतिदिन 3 क्लाउड स्कैन और 2 अनुरोध/मिनट सर्वर-साइड कोटा + होमपेज विजेट पर ब्राउज़र-लोकल डेली काउंटर); साइन-इन वर्कस्पेस में ब्राउज़र फ़ाइल अपलोड सीमा 20 MB है, मल्टी-पेज PDF क्रमवार 10 पेज प्रति PDF तक प्रोसेस होते हैं (11+ पेज PDF अस्वीकृत होते हैं), और प्रति /api/extract-document अनुरोध 15 MB (10 इमेज/कॉल तक, 30 अनुरोध/मिनट प्रति खाता) की अनुमति है; लोकल ब्राउज़र OCR फ़ॉलबैक (PDF.js + Tesseract.js eng+hin) वर्कस्पेस में बिना क्लाउड दैनिक कोटा के 10 पेज/PDF तक चलता है; और पब्लिक REST API (POST /api/v1/extract) प्रति अनुरोध 15 MB तक एक फ़ाइल स्वीकार करता है (30 अनुरोध/मिनट प्रति सक्रिय API कुंजी)।',
  },
  {
    question: 'क्या CA Saarthi AI हस्तलिखित (handwritten) या हल्के थर्मल बिलों पर काम करता है?',
    answer:
      'सटीकता लिखावट की स्पष्टता और स्याही के कंट्रास्ट पर निर्भर करती है। प्रिंटेड, कंप्यूटर-जनित और स्पष्ट थर्मल GST इनवॉइस से डेटा विश्वसनीय रूप से निकलता है, जबकि हस्तलिखित या धुंधले बिलों को स्वचालित रूप से "Needs Review" (समीक्षा आवश्यक) स्थिति में चिह्नित किया जाता है ताकि आपका स्टाफ साइड-बाय-साइड फ़ील्ड्स की जांच कर सके।',
  },
  {
    question: 'क्या XML एक्सपोर्ट सीधे TallyPrime के साथ संगत (compatible) है?',
    answer:
      'हाँ। CA Saarthi AI मानक ENVELOPE > IMPORTDATA > Vouchers स्कीमा का उपयोग करके TallyPrime-इम्पोर्ट योग्य XML तैयार करता है, जिसमें Purchase, CGST, SGST, IGST और Round-Off लेजर नाम कॉन्फ़िगर किए जा सकते हैं और नए सप्लायर लेजर ऑटो-क्रिएट करने का विकल्प भी शामिल है।',
  },
  {
    question: 'GSTR-2B रिकन्सिलिएशन इंजन कैसे काम करता है?',
    answer:
      'GST पोर्टल से डाउनलोड की गई GSTR-2B JSON या Excel फ़ाइल अपलोड करें। CA Saarthi AI पोर्टल के B2B इनवॉइस का आपके स्कैन किए गए परचेस रजिस्टर से Supplier GSTIN और नॉर्मलाइज़्ड इनवॉइस नंबर के आधार पर मिलान करता है, और इसके बाद कॉन्फ़िगर करने योग्य टॉलरेंस (डिफ़ॉल्ट ₹1) के साथ राशि + तिथि मिलान (fuzzy matching) का उपयोग करता है।',
  },
  {
    question: 'क्लाइंट का वित्तीय डेटा कैसे सुरक्षित और संग्रहीत किया जाता है?',
    answer:
      'प्रमाणीकरण के लिए Firebase Authentication के माध्यम से Google Sign-In का उपयोग होता है। अपलोड की गई कच्ची PDF/इमेज फ़ाइलें केवल OCR के दौरान सर्वर मेमोरी में रहती हैं और सर्वर डिस्क पर नहीं लिखी जातीं; हालांकि, निकाले गए संरचित इनवॉइस रिकॉर्ड और पूर्ण OCR टेक्स्ट ट्रांसक्रिप्ट (rawText / extractedText) साइन-इन होने पर Firestore में प्रति-उपयोगकर्ता वर्कस्पेस में और गेस्ट/ऑफ़लाइन मोड में ब्राउज़र localStorage में तब तक सहेजे रहते हैं जब तक आप उन्हें हटा न दें।',
  },
  {
    question: 'प्राइसिंग प्लान क्या हैं और क्या CA फर्मों के लिए पायलट उपलब्ध है?',
    answer:
      'हम तीन संरचित प्रैक्टिस प्लान प्रदान करते हैं: Starter / Trial (₹0 / माह), CA Practice Pro (₹1,499 / माह), और Firm / Enterprise (₹3,999 / माह)। पायलट फर्मों के लिए अर्ली-एक्सेस प्राइसिंग उपलब्ध है।',
  },
  {
    question: 'एक बैच में मैं कितने इनवॉइस अपलोड कर सकता हूँ?',
    answer:
      'बैच प्रोसेसिंग क्यू (queue) के माध्यम से आप दर्जनों PDF और इमेज बिल एक साथ चुन सकते हैं और बिना ब्राउज़र रीलोड किए प्रति-फ़ाइल प्रोग्रेस बार, रीट्राई कंट्रोल और ऑटोमैटिक Master Sheet इंसर्शन के साथ उन्हें क्रमवार प्रोसेस कर सकते हैं। प्रत्येक फ़ाइल पर 20 MB अपलोड गार्ड और 10 पेज प्रति PDF की सीमा लागू होती है।',
  },
  {
    question: 'क्या मैं अपनी CA प्रैक्टिस के लिए कई क्लाइंट्स को अलग-अलग मैनेज कर सकता हूँ?',
    answer:
      'हाँ। आप अलग-अलग क्लाइंट प्रोफ़ाइल (नाम, GSTIN, PAN, वित्तीय वर्ष, नोट्स) बना सकते हैं और हेडर से क्लाइंट्स के बीच स्विच कर सकते हैं। सभी स्कैनिंग, Master Sheet व्यू, GSTR-2B रिकन्सिलिएशन और TallyPrime XML एक्सपोर्ट सक्रिय क्लाइंट तक ही सीमित रहते हैं।',
  },
  {
    question: 'क्या आप टीम एक्सेस और मेकर-चेकर (maker-checker) अप्रूवल वर्कफ़्लो सपोर्ट करते हैं?',
    answer:
      'हाँ। फर्म ओनर्स Owner/CA, Reviewer और Staff (केवल अपलोड) भूमिकाएं निर्धारित कर सकते हैं। स्टाफ बिल स्कैन करके समीक्षा के लिए सबमिट कर सकता है, जबकि केवल Owners और Reviewers ही प्रति-बिल ऑडिट ट्रेल के साथ बिलों को Approved या Rejected मार्क कर सकते हैं।',
  },
  {
    question: 'क्या हमारे अपने ERP या प्रैक्टिस टूल में इनवॉइस एक्सट्रैक्शन जोड़ने के लिए API उपलब्ध है?',
    answer:
      'हाँ। साइन-इन उपयोगकर्ता Workspace (/app) > QA & API में SHA-256 हैश्ड API कुंजी (ls_live_...) जनरेट कर सकते हैं और multipart/form-data या JSON base64 (अधिकतम 15 MB पेलोड, 30 अनुरोध/मिनट प्रति API कुंजी) के साथ POST /api/v1/extract कॉल कर सकते हैं। Authorization: Bearer <key> या x-api-key में सक्रिय API कुंजी अनिवार्य है—कोई डिफ़ॉल्ट या सैंडबॉक्स फ़ॉलबैक कुंजी नहीं है (अमान्य/अनुपस्थित कुंजी पर HTTP 403; की-स्टोरेज अनुपलब्ध होने पर HTTP 503)।',
  },
  {
    question: 'कौन-कौन सी भाषाएं और सहायता (support) चैनल उपलब्ध हैं?',
    answer:
      'हमारा हाइब्रिड OCR पाइपलाइन क्षेत्रीय बिलों के लिए अंग्रेज़ी और देवनागरी हिंदी (eng+hin) का समर्थन करता है। सहायता और CA ऑनबोर्डिंग के लिए आप Contact पेज के माध्यम से हमसे संपर्क कर सकते हैं।',
  },
];

export const DEDICATED_SEO_PAGES: Record<string, SeoLandingPageSpec> = {
  '/invoice-ocr-for-ca': {
    slug: 'invoice-ocr-for-ca',
    path: '/invoice-ocr-for-ca',
    badge: 'Chartered Accountant & GST Practice OCR Workflow',
    h1: 'Invoice OCR Software Built for Indian CA Firms',
    subtitle:
      'Eliminate manual voucher typing during monthly GST filing and tax audits. Extract Supplier GSTIN, Buyer GSTIN, invoice numbers, HSN/SAC line items, and CGST/SGST/IGST/Cess splits from scanned PDFs and bill photos—with deterministic Mod-36 GSTIN checksum validation, client-wise workspace isolation, Maker-Checker approval, TallyPrime XML export, and GSTR-2B reconciliation. Extraction accuracy depends on document scan quality, so Chartered Accountants must review and verify fields before accounting entry or GST filing.',
    metaTitle: 'Invoice OCR Software in India for CA Firms & GST | CA Saarthi AI',
    metaDescription:
      'GST invoice OCR software in India for CA firms. Extract 15-digit GSTINs, HSN line items, and tax splits; reconcile GSTR-2B and export TallyPrime XML or Excel.',
    primaryKeywords: [
      'invoice OCR software India',
      'invoice OCR for CA',
      'CA firm invoice automation India',
      'chartered accountant bill scanning software',
      'GST invoice OCR software for tax consultants',
    ],
    problemStatement:
      'CA firms, GST practitioners, and article assistants spend days every month keying in paper purchase bills, WhatsApp invoice photos, and multi-page distributor PDF statements sent by clients right before the 11th (GSTR-1) and 20th (GSTR-3B) deadlines.',
    longFormParagraphs: [
      'Generic OCR tools treat an Indian tax invoice like a plain text document, leaving article assistants to fix shifted columns, misread 15-character GSTINs, and unbalanced tax rows. CA Saarthi AI is engineered specifically around Indian Chartered Accountant firm workflows—combining hybrid extraction (PDF X/Y coordinate parsing, 2.0x High-DPI contrast enhancement, AI Vision, and local English + Hindi Tesseract fallback) with deterministic GST audit controls.',
      'Every extracted bill is checked in real time by the CA Validation engine: 15-character Seller and Buyer GSTINs are verified against all 37 Indian state/UT codes (01–38), 10-character embedded PAN structure, and the Mod-36 check digit; line items are reconciled using BigInt fixed-point decimal arithmetic (`Qty × Rate − Discount = Taxable Value` and `Taxable + CGST + SGST + IGST + Cess + Round-Off = Grand Total`); and independent e-invoice QR code decoding cross-checks IRP QR fields against printed OCR text (with QR cryptographic signature status explicitly marked unverified).',
      'To protect client books, CA Saarthi AI isolates every client under a dedicated Client GSTIN Workspace (Legal Name, 15-digit GSTIN, PAN, and Financial Year) with Role-Based Access Control (Owner/CA, Reviewer, and Staff). Staff members scan and edit bills into "Pending Review", while Reviewers and Partners inspect side-by-side field evidence and mark bills "Approved" or "Rejected" with a timestamped audit trail.',
      'Once verified, the same client register powers your entire downstream compliance workflow without re-entry: match purchase books against GST portal GSTR-2B JSON or Excel files across 6 reconciliation statuses (and export a 7-sheet working paper), or generate downloadable TallyPrime XML purchase vouchers (with pre-export validation and optional Sundry Creditor ledger auto-creation), 2-sheet Excel (.xlsx) registers, Zoho Books CSV, Busy Accounting Excel, JSON, or SQL.',
    ],
    workflowSteps: [
      {
        title: '1. Select Client GSTIN Workspace & Upload Batch',
        detail:
          'Switch to the client’s isolated GSTIN workspace and upload PDFs (up to 10 pages per PDF, 20 MB workspace limit) or JPG/PNG/WEBP bill photos.',
      },
      {
        title: '2. Hybrid Bilingual OCR & Independent QR Cross-Check',
        detail:
          'Extracts PDF coordinate layers or 2.0x High-DPI visual text (`eng+hin`) and compares decoded e-invoice QR fields against printed OCR values.',
      },
      {
        title: '3. Deterministic GSTIN, Line-Item & Maker-Checker Audit',
        detail:
          'Validates 15-character GSTIN Mod-36 checksums, duplicate invoice numbers, and BigInt line-item tax math; routes flagged bills to Reviewer approval.',
      },
      {
        title: '4. Reconcile GSTR-2B & Export TallyPrime XML or Excel',
        detail:
          'Match approved bills against portal GSTR-2B JSON/Excel (7-sheet report) and export TallyPrime XML vouchers, Excel (.xlsx), Zoho CSV, or Busy Excel.',
      },
    ],
    keyCapabilities: [
      {
        title: '15-Character GSTIN Mod-36 & State Code Verification',
        description:
          'Automatically checks Indian GSTIN structure (State Code 01–38 + PAN + Entity + Z + Mod-36 Check Digit) and flags Seller vs. Buyer GSTIN swaps.',
      },
      {
        title: 'Deterministic Line-Item & Tax Math Reconciliation',
        description:
          'Reconstructs multi-page HSN/SAC tables, handles before-tax/after-tax discounts, tax-inclusive pricing, Credit Notes, Cess, and Round-Off without float drift.',
      },
      {
        title: 'Client-Wise Workspaces & Maker-Checker Approval',
        description:
          'Isolates bills, Tally ledger mappings, and GSTR-2B runs per client GSTIN, with Staff, Reviewer, and Owner/CA roles and per-bill audit trails.',
      },
      {
        title: 'TallyPrime XML, Excel, Zoho, Busy & GSTR-2B Integration',
        description:
          'Download validated TallyPrime XML vouchers (`Alt + O > Import > Vouchers`), 2-sheet Excel registers, or 7-sheet GSTR-2B reconciliation workbooks.',
      },
    ],
    extractedFields: [
      'Supplier / Party Name & State',
      '15-Digit Seller GSTIN (Mod-36 Verified)',
      'Buyer Name & 15-Digit Buyer GSTIN',
      'Invoice Number, Bill Date & Voucher Type',
      '64-Char e-Invoice IRN, e-Way Bill & QR Fields',
      'Line-Item HSN/SAC, Qty, UOM, Rate & Discount',
      'Taxable Value, CGST, SGST, IGST & Cess (₹)',
      'Other Charges, Round-Off & Grand Total (₹)',
      'Per-Field Provenance & Verbatim Raw Text',
    ],
    caUseCases: [
      'Monthly B2B Purchase Register preparation and GSTR-2B ITC reconciliation before GSTR-3B filing',
      'Generating pre-validated TallyPrime XML purchase and credit note vouchers across multiple client companies',
      'Statutory & Tax Audit (Section 44AB) voucher vouching with side-by-side image/PDF preview and field evidence',
      'Digitizing legacy paper invoice box files into searchable Excel workbooks and verbatim text transcripts',
    ],
    faqs: [
      {
        question: 'Does CA Saarthi AI publish a fixed OCR accuracy percentage?',
        answer:
          'No. Real-world extraction accuracy depends on document print clarity, scan resolution, and layout complexity. Instead of unverified marketing claims, CA Saarthi AI includes a built-in Ground-Truth Accuracy Test tool in the QA & API tab so your firm can measure exact field-level accuracy on your own sample invoices.',
      },
      {
        question: 'How does CA Saarthi AI handle multi-page PDFs and PDFs containing multiple invoices?',
        answer:
          'Single-invoice PDFs up to 10 pages are processed sequentially page-by-page with cross-page line-item continuation (11+ page PDFs are explicitly rejected rather than silently truncated). If a single PDF contains multiple distinct invoices or an unresolved boundary/QR mismatch, saving is blocked so combined data never enters your Master Sheet or Tally export.',
      },
      {
        question: 'Does OCR require Chartered Accountant review before Tally import or GST filing?',
        answer:
          'Yes. CA Saarthi AI is a human-in-the-loop pre-accounting workspace that flags GSTIN checksum, duplicate, QR/OCR mismatch, and tax math exceptions for side-by-side verification before exporting to TallyPrime or filing GST returns.',
      },
    ],
  },

  '/gst-invoice-data-extraction': {
    slug: 'gst-invoice-data-extraction',
    path: '/gst-invoice-data-extraction',
    badge: 'GST Compliance & Reconciliation',
    h1: 'Automated GST Invoice Data Extraction',
    subtitle:
      'Extract Seller GSTIN, Buyer GSTIN, HSN/SAC codes, Taxable Value, and CGST/SGST/IGST breakups from B2B and B2C invoices. Built for accurate GSTR-1, GSTR-2B, and GSTR-3B working papers.',
    metaTitle: 'Automated GST Invoice Data Extraction | CA Saarthi AI',
    metaDescription:
      'Extract Seller GSTIN, Buyer GSTIN, invoice number, HSN codes, and CGST/SGST/IGST splits from PDF and image bills automatically. Start scanning now.',
    primaryKeywords: [
      'GST invoice data extraction',
      'extract GSTIN from PDF invoice',
      'GSTR-2B purchase register automation',
      'HSN code invoice extractor India',
    ],
    problemStatement:
      'A single typo in a 15-character GSTIN or misread CGST/IGST split can lead to GSTR-2B mismatches, blocked Input Tax Credit (ITC), and compliance notices for your clients.',
    workflowSteps: [
      {
        title: '1. Drop B2B or Retail GST Invoices',
        detail: 'Upload single or multi-page tax invoices in PDF, JPG, or PNG format.',
      },
      {
        title: '2. Structured GST Field Parsing',
        detail: 'Separates Supplier GSTIN from Buyer GSTIN and identifies intra-state (CGST+SGST) vs inter-state (IGST) tax.',
      },
      {
        title: '3. Supplier-Wise Summary Aggregation',
        detail:
          'Group all scanned bills by Seller GSTIN to view invoice counts, total taxable value, and total GST per vendor.',
      },
      {
        title: '4. Download Audit-Ready GST Sheets',
        detail: 'Export directly to Excel (.xlsx) or CSV for GSTR-2B reconciliation and working paper documentation.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Real-Time GSTIN Regex & PAN Extraction',
        description:
          'Validates the 2-digit Indian state code (01 to 38) and embedded 10-character PAN inside every extracted GSTIN.',
      },
      {
        title: 'Tax Math Consistency Engine',
        description:
          'Automatically checks whether Taxable Value + CGST + SGST + IGST minus Discount equals the Invoice Grand Total.',
      },
      {
        title: 'Supplier-Wise / GSTIN-Wise Rollup',
        description:
          'Consolidates multiple bills from the same vendor into a clean party-wise summary for faster GSTR-2B comparison.',
      },
      {
        title: 'Custom Dynamic Header & Item Columns',
        description:
          'Capture industry-specific fields such as E-Way Bill No, Vehicle No, Batch No, or Drug License No.',
      },
    ],
    extractedFields: [
      '15-Digit Seller GSTIN & State Name',
      '15-Digit Buyer GSTIN',
      'Tax Invoice Number & Date (YYYY-MM-DD)',
      'Place of Supply & Voucher Category',
      'Line-Item HSN / SAC Codes',
      'Taxable Subtotal (₹)',
      'CGST, SGST & IGST Breakup (₹)',
      'Total Tax & Grand Total (₹)',
    ],
    caUseCases: [
      'Reconciling physical purchase invoices against GSTR-2B portal downloads',
      'Segregating B2B registered purchases from B2C unregistered expenses',
      'Preparing HSN-wise summary tables for GSTR-1 filing',
      'Identifying missing GSTINs or invalid tax calculations before return lock',
    ],
    faqs: [
      {
        question: 'How does CA Saarthi AI distinguish between Seller GSTIN and Buyer GSTIN on an invoice?',
        answer:
          'The extraction engine analyzes document layout positions (top vendor header vs "Bill To / Buyer" block) so the supplier’s GSTIN is mapped to Seller GSTIN and the client’s GSTIN is mapped to Buyer GSTIN.',
      },
      {
        question: 'What happens if an invoice does not have a GSTIN?',
        answer:
          'CA Saarthi AI flags the bill as "Unregistered / B2C" in the CA Validation panel so your team knows ITC is not applicable on that voucher.',
      },
    ],
  },

  '/pdf-invoice-to-excel': {
    slug: 'pdf-invoice-to-excel',
    path: '/pdf-invoice-to-excel',
    badge: 'PDF Invoice to Excel (.XLSX) Converter for GST & Accounting',
    h1: 'Convert PDF Invoices to Excel (.XLSX) for GST Accounting',
    subtitle:
      'Stop copy-pasting broken tables from PDFs. Turn digital ERP PDFs, scanned multi-page PDF invoices (up to 10 pages per file), and bill photos into structured, formula-ready 2-sheet Excel (.xlsx) workbooks with 15-digit GSTIN validation and automatic column totals.',
    metaTitle: 'Invoice PDF to Excel Converter (.XLSX) | CA Saarthi AI',
    metaDescription:
      'Convert PDF purchase invoices and scanned GST bills into structured Excel (.xlsx) sheets (1 Bill = 1 Row or HSN line items). Up to 10 pages/PDF. Try free.',
    primaryKeywords: [
      'invoice pdf to excel',
      'PDF invoice to Excel converter',
      'convert GST PDF bill to Excel',
      'purchase bill PDF to spreadsheet India',
      'multi-page PDF invoice to Excel extractor',
    ],
    problemStatement:
      'Generic PDF-to-Excel converters dump misaligned text into random merged cells, split multi-line item descriptions into separate broken rows, and ignore Indian GST fields—forcing accountants to spend more time cleaning up the spreadsheet than typing the bill from scratch.',
    longFormParagraphs: [
      'When Indian CA firms and accounting teams search for an invoice PDF to Excel converter, they need an accounting-ready purchase register—not a raw visual table dump. CA Saarthi AI extracts structured GST invoice headers and line-item tables from both native digital PDFs (via PDF.js X/Y coordinate text-layer reconstruction) and scanned image-only PDFs (via sequential 2.0x High-DPI page rendering, AI Vision, and English + Hindi Tesseract fallback).',
      'Actual Enforced File & Page Limits: The workspace accepts `.pdf`, `.jpg`, `.jpeg`, `.png`, and `.webp` uploads up to 20 MB per file in the browser workspace (and up to 15 MB per REST API payload). Multi-page PDF invoices are processed sequentially from Page 1 up to 10 pages per PDF (`DEFAULT_MAX_PDF_PAGES = 10`), with cross-page line-item continuation and repeated table-header deduplication. Any PDF exceeding 10 pages is explicitly rejected with a clear page-limit message rather than being silently truncated.',
      'Actual Exported Excel Workbook Structure: Clicking "Download Excel (.XLSX)" generates `CA_Saarthi_AI_Bills_YYYY-MM-DD.xlsx` containing 2 worksheets: Sheet 1 (`CASaarthiAI_Bills_Sheet`) holds your structured accounting rows followed by an automatic `GRAND TOTAL (N Bills)` summary row across all numeric columns (Taxable Value, CGST, SGST, IGST, Total GST, Discount, and Grand Total), and Sheet 2 (`Exact_Extracted_Text`) stores the verbatim extracted OCR text alongside each bill’s file name, date, invoice number, Seller GSTIN, and total for audit trail verification.',
      'You can switch instantaneously between two row architectures before exporting: "1 Bill = 1 Row" (ideal for consolidated purchase registers, with automatic horizontal `Product 1`, `Product 2`... column expansion) or "CA Detailed Line-Item Rows" (1 row per HSN/SAC product line with Qty, Unit, Rate, Discount, Taxable Value, GST %, CGST, SGST, IGST, and Line Total). You can also upload an existing `.xlsx` workbook to append newly scanned PDF bills or export the same batch directly to Busy Accounting Excel, Zoho Books CSV, or TallyPrime XML.',
    ],
    workflowSteps: [
      {
        title: '1. Upload Digital or Scanned PDF Invoices (Up to 10 Pages / 20 MB)',
        detail:
          'Drop single or batch `.pdf`, `.jpg`, `.png`, or `.webp` purchase bills into the Scanner or Batch Processing Queue.',
      },
      {
        title: '2. Coordinate + High-DPI Table & GST Field Extraction',
        detail:
          'Reads X/Y text coordinates from digital PDFs, runs 2.0x High-DPI OCR on scanned pages, and validates 15-digit Seller/Buyer GSTINs and line-item math.',
      },
      {
        title: '3. Choose 1-Bill-Per-Row or HSN Line-Item Excel Layout',
        detail:
          'Toggle between "1 Bill = 1 Row" (with Product 1..N columns) and "CA Detailed Line-Item Rows", or customize columns with the Column Picker.',
      },
      {
        title: '4. Download 2-Sheet .XLSX or Append to Existing Excel',
        detail:
          'Export `CA_Saarthi_AI_Bills_YYYY-MM-DD.xlsx` (`CASaarthiAI_Bills_Sheet` + `Exact_Extracted_Text`) or append rows into an existing `.xlsx` register.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Two-Sheet Audit-Ready .XLSX Output',
        description:
          'Every download includes `CASaarthiAI_Bills_Sheet` (structured numeric columns + `GRAND TOTAL` sum row) and `Exact_Extracted_Text` (verbatim OCR audit trail).',
      },
      {
        title: '1 Bill = 1 Row OR Detailed HSN Line-Item Rows',
        description:
          'Keep your purchase register compact with 1 row per invoice (and dynamic Product 1..N columns) or expand every HSN/SAC item into its own accounting row.',
      },
      {
        title: 'Append to Existing Excel (.XLSX) Register',
        description:
          'Import your existing `.xlsx` purchase sheet into the workspace and append newly scanned PDF bills without breaking column order.',
      },
      {
        title: 'Up to 10-Page Sequential PDF Continuation',
        description:
          'Extracts multi-page invoices up to 10 pages per PDF with repeated header deduplication, and explicitly blocks multi-invoice combined PDFs from corrupting your sheet.',
      },
    ],
    extractedFields: [
      'Bill / File Name & Bill Date (YYYY-MM-DD)',
      'Invoice Number & Voucher Type',
      'Shop / Supplier Name & 15-Digit Seller GSTIN',
      'Buyer Name, 15-Digit Buyer GSTIN & Place of Supply',
      'Line Items (HSN/SAC, Qty, UOM, Rate, Discount, GST %)',
      'Product 1, Product 2... Product N Columns (in 1-Bill-per-Row mode)',
      'Taxable Subtotal, CGST, SGST, IGST & Cess (Numeric Cells)',
      'Grand Total with Automatic GRAND TOTAL Footer Row',
    ],
    caUseCases: [
      'Converting monthly supplier PDF tax invoices and multi-page statements into a clean Excel purchase register',
      'Preparing structured purchase books in Excel to run 6-status GSTR-2B reconciliation',
      'Appending weekly client PDF bill batches into a running monthly or quarterly `.xlsx` workbook',
      'Exporting Busy Accounting `.xlsx`, Zoho Books `.csv`, or TallyPrime `.xml` from the same scanned PDF batch',
    ],
    faqs: [
      {
        question: 'What file formats, page counts, and file size limits are supported for PDF to Excel conversion?',
        answer:
          'CA Saarthi AI accepts `.pdf`, `.jpg`, `.jpeg`, `.png`, and `.webp` files up to 20 MB in the workspace (15 MB per REST API call). Multi-page PDFs are supported up to 10 pages per file (`DEFAULT_MAX_PDF_PAGES = 10`); PDFs with 11 or more pages are explicitly rejected rather than truncated.',
      },
      {
        question: 'What worksheets are inside the downloaded Excel (.xlsx) file?',
        answer:
          'The exported workbook (`CA_Saarthi_AI_Bills_YYYY-MM-DD.xlsx`) contains 2 sheets: `CASaarthiAI_Bills_Sheet` (your structured purchase register with numeric tax columns and a `GRAND TOTAL` summary row) and `Exact_Extracted_Text` (the verbatim OCR text for every bill).',
      },
      {
        question: 'Why does standard copy-paste from PDF to Excel fail on GST invoices?',
        answer:
          'PDF files store text as positioned graphics rather than spreadsheet cells. CA Saarthi AI reconstructs horizontal baselines using X/Y coordinate buckets and deterministic GST math reconciliation so quantities, rates, HSN codes, and CGST/SGST/IGST amounts land in the exact numeric columns.',
      },
      {
        question: 'Can I also convert the same PDF invoices into TallyPrime XML or reconcile them with GSTR-2B?',
        answer:
          'Yes. Once your PDF bills are in the Master Sheet, you can immediately match them against portal GSTR-2B JSON/Excel files in the GSTR-2B Reconciliation tab or export them to TallyPrime XML vouchers.',
      },
    ],
  },

  '/bulk-invoice-processing': {
    slug: 'bulk-invoice-processing',
    path: '/bulk-invoice-processing',
    badge: 'High-Volume Batch Automation',
    h1: 'Batch Invoice Upload & Processing Queue',
    subtitle:
      'Upload multiple client invoices back-to-back in a single session. Automatically extract, validate, and merge dozens of PDFs and images into one unified accounting register.',
    metaTitle: 'Bulk Invoice Processing & Batch OCR | CA Saarthi AI',
    metaDescription:
      'Upload and process dozens of PDF and image GST invoices in bulk with per-file progress tracking and unified Excel or XML export. Try batch upload.',
    primaryKeywords: [
      'bulk invoice processing India',
      'batch bill scanner for CA',
      'merge multiple invoices to Excel',
      'high volume invoice data entry automation',
    ],
    problemStatement:
      'During peak compliance weeks between the 1st and 20th of every month, CA firms receive folders containing dozens or hundreds of mixed-format bills (PDFs, JPEGs, PNGs) that cannot be processed one-by-one with slow manual tools.',
    workflowSteps: [
      {
        title: '1. Multi-Select Files in One Click',
        detail: 'Use multi-file upload to queue multiple PDF and image bills simultaneously.',
      },
      {
        title: '2. Sequential Non-Blocking Extraction',
        detail:
          'Each document is rendered, OCR-scanned, and parsed sequentially with live progress tracking and memory cleanup.',
      },
      {
        title: '3. Instant Auto-Append to Master Sheet',
        detail:
          'Every processed bill slides into your Master Excel Sheet automatically with a "NEW" indicator badge.',
      },
      {
        title: '4. Batch Audit & One-Click Export',
        detail:
          'Review duplicate alerts and supplier summaries across the entire batch, then export once to `.xlsx`, `.csv`, `.json`, or `.sql`.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Zero-Reload Back-to-Back Scanning',
        description:
          'Engineered with automatic canvas memory cleanup and AbortController safeguards so uploading 2nd, 5th, or 20th files never freezes the browser.',
      },
      {
        title: 'Mixed Format Batching',
        description:
          'Combine scanned PDFs, digital PDFs, JPG camera photos, and PNG screenshots in the same batch without pre-sorting.',
      },
      {
        title: 'Cross-Batch Duplicate Detection',
        description:
          'Flags if the same invoice number from the same supplier was accidentally uploaded twice in a client folder.',
      },
      {
        title: 'Unified Multi-Format Export',
        description:
          'Export the entire consolidated batch to Excel (.xlsx), CSV, JSON, or relational SQL (`CREATE TABLE` + `INSERT INTO`).',
      },
    ],
    extractedFields: [
      'Batch File Name & Timestamp',
      'Supplier Name & GSTIN',
      'Invoice Number & Date',
      'Line Items & Dynamic Product Columns',
      'Taxable Subtotal, CGST, SGST, IGST',
      'Grand Total & Batch Column Sums',
    ],
    caUseCases: [
      'Processing monthly client folders shared over Google Drive, Email, or WhatsApp',
      'Clearing backlog book-keeping for quarterly GST return filers',
      'Consolidating multi-branch retail expense bills into a central register',
      'Generating SQL insert scripts for custom practice management databases',
    ],
    faqs: [
      {
        question: 'Do I need to refresh the page between uploading different bills?',
        answer:
          'Never. CA Saarthi AI is specifically architected for continuous multi-file and back-to-back uploads in the same workspace session.',
      },
      {
        question: 'Can I filter or search bills after processing a bulk batch?',
        answer:
          'Yes. You can filter by date or search by shop name, invoice number, GSTIN, or product name directly in the Merged Excel Sheet.',
      },
    ],
  },

  '/invoice-automation-for-accountants': {
    slug: 'invoice-automation-for-accountants',
    path: '/invoice-automation-for-accountants',
    badge: 'Accounting & Bookkeeping Automation',
    h1: 'Invoice Automation for Accountants',
    subtitle:
      'Replace repetitive voucher entry with intelligent document capture, human-in-the-loop verification, and instant spreadsheet & SQL generation.',
    metaTitle: 'Invoice Automation for Accountants | CA Saarthi AI',
    metaDescription:
      'Eliminate manual voucher entry for accountants and tax consultants with side-by-side OCR review, GST validation, and Excel export. Automate today.',
    primaryKeywords: [
      'invoice automation for accountants',
      'automated bookkeeping India',
      'accounting data entry automation software',
      'AI tool for tax consultants India',
    ],
    problemStatement:
      'Skilled accountants and tax professionals shouldn’t spend hours of their monthly compliance schedule manually typing invoice numbers and item descriptions from paper bills into spreadsheets.',
    workflowSteps: [
      {
        title: '1. Capture Invoices from Any Source',
        detail: 'Upload PDFs, images, or scan receipt QR codes using your webcam or mobile camera.',
      },
      {
        title: '2. Human-in-the-Loop Side-by-Side Review',
        detail:
          'Inspect the high-resolution document preview alongside editable header fields and line-item rows.',
      },
      {
        title: '3. Dynamic Schema Adaptation',
        detail:
          'Add custom header or item columns on the fly when dealing with specialized pharma, textile, or hardware invoices.',
      },
      {
        title: '4. Analytics & Multi-Format Export',
        detail:
          'Visualize monthly spending and GST trends on the interactive dashboard and export structured registers.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Side-by-Side Visual & Data Editor',
        description:
          'View the original invoice image/PDF on the left while editing any extracted field or product row on the right.',
      },
      {
        title: 'QR Code & UPI Receipt Parser',
        description:
          'Scan B2B e-invoice QR payloads or UPI payment QR codes directly via camera or image upload.',
      },
      {
        title: 'Monthly Spend & GST Analytics Dashboard',
        description:
          'Interactive Area and Bar charts break down monthly Taxable Value, GST outflow, and Grand Total spend.',
      },
      {
        title: 'Dual Persistence (Local + Workspace Store)',
        description:
          'Your scanned bills and custom column presets persist automatically across browser sessions.',
      },
    ],
    extractedFields: [
      'Vendor / Party Name & GSTIN',
      'Voucher Type & Payment Mode (Cash/UPI/Bank)',
      'Invoice Number & Date',
      'Line Items (Qty, Rate, HSN, GST %, Line Total)',
      'Custom Extra Header & Item Attributes',
      'Net Subtotal, Tax & Grand Total',
    ],
    caUseCases: [
      'Outsourced bookkeeping and virtual CFO services for startups and MSMEs',
      'Expense reimbursement verification for corporate finance teams',
      'Preparing monthly management information system (MIS) spend charts',
      'Rapid client onboarding when historical purchase registers are incomplete',
    ],
    faqs: [
      {
        question: 'Can accountants edit extracted values before adding a bill to the master sheet?',
        answer:
          'Yes. Every extracted field—including shop name, GSTIN, invoice date, and individual product quantities or rates—is 100% editable in real time.',
      },
      {
        question: 'Does CA Saarthi AI include built-in sample bills to test the workflow?',
        answer:
          'Yes. You can load realistic sample GST invoices and retail bills directly in the workspace or upload your own client files immediately.',
      },
    ],
  },

  '/document-scanning-software': {
    slug: 'document-scanning-software',
    path: '/document-scanning-software',
    badge: 'Verbatim OCR & Document Digitization',
    h1: 'Document Scanning Software for CA Firms',
    subtitle:
      'Extract verbatim readable text and structured tables from scanned PDFs, tilted photos, and bilingual English + Hindi financial documents.',
    metaTitle: 'Document Scanning Software for CA Firms | CA Saarthi AI',
    metaDescription:
      'High-DPI document scanning software with English and Hindi OCR for CA firms. Extract verbatim text (.txt) and structured Excel tables. Scan a file.',
    primaryKeywords: [
      'document scanning software India',
      'PDF and image to text converter',
      'English Hindi OCR software for bills',
      'financial document digitization tool',
    ],
    problemStatement:
      'Financial notices, rent agreements, composite bills, and legacy scanned PDFs often trap critical numbers inside unsearchable images or low-contrast scans.',
    workflowSteps: [
      {
        title: '1. Upload Any PDF or Image Document',
        detail:
          'Workspace accepts .PDF, .JPG, .JPEG, .PNG, and .WEBP files up to 20 MB per file and up to 10 pages per PDF sequentially (11+ page PDFs rejected without silent truncation). Guest cloud demo is capped at 4 MB / 1 image per request (2 req/min, 3 cloud scans/day, 2 concurrent/instance) before local browser OCR fallback; signed-in workspace allows up to 15 MB per cloud request (30 req/min, 3 concurrent/instance). Homepage quick demo sends 1 uploaded image/file (<= 4 MB payload) with image-only local fallback.',
      },
      {
        title: '2. 2.0x High-DPI Canvas Contrast Enhancement',
        detail:
          'Extracts embedded PDF coordinate text sequentially first (up to 10 pages/PDF), renders 1.0x page preview thumbnails (up to 10 pages/PDF), and renders 2.0x High-DPI contrast-enhanced images one page canvas at a time only for scanned pages lacking >= 25 embedded chars (up to 10 pages/PDF).',
      },
      {
        title: '3. Verbatim Text + Structured Table Extraction',
        detail:
          'Forwards 1 rendered page image at a time sequentially from the workspace UI to Cloud OCR (/api/extract-document; 25s timeout, 1 transient retry) with automatic per-page local Tesseract (eng+hin) fallback (up to 10 pages/PDF) to produce verbatim text and structured fields.',
      },
      {
        title: '4. Copy Text, Download .TXT, or Export .XLSX',
        detail:
          'Copy raw text in one click, download `.txt` archives, or merge structured data into Excel and SQL.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Verbatim Text Output Box',
        description:
          'Every scanned document produces a clean, editable raw text transcript that can be copied or downloaded as a `.txt` file.',
      },
      {
        title: 'Deep Enhance Re-Scan Control',
        description:
          'Trigger an on-demand local browser Tesseract OCR pass (eng+hin) sequentially across up to 10 rendered pages whenever a scanned document has faint or complex typography.',
      },
      {
        title: 'Multi-Page PDF Navigation',
        description:
          'Flip through rendered pages right inside the preview pane while reviewing page-segmented extracted text.',
      },
      {
        title: 'Permanent Verbatim Text History',
        description:
          'Access all previously scanned documents in the Exact Text History tab to re-copy or download transcripts anytime.',
      },
    ],
    extractedFields: [
      'Complete Verbatim Page-by-Page Text',
      'Document Type Classification (Bill vs Normal Document)',
      'Page Count & OCR Language Metadata',
      'OCR Confidence Score (%)',
      'Structured Invoice & Line-Item Fields (when applicable)',
    ],
    caUseCases: [
      'Digitizing scanned GST notices, assessment orders, and legal deeds into editable text',
      'Extracting text from bilingual Hindi + English mandi and transport receipts',
      'Creating searchable text archives alongside Excel purchase registers',
      'Verifying raw OCR text against structured spreadsheet rows during audit review',
    ],
    faqs: [
      {
        question: 'Can I use CA Saarthi AI just to extract plain text from a PDF or image?',
        answer:
          'Absolutely. Every upload immediately populates the "Exact Image / PDF to Text Output" panel with one-click Copy and `.TXT` download buttons.',
      },
      {
        question: 'Does it support Hindi (Devanagari) text extraction?',
        answer:
          'Yes. The client-side OCR engine is configured with bilingual `eng+hin` support to read both English and Devanagari script.',
      },
    ],
  },

  '/gst-invoice-to-tally': {
    slug: 'gst-invoice-to-tally',
    path: '/gst-invoice-to-tally',
    badge: 'TallyPrime XML Voucher Import',
    h1: 'Convert GST Invoices to TallyPrime XML Vouchers Automatically',
    subtitle:
      'Extract supplier GSTIN, invoice number, date, taxable value, and CGST/SGST/IGST splits from PDF or photo bills and generate TallyPrime-ready XML purchase vouchers in one click.',
    metaTitle: 'Convert GST Invoice to TallyPrime XML | CA Saarthi AI',
    metaDescription:
      'Convert PDF and photo GST purchase bills directly into TallyPrime XML vouchers with party ledger auto-creation and GST audit checks. Export XML now.',
    primaryKeywords: [
      'GST invoice to Tally XML',
      'import PDF invoice into TallyPrime',
      'purchase bill to Tally converter India',
      'CA firm Tally automation software',
    ],
    problemStatement:
      'Every month, article assistants and junior accountants in Indian CA firms spend days manually keying purchase vouchers into TallyPrime—selecting party ledgers, typing 16-character invoice numbers, splitting taxable amounts, and matching CGST, SGST, IGST, and round-off entries.',
    longFormParagraphs: [
      'Manual purchase voucher entry in TallyPrime is one of the most time-consuming bottlenecks in an Indian Chartered Accountant practice. Whether a client submits digital ERP PDFs, multi-page distributor bills, or WhatsApp photographs of paper invoices, someone has to verify the 15-character supplier GSTIN, check whether the transaction is intra-state (CGST + SGST) or inter-state (IGST), and ensure the ledger totals balance to the exact rupee.',
      'CA Saarthi AI eliminates repetitive voucher typing by combining hybrid OCR extraction with a purpose-built TallyPrime XML generator. When you upload a single bill or a batch of client invoices, CA Saarthi AI extracts the supplier name, Seller GSTIN, invoice number, invoice date, HSN/SAC line items, taxable subtotal, CGST, SGST, IGST, other charges, and round-off automatically.',
      'Before generating the XML file, CA Saarthi AI runs a deterministic Pre-Export Validation check. Any voucher with a missing invoice number, unrecognized date, invalid 15-digit GSTIN format/checksum, or tax math variance is flagged on the validation screen with a "Fix Now" link or an option to skip blocked bills. This ensures broken vouchers never pollute your client’s Tally company data.',
      'In the Tally Settings panel, you can map your exact TallyPrime Company Name, Purchase Ledger Name, Input CGST, Input SGST, Input IGST, and Round-Off ledger names per client. You can also enable "Auto-create missing party ledgers", which embeds `<LEDGER ACTION="Create">` master blocks under Sundry Creditors with the supplier’s GSTIN and State Name right inside the XML envelope so TallyPrime imports vouchers cleanly on the first attempt.',
    ],
    workflowSteps: [
      {
        title: '1. Upload PDF or Photo Purchase Bills',
        detail: 'Drop single or bulk GST invoices into your client workspace.',
      },
      {
        title: '2. Configure Client Tally Ledger Names',
        detail:
          'Set your TallyPrime company name, purchase ledger, CGST/SGST/IGST ledgers, and enable auto-creation of missing party ledgers.',
      },
      {
        title: '3. Run Pre-Export GST & Math Validation',
        detail:
          'Review and fix any bills flagged for missing invoice numbers, invalid GSTINs, or tax math mismatches before export.',
      },
      {
        title: '4. Import XML in TallyPrime (Alt + O > Import > Vouchers)',
        detail:
          'Download the `.xml` file with properly signed Debit/Credit (`ISDEEMEDPOSITIVE`) ledger entries and import directly into TallyPrime.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Standards-Compliant TallyPrime XML Envelope',
        description:
          'Generates `ENVELOPE > HEADER > BODY > IMPORTDATA > Vouchers` with YYYYMMDD dates, bill allocations, and XML character escaping.',
      },
      {
        title: 'Auto-Create Missing Supplier Ledgers',
        description:
          'Optionally includes `<LEDGER>` master messages under Sundry Creditors with `PARTYGSTIN` and `LEDSTATENAME` so new vendors never fail import.',
      },
      {
        title: 'Pre-Export Validation Gate',
        description:
          'Lists any blocked bills (missing date/invoice no, invalid GSTIN, tax mismatch) with one-click "Fix Now" or "Skip & Export Valid Bills".',
      },
      {
        title: 'Also Supports Zoho Books CSV & Busy Excel',
        description:
          'Need to import into Zoho Books or Busy Accounting instead of Tally? Export mapped CSV and `.xlsx` files from the same menu.',
      },
    ],
    extractedFields: [
      'DATE (YYYYMMDD) & VOUCHERNUMBER',
      'REFERENCE (Original Supplier Invoice No)',
      'PARTYLEDGERNAME & PARTYGSTIN',
      'Party Credit Entry (Grand Total)',
      'Purchase Debit Entry (Net Taxable Value)',
      'Separate CGST, SGST & IGST Debit Entries',
      'Automatic Round-Off & Other Charges Entries',
    ],
    caUseCases: [
      'Importing monthly B2B purchase registers into TallyPrime before GSTR-3B filing',
      'Onboarding backlog client books for annual tax audit (Section 44AB)',
      'Standardizing ledger names across multiple article assistants and staff members',
      'Exporting only Reviewer/Owner-Approved bills into Tally books',
    ],
    faqs: [
      {
        question: 'How do I import the downloaded XML file into TallyPrime?',
        answer:
          'Open your client company in TallyPrime, press Alt + O (Import) > Vouchers, select the XML file exported from CA Saarthi AI, and press Enter.',
      },
      {
        question: 'What if a supplier ledger does not exist in TallyPrime yet?',
        answer:
          'Keep "Auto-create missing party ledgers" enabled in Tally Settings. CA Saarthi AI will include the LEDGER creation nodes under Sundry Creditors with the supplier GSTIN in the same XML file.',
      },
      {
        question: 'Does it handle round-off differences between taxable + tax and grand total?',
        answer:
          'Yes. Any rounding difference is automatically posted to your configured Round-Off ledger with the correct Debit or Credit sign (`ISDEEMEDPOSITIVE`) so the voucher always balances.',
      },
    ],
  },

  '/gstr-2b-reconciliation-excel': {
    slug: 'gstr-2b-reconciliation-excel',
    path: '/gstr-2b-reconciliation-excel',
    badge: 'GSTR-2B vs Purchase Books Matching',
    h1: 'GSTR-2B Reconciliation in Excel',
    subtitle:
      'Match your scanned purchase register against GST portal GSTR-2B JSON or Excel files in seconds. Identify Eligible ITC, ITC at Risk, Amount Mismatches, and Unbooked 2B bills automatically.',
    metaTitle: 'GSTR-2B Reconciliation Excel Tool | CA Saarthi AI',
    metaDescription:
      'Match your purchase register against GST portal GSTR-2B JSON or Excel files with 6-status classification and multi-sheet Excel export. Reconcile now.',
    primaryKeywords: [
      'GSTR-2B reconciliation Excel',
      'reconcile purchase register with GSTR-2B JSON',
      'ITC reconciliation tool for CA firms',
      'GSTR-2B vs books matching software',
    ],
    problemStatement:
      'Under current GST rules, Input Tax Credit (ITC) can only be claimed in GSTR-3B if the supplier invoice appears in GSTR-2B. Reconciling hundreds of purchase bills against portal JSON or Excel downloads using manual VLOOKUPs breaks whenever suppliers add prefixes, slashes, or leading zeros to invoice numbers.',
    longFormParagraphs: [
      'Manual VLOOKUP reconciliation in Excel fails on real-world Indian GST data because suppliers frequently format invoice numbers differently when filing GSTR-1—for example, `INV/2026-27/0042` on the printed bill might appear as `INV2627-42` or `042` in GSTR-2B. Additionally, small rounding variances of ₹0.50 or ₹1.00 cause exact-match formulas to reject valid vouchers.',
      'CA Saarthi AI includes a dedicated GSTR-2B Reconciliation workspace designed specifically for Indian CA firms and GST practitioners. You can upload the official GSTR-2B JSON file or Excel workbook downloaded directly from the GST portal, and CA Saarthi AI parses the B2B supplier invoices (Supplier GSTIN, Trade Name, Invoice No, Date, Taxable Value, IGST, CGST, SGST, and ITC Availability).',
      'Our two-pass matching engine first pairs records by Supplier GSTIN + Normalized Invoice Number (stripping spaces, slashes, hyphens, and leading zeros, case-insensitively). For remaining unmatched bills from the same supplier, it runs a fuzzy fallback on Invoice Amount (with a configurable rupee tolerance, default ₹1) and Date to catch probable invoice number typos.',
      'Every record is classified into one of 6 reconciliation statuses: Matched, Amount Mismatch, Date Mismatch, Invoice Number Mismatch (Probable), In Books but Not in GSTR-2B, and In GSTR-2B but Not in Books. You can add per-row audit notes, manually override match statuses, filter by tax period, and export a 7-sheet Excel reconciliation workbook containing a Summary sheet plus 6 status worksheets (Matched, Amount_Mismatch, Date_Mismatch, Inv_No_Mismatch, In_Books_Not_2B, and In_2B_Not_Books).',
    ],
    workflowSteps: [
      {
        title: '1. Scan or Import Client Purchase Bills',
        detail: 'Build your purchase register by scanning PDF/image invoices or importing an existing Excel sheet.',
      },
      {
        title: '2. Upload Portal GSTR-2B JSON or Excel',
        detail: 'Drop the GSTR-2B `.json` or `.xlsx` file downloaded from the GST portal into the GSTR-2B Reconciliation tab.',
      },
      {
        title: '3. Review 6-Status Match & ITC Summary Cards',
        detail:
          'Inspect Total ITC as per Books vs. GSTR-2B, ITC at Risk, and side-by-side differences with configurable rupee tolerance.',
      },
      {
        title: '4. Export 7-Sheet Reconciliation Excel',
        detail:
          'Download a 7-sheet `.xlsx` workbook with a Summary tab plus 6 status worksheets: Matched, Amount_Mismatch, Date_Mismatch, Inv_No_Mismatch, In_Books_Not_2B, and In_2B_Not_Books.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Dual GSTR-2B JSON & Excel Parser',
        description:
          'Reads both official GST portal JSON (`docdata.b2b`) and GSTR-2B Excel workbooks with clear error reporting.',
      },
      {
        title: 'Smart Invoice Normalization + Fuzzy Fallback',
        description:
          'Strips spaces, slashes, and leading zeros first, then falls back to GSTIN + Amount + Date matching to catch supplier typos.',
      },
      {
        title: 'Configurable Amount Tolerance (Default ₹1)',
        description:
          'Adjust the rounding tolerance in rupees so minor paise differences do not trigger false mismatch alerts.',
      },
      {
        title: '7-Sheet Excel Working Paper Export',
        description:
          'Generates a 7-sheet Excel report containing a Summary sheet plus 6 status tabs: Matched, Amount_Mismatch, Date_Mismatch, Inv_No_Mismatch, In_Books_Not_2B, and In_2B_Not_Books.',
      },
    ],
    extractedFields: [
      'Supplier GSTIN & Trade Name',
      'Books vs 2B Invoice Number & Date',
      'Books vs 2B Taxable Value & Variance (₹)',
      'Books vs 2B IGST, CGST, SGST & Total Tax Diff',
      '2B ITC Availability Flag (YES / NO)',
      'Per-Row CA Audit Note & Manual Override Status',
    ],
    caUseCases: [
      'Monthly GSTR-2B vs Purchase Register reconciliation before filing GSTR-3B',
      'Identifying suppliers who have not filed GSTR-1 ("In Books but Not in GSTR-2B") for client follow-up',
      'Catching unbooked purchase bills ("In GSTR-2B but Not in Books") to maximize legitimate ITC claims',
      'Preparing annual GSTR-9 / 9C ITC reconciliation working papers',
    ],
    faqs: [
      {
        question: 'Can I upload both GSTR-2B JSON and Excel files?',
        answer:
          'Yes. The GSTR-2B Reconciliation tab accepts both the raw `.json` file and `.xlsx` / `.xls` files downloaded from the GST portal.',
      },
      {
        question: 'What if a supplier typed the invoice number slightly differently in GSTR-1?',
        answer:
          'CA Saarthi AI normalizes punctuation and leading zeros automatically, and uses fuzzy matching on Supplier GSTIN + Amount + Date to flag probable Invoice Number Mismatches for one-click manual confirmation.',
      },
      {
        question: 'How is the exported Excel reconciliation report structured?',
        answer:
          'It generates a 7-sheet Excel workbook containing a Summary sheet (Total ITC as per Books vs. GSTR-2B, Eligible ITC, ITC at Risk, and status totals) followed by 6 dedicated status worksheets: Matched, Amount_Mismatch, Date_Mismatch, Inv_No_Mismatch, In_Books_Not_2B, and In_2B_Not_Books.',
      },
    ],
  },

  '/bulk-invoice-processing-for-ca': {
    slug: 'bulk-invoice-processing-for-ca',
    path: '/bulk-invoice-processing-for-ca',
    badge: 'CA Practice Batch Automation',
    h1: 'Bulk Invoice Processing for CA Firms',
    subtitle:
      'Process dozens of client PDFs and bill photos in a queued batch pipeline, organize registers client-by-client, enforce team review workflows, and export to TallyPrime or Excel.',
    metaTitle: 'Bulk Invoice Processing for CA Firms | CA Saarthi AI',
    metaDescription:
      'Manage bulk invoice scanning across multiple client GSTIN workspaces with maker-checker review queues and duplicate bill detection. Start a pilot.',
    primaryKeywords: [
      'bulk invoice processing for CA',
      'batch GST invoice scanner India',
      'multi-client accounting workspace for CA firms',
      'automate article assistant bill entry',
    ],
    problemStatement:
      'During peak GST compliance weeks (1st to 20th of every month), a typical CA practice handles dozens of clients—each sending 50 to 500 mixed PDF and image bills. Processing bills one at a time without client separation or maker-checker review leads to bottlenecks and filing errors.',
    longFormParagraphs: [
      'High-volume compliance in an Indian Chartered Accountant firm requires more than a single-file OCR widget. When clients share zip archives or WhatsApp folders containing hundreds of purchase bills, your team needs a structured batch pipeline that processes files reliably, tracks per-file progress, and keeps every client’s books strictly segregated.',
      'CA Saarthi AI is built around a Client-Wise Workspace architecture (`/users/{uid}/clients/{clientId}`). From the header switcher, your team can create, edit, or archive client profiles—recording the client’s Legal Name, 15-digit GSTIN, PAN, and Financial Year. Every batch scan, Master Sheet view, GSTR-2B reconciliation, and Tally XML export operates exclusively on the active client.',
      'Inside the workspace, the dedicated Batch Invoice Upload & Processing Queue lets staff drag and drop multiple PDFs and images at once. Each file shows an individual progress bar (0%–100%), stage label, and extracted summary. If any invoice has low OCR confidence, a missing invoice number, an invalid GSTIN, or a tax mismatch, CA Saarthi AI automatically marks it with a "Needs Review" flag so reviewers can filter the Review Queue immediately.',
      'Furthermore, CA Saarthi AI supports role-based Team Access (Owner/CA, Reviewer, and Staff). Staff members can upload bills and submit them for review (`Pending Review`), while only Owners and Reviewers can mark bills as `Approved` or `Rejected` (with a recorded rejection reason and full timestamped audit trail). By default, only Approved bills flow into TallyPrime XML exports and GSTR-2B reconciliations.',
    ],
    workflowSteps: [
      {
        title: '1. Select or Create the Client Workspace',
        detail: 'Switch to the target client (with their GSTIN, PAN, and Financial Year) in the header.',
      },
      {
        title: '2. Queue Multiple Invoices in Batch Upload',
        detail: 'Drop dozens of PDFs and images into the Batch Queue and track per-file progress bars in real time.',
      },
      {
        title: '3. Filter the Review Queue & Approve Bills',
        detail:
          'Reviewers inspect bills flagged as "Needs Review" or duplicate collisions and mark verified vouchers as Approved.',
      },
      {
        title: '4. Export Approved Register to Tally, Excel, Zoho, or Busy',
        detail:
          'Download TallyPrime XML, multi-sheet Excel, Zoho Books CSV, or Busy Excel for the client.',
      },
    ],
    keyCapabilities: [
      {
        title: 'Dedicated Batch Queue with Per-File Progress',
        description:
          'Monitor Queued, Scanning, Completed, and Error states with individual progress bars and one-click retry.',
      },
      {
        title: 'Client-Wise Isolation & Overview Dashboard',
        description:
          'Manage all firm clients with an overview of Bill Count, Total Taxable, Total GST, and Pending Review counts per client.',
      },
      {
        title: 'Maker-Checker Team Approval & Audit Trail',
        description:
          'Assign Owner, Reviewer, and Staff roles. Track who uploaded, edited, and approved every bill with timestamps.',
      },
      {
        title: 'Duplicate Invoice Resolution Modal',
        description:
          'Automatically detects duplicate `Invoice Number + Shop Name` entries and lets you Merge Items, Overwrite, or Save as Duplicate.',
      },
    ],
    extractedFields: [
      'Standard GST Header & Line-Item Fields',
      'IRN, E-Way Bill No & E-Invoice QR Payload',
      'Supplier & Buyer Address, State & PAN',
      'Bank Name, Account No & IFSC Code',
      'PO Number, Due Date, Payment Terms & Currency',
      'Discount, Other Charges, Round-Off & Bill of Entry Fields',
    ],
    caUseCases: [
      'Managing 20+ monthly GST retainer clients under one firm account',
      'Delegating bulk scanning to article assistants (Staff role) while CAs (Owner/Reviewer) approve exceptions',
      'Preventing duplicate bill entry across weekly client uploads',
      'Measuring real extraction accuracy on client samples using the built-in Accuracy Test page',
    ],
    faqs: [
      {
        question: 'Can staff upload bills without being able to approve them for Tally export?',
        answer:
          'Yes. Users assigned the Staff role can upload and submit bills (`Pending Review`), while only Owner/CA and Reviewer roles can approve or reject bills—enforced both in the UI and in Firestore security rules.',
      },
      {
        question: 'What happens if the same bill is uploaded twice in a batch?',
        answer:
          'CA Saarthi AI detects matching Invoice Number and Shop Name combinations and presents a resolution modal to Merge Items, Overwrite the existing record, or Save as a duplicate.',
      },
    ],
  },
};

// RESOURCE_ARTICLES, DEFAULT_OG_IMAGE, DEFAULT_OG_IMAGE_ALT, and DEFAULT_CA_AUTHOR are imported and re-exported from ./blogData.ts above.

export const HINDI_LOCALIZED_ROUTES: Record<
  string,
  {
    enPath: string;
    hiPath: string;
    title: string;
    h1: string;
    subtitle: string;
    description: string;
    breadcrumbName: string;
  }
> = {
  '/hi': {
    enPath: '/',
    hiPath: '/hi',
    title: 'CA फर्मों के लिए GST इनवॉइस OCR | CA Saarthi AI',
    h1: 'भारतीय CA फर्मों के लिए GST इनवॉइस OCR और डेटा एंट्री ऑटोमेशन',
    subtitle:
      'अंग्रेज़ी और हिंदी (देवनागरी) बिलों को स्कैन करें, 15-अंकीय GSTIN और टैक्स गणित की स्वचालित जांच करें, और डाउनलोड करने योग्य TallyPrime-इम्पोर्ट योग्य XML या Excel (.xlsx) फ़ाइलें एक्सपोर्ट करें।',
    description:
      'भारतीय चार्टर्ड अकाउंटेंट्स (CA) के लिए द्विभाषी GST इनवॉइस OCR। 15-अंकीय GSTIN सत्यापित करें, TallyPrime XML वाउचर बनाएं और GSTR-2B मिलान करें। अभी आज़माएं।',
    breadcrumbName: 'होम (Hindi)',
  },
  '/hi/features': {
    enPath: '/features',
    hiPath: '/hi/features',
    title: 'GST इनवॉइस OCR और Tally फीचर्स | CA Saarthi AI',
    h1: 'भारतीय GST प्रैक्टिस वर्कफ़्लो के लिए निर्मित फीचर्स',
    subtitle:
      '15-अंकीय GSTIN Mod-36 चेकसम ऑडिट, द्विभाषी बिल स्कैनिंग, मल्टी-क्लाइंट वर्कस्पेस और मेकर-चेकर टीम अप्रूवल।',
    description:
      'भारतीय चार्टर्ड अकाउंटेंट्स के लिए CA Saarthi AI के फीचर्स: Mod-36 GSTIN जांच, TallyPrime XML एक्सपोर्ट, GSTR-2B मिलान और बैच इनवॉइस स्कैनिंग। फीचर्स देखें।',
    breadcrumbName: 'फीचर्स (Hindi)',
  },
  '/hi/pricing': {
    enPath: '/pricing',
    hiPath: '/hi/pricing',
    title: 'CA फर्म प्राइसिंग और प्लान | CA Saarthi AI',
    h1: 'सोलो प्रैक्टिशनर्स और मल्टी-पार्टनर CA फर्मों के लिए प्लान',
    subtitle:
      'मल्टी-क्लाइंट GSTIN वर्कस्पेस, TallyPrime XML एक्सपोर्ट और GSTR-2B रिकन्सिलिएशन के साथ पारदर्शी प्लान (₹0, ₹1,499, ₹3,999)। पायलट फर्मों के लिए अर्ली-एक्सेस प्राइसिंग।',
    description:
      'भारतीय CA फर्मों और जीएसटी प्रैक्टिशनर्स के लिए पारदर्शी प्लान: मल्टी-क्लाइंट वर्कस्पेस, TallyPrime XML एक्सपोर्ट और GSTR-2B रिकन्सिलिएशन। प्लान चुनें।',
    breadcrumbName: 'प्राइसिंग (Hindi)',
  },
  '/hi/gst-invoice-to-tally': {
    enPath: '/gst-invoice-to-tally',
    hiPath: '/hi/gst-invoice-to-tally',
    title: 'GST इनवॉइस को TallyPrime XML में बदलें | CA Saarthi AI',
    h1: 'GST इनवॉइस को TallyPrime XML वाउचर में स्वचालित रूप से बदलें',
    subtitle:
      'PDF और फोटो बिलों से सप्लायर GSTIN, इनवॉइस नंबर, कर योग्य मूल्य और CGST/SGST/IGST निकालें और सीधे TallyPrime में इम्पोर्ट करें।',
    description:
      'PDF और फोटो GST खरीद बिलों को सीधे TallyPrime XML वाउचर में बदलें। ऑटोमैटिक पार्टी लेजर निर्माण और प्री-एक्सपोर्ट GST जांच के साथ। XML एक्सपोर्ट करें।',
    breadcrumbName: 'GST से Tally XML (Hindi)',
  },
  '/hi/gstr-2b-reconciliation-excel': {
    enPath: '/gstr-2b-reconciliation-excel',
    hiPath: '/hi/gstr-2b-reconciliation-excel',
    title: 'Excel में GSTR-2B रिकन्सिलिएशन | CA Saarthi AI',
    h1: 'Excel में GSTR-2B रिकन्सिलिएशन',
    subtitle:
      'अपने खरीद रजिस्टर का GST पोर्टल GSTR-2B JSON या Excel फ़ाइल से मिलान करें और पात्र ITC, राशि अंतर और छूटे हुए बिल तुरंत पहचानें।',
    description:
      'GST पोर्टल की GSTR-2B JSON या Excel फ़ाइल को अपने परचेस रजिस्टर से मिलाएं। कुछ ही सेकंड में पात्र ITC, मिसमैच और छूटे बिलों की रिपोर्ट पाएं। अभी मिलान करें।',
    breadcrumbName: 'GSTR-2B रिकन्सिलिएशन (Hindi)',
  },
  '/hi/pdf-invoice-to-excel': {
    enPath: '/pdf-invoice-to-excel',
    hiPath: '/hi/pdf-invoice-to-excel',
    title: 'PDF इनवॉइस को Excel (.XLSX) में बदलें | CA Saarthi AI',
    h1: 'PDF इनवॉइस को स्वचालित रूप से Excel में बदलें',
    subtitle:
      'डिजिटल और स्कैन किए गए PDF खरीद बिलों को 1 बिल = 1 पंक्ति या विस्तृत आइटम-वार तालिकाओं के साथ संरचित Excel (.xlsx) वर्कबुक में बदलें।',
    description:
      'PDF इनवॉइस और स्कैन किए गए बिलों को संरचित Excel (.xlsx) और CSV शीट में बदलें। 1 बिल = 1 पंक्ति सारांश और विस्तृत आइटम मोड समर्थित। अभी कन्वर्ट करें।',
    breadcrumbName: 'PDF से Excel (Hindi)',
  },
};

export function getHreflangAlternates(cleanPath: string): {
  enUrl: string;
  hiUrl: string;
} | null {
  const hiEntry = Object.values(HINDI_LOCALIZED_ROUTES).find(
    (item) => item.enPath === cleanPath || item.hiPath === cleanPath
  );
  if (!hiEntry) return null;
  return {
    enUrl: `${SITE_DOMAIN}${hiEntry.enPath === '/' ? '/' : hiEntry.enPath}`,
    hiUrl: `${SITE_DOMAIN}${hiEntry.hiPath}`,
  };
}

export const CORE_SAAS_ROUTES_META: Record<
  string,
  {
    title: string;
    h1: string;
    description: string;
    breadcrumbName: string;
  }
> = {
  '/': {
    title: 'GST Invoice OCR Software for Indian CA Firms | CA Saarthi AI',
    h1: 'GST Invoice OCR & Data Entry Automation for Indian CA Firms',
    description:
      'Automate GST invoice OCR, 15-digit GSTIN validation, GSTR-2B reconciliation, and TallyPrime XML exports for CA firms. Try the live workspace today.',
    breadcrumbName: 'Home',
  },
  '/app': {
    title: 'Invoice OCR & Tally XML Workspace | CA Saarthi AI',
    h1: 'CA Saarthi AI Live Invoice OCR, GST Audit & Tally Command Center',
    description:
      'Upload PDF or image invoices, extract GST fields, validate 15-digit GSTINs, reconcile GSTR-2B, and export TallyPrime XML, Excel, or Zoho CSV. Open now.',
    breadcrumbName: 'Workspace',
  },
  '/features': {
    title: 'GST Invoice OCR & Tally Features | CA Saarthi AI',
    h1: 'Features Built for Indian GST Practice Workflows',
    description:
      'Explore 15-digit GSTIN Mod-36 checksum validation, English + Hindi invoice OCR, GSTR-2B matching, and TallyPrime XML export. Explore features today.',
    breadcrumbName: 'Features',
  },
  '/how-it-works': {
    title: 'How GST Invoice OCR Automation Works | CA Saarthi AI',
    h1: 'From Client Invoice Folder to Tally Sign-Off',
    description:
      'See how Indian CA firms upload client PDF and image bills, validate GSTINs and tax splits, and export to TallyPrime XML or Excel. Start a pilot.',
    breadcrumbName: 'How It Works',
  },
  '/pricing': {
    title: 'Pricing — GST Invoice OCR Plans for CA Firms | CA Saarthi AI',
    h1: 'Plans for Solo Practitioners & Multi-Partner CA Firms',
    description:
      'Compare transparent plans for solo practitioners and multi-partner CA firms with multi-client workspaces and TallyPrime XML export. View plans now.',
    breadcrumbName: 'Pricing',
  },
  '/faq': {
    title: 'GST Invoice OCR FAQ for Indian CA Firms | CA Saarthi AI',
    h1: 'Questions from Chartered Accountants & Tax Teams',
    description:
      'Read answers on TallyPrime XML voucher import, GSTR-2B JSON/Excel reconciliation, bilingual OCR, and client data isolation. Browse CA answers today.',
    breadcrumbName: 'FAQ',
  },
  '/security': {
    title: 'Security & Data Isolation for Client Records | CA Saarthi AI',
    h1: 'Security & Data Isolation for Client Records',
    description:
      'Learn how CA Saarthi AI protects client financial records with client-wise workspace isolation, RBAC rules, and instant deletion. Review security now.',
    breadcrumbName: 'Security',
  },
  '/privacy': {
    title: 'Privacy Policy & Data Handling | CA Saarthi AI',
    h1: 'Privacy Policy for Chartered Accountant & Client Financial Data',
    description:
      "Read CA Saarthi AI's privacy policy covering in-memory cloud OCR, local browser fallback OCR, client-scoped Firestore storage, and one-click data deletion.",
    breadcrumbName: 'Privacy Policy',
  },
  '/terms': {
    title: 'Terms of Service | CA Saarthi AI',
    h1: 'Terms of Service for CA Saarthi AI CA Practice Software',
    description:
      "Review the terms of service governing CA Saarthi AI's GST invoice OCR workspace, TallyPrime XML export, GSTR-2B reconciliation, and developer API.",
    breadcrumbName: 'Terms of Service',
  },
  '/data-deletion': {
    title: 'Data Deletion Policy | CA Saarthi AI',
    h1: 'Data Deletion Policy & Workspace Purge Controls',
    description:
      'How to permanently delete individual purchase bills, client workspaces, or your entire CA Saarthi AI Cloud Firestore and local browser records.',
    breadcrumbName: 'Data Deletion Policy',
  },
  '/blog': {
    title: 'GST & TallyPrime Guides for CA Firms | CA Saarthi AI',
    h1: 'GST & TallyPrime Guides for CA Firms',
    description:
      'Step-by-step guides and tutorials for Indian CA firms on GST invoice OCR, TallyPrime XML voucher import, and GSTR-2B reconciliation. Read guides.',
    breadcrumbName: 'Blog',
  },
  '/api-docs': {
    title: 'GST Invoice OCR REST API Documentation (India) | CA Saarthi AI',
    h1: 'Invoice Extraction REST API (v1)',
    description:
      'REST API for Indian GST invoice OCR (`POST /api/v1/extract`) and 15-digit GSTIN Mod-36 verification (`POST /api/gstin/verify`). JSON response, 30 req/min, 15 MB limit.',
    breadcrumbName: 'API Docs',
  },
  '/about': {
    title: 'About CA Saarthi AI — Built for Indian CA Firms',
    h1: 'Built for Indian Chartered Accountants',
    description:
      'Discover why CA Saarthi AI built specialized GST invoice OCR, GSTR-2B reconciliation, and TallyPrime automation for Indian CA firms. Learn more today.',
    breadcrumbName: 'About',
  },
  '/contact': {
    title: 'Contact & Book a Demo | CA Saarthi AI',
    h1: 'Contact & Book a Demo',
    description:
      'Schedule a live walkthrough of CA Saarthi AI GST invoice OCR, TallyPrime XML import, and GSTR-2B reconciliation for your CA firm. Book a demo today.',
    breadcrumbName: 'Contact',
  },
};

/**
 * Legacy or duplicate routes that have an exact, relevant replacement in CA Saarthi AI.
 * Redirected with 301 Permanent Redirect.
 */
export const REDIRECT_ROUTE_MAP: Record<string, string> = {
  '/resources': '/blog',
  '/invoice-ocr': '/app',
  '/workspace': '/app',
  '/scanner': '/app',
};

/**
 * Retired legacy route prefixes and exact non-CA URLs that previously existed
 * on the domain and have NO relevant replacement on CA Saarthi AI.
 * Served with HTTP 410 Gone + X-Robots-Tag: noindex, nofollow (never 301-redirected).
 */
export const OBSOLETE_PERSONAL_FINANCE_PREFIXES: string[] = [
  '/blog/pm-suraksha-bima-yojana',
  '/blog/kisan-credit-card-kcc',
  '/calculators/budget-planner',
  '/schemes',
  '/paisa-saarthi',
  '/personal-finance',
  '/loans',
  '/mutual-funds',
  '/emi-calculator',
  '/credit-cards',
  '/sip-calculator',
  '/fd-calculator',
  '/tax-calculator',
  '/govt-schemes',
  '/insurance',
  '/disclaimer',
];

export function normalizePathname(rawPath: string): string {
  if (!rawPath || rawPath === '/') return '/';
  const cleaned = rawPath.split('?')[0].split('#')[0].replace(/\/+$/, '');
  return cleaned || '/';
}

export interface RouteAuditResolution {
  cleanPath: string;
  routeKind: 'canonical' | 'workspace' | 'redirect' | 'obsolete_gone' | 'not_found';
  statusCode: 200 | 301 | 404 | 410;
  redirectTo?: string;
  robots: 'index, follow' | 'noindex, follow' | 'noindex, nofollow';
  hasDisallowedQueryParams: boolean;
}

export function resolveRouteAudit(rawUrlOrPath: string): RouteAuditResolution {
  const rawStr = String(rawUrlOrPath || '/');
  const queryPart = rawStr.includes('?') ? rawStr.split('?')[1].split('#')[0] : '';
  const cleanPath = normalizePathname(rawStr);
  const lowerPath = cleanPath.toLowerCase();

  const hasDisallowedQueryParams = /(?:^|&)(?:page|p|sort|filter|category|tag|q|search)=/i.test(queryPart);

  // 1. Check retired legacy / off-topic routes (e.g. /blog/pm-suraksha-bima-yojana, /schemes?page=48)
  for (const prefix of OBSOLETE_PERSONAL_FINANCE_PREFIXES) {
    if (lowerPath === prefix || lowerPath.startsWith(`${prefix}/`)) {
      return {
        cleanPath,
        routeKind: 'obsolete_gone',
        statusCode: 410,
        robots: 'noindex, nofollow',
        hasDisallowedQueryParams,
      };
    }
  }

  // 2. Check exact duplicate redirects (e.g. /resources -> /blog, /invoice-ocr -> /app)
  if (REDIRECT_ROUTE_MAP[lowerPath]) {
    return {
      cleanPath,
      routeKind: 'redirect',
      statusCode: 301,
      redirectTo: REDIRECT_ROUTE_MAP[lowerPath],
      robots: 'noindex, follow',
      hasDisallowedQueryParams,
    };
  }

  // 3. Check /resources/:slug -> /blog/:slug
  if (lowerPath.startsWith('/resources/')) {
    const slug = cleanPath.slice('/resources/'.length);
    const matchingArticle = RESOURCE_ARTICLES.find((a) => a.slug === slug);
    if (matchingArticle) {
      return {
        cleanPath,
        routeKind: 'redirect',
        statusCode: 301,
        redirectTo: `/blog/${matchingArticle.slug}`,
        robots: 'noindex, follow',
        hasDisallowedQueryParams,
      };
    }
    return {
      cleanPath,
      routeKind: 'not_found',
      statusCode: 404,
      robots: 'noindex, nofollow',
      hasDisallowedQueryParams,
    };
  }

  // 4. Interactive Workspace route (/app)
  if (cleanPath === '/app') {
    return {
      cleanPath,
      routeKind: 'workspace',
      statusCode: 200,
      robots: hasDisallowedQueryParams ? 'noindex, nofollow' : 'noindex, follow',
      hasDisallowedQueryParams,
    };
  }

  // 5. Known canonical indexable pages (including /hi localized pages)
  const isKnownCore = Boolean(CORE_SAAS_ROUTES_META[cleanPath]);
  const isKnownSeoLanding = Boolean(DEDICATED_SEO_PAGES[cleanPath]);
  const isKnownHindiRoute = Boolean(HINDI_LOCALIZED_ROUTES[cleanPath]);
  const isKnownBlogArticle = RESOURCE_ARTICLES.some((a) => a.path === cleanPath || `/blog/${a.slug}` === cleanPath);

  if (isKnownCore || isKnownSeoLanding || isKnownHindiRoute || isKnownBlogArticle) {
    return {
      cleanPath,
      routeKind: 'canonical',
      statusCode: 200,
      robots: hasDisallowedQueryParams ? 'noindex, nofollow' : 'index, follow',
      hasDisallowedQueryParams,
    };
  }

  // 6. Any other unrecognized route -> 404 Not Found with noindex, nofollow
  return {
    cleanPath,
    routeKind: 'not_found',
    statusCode: 404,
    robots: 'noindex, nofollow',
    hasDisallowedQueryParams,
  };
}

export interface SitemapEntry {
  loc: string;
  lastmod: string;
  changefreq: 'weekly' | 'monthly';
  priority: string;
}

/**
 * Authoritative per-route sitemap metadata preserved verbatim from public/sitemap.xml.
 * Blog articles derive lastmod dynamically from RESOURCE_ARTICLES (modifiedDate || publishedDate).
 */
const SITEMAP_PAGE_METADATA: Record<string, { lastmod?: string; priority?: string }> = {
  '/pricing': { lastmod: '2026-11-27', priority: '0.9' },
  '/api-docs': { lastmod: '2026-11-27', priority: '0.8' },
  '/about': { lastmod: '2026-11-27', priority: '0.7' },
  '/contact': { lastmod: '2026-11-27', priority: '0.8' },
  '/invoice-ocr-for-ca': { lastmod: '2026-11-27', priority: '0.9' },
  '/bulk-invoice-processing': { lastmod: '2026-11-27', priority: '0.8' },
  '/invoice-automation-for-accountants': { priority: '0.8' },
  '/document-scanning-software': { priority: '0.8' },
  '/gstr-2b-reconciliation-excel': { lastmod: '2026-11-27', priority: '0.9' },
  '/bulk-invoice-processing-for-ca': { lastmod: '2026-11-27', priority: '0.9' },
  '/blog': { lastmod: '2026-11-27', priority: '0.8' },
  '/hi/pricing': { lastmod: '2026-11-27', priority: '0.8' },
  '/hi/gst-invoice-to-tally': { priority: '0.9' },
  '/hi/gstr-2b-reconciliation-excel': { lastmod: '2026-11-27', priority: '0.9' },
  '/hi/pdf-invoice-to-excel': { priority: '0.9' },
};

export function getCanonicalSitemapEntries(): SitemapEntry[] {
  const defaultDate = '2026-11-14';
  const entry = (
    routePath: string,
    changefreq: 'weekly' | 'monthly',
    defaultPriority: string
  ): SitemapEntry => {
    const override = SITEMAP_PAGE_METADATA[routePath];
    return {
      loc: `${SITE_DOMAIN}${routePath}`,
      lastmod: override?.lastmod ?? defaultDate,
      changefreq,
      priority: override?.priority ?? defaultPriority,
    };
  };

  const entries: SitemapEntry[] = [
    entry('/', 'weekly', '1.0'),
    entry('/features', 'weekly', '0.9'),
    entry('/how-it-works', 'monthly', '0.8'),
    entry('/pricing', 'weekly', '0.9'),
    entry('/faq', 'monthly', '0.8'),
    entry('/security', 'monthly', '0.8'),
    entry('/api-docs', 'monthly', '0.8'),
    entry('/about', 'monthly', '0.7'),
    entry('/contact', 'monthly', '0.8'),
    entry('/privacy', 'monthly', '0.5'),
    entry('/terms', 'monthly', '0.5'),
    entry('/data-deletion', 'monthly', '0.5'),
  ];

  Object.keys(DEDICATED_SEO_PAGES).forEach((seoPath) => {
    entries.push(entry(seoPath, 'weekly', '0.9'));
  });

  entries.push(entry('/blog', 'weekly', '0.8'));

  RESOURCE_ARTICLES.forEach((article) => {
    entries.push({
      loc: `${SITE_DOMAIN}/blog/${article.slug}`,
      lastmod: article.modifiedDate || article.publishedDate || defaultDate,
      changefreq: 'monthly',
      priority: '0.8',
    });
  });

  // Add Hindi (/hi) localized routes to sitemap.xml per Task 12
  Object.keys(HINDI_LOCALIZED_ROUTES).forEach((hiPath) => {
    entries.push(entry(hiPath, 'weekly', hiPath === '/hi' ? '0.9' : '0.8'));
  });

  return entries;
}

export function renderSitemapXml(entries: SitemapEntry[] = getCanonicalSitemapEntries()): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (e) =>
        `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
    ),
    '</urlset>',
    '',
  ].join('\n');
}

export function resolvePageSeoMetadata(rawUrlOrPath: string): {
  cleanPath: string;
  canonicalUrl: string;
  title: string;
  h1: string;
  description: string;
  breadcrumbName: string;
  robots: 'index, follow' | 'noindex, follow' | 'noindex, nofollow';
  statusCode: 200 | 301 | 404 | 410;
  routeKind: RouteAuditResolution['routeKind'];
  redirectTo?: string;
  pageFaqs: FaqItem[];
  seoSpec?: SeoLandingPageSpec;
  articleSpec?: ResourceArticleSpec;
  hindiSpec?: (typeof HINDI_LOCALIZED_ROUTES)[string];
} {
  const audit = resolveRouteAudit(rawUrlOrPath);
  const { cleanPath, robots, statusCode, routeKind, redirectTo } = audit;
  const effectivePath = redirectTo || cleanPath;
  const canonicalUrl = `${SITE_DOMAIN}${effectivePath === '/' ? '/' : effectivePath}`;

  if (routeKind === 'obsolete_gone') {
    return {
      cleanPath,
      canonicalUrl: '',
      title: `410 Gone — Page Permanently Removed | ${BRAND_NAME}`,
      h1: '410 Gone — Page Permanently Removed',
      description: `This discontinued URL has been permanently removed. ${BRAND_NAME} is a dedicated B2B GST invoice OCR, TallyPrime XML, and GSTR-2B reconciliation platform for Indian Chartered Accountants.`,
      breadcrumbName: '410 Gone',
      robots: 'noindex, nofollow',
      statusCode: 410,
      routeKind,
      pageFaqs: [],
    };
  }

  if (routeKind === 'not_found') {
    return {
      cleanPath,
      canonicalUrl: '',
      title: `404 Page Not Found | ${BRAND_NAME}`,
      h1: '404 — Page Not Found',
      description: `The requested page could not be found on ${BRAND_NAME}. Explore GST Invoice OCR, TallyPrime XML export, and GSTR-2B reconciliation for Indian Chartered Accountants.`,
      breadcrumbName: '404 Not Found',
      robots: 'noindex, nofollow',
      statusCode: 404,
      routeKind,
      pageFaqs: [],
    };
  }

  let title = CORE_SAAS_ROUTES_META['/'].title;
  let h1 = CORE_SAAS_ROUTES_META['/'].h1;
  let description = CORE_SAAS_ROUTES_META['/'].description;
  let breadcrumbName = 'Home';
  let pageFaqs: FaqItem[] = effectivePath === '/' || effectivePath === '/faq' ? HOMEPAGE_FAQS : [];
  let seoSpec: SeoLandingPageSpec | undefined;
  let articleSpec: ResourceArticleSpec | undefined;
  let hindiSpec: (typeof HINDI_LOCALIZED_ROUTES)[string] | undefined;

  if (HINDI_LOCALIZED_ROUTES[effectivePath]) {
    hindiSpec = HINDI_LOCALIZED_ROUTES[effectivePath];
    title = hindiSpec.title;
    h1 = hindiSpec.h1;
    description = hindiSpec.description;
    breadcrumbName = hindiSpec.breadcrumbName;
    if (hindiSpec.enPath === '/') {
      pageFaqs = HOMEPAGE_FAQS_HI;
    } else if (DEDICATED_SEO_PAGES[hindiSpec.enPath]) {
      seoSpec = DEDICATED_SEO_PAGES[hindiSpec.enPath];
      pageFaqs = seoSpec.faqs;
    }
  } else if (CORE_SAAS_ROUTES_META[effectivePath]) {
    title = CORE_SAAS_ROUTES_META[effectivePath].title;
    h1 = CORE_SAAS_ROUTES_META[effectivePath].h1;
    description = CORE_SAAS_ROUTES_META[effectivePath].description;
    breadcrumbName = CORE_SAAS_ROUTES_META[effectivePath].breadcrumbName;
  } else if (DEDICATED_SEO_PAGES[effectivePath]) {
    seoSpec = DEDICATED_SEO_PAGES[effectivePath];
    title = seoSpec.metaTitle;
    h1 = seoSpec.h1;
    description = seoSpec.metaDescription;
    breadcrumbName = seoSpec.badge;
    pageFaqs = seoSpec.faqs;
  } else {
    articleSpec = RESOURCE_ARTICLES.find(
      (a) => a.path === effectivePath || `/blog/${a.slug}` === effectivePath
    );
    if (articleSpec) {
      title = articleSpec.metaTitle;
      h1 = articleSpec.title;
      description = articleSpec.metaDescription;
      breadcrumbName = articleSpec.title;
      pageFaqs = articleSpec.faqs;
    }
  }

  return {
    cleanPath,
    canonicalUrl,
    title,
    h1,
    description,
    breadcrumbName,
    robots,
    statusCode,
    routeKind,
    redirectTo,
    pageFaqs,
    seoSpec,
    articleSpec,
    hindiSpec,
  };
}

export function buildJsonLdGraph(rawUrlOrPath: string): Record<string, any> {
  const { cleanPath, canonicalUrl, breadcrumbName, routeKind, pageFaqs, seoSpec, articleSpec, hindiSpec } =
    resolvePageSeoMetadata(rawUrlOrPath);

  const graph: any[] = [
    {
      '@type': 'Organization',
      '@id': `${SITE_DOMAIN}/#organization`,
      name: BRAND_NAME,
      alternateName: [...BRAND_ALTERNATE_NAMES],
      url: SITE_DOMAIN,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE_DOMAIN}/icon-512.png`,
        width: 512,
        height: 512,
      },
      description: BRAND_TAGLINE,
      areaServed: 'IN',
      // TODO: confirm social profile URLs
      sameAs: [],
      contactPoint: {
        '@type': 'ContactPoint',
        email: 'support@casaarthiai.in',
        contactType: 'customer support',
        areaServed: 'IN',
      },
      knowsAbout: [
        'GST Invoice to Tally XML Conversion',
        'GSTR-2B Reconciliation in Excel',
        'Invoice OCR for Chartered Accountants',
        'GSTIN Checksum Validation',
      ],
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_DOMAIN}/#website`,
      url: SITE_DOMAIN,
      name: BRAND_NAME,
      publisher: { '@id': `${SITE_DOMAIN}/#organization` },
    },
  ];

  if (routeKind === 'obsolete_gone' || routeKind === 'not_found') {
    return {
      '@context': 'https://schema.org',
      '@graph': graph,
    };
  }

  // Only include SoftwareApplication schema on genuine software/product pages
  const qualifiesForSoftwareApp =
    cleanPath === '/' ||
    cleanPath === '/hi' ||
    cleanPath === '/app' ||
    cleanPath === '/features' ||
    cleanPath === '/how-it-works' ||
    cleanPath === '/pricing' ||
    Boolean(seoSpec) ||
    Boolean(hindiSpec);

  if (qualifiesForSoftwareApp) {
    const isHindiPage = cleanPath === '/hi' || cleanPath.startsWith('/hi/') || Boolean(hindiSpec);
    graph.push({
      '@type': 'SoftwareApplication',
      name: BRAND_NAME,
      operatingSystem: 'Web',
      applicationCategory: 'BusinessApplication',
      inLanguage: isHindiPage ? 'hi-IN' : 'en-IN',
      description: isHindiPage
        ? 'भारतीय चार्टर्ड अकाउंटेंट्स (CA) और टैक्स प्रैक्टिशनर्स के लिए निर्मित द्विभाषी (अंग्रेज़ी + हिंदी) GST इनवॉइस OCR, 15-अंकीय GSTIN सत्यापन, TallyPrime XML एक्सपोर्ट और GSTR-2B रिकन्सिलिएशन सॉफ्टवेयर।'
        : 'AI-powered bilingual GST invoice OCR, TallyPrime XML export, and GSTR-2B reconciliation software designed specifically for Indian Chartered Accountants.',
      url: isHindiPage ? `${SITE_DOMAIN}/hi` : `${SITE_DOMAIN}/`,
      screenshot: DEFAULT_OG_IMAGE,
      featureList: [
        'Invoice OCR',
        'PDF invoice processing',
        'JPG and PNG invoice processing',
        'Hindi and English text extraction',
        'GSTIN field extraction',
        'Invoice number and date extraction',
        'Batch document processing',
        'Excel export',
        'TallyPrime XML export',
      ],
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'INR',
      },
    });
  }

  // Task 9.4: Add HowTo schema on /gst-invoice-to-tally (and /hi/gst-invoice-to-tally)
  if (cleanPath === '/gst-invoice-to-tally' || cleanPath === '/hi/gst-invoice-to-tally') {
    const tallySpec = DEDICATED_SEO_PAGES['/gst-invoice-to-tally'];
    graph.push({
      '@type': 'HowTo',
      name: tallySpec.h1,
      description: tallySpec.metaDescription,
      step: tallySpec.workflowSteps.map((s, idx) => ({
        '@type': 'HowToStep',
        position: idx + 1,
        name: s.title,
        text: s.detail,
      })),
    });
  }

  const breadcrumbItems: any[] = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: `${SITE_DOMAIN}/`,
    },
  ];
  if (cleanPath !== '/') {
    if (articleSpec) {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: 'Blog',
        item: `${SITE_DOMAIN}/blog`,
      });
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 3,
        name: articleSpec.title,
        item: canonicalUrl,
      });
    } else if (hindiSpec && hindiSpec.hiPath !== '/hi') {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: 'Hindi (/hi)',
        item: `${SITE_DOMAIN}/hi`,
      });
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 3,
        name: breadcrumbName,
        item: canonicalUrl,
      });
    } else if (seoSpec) {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: 'Features',
        item: `${SITE_DOMAIN}/features`,
      });
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 3,
        name: breadcrumbName,
        item: canonicalUrl,
      });
    } else {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 2,
        name: breadcrumbName,
        item: canonicalUrl,
      });
    }
  }
  graph.push({
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  });

  if (pageFaqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: pageFaqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  // Task 8: BlogPosting schema with honest editorial Organization author + Organization publisher
  if (articleSpec) {
    graph.push({
      '@type': 'BlogPosting',
      headline: articleSpec.title,
      description: articleSpec.metaDescription,
      image: DEFAULT_OG_IMAGE,
      datePublished: articleSpec.publishedDate,
      dateModified: articleSpec.modifiedDate || articleSpec.publishedDate,
      author: {
        '@type': 'Organization',
        '@id': `${SITE_DOMAIN}/#organization`,
        name: DEFAULT_CA_AUTHOR.name,
        url: DEFAULT_CA_AUTHOR.url,
      },
      publisher: { '@id': `${SITE_DOMAIN}/#organization` },
      mainEntityOfPage: canonicalUrl,
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

export function syncDocumentSeoTags(pathname: string): void {
  if (typeof document === 'undefined') return;
  const fullPathWithQuery =
    typeof window !== 'undefined' ? `${pathname}${window.location.search || ''}` : pathname;
  const { cleanPath, canonicalUrl, title, description, robots, articleSpec, hindiSpec } =
    resolvePageSeoMetadata(fullPathWithQuery);

  document.title = title;
  document.documentElement.lang = hindiSpec ? 'hi-IN' : 'en-IN';

  // Remove meta keywords tag if present
  const keywordsMeta = document.head.querySelector('meta[name="keywords"]');
  if (keywordsMeta) {
    keywordsMeta.remove();
  }

  const setMetaTag = (selector: string, attrName: 'name' | 'property', attrValue: string, content: string) => {
    let el = document.head.querySelector<HTMLMetaElement>(selector);
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attrName, attrValue);
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  };

  setMetaTag('meta[name="description"]', 'name', 'description', description);
  setMetaTag('meta[name="robots"]', 'name', 'robots', robots);
  setMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
  setMetaTag('meta[property="og:description"]', 'property', 'og:description', description);
  if (canonicalUrl) {
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  } else {
    document.head.querySelector('meta[property="og:url"]')?.remove();
  }
  setMetaTag('meta[property="og:type"]', 'property', 'og:type', articleSpec ? 'article' : 'website');
  setMetaTag('meta[property="og:site_name"]', 'property', 'og:site_name', BRAND_NAME);
  setMetaTag('meta[property="og:image"]', 'property', 'og:image', DEFAULT_OG_IMAGE);
  setMetaTag('meta[property="og:image:alt"]', 'property', 'og:image:alt', DEFAULT_OG_IMAGE_ALT);
  setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', description);
  setMetaTag('meta[name="twitter:image"]', 'name', 'twitter:image', DEFAULT_OG_IMAGE);

  let canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonicalUrl) {
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);
  } else if (canonicalLink) {
    canonicalLink.remove();
  }

  // Sync hreflang links (en-IN, hi-IN, x-default) per Task 12
  document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove());
  const alternates = getHreflangAlternates(cleanPath);
  if (alternates) {
    const addHreflang = (lang: string, href: string) => {
      const link = document.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('hreflang', lang);
      link.setAttribute('href', href);
      document.head.appendChild(link);
    };
    addHreflang('en-IN', alternates.enUrl);
    addHreflang('hi-IN', alternates.hiUrl);
    addHreflang('x-default', alternates.enUrl);
  }

  // Remove any legacy duplicate JSON-LD script tags
  const legacyScript = document.head.querySelector('script#casaarthiai-software-jsonld, script#casaarthiai-jsonld');
  if (legacyScript && legacyScript.id !== 'ledgersutra-jsonld') {
    legacyScript.remove();
  }

  let scriptEl = document.head.querySelector<HTMLScriptElement>('script#ledgersutra-jsonld');
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.type = 'application/ld+json';
    scriptEl.id = 'ledgersutra-jsonld';
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = JSON.stringify(buildJsonLdGraph(fullPathWithQuery));
}

export interface PracticePricingPlanSpec {
  id: string;
  tier: string;
  name: string;
  price: string;
  subtitle: string;
  audience: string;
  highlighted: boolean;
  ctaLabel: string;
  ctaHref: string;
  features: string[];
}

export const PRACTICE_PRICING_PLANS: PracticePricingPlanSpec[] = [
  {
    id: 'starter',
    tier: 'For Evaluating Workflows · Starter / Trial',
    name: 'Starter / Trial',
    price: '₹0 / month',
    subtitle: 'For testing OCR, GSTIN validation & Tally XML export structure',
    audience: 'Individual accountants & CA practitioners evaluating invoice OCR on sample or real bills',
    highlighted: false,
    ctaLabel: 'Start Free Trial in Workspace',
    ctaHref: '/app',
    features: [
      'Guest cloud demo: 3 scans/day, 2 req/min & 2 concurrent/instance server-enforced (4 MB / 1 image per request, 5-min token; homepage tracks 3/day locally + image-only fallback); Guest workspace allows 20 MB upload & 10 pages/PDF local fallback',
      'Signed-in workspace OCR, Tesseract fallback & Deep Re-Scan: 20 MB upload, up to 10 pages/PDF sequentially for embedded text & rendering; 1 page image/UI call (15 MB/request, endpoint accepts up to 10 images), 30 req/min & 3 concurrent/instance',
      'TallyPrime XML & Excel (.xlsx) export',
      'Client-wise GSTIN workspace profile for workflow evaluation',
    ],
  },
  {
    id: 'pro',
    tier: 'For Solo CAs & Tax Consultants · CA Practice Pro',
    name: 'CA Practice Pro',
    price: '₹1,499 / month',
    subtitle: 'For independent CAs & GST practitioners filing monthly returns',
    audience: 'Solo Chartered Accountants and GST practitioners managing multiple monthly retainer clients',
    highlighted: true,
    ctaLabel: 'Request CA-Firm Pilot Offer',
    ctaHref: '/contact',
    features: [
      'Multi-client GSTIN workspace separation (configured on onboarding)',
      '6-status GSTR-2B JSON & Excel Reconciliation (7-sheet workbook)',
      'Zoho Books CSV & Busy Excel exports',
      'Extended E-Invoice, IRN & Bank field extraction',
    ],
  },
  {
    id: 'enterprise',
    tier: 'For Multi-Partner Audit Firms · Firm / Enterprise',
    name: 'Firm / Enterprise',
    price: '₹3,999 / month',
    subtitle: 'For multi-partner CA firms with articles & reviewer workflows',
    audience: 'Multi-partner CA firms requiring maker-checker review queues, role permissions, and API access',
    highlighted: false,
    ctaLabel: 'Request CA-Firm Pilot Offer',
    ctaHref: '/contact',
    features: [
      'Firm-wide multi-client workspaces (configured on onboarding)',
      'Team Access RBAC (Owner/CA, Reviewer, Staff)',
      'Bill approval workflow & per-bill audit trail',
      'REST API (POST /api/v1/extract · 30 req/min, 15 MB max)',
    ],
  },
];

export const PRACTICE_PRICING_PLANS_HI: PracticePricingPlanSpec[] = [
  {
    id: 'starter',
    tier: 'वर्कफ़्लो मूल्यांकन के लिए · Starter / Trial',
    name: 'Starter / Trial',
    price: '₹0 / माह',
    subtitle: 'OCR, GSTIN सत्यापन और TallyPrime XML एक्सपोर्ट संरचना के परीक्षण के लिए',
    audience: 'सैंपल या वास्तविक बिलों पर इनवॉइस OCR का परीक्षण करने वाले अकाउंटेंट्स और CA प्रैक्टिशनर्स',
    highlighted: false,
    ctaLabel: 'वर्कस्पेस में मुफ़्त ट्रायल शुरू करें',
    ctaHref: '/app',
    features: [
      'गेस्ट क्लाउड डेमो: प्रतिदिन 3 स्कैन और 2 अनुरोध/मिनट सर्वर-नियंत्रित (4 MB / 1 इमेज प्रति अनुरोध, 5-मिनट इन-मेमोरी टोकन; होमपेज विजेट पर ब्राउज़र-लोकल डेली काउंटर भी) + लोकल ब्राउज़र OCR फ़ॉलबैक और 3 सैंपल इनवॉइस',
      'साइन-इन वर्कस्पेस और लोकल फ़ॉलबैक: 10 पेज/PDF तक (20 MB फ़ाइल अपलोड गार्ड; साइन-इन पर 15 MB/अनुरोध व 30 अनुरोध/मिनट)',
      'TallyPrime XML और Excel (.xlsx) एक्सपोर्ट',
      'वर्कफ़्लो मूल्यांकन के लिए क्लाइंट-वाइज़ GSTIN वर्कस्पेस',
    ],
  },
  {
    id: 'pro',
    tier: 'सोलो CA और टैक्स कंसल्टेंट्स के लिए · CA Practice Pro',
    name: 'CA Practice Pro',
    price: '₹1,499 / माह',
    subtitle: 'मासिक रिटर्न फाइल करने वाले स्वतंत्र CA और GST प्रैक्टिशनर्स के लिए',
    audience: 'कई मासिक रिटेनर क्लाइंट्स को संभालने वाले स्वतंत्र चार्टर्ड अकाउंटेंट्स और GST प्रैक्टिशनर्स',
    highlighted: true,
    ctaLabel: 'CA-फर्म पायलट ऑफ़र का अनुरोध करें',
    ctaHref: '/contact',
    features: [
      'मल्टी-क्लाइंट GSTIN वर्कस्पेस पृथक्करण (ऑनबोर्डिंग पर कॉन्फ़िगर)',
      '6-स्टेटस GSTR-2B JSON और Excel रिकन्सिलिएशन (7-शीट वर्कबुक)',
      'Zoho Books CSV और Busy Excel एक्सपोर्ट',
      'विस्तृत E-Invoice, IRN और बैंक फ़ील्ड एक्सट्रैक्शन',
    ],
  },
  {
    id: 'enterprise',
    tier: 'मल्टी-पार्टनर ऑडिट फर्मों के लिए · Firm / Enterprise',
    name: 'Firm / Enterprise',
    price: '₹3,999 / माह',
    subtitle: 'आर्टिकल्स और रिव्यूअर वर्कफ़्लो वाली मल्टी-पार्टनर CA फर्मों के लिए',
    audience: 'मेकर-चेकर रिव्यू क्यू, रोल अनुमतियों (RBAC) और API एक्सेस की आवश्यकता वाली मल्टी-पार्टनर CA फर्में',
    highlighted: false,
    ctaLabel: 'CA-फर्म पायलट ऑफ़र का अनुरोध करें',
    ctaHref: '/contact',
    features: [
      'फर्म-स्तरीय मल्टी-क्लाइंट वर्कस्पेस (ऑनबोर्डिंग पर कॉन्फ़िगर)',
      'टीम एक्सेस RBAC (Owner/CA, Reviewer, Staff)',
      'बिल अप्रूवल वर्कफ़्लो और ऑडिट ट्रेल',
      'डेवलपर REST API (30 req/min प्रति कुंजी, 15 MB अधिकतम)',
    ],
  },
];

export interface DetailedFeatureSectionSpec {
  id: string;
  number: string;
  title: string;
  badge: string;
  whatItDoes: string;
  inputAccepted: string;
  outputProduced: string;
  whatCaNeedsToReview: string;
  limitations: string;
  linkHref: string;
  linkLabel: string;
}

export const DETAILED_FEATURES_SPECS: DetailedFeatureSectionSpec[] = [
  {
    id: 'bilingual-ocr',
    number: '01',
    title: 'Bilingual English and Hindi OCR (eng+hin)',
    badge: 'Hybrid Vision + Coordinate + Tesseract OCR',
    whatItDoes:
      'Extracts verbatim text and structured accounting fields from English and Devanagari Hindi invoices. For digital PDFs, it reconstructs horizontal table lines using PDF.js X/Y coordinates; for scanned PDFs and camera photos, it applies 2.0x High-DPI canvas contrast normalization and runs cloud AI Vision with an automatic in-browser Tesseract.js (eng+hin, PSM-4) fallback.',
    inputAccepted:
      'Single-page and multi-page PDFs (up to 10 pages/PDF; 11+ page PDFs rejected without silent truncation) and images (JPG, JPEG, PNG, WEBP) up to 20 MB per file in the browser workspace. Homepage quick demo accepts single image/PDF uploads (<= 4 MB JSON payload) and runs local fallback on images only.',
    outputProduced:
      'Complete page-by-page verbatim text transcript (.txt and Excel Sheet 2) alongside structured invoice header and line-item fields.',
    whatCaNeedsToReview:
      'Handwritten notes, faded thermal ink, or regional Hindi product names on bills where the OCR confidence score is below 80%.',
    limitations:
      'Extraction quality depends on document legibility and lighting. Stage & user-mode limits in Workspace: embedded PDF text extraction, 1.0x preview rendering, sequential 2.0x High-DPI rendering (1 active canvas at a time on scanned pages), per-page Tesseract fallback, and Deep Enhance Re-Scan each run sequentially up to 10 pages/PDF. Workspace UI forwards 1 rendered page image per sequential /api/extract-document request (25s timeout, 1 transient retry): Guest cloud demo enforces 4 MB payload, 1 image/request, 2 req/min, 3 cloud scans/day, and 2 concurrent/instance before falling back to local Tesseract (20 MB file / 10 pages/PDF in workspace); Signed-in workspace allows 15 MB/request (endpoint accepts up to 10 images; UI sends 1/call), 30 req/min/account, and 3 concurrent/instance.',
    linkHref: '/document-scanning-software',
    linkLabel: 'Explore Document Scanning & Bilingual OCR →',
  },
  {
    id: 'gstin-validation',
    number: '02',
    title: '15-Digit GSTIN Structure & Mod-36 Checksum Validation',
    badge: 'Deterministic GST Audit Rules',
    whatItDoes:
      'Validates both Seller GSTIN and Buyer GSTIN against the official 15-character format (2-digit State Code + 10-character PAN + Entity Code + Z + Mod-36 Check Digit), maps all 37 Indian GST State and Union Territory codes (01 to 38), derives the supplier PAN and taxpayer constitution, and checks whether Seller GSTIN mistakenly matches Buyer GSTIN.',
    inputAccepted:
      'Extracted or manually entered 15-character GSTIN strings on bills, or direct check requests via the workspace GSTIN Verifier (/api/gstin/verify).',
    outputProduced:
      'Checksum Pass/Fail status, expected 15th check character when a typo is detected, mapped State Name, embedded PAN, and B2B vs. Unregistered/B2C classification.',
    whatCaNeedsToReview:
      'Invoices flagged for Mod-36 checksum mismatch (common when OCR or vendor print confuses 0/O, 1/I, 5/S, or 8/B) or bills missing a supplier GSTIN.',
    limitations:
      'Unless an external upstream portal API URL and key are configured on the server, verification validates mathematical Mod-36 checksum structure, state code, and PAN format rather than live GST portal filing status.',
    linkHref: '/gst-invoice-data-extraction',
    linkLabel: 'Explore GST Invoice Data Extraction →',
  },
  {
    id: 'header-line-items',
    number: '03',
    title: 'Invoice Header, E-Invoice & Line-Item Extraction',
    badge: '30+ Accounting, Tax & BOE Fields',
    whatItDoes:
      'Captures supplier and buyer details, invoice number, invoice and due dates, Place of Supply, 64-character e-Invoice IRN, 12-digit e-Way Bill number, PO number, bank account/IFSC details, Customs Bill of Entry (BOE) fields, and individual product/service rows (HSN/SAC, Qty, UOM, Rate, Discount, Taxable Value, GST %, CGST, SGST, IGST, Line Total). Runs a real-time tax math check verifying that Taxable + CGST + SGST + IGST - Discount + Other Charges + Round-Off equals Grand Total.',
    inputAccepted:
      'B2B tax invoices, retail receipts, bills of supply, credit notes, import Bills of Entry, and e-invoice/UPI QR codes.',
    outputProduced:
      'Interactive side-by-side visual preview and editable voucher form with automatic tax math discrepancy alerts (flagged when variance exceeds ₹1.50).',
    whatCaNeedsToReview:
      'Line-item HSN/SAC codes, intra-state (CGST + SGST) vs. inter-state (IGST) tax allocation, and any voucher marked "Needs Review" due to tax math variance.',
    limitations:
      'Non-standard multi-tier trade discounts, composite TCS/TDS lines, or handwritten total overrides may require manual adjustment in the side-by-side editor.',
    linkHref: '/invoice-ocr-for-ca',
    linkLabel: 'Explore Invoice OCR for CA Firms →',
  },
  {
    id: 'duplicate-detection',
    number: '04',
    title: 'Duplicate Invoice Detection & Resolution',
    badge: 'Double-ITC Prevention Control',
    whatItDoes:
      'Checks every newly scanned or edited invoice against all saved bills in the active client workspace by comparing normalized Invoice Number and Supplier GSTIN / Shop Name before inserting into the register.',
    inputAccepted:
      'Active invoice draft or queued batch bill being saved to a client’s Master Sheet.',
    outputProduced:
      'Real-time duplicate warning badge in the CA Validation panel and an interactive resolution modal with 3 options: Merge Line Items, Overwrite Existing Record, or Save as Separate Entry.',
    whatCaNeedsToReview:
      'Whether a flagged collision is an accidental duplicate upload (e.g., WhatsApp photo plus email PDF of the same bill), a multi-page invoice that should be merged, or two unrelated vendors sharing a generic bill number.',
    limitations:
      'Duplicate checks operate within the currently selected client workspace and match on normalized invoice number and party identifiers.',
    linkHref: '/blog/how-to-find-duplicate-purchase-invoices-before-filing-gst',
    linkLabel: 'Read Duplicate Invoice Prevention Guide →',
  },
  {
    id: 'batch-processing',
    number: '05',
    title: 'Batch Invoice Upload & Processing Queue',
    badge: 'Multi-File Sequential Pipeline',
    whatItDoes:
      'Queues multiple PDF and image bills in a single upload action, processes each document sequentially with canvas memory cleanup and AbortController safeguards, displays per-file progress bars (0%–100%), and appends completed records directly into the client Master Sheet.',
    inputAccepted:
      'Multiple PDF (up to 10 pages/PDF), JPG, JPEG, PNG, and WEBP files up to 20 MB per file selected together from a client folder.',
    outputProduced:
      'Consolidated purchase register rows with per-file status (Queued, Processing, Completed, Error), retry controls, and automatic "Needs Review" flags.',
    whatCaNeedsToReview:
      'Any files marked with an error or flagged in the "Needs Review" filter after batch completion.',
    limitations:
      'Files and PDF pages (up to 10 pages/PDF) process strictly sequentially—1 file and 1 rendered page image forwarded per /api/extract-document call at a time—in the active browser tab (no fixed batch file-count cap beyond browser memory; closing or refreshing mid-batch stops queued files). Guest cloud calls remain subject to 4 MB/request, 2 req/min, 3 cloud scans/day, and 2 concurrent/instance before automatic local Tesseract fallback; signed-in accounts use 15 MB/request, 30 req/min/account, and 3 concurrent/instance.',
    linkHref: '/bulk-invoice-processing',
    linkLabel: 'Explore Bulk Invoice Processing →',
  },
  {
    id: 'tally-xml-export',
    number: '06',
    title: 'TallyPrime XML Voucher Export & Pre-Export Validator',
    badge: 'ENVELOPE > IMPORTDATA > Vouchers Schema',
    whatItDoes:
      'Generates TallyPrime-ready XML purchase vouchers with per-client ledger mapping (Company Name, Purchase Ledger, Input CGST, Input SGST, Input IGST, Round-Off) and optional automatic creation of missing supplier ledgers under Sundry Creditors (<LEDGER ACTION="Create">). Runs a mandatory Pre-Export Validation check before download.',
    inputAccepted:
      'Verified client purchase register rows and configured TallyPrime ledger names.',
    outputProduced:
      'Downloadable .xml file with YYYYMMDD dates, XML-escaped party names (&amp;, &lt;, &gt;), properly signed ISDEEMEDPOSITIVE Debit/Credit entries, and bill-wise reference allocations.',
    whatCaNeedsToReview:
      'Bills listed in the Pre-Export Validation gate (missing invoice number, invalid date, invalid 15-digit GSTIN, or tax math mismatch) using "Fix Now" or "Skip & Export Valid Bills", and confirming ledger names match the target TallyPrime company.',
    limitations:
      'Generates accounting voucher ledger entries (Party Credit, Purchase Debit, Tax Debits, Round-Off) rather than stock-item inventory allocations inside TallyPrime.',
    linkHref: '/gst-invoice-to-tally',
    linkLabel: 'Explore GST Invoice to TallyPrime XML →',
  },
  {
    id: 'gstr2b-reconciliation',
    number: '07',
    title: 'GSTR-2B JSON & Excel Reconciliation Engine',
    badge: '6-Status ITC Matching & 7-Sheet Export',
    whatItDoes:
      'Matches your scanned client purchase register against official GST portal GSTR-2B files. Pass 1 pairs invoices by Supplier GSTIN + Normalized Invoice Number (stripping spaces, slashes, hyphens, and leading zeros); Pass 2 runs a fuzzy fallback on Supplier GSTIN + Amount (within a configurable rupee tolerance, default ₹1) + Date.',
    inputAccepted:
      'GST portal GSTR-2B .json (docdata.b2b) or .xlsx / .xls files matched against the active client’s purchase bills.',
    outputProduced:
      '6-status classification (Matched, Amount Mismatch, Date Mismatch, Invoice Number Mismatch [Probable], In Books but Not in 2B, In 2B but Not in Books), ITC summary cards, per-row audit notes, manual status overrides, and a 7-sheet .xlsx reconciliation report.',
    whatCaNeedsToReview:
      'Probable invoice number mismatches, amount variances exceeding the rupee tolerance, unbooked 2B bills, and suppliers who have not filed GSTR-1 before locking GSTR-3B ITC.',
    limitations:
      'Matches B2B supplier invoices (b2b section); credit/debit notes (CDNR) and ISD entries require separate review.',
    linkHref: '/gstr-2b-reconciliation-excel',
    linkLabel: 'Explore GSTR-2B Reconciliation in Excel →',
  },
  {
    id: 'multi-format-exports',
    number: '08',
    title: 'PDF, Excel (.XLSX), CSV, Zoho Books, Busy, JSON & SQL Exports',
    badge: '1 Bill = 1 Row or Line-Item Granularity',
    whatItDoes:
      'Exports your client register in either "1 Bill = 1 Row" summary mode (with auto-expanding Product 1..N columns) or "CA Detailed Line-Item" mode, and allows importing an existing .xlsx register to append newly scanned bills.',
    inputAccepted:
      'Active client bills, custom selected columns, and optional existing .xlsx workbook for appending.',
    outputProduced:
      'Multi-sheet Excel (.xlsx) with numeric SUM footers and a Verbatim OCR Text sheet, standard CSV, Zoho Books CSV, Busy Accounting Excel, structured JSON, relational SQL (CREATE TABLE + INSERT INTO), and plain .txt.',
    whatCaNeedsToReview:
      'Selected column checkboxes and whether 1-Bill-per-Row or Item-Wise mode is active prior to downloading.',
    limitations:
      'Appending to an existing .xlsx workbook combines tabular data values into a clean workbook download and does not preserve custom VBA macros or cell conditional formatting from the source file.',
    linkHref: '/pdf-invoice-to-excel',
    linkLabel: 'Explore PDF Invoice to Excel Converter →',
  },
  {
    id: 'rest-api-v1',
    number: '09',
    title: 'Developer REST API (POST /api/v1/extract)',
    badge: 'SHA-256 Hashed Keys & JSON Output',
    whatItDoes:
      'Exposes programmatic invoice extraction for custom ERP, practice management, or internal firm scripts using SHA-256 hashed API keys generated in the workspace QA & API tab.',
    inputAccepted:
      'HTTP POST to /api/v1/extract with multipart/form-data (field "file") or application/json ("fileBase64" / "embeddedText"), authenticated via Authorization: Bearer <key> or x-api-key: <key>.',
    outputProduced:
      'Structured JSON response containing apiVersion ("v1"), fileName, extractedAt timestamp, and the parsed invoice object with header fields, GST breakups, billItems, and exactRawText.',
    whatCaNeedsToReview:
      'Downstream integrations should inspect the returned confidence score, verify sellerGstin checksums, and handle HTTP 400/403/413/429 error responses.',
    limitations:
      'Enforces an in-memory rate limit of 30 requests/minute per API key hash and a maximum payload size of 15 MB per request.',
    linkHref: '/api-docs',
    linkLabel: 'Read REST API v1 Documentation →',
  },
];

export const SECURITY_ARCHITECTURE_SECTIONS: Array<{
  title: string;
  paragraphs: string[];
  bullets?: string[];
}> = [
  {
    title: '1. Authentication & Session Architecture',
    paragraphs: [
      'CA Saarthi AI supports Google Sign-In via Firebase Authentication (GoogleAuthProvider) as well as scoped CA Practice Workspace sessions. Plaintext user passwords are never created, transmitted, or stored by CA Saarthi AI.',
      'When authenticated with Firebase Google Sign-In, every request to Cloud Firestore carries the user’s cryptographic Firebase ID token, and security rules verify request.auth != null, request.auth.token.email_verified == true, and request.auth.uid == userId.',
      'Cloud OCR endpoints enforce explicit server-side authentication and never treat browser headers (Origin, Referer, Sec-Fetch-Site, cookies, or custom client markers) as proof of identity. Browser calls to POST /api/extract-document require either a cryptographically verified Firebase Auth RS256 ID token (Authorization: Bearer <idToken>) or a short-lived (5-minute) server-signed guest demo token (X-CA-Saarthi-Demo-Token, issued by POST /api/demo/token and stored strictly in browser memory—never in localStorage, sessionStorage, or cookies). Unauthenticated calls are rejected with HTTP 401. Public REST API requests to POST /api/v1/extract strictly require an active API key (Authorization: Bearer <key> or x-api-key) with no unauthenticated or fallback key mode; missing or invalid keys return HTTP 403, and public API keys (ls_live_...) are rejected on /api/extract-document with HTTP 403.',
    ],
  },
  {
    title: '2. Distinction Between Cloud AI OCR, Local Browser OCR Fallback & Persistent Storage',
    paragraphs: [
      'We maintain a strict, transparent distinction between how uploaded document files are processed during OCR, how guest/user quotas fail closed, and how extracted accounting records are stored in your workspace:',
    ],
    bullets: [
      'In-Memory Cloud OCR Processing & Workflow-Specific Limits (/api/extract-document & /api/v1/extract): Limits are enforced separately by workflow and distinguish per-request payload size from PDF page limits. Signed-in workspace OCR (verified Firebase ID token) accepts files up to 20 MB in the browser, processes multi-page PDFs sequentially up to 10 pages per PDF (rejecting 11+ page PDFs without silent truncation), and enforces up to 15 MB and up to 10 images per /api/extract-document call (the workspace sends 1 rendered page per call), 30 requests/minute per account, and up to 3 concurrent OCR requests per user per server instance. Unauthenticated guest cloud demo requests (5-minute in-memory server-signed token bound to a keyed one-way hashed network identifier) are bounded to 4 MB and 1 image per request, 2 requests/minute, 3 cloud demo scans/day enforced server-side in durable quota storage (with a matching 3/day browser-local counter in localStorage on the homepage demo widget), and up to 2 concurrent guest requests per instance. Public REST API requests (POST /api/v1/extract) strictly require an active API key and accept a single file up to 15 MB per request at up to 30 requests/minute per key hash (without a workspace page-splitter loop). If cloud extraction is unavailable or all upstream models fail/time out on /api/v1/extract, the API returns explicit HTTP 503 or 502 error responses rather than fabricated invoice payloads. In all modes, the server holds upload buffers in memory only for the duration of the extraction request and does not write raw PDF or image binaries to server disk.',
      'Fail-Closed Quota Controls & Local Browser OCR Fallback (PDF.js + Tesseract.js): Guest cloud OCR fails closed with HTTP 503 if durable server-side quota storage or token-signing configuration is unavailable, and returns HTTP 429 when the server-side daily (3/day) or per-minute (2/min) quota is exceeded. In either case—or when a guest payload exceeds 4 MB, cloud extraction times out (25-second per-page client timeout), or local re-scanning is selected—OCR falls back automatically inside your browser using PDF.js coordinate extraction and a client-side Tesseract.js (eng+hin) WebAssembly worker (supporting up to 10 pages/PDF and 20 MB uploads in the workspace with no cloud daily quota; the homepage quick demo runs local Tesseract fallback on uploaded images and directs PDFs to the workspace scanner).',
      'Persistent Workspace Storage (Firestore & Browser Storage): While temporary uploaded binary files are never stored on server disk or in a cloud file bucket, the extracted structured invoice records (Supplier Name, GSTIN, Invoice Number, Dates, Tax Amounts, Line Items, Audit Trail) and verbatim OCR text transcript (rawText / extractedText) ARE persistently stored in Google Cloud Firestore (when signed in) and in browser localStorage (for guest/offline workspaces and local client cache) so your purchase register remains available across sessions until you delete it. The legacy /api/nosql/store endpoint is permanently disabled (HTTP 410).',
    ],
  },
  {
    title: '3. Per-User & Per-Client Firestore Isolation (firestore.rules)',
    paragraphs: [
      'In Cloud Firestore, all data is hierarchically isolated per authenticated user and per client workspace under /users/{userId}/clients/{clientId}/bills/{billId} and /users/{userId}/clients/{clientId}/documents/{docId}.',
      'Our deployed firestore.rules file begins with a global default-deny rule (match /{document=**} { allow read, write: if false; }) and explicitly validates document ownership (request.auth.uid == userId && data.ownerId == userId), field types, string lengths, and bounded currency values (0 to 10,000,000,000) on every create and update operation.',
    ],
  },
  {
    title: '4. Role-Based Maker-Checker Access Control (RBAC)',
    paragraphs: [
      'Workspaces support three firm roles: Owner/CA, Reviewer, and Staff. Role permissions are enforced both in the React workspace UI and in Firestore security rules (canApproveOrReject):',
    ],
    bullets: [
      'Staff Role: Can upload invoices, edit draft fields, and submit bills with status "draft" or "pending_review", but is blocked from marking bills as "approved" or "rejected".',
      'Reviewer Role: Can inspect the review queue and mark bills as "approved" or "rejected" with recorded rejection reasons and timestamped audit trail entries.',
      'Owner/CA Role: Full control over client workspaces, Tally ledger settings, bill approvals, team member invitations (/users/{userId}/teamMembers), and developer API keys (/users/{userId}/apiKeys).',
    ],
  },
  {
    title: '5. Encryption in Transit & SHA-256 API Key Hashing',
    paragraphs: [
      'All network communication between the browser, www.casaarthiai.in, Firebase Authentication, Cloud Firestore, and the Gemini API is encrypted in transit using HTTPS/TLS.',
      'When you generate a developer API key (ls_live_...) in the QA & API tab, the plaintext key is displayed once and hashed in the browser using Web Crypto SHA-256. Only the 64-character hexadecimal SHA-256 hash and key prefix are stored in Firestore and the durable server-side key registry. API key registration and revocation (/api/v1/keys/*) require a verified Firebase ID token with a verified email address, reject cross-user operations (HTTP 403), and fail closed (HTTP 503) without falling back to local or /tmp JSON files if durable server-side key storage is unconfigured.',
    ],
  },
  {
    title: '6. Provider Governance & Items Requiring Owner Verification',
    paragraphs: [
      'In accordance with our commitment to technical transparency, we do not claim third-party security certifications (such as ISO 27001 or SOC 2 Type II), custom customer-managed encryption keys (CMEK), or custom geographic residency guarantees beyond the underlying Google Cloud / Firebase project configuration.',
      'Deployment Owner Verification Note: Whether prompts sent to the Google Gemini API are excluded from provider model training or abuse-monitoring logs depends on the billing tier of the GEMINI_API_KEY configured by the deployment owner in Google AI Studio / Google Cloud Vertex AI.',
    ],
  },
];

export const PRIVACY_POLICY_SECTIONS: Array<{
  title: string;
  paragraphs: string[];
  bullets?: string[];
}> = [
  {
    title: '1. Scope & Audience',
    paragraphs: [
      'This Privacy Policy explains what information CA Saarthi AI (https://www.casaarthiai.in) collects, how uploaded invoices and accounting documents are processed, where extracted records are stored, and how users can delete their data.',
    ],
  },
  {
    title: '2. Information We Collect and Store',
    paragraphs: [
      'Depending on whether you use CA Saarthi AI in guest mode or signed-in workspace mode, the application processes and stores the following categories of data:',
    ],
    bullets: [
      'Account Profile Data: When you sign in via Google OAuth (Firebase Authentication), we store your user ID (uid), email address, display name, profile photo URL (if provided by Google), selected user mode (normal_user or ca_mode), firm role, and column preferences.',
      'Client Workspace Metadata: Client legal/trade name, 15-digit GSTIN, 10-character PAN, financial year (e.g., 2026-27), and optional notes created in the Clients & Team tab.',
      'Extracted Invoice & Document Records: Structured fields extracted from uploaded bills (supplier/buyer names and GSTINs, invoice number, dates, HSN/SAC line items, tax amounts, bank details, IRN/e-Way Bill numbers, approval status, audit trail) and the verbatim extracted text transcript (rawText / extractedText).',
      'Tally, Team & API Configuration: Per-client TallyPrime ledger names, invited team member records (name, email, role, assigned client IDs), and SHA-256 hashes of generated API keys.',
      'Browser LocalStorage State & Homepage Demo Counter: Theme preference, accent color, selected user mode, column preferences, persistent local workspace records/cache (ledgersutra_bills_v4, ledgersutra_documents_v4, ledgersutra_clients_v4, ledgersutra_tally_settings_v4), and a browser-local daily demo counter (ledgersutra_demo_scans_YYYY-MM-DD) used by the homepage demo widget to display remaining scans and pre-check the 3-scan/day limit before calling the server. Authoritative cross-browser guest cloud quota enforcement runs server-side; short-lived 5-minute guest demo tokens (X-CA-Saarthi-Demo-Token) are held strictly in browser memory and are never written to localStorage, sessionStorage, or cookies.',
      'Server-Side Guest Quota Accounting: Unauthenticated guest cloud OCR quotas (3 cloud demo scans/day, 2 requests/minute, and 2 concurrent requests per server instance) are enforced server-side across both the homepage demo and the guest workspace using a keyed one-way hash of the client network address in durable server-side quota storage. Raw IP addresses are not stored in quota counters or operational telemetry.',
    ],
  },
  {
    title: '3. How Uploaded Invoice Files Are Processed (Cloud OCR vs. Local Fallback)',
    paragraphs: [
      'When you upload a PDF or image invoice in the workspace, the binary file is read in your browser (20 MB file upload guard; up to 10 pages per PDF processed sequentially, with 11+ page PDFs rejected without truncation) to render page previews and extract any embedded PDF text layer.',
      'For signed-in workspace OCR (POST /api/extract-document with a verified Firebase ID token: up to 15 MB and up to 10 images per request—1 rendered page per sequential workspace call—30 requests/minute per account, 3 concurrent requests/instance) and public REST API callers (POST /api/v1/extract with an active API key: single file up to 15 MB per request, 30 requests/minute per key hash), document payloads are transmitted over HTTPS to the server, which forwards them to the Google Gemini API (@google/genai) and returns structured JSON. The server holds the temporary upload buffer in memory only for the duration of the extraction request and does not store the raw PDF or image file on server disk or in a cloud file bucket.',
      'For unauthenticated guest demos, cloud OCR requires a short-lived (5-minute, in-memory) server-signed demo token from POST /api/demo/token and is capped at 4 MB and 1 image per request with server-side quota enforcement (3 cloud demo scans/day, 2 requests/minute, 2 concurrent requests/instance; the homepage widget also maintains a 3/day browser-local counter in localStorage). Guest cloud OCR fails closed (HTTP 503) if durable server-side quota storage or token-signing configuration is unavailable, and returns HTTP 429 when the quota is reached. Whenever cloud OCR is unavailable, quota-limited, exceeds 4 MB for guests, or local re-scanning is triggered, local browser OCR runs inside your browser using PDF.js and Tesseract.js (eng+hin) without sending the image to an external OCR API (up to 10 pages/PDF in the workspace with no cloud daily quota; on the homepage quick demo widget, local Tesseract fallback runs on uploaded images while PDFs are directed to the workspace scanner).',
    ],
  },
  {
    title: '4. Where Extracted Data Is Stored',
    paragraphs: [
      'We distinguish temporary uploaded document files from saved workspace records: raw uploaded PDF/image binaries are ephemeral and discarded after extraction completes, whereas the resulting structured invoice records and verbatim text transcripts are persistently saved to your workspace so you can review, reconcile GSTR-2B, and export Tally XML or Excel files until you delete them:',
    ],
    bullets: [
      'Signed-In Cloud Workspace (Google Cloud Firestore): Saved under /users/{uid}/clients/{clientId}/bills and /documents, protected by Firebase Authentication and per-user ownership and RBAC rules in firestore.rules.',
      'Browser LocalStorage (Guest & Offline Persistence): Guest workspace bills, documents, client profiles, and settings are stored locally in your browser’s localStorage so your work persists across page reloads without uploading guest registers to a server database.',
      'No Legacy Server JSON Store: The legacy /api/nosql/store endpoint is permanently disabled (HTTP 410). Public REST API key verification requires a configured durable server-side key store and fails closed (HTTP 503) rather than falling back to local or /tmp JSON files.',
    ],
  },
  {
    title: '5. Data Retention & Instant User Deletion',
    paragraphs: [
      'Saved invoice records, client profiles, and text transcripts remain in your workspace until you choose to delete them. You can delete individual bills, specific client workspaces, or your entire account history at any time directly from the application interface. Refer to our Data Deletion Policy (/data-deletion) for step-by-step instructions.',
    ],
  },
];

export const DATA_DELETION_SECTIONS: Array<{
  title: string;
  paragraphs: string[];
  bullets?: string[];
}> = [
  {
    title: '1. What Is Ephemeral vs. What Is Persistently Stored',
    paragraphs: [
      'To give Chartered Accountants and their clients complete clarity over data lifecycle, CA Saarthi AI separates ephemeral file processing from persistent register storage:',
    ],
    bullets: [
      'Uploaded Binary Files (Ephemeral): Raw PDF, JPG, and PNG files submitted to /api/extract-document or /api/v1/extract are parsed in memory to extract text and fields and are discarded immediately after the HTTP response completes.',
      'Extracted Workspace Records (Persistent Until Deleted): The extracted bill fields, line items, verbatim text transcripts, client GSTIN profiles, Tally ledger mappings, team member entries, and SHA-256 API key hashes are stored in Google Cloud Firestore (when signed in) and in your browser’s localStorage until you delete them.',
    ],
  },
  {
    title: '2. How to Delete Individual Bills or Verbatim Text Records',
    paragraphs: [
      'In the Merged Excel Sheet tab or Exact Text History tab, click the Delete (trash icon) button next to any individual invoice row or document transcript. This removes that record from your active workspace state, updates local browser storage when signed out, and calls deleteBillFromUserAccount or deleteDocumentFromUserAccount when signed in to remove the document from Firestore (/users/{uid}/clients/{clientId}/bills/{billId} or /documents/{docId}).',
    ],
  },
  {
    title: '3. How to Delete an Entire Client Workspace',
    paragraphs: [
      'Open the Clients & Team tab in the workspace. You can archive a client or click Delete on any non-default client profile. When signed in, deleting a client invokes deleteClientFromFirestore, which removes the client profile document (/users/{uid}/clients/{clientId}) along with all bills and documents stored under that client.',
    ],
  },
  {
    title: '4. How to Purge All Account Workspace Data (Tab 7: Accuracy & API / Delete My Data)',
    paragraphs: [
      'Open Tab 7: Accuracy & API in the workspace, scroll to "Delete My Data — Self-Service Account Purge", click "Delete My Data (Purge All Workspaces & Bills)", and confirm. When signed in, this executes deleteEntireUserAccountDataFromFirestore(uid) with ownership verification, and clears browser storage and in-memory workspace state upon completion:',
    ],
    bullets: [
      'Every user-owned bill and document inside /users/{uid}/clients/{clientId}/bills and /documents across all client workspaces.',
      'Every client profile document inside /users/{uid}/clients (retained only if a nested deletion fails so a retry can finish safely).',
      'Any legacy root /users/{uid}/bills and /users/{uid}/documents records.',
      'Team member records (/users/{uid}/teamMembers) and API key hashes (/users/{uid}/apiKeys) for owner-role accounts, plus best-effort server revocation of deleted API key hashes.',
      'The root user profile document (/users/{uid}), deleted once all child collections succeed.',
      'All four account localStorage keys (ledgersutra_bills_v4, ledgersutra_documents_v4, ledgersutra_clients_v4, ledgersutra_tally_settings_v4, plus cached active client ID ledgersutra_active_client_id_v4) and active in-memory React workspace state.',
      'Honest failure & retry behaviour: If Firestore reports a permission or network error, no false success message is shown. Partial deletions report the remaining failures clearly and can be safely retried.',
    ],
  },
  {
    title: '5. Account Data Deletion vs. Authentication Account Deletion',
    paragraphs: [
      '"Delete My Data" permanently erases your CA Saarthi AI workspace data stored in Firestore and local browser storage, but it does not delete your Google account or Firebase Authentication login record. You remain signed in until you click Sign Out in the workspace header, and you can revoke CA Saarthi AI access anytime from your Google Account third-party access settings. To request removal of your Firebase Authentication user record or assistance verifying account deletion for a firm audit, contact support@casaarthiai.in.',
    ],
  },
];

export const ABOUT_PAGE_SECTIONS: Array<{
  title: string;
  paragraphs: string[];
  bullets?: string[];
}> = [
  {
    title: '1. Purpose: Solving Pre-Accounting Bottlenecks for Indian CA Practices',
    paragraphs: [
      'CA Saarthi AI is a specialized GST invoice OCR, TallyPrime XML export, and GSTR-2B reconciliation web application built for Indian Chartered Accountants, CA firms, GST practitioners, and accounting teams.',
      'Every month prior to GSTR-1 and GSTR-3B filing deadlines, accounting teams receive mixed folders of digital ERP PDFs, multi-page distributor bills, and mobile camera photos of purchase invoices. Keying those vouchers manually into TallyPrime or Excel—and reconciling them against GSTR-2B using fragile spreadsheet formulas—consumes valuable review time and introduces transcription errors in 15-character GSTINs, invoice numbers, and tax splits.',
    ],
  },
  {
    title: '2. Who Uses CA Saarthi AI',
    paragraphs: [
      'The workspace is designed around two complementary operating modes that share the same underlying data model:',
    ],
    bullets: [
      'CA / GST Audit Mode: Built for Chartered Accountants, tax consultants, and article assistants who need 15-digit GSTIN Mod-36 checksum validation, HSN/SAC line-item splits, CGST/SGST/IGST math verification, GSTR-2B 6-status matching, client-wise isolation, maker-checker approval queues, and TallyPrime XML voucher generation.',
      'Normal User / Business Mode: Built for client staff and small business owners who want a clean "1 Bill = 1 Row" purchase register with automatic horizontal expansion (Product 1, Product 2...) for multi-item bills and one-click Excel (.xlsx) downloads.',
    ],
  },
  {
    title: '3. Implemented Technical Capabilities',
    paragraphs: [
      'Every feature described on CA Saarthi AI corresponds to live, inspectable functionality inside the application:',
    ],
    bullets: [
      'Hybrid Bilingual OCR: Combines PDF.js X/Y coordinate text reconstruction, 2.0x High-DPI canvas contrast enhancement, cloud AI Vision, and local browser Tesseract.js (eng+hin) fallback.',
      'Deterministic GST Audit Engine: Validates 15-character GSTIN structure, all 37 Indian state codes, Mod-36 check digits, embedded PANs, duplicate invoice collisions, and Taxable + Tax = Grand Total math.',
      'Accounting & ERP Exports: Generates TallyPrime XML vouchers (with pre-export validation and optional party ledger creation), multi-sheet Excel (.xlsx), CSV, Zoho Books CSV, Busy Accounting Excel, JSON, and SQL scripts.',
      'GSTR-2B Reconciliation: Parses GST portal GSTR-2B JSON and Excel files, normalizes invoice numbers, runs fuzzy amount/date matching with configurable rupee tolerance, and exports a 7-sheet Excel working paper.',
      'Built-In Ground-Truth Accuracy Benchmark: Rather than publishing unverified accuracy claims, the QA & API tab includes a live Accuracy Test tool where firms can upload their own sample invoices alongside a ground-truth Excel sheet to measure exact field-level accuracy.',
    ],
  },
];

export const HOW_IT_WORKS_SECTIONS: Array<{
  step: string;
  title: string;
  description: string;
  reviewNote: string;
}> = [
  {
    step: 'Step 01',
    title: 'Select or Create Your Client GSTIN Workspace',
    description:
      'Choose the active client from the header switcher or add a new client profile with their Legal Name, 15-digit GSTIN, PAN, and Financial Year. All bills, Tally ledger settings, and GSTR-2B reconciliations stay scoped to that client.',
    reviewNote: 'Confirm the client’s 15-digit GSTIN and Financial Year so Buyer GSTIN checks and Tally company mappings align.',
  },
  {
    step: 'Step 02',
    title: 'Upload Single or Batch Invoices (PDF, JPG, JPEG, PNG, WEBP, QR)',
    description:
      'Drop PDFs (up to 10 pages/PDF; 11+ page PDFs rejected without truncation) or JPG/JPEG/PNG/WEBP photos up to 20 MB per file into the Workspace Scanner or sequential Batch Queue. Stage limits: embedded PDF text extraction, 1.0x preview rendering, sequential 2.0x High-DPI rendering (1 active canvas at a time on scanned pages), local Tesseract (eng+hin) fallback, and Deep Re-Scan each cover up to 10 pages/PDF; Workspace UI forwards 1 rendered page image per /api/extract-document request (25s timeout, 1 transient retry). Guest cloud demo enforces 4 MB payload, 1 image/request, 2 req/min, 3 cloud scans/day, and 2 concurrent/instance before automatic local Tesseract fallback (homepage widget runs local fallback on images only); Signed-in workspace allows 15 MB/request (endpoint accepts up to 10 images; UI sends 1/call), 30 req/min/account, and 3 concurrent/instance.',
    reviewNote: 'Monitor per-file progress bars in the batch queue; low-confidence or math-variance bills are automatically flagged as "Needs Review".',
  },
  {
    step: 'Step 03',
    title: 'Verify GSTIN Checksums, Duplicates & Line Items Side-by-Side',
    description:
      'Inspect the high-resolution document preview on the left alongside editable header fields, line items, and the deterministic CA Validation panel on the right. Resolve any duplicate invoice alerts or Mod-36 GSTIN checksum warnings.',
    reviewNote: 'In multi-member firms, Staff submit verified bills to "Pending Review" and Reviewers/Owners mark them "Approved".',
  },
  {
    step: 'Step 04',
    title: 'Reconcile Against Portal GSTR-2B & Export to TallyPrime or Excel',
    description:
      'Upload the client’s portal GSTR-2B JSON or Excel file to classify every purchase voucher across 6 reconciliation statuses, then export your approved register to TallyPrime XML, multi-sheet Excel (.xlsx), Zoho Books CSV, Busy Excel, JSON, or SQL.',
    reviewNote: 'Review the Pre-Export Validation modal before Tally XML download to fix or skip any blocked vouchers.',
  },
];

export const API_DOCS_SPEC = {
  endpoint: 'POST /api/v1/extract',
  auxiliaryEndpoints: [
    {
      method: 'POST',
      path: '/api/v1/extract',
      summary:
        'Extract structured GST invoice header fields, tax breakups, line items, and verbatim text from a PDF or image. Strictly requires an active API key in Authorization: Bearer <key> or x-api-key (missing/invalid keys return HTTP 403; fails closed with HTTP 503 if durable key storage is unavailable).',
    },
    {
      method: 'POST',
      path: '/api/gstin/verify',
      summary: 'Validate 15-character GSTIN format, Indian state code (01–38), Mod-36 check character, and embedded PAN constitution.',
    },
    {
      method: 'POST',
      path: '/api/v1/keys/register',
      summary:
        'Register or revoke a 64-character SHA-256 API key hash via /api/v1/keys/* (POST/DELETE). Requires a verified Firebase ID token (Authorization: Bearer <idToken>) with a verified email address; fails closed with HTTP 503 if durable server-side key storage is unconfigured.',
    },
    {
      method: 'GET',
      path: '/api/gstin/status-config',
      summary: 'Check whether the deterministic GSTIN verification service is active.',
    },
  ],
  authDescription:
    'Public REST API (POST /api/v1/extract): Strictly requires an active API key supplied in the Authorization: Bearer <api_key> header or the x-api-key: <api_key> header. Keys are generated in Workspace > QA & API (prefixed with ls_live_), hashed in the browser using SHA-256, and verified server-side against durable key storage. Unauthenticated requests are never accepted or routed to a fallback key: missing, invalid, or revoked keys are rejected with HTTP 403 (INVALID_OR_REVOKED_API_KEY), and if durable server-side key storage is unconfigured or unreachable, the endpoint fails closed with HTTP 503 (PUBLIC_API_KEY_STORE_UNAVAILABLE). Browser OCR is authenticated separately on POST /api/extract-document using either a verified Firebase ID token (signed-in users) or a short-lived 5-minute server-signed guest demo token (X-CA-Saarthi-Demo-Token from POST /api/demo/token, stored in browser memory only); sending an ls_live_ API key to /api/extract-document returns HTTP 403 (USE_PUBLIC_REST_ENDPOINT).',
  limitsDescription:
    'Limits differ by workflow and separate per-request payload size from PDF page caps. Public REST API (POST /api/v1/extract): single file per request up to 15 MB (15,728,640 bytes) payload and 30 requests/minute per API key hash (in-memory 60-second per-instance window with X-RateLimit-Limit, X-RateLimit-Remaining, and X-RateLimit-Reset headers; no workspace page-splitter loop is applied server-side). Signed-in workspace browser OCR (POST /api/extract-document with Firebase ID token): 20 MB browser file upload guard, up to 10 pages per PDF processed sequentially (11+ page PDFs rejected without truncation), up to 15 MB and up to 10 images per API call (workspace sends 1 rendered page per call), 30 requests/minute per account, and 3 concurrent requests/instance. Guest cloud demo (POST /api/extract-document with 5-minute in-memory server-signed token): 4 MB max payload, 1 image per request, 2 requests/minute, 3 cloud demo scans/day enforced server-side per keyed hashed network address (plus a 3/day browser-local counter on the homepage demo widget), and 2 concurrent guest requests/instance. Local browser OCR fallback (PDF.js + Tesseract.js eng+hin): up to 10 pages per PDF (20 MB file upload guard) in the workspace with no cloud daily quota (homepage quick demo runs local Tesseract fallback on uploaded images and directs PDFs to the workspace scanner).',
  errorCodes: [
    {
      status: 400,
      code: 'INVALID_MULTIPART_PAYLOAD / INVALID_REQUEST_BODY / EMPTY_DOCUMENT',
      description: 'The request did not contain a valid "file" field in multipart/form-data or valid "fileBase64" / "embeddedText" in application/json.',
    },
    {
      status: 403,
      code: 'INVALID_OR_REVOKED_API_KEY',
      description:
        'No API key was supplied in Authorization: Bearer <key> or x-api-key, or the SHA-256 hash of the provided API key does not match an active key in durable storage (invalid, revoked, or deleted).',
    },
    {
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      description: 'The uploaded request payload exceeds the 15 MB maximum size limit.',
    },
    {
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      description: 'More than 30 requests were sent within a 60-second window for the same API key hash.',
    },
    {
      status: 502,
      code: 'EXTRACTION_UPSTREAM_FAILED / EXTRACTION_INVALID_MODEL_RESPONSE / EXTRACTION_UPSTREAM_TIMEOUT',
      description:
        'All configured upstream AI extraction models failed, returned unparseable output, or timed out. No placeholder invoice payload is fabricated.',
    },
    {
      status: 503,
      code: 'PUBLIC_API_KEY_STORE_UNAVAILABLE / EXTRACTION_SERVICE_UNAVAILABLE',
      description:
        'Fail-closed response returned when durable server-side API key verification storage is unconfigured/unreachable (PUBLIC_API_KEY_STORE_UNAVAILABLE) or when cloud extraction service credentials are not configured (EXTRACTION_SERVICE_UNAVAILABLE).',
    },
  ],
};

function escapeHtmlAttr(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates crawlable SSR HTML body + head metadata for public routes so search engine
 * crawlers and page extractors see the complete, unique, page-specific H1, breadcrumbs,
 * pricing cards, feature breakdowns, security/privacy policies, API docs, FAQs, and internal links.
 */
export function getPrerenderedSeoHtml(rawUrlOrPath: string): {
  title: string;
  h1: string;
  description: string;
  canonicalUrl: string;
  robots: 'index, follow' | 'noindex, follow' | 'noindex, nofollow';
  statusCode: 200 | 301 | 404 | 410;
  routeKind: RouteAuditResolution['routeKind'];
  redirectTo?: string;
  hreflangHtml: string;
  jsonLdString: string;
  ssrBodyHtml: string;
} {
  const {
    cleanPath,
    canonicalUrl,
    title,
    h1,
    description,
    breadcrumbName,
    robots,
    statusCode,
    routeKind,
    redirectTo,
    pageFaqs,
    seoSpec,
    articleSpec,
    hindiSpec,
  } = resolvePageSeoMetadata(rawUrlOrPath);
  const jsonLdString = JSON.stringify(buildJsonLdGraph(rawUrlOrPath));

  const alternates = getHreflangAlternates(cleanPath);
  const hreflangHtml = alternates
    ? `<link rel="alternate" hreflang="en-IN" href="${escapeHtmlAttr(alternates.enUrl)}" />\n    <link rel="alternate" hreflang="hi-IN" href="${escapeHtmlAttr(alternates.hiUrl)}" />\n    <link rel="alternate" hreflang="x-default" href="${escapeHtmlAttr(alternates.enUrl)}" />`
    : '';

  const isHindiRoute = cleanPath === '/hi' || cleanPath.startsWith('/hi/');

  const sharedNavHtml = isHindiRoute
    ? `<header>
    <nav aria-label="मुख्य साइट नेविगेशन">
      <a href="/hi">${escapeHtmlAttr(BRAND_NAME)}</a>
      <a href="/hi">होम</a>
      <a href="/app">वर्कस्पेस</a>
      <a href="/hi/features">फीचर्स</a>
      <a href="/how-it-works">कार्यप्रणाली</a>
      <a href="/hi/pricing">प्राइसिंग</a>
      <a href="/blog">CA ब्लॉग</a>
      <a href="/api-docs">REST API</a>
      <a href="/">English (/)</a>
    </nav>
  </header>`
    : `<header>
    <nav aria-label="Primary site navigation">
      <a href="/">${escapeHtmlAttr(BRAND_NAME)}</a>
      <a href="/">Home</a>
      <a href="/app">Workspace</a>
      <a href="/features">Features</a>
      <a href="/how-it-works">How It Works</a>
      <a href="/pricing">Pricing</a>
      <a href="/blog">Blog</a>
      <a href="/api-docs">API</a>
      <a href="/hi">हिंदी (/hi)</a>
    </nav>
  </header>`;

  const breadcrumbNavHtml =
    cleanPath !== '/' && cleanPath !== '/hi'
      ? isHindiRoute
        ? `<nav aria-label="ब्रेडक्रम्ब">
          <a href="/hi">होम</a> &gt; ${
            seoSpec
              ? `<a href="/hi/features">फीचर्स</a> &gt; <span aria-current="page">${escapeHtmlAttr(breadcrumbName)}</span>`
              : `<span aria-current="page">${escapeHtmlAttr(breadcrumbName)}</span>`
          }
        </nav>`
        : `<nav aria-label="Breadcrumb">
          <a href="/">Home</a> &gt; ${
            articleSpec
              ? `<a href="/blog">Blog</a> &gt; <span aria-current="page">${escapeHtmlAttr(articleSpec.title)}</span>`
              : seoSpec
              ? `<a href="/features">Features</a> &gt; <span aria-current="page">${escapeHtmlAttr(breadcrumbName)}</span>`
              : `<span aria-current="page">${escapeHtmlAttr(breadcrumbName)}</span>`
          }
        </nav>`
      : '';

  const sharedFooterHtml = isHindiRoute
    ? `<footer>
    <p>भारतीय चार्टर्ड अकाउंटेंट्स, GST प्रैक्टिशनर्स और टैक्स कंसल्टेंट्स के लिए निर्मित। किसी भी बिल को स्कैन करें, 15-अंकीय GSTIN और टैक्स गणित की जांच करें, पोर्टल JSON/Excel से GSTR-2B का मिलान करें और TallyPrime XML, Excel, CSV, JSON या SQL में एक्सपोर्ट करें।</p>
    <nav aria-label="फ़ुटर नेविगेशन">
      <a href="/hi">https://www.casaarthiai.in/hi</a>
      <a href="/invoice-ocr-for-ca">CA फर्मों के लिए इनवॉइस OCR</a>
      <a href="/hi/gst-invoice-to-tally">GST इनवॉइस से TallyPrime XML</a>
      <a href="/hi/gstr-2b-reconciliation-excel">Excel में GSTR-2B रिकन्सिलिएशन</a>
      <a href="/bulk-invoice-processing-for-ca">CA के लिए बल्क इनवॉइस प्रोसेसिंग</a>
      <a href="/gst-invoice-data-extraction">GST इनवॉइस डेटा एक्सट्रैक्शन</a>
      <a href="/hi/pdf-invoice-to-excel">PDF इनवॉइस से Excel कन्वर्टर</a>
      <a href="/bulk-invoice-processing">बैच इनवॉइस प्रोसेसिंग</a>
      <a href="/invoice-automation-for-accountants">अकाउंटेंट्स के लिए इनवॉइस ऑटोमेशन</a>
      <a href="/document-scanning-software">डॉक्यूमेंट स्कैनिंग सॉफ्टवेयर</a>
      <a href="/hi/features">सभी GST प्रैक्टिस फीचर्स</a>
      <a href="/how-it-works">यह कैसे काम करता है</a>
      <a href="/hi/pricing">प्राइसिंग और CA फर्म पायलट</a>
      <a href="/faq">अक्सर पूछे जाने वाले प्रश्न (FAQ)</a>
      <a href="/security">सुरक्षा और डेटा आइसोलेशन</a>
      <a href="/privacy">प्राइवेसी पॉलिसी</a>
      <a href="/terms">सेवा की शर्तें</a>
      <a href="/data-deletion">डेटा विलोपन नीति</a>
      <a href="/about">CA Saarthi AI के बारे में</a>
      <a href="/contact">संपर्क करें और डेमो बुक करें</a>
      <a href="/blog">सभी ब्लॉग गाइड्स और ट्यूटोरियल</a>
      <a href="/">English Homepage (/)</a>
    </nav>
  </footer>`
    : `<footer>
    <nav aria-label="Footer navigation">
      <a href="/">https://www.casaarthiai.in</a>
      <a href="/invoice-ocr-for-ca">Invoice OCR for CA Firms</a>
      <a href="/gst-invoice-to-tally">GST Invoice to TallyPrime XML</a>
      <a href="/gstr-2b-reconciliation-excel">GSTR-2B Reconciliation in Excel</a>
      <a href="/bulk-invoice-processing-for-ca">Bulk Invoice Processing for CA</a>
      <a href="/gst-invoice-data-extraction">GST Invoice Data Extraction</a>
      <a href="/pdf-invoice-to-excel">PDF Invoice to Excel Converter</a>
      <a href="/bulk-invoice-processing">Bulk Invoice Processing</a>
      <a href="/invoice-automation-for-accountants">Invoice Automation for Accountants</a>
      <a href="/document-scanning-software">Document Scanning Software</a>
      <a href="/features">All GST Practice Features</a>
      <a href="/how-it-works">How It Works</a>
      <a href="/pricing">Pricing &amp; CA Firm Pilots</a>
      <a href="/faq">FAQ</a>
      <a href="/security">Security &amp; Data Isolation</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
      <a href="/data-deletion">Data Deletion Policy</a>
      <a href="/about">About CA Saarthi AI</a>
      <a href="/contact">Contact &amp; Book a Demo</a>
      <a href="/blog">All Blog Articles &amp; Tutorials</a>
      ${RESOURCE_ARTICLES.map((a) => `<a href="${escapeHtmlAttr(a.path)}">${escapeHtmlAttr(a.title)}</a>`).join('\n      ')}
    </nav>
  </footer>`;

  let ssrBodyHtml = '';

  if (routeKind === 'obsolete_gone') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        <h1>410 Gone — Page Permanently Removed</h1>
        <p>This discontinued URL (${escapeHtmlAttr(cleanPath)}) has been permanently removed. ${escapeHtmlAttr(BRAND_NAME)} focuses exclusively on GST invoice OCR, GSTR-2B reconciliation, TallyPrime XML, and accounting automation. <a href="/">Return to ${escapeHtmlAttr(BRAND_NAME)} Homepage</a>.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (routeKind === 'not_found') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        <h1>404 — Page Not Found</h1>
        <p>The requested URL (${escapeHtmlAttr(cleanPath)}) does not exist on ${escapeHtmlAttr(BRAND_NAME)}. <a href="/">Back to Homepage</a>.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/hi/pricing') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(hindiSpec ? hindiSpec.subtitle : description)}</p>
        <p>पायलट CA फर्मों के लिए अर्ली-एक्सेस प्राइसिंग। हमारे तीन संरचित प्रैक्टिस प्लान की तुलना नीचे करें:</p>
        <section>
          <h2>CA Saarthi AI प्रैक्टिस प्राइसिंग प्लान</h2>
          ${PRACTICE_PRICING_PLANS_HI.map(
            (plan) => `<article>
            <h3>${escapeHtmlAttr(plan.name)} — ${escapeHtmlAttr(plan.price)}</h3>
            <p>${escapeHtmlAttr(plan.tier)} · ${escapeHtmlAttr(plan.subtitle)}</p>
            <p><strong>किसके लिए उपयुक्त:</strong> ${escapeHtmlAttr(plan.audience)}</p>
            <ul>
              ${plan.features.map((f) => `<li>${escapeHtmlAttr(f)}</li>`).join('')}
            </ul>
            <p><a href="${escapeHtmlAttr(plan.ctaHref)}">${escapeHtmlAttr(plan.ctaLabel)}</a></p>
          </article>`
          ).join('\n          ')}
        </section>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/pricing') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(hindiSpec ? hindiSpec.subtitle : description)}</p>
        <p>Early-access pricing — locked for pilot CA firms. Compare our three structured tiers below:</p>
        <section>
          <h2>CA Saarthi AI Practice Pricing Plans</h2>
          ${PRACTICE_PRICING_PLANS.map(
            (plan) => `<article>
            <h3>${escapeHtmlAttr(plan.name)} — ${escapeHtmlAttr(plan.price)}</h3>
            <p>${escapeHtmlAttr(plan.tier)} · ${escapeHtmlAttr(plan.subtitle)}</p>
            <p><strong>Designed for:</strong> ${escapeHtmlAttr(plan.audience)}</p>
            <ul>
              ${plan.features.map((f) => `<li>${escapeHtmlAttr(f)}</li>`).join('')}
            </ul>
            <p><a href="${escapeHtmlAttr(plan.ctaHref)}">${escapeHtmlAttr(plan.ctaLabel)}</a></p>
          </article>`
          ).join('\n          ')}
        </section>
        <section>
          <h2>How Plan Differences Work in Practice</h2>
          <p><strong>Starter / Trial (₹0 / month):</strong> Includes 3 built-in GST sample invoices plus guest cloud demo access without login (up to 3 cloud scans/day, 2 requests/minute, and 2 concurrent requests per server instance enforced server-side per hashed network address, 4 MB max payload and 1 image per request using a 5-minute in-memory server-signed token; the homepage demo widget also tracks a 3/day browser-local count in localStorage). In the workspace, guest sessions share the 20 MB file upload guard and up to 10 pages per PDF limit (11+ page PDFs rejected without silent truncation): embedded PDF text extraction, 1.0x preview rendering, sequential 2.0x rendering (1 page canvas at a time on scanned pages), per-page local Tesseract (eng+hin) fallback, and Deep Re-Scan all support up to 10 pages/PDF, while workspace UI forwards 1 rendered page image per cloud call—so once guest cloud quota (429), 503 unavailability, or the 4 MB payload cap hits, remaining scanned pages fall back to local browser OCR (homepage quick demo runs local fallback on uploaded images only). Signed-in workspace sessions allow 20 MB browser file uploads, up to 10 pages per PDF processed sequentially across embedded text, rendering, UI cloud calls (1 page image forwarded per sequential request; endpoint accepts up to 10 images and 15 MB/request), local Tesseract fallback, and Deep Re-Scan, plus 30 requests/minute and 3 concurrent requests/instance per account, with exports to <a href="/gst-invoice-to-tally">TallyPrime XML</a> and <a href="/pdf-invoice-to-excel">Excel (.xlsx)</a>. Programmatic <a href="/api-docs">POST /api/v1/extract</a> calls authenticate separately with an active API key (single file up to 15 MB per request, 30 requests/minute per key).</p>
          <p><strong>CA Practice Pro (₹1,499 / month):</strong> Designed for solo CAs and GST practitioners managing multiple monthly retainer clients, adding client-wise GSTIN workspace separation, the 6-status <a href="/gstr-2b-reconciliation-excel">GSTR-2B JSON &amp; Excel Reconciliation</a> engine (7-sheet workbook), Zoho Books CSV and Busy Accounting Excel exports, and extended e-Invoice IRN, e-Way Bill, bank IFSC, and Bill of Entry field extraction.</p>
          <p><strong>Firm / Enterprise (₹3,999 / month):</strong> Built for multi-partner CA firms needing firm-wide multi-client workspaces, role-based team access (Owner/CA, Reviewer, and Staff roles), maker-checker bill approval workflows with audit trails, and programmatic access to <a href="/api-docs">POST /api/v1/extract</a> (enforced rate limit: 30 requests/minute per API key hash and 15 MB maximum payload). Commercial billing and firm pilot onboarding are configured via <a href="/contact">Contact &amp; Book a Demo</a>.</p>
          <p>Explore <a href="/features">all implemented GST practice features</a>, review our <a href="/security">Security &amp; Data Isolation architecture</a>, or <a href="/contact">Contact us to book a CA firm pilot walkthrough</a>.</p>
        </section>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/features' || cleanPath === '/hi/features') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(hindiSpec ? hindiSpec.subtitle : description)}</p>
        <p>Every capability listed below is implemented in the ${escapeHtmlAttr(BRAND_NAME)} workspace. Each section details what the module does, what input it accepts, what output it produces, what the Chartered Accountant or accountant must review, and technical limitations.</p>
        ${DETAILED_FEATURES_SPECS.map(
          (feat) => `<section id="${escapeHtmlAttr(feat.id)}">
          <h2>${escapeHtmlAttr(feat.number)}. ${escapeHtmlAttr(feat.title)}</h2>
          <p><strong>Capability Overview:</strong> ${escapeHtmlAttr(feat.whatItDoes)}</p>
          <ul>
            <li><strong>Input Accepted:</strong> ${escapeHtmlAttr(feat.inputAccepted)}</li>
            <li><strong>Output Produced:</strong> ${escapeHtmlAttr(feat.outputProduced)}</li>
            <li><strong>What the CA / Accountant Needs to Review:</strong> ${escapeHtmlAttr(feat.whatCaNeedsToReview)}</li>
            <li><strong>Known Limitations:</strong> ${escapeHtmlAttr(feat.limitations)}</li>
          </ul>
          <p><a href="${escapeHtmlAttr(feat.linkHref)}">${escapeHtmlAttr(feat.linkLabel)}</a></p>
        </section>`
        ).join('\n        ')}
        <p>Ready to evaluate these capabilities on your own client invoices? <a href="/app">Open the Live CA Workspace</a> or compare <a href="/pricing">CA Practice Pricing Plans</a>.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/security') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>This page documents the exact authentication, OCR processing, Firestore database isolation, role-based access control, and encryption mechanisms implemented in the ${escapeHtmlAttr(BRAND_NAME)} codebase.</p>
        ${SECURITY_ARCHITECTURE_SECTIONS.map(
          (sec) => `<section>
          <h2>${escapeHtmlAttr(sec.title)}</h2>
          ${sec.paragraphs.map((p) => `<p>${escapeHtmlAttr(p)}</p>`).join('')}
          ${sec.bullets ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtmlAttr(b)}</li>`).join('')}</ul>` : ''}
        </section>`
        ).join('\n        ')}
        <p>Related Trust Pages: <a href="/privacy">Privacy Policy</a> · <a href="/data-deletion">Data Deletion Policy</a> · <a href="/terms">Terms of Service</a> · <a href="/contact">Contact Security &amp; Support</a></p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/privacy') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>Last Updated: November 2026 · Support: <a href="mailto:support@casaarthiai.in">support@casaarthiai.in</a></p>
        ${PRIVACY_POLICY_SECTIONS.map(
          (sec) => `<section>
          <h2>${escapeHtmlAttr(sec.title)}</h2>
          ${sec.paragraphs.map((p) => `<p>${escapeHtmlAttr(p)}</p>`).join('')}
          ${sec.bullets ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtmlAttr(b)}</li>`).join('')}</ul>` : ''}
        </section>`
        ).join('\n        ')}
        <p>See also: <a href="/security">Security &amp; Data Isolation Architecture</a> · <a href="/data-deletion">Data Deletion Policy</a> · <a href="/terms">Terms of Service</a></p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/data-deletion') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>Last Updated: November 2026 · Support: <a href="mailto:support@casaarthiai.in">support@casaarthiai.in</a></p>
        ${DATA_DELETION_SECTIONS.map(
          (sec) => `<section>
          <h2>${escapeHtmlAttr(sec.title)}</h2>
          ${sec.paragraphs.map((p) => `<p>${escapeHtmlAttr(p)}</p>`).join('')}
          ${sec.bullets ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtmlAttr(b)}</li>`).join('')}</ul>` : ''}
        </section>`
        ).join('\n        ')}
        <p>See also: <a href="/privacy">Privacy Policy</a> · <a href="/security">Security &amp; Data Isolation</a> · <a href="/app">Open Workspace to Manage Data</a></p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/about') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(description)}</p>
        ${ABOUT_PAGE_SECTIONS.map(
          (sec) => `<section>
          <h2>${escapeHtmlAttr(sec.title)}</h2>
          ${sec.paragraphs.map((p) => `<p>${escapeHtmlAttr(p)}</p>`).join('')}
          ${sec.bullets ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtmlAttr(b)}</li>`).join('')}</ul>` : ''}
        </section>`
        ).join('\n        ')}
        <p>Explore <a href="/features">GST Practice Features</a>, <a href="/pricing">Pricing Plans</a>, <a href="/security">Security &amp; Data Isolation</a>, or <a href="/contact">Contact our team</a>.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/api-docs') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(description)}</p>
        <section>
          <h2>1. Available API Endpoints</h2>
          <ul>
            ${API_DOCS_SPEC.auxiliaryEndpoints
              .map((ep) => `<li><strong>${escapeHtmlAttr(ep.method)} ${escapeHtmlAttr(ep.path)}:</strong> ${escapeHtmlAttr(ep.summary)}</li>`)
              .join('')}
          </ul>
        </section>
        <section>
          <h2>2. Authentication &amp; SHA-256 Key Hashing</h2>
          <p>${escapeHtmlAttr(API_DOCS_SPEC.authDescription)}</p>
        </section>
        <section>
          <h2>3. Rate Limits &amp; Payload Constraints</h2>
          <p>${escapeHtmlAttr(API_DOCS_SPEC.limitsDescription)}</p>
        </section>
        <section>
          <h2>4. Request Formats (Multipart &amp; JSON Base64)</h2>
          <pre>curl -X POST ${escapeHtmlAttr(SITE_DOMAIN)}/api/v1/extract \\
  -H "Authorization: Bearer ls_live_your_api_key_here" \\
  -F "file=@/path/to/purchase_invoice.pdf"</pre>
          <pre>curl -X POST ${escapeHtmlAttr(SITE_DOMAIN)}/api/v1/extract \\
  -H "x-api-key: ls_live_your_api_key_here" \\
  -H "Content-Type: application/json" \\
  -d '{"fileName":"tax_invoice_842.pdf","mimeType":"application/pdf","fileBase64":"JVBERi0xLjQK..."}'</pre>
        </section>
        <section>
          <h2>5. 200 OK JSON Response Schema</h2>
          <p>Successful calls to <code>POST /api/v1/extract</code> return HTTP 200 with <code>success: true</code>, <code>apiVersion: "v1"</code>, <code>fileName</code>, <code>extractedAt</code> (ISO-8601 timestamp), and an <code>invoice</code> object containing <code>shopName</code>, <code>sellerGstin</code>, <code>supplierPan</code>, <code>buyerName</code>, <code>buyerGstin</code>, <code>invoiceNumber</code>, <code>billDate</code>, <code>placeOfSupply</code>, <code>voucherType</code>, <code>irn</code>, <code>ewayBillNo</code>, <code>subtotal</code>, <code>cgstAmount</code>, <code>sgstAmount</code>, <code>igstAmount</code>, <code>taxAmount</code>, <code>grandTotal</code>, <code>billItems</code> (array of line items with <code>itemName</code>, <code>hsnSac</code>, <code>quantity</code>, <code>unit</code>, <code>unitPrice</code>, <code>taxableValue</code>, <code>gstRate</code>, <code>cgstAmount</code>, <code>sgstAmount</code>, <code>igstAmount</code>, <code>lineTotal</code>), and <code>exactRawText</code>.</p>
        </section>
        <section>
          <h2>6. Error Handling &amp; Status Codes</h2>
          <ul>
            ${API_DOCS_SPEC.errorCodes
              .map((err) => `<li><strong>HTTP ${err.status} (${escapeHtmlAttr(err.code)}):</strong> ${escapeHtmlAttr(err.description)}</li>`)
              .join('')}
          </ul>
        </section>
        <p>Generate and test your API keys in the <a href="/app">CA Workspace (QA &amp; API Tab)</a> or view <a href="/pricing">Firm &amp; Enterprise API plans</a>.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/how-it-works') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(description)}</p>
        ${HOW_IT_WORKS_SECTIONS.map(
          (st) => `<section>
          <h2>${escapeHtmlAttr(st.step)}: ${escapeHtmlAttr(st.title)}</h2>
          <p>${escapeHtmlAttr(st.description)}</p>
          <p><strong>CA Review Checkpoint:</strong> ${escapeHtmlAttr(st.reviewNote)}</p>
        </section>`
        ).join('\n        ')}
        <p>Explore <a href="/gst-invoice-to-tally">TallyPrime XML Import</a>, <a href="/gstr-2b-reconciliation-excel">GSTR-2B Reconciliation in Excel</a>, <a href="/features">All Features</a>, and <a href="/pricing">Pricing Plans</a>.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/blog') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(description)}</p>
        <section>
          <h2>All GST, TallyPrime &amp; Audit Automation Guides</h2>
          <ul>
            ${RESOURCE_ARTICLES.map(
              (art) => `<li>
              <h3><a href="${escapeHtmlAttr(art.path)}">${escapeHtmlAttr(art.title)}</a></h3>
              <p>${escapeHtmlAttr(art.category)} · ${escapeHtmlAttr(art.readTime)} · Published ${escapeHtmlAttr(art.publishedDate)}</p>
              <p>${escapeHtmlAttr(art.summary)}</p>
            </li>`
            ).join('\n            ')}
          </ul>
        </section>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/terms') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>Last Updated: November 2026 · Support: <a href="mailto:support@casaarthiai.in">support@casaarthiai.in</a></p>
        <section>
          <h2>1. Professional Verification Responsibility</h2>
          <p>${escapeHtmlAttr(BRAND_NAME)} is an OCR extraction and accounting preparation tool designed for Chartered Accountants and tax practitioners. Because OCR output depends on document print quality and layout, users must review and verify extracted GSTINs, invoice dates, HSN/SAC codes, tax amounts, GSTR-2B match statuses, and TallyPrime XML vouchers before filing statutory GST returns or financial statements.</p>
        </section>
        <section>
          <h2>2. Acceptable Demo, Workspace &amp; API Usage</h2>
          <p>Unauthenticated guest cloud demo scans use a short-lived (5-minute, in-memory) server-signed token and are enforced server-side at up to 3 cloud scans/day, 2 requests/minute, 4 MB max payload, and 1 image per request (with a matching 3/day browser-local counter on the homepage demo widget; local browser OCR fallback remains available). Programmatic calls to <code>POST /api/v1/extract</code> strictly require an active API key and are subject to 30 requests per minute per API key hash and a maximum request payload of 15 MB.</p>
        </section>
        <section>
          <h2>3. Data Ownership &amp; Deletion</h2>
          <p>You retain ownership of the client profiles and invoice records uploaded to your workspace. You may export or permanently delete your records at any time as detailed in our <a href="/privacy">Privacy Policy</a> and <a href="/data-deletion">Data Deletion Policy</a>.</p>
        </section>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/contact') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>Schedule a live walkthrough of <a href="/gst-invoice-to-tally">TallyPrime XML import</a>, <a href="/gstr-2b-reconciliation-excel">GSTR-2B reconciliation in Excel</a>, and multi-client CA firm workspaces with our engineering team at <a href="mailto:support@casaarthiai.in">support@casaarthiai.in</a>.</p>
        <p>Compare our <a href="/pricing">Starter (₹0), CA Practice Pro (₹1,499/month), and Firm / Enterprise (₹3,999/month) plans</a> or test the <a href="/app">live workspace</a> directly.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (seoSpec) {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <article>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(hindiSpec ? hindiSpec.subtitle : seoSpec.subtitle)}</p>
        <p>${escapeHtmlAttr(seoSpec.problemStatement)}</p>
        ${(seoSpec.longFormParagraphs || []).map((p) => `<p>${escapeHtmlAttr(p)}</p>`).join('')}
        <p>Explore related workflows: <a href="/invoice-ocr-for-ca">Invoice OCR Software for CA Firms</a>, <a href="/gst-invoice-to-tally">Convert GST Invoices to TallyPrime XML</a>, <a href="/gstr-2b-reconciliation-excel">GSTR-2B Reconciliation in Excel</a>, <a href="/pdf-invoice-to-excel">Convert PDF Invoices to Excel (.XLSX)</a>, <a href="/blog/gstr-2b-reconciliation-in-excel-step-by-step">GSTR-2B Reconciliation Step-by-Step Guide</a>, <a href="/blog/how-to-import-purchase-invoices-into-tallyprime-from-pdf">How to Import PDF Purchase Invoices into TallyPrime</a>, and <a href="/pricing">CA Firm Pricing Plans</a>.</p>
        <section>
          <h2>How ${escapeHtmlAttr(BRAND_NAME)} Works</h2>
          <ul>
            ${seoSpec.workflowSteps
              .map((step) => `<li><strong>${escapeHtmlAttr(step.title)}:</strong> ${escapeHtmlAttr(step.detail)}</li>`)
              .join('')}
          </ul>
        </section>
        <section>
          <h2>Key Capabilities</h2>
          <ul>
            ${seoSpec.keyCapabilities
              .map((cap) => `<li><strong>${escapeHtmlAttr(cap.title)}:</strong> ${escapeHtmlAttr(cap.description)}</li>`)
              .join('')}
          </ul>
        </section>
        ${
          pageFaqs.length > 0
            ? `<section><h2>Frequently Asked Questions</h2>${pageFaqs
                .map((f) => `<div><h3>${escapeHtmlAttr(f.question)}</h3><p>${escapeHtmlAttr(f.answer)}</p></div>`)
                .join('')}</section>`
            : ''
        }
      </article>
      ${sharedFooterHtml}
    </div>`;
  } else if (articleSpec) {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <article>
        ${breadcrumbNavHtml}
        <p>Published ${escapeHtmlAttr(articleSpec.publishedDate)} · Updated ${escapeHtmlAttr(articleSpec.modifiedDate || articleSpec.publishedDate)} · By <a href="/about">${escapeHtmlAttr(DEFAULT_CA_AUTHOR.name)} (${escapeHtmlAttr(DEFAULT_CA_AUTHOR.credentials)})</a> — ${escapeHtmlAttr(DEFAULT_CA_AUTHOR.bio)}</p>
        <h1>${escapeHtmlAttr(articleSpec.title)}</h1>
        <p>${escapeHtmlAttr(articleSpec.summary)}</p>
        ${articleSpec.sections
          .map(
            (sec) => `<section>
          <h2>${escapeHtmlAttr(sec.heading)}</h2>
          ${sec.paragraphs.map((p) => `<p>${escapeHtmlAttr(p)}</p>`).join('')}
          ${
            sec.checklist && sec.checklist.length > 0
              ? `<ul>${sec.checklist.map((item) => `<li>${escapeHtmlAttr(item)}</li>`).join('')}</ul>`
              : ''
          }
          ${
            sec.externalSources && sec.externalSources.length > 0
              ? sec.externalSources
                  .map(
                    (src) =>
                      `<p>External official reference: <a href="${escapeHtmlAttr(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtmlAttr(src.label)}</a>${src.sourceName ? ` (${escapeHtmlAttr(src.sourceName)})` : ''}</p>`
                  )
                  .join('')
              : ''
          }
        </section>`
          )
          .join('')}
        <p>Related ${escapeHtmlAttr(BRAND_NAME)} Workflows: ${getRelatedWorkflowLinks(articleSpec.slug)
          .map((l) => `<a href="${escapeHtmlAttr(l.href)}">${escapeHtmlAttr(l.label)}</a>`)
          .join(' · ')} · <a href="/app">Open Live CA Workspace</a> · <a href="/blog">Back to All Blog Articles</a></p>
        ${
          pageFaqs.length > 0
            ? `<section><h2>Frequently Asked Questions</h2>${pageFaqs
                .map((f) => `<div><h3>${escapeHtmlAttr(f.question)}</h3><p>${escapeHtmlAttr(f.answer)}</p></div>`)
                .join('')}</section>`
            : ''
        }
      </article>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/faq') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(description)}</p>
        <section>
          <h2>Frequently Asked Questions (${HOMEPAGE_FAQS.length} Practitioner Answers)</h2>
          ${HOMEPAGE_FAQS.map(
            (f) => `<article>
            <h3>${escapeHtmlAttr(f.question)}</h3>
            <p>${escapeHtmlAttr(f.answer)}</p>
          </article>`
          ).join('\n          ')}
        </section>
        <p>Explore <a href="/features">all 9 GST practice capabilities</a>, compare <a href="/pricing">CA Practice Pricing Plans</a>, or <a href="/contact">Contact us to book a demo</a>.</p>
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else if (cleanPath === '/hi') {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(hindiSpec ? hindiSpec.subtitle : description)}</p>
        <p>भारतीय CA फर्मों के लिए इनवॉइस OCR सॉफ्टवेयर — <a href="/hi/gst-invoice-to-tally">TallyPrime XML एक्सपोर्ट</a>, <a href="/hi/gstr-2b-reconciliation-excel">Excel में GSTR-2B रिकन्सिलिएशन</a>, <a href="/bulk-invoice-processing-for-ca">CA के लिए बल्क इनवॉइस प्रोसेसिंग</a>, <a href="/hi/features">15-अंकीय GSTIN सत्यापन और द्विभाषी OCR फीचर्स</a> तथा <a href="/hi/pricing">पारदर्शी CA प्रैक्टिस प्लान</a> देखें।</p>
        <p><a href="/app">मुफ़्त ट्रायल शुरू करें</a> · <a href="/contact">डेमो बुक करें</a></p>
        <section>
          <h2>भारतीय चार्टर्ड अकाउंटेंट्स के लिए निर्मित चार प्रमुख स्तंभ</h2>
          <ul>
            <li><strong>01. 15-अंकीय GSTIN सत्यापन:</strong> GSTR फाइलिंग से पहले 15-अंकीय GSTIN फ़ॉर्मेट, राज्य कोड (01–38), PAN संरचना और Mod-36 चेकसम को स्वचालित रूप से निकालता और सत्यापित करता है।</li>
            <li><strong>02. द्विभाषी बिल स्कैनर (अंग्रेज़ी + हिंदी):</strong> प्रिंटेड अंग्रेज़ी और देवनागरी हिंदी इनवॉइस से हेडर फ़ील्ड्स, लाइन आइटम और विक्रेता विवरण निकालता है।</li>
            <li><strong>03. क्लाइंट-स्कोप्ड डेटा आइसोलेशन:</strong> अपलोड की गई फ़ाइलों को OCR के दौरान मेमोरी में प्रोसेस किया जाता है, जबकि सहेजे गए क्लाइंट वर्कस्पेस और बिल प्रति-उपयोगकर्ता Firestore नियमों और वन-क्लिक डिलीट सुविधा से सुरक्षित रहते हैं।</li>
            <li><strong>04. डेवलपर-फ्रेंडली एक्सपोर्ट्स:</strong> TallyPrime-इम्पोर्ट योग्य XML, Zoho Books CSV, Busy Excel, SQL, JSON या फ़ॉर्मेटेड Excel (.xlsx) फ़ॉर्मेट में डाउनलोड करने योग्य फ़ाइलें तैयार और एक्सपोर्ट करें। TallyPrime XML केवल TallyPrime में इम्पोर्ट के लिए फ़ाइल के रूप में एक्सपोर्ट होता है—यह चलते हुए TallyPrime में सीधी पोस्टिंग या लाइव सिंक्रनाइज़ेशन नहीं है।</li>
          </ul>
        </section>
        <section>
          <h2>भारतीय GST प्रैक्टिस के लिए 9 मुख्य क्षमताएं</h2>
          <ul>
            <li><strong>01. द्विभाषी अंग्रेज़ी + हिंदी OCR (eng+hin):</strong> क्षेत्रीय किराना बिलों, मंडी रसीदों और द्विभाषी टैक्स इनवॉइस से सटीक डेटा निकालता है। <a href="/invoice-ocr-for-ca">CA फर्मों के लिए इनवॉइस OCR देखें</a>।</li>
            <li><strong>02. 15-अंकीय GSTIN Mod-36 चेकसम सत्यापन:</strong> सप्लायर और खरीदार के GSTIN, 37 राज्य कोड और Mod-36 चेकसम की स्वचालित जांच करता है। <a href="/hi/features">GSTIN सत्यापन नियम देखें</a>।</li>
            <li><strong>03. HSN/SAC और टैक्स गणित (Tax Math) जांच:</strong> सत्यापित करता है कि Taxable Value + CGST + SGST + IGST का योग Grand Total से मेल खाता है और इंटर-स्टेट बनाम इंट्रा-स्टेट टैक्स विरोधाभास पकड़ता है। <a href="/gst-invoice-data-extraction">30+ निकाले गए फ़ील्ड्स देखें</a>।</li>
            <li><strong>04. TallyPrime XML वाउचर जनरेशन:</strong> कस्टम लेजर मैपिंग और प्री-एक्सपोर्ट वैलिडेशन के साथ मानक TallyPrime XML परचेस वाउचर जनरेट करता है। <a href="/hi/gst-invoice-to-tally">GST से TallyPrime XML कन्वर्टर देखें</a>।</li>
            <li><strong>05. 6-स्टेटस GSTR-2B रिकन्सिलिएशन इंजन:</strong> आपके परचेस रजिस्टर का पोर्टल GSTR-2B JSON या Excel फ़ाइल से मिलान करके Matched, Mismatch, In Books Only और In 2B Only बिलों की पहचान करता है। <a href="/hi/gstr-2b-reconciliation-excel">Excel में GSTR-2B रिकन्सिलिएशन देखें</a>।</li>
            <li><strong>06. मल्टी-फ़ाइल बैच प्रोसेसिंग क्यू (Queue):</strong> प्रति-फ़ाइल प्रोग्रेस ट्रैकिंग और डुप्लिकेट बिल पहचान के साथ दर्जनों PDF और इमेज बिल एक साथ प्रोसेस करें। <a href="/bulk-invoice-processing-for-ca">बल्क इनवॉइस प्रोसेसिंग देखें</a>।</li>
            <li><strong>07. क्लाइंट-वाइज़ GSTIN वर्कस्पेस:</strong> प्रत्येक क्लाइंट के लिए अलग वर्कस्पेस (नाम, GSTIN, PAN, वित्तीय वर्ष) बनाएं ताकि बिल, GSTR-2B मिलान और Tally XML एक्सपोर्ट अलग रहें।</li>
            <li><strong>08. मेकर-चेकर टीम एक्सेस (RBAC):</strong> फर्म के भीतर Owner/CA, Reviewer और Staff भूमिकाएं असाइन करें और ऑडिट ट्रेल के साथ बिल अप्रूवल वर्कफ़्लो चलाएं।</li>
            <li><strong>09. मल्टी-फ़ॉर्मेट एक्सपोर्ट और REST API:</strong> <a href="/hi/pdf-invoice-to-excel">Excel (.xlsx)</a>, Zoho Books CSV, Busy Excel, SQL, JSON या <a href="/api-docs">POST /api/v1/extract REST API</a> के माध्यम से एक्सपोर्ट करें।</li>
          </ul>
        </section>
        <section>
          <h2>तीन-चरणीय प्रैक्टिस वर्कफ़्लो</h2>
          <ol>
            <li><strong>01. क्लाइंट चुनें और इनवॉइस अपलोड करें:</strong> हेडर में अपना क्लाइंट वर्कस्पेस चुनें और सिंगल या बैच PDF, मल्टी-पेज स्टेटमेंट, Bill of Entry या मोबाइल फोटो अपलोड करें।</li>
            <li><strong>02. स्वचालित GST ऑडिट और समीक्षा क्यू (Review Queue):</strong> CA Saarthi AI हेडर और लाइन-आइटम फ़ील्ड्स निकालता है, GSTIN Mod-36 चेकसम सत्यापित करता है, डुप्लिकेट इनवॉइस चिह्नित करता है और CA Reviewer की स्वीकृति के लिए बिल भेजता है।</li>
            <li><strong>03. GSTR-2B मिलान करें और Tally में एक्सपोर्ट करें:</strong> स्वीकृत बिलों का पोर्टल GSTR-2B JSON/Excel फ़ाइलों से मिलान करें और TallyPrime XML वाउचर, Excel रजिस्टर, Zoho CSV या Busy शीट डाउनलोड करें।</li>
          </ol>
        </section>
        <section>
          <h2>क्लाइंट रिकॉर्ड्स के लिए सुरक्षा और डेटा आइसोलेशन</h2>
          <p>प्राथमिक OCR सर्वर डिस्क पर कच्ची फ़ाइलें लिखे बिना <code>/api/extract-document</code> के माध्यम से मेमोरी में चलता है। लॉग इन करने पर सहेजे गए क्लाइंट, बिल और ऑडिट ट्रेल प्रति-उपयोगकर्ता Firestore नियमों (<code>/users/&#123;uid&#125;/clients/&#123;clientId&#125;</code>) और HTTPS एन्क्रिप्शन के तहत सुरक्षित रहते हैं। <a href="/security">सुरक्षा आर्किटेक्चर पढ़ें</a>।</p>
        </section>
        <section>
          <h2>सोलो प्रैक्टिशनर्स और मल्टी-पार्टनर CA फर्मों के लिए प्लान</h2>
          ${PRACTICE_PRICING_PLANS_HI.map(
            (plan) => `<article>
            <h3>${escapeHtmlAttr(plan.name)} — ${escapeHtmlAttr(plan.price)}</h3>
            <p>${escapeHtmlAttr(plan.audience)}</p>
            <ul>${plan.features.map((f) => `<li>${escapeHtmlAttr(f)}</li>`).join('')}</ul>
          </article>`
          ).join('\n          ')}
          <p><a href="/hi/pricing">सभी प्राइसिंग प्लान विवरणों की तुलना करें</a> या <a href="/hi/features">सभी 9 GST प्रैक्टिस फीचर्स देखें</a>।</p>
        </section>
        ${
          pageFaqs.length > 0
            ? `<section><h2>अक्सर पूछे जाने वाले प्रश्न (FAQs)</h2>${pageFaqs
                .map((f) => `<div><h3>${escapeHtmlAttr(f.question)}</h3><p>${escapeHtmlAttr(f.answer)}</p></div>`)
                .join('')}</section>`
            : ''
        }
      </main>
      ${sharedFooterHtml}
    </div>`;
  } else {
    ssrBodyHtml = `<div id="prerendered-route-shell">
      ${sharedNavHtml}
      <main>
        ${breadcrumbNavHtml}
        <h1>${escapeHtmlAttr(h1)}</h1>
        <p>${escapeHtmlAttr(hindiSpec ? hindiSpec.subtitle : description)}</p>
        <p>Bilingual AI OCR built exclusively for Indian CA firms. Scan English &amp; Hindi bills, validate 15-digit GSTINs with Mod-36 checksums, and export downloadable <a href="/gst-invoice-to-tally">TallyPrime-importable XML</a>, <a href="/gstr-2b-reconciliation-excel">GSTR-2B Reconciliation in Excel</a>, <a href="/pdf-invoice-to-excel">Excel (.xlsx)</a>, SQL, or JSON files with client-scoped data isolation.</p>
        <section>
          <h2>Four Pillars Engineered for Indian Chartered Accountants</h2>
          <ul>
            <li><strong>01. 15-Digit GSTIN Validation:</strong> Automatically extracts and cross-verifies 15-digit GSTIN format, state code (01–38), PAN structure, and Mod-36 checksum before GSTR filing.</li>
            <li><strong>02. Bilingual Bill Scanner:</strong> Extract header fields, line items, and vendor details from printed English and Devanagari Hindi invoices.</li>
            <li><strong>03. Client-Scoped Data Isolation:</strong> Uploaded files are parsed in memory during OCR, while saved client workspaces and bills are isolated under per-user Firestore rules with one-click deletion.</li>
            <li><strong>04. Developer-Friendly Exports:</strong> Generate and export downloadable files in TallyPrime-importable XML, Zoho Books CSV, Busy Excel, SQL, JSON, or formatted XLSX formats. TallyPrime XML is exported as a file for import into TallyPrime—not direct posting or live synchronisation with a running TallyPrime instance.</li>
          </ul>
        </section>
        <section>
          <h2>Plans for Solo Practitioners &amp; Multi-Partner CA Firms</h2>
          ${PRACTICE_PRICING_PLANS.map(
            (plan) => `<article>
            <h3>${escapeHtmlAttr(plan.name)} — ${escapeHtmlAttr(plan.price)}</h3>
            <p>${escapeHtmlAttr(plan.audience)}</p>
            <ul>${plan.features.map((f) => `<li>${escapeHtmlAttr(f)}</li>`).join('')}</ul>
          </article>`
          ).join('\n          ')}
          <p>Workflow limits differ by mode: Guest cloud demo OCR uses a 5-minute in-memory server-signed token with server-side enforcement (3 cloud scans/day, 2 requests/minute, 4 MB and 1 image per request; the homepage demo widget also tracks a 3/day browser-local count) and falls back automatically to local browser OCR (up to 10 pages/PDF in the workspace; uploaded images in the homepage demo). Signed-in workspace accounts allow 20 MB file uploads, up to 10 pages per PDF sequentially (11+ page PDFs rejected without truncation), up to 15 MB per cloud request, and 30 requests/minute per account. Programmatic <a href="/api-docs">POST /api/v1/extract</a> calls require an active API key (30 requests/minute per key, 15 MB max request payload).</p>
          <p><a href="/pricing">Compare full pricing plan details</a> or <a href="/features">inspect all 9 GST practice features</a>.</p>
        </section>
        ${
          pageFaqs.length > 0
            ? `<section><h2>Frequently Asked Questions</h2>${pageFaqs
                .map((f) => `<div><h3>${escapeHtmlAttr(f.question)}</h3><p>${escapeHtmlAttr(f.answer)}</p></div>`)
                .join('')}</section>`
            : ''
        }
      </main>
      ${sharedFooterHtml}
    </div>`;
  }

  return {
    title,
    h1,
    description,
    canonicalUrl,
    robots,
    statusCode,
    routeKind,
    redirectTo,
    hreflangHtml,
    jsonLdString,
    ssrBodyHtml,
  };
}




