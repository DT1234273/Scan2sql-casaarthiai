export type FirmRole = 'Owner/CA' | 'Reviewer' | 'Staff' | 'owner' | 'reviewer' | 'staff';

export type BillApprovalStatus =
  | 'Draft'
  | 'Pending Review'
  | 'Approved'
  | 'Rejected'
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'rejected';

export interface BillAuditTrailEntry {
  id?: string;
  action: string;
  actorEmail?: string;
  actorName?: string;
  actorRole?: FirmRole;
  byEmail?: string;
  byRole?: FirmRole;
  timestamp: string;
  note?: string;
}

export interface ExtendedInvoiceFields {
  irn?: string;
  ewayBillNo?: string;
  eInvoiceQr?: string;
  supplierAddress?: string;
  supplierState?: string;
  buyerAddress?: string;
  buyerState?: string;
  supplierPan?: string;
  bankName?: string;
  bankAccountNo?: string;
  bankIfsc?: string;
  poNumber?: string;
  dueDate?: string;
  paymentTerms?: string;
  currency?: string;
  otherCharges?: number;
  roundOff?: number;
  isBillOfEntry?: boolean;
  boeNumber?: string;
  boeDate?: string;
  portCode?: string;
  assessableValue?: number;
  bcdAmount?: number;
}

export interface CAClientProfile {
  id: string;
  ownerId?: string;
  name: string;
  gstin: string;
  pan: string;
  financialYear: string;
  notes: string;
  archived: boolean;
  createdAt: string;
  updatedAt?: string;
}

export const DEFAULT_CLIENT_ID = 'client_default';

export const DEFAULT_CA_CLIENT: CAClientProfile = {
  id: DEFAULT_CLIENT_ID,
  ownerId: 'local',
  name: 'Default Client',
  gstin: '',
  pan: '',
  financialYear: '2026-27',
  notes: 'Auto-created default client workspace for migrated and general bills.',
  archived: false,
  createdAt: '2026-04-01 09:00',
};

export const DEFAULT_CLIENT_PROFILE: CAClientProfile = DEFAULT_CA_CLIENT;

export interface TallySettings {
  companyName: string;
  purchaseLedgerName: string;
  cgstLedgerName: string;
  sgstLedgerName: string;
  igstLedgerName: string;
  roundOffLedgerName: string;
  otherChargesLedgerName: string;
  discountLedgerName: string;
  defaultVoucherType: string;
  autoCreateMissingPartyLedgers: boolean;
  onlyExportApprovedBills: boolean;
}

export const DEFAULT_TALLY_SETTINGS: TallySettings = {
  companyName: 'CA Saarthi AI Client Books',
  purchaseLedgerName: 'Purchase Account',
  cgstLedgerName: 'Input CGST',
  sgstLedgerName: 'Input SGST',
  igstLedgerName: 'Input IGST',
  roundOffLedgerName: 'Round Off',
  otherChargesLedgerName: 'Freight & Other Charges',
  discountLedgerName: 'Discount Received',
  defaultVoucherType: 'Purchase',
  autoCreateMissingPartyLedgers: true,
  onlyExportApprovedBills: false,
};

export interface TeamMemberRecord {
  id: string;
  ownerId?: string;
  email: string;
  name: string;
  role: FirmRole;
  assignedClientIds: string[];
  invitedAt: string;
  status: 'active' | 'invited' | 'Active' | 'Invited';
}

export interface UserApiKeyRecord {
  id: string;
  ownerId?: string;
  label: string;
  name?: string;
  keyPrefix: string;
  keyHash: string;
  createdAt: string;
  lastUsedAt?: string;
  revoked: boolean;
  status?: 'active' | 'revoked';
}

export type Gstr2bSection = 'B2B' | 'B2BA' | 'CDNR' | 'CDNRA';
export type Gstr2bNoteType = 'C' | 'D';

export interface Gstr2bSectionSummary {
  count: number;
  portalTaxable: number;
  portalTax: number;
  netPortalTax: number;
  booksTax: number;
  netBooksTax: number;
  matched: number;
  mismatch: number;
  missingIn2b: number;
  missingInBooks: number;
}

export type ReconciliationStatus =
  | 'MATCHED'
  | 'AMOUNT_MISMATCH'
  | 'DATE_MISMATCH'
  | 'INVOICE_NO_MISMATCH'
  | 'IN_BOOKS_NOT_2B'
  | 'IN_2B_NOT_BOOKS';

export interface Gstr2bPortalInvoice {
  id: string;
  section?: Gstr2bSection;
  noteType?: Gstr2bNoteType;
  originalInvoiceNumber?: string;
  originalInvoiceDate?: string;
  supplierGstin: string;
  tradeName: string;
  invoiceNumber: string;
  invoiceDate: string;
  placeOfSupply: string;
  invoiceType: string;
  reverseCharge: 'Y' | 'N';
  taxableValue: number;
  igstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  cessAmount: number;
  totalTaxAmount: number;
  invoiceValue: number;
  itcAvailable: 'YES' | 'NO' | 'PARTIAL';
  filingPeriod: string;
}

export interface ReconciliationRow {
  id: string;
  section?: Gstr2bSection;
  noteType?: Gstr2bNoteType;
  originalRefNo?: string;
  originalRefDate?: string;
  matchedViaOriginalNo?: boolean;
  netTaxImpactBooks?: number;
  netTaxImpact2b?: number;
  status: ReconciliationStatus;
  manualOverrideStatus?: ReconciliationStatus;
  bookBillId: string | null;
  portalInvoiceId: string | null;
  supplierGstin: string;
  supplierName: string;
  bookInvoiceNo: string;
  portalInvoiceNo: string;
  bookDate: string;
  portalDate: string;
  bookTaxable: number;
  portalTaxable: number;
  bookCgst: number;
  portalCgst: number;
  bookSgst: number;
  portalSgst: number;
  bookIgst: number;
  portalIgst: number;
  bookTotalTax: number;
  portalTotalTax: number;
  bookGrandTotal: number;
  portalGrandTotal: number;
  taxableDiff: number;
  taxDiff: number;
  totalDiff: number;
  itcAvailable: 'YES' | 'NO' | 'PARTIAL';
  note: string;
  matchReason: string;
}

export interface ReconciliationSummary {
  totalRows: number;
  countsByStatus: Record<ReconciliationStatus, number>;
  amountsByStatus: Record<ReconciliationStatus, number>;
  totalItcBooks: number;
  totalItc2b: number;
  creditNoteItcBooks: number;
  creditNoteItc2b: number;
  debitNoteItcBooks: number;
  debitNoteItc2b: number;
  netItcBooks: number;
  netItc2b: number;
  eligibleItc2b: number;
  netEligibleItc2b: number;
  itcAtRisk: number;
  sectionBreakdown: Record<Gstr2bSection, Gstr2bSectionSummary>;
}

export interface VendorFollowUpSummary {
  vendorKey: string;
  supplierGstin: string;
  supplierName: string;
  totalIssues: number;
  missingIn2bCount: number;
  amountMismatchCount: number;
  dateMismatchCount: number;
  invoiceNoMismatchCount: number;
  unbookedCreditNoteCount: number;
  itcAtRisk: number;
  rows: ReconciliationRow[];
}

export interface TaxHeadTotals {
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  total: number;
}

export type Gstr3bTable4Code =
  | '4(A)(1)'
  | '4(A)(3)'
  | '4(A)(5)'
  | '4(B)(2)'
  | '4(C)'
  | '4(D)(2)';

export interface Gstr3bTable4Row {
  code: Gstr3bTable4Code;
  label: string;
  description: string;
  tax: TaxHeadTotals;
  docCount: number;
  isSummary?: boolean;
  isDeduction?: boolean;
}

export interface Gstr3bTable4Working {
  rows: Gstr3bTable4Row[];
  importOfGoods: TaxHeadTotals;
  reverseChargeInward: TaxHeadTotals;
  eligibleAllOther: TaxHeadTotals;
  reversalsCreditNotes: TaxHeadTotals;
  netItcAvailable: TaxHeadTotals;
  ineligibleItc: TaxHeadTotals;
  pendingBooksNotIn2b: TaxHeadTotals;
  pendingBooksCount: number;
  unbookedPortalItc: TaxHeadTotals;
  unbookedPortalCount: number;
  booksNetItc: TaxHeadTotals;
  varianceVsBooks: TaxHeadTotals;
}

export interface HsnSummaryRow {
  hsnCode: string;
  description: string;
  uqc: string;
  gstRate: number;
  totalQty: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
  invoiceValue: number;
  docCount: number;
  noteAdjusted: boolean;
}

export type RawOcrSnapshotSource = 'cloud_ocr' | 'local_fallback';

export interface RawOcrHeaderSnapshot {
  /** Schema version tag for forward compatibility */
  v: 1;
  /** Extraction path that produced this immutable pre-edit snapshot */
  source: RawOcrSnapshotSource;
  /** Timestamp captured immediately after extraction and before any user edit */
  capturedAt: string;
  /** Original uploaded file name at extraction time */
  fileName: string;
  /** Six benchmarked header fields captured prior to any user edit */
  invoiceNumber: string;
  billDate: string;
  sellerGstin: string;
  subtotal: number;
  taxAmount: number;
  grandTotal: number;
}

export type AccuracyComparisonMode = 'original_ocr' | 'reviewed_master';

export type AccuracyComparisonStatus =
  | 'matched'
  | 'snapshot_unavailable'
  | 'bill_not_found';

export interface AccuracyGroundTruthRow {
  fileName: string;
  invoiceNumber: string;
  billDate: string;
  sellerGstin: string;
  subtotal: number;
  taxAmount: number;
  grandTotal: number;
}

export interface AccuracyComparisonRow {
  fileName: string;
  comparisonMode: AccuracyComparisonMode;
  matchedBillFound: boolean;
  snapshotAvailable: boolean;
  comparisonStatus: AccuracyComparisonStatus;
  snapshotSource?: RawOcrSnapshotSource;
  snapshotCapturedAt?: string;
  fields: {
    invoiceNumber: { expected: string; actual: string | null; match: boolean };
    billDate: { expected: string; actual: string | null; match: boolean };
    sellerGstin: { expected: string; actual: string | null; match: boolean };
    subtotal: { expected: number; actual: number | null; match: boolean };
    taxAmount: { expected: number; actual: number | null; match: boolean };
    grandTotal: { expected: number; actual: number | null; match: boolean };
  };
  rowScorePercent: number | null;
}

export interface AccuracyFieldScores {
  invoiceNumber: number | null;
  billDate: number | null;
  sellerGstin: number | null;
  subtotal: number | null;
  taxAmount: number | null;
  grandTotal: number | null;
  overall: number | null;
}

export interface AccuracyEvaluationSummary {
  totalGroundTruthRows: number;
  evaluatedCount: number;
  unavailableCount: number;
  unmatchedCount: number;
}

export interface AccuracyEvaluationResult {
  mode: AccuracyComparisonMode;
  rows: AccuracyComparisonRow[];
  fieldAccuracy: AccuracyFieldScores;
  summary: AccuracyEvaluationSummary;
}
