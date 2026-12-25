import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Tesseract from 'tesseract.js';
import { CaSaarthiScanOverlay, useIdleScanOverlay } from './components/CaSaarthiScanOverlay';
import { GuidedUploadToReviewRail } from './components/CaSaarthiGuidedStates';
import { BillImageViewer } from './components/BillImageViewer';
import { downloadTallyPrimeXml, validateBillsForTallyExport } from './tallyAndExports';
import {
  acquireGuestDemoToken,
  GUEST_DEMO_MAX_PAYLOAD_BYTES,
  parseExtractDocumentErrorBody,
} from './demoAuthClient';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as XLSX from 'xlsx';
import { motion, AnimatePresence } from 'motion/react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  FileText,
  CheckCircle2,
  Search,
  Download,
  Trash2,
  Plus,
  Eye,
  RefreshCw,
  Database,
  LayoutDashboard,
  FileSpreadsheet,
  ScanLine,
  Check,
  X,
  Upload,
  Sparkles,
  Sun,
  Moon,
  ChevronRight,
  ChevronLeft,
  Columns,
  Layers,
  FilePlus2,
  Copy,
  Code2,
  UserCheck,
  Briefcase,
  ShieldCheck,
  AlertTriangle,
  BookOpen,
  LogIn,
  LogOut,
  Cloud,
  Lock,
} from 'lucide-react';
import {
  auth,
  ACTIVE_FIREBASE_PROJECT_ID,
  subscribeToAuthChanges,
  signInWithGooglePopup,
  signOutGoogleUser,
  saveUserProfileToFirestore,
  saveBillToUserAccount,
  deleteBillFromUserAccount,
  saveDocumentToUserAccount,
  deleteDocumentFromUserAccount,
  subscribeToUserAccountHistory,
  saveClientToFirestore,
  deleteClientFromFirestore,
  saveTallySettingsToFirestore,
  saveTeamMemberToFirestore,
  deleteTeamMemberFromFirestore,
  createAndSaveApiKeyToFirestore,
  revokeApiKeyInFirestore,
  saveUserSubscriptionToFirestore,
  deleteEntireUserAccountDataFromFirestore,
  type User,
} from './firebase';
import {
  SUBSCRIPTION_PLANS,
  canCreateAdditionalClient,
  getEffectivePlanId,
  hasPlanEntitlement,
  type SubscriptionPlanId,
  type UserSubscriptionRecord,
} from './subscriptionPlans';
import { PlanGateCard } from './components/PlanGateCard';
import {
  runCompleteAccountDataDeletion,
  formatAccountDeletionSummary,
  type AccountDataDeletionResult,
} from './accountDeletion';
import {
  CAClientProfile,
  DEFAULT_CLIENT_ID,
  DEFAULT_CLIENT_PROFILE,
  TallySettings,
  DEFAULT_TALLY_SETTINGS,
  TeamMemberRecord,
  FirmRole,
  UserApiKeyRecord,
  BillApprovalStatus,
  BillAuditTrailEntry,
  ExtendedInvoiceFields,
  RawOcrHeaderSnapshot,
} from './caWorkspaceTypes';
import {
  EMPTY_EXTENDED_EDITOR_STATE,
  ExtendedInvoiceEditorState,
  extractExtendedFieldsFromBackendResponse,
  mergeExtendedFieldsForEditor,
  editorStateToBillExtendedFields,
  billRecordToExtendedEditorState,
  buildReopenedBillEditorState,
  mergeBillExtendedFieldsForDuplicate,
  parseEditorNumberInput,
  createRawOcrHeaderSnapshot,
  cloneImmutableRawOcrSnapshot,
  preserveRawOcrSnapshot,
  filterBillsByClientWorkspace,
} from './extendedInvoiceFields';
import {
  TallyExportModal,
  Gstr2bReconciliationTab,
  ClientsAndTeamPanel,
  AccuracyAndApiPanel,
} from './components/CAWorkspacePanels';
import {
  SAMPLE_TEST_FILES,
  SampleTestFileSpec,
  generateSampleTestFile,
  downloadSampleTestFile,
  isValidRasterImageDataUrl,
} from './sampleTestFiles';
import {
  auditBillDraftOrRecord,
  evaluateBillSaveReviewRouting,
  computeSupplierSummary,
  exportMasterRowsToCsv,
  exportBillsToJsonFile,
  exportBillsToSqlFile,
} from './caValidation';
import {
  BRAND_NAME,
  SITE_DOMAIN,
  normalizePathname,
  resolveRouteAudit,
  syncDocumentSeoTags,
} from './seoContent';
import {
  LedgerSutraHeroBanner,
  LedgerSutraHomepageSections,
  LedgerSutraRouteView,
  LedgerSutraFooter,
} from './components/LedgerSutraMarketing';
import { FieldEvidenceBadge } from './components/FieldEvidenceBadge';
import { LineItemAuditBadge, InvoiceReconciliationBar } from './components/LineItemAuditPopover';
import {
  type FieldEvidenceMap,
  type PdfPageEvidence,
  type TesseractPageEvidence,
  extractStructuredPdfPageEvidence,
  buildTesseractPageEvidence,
  buildGeminiFieldEvidenceMap,
  parseFallbackBillWithEvidence,
  recordManualFieldEdit,
  mergeFieldEvidenceForEditor,
  mergeBillFieldEvidenceForDuplicate,
  normalizeGlobalConfidenceScore,
  buildImportedExcelBillRecord,
} from './fieldEvidence';
import {
  type LineItemTaxMode,
  type LineItemDiscountBasis,
  type UomConversionSpec,
  decAdd,
  decSub,
  decMul,
  decPct,
  decSum,
  roundDecimal,
  reconstructLineItemsFromDocument,
  reconcileInvoiceLineItems,
  mergeLineItemProvenanceIntoEvidence,
  mergeReconstructedItemsWithManualEdits,
} from './lineItemReconciliation';
import {
  DEFAULT_MAX_PDF_PAGES,
  PER_PAGE_REQUEST_TIMEOUT_MS,
  MAX_REST_PAYLOAD_BYTES,
  PdfPageLimitExceededError,
  isEmbeddedPageTextSufficient,
  processMultipagePdfDocument,
  type PageProcessingStateRecord,
  type MultipageProgressSnapshot,
  type MultipageDocumentProcessingResult,
} from './multipagePdfProcessor';
import {
  decodeQrCodesFromCanvas,
  decodeQrCodesFromDataUrl,
  shouldRunHiResQrDecode,
  shouldRunPreviewQrDecode,
  withGuaranteedCanvasCleanup,
  type PageQrEvidence,
} from './einvoiceQrEvidence';
import {
  buildBoundaryInputsFromMultipageResult,
  detectInvoiceBoundaries,
  evaluateDay6PersistenceGate,
  reevaluateBoundaryAnalysisWithEditorFields,
  resolveBatchPersistenceOutcome,
  selectBatchItemForInspection,
  type BatchPersistenceOutcome,
  type Day6PersistenceGateResult,
  type InspectedBatchBoundarySelection,
  type MultiInvoiceBoundaryAnalysisResult,
} from './invoiceBoundaryDetection';

// Configure PDF.js worker for browser rendering & coordinate text extraction
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

// ---------------------------------------------------------------------------
// Types & Dynamic Schema Interfaces
// ---------------------------------------------------------------------------
export type DocType = 'NORMAL_DOCUMENT' | 'SHOP_BILL';
type UserProfileMode = 'normal_user' | 'ca_mode';

export interface NoSQLBillItem {
  id: string;
  itemName: string;
  hsnSac: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  grossAmount?: number;
  discount: number;
  discountPercent?: number;
  taxableValue: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount?: number;
  cessRate?: number;
  lineTotal: number;
  /** Optional Day 4 line-level tax/discount/UOM metadata */
  taxMode?: LineItemTaxMode;
  discountBasis?: LineItemDiscountBasis;
  uomConversion?: UomConversionSpec;
  /** Internal edit/review tracking (stripped cleanly on accounting exports) */
  manualEditedFields?: string[];
  approvedByReviewer?: boolean;
  missingSourceFields?: string[];
  /** Dynamic columns that appear in specific bills (e.g. Batch No, Expiry, MRP) */
  extraColumns: Record<string, string>;
}

export interface NoSQLBillRecord {
  id: string;
  clientId?: string;
  fileName: string;
  shopName: string;
  sellerGstin: string;
  buyerName: string;
  buyerGstin: string;
  invoiceNumber: string;
  billDate: string;
  placeOfSupply: string;
  voucherType: string;
  paymentMode: string;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxAmount: number;
  discountAmount: number;
  grandTotal: number;
  confidence: number;
  rawText: string;
  createdAt: string;
  extraHeaderFields: Record<string, string>;
  items: NoSQLBillItem[];
  // Part 4 & Part 5 Extended Fields
  approvalStatus?: BillApprovalStatus;
  rejectionReason?: string;
  needsReview?: boolean;
  auditTrail?: BillAuditTrailEntry[];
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
  /** Separate field-level extraction provenance & review metadata (does not alter accounting fields) */
  fieldEvidence?: FieldEvidenceMap;
  /** Immutable pre-edit OCR snapshot of the six benchmarked header fields (never overwritten by edits) */
  rawOcrSnapshot?: RawOcrHeaderSnapshot;
}

export interface SavedDocumentRecord {
  id: string;
  clientId?: string;
  fileName: string;
  fileType: string;
  docType: DocType;
  pageCount: number;
  ocrLanguage: string;
  extractedText: string;
  confidence: number;
  createdAt: string;
}

export interface ColumnDefinition {
  key: string;
  label: string;
  category: 'HEADER' | 'ITEM' | 'DYNAMIC_HEADER' | 'DYNAMIC_ITEM' | 'MULTI_PRODUCT';
  isNumeric?: boolean;
}

export interface BatchQueueItem {
  id: string;
  file: File;
  fileName: string;
  fileSize: string;
  fileType: string;
  status: 'queued' | 'processing' | 'completed' | 'completed_with_warnings' | 'error';
  progress: number;
  stageLabel: string;
  persistenceOutcome?: BatchPersistenceOutcome;
  savedToMaster?: boolean;
  boundaryAnalysis?: MultiInvoiceBoundaryAnalysisResult;
  reviewReasons?: string[];
  currentPageNumber?: number;
  totalPages?: number;
  pageStates?: PageProcessingStateRecord[];
  extractedSummary?: {
    shopName: string;
    invoiceNumber: string;
    grandTotal: number;
    itemCount: number;
    completedWithWarnings?: boolean;
    completedPages?: number;
    failedPages?: number;
    persistedToMaster?: boolean;
    persistenceOutcome?: BatchPersistenceOutcome;
    boundaryAnalysis?: MultiInvoiceBoundaryAnalysisResult;
  };
  errorMessage?: string;
}

// Base Columns — Notice fileName ("Bill / File Name"), billDate, invoiceNumber, shopName, and grandTotal ("Total Cost") are core!
const STANDARD_COLUMNS: ColumnDefinition[] = [
  { key: 'fileName', label: 'Bill / File Name', category: 'HEADER' },
  { key: 'approvalStatus', label: 'Approval Status', category: 'HEADER' },
  { key: 'billDate', label: 'Bill Date', category: 'HEADER' },
  { key: 'dueDate', label: 'Due Date', category: 'HEADER' },
  { key: 'invoiceNumber', label: 'Bill / Invoice No', category: 'HEADER' },
  { key: 'shopName', label: 'Shop / Party Name', category: 'HEADER' },
  { key: 'sellerGstin', label: 'Seller GSTIN', category: 'HEADER' },
  { key: 'supplierPan', label: 'Supplier PAN', category: 'HEADER' },
  { key: 'supplierState', label: 'Supplier State', category: 'HEADER' },
  { key: 'supplierAddress', label: 'Supplier Address', category: 'HEADER' },
  { key: 'buyerName', label: 'Buyer Name', category: 'HEADER' },
  { key: 'buyerGstin', label: 'Buyer GSTIN', category: 'HEADER' },
  { key: 'buyerState', label: 'Buyer State', category: 'HEADER' },
  { key: 'buyerAddress', label: 'Buyer Address', category: 'HEADER' },
  { key: 'placeOfSupply', label: 'Place of Supply', category: 'HEADER' },
  { key: 'voucherType', label: 'Bill Category / Type', category: 'HEADER' },
  { key: 'paymentMode', label: 'Payment Mode', category: 'HEADER' },
  { key: 'paymentTerms', label: 'Payment Terms', category: 'HEADER' },
  { key: 'poNumber', label: 'PO Number', category: 'HEADER' },
  { key: 'irn', label: 'e-Invoice IRN', category: 'HEADER' },
  { key: 'ewayBillNo', label: 'e-Way Bill No', category: 'HEADER' },
  { key: 'eInvoiceQr', label: 'e-Invoice QR Data', category: 'HEADER' },
  { key: 'bankName', label: 'Bank Name', category: 'HEADER' },
  { key: 'bankAccountNo', label: 'Bank A/C No', category: 'HEADER' },
  { key: 'bankIfsc', label: 'Bank IFSC', category: 'HEADER' },
  { key: 'isBillOfEntry', label: 'Is Bill of Entry', category: 'HEADER' },
  { key: 'boeNumber', label: 'Bill of Entry No', category: 'HEADER' },
  { key: 'boeDate', label: 'Bill of Entry Date', category: 'HEADER' },
  { key: 'portCode', label: 'Port Code', category: 'HEADER' },
  { key: 'currency', label: 'Currency', category: 'HEADER' },
  { key: 'itemName', label: 'Item Summary / Description', category: 'ITEM' },
  { key: 'hsnSac', label: 'HSN / SAC', category: 'ITEM' },
  { key: 'quantity', label: 'Total Qty', category: 'ITEM', isNumeric: true },
  { key: 'unit', label: 'Unit (UOM)', category: 'ITEM' },
  { key: 'unitPrice', label: 'Rate', category: 'ITEM', isNumeric: true },
  { key: 'grossAmount', label: 'Gross Amt', category: 'ITEM', isNumeric: true },
  { key: 'discount', label: 'Discount', category: 'ITEM', isNumeric: true },
  { key: 'discountPercent', label: 'Discount %', category: 'ITEM', isNumeric: true },
  { key: 'taxableValue', label: 'Taxable Value', category: 'ITEM', isNumeric: true },
  { key: 'gstRate', label: 'GST %', category: 'ITEM', isNumeric: true },
  { key: 'cgstAmount', label: 'CGST Amt', category: 'ITEM', isNumeric: true },
  { key: 'sgstAmount', label: 'SGST Amt', category: 'ITEM', isNumeric: true },
  { key: 'igstAmount', label: 'IGST Amt', category: 'ITEM', isNumeric: true },
  { key: 'cessAmount', label: 'Cess Amt', category: 'ITEM', isNumeric: true },
  { key: 'otherCharges', label: 'Other Charges', category: 'HEADER', isNumeric: true },
  { key: 'roundOff', label: 'Round-Off', category: 'HEADER', isNumeric: true },
  { key: 'taxAmount', label: 'Total Tax / GST', category: 'HEADER', isNumeric: true },
  { key: 'grandTotal', label: 'Total Cost / Grand Total', category: 'HEADER', isNumeric: true },
];

// Normal User Preset: 1 row per bill, showing Which Bill, Date, Shop Name, Bill No, and Total Cost!
// (And if a bill has multiple products like grocery shopping, Product 1, Product 2... columns auto-expand!)
const NORMAL_USER_PRESET_KEYS = [
  'fileName',
  'billDate',
  'invoiceNumber',
  'shopName',
  'grandTotal',
];

// CA GST Summary Preset (1 Row per Bill with full GST & Bill Details)
const CA_SUMMARY_PRESET_KEYS = [
  'fileName',
  'billDate',
  'invoiceNumber',
  'shopName',
  'sellerGstin',
  'buyerGstin',
  'taxableValue',
  'cgstAmount',
  'sgstAmount',
  'igstAmount',
  'grandTotal',
];

// CA Detailed Audit Preset
const CA_GST_PRESET_KEYS = [
  'fileName',
  'billDate',
  'invoiceNumber',
  'shopName',
  'sellerGstin',
  'itemName',
  'hsnSac',
  'quantity',
  'unitPrice',
  'taxableValue',
  'gstRate',
  'cgstAmount',
  'sgstAmount',
  'igstAmount',
  'grandTotal',
];

const SCANNING_STEPS = [
  { title: 'Rendering Document Pages...', subtitle: 'Preparing clean visual & text layers' },
  { title: 'Extracting Exact Text & Bill Data...', subtitle: 'Reading Bill Name, Date, Items & Total Cost' },
  { title: 'Organizing Columns (Normal User & CA)...', subtitle: 'Expanding product columns only when multiple items exist' },
  { title: 'Finalizing & Merging into Sheet...', subtitle: 'Ready for instant Excel (.xlsx) export' },
];

const STORAGE_KEYS = {
  DOCUMENTS: 'ledgersutra_documents_v4',
  BILLS: 'ledgersutra_bills_v4',
  SELECTED_COLUMNS: 'ledgersutra_selected_columns_v4',
  USER_MODE: 'ledgersutra_user_mode_v4',
  CLIENTS: 'ledgersutra_clients_v4',
  ACTIVE_CLIENT_ID: 'ledgersutra_active_client_id_v4',
  TALLY_SETTINGS: 'ledgersutra_tally_settings_v4',
};

// ---------------------------------------------------------------------------
// High-Precision Coordinate-Aware PDF Text Reconstruction + Image Contrast Enhancer
// ---------------------------------------------------------------------------
function extractCoordinateSortedTextFromPdfItems(items: any[]): string {
  return extractStructuredPdfPageEvidence({
    pageNumber: 1,
    pageWidth: 0,
    pageHeight: 0,
    items,
  }).formattedText;
}

/**
 * Normalizes resolution and boosts text contrast at the pixel level on uploaded images
 * so camera photos of receipts & invoices have crisp, high-contrast characters for OCR.
 */
async function enhanceImageForSharpOcr(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1800;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        } else if (w < 800 && h < 800) {
          w = Math.round(w * 1.5);
          h = Math.round(h * 1.5);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        // Pixel-level adaptive contrast enhancement for crisp text
        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        const contrast = 1.25;
        const intercept = 128 * (1 - contrast);
        for (let i = 0; i < data.length; i += 4) {
          data[i] = Math.min(255, Math.max(0, data[i] * contrast + intercept));
          data[i + 1] = Math.min(255, Math.max(0, data[i + 1] * contrast + intercept));
          data[i + 2] = Math.min(255, Math.max(0, data[i + 2] * contrast + intercept));
        }
        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Runs Tesseract OCR using Page Segmentation Mode 4 (Single column of text of variable sizes)
 * so large top store headers (e.g. GREEN MART GROCERY, CITY ELECTRONICS) and multi-column
 * item tables on tilted receipts are read without skipping headers or hallucinating line noise.
 */
async function recognizePageTextOptimal(
  imageSource: string,
  lang: string,
  pageNumber = 1,
  onProgress?: (progress: number) => void
): Promise<TesseractPageEvidence> {
  if (!isValidRasterImageDataUrl(imageSource)) {
    throw new Error('Invalid or unreadable image payload for local Tesseract OCR.');
  }

  let worker: Tesseract.Worker | null = null;
  try {
    worker = await Tesseract.createWorker(lang, 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
          onProgress(m.progress);
        }
      },
      // Suppress synchronous throw inside Tesseract worker.onmessage so promise rejection is handled cleanly by try/catch
      errorHandler: () => {},
    });
    await worker.setParameters({
      tessedit_pageseg_mode: '4' as any,
    });
    const { data } = await worker.recognize(imageSource);
    const structured = buildTesseractPageEvidence({
      pageNumber,
      data: data as any,
    });
    if (structured.text.length >= 15) {
      return structured;
    }
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err || '');
    if (/attempting to read image|unreadable image/i.test(errMsg)) {
      throw new Error('Error attempting to read image.');
    }
    // Fallback to default recognize below only for non-image-corruption errors
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // ignore
      }
    }
  }

  const fallbackRes = await Tesseract.recognize(imageSource, lang, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
        onProgress(m.progress);
      }
    },
    errorHandler: () => {},
  });
  return buildTesseractPageEvidence({
    pageNumber,
    data: fallbackRes.data as any,
  });
}

function parseFallbackBillFromRawText(
  rawText: string,
  fileName: string,
  options?: {
    pdfPages?: PdfPageEvidence[];
    tesseractPages?: TesseractPageEvidence[];
  }
) {
  return parseFallbackBillWithEvidence(rawText, fileName, options);
}

export interface AppLaunchProps {
  initialOpenSignIn?: boolean;
  initialMountWorkspace?: boolean;
}

export function App({ initialOpenSignIn = false, initialMountWorkspace = false }: AppLaunchProps = {}) {
  // Theme state
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('ledgersutra-theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.setAttribute('data-theme', 'dark');
      root.classList.add('dark');
    } else {
      root.removeAttribute('data-theme');
      root.classList.remove('dark');
    }
    localStorage.setItem('ledgersutra-theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  // Live Accent Palette State ('teal' Sovereign Emerald-Teal | 'cobalt' Executive Cobalt | 'copper' Terracotta Copper)
  const [accentTheme, setAccentTheme] = useState<'teal' | 'cobalt' | 'copper'>(() => {
    if (typeof window !== 'undefined') {
      const savedAccent = localStorage.getItem('ledgersutra-accent');
      if (savedAccent === 'teal' || savedAccent === 'cobalt' || savedAccent === 'copper') {
        return savedAccent;
      }
    }
    return 'teal';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-accent', accentTheme);
    localStorage.setItem('ledgersutra-accent', accentTheme);
  }, [accentTheme]);

  // User Mode: 'normal_user' (Simple 1-row per bill + grocery multi-product columns) vs 'ca_mode' (CA GST & Audit)
  const [userMode, setUserMode] = useState<UserProfileMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.USER_MODE);
    return saved === 'ca_mode' ? 'ca_mode' : 'normal_user';
  });

  // Main Navigation Tabs
  const [activeTab, setActiveTab] = useState<
    'scanner' | 'master_sheet' | 'gstr2b' | 'clients_team' | 'accuracy_api' | 'dashboard' | 'history'
  >('scanner');

  // Clean URL Route State for Multi-Page SEO Architecture & CA Resource Center
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const initialAudit = resolveRouteAudit(window.location.pathname + (window.location.search || ''));
      if (initialAudit.routeKind === 'redirect' && initialAudit.redirectTo) {
        window.history.replaceState({}, '', initialAudit.redirectTo);
        return initialAudit.redirectTo;
      }
      return initialAudit.cleanPath;
    }
    return '/';
  });

  const currentRouteAudit = useMemo(() => {
    const queryStr = typeof window !== 'undefined' ? window.location.search || '' : '';
    return resolveRouteAudit(`${currentPath}${queryStr}`);
  }, [currentPath]);

  useEffect(() => {
    if (currentRouteAudit.routeKind === 'redirect' && currentRouteAudit.redirectTo) {
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', currentRouteAudit.redirectTo);
      }
      setCurrentPath(currentRouteAudit.redirectTo);
      return;
    }
    syncDocumentSeoTags(currentPath);
  }, [currentPath, currentRouteAudit]);

  useEffect(() => {
    const handlePopState = () => {
      const nextAudit = resolveRouteAudit(window.location.pathname + (window.location.search || ''));
      if (nextAudit.routeKind === 'redirect' && nextAudit.redirectTo) {
        window.history.replaceState({}, '', nextAudit.redirectTo);
        setCurrentPath(nextAudit.redirectTo);
      } else {
        setCurrentPath(nextAudit.cleanPath);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = useCallback((path: string) => {
    const audit = resolveRouteAudit(path);
    const targetPath = audit.routeKind === 'redirect' && audit.redirectTo ? audit.redirectTo : audit.cleanPath;
    if (typeof window !== 'undefined' && normalizePathname(window.location.pathname) !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setCurrentPath(targetPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const [showSupplierSummary, setShowSupplierSummary] = useState<boolean>(false);

  // Document & Preview State
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedFileSize, setUploadedFileSize] = useState<string | null>(null);
  const [uploadedFileType, setUploadedFileType] = useState<string>('IMAGE');
  const [previewImages, setPreviewImages] = useState<string[]>([]);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);

  // Processing & Animation State
  const [isProcessing, setIsProcessing] = useState(false);
  const singleScanOverlay = useIdleScanOverlay(isProcessing, 3800);
  const [scanStepIndex, setScanStepIndex] = useState(0);
  const [ocrProgressPercent, setOcrProgressPercent] = useState<number>(0);
  const [batchStatusText, setBatchStatusText] = useState<string>('');
  const [extractionNotices, setExtractionNotices] = useState<string[]>([]);
  const [activePageStates, setActivePageStates] = useState<PageProcessingStateRecord[]>([]);
  const [activeCurrentPageNumber, setActiveCurrentPageNumber] = useState<number>(0);
  const [activeTotalPages, setActiveTotalPages] = useState<number>(0);
  const [activeDocumentStatus, setActiveDocumentStatus] = useState<
    'idle' | 'processing' | 'completed' | 'completed_with_warnings' | 'failed'
  >('idle');
  // Transient Day 6 Multi-Invoice Boundary & Independent QR Evidence state (never persisted to Firestore)
  const [activeBoundaryAnalysis, setActiveBoundaryAnalysis] =
    useState<MultiInvoiceBoundaryAnalysisResult | null>(null);
  const [inspectedBatchItem, setInspectedBatchItem] =
    useState<InspectedBatchBoundarySelection | null>(null);
  const [isBoundaryBannerCollapsed, setIsBoundaryBannerCollapsed] = useState<boolean>(false);
  // Transient per-bill Day 6 review-block map (protects approval endpoint without modifying Firestore schema)
  const billBoundaryAnalysisMapRef = useRef<Map<string, MultiInvoiceBoundaryAnalysisResult>>(
    new Map()
  );
  const [ocrLang, setOcrLang] = useState<'eng+hin' | 'eng' | 'hin'>('eng+hin');
  const [autoAppendToMaster, setAutoAppendToMaster] = useState<boolean>(true);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const excelImportInputRef = useRef<HTMLInputElement | null>(null);
  const activeAbortControllerRef = useRef<AbortController | null>(null);

  // Active Extracted Document & Bill Editor State
  const [extractedText, setExtractedText] = useState<string>('');
  const [detectedType, setDetectedType] = useState<DocType>('SHOP_BILL');
  const [confidenceScore, setConfidenceScore] = useState<number>(0);

  // Current Bill Header Fields
  const [shopName, setShopName] = useState('');
  const [sellerGstin, setSellerGstin] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerGstin, setBuyerGstin] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [billDate, setBillDate] = useState('');
  const [placeOfSupply, setPlaceOfSupply] = useState('');
  const [voucherType, setVoucherType] = useState('Tax Invoice');
  const [paymentMode, setPaymentMode] = useState('Cash / UPI');
  const [extraHeaderFields, setExtraHeaderFields] = useState<Record<string, string>>({});

  // Current Bill Line Items
  const [billItems, setBillItems] = useState<NoSQLBillItem[]>([]);
  const billItemsRef = useRef<NoSQLBillItem[]>(billItems);
  billItemsRef.current = billItems;
  const [extractedSubtotal, setExtractedSubtotal] = useState<number | null>(null);
  const [extractedGrandTotal, setExtractedGrandTotal] = useState<number | null>(null);
  const [detectedTaxMode, setDetectedTaxMode] = useState<LineItemTaxMode>('exclusive');
  const [detectedDiscountBasis, setDetectedDiscountBasis] = useState<LineItemDiscountBasis>('before_tax');
  const [cgstAmount, setCgstAmount] = useState<number>(0);
  const [sgstAmount, setSgstAmount] = useState<number>(0);
  const [igstAmount, setIgstAmount] = useState<number>(0);
  const [taxAmount, setTaxAmount] = useState<number>(0);
  const [discountAmount, setDiscountAmount] = useState<number>(0);

  // Part 5 Extended Invoice & Bill of Entry Fields (all 21 fields)
  const [irn, setIrn] = useState('');
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [eInvoiceQr, setEInvoiceQr] = useState('');
  const [supplierPan, setSupplierPan] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [supplierState, setSupplierState] = useState('');
  const [buyerAddress, setBuyerAddress] = useState('');
  const [buyerState, setBuyerState] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNo, setBankAccountNo] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [currency, setCurrency] = useState('');
  const [otherCharges, setOtherCharges] = useState<number | undefined>(undefined);
  const [roundOff, setRoundOff] = useState<number | undefined>(undefined);
  const [isBillOfEntry, setIsBillOfEntry] = useState<boolean | undefined>(undefined);
  const [boeNumber, setBoeNumber] = useState('');
  const [boeDate, setBoeDate] = useState('');
  const [portCode, setPortCode] = useState('');

  const activeDraftIdentityRef = useRef<string>('');
  const currentExtendedEditorState: ExtendedInvoiceEditorState = {
    irn,
    ewayBillNo,
    eInvoiceQr,
    supplierPan,
    supplierAddress,
    supplierState,
    buyerAddress,
    buyerState,
    poNumber,
    dueDate,
    paymentTerms,
    currency,
    otherCharges,
    roundOff,
    bankName,
    bankAccountNo,
    bankIfsc,
    isBillOfEntry,
    boeNumber,
    boeDate,
    portCode,
  };
  const currentExtendedStateRef = useRef<ExtendedInvoiceEditorState>(currentExtendedEditorState);
  currentExtendedStateRef.current = currentExtendedEditorState;

  const applyExtendedEditorState = useCallback((next: ExtendedInvoiceEditorState) => {
    currentExtendedStateRef.current = next;
    setIrn(next.irn);
    setEwayBillNo(next.ewayBillNo);
    setEInvoiceQr(next.eInvoiceQr);
    setSupplierPan(next.supplierPan);
    setSupplierAddress(next.supplierAddress);
    setSupplierState(next.supplierState);
    setBuyerAddress(next.buyerAddress);
    setBuyerState(next.buyerState);
    setPoNumber(next.poNumber);
    setDueDate(next.dueDate);
    setPaymentTerms(next.paymentTerms);
    setCurrency(next.currency);
    setOtherCharges(next.otherCharges);
    setRoundOff(next.roundOff);
    setBankName(next.bankName);
    setBankAccountNo(next.bankAccountNo);
    setBankIfsc(next.bankIfsc);
    setIsBillOfEntry(next.isBillOfEntry);
    setBoeNumber(next.boeNumber);
    setBoeDate(next.boeDate);
    setPortCode(next.portCode);
  }, []);

  // Day 3: Field-level extraction provenance & review metadata (stored separately from values)
  const [fieldEvidence, setFieldEvidence] = useState<FieldEvidenceMap>({});
  const fieldEvidenceRef = useRef<FieldEvidenceMap>(fieldEvidence);
  fieldEvidenceRef.current = fieldEvidence;

  const applyFieldEvidenceState = useCallback((next: FieldEvidenceMap) => {
    fieldEvidenceRef.current = next;
    setFieldEvidence(next);
  }, []);

  // Immutable pre-edit raw OCR header snapshot (kept separate from editable form state)
  const rawOcrSnapshotRef = useRef<RawOcrHeaderSnapshot | null>(null);

  const markManualFieldChange = useCallback(
    (fieldKey: string, previousValue: unknown, nextValue: unknown) => {
      const updated = recordManualFieldEdit({
        currentEvidence: fieldEvidenceRef.current,
        fieldKey,
        previousValue,
        nextValue,
      });
      if (updated !== fieldEvidenceRef.current) {
        applyFieldEvidenceState(updated);
      }
    },
    [applyFieldEvidenceState]
  );

  // Part 1, 3, 4, 5.3, 6 State: Clients, Tally Settings, Team RBAC, API Keys, Live GSTIN Verify
  const [clients, setClients] = useState<CAClientProfile[]>([DEFAULT_CLIENT_PROFILE]);
  const [activeClientId, setActiveClientId] = useState<string>(DEFAULT_CLIENT_ID);

  // State for duplicate invoiceNumber + shopName detection modal & resolution
  const [pendingDuplicateSave, setPendingDuplicateSave] = useState<{
    newBill: NoSQLBillRecord;
    existingBill: NoSQLBillRecord;
    matchCount: number;
  } | null>(null);
  const [tallySettings, setTallySettings] = useState<TallySettings>(DEFAULT_TALLY_SETTINGS);
  const [teamMembers, setTeamMembers] = useState<TeamMemberRecord[]>([]);
  const [currentFirmRole, setCurrentFirmRole] = useState<FirmRole>('Owner/CA');
  const [apiKeys, setApiKeys] = useState<UserApiKeyRecord[]>([]);
  const [userSubscription, setUserSubscription] = useState<UserSubscriptionRecord | null>(null);
  const [pendingPlanId, setPendingPlanId] = useState<SubscriptionPlanId | null>(null);
  const [activatingPlanId, setActivatingPlanId] = useState<SubscriptionPlanId | null>(null);
  const [isTallyModalOpen, setIsTallyModalOpen] = useState(false);
  const [reviewQueueFilter, setReviewQueueFilter] = useState<
    'ALL' | 'NEEDS_REVIEW' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'
  >('ALL');
  const [gstVerifyConfigured, setGstVerifyConfigured] = useState(true);
  const [gstVerifyLoading, setGstVerifyLoading] = useState(false);
  const [gstVerifyResult, setGstVerifyResult] = useState<{
    status: string;
    tradeName?: string;
    legalName?: string;
  } | null>(null);

  // Dynamic Column Builder Inputs
  const [newItemColumnName, setNewItemColumnName] = useState('');
  const [newHeaderFieldKey, setNewHeaderFieldKey] = useState('');
  const [newHeaderFieldVal, setNewHeaderFieldVal] = useState('');
  const [showNoSqlJsonModal, setShowNoSqlJsonModal] = useState(false);

  // Google Authentication & Cloud Database Session State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const activePlanId = useMemo(
    () => getEffectivePlanId(Boolean(currentUser), userSubscription),
    [currentUser, userSubscription]
  );
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [isSignInModalOpen, setIsSignInModalOpen] = useState<boolean>(initialOpenSignIn);
  const [signInAuthNotice, setSignInAuthNotice] = useState<string | null>(null);
  const [mountWorkspaceOnBlog, setMountWorkspaceOnBlog] = useState<boolean>(initialMountWorkspace);

  // Check if live GSTIN verification API is configured on server (Part 5.3)
  useEffect(() => {
    fetch('/api/gstin/status-config')
      .then((r) => r.json())
      .then((d) => setGstVerifyConfigured(Boolean(d?.configured)))
      .catch(() => setGstVerifyConfigured(false));
  }, []);

  // Persistent Collection State (Guest session fallback when signed out; Firestore cloud when signed in)
  const [savedBills, setSavedBills] = useState<NoSQLBillRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.BILLS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const savedBillsRef = useRef<NoSQLBillRecord[]>(savedBills);
  savedBillsRef.current = savedBills;
  const suppressPostDeletionResyncRef = useRef<boolean>(false);
  const lastSignedInProfileSyncSigRef = useRef<string | null>(null);
  const [activeAutoSavedBillId, setActiveAutoSavedBillId] = useState<string | null>(null);

  const [savedDocuments, setSavedDocuments] = useState<SavedDocumentRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DOCUMENTS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [selectedColumnKeys, setSelectedColumnKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SELECTED_COLUMNS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return NORMAL_USER_PRESET_KEYS;
  });

  // DEFAULT TO 'bill_wise' (1 Bill = 1 Row!) so normal users never get 20 rows for 1 bill!
  const [masterSheetMode, setMasterSheetMode] = useState<'bill_wise' | 'item_wise'>('bill_wise');
  const [selectedMasterBillIds, setSelectedMasterBillIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState<boolean>(false);

  // Listen to Firebase Auth + Live-Site Session state changes
  useEffect(() => {
    const unsubscribeAuth = subscribeToAuthChanges((user) => {
      setCurrentUser(user);
      setIsAuthReady(true);
    });
    return () => unsubscribeAuth();
  }, []);

  // Subscribe to the logged-in user's personal Firestore history (clients, bills, documents, Tally settings, team, API keys)
  useEffect(() => {
    if (!isAuthReady) return;
    if (!currentUser) {
      lastSignedInProfileSyncSigRef.current = null;
      return;
    }

    const unsubscribeSnapshot = subscribeToUserAccountHistory(currentUser.uid, activeClientId, {
      onClientsUpdate: (cloudClients) => {
        setClients(cloudClients);
      },
      onBillsUpdate: (cloudBills) => {
        setSavedBills(cloudBills);
      },
      onDocumentsUpdate: (cloudDocs) => {
        setSavedDocuments(cloudDocs);
      },
      onProfileUpdate: (profile) => {
        if (profile.userMode) {
          setUserMode(profile.userMode);
        }
        if (profile.selectedColumnKeys && profile.selectedColumnKeys.length > 0) {
          setSelectedColumnKeys(profile.selectedColumnKeys);
        }
        if (profile.firmRole) {
          setCurrentFirmRole(profile.firmRole);
        }
      },
      onTallySettingsUpdate: (settings) => {
        setTallySettings(settings);
      },
      onTeamMembersUpdate: (members) => {
        setTeamMembers(members);
      },
      onApiKeysUpdate: (keys) => {
        setApiKeys(keys);
      },
      onSubscriptionUpdate: (sub) => {
        setUserSubscription(sub);
      },
    });

    return () => unsubscribeSnapshot();
  }, [isAuthReady, currentUser, activeClientId]);

  // Switch presets cleanly when user toggles between Normal User Mode & CA Mode
  const handleSwitchUserMode = (mode: UserProfileMode) => {
    setUserMode(mode);
    localStorage.setItem(STORAGE_KEYS.USER_MODE, mode);
    let nextCols: string[];
    if (mode === 'normal_user') {
      setMasterSheetMode('bill_wise');
      const multiProdKeys = allAvailableColumns
        .filter((c) => c.category === 'MULTI_PRODUCT')
        .map((c) => c.key);
      nextCols = Array.from(new Set([...NORMAL_USER_PRESET_KEYS, ...multiProdKeys]));
      setSelectedColumnKeys(nextCols);
    } else {
      nextCols = CA_SUMMARY_PRESET_KEYS;
      setSelectedColumnKeys(nextCols);
    }
    if (currentUser) {
      saveUserProfileToFirestore(
        currentUser,
        mode,
        nextCols,
        tallySettings,
        currentFirmRole
      ).catch(() => {});
    }
  };

  // Guest workspace persistence is strictly browser-local (localStorage); /api/nosql/store is disabled.

  // Debounced persistence: when signed out, save to local guest storage; when signed in, sync explicit preference changes to Firestore
  useEffect(() => {
    if (!isAuthReady) return;

    if (savedBills.length > 0 || savedDocuments.length > 0) {
      suppressPostDeletionResyncRef.current = false;
    }

    const timer = setTimeout(() => {
      if (currentUser) {
        const profileSig = JSON.stringify({
          uid: currentUser.uid,
          userMode,
          selectedColumnKeys,
          currentFirmRole,
        });
        if (suppressPostDeletionResyncRef.current) {
          lastSignedInProfileSyncSigRef.current = profileSig;
          return;
        }
        // Skip automatic write on initial signed-in boot/reload so deleted profiles are never recreated
        if (lastSignedInProfileSyncSigRef.current === null) {
          lastSignedInProfileSyncSigRef.current = profileSig;
          return;
        }
        if (lastSignedInProfileSyncSigRef.current === profileSig) {
          return;
        }
        lastSignedInProfileSyncSigRef.current = profileSig;
        saveUserProfileToFirestore(
          currentUser,
          userMode,
          selectedColumnKeys,
          tallySettings,
          currentFirmRole
        ).catch(() => {});
        return;
      }

      if (suppressPostDeletionResyncRef.current) {
        return;
      }

      try {
        const hasStoredBills = localStorage.getItem(STORAGE_KEYS.BILLS) !== null;
        const hasStoredDocs = localStorage.getItem(STORAGE_KEYS.DOCUMENTS) !== null;
        if (savedBills.length > 0 || hasStoredBills) {
          localStorage.setItem(STORAGE_KEYS.BILLS, JSON.stringify(savedBills));
        }
        if (savedDocuments.length > 0 || hasStoredDocs) {
          localStorage.setItem(STORAGE_KEYS.DOCUMENTS, JSON.stringify(savedDocuments));
        }
        localStorage.setItem(STORAGE_KEYS.SELECTED_COLUMNS, JSON.stringify(selectedColumnKeys));
      } catch {
        // ignore quota issues
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [savedBills, savedDocuments, selectedColumnKeys, isAuthReady, currentUser, userMode, currentFirmRole, tallySettings]);

  // Maximum number of products in any multi-product bill (e.g. Grocery Shopping bill with 5 products -> Product 1..Product 5 columns!)
  // NOTE: If all bills have <= 1 item, maxMultiProductCount is 0 so no extra Product columns clutter the table!
  const maxMultiProductCount = useMemo(() => {
    let maxItems = billItems.length > 1 ? billItems.length : 0;
    for (const b of savedBills) {
      if (Array.isArray(b.items) && b.items.length > 1) {
        if (b.items.length > maxItems) {
          maxItems = b.items.length;
        }
      }
    }
    return Math.min(maxItems, 20); // Cap at 20 horizontal product columns
  }, [billItems, savedBills]);

  // Discover ALL Available Columns (Standard + Multi-Product Grocery Columns + Dynamic NoSQL Columns)
  const allAvailableColumns = useMemo<ColumnDefinition[]>(() => {
    const cols: ColumnDefinition[] = [];
    const existingKeys = new Set<string>();

    // Insert Product 1..Product N columns right before Total Tax & Grand Total so the Excel sheet reads naturally left-to-right
    for (const stdCol of STANDARD_COLUMNS) {
      if (stdCol.key === 'taxAmount') {
        for (let i = 1; i <= maxMultiProductCount; i++) {
          const prodKey = `prod_${i}`;
          if (!existingKeys.has(prodKey)) {
            existingKeys.add(prodKey);
            cols.push({
              key: prodKey,
              label: `Product ${i}`,
              category: 'MULTI_PRODUCT',
            });
          }
        }
      }
      if (!existingKeys.has(stdCol.key)) {
        existingKeys.add(stdCol.key);
        cols.push(stdCol);
      }
    }

    const addHeaderKey = (k: string) => {
      const clean = k.trim();
      if (!clean) return;
      const keyId = `hdr:${clean}`;
      if (!existingKeys.has(keyId)) {
        existingKeys.add(keyId);
        cols.push({
          key: keyId,
          label: `${clean} (Extra)`,
          category: 'DYNAMIC_HEADER',
        });
      }
    };

    Object.keys(extraHeaderFields).forEach(addHeaderKey);
    savedBills.forEach((b) => {
      if (b.extraHeaderFields) Object.keys(b.extraHeaderFields).forEach(addHeaderKey);
    });

    const addItemCol = (k: string) => {
      const clean = k.trim();
      if (!clean) return;
      const keyId = `itm:${clean}`;
      if (!existingKeys.has(keyId)) {
        existingKeys.add(keyId);
        cols.push({
          key: keyId,
          label: `${clean} (Extra)`,
          category: 'DYNAMIC_ITEM',
        });
      }
    };

    billItems.forEach((item) => {
      if (item.extraColumns) Object.keys(item.extraColumns).forEach(addItemCol);
    });
    savedBills.forEach((b) => {
      b.items?.forEach((item) => {
        if (item.extraColumns) Object.keys(item.extraColumns).forEach(addItemCol);
      });
    });

    return cols;
  }, [extraHeaderFields, billItems, savedBills, maxMultiProductCount]);

  // Auto-enable Product 1..N columns when a multi-product bill (like grocery shopping) is scanned!
  useEffect(() => {
    if (maxMultiProductCount > 1) {
      const prodKeys: string[] = [];
      for (let i = 1; i <= maxMultiProductCount; i++) {
        prodKeys.push(`prod_${i}`);
      }
      setSelectedColumnKeys((prev) => Array.from(new Set([...prev, ...prodKeys])));
    }
  }, [maxMultiProductCount]);

  const activeDynamicItemColumnNames = useMemo<string[]>(() => {
    const set = new Set<string>();
    billItems.forEach((item) => {
      if (item.extraColumns) {
        Object.keys(item.extraColumns).forEach((k) => {
          if (k.trim()) set.add(k.trim());
        });
      }
    });
    return Array.from(set);
  }, [billItems]);

  // Search, Filter & UI Toast State
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  }, []);

  const resetActiveScannerDraft = useCallback(() => {
    activeDraftIdentityRef.current = '';
    setActiveAutoSavedBillId(null);
    setUploadedFileName('');
    setUploadedFileSize('');
    setUploadedFileType('');
    setPreviewImages([]);
    setActivePageIndex(0);
    setExtractedText('');
    setConfidenceScore(0);
    setShopName('');
    setSellerGstin('');
    setBuyerName('');
    setBuyerGstin('');
    setInvoiceNumber('');
    setBillDate('');
    setPlaceOfSupply('');
    setVoucherType('Tax Invoice');
    setPaymentMode('Cash / UPI');
    setExtraHeaderFields({});
    setBillItems([]);
    setExtractedSubtotal(null);
    setExtractedGrandTotal(null);
    setDetectedTaxMode('exclusive');
    setDetectedDiscountBasis('before_tax');
    setCgstAmount(0);
    setSgstAmount(0);
    setIgstAmount(0);
    setTaxAmount(0);
    setDiscountAmount(0);
    setPendingDuplicateSave(null);
    setActiveBoundaryAnalysis(null);
    setInspectedBatchItem(null);
    applyExtendedEditorState({ ...EMPTY_EXTENDED_EDITOR_STATE });
    applyFieldEvidenceState({});
    rawOcrSnapshotRef.current = null;
  }, [applyExtendedEditorState, applyFieldEvidenceState]);

  const handleSwitchActiveClient = useCallback(
    (nextClientId: string, toastMessage?: string) => {
      if (nextClientId !== activeClientId) {
        resetActiveScannerDraft();
        setActiveClientId(nextClientId);
      }
      if (toastMessage) {
        showToast(toastMessage);
      }
    },
    [activeClientId, resetActiveScannerDraft, showToast]
  );

  const completeUserSignInMigration = useCallback(
    async (user: User) => {
      const guestBillsToMigrate = [...savedBills];
      const guestDocsToMigrate = [...savedDocuments];
      await saveUserProfileToFirestore(
        user,
        userMode,
        selectedColumnKeys,
        tallySettings,
        currentFirmRole
      );
      await saveClientToFirestore(user.uid, { ...DEFAULT_CLIENT_PROFILE, ownerId: user.uid });

      if (guestBillsToMigrate.length > 0 || guestDocsToMigrate.length > 0) {
        await Promise.all([
          ...guestBillsToMigrate.map((b) => {
            const resolvedClientId =
              b.clientId?.trim() ||
              b.extraHeaderFields?.clientId?.trim() ||
              DEFAULT_CLIENT_ID;
            return saveBillToUserAccount(
              user.uid,
              b.clientId === resolvedClientId ? b : { ...b, clientId: resolvedClientId },
              resolvedClientId
            );
          }),
          ...guestDocsToMigrate.map((d) => saveDocumentToUserAccount(user.uid, d, activeClientId)),
        ]);
        try {
          localStorage.removeItem(STORAGE_KEYS.BILLS);
          localStorage.removeItem(STORAGE_KEYS.DOCUMENTS);
        } catch {
          // ignore
        }
        showToast(
          `Signed in with Google as ${user.displayName || user.email} — synced ${guestBillsToMigrate.length} bill(s) to your Cloud Database!`
        );
      } else {
        showToast(
          `Signed in with Google as ${user.displayName || user.email}. Cloud Database sync is active.`
        );
      }
      setIsSignInModalOpen(false);
      setSignInAuthNotice(null);

      // If the user clicked a plan before signing in, save that subscription to their new UID immediately.
      if (pendingPlanId) {
        const chosenPlan = pendingPlanId;
        setPendingPlanId(null);
        setActivatingPlanId(chosenPlan);
        try {
          const savedSub = await saveUserSubscriptionToFirestore(user.uid, chosenPlan);
          if (savedSub) {
            setUserSubscription(savedSub);
            const spec = SUBSCRIPTION_PLANS[chosenPlan];
            showToast(
              spec.isLaunchOffer
                ? `${spec.name} activated on your account (₹0 Launch Offer · Reg. ₹${spec.originalPriceInr}/mo)!`
                : `${spec.name} plan saved to your account.`
            );
          }
        } catch (subErr) {
          const msg =
            subErr instanceof Error && subErr.message
              ? subErr.message
              : 'Could not save subscription. Please retry from Pricing.';
          showToast(msg);
        } finally {
          setActivatingPlanId(null);
        }
      }
    },
    [
      savedBills,
      savedDocuments,
      userMode,
      selectedColumnKeys,
      tallySettings,
      currentFirmRole,
      activeClientId,
      pendingPlanId,
      showToast,
    ]
  );

  // Save selected subscription plan to the signed-in user's Firestore UID (or prompt Google Sign-In first)
  const handleSelectSubscriptionPlan = useCallback(
    async (planId: SubscriptionPlanId) => {
      const spec = SUBSCRIPTION_PLANS[planId];
      if (!currentUser) {
        setPendingPlanId(planId);
        setSignInAuthNotice(
          spec.isLaunchOffer
            ? `Please sign in with Google to claim the ${spec.name} (₹0 Launch Offer · Reg. ₹${spec.originalPriceInr}/mo) and save this subscription to your user ID.`
            : `Please sign in with Google to activate the ${spec.name} plan on your user ID.`
        );
        setIsSignInModalOpen(true);
        return;
      }

      setActivatingPlanId(planId);
      try {
        const saved = await saveUserSubscriptionToFirestore(currentUser.uid, planId);
        if (saved) {
          setUserSubscription(saved);
          showToast(
            spec.isLaunchOffer
              ? `${spec.name} activated on your account (₹0 Launch Offer · Reg. ₹${spec.originalPriceInr}/mo)!`
              : `${spec.name} plan is now active on your account.`
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Could not save subscription to Firestore. Please retry.';
        showToast(msg);
      } finally {
        setActivatingPlanId(null);
      }
    },
    [currentUser, showToast]
  );

  // Authentic Google Account Sign-In via Firebase Authentication
  const handleGoogleSignIn = useCallback(
    async (attemptPopupDirectly = false) => {
      if (!attemptPopupDirectly) {
        setSignInAuthNotice(null);
        setIsSignInModalOpen(true);
        return;
      }
      if (isSigningIn) return;
      setIsSigningIn(true);
      setSignInAuthNotice(null);
      try {
        const user = await signInWithGooglePopup();
        await completeUserSignInMigration(user);
      } catch (err: unknown) {
        const errorObj = err as { code?: string; message?: string };
        const code = String(errorObj?.code || '');
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'www.casaarthiai.in';

        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          setSignInAuthNotice(
            'Google sign-in popup was closed before completing login. Click "Continue with Google" again to sign in.'
          );
        } else if (code === 'auth/popup-blocked') {
          setSignInAuthNotice(
            'Your browser blocked the Google Sign-In popup. Please allow popups for this site and click "Continue with Google" again.'
          );
        } else if (code === 'auth/unauthorized-domain') {
          setSignInAuthNotice(
            `Google Sign-In is blocked because "${currentHost}" is not listed in Firebase Authorized Domains yet. Open Firebase Console → Project "${ACTIVE_FIREBASE_PROJECT_ID}" → Authentication → Settings → Authorized domains → Add "${currentHost}" (and "casaarthiai.in"), then retry.`
          );
        } else if (code === 'auth/network-request-failed') {
          setSignInAuthNotice(
            'Network error while contacting Google Authentication. Please check your internet connection and try again.'
          );
        } else {
          setSignInAuthNotice(
            `Google Sign-In could not be completed (${code || errorObj?.message || 'unexpected error'}). Please try again.`
          );
        }
        setIsSignInModalOpen(true);
      } finally {
        setIsSigningIn(false);
      }
    },
    [isSigningIn, completeUserSignInMigration]
  );

  const handleGoogleSignOut = useCallback(async () => {
    try {
      await signOutGoogleUser();
      setSavedBills([]);
      setSavedDocuments([]);
      setClients([DEFAULT_CLIENT_PROFILE]);
      setActiveClientId(DEFAULT_CLIENT_ID);
      resetActiveScannerDraft();
      setTeamMembers([]);
      setApiKeys([]);
      setUserSubscription(null);
      setPendingPlanId(null);
      setTallySettings(DEFAULT_TALLY_SETTINGS);
      showToast('Signed out of your Google account.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error';
      showToast(`Sign out failed: ${msg}`);
    }
  }, [showToast, resetActiveScannerDraft]);

  const [recentlyAddedBillIds, setRecentlyAddedBillIds] = useState<string[]>([]);

  const markBillsAsRecentlyAdded = useCallback((ids: string[]) => {
    if (!ids.length) return;
    setRecentlyAddedBillIds((prev) => Array.from(new Set([...ids, ...prev])));
    setTimeout(() => {
      setRecentlyAddedBillIds((prev) => prev.filter((id) => !ids.includes(id)));
    }, 3500);
  }, []);

  // ---------------------------------------------------------------------------
  // Populate Active Editor & Auto-Append to Master Sheet
  // ---------------------------------------------------------------------------
  const applyExtractedDataToState = useCallback(
    (
      fileName: string,
      fileType: string,
      pageCount: number,
      result: {
        exactRawText: string;
        docType: DocType;
        confidence: number;
        shopName: string;
        sellerGstin: string;
        buyerName: string;
        buyerGstin: string;
        invoiceNumber: string;
        billDate: string;
        placeOfSupply: string;
        voucherType: string;
        paymentMode: string;
        subtotal: number;
        cgstAmount: number;
        sgstAmount: number;
        igstAmount: number;
        taxAmount: number;
        discountAmount: number;
        grandTotal: number;
        extraHeaderFields: Record<string, string>;
        billItems: NoSQLBillItem[];
        extendedFields?: Partial<ExtendedInvoiceFields>;
        fieldEvidence?: FieldEvidenceMap;
        taxMode?: LineItemTaxMode;
        discountBasis?: LineItemDiscountBasis;
      },
      shouldAutoSaveToMaster: boolean,
      options?: {
        isSameDraftRescan?: boolean;
        draftKey?: string;
        forceNeedsReview?: boolean;
        rawOcrSnapshot?: RawOcrHeaderSnapshot;
      }
    ) => {
      const isSameDraft = Boolean(options?.isSameDraftRescan);
      const nextRawOcrSnapshot = isSameDraft
        ? cloneImmutableRawOcrSnapshot(rawOcrSnapshotRef.current) ?? null
        : cloneImmutableRawOcrSnapshot(options?.rawOcrSnapshot) ?? null;
      rawOcrSnapshotRef.current = nextRawOcrSnapshot;
      const nextExtended = mergeExtendedFieldsForEditor({
        extracted: result.extendedFields || {},
        current: currentExtendedStateRef.current,
        isSameDraftRescan: isSameDraft,
      });
      const nextFieldEvidence = mergeFieldEvidenceForEditor({
        incoming: result.fieldEvidence || {},
        current: fieldEvidenceRef.current,
        isSameDraftRescan: isSameDraft,
      });
      const protectedItems = mergeReconstructedItemsWithManualEdits({
        incomingItems: result.billItems || [],
        currentItems: billItemsRef.current,
        currentEvidence: fieldEvidenceRef.current,
        isSameDraftRescan: isSameDraft,
      });
      activeDraftIdentityRef.current =
        options?.draftKey || `${fileName}::${result.invoiceNumber || ''}::${Date.now()}`;

      const normalizedConfidence = normalizeGlobalConfidenceScore(result.confidence);
      setExtractedText(result.exactRawText);
      setDetectedType(result.docType);
      setConfidenceScore(normalizedConfidence);
      setShopName(result.shopName);
      setSellerGstin(result.sellerGstin);
      setBuyerName(result.buyerName);
      setBuyerGstin(result.buyerGstin);
      setInvoiceNumber(result.invoiceNumber);
      setBillDate(result.billDate);
      setPlaceOfSupply(result.placeOfSupply);
      setVoucherType(result.voucherType || 'Tax Invoice');
      setPaymentMode(result.paymentMode || 'Cash / UPI');
      setExtraHeaderFields(result.extraHeaderFields || {});
      setBillItems(protectedItems);
      setExtractedSubtotal(Number.isFinite(result.subtotal) ? result.subtotal : null);
      setExtractedGrandTotal(Number.isFinite(result.grandTotal) ? result.grandTotal : null);
      setDetectedTaxMode(result.taxMode || 'exclusive');
      setDetectedDiscountBasis(result.discountBasis || 'before_tax');
      setCgstAmount(result.cgstAmount || 0);
      setSgstAmount(result.sgstAmount || 0);
      setIgstAmount(result.igstAmount || 0);
      setTaxAmount(result.taxAmount || 0);
      setDiscountAmount(result.discountAmount || 0);
      applyExtendedEditorState(nextExtended);
      applyFieldEvidenceState(nextFieldEvidence);

      // Auto-enable any newly discovered dynamic columns
      const newDynKeys: string[] = [];
      Object.keys(result.extraHeaderFields || {}).forEach((k) => {
        if (k.trim()) newDynKeys.push(`hdr:${k.trim()}`);
      });
      protectedItems.forEach((it) => {
        Object.keys(it.extraColumns || {}).forEach((k) => {
          if (k.trim()) newDynKeys.push(`itm:${k.trim()}`);
        });
      });
      if (protectedItems.length > 1) {
        for (let i = 1; i <= Math.min(protectedItems.length, 20); i++) {
          newDynKeys.push(`prod_${i}`);
        }
      }
      if (newDynKeys.length > 0) {
        setSelectedColumnKeys((prev) => Array.from(new Set([...prev, ...newDynKeys])));
      }

      if (shouldAutoSaveToMaster) {
        const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const newDoc: SavedDocumentRecord = {
          id: `DOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fileName,
          fileType,
          docType: result.docType,
          pageCount,
          ocrLanguage: ocrLang,
          extractedText: result.exactRawText,
          confidence: normalizedConfidence,
          createdAt: nowStr,
        };
        setSavedDocuments((prev) => [newDoc, ...prev]);

        const persistedExtended = editorStateToBillExtendedFields(nextExtended);

        const auditCheck = auditBillDraftOrRecord(
          {
            shopName: result.shopName,
            sellerGstin: result.sellerGstin,
            buyerGstin: result.buyerGstin,
            invoiceNumber: result.invoiceNumber,
            billDate: result.billDate,
            voucherType: result.voucherType || 'Bill / Receipt',
            subtotal: result.subtotal !== undefined ? result.subtotal : result.grandTotal || 0,
            cgstAmount: result.cgstAmount || 0,
            sgstAmount: result.sgstAmount || 0,
            igstAmount: result.igstAmount || 0,
            taxAmount: result.taxAmount || 0,
            discountAmount: result.discountAmount || 0,
            otherCharges: persistedExtended.otherCharges,
            roundOff: persistedExtended.roundOff,
            grandTotal: result.grandTotal !== undefined ? result.grandTotal : result.subtotal || 0,
            confidence: normalizedConfidence,
            items: protectedItems,
            taxMode: result.taxMode,
            discountBasis: result.discountBasis,
            fieldEvidence: nextFieldEvidence,
          },
          []
        );
        const reviewRouting = evaluateBillSaveReviewRouting({
          rawConfidence: result.confidence,
          auditStatus: auditCheck.status,
          firmRole: currentFirmRole,
          forceNeedsReview: Boolean(options?.forceNeedsReview),
        });
        const autoNeedsReview = reviewRouting.autoNeedsReview;
        const initialApproval: BillApprovalStatus = reviewRouting.initialApproval;

        const newBill: NoSQLBillRecord = {
          id: `BILL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          clientId: activeClientId,
          fileName,
          shopName: result.shopName || fileName.replace(/\.[^.]+$/, ''),
          sellerGstin: result.sellerGstin || '',
          buyerName: result.buyerName || '',
          buyerGstin: result.buyerGstin || '',
          invoiceNumber: result.invoiceNumber || `INV-${Date.now().toString().slice(-5)}`,
          billDate: result.billDate || new Date().toISOString().slice(0, 10),
          placeOfSupply: result.placeOfSupply || '',
          voucherType: result.voucherType || 'Bill / Receipt',
          paymentMode: result.paymentMode || 'Cash / UPI',
          subtotal: result.subtotal !== undefined ? result.subtotal : result.grandTotal || 0,
          cgstAmount: result.cgstAmount || 0,
          sgstAmount: result.sgstAmount || 0,
          igstAmount: result.igstAmount || 0,
          taxAmount: result.taxAmount || 0,
          discountAmount: result.discountAmount || 0,
          grandTotal: result.grandTotal !== undefined ? result.grandTotal : result.subtotal || 0,
          confidence: reviewRouting.normalizedConfidence,
          rawText: result.exactRawText,
          createdAt: nowStr,
          extraHeaderFields: result.extraHeaderFields || {},
          items: protectedItems,
          approvalStatus: initialApproval,
          needsReview: autoNeedsReview,
          auditTrail: [
            {
              action: 'Uploaded',
              byEmail: currentUser?.email || auth.currentUser?.email || 'Local Workspace User',
              byRole: currentFirmRole,
              timestamp: nowStr,
              note: `Extracted via ${BRAND_NAME} (${initialApproval})`,
            },
          ],
          ...persistedExtended,
          ...(Object.keys(nextFieldEvidence).length > 0 ? { fieldEvidence: nextFieldEvidence } : {}),
          ...(nextRawOcrSnapshot ? { rawOcrSnapshot: nextRawOcrSnapshot } : {}),
        };
        const normalizedInv = newBill.invoiceNumber.trim().toLowerCase();
        const normalizedShop = newBill.shopName.trim().toLowerCase();
        const normalizedGstin = (newBill.sellerGstin || '').trim().toUpperCase();
        const matchingBills = savedBillsRef.current.filter((b) => {
          if ((b.clientId || DEFAULT_CLIENT_ID) !== (activeClientId || DEFAULT_CLIENT_ID)) {
            return false;
          }
          if (b.invoiceNumber.trim().toLowerCase() !== normalizedInv) return false;
          const bGstin = (b.sellerGstin || '').trim().toUpperCase();
          if (normalizedGstin && bGstin && normalizedGstin === bGstin) return true;
          return b.shopName.trim().toLowerCase() === normalizedShop;
        });

        if (matchingBills.length > 0) {
          setActiveAutoSavedBillId(null);
          setPendingDuplicateSave({
            newBill,
            existingBill: matchingBills[0],
            matchCount: matchingBills.length,
          });
          return { persistedToMaster: false, duplicateDetected: true };
        }

        setPendingDuplicateSave(null);
        setActiveAutoSavedBillId(newBill.id);
        savedBillsRef.current = [newBill, ...savedBillsRef.current];
        setSavedBills((prev) => [newBill, ...prev]);
        markBillsAsRecentlyAdded([newBill.id]);

        const activeUid = currentUser?.uid || auth.currentUser?.uid;
        if (activeUid) {
          saveDocumentToUserAccount(activeUid, newDoc, activeClientId);
          saveBillToUserAccount(activeUid, newBill, activeClientId);
        }
        return { persistedToMaster: true, duplicateDetected: false };
      }

      setActiveAutoSavedBillId(null);
      return { persistedToMaster: false, duplicateDetected: false };
    },
    [
      ocrLang,
      markBillsAsRecentlyAdded,
      activeClientId,
      currentFirmRole,
      currentUser,
      applyExtendedEditorState,
      applyFieldEvidenceState,
    ]
  );

  // ---------------------------------------------------------------------------
  // Day 5: Bounded Page-by-Page Multipage OCR + Page-Level Recovery Pipeline
  // 1) Processes up to 10 pages sequentially (maxConcurrentRenderedImages === 1)
  // 2) Extracts embedded PDF text page-by-page first; renders 2.0x image only when needed
  // 3) Sends individual page to /api/extract-document (25s timeout, 15 MB guard, 1 transient retry)
  // 4) Falls back to local Tesseract (eng+hin) per page if cloud OCR fails
  // 5) Preserves all completed pages in original PDF order even if a page fails
  // ---------------------------------------------------------------------------
  const callSinglePageCloudOcr = async (params: {
    pageNumber: number;
    totalPages: number;
    imageDataUrl?: string;
    embeddedText: string;
    fileName: string;
    timeoutMs: number;
    requestPayloadBytes: number;
  }) => {
    if (activeAbortControllerRef.current) {
      activeAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    activeAbortControllerRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), params.timeoutMs);

    const images = params.imageDataUrl
      ? [
          {
            mimeType: params.imageDataUrl.startsWith('data:image/png')
              ? 'image/png'
              : 'image/jpeg',
            data: params.imageDataUrl,
          },
        ]
      : [];

    try {
      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (auth.currentUser) {
        let idToken = '';
        try {
          idToken = await auth.currentUser.getIdToken();
        } catch {
          idToken = '';
        }
        if (!idToken) {
          clearTimeout(timeoutId);
          return {
            success: false,
            fallbackReason: 'AUTH_TOKEN_UNAVAILABLE',
            httpStatus: 401,
            requestPayloadBytes: params.requestPayloadBytes,
          };
        }
        requestHeaders['Authorization'] = `Bearer ${idToken}`;
      } else {
        // Guest workspace: enforce 4 MB guest limit up-front and acquire server-signed demo token
        if (params.requestPayloadBytes > GUEST_DEMO_MAX_PAYLOAD_BYTES) {
          clearTimeout(timeoutId);
          return {
            success: false,
            fallbackReason: 'DEMO_PAYLOAD_TOO_LARGE',
            httpStatus: 413,
            requestPayloadBytes: params.requestPayloadBytes,
          };
        }
        const demoTokenRes = await acquireGuestDemoToken(fetch, controller.signal);
        if (!demoTokenRes.ok) {
          clearTimeout(timeoutId);
          return {
            success: false,
            fallbackReason: demoTokenRes.fallbackReason,
            httpStatus: demoTokenRes.httpStatus,
            requestPayloadBytes: params.requestPayloadBytes,
          };
        }
        requestHeaders['X-CA-Saarthi-Demo-Token'] = demoTokenRes.token;
      }

      const apiRes = await fetch('/api/extract-document', {
        method: 'POST',
        headers: requestHeaders,
        signal: controller.signal,
        body: JSON.stringify({
          images,
          embeddedText: params.embeddedText,
          fileName:
            params.totalPages > 1
              ? `${params.fileName} (Page ${params.pageNumber} of ${params.totalPages})`
              : params.fileName,
        }),
      });
      clearTimeout(timeoutId);

      let json: Record<string, unknown> = {};
      try {
        json = (await apiRes.json()) as Record<string, unknown>;
      } catch {
        json = {};
      }

      if (!apiRes.ok) {
        const parsedErr = parseExtractDocumentErrorBody(apiRes.status, json);
        return {
          success: false,
          fallbackReason: parsedErr.fallbackReason,
          httpStatus: apiRes.status,
          requestPayloadBytes: params.requestPayloadBytes,
        };
      }

      if (json?.success && json.data) {
        return {
          success: true,
          data: json.data as Record<string, unknown>,
          httpStatus: apiRes.status,
          requestPayloadBytes: params.requestPayloadBytes,
        };
      }

      const parsedErr = parseExtractDocumentErrorBody(apiRes.status, json);
      return {
        success: false,
        fallbackReason: parsedErr.fallbackReason || 'AI_UNAVAILABLE',
        httpStatus: apiRes.status,
        requestPayloadBytes: params.requestPayloadBytes,
      };
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        success: false,
        fallbackReason: isAbort ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR',
        requestPayloadBytes: params.requestPayloadBytes,
      };
    }
  };

  const finalizeMultipageDocumentToEditor = async (params: {
    fileName: string;
    fileType: string;
    multipageResult: MultipageDocumentProcessingResult;
    shouldAutoSave: boolean;
    isSameDraftRescan?: boolean;
    draftKey?: string;
    pageQrEvidenceMap?: Map<number, PageQrEvidence>;
    onProgress?: (snapshot: MultipageProgressSnapshot) => void;
  }): Promise<{
    shopName: string;
    invoiceNumber: string;
    grandTotal: number;
    itemCount: number;
    completedWithWarnings: boolean;
    completedPages: number;
    failedPages: number;
    persistedToMaster: boolean;
    persistenceOutcome: BatchPersistenceOutcome;
    boundaryAnalysis: MultiInvoiceBoundaryAnalysisResult;
    persistenceGate: Day6PersistenceGateResult;
  }> => {
    const {
      fileName,
      fileType,
      multipageResult,
      shouldAutoSave,
      isSameDraftRescan = false,
      draftKey,
      pageQrEvidenceMap,
    } = params;

    const {
      totalPages,
      documentStatus,
      combinedRawText,
      pdfPages,
      tesseractPages,
      mergedAiData,
      notices: pageNotices,
      completedPageCount,
      needsReviewPageCount,
      failedPageCount,
    } = multipageResult;

    const notices = [...pageNotices];
    const completedWithWarnings = documentStatus === 'completed_with_warnings';

    if (documentStatus === 'failed' || combinedRawText.length < 3) {
      const failureMsg =
        notices.length > 0
          ? `Extraction failed across all ${totalPages} page(s): ${notices.join(' | ')}`
          : 'No readable text could be extracted from this file (Cloud AI and local OCR both returned empty text). No blank bill was saved — please upload a clearer scan or retry.';
      setExtractedText(failureMsg);
      setConfidenceScore(0);
      setExtractionNotices([...notices, failureMsg]);
      setActiveDocumentStatus('failed');
      setScanStepIndex(3);
      setOcrProgressPercent(100);
      throw new Error(failureMsg);
    }

    setScanStepIndex(2);
    setOcrProgressPercent(92);

    const fallbackParsed = parseFallbackBillFromRawText(combinedRawText, fileName, {
      pdfPages,
      tesseractPages,
    });

    if (mergedAiData) {
      const d = mergedAiData;
      const extraHeadersObj: Record<string, string> = {};
      if (Array.isArray(d.extraHeaderFields)) {
        d.extraHeaderFields.forEach((entry: any) => {
          if (entry?.key && entry?.value !== undefined) {
            extraHeadersObj[String(entry.key).trim()] = String(entry.value).trim();
          }
        });
      }

      const reconstructedTable = reconstructLineItemsFromDocument({
        rawText: combinedRawText,
        pdfPages,
        tesseractPages,
        aiItems: Array.isArray(d.billItems) ? (d.billItems as any[]) : undefined,
        voucherType: String(d.voucherType || fallbackParsed.voucherType || 'Tax Invoice'),
      });

      const finalItems =
        reconstructedTable.items.length > 0
          ? reconstructedTable.items
          : fallbackParsed.billItems;

      const itemsTaxableSum = decSum(finalItems.map((i) => i.taxableValue));
      const itemsTotalSum = decSum(finalItems.map((i) => i.lineTotal));
      const parseHeaderNum = (val: unknown): number | null => {
        if (val === undefined || val === null || val === '') return null;
        const n = Number(val);
        return Number.isFinite(n) ? roundDecimal(n, 2) : null;
      };
      const aiCgst = parseHeaderNum(d.cgstAmount);
      const aiSgst = parseHeaderNum(d.sgstAmount);
      const aiIgst = parseHeaderNum(d.igstAmount);
      const aiTax = parseHeaderNum(d.taxAmount);
      const aiSubtotal = parseHeaderNum(d.subtotal);
      const aiGrandTotal = parseHeaderNum(d.grandTotal);
      const aiDiscount = parseHeaderNum(d.discountAmount);

      const cgstTotal =
        aiCgst !== null && (totalPages === 1 || aiCgst >= decSum(finalItems.map((i) => i.cgstAmount)))
          ? aiCgst
          : decSum(finalItems.map((i) => i.cgstAmount)) || fallbackParsed.cgstAmount || aiCgst || 0;
      const sgstTotal =
        aiSgst !== null && (totalPages === 1 || aiSgst >= decSum(finalItems.map((i) => i.sgstAmount)))
          ? aiSgst
          : decSum(finalItems.map((i) => i.sgstAmount)) || fallbackParsed.sgstAmount || aiSgst || 0;
      const igstTotal =
        aiIgst !== null && (totalPages === 1 || aiIgst >= decSum(finalItems.map((i) => i.igstAmount)))
          ? aiIgst
          : decSum(finalItems.map((i) => i.igstAmount)) || aiIgst || 0;
      const totalTax =
        aiTax !== null && (totalPages === 1 || aiTax >= decSum([cgstTotal, sgstTotal, igstTotal]))
          ? aiTax
          : fallbackParsed.taxAmount || decSum([cgstTotal, sgstTotal, igstTotal]);
      const subtotalVal =
        aiSubtotal !== null && (totalPages === 1 || aiSubtotal >= itemsTaxableSum)
          ? aiSubtotal
          : itemsTaxableSum || fallbackParsed.subtotal || aiSubtotal || itemsTotalSum;
      const grandTotalVal =
        aiGrandTotal !== null && (totalPages === 1 || aiGrandTotal >= itemsTotalSum)
          ? aiGrandTotal
          : itemsTotalSum || fallbackParsed.grandTotal || aiGrandTotal || decAdd(subtotalVal, totalTax);

      const rawShopName = String(d.shopName || '').trim();
      const cleanShopName =
        !rawShopName || /demo\s*sample|not\s*a\s*real|synthetic\s*data/i.test(rawShopName)
          ? fallbackParsed.shopName || fileName.replace(/\.[^.]+$/, '')
          : rawShopName;
      const resolvedInvNo = String(
        d.invoiceNumber || fallbackParsed.invoiceNumber || `INV-${Date.now().toString().slice(-5)}`
      );
      const resolvedSellerGstin = String(d.sellerGstin || fallbackParsed.sellerGstin || '');
      const resolvedBuyerName = String(d.buyerName || '');
      const resolvedBuyerGstin = String(d.buyerGstin || fallbackParsed.buyerGstin || '');
      const resolvedBillDate = String(
        d.billDate || fallbackParsed.billDate || new Date().toISOString().slice(0, 10)
      );
      const resolvedPlaceOfSupply = String(d.placeOfSupply || fallbackParsed.placeOfSupply || '');
      const resolvedVoucherType = String(d.voucherType || fallbackParsed.voucherType || 'Tax Invoice');
      const resolvedPaymentMode = String(d.paymentMode || fallbackParsed.paymentMode || 'Cash / UPI');
      const resolvedDiscount = aiDiscount !== null ? aiDiscount : fallbackParsed.discountAmount || 0;

      const extractedExtendedFields = extractExtendedFieldsFromBackendResponse(d);

      const reconciliationReport = reconcileInvoiceLineItems({
        items: finalItems,
        subtotal: subtotalVal,
        cgstAmount: cgstTotal,
        sgstAmount: sgstTotal,
        igstAmount: igstTotal,
        taxAmount: totalTax,
        discountAmount: resolvedDiscount,
        otherCharges: extractedExtendedFields.otherCharges,
        roundOff: extractedExtendedFields.roundOff,
        grandTotal: grandTotalVal,
        sellerGstin: resolvedSellerGstin,
        buyerGstin: resolvedBuyerGstin,
        placeOfSupply: resolvedPlaceOfSupply,
        voucherType: resolvedVoucherType,
        taxMode: reconstructedTable.detectedTaxMode,
        discountBasis: reconstructedTable.detectedDiscountBasis,
      });

      const baseGeminiEvidence = buildGeminiFieldEvidenceMap({
        extractedValues: {
          shopName: cleanShopName,
          sellerGstin: resolvedSellerGstin,
          buyerName: resolvedBuyerName,
          buyerGstin: resolvedBuyerGstin,
          invoiceNumber: resolvedInvNo,
          billDate: resolvedBillDate,
          placeOfSupply: resolvedPlaceOfSupply,
          voucherType: resolvedVoucherType,
          paymentMode: resolvedPaymentMode,
          subtotal: subtotalVal,
          cgstAmount: cgstTotal,
          sgstAmount: sgstTotal,
          igstAmount: igstTotal,
          taxAmount: totalTax,
          discountAmount: resolvedDiscount,
          grandTotal: grandTotalVal,
          ...extractedExtendedFields,
        },
        items: finalItems,
        rawModelFieldEvidence:
          d.fieldEvidence && typeof d.fieldEvidence === 'object'
            ? (d.fieldEvidence as any)
            : undefined,
        pdfPages,
        totalPages,
      });

      const geminiFieldEvidence = mergeLineItemProvenanceIntoEvidence({
        baseEvidence: baseGeminiEvidence,
        rowProvenance: reconstructedTable.rowProvenance,
        reconciliation: reconciliationReport,
      });

      // Day 6: Transient multi-invoice boundary detection & independent QR/OCR cross-check (draft-only)
      const boundaryAnalysis = detectInvoiceBoundaries(
        buildBoundaryInputsFromMultipageResult({
          multipageResult,
          pageQrEvidenceMap,
          rowProvenance: reconstructedTable.rowProvenance,
          items: finalItems,
        })
      );
      setActiveBoundaryAnalysis(boundaryAnalysis);
      setIsBoundaryBannerCollapsed(false);

      const autoSaveGate = evaluateDay6PersistenceGate(boundaryAnalysis, { action: 'auto_save' });

      if (reconstructedTable.notices.length > 0) {
        notices.push(...reconstructedTable.notices);
      }
      if (boundaryAnalysis.reviewSummaryReasons.length > 0) {
        notices.push(...boundaryAnalysis.reviewSummaryReasons);
      }
      if (autoSaveGate.blocked && autoSaveGate.userFacingMessage) {
        notices.push(autoSaveGate.userFacingMessage);
      }
      const hasBoundaryOrQrWarning =
        autoSaveGate.blocked ||
        boundaryAnalysis.hasMultipleInvoiceGroups ||
        boundaryAnalysis.hasQrMismatch ||
        boundaryAnalysis.hasMultipleInvoicesOnSamePage ||
        boundaryAnalysis.requiresManualReview;
      const effectiveCompletedWithWarnings = completedWithWarnings || hasBoundaryOrQrWarning;
      // Central deterministic Day 6 gate: never auto-save or auto-approve when blocked
      const allowAutoSaveForDoc = shouldAutoSave && !autoSaveGate.blocked;

      setExtractionNotices(Array.from(new Set(notices)));
      setActiveDocumentStatus(
        effectiveCompletedWithWarnings ? 'completed_with_warnings' : 'completed'
      );
      setScanStepIndex(3);
      setOcrProgressPercent(100);

      const reportedAiConfidence = normalizeGlobalConfidenceScore(d.confidence);

      const autoSaveOutcome = applyExtractedDataToState(
        fileName,
        fileType,
        totalPages,
        {
          exactRawText: combinedRawText,
          docType:
            d.docType === 'NORMAL_DOCUMENT' && finalItems.length === 0
              ? 'NORMAL_DOCUMENT'
              : 'SHOP_BILL',
          confidence: reportedAiConfidence,
          shopName: cleanShopName,
          sellerGstin: resolvedSellerGstin,
          buyerName: resolvedBuyerName,
          buyerGstin: resolvedBuyerGstin,
          invoiceNumber: resolvedInvNo,
          billDate: resolvedBillDate,
          placeOfSupply: resolvedPlaceOfSupply,
          voucherType: resolvedVoucherType,
          paymentMode: resolvedPaymentMode,
          subtotal: subtotalVal,
          cgstAmount: cgstTotal,
          sgstAmount: sgstTotal,
          igstAmount: igstTotal,
          taxAmount: totalTax,
          discountAmount: resolvedDiscount,
          grandTotal: grandTotalVal,
          extraHeaderFields: extraHeadersObj,
          billItems: finalItems,
          extendedFields: extractedExtendedFields,
          fieldEvidence: geminiFieldEvidence,
          taxMode: reconstructedTable.detectedTaxMode,
          discountBasis: reconstructedTable.detectedDiscountBasis,
        },
        allowAutoSaveForDoc,
        {
          isSameDraftRescan,
          draftKey,
          forceNeedsReview: effectiveCompletedWithWarnings,
          rawOcrSnapshot: createRawOcrHeaderSnapshot({
            source: 'cloud_ocr',
            fileName,
            invoiceNumber: resolvedInvNo,
            billDate: resolvedBillDate,
            sellerGstin: resolvedSellerGstin,
            subtotal: subtotalVal,
            taxAmount: totalTax,
            grandTotal: grandTotalVal,
          }),
        }
      );

      if (autoSaveOutcome.duplicateDetected) {
        const dupMsg = `Duplicate Invoice Detected: Invoice "${resolvedInvNo}" for "${cleanShopName}" already exists in Master Sheet. Auto-save paused — select Merge, Overwrite, or Save as Duplicate.`;
        setExtractionNotices((prev) => Array.from(new Set([...prev, dupMsg])));
      }

      const batchResolution = resolveBatchPersistenceOutcome({
        shouldAutoSave,
        persistedToMaster: autoSaveOutcome.persistedToMaster,
        completedPages: completedPageCount + needsReviewPageCount,
        failedPages: failedPageCount,
        totalPages,
        completedWithWarnings: effectiveCompletedWithWarnings || autoSaveOutcome.duplicateDetected,
        boundaryAnalysis,
      });

      return {
        shopName: cleanShopName,
        invoiceNumber: resolvedInvNo,
        grandTotal: grandTotalVal,
        itemCount: finalItems.length || 1,
        completedWithWarnings: effectiveCompletedWithWarnings,
        completedPages: completedPageCount + needsReviewPageCount,
        failedPages: failedPageCount,
        persistedToMaster: batchResolution.savedToMaster,
        persistenceOutcome: batchResolution.persistenceOutcome,
        boundaryAnalysis,
        persistenceGate: autoSaveGate,
      };
    }

    // Fallback when all readable pages came from embedded PDF text or local Tesseract OCR without Gemini structured response
    const fallbackReconstructed = reconstructLineItemsFromDocument({
      rawText: combinedRawText,
      pdfPages,
      tesseractPages,
      voucherType: fallbackParsed.voucherType,
    });
    const fallbackItems =
      fallbackReconstructed.items.length > 0
        ? fallbackReconstructed.items
        : fallbackParsed.billItems;
    const fallbackReconciliation = reconcileInvoiceLineItems({
      items: fallbackItems,
      subtotal: fallbackParsed.subtotal,
      cgstAmount: fallbackParsed.cgstAmount,
      sgstAmount: fallbackParsed.sgstAmount,
      igstAmount: fallbackParsed.igstAmount,
      taxAmount: fallbackParsed.taxAmount,
      discountAmount: fallbackParsed.discountAmount,
      grandTotal: fallbackParsed.grandTotal,
      sellerGstin: fallbackParsed.sellerGstin,
      buyerGstin: fallbackParsed.buyerGstin,
      placeOfSupply: fallbackParsed.placeOfSupply,
      voucherType: fallbackParsed.voucherType,
      taxMode: fallbackReconstructed.detectedTaxMode,
      discountBasis: fallbackReconstructed.detectedDiscountBasis,
    });
    const mergedFallbackEvidence = mergeLineItemProvenanceIntoEvidence({
      baseEvidence: fallbackParsed.fieldEvidence,
      rowProvenance: fallbackReconstructed.rowProvenance,
      reconciliation: fallbackReconciliation,
    });
    const ocrConfValues = tesseractPages
      .map((p) => p.pageConfidence)
      .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
    const fallbackConfidence =
      ocrConfValues.length > 0
        ? Number((ocrConfValues.reduce((a, b) => a + b, 0) / ocrConfValues.length).toFixed(1))
        : 0;

    // Day 6: Transient multi-invoice boundary detection & independent QR/OCR cross-check (draft-only)
    const fallbackBoundaryAnalysis = detectInvoiceBoundaries(
      buildBoundaryInputsFromMultipageResult({
        multipageResult,
        pageQrEvidenceMap,
        rowProvenance: fallbackReconstructed.rowProvenance,
        items: fallbackItems,
      })
    );
    setActiveBoundaryAnalysis(fallbackBoundaryAnalysis);
    setIsBoundaryBannerCollapsed(false);

    const fallbackAutoSaveGate = evaluateDay6PersistenceGate(fallbackBoundaryAnalysis, {
      action: 'auto_save',
    });

    if (fallbackReconstructed.notices.length > 0) {
      notices.push(...fallbackReconstructed.notices);
    }
    if (fallbackBoundaryAnalysis.reviewSummaryReasons.length > 0) {
      notices.push(...fallbackBoundaryAnalysis.reviewSummaryReasons);
    }
    if (fallbackAutoSaveGate.blocked && fallbackAutoSaveGate.userFacingMessage) {
      notices.push(fallbackAutoSaveGate.userFacingMessage);
    }
    const fallbackHasWarnings =
      completedWithWarnings ||
      fallbackAutoSaveGate.blocked ||
      fallbackBoundaryAnalysis.requiresManualReview;
    const allowFallbackAutoSave = shouldAutoSave && !fallbackAutoSaveGate.blocked;

    setExtractionNotices(Array.from(new Set(notices)));
    setActiveDocumentStatus(fallbackHasWarnings ? 'completed_with_warnings' : 'completed');
    setScanStepIndex(3);
    setOcrProgressPercent(100);

    const fallbackAutoSaveOutcome = applyExtractedDataToState(
      fileName,
      fileType,
      totalPages,
      {
        ...fallbackParsed,
        billItems: fallbackItems,
        exactRawText: combinedRawText,
        confidence: fallbackConfidence,
        extendedFields: {},
        fieldEvidence: mergedFallbackEvidence,
        taxMode: fallbackReconstructed.detectedTaxMode,
        discountBasis: fallbackReconstructed.detectedDiscountBasis,
      },
      allowFallbackAutoSave,
      {
        isSameDraftRescan,
        draftKey,
        forceNeedsReview: true,
        rawOcrSnapshot: createRawOcrHeaderSnapshot({
          source: 'local_fallback',
          fileName,
          invoiceNumber: fallbackParsed.invoiceNumber || '',
          billDate: fallbackParsed.billDate || '',
          sellerGstin: fallbackParsed.sellerGstin || '',
          subtotal: fallbackParsed.subtotal || 0,
          taxAmount: fallbackParsed.taxAmount || 0,
          grandTotal: fallbackParsed.grandTotal || 0,
        }),
      }
    );

    if (fallbackAutoSaveOutcome.duplicateDetected) {
      const dupMsg = `Duplicate Invoice Detected: Invoice "${fallbackParsed.invoiceNumber || 'INV'}" for "${fallbackParsed.shopName || fileName}" already exists in Master Sheet. Auto-save paused — select Merge, Overwrite, or Save as Duplicate.`;
      setExtractionNotices((prev) => Array.from(new Set([...prev, dupMsg])));
    }

    const fallbackResolution = resolveBatchPersistenceOutcome({
      shouldAutoSave,
      persistedToMaster: fallbackAutoSaveOutcome.persistedToMaster,
      completedPages: completedPageCount + needsReviewPageCount,
      failedPages: failedPageCount,
      totalPages,
      completedWithWarnings: true,
      boundaryAnalysis: fallbackBoundaryAnalysis,
    });

    return {
      shopName: fallbackParsed.shopName || fileName.replace(/\.[^.]+$/, ''),
      invoiceNumber: fallbackParsed.invoiceNumber || 'INV',
      grandTotal: fallbackParsed.grandTotal || 0,
      itemCount: fallbackItems.length || 1,
      completedWithWarnings: true,
      completedPages: completedPageCount + needsReviewPageCount,
      failedPages: failedPageCount,
      persistedToMaster: fallbackResolution.savedToMaster,
      persistenceOutcome: fallbackResolution.persistenceOutcome,
      boundaryAnalysis: fallbackBoundaryAnalysis,
      persistenceGate: fallbackAutoSaveGate,
    };
  };

  // Manual Re-Scan / Deep Enhance Exact Text Button Handler (Supports up to 10 pages sequentially)
  const handleDeepReScanExactText = async () => {
    if (previewImages.length === 0) {
      showToast('Please upload a PDF or Image first.');
      return;
    }
    setIsProcessing(true);
    setScanStepIndex(1);
    setOcrProgressPercent(15);
    try {
      const pageTexts: string[] = [];
      const tesseractPages: TesseractPageEvidence[] = [];
      const pagesToScan = Math.min(previewImages.length, DEFAULT_MAX_PDF_PAGES);
      for (let i = 0; i < pagesToScan; i++) {
        const pageEvidence = await recognizePageTextOptimal(
          previewImages[i],
          ocrLang,
          i + 1,
          (progress) => {
            const pct = Math.min(100, Math.max(15, Math.round(((i + progress) / pagesToScan) * 100)));
            setOcrProgressPercent((prev) => Math.max(prev, pct));
          }
        );
        tesseractPages.push(pageEvidence);
        if (pageEvidence.text) {
          pageTexts.push(
            pagesToScan > 1 ? `=== Page ${i + 1} ===\n${pageEvidence.text}` : pageEvidence.text
          );
        }
      }
      const combined = pageTexts.join('\n\n').trim();
      const rescanNotices: string[] = [];
      if (previewImages.length > pagesToScan) {
        rescanNotices.push(
          `Deep OCR re-scan covered pages 1–${pagesToScan} of ${previewImages.length} rendered pages (supported limit: ${DEFAULT_MAX_PDF_PAGES} pages).`
        );
      }
      if (combined) {
        setExtractedText(combined);
        const reparsed = parseFallbackBillFromRawText(combined, uploadedFileName || 'Document', {
          tesseractPages,
        });
        const existingEvidence = fieldEvidenceRef.current;
        if (!existingEvidence.shopName?.userEdited && reparsed.shopName) setShopName(reparsed.shopName);
        if (!existingEvidence.sellerGstin?.userEdited && reparsed.sellerGstin) setSellerGstin(reparsed.sellerGstin);
        if (!existingEvidence.invoiceNumber?.userEdited && reparsed.invoiceNumber) {
          setInvoiceNumber(reparsed.invoiceNumber);
        }
        if (!existingEvidence.billDate?.userEdited && reparsed.billDate) setBillDate(reparsed.billDate);
        if (reparsed.billItems.length > 0) {
          const protectedRescanItems = mergeReconstructedItemsWithManualEdits({
            incomingItems: reparsed.billItems,
            currentItems: billItemsRef.current,
            currentEvidence: existingEvidence,
            isSameDraftRescan: true,
          });
          setBillItems(protectedRescanItems);
        }
        applyFieldEvidenceState(
          mergeFieldEvidenceForEditor({
            incoming: reparsed.fieldEvidence,
            current: existingEvidence,
            isSameDraftRescan: true,
          })
        );
        if (rescanNotices.length > 0) setExtractionNotices(rescanNotices);
        showToast('Re-scanned document pages with local OCR (manually edited fields preserved).');
      } else {
        const emptyMsg = 'Deep re-scan found no readable text on these pages. Try a higher-contrast scan.';
        setExtractionNotices([...rescanNotices, emptyMsg]);
        showToast(emptyMsg);
      }
    } catch {
      const errMsg = 'Deep OCR re-scan failed. Please retry or check image clarity.';
      setExtractionNotices([errMsg]);
      showToast(errMsg);
    } finally {
      setIsProcessing(false);
      setOcrProgressPercent(100);
    }
  };

  // Process a single File (PDF up to 10 pages sequentially or Image) with High-DPI rendering & memory cleanup
  const processSingleFile = async (
    file: File,
    shouldAutoSave: boolean,
    onProgress?: (
      percent: number,
      stageLabel: string,
      snapshot?: MultipageProgressSnapshot
    ) => void
  ): Promise<{
    shopName: string;
    invoiceNumber: string;
    grandTotal: number;
    itemCount: number;
    completedWithWarnings?: boolean;
    completedPages?: number;
    failedPages?: number;
    persistedToMaster?: boolean;
    persistenceOutcome?: BatchPersistenceOutcome;
    boundaryAnalysis?: MultiInvoiceBoundaryAnalysisResult;
    persistenceGate?: Day6PersistenceGateResult;
  }> => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const isPdf = ext === 'pdf' || file.type === 'application/pdf';

    setUploadedFileName(file.name);
    setUploadedFileSize(`${(file.size / 1024).toFixed(1)} KB`);
    setUploadedFileType(isPdf ? 'PDF' : ext.toUpperCase());
    setExtractionNotices([]);
    setActivePageStates([]);
    setActiveBoundaryAnalysis(null);
    setInspectedBatchItem(null);
    setIsBoundaryBannerCollapsed(false);
    setPendingDuplicateSave(null);
    setActiveCurrentPageNumber(1);
    setActiveTotalPages(1);
    setActiveDocumentStatus('processing');
    setExtractedText('Reading high-resolution document text...');
    setScanStepIndex(0);
    setOcrProgressPercent(5);
    onProgress?.(
      5,
      isPdf
        ? 'Opening PDF & checking page count (max 10 pages per file)...'
        : 'Reading & enhancing invoice image...'
    );

    const handleSnapshotProgress = (snapshot: MultipageProgressSnapshot) => {
      setActivePageStates(snapshot.pageStates);
      setActiveCurrentPageNumber(snapshot.currentPageNumber);
      setActiveTotalPages(snapshot.totalPages);
      setActiveDocumentStatus(snapshot.documentStatus);
      setOcrProgressPercent((prev) => Math.max(prev, snapshot.overallPercent));
      if (snapshot.overallPercent < 30) {
        setScanStepIndex(0);
      } else if (snapshot.overallPercent < 85) {
        setScanStepIndex(1);
      } else if (snapshot.overallPercent < 100) {
        setScanStepIndex(2);
      } else {
        setScanStepIndex(3);
      }
      onProgress?.(snapshot.overallPercent, snapshot.stageLabel, snapshot);
    };

    if (isPdf) {
      const arrayBuffer = await file.arrayBuffer();
      const uint8Data = new Uint8Array(arrayBuffer);
      const loadingTask = pdfjsLib.getDocument({ data: uint8Data });
      let pdf: pdfjsLib.PDFDocumentProxy | null = null;
      const previewThumbUrls: string[] = [];
      const pageQrEvidenceMap = new Map<number, PageQrEvidence>();

      try {
        pdf = await loadingTask.promise;
        setActiveTotalPages(pdf.numPages);

        const multipageResult = await processMultipagePdfDocument(
          {
            getPageCount: () => pdf!.numPages,
            extractEmbeddedPage: async (pageNum: number) => {
              const page = await pdf!.getPage(pageNum);
              try {
                const baseViewport = page.getViewport({ scale: 1.0 });
                const textContent = await page.getTextContent();
                const pageEvidence = extractStructuredPdfPageEvidence({
                  pageNumber: pageNum,
                  pageWidth: baseViewport.width,
                  pageHeight: baseViewport.height,
                  items: textContent.items as any[],
                });
                // Capture a lightweight 1.0x preview thumbnail for the left-column viewer.
                // Guaranteed canvas cleanup runs in `finally` even if rendering throws.
                // Avoid duplicate QR decoding: only decode QR at 1.0x when embedded text is sufficient
                // (scanned pages immediately render at 2.0x and run QR decode once at higher clarity).
                const embeddedTextSufficient = isEmbeddedPageTextSufficient(pageEvidence.formattedText);
                const previewCanvas = document.createElement('canvas');
                await withGuaranteedCanvasCleanup(previewCanvas, async (cv) => {
                  cv.width = baseViewport.width;
                  cv.height = baseViewport.height;
                  const pCtx = cv.getContext('2d', { willReadFrequently: true });
                  if (pCtx) {
                    pCtx.fillStyle = '#ffffff';
                    pCtx.fillRect(0, 0, cv.width, cv.height);
                    await page.render({
                      canvasContext: pCtx,
                      viewport: baseViewport,
                      canvas: cv,
                    } as any).promise;
                    if (shouldRunPreviewQrDecode(embeddedTextSufficient)) {
                      const qrResult = decodeQrCodesFromCanvas(cv, { pageNumber: pageNum });
                      if (qrResult.candidates.length > 0) {
                        pageQrEvidenceMap.set(pageNum, qrResult);
                      }
                    }
                    previewThumbUrls[pageNum - 1] = cv.toDataURL('image/jpeg', 0.72);
                  }
                });
                return {
                  pageEvidence,
                  formattedText: pageEvidence.formattedText,
                };
              } finally {
                page.cleanup();
              }
            },
            renderPageToImage: async (pageNum: number) => {
              const page = await pdf!.getPage(pageNum);
              let canvas: HTMLCanvasElement | null = document.createElement('canvas');
              try {
                const viewport = page.getViewport({ scale: 2.0 });
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                let enhancedPageUrl = '';
                if (ctx) {
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                  await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
                  // Single-pass 2.0x QR decode for scanned pages (skipped if an IRP QR was already decoded)
                  const existingQr = pageQrEvidenceMap.get(pageNum);
                  if (shouldRunHiResQrDecode(existingQr)) {
                    const hiResQr = decodeQrCodesFromCanvas(canvas, { pageNumber: pageNum });
                    if (
                      hiResQr.irpCandidates.length > (existingQr?.irpCandidates.length ?? 0) ||
                      hiResQr.candidates.length > (existingQr?.candidates.length ?? 0)
                    ) {
                      pageQrEvidenceMap.set(pageNum, hiResQr);
                    }
                  }
                  const rawPageUrl = canvas.toDataURL('image/jpeg', 0.9);
                  enhancedPageUrl = await enhanceImageForSharpOcr(rawPageUrl);
                  if (!previewThumbUrls[pageNum - 1]) {
                    previewThumbUrls[pageNum - 1] = enhancedPageUrl;
                  }
                }
                return {
                  imageDataUrl: enhancedPageUrl,
                  release: () => {
                    enhancedPageUrl = '';
                    if (canvas) {
                      canvas.width = 0;
                      canvas.height = 0;
                      canvas = null;
                    }
                  },
                };
              } finally {
                if (canvas) {
                  canvas.width = 0;
                  canvas.height = 0;
                }
                page.cleanup();
              }
            },
          },
          {
            fileName: file.name,
            maxPages: DEFAULT_MAX_PDF_PAGES,
            ocrLang,
            perPageTimeoutMs: PER_PAGE_REQUEST_TIMEOUT_MS,
            maxRestPayloadBytes: MAX_REST_PAYLOAD_BYTES,
            callCloudOcrForPage: callSinglePageCloudOcr,
            runLocalTesseractForPage: async ({ pageNumber, imageDataUrl, ocrLang: lang, onProgress: onTessProg }) =>
              recognizePageTextOptimal(imageDataUrl, lang, pageNumber, onTessProg),
            onProgress: handleSnapshotProgress,
          }
        );

        const validPreviews = previewThumbUrls.filter(Boolean);
        if (validPreviews.length > 0) {
          setPreviewImages(validPreviews);
          setActivePageIndex(0);
        }

        if (multipageResult.combinedRawText) {
          setExtractedText(multipageResult.combinedRawText);
        }

        return await finalizeMultipageDocumentToEditor({
          fileName: file.name,
          fileType: 'PDF',
          multipageResult,
          shouldAutoSave,
          pageQrEvidenceMap,
          onProgress: handleSnapshotProgress,
        });
      } catch (err: unknown) {
        if (err instanceof PdfPageLimitExceededError) {
          setExtractionNotices([err.message]);
          setExtractedText(err.message);
          setActiveDocumentStatus('failed');
          setScanStepIndex(3);
          setOcrProgressPercent(100);
          showToast(err.message);
        }
        throw err;
      } finally {
        try {
          if (pdf) {
            await pdf.cleanup();
            if (typeof (pdf as any).destroy === 'function') {
              await (pdf as any).destroy();
            }
          }
          await loadingTask.destroy();
        } catch {
          // ignore cleanup warnings
        }
      }
    } else {
      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });

      if (!isValidRasterImageDataUrl(rawDataUrl)) {
        const invalidImgMsg = `File "${file.name}" does not contain a valid JPEG, PNG, WebP, or BMP image payload.`;
        setExtractionNotices([invalidImgMsg]);
        setExtractedText(invalidImgMsg);
        setActiveDocumentStatus('failed');
        setScanStepIndex(3);
        setOcrProgressPercent(100);
        showToast(invalidImgMsg);
        throw new Error(invalidImgMsg);
      }

      let enhancedDataUrl = await enhanceImageForSharpOcr(rawDataUrl);
      setPreviewImages([enhancedDataUrl]);
      setActivePageIndex(0);

      // Day 6: Bounded QR decode on single image upload (temporary canvas released immediately)
      const singleImageQrMap = new Map<number, PageQrEvidence>();
      const singleQr = await decodeQrCodesFromDataUrl(rawDataUrl, { pageNumber: 1 });
      if (singleQr.candidates.length > 0) {
        singleImageQrMap.set(1, singleQr);
      }

      const singleImageResult = await processMultipagePdfDocument(
        {
          getPageCount: () => 1,
          extractEmbeddedPage: async () => ({
            pageEvidence: {
              pageNumber: 1,
              pageWidth: 0,
              pageHeight: 0,
              coordinateSystem: 'pdf_points_bottom_left',
              tokens: [],
              lines: [],
              formattedText: '',
            },
            formattedText: '',
          }),
          renderPageToImage: async () => ({
            imageDataUrl: enhancedDataUrl,
            release: () => {
              enhancedDataUrl = '';
            },
          }),
        },
        {
          fileName: file.name,
          maxPages: DEFAULT_MAX_PDF_PAGES,
          ocrLang,
          perPageTimeoutMs: PER_PAGE_REQUEST_TIMEOUT_MS,
          maxRestPayloadBytes: MAX_REST_PAYLOAD_BYTES,
          callCloudOcrForPage: callSinglePageCloudOcr,
          runLocalTesseractForPage: async ({ pageNumber, imageDataUrl, ocrLang: lang, onProgress: onTessProg }) =>
            recognizePageTextOptimal(imageDataUrl, lang, pageNumber, onTessProg),
          onProgress: handleSnapshotProgress,
        }
      );

      return await finalizeMultipageDocumentToEditor({
        fileName: file.name,
        fileType: ext.toUpperCase(),
        multipageResult: singleImageResult,
        shouldAutoSave,
        pageQrEvidenceMap: singleImageQrMap,
        onProgress: handleSnapshotProgress,
      });
    }
  };

  // ---------------------------------------------------------------------------
  // Batch Invoice Upload Queue & Individual Per-File + Per-Page Progress Tracking
  // ---------------------------------------------------------------------------
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const [isBatchDragOver, setIsBatchDragOver] = useState<boolean>(false);
  const batchScanOverlay = useIdleScanOverlay(
    isProcessing || isBatchDragOver || batchQueue.length > 0,
    3800
  );
  const batchFileInputRef = useRef<HTMLInputElement | null>(null);

  const runBatchQueueItems = async (itemsToRun: BatchQueueItem[], totalInBatch: number) => {
    if (itemsToRun.length === 0) return;
    setIsProcessing(true);
    let completedCount = 0;
    let savedCount = 0;
    let blockedOrReviewCount = 0;

    try {
      for (let i = 0; i < itemsToRun.length; i++) {
        const item = itemsToRun[i];
        setBatchStatusText(
          totalInBatch > 1
            ? `Batch Scanning Invoice ${i + 1} of ${itemsToRun.length}: ${item.fileName}`
            : `Scanning Invoice: ${item.fileName}`
        );

        setBatchQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'processing',
                  progress: 5,
                  stageLabel: 'Initializing document scanner...',
                  errorMessage: undefined,
                }
              : q
          )
        );

        try {
          const shouldSave = totalInBatch > 1 ? true : autoAppendToMaster;
          const summary = await processSingleFile(
            item.file,
            shouldSave,
            (pct, stageLabel, snapshot) => {
              setBatchQueue((prev) =>
                prev.map((q) =>
                  q.id === item.id
                    ? {
                        ...q,
                        status: 'processing',
                        progress: Math.max(q.progress, pct),
                        stageLabel,
                        ...(snapshot
                          ? {
                              currentPageNumber: snapshot.currentPageNumber,
                              totalPages: snapshot.totalPages,
                              pageStates: snapshot.pageStates,
                            }
                          : {}),
                      }
                    : q
                )
              );
            }
          );

          const resolution = resolveBatchPersistenceOutcome({
            shouldAutoSave: shouldSave,
            persistedToMaster: Boolean(summary.persistedToMaster),
            completedPages: summary.completedPages ?? 1,
            failedPages: summary.failedPages ?? 0,
            completedWithWarnings: Boolean(summary.completedWithWarnings),
            boundaryAnalysis: summary.boundaryAnalysis ?? null,
          });

          completedCount++;
          if (resolution.savedToMaster) {
            savedCount++;
          }
          if (
            resolution.status === 'completed_with_warnings' ||
            resolution.persistenceOutcome === 'save_blocked' ||
            resolution.persistenceOutcome === 'manual_review_required' ||
            resolution.persistenceOutcome === 'partially_completed'
          ) {
            blockedOrReviewCount++;
          }

          setBatchQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: resolution.status,
                    progress: 100,
                    stageLabel: resolution.stageLabel,
                    persistenceOutcome: resolution.persistenceOutcome,
                    savedToMaster: resolution.savedToMaster,
                    boundaryAnalysis: summary.boundaryAnalysis,
                    reviewReasons: resolution.reviewReasons,
                    extractedSummary: summary,
                  }
                : q
            )
          );
        } catch (fileErr: any) {
          const errMsg = fileErr?.message || 'Failed to scan invoice';
          const failedResolution = resolveBatchPersistenceOutcome({
            shouldAutoSave: false,
            persistedToMaster: false,
            completedPages: 0,
            failedPages: 1,
            completedWithWarnings: true,
            errorMessage: errMsg,
          });
          setBatchQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: failedResolution.status,
                    persistenceOutcome: failedResolution.persistenceOutcome,
                    savedToMaster: false,
                    stageLabel: failedResolution.stageLabel,
                    reviewReasons: failedResolution.reviewReasons,
                    errorMessage: errMsg,
                  }
                : q
            )
          );
        }
      }

      const failedCount = itemsToRun.length - completedCount;
      if (itemsToRun.length > 1) {
        if (failedCount > 0 || blockedOrReviewCount > 0) {
          showToast(
            `Batch finished: ${savedCount} saved to Master Sheet, ${blockedOrReviewCount} requiring manual review/save-blocked, ${failedCount} failed.`
          );
        } else if (savedCount > 0) {
          showToast(
            `Batch complete: ${savedCount} of ${itemsToRun.length} invoices scanned & added to Master Sheet!`
          );
        } else if (completedCount > 0) {
          showToast(
            `Batch complete: ${completedCount} of ${itemsToRun.length} invoices scanned — manual review required before saving.`
          );
        }
      } else if (itemsToRun.length === 1) {
        if (completedCount === 1) {
          if (blockedOrReviewCount > 0 && savedCount === 0) {
            showToast(
              `Scanned "${itemsToRun[0].fileName}" — manual review required before saving (see Review Notice below).`
            );
          } else if (blockedOrReviewCount > 0) {
            showToast(
              `Scanned "${itemsToRun[0].fileName}" with review warnings — check Extraction Notice below.`
            );
          } else {
            showToast(
              savedCount > 0
                ? `Scanned "${itemsToRun[0].fileName}" & added 1 row to Master Sheet!`
                : `Scanned "${itemsToRun[0].fileName}" — review details below.`
            );
          }
        } else {
          showToast(`Extraction failed for "${itemsToRun[0].fileName}" — see notice below or retry.`);
        }
      }
    } finally {
      setIsProcessing(false);
      setBatchStatusText('');
    }
  };

  const enqueueAndProcessFiles = async (files: File[]) => {
    if (!files || files.length === 0) return;

    const allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
    const validFiles: File[] = [];

    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!allowedExts.includes(ext)) {
        showToast(`Skipped "${file.name}" — supported formats: PDF, JPG, JPEG, PNG, WEBP.`);
        continue;
      }
      if (file.size > 20 * 1024 * 1024) {
        showToast(`Skipped "${file.name}" — exceeds 20 MB limit.`);
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    const newQueueItems: BatchQueueItem[] = validFiles.map((file, idx) => {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      return {
        id: `batch-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        fileName: file.name,
        fileSize:
          file.size >= 1024 * 1024
            ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
            : `${Math.max(1, Math.round(file.size / 1024))} KB`,
        fileType: ext === 'pdf' ? 'PDF' : ext.toUpperCase(),
        status: 'queued',
        progress: 0,
        stageLabel: 'Waiting in queue...',
      };
    });

    setBatchQueue((prev) => [...newQueueItems, ...prev]);
    await runBatchQueueItems(newQueueItems, newQueueItems.length);
  };

  // Handle Single or Multiple File Upload
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    // Copy files to array and IMMEDIATELY reset input value so uploading a 2nd PDF works every time
    const files: File[] = Array.from(fileList);
    e.target.value = '';

    await enqueueAndProcessFiles(files);
  };

  const handleBatchDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsBatchDragOver(false);
    if (isProcessing) {
      showToast('A batch scan is currently in progress. Please wait for it to finish.');
      return;
    }
    const droppedFiles = Array.from(e.dataTransfer?.files || []);
    if (droppedFiles.length > 0) {
      await enqueueAndProcessFiles(droppedFiles);
    }
  };

  const handleRetryQueueItem = async (itemId: string) => {
    if (isProcessing) return;
    const target = batchQueue.find((q) => q.id === itemId);
    if (!target) return;
    await runBatchQueueItems([target], batchQueue.length);
  };

  const handleRetryAllFailedQueueItems = async () => {
    if (isProcessing) return;
    const failedItems = batchQueue.filter((q) => q.status === 'error' || q.status === 'queued');
    if (failedItems.length === 0) return;
    await runBatchQueueItems(failedItems, batchQueue.length);
  };

  const handleRemoveQueueItem = (itemId: string) => {
    setBatchQueue((prev) => prev.filter((q) => q.id !== itemId));
    setInspectedBatchItem((prev) => (prev?.itemId === itemId ? null : prev));
  };

  const handleClearCompletedQueueItems = () => {
    setBatchQueue((prev) =>
      prev.filter((q) => q.status !== 'completed' && q.status !== 'completed_with_warnings')
    );
    setInspectedBatchItem(null);
  };

  const handleClearAllQueueItems = () => {
    if (isProcessing) return;
    setBatchQueue([]);
    setInspectedBatchItem(null);
  };

  const handleLoadSampleBatchQueue = async () => {
    if (isProcessing) return;
    try {
      const specsToLoad = SAMPLE_TEST_FILES.slice(0, 3);
      const generatedFiles: File[] = [];
      for (const spec of specsToLoad) {
        const f = await generateSampleTestFile(spec);
        generatedFiles.push(f);
      }
      await enqueueAndProcessFiles(generatedFiles);
    } catch (err: any) {
      showToast(`Could not load demo batch: ${err?.message || 'Error'}`);
    }
  };

  const [showSampleKit, setShowSampleKit] = useState<boolean>(false);

  const handleDownloadSample = async (spec: SampleTestFileSpec) => {
    try {
      await downloadSampleTestFile(spec);
      showToast(`Downloaded "${spec.fileName}" — now you can upload it anytime!`);
    } catch (err: any) {
      showToast(`Could not download sample: ${err?.message || 'Error'}`);
    }
  };

  const handleDownloadAllSamples = async () => {
    try {
      showToast('Generating & downloading all 5 Demo PDFs & Images...');
      for (const spec of SAMPLE_TEST_FILES) {
        await downloadSampleTestFile(spec);
        await new Promise((r) => setTimeout(r, 250));
      }
      showToast('All 5 Demo PDF & Image bills downloaded to your computer!');
    } catch (err: any) {
      showToast(`Error downloading samples: ${err?.message || 'Error'}`);
    }
  };

  const handleDirectTestSample = async (spec: SampleTestFileSpec) => {
    if (isProcessing) return;
    setOcrLang(spec.language);
    if (spec.recommendedMode !== userMode) {
      handleSwitchUserMode(spec.recommendedMode);
    }
    setIsProcessing(true);
    setBatchStatusText(`Loading Test File: ${spec.fileName}`);
    try {
      const file = await generateSampleTestFile(spec);
      const summary = await processSingleFile(file, autoAppendToMaster);
      if (summary.persistedToMaster) {
        showToast(`Scanned "${spec.fileName}" (${spec.badge}) & added to Master Sheet!`);
      } else if (
        summary.persistenceOutcome === 'save_blocked' ||
        summary.persistenceOutcome === 'manual_review_required' ||
        summary.persistenceOutcome === 'partially_completed'
      ) {
        showToast(`Scanned "${spec.fileName}" — Manual review required before saving.`);
      } else {
        showToast(`Scanned "${spec.fileName}" (${spec.badge}) — Ready in editor.`);
      }
    } catch (err: any) {
      showToast(`Error scanning test file: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsProcessing(false);
      setBatchStatusText('');
    }
  };

  // Import Existing Excel (.xlsx / .csv) to Append New Bills into Same Sheet
  const handleImportExistingExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' });

      if (rows.length === 0) {
        showToast('The selected Excel sheet is empty.');
        return;
      }

      const importedBills: NoSQLBillRecord[] = [];
      rows.forEach((row, idx) => {
        const firstVals = Object.values(row).map((v) => String(v).toLowerCase());
        if (firstVals.some((v) => v === 'grand total' || v === 'total' || v.startsWith('total ('))) {
          return;
        }

        let fileNameVal = file.name;
        let billDateVal = new Date().toISOString().slice(0, 10);
        let invVal = `IMP-${idx + 1}`;
        let sellerVal = 'Imported Bill';
        let sellerGstinVal = '';
        let totalVal = 0;
        const parsedProducts: NoSQLBillItem[] = [];

        for (const [rawHeader, cellVal] of Object.entries(row)) {
          const h = rawHeader.trim().toLowerCase();
          const strVal = String(cellVal ?? '').trim();
          const numVal = parseFloat(strVal.replace(/[,₹Rs\s]/g, '')) || 0;

          if (h.includes('file name') || h.includes('bill / file')) fileNameVal = strVal || fileNameVal;
          else if (h.includes('date')) billDateVal = strVal || billDateVal;
          else if (h.includes('invoice') || h.includes('bill no') || h.includes('bill / invoice')) invVal = strVal || invVal;
          else if (h.includes('gstin')) sellerGstinVal = strVal;
          else if (h.includes('shop') || h.includes('seller') || h.includes('party')) sellerVal = strVal || sellerVal;
          else if (h.includes('total cost') || h.includes('grand total') || h === 'total') totalVal = numVal;
          else if (h.startsWith('product ') && strVal) {
            parsedProducts.push({
              id: `imp-prod-${idx}-${parsedProducts.length}`,
              itemName: strVal,
              hsnSac: '',
              quantity: 1,
              unit: 'PCS',
              unitPrice: 0,
              discount: 0,
              taxableValue: 0,
              gstRate: 0,
              cgstAmount: 0,
              sgstAmount: 0,
              igstAmount: 0,
              lineTotal: 0,
              extraColumns: {},
            });
          }
        }

        importedBills.push(
          buildImportedExcelBillRecord({
            id: `XLSX-${Date.now()}-${idx}`,
            clientId: activeClientId,
            fileName: fileNameVal,
            shopName: sellerVal,
            sellerGstin: sellerGstinVal,
            invoiceNumber: invVal,
            billDate: billDateVal,
            totalVal,
            items: parsedProducts,
            rawRow: row,
            createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          })
        );
      });

      setSavedBills((prev) => [...importedBills, ...prev]);
      if (currentUser) {
        importedBills.forEach((b) => {
          saveBillToUserAccount(currentUser.uid, b);
        });
      }
      markBillsAsRecentlyAdded(importedBills.map((b) => b.id));
      showToast(`Imported ${importedBills.length} bills from "${file.name}" into Master Sheet!`);
      setActiveTab('master_sheet');
    } catch (err: any) {
      showToast(`Failed to import Excel file: ${err?.message || 'Invalid format'}`);
    }
  };

  // Calculations for Active Bill Editor (decimal-safe, never silently overwriting printed totals)
  const calculatedSubtotal = useMemo(
    () => decSum(billItems.map((item) => Number(item.taxableValue) || 0)),
    [billItems]
  );

  const lineCessTotal = useMemo(
    () => decSum(billItems.map((item) => Number(item.cessAmount) || 0)),
    [billItems]
  );

  const calculatedGrandTotal = useMemo(() => {
    const rawTax = Number(taxAmount || 0);
    const gstPartsWithoutCess = decSum([cgstAmount, sgstAmount, igstAmount]);
    const gstPartsWithCess = decSum([cgstAmount, sgstAmount, igstAmount, lineCessTotal]);
    const cessToAdd =
      lineCessTotal !== 0 &&
      Math.abs(decSub(gstPartsWithCess, rawTax)) > 0.01 &&
      (rawTax === 0 || Math.abs(decSub(gstPartsWithoutCess, rawTax)) <= 0.02)
        ? lineCessTotal
        : 0;
    const rawDisc = Number(discountAmount || 0);
    const lineDiscSum = decSum(billItems.map((item) => Number(item.discount) || 0));
    // Only subtract header discountAmount at grandTotal if it is an after-tax/invoice-level discount not already deducted in line taxableValue
    const discToSubtract =
      rawDisc !== 0 &&
      (detectedDiscountBasis === 'after_tax' ||
        (detectedDiscountBasis === 'invoice_level' && Math.abs(decSub(lineDiscSum, rawDisc)) > 0.02) ||
        billItems.length === 0)
        ? rawDisc
        : 0;
    return decSub(
      decSum([
        calculatedSubtotal,
        rawTax,
        cessToAdd,
        typeof otherCharges === 'number' && Number.isFinite(otherCharges) ? otherCharges : 0,
        typeof roundOff === 'number' && Number.isFinite(roundOff) ? roundOff : 0,
      ]),
      discToSubtract
    );
  }, [
    calculatedSubtotal,
    cgstAmount,
    sgstAmount,
    igstAmount,
    taxAmount,
    lineCessTotal,
    otherCharges,
    roundOff,
    discountAmount,
    billItems,
    detectedDiscountBasis,
  ]);

  const effectiveSaveSubtotal = extractedSubtotal !== null ? extractedSubtotal : calculatedSubtotal;
  const effectiveSaveGrandTotal = extractedGrandTotal !== null ? extractedGrandTotal : calculatedGrandTotal;

  // Day 6: Live QR/OCR re-evaluation for single-invoice edits (never clears multi-invoice/same-page/ambiguous blocks)
  const liveBoundaryAnalysis = useMemo(
    () =>
      reevaluateBoundaryAnalysisWithEditorFields(activeBoundaryAnalysis, {
        supplierGstin: sellerGstin.trim() || undefined,
        buyerGstin: buyerGstin.trim() || undefined,
        invoiceNumber: invoiceNumber.trim() || undefined,
        invoiceDate: billDate.trim() || undefined,
        documentType: voucherType.trim() || undefined,
        irn: irn.trim() || undefined,
        grandTotal: effectiveSaveGrandTotal > 0 ? effectiveSaveGrandTotal : undefined,
        hsnCodes: billItems.map((it) => it.hsnSac?.trim()).filter(Boolean) as string[],
      }),
    [
      activeBoundaryAnalysis,
      sellerGstin,
      buyerGstin,
      invoiceNumber,
      billDate,
      voucherType,
      irn,
      effectiveSaveGrandTotal,
      billItems,
    ]
  );

  // Central deterministic Day 6 persistence gate for active scanner draft
  const activePersistenceGate = useMemo(
    () => evaluateDay6PersistenceGate(liveBoundaryAnalysis, { action: 'manual_save' }),
    [liveBoundaryAnalysis]
  );

  // Update Line Item in Editor (decimal-safe, IGST/CGST+SGST aware, tracks manualEditedFields)
  const handleUpdateItem = (id: string, field: keyof NoSQLBillItem, rawVal: string) => {
    const itemIdx = billItems.findIndex((it) => it.id === id);
    if (itemIdx >= 0) {
      const prevItem = billItems[itemIdx];
      markManualFieldChange(
        `items[${itemIdx}]`,
        `${prevItem.itemName} (Qty ${prevItem.quantity}, Rate ${prevItem.unitPrice})`,
        `${field === 'itemName' ? rawVal : prevItem.itemName} (${String(field)}=${rawVal})`
      );
    }
    const sellerCode = sellerGstin.trim().slice(0, 2);
    const buyerCode = buyerGstin.trim().slice(0, 2);
    const headerInterState = Boolean(
      sellerCode && buyerCode && /^\d{2}$/.test(sellerCode) && /^\d{2}$/.test(buyerCode) && sellerCode !== buyerCode
    );

    setBillItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const updated: NoSQLBillItem = {
          ...item,
          manualEditedFields: Array.from(new Set([...(item.manualEditedFields || []), String(field)])),
        };
        if (field === 'itemName' || field === 'hsnSac' || field === 'unit') {
          (updated as any)[field] = rawVal;
        } else {
          const parsedNum = parseFloat(rawVal);
          const num = Number.isFinite(parsedNum) ? parsedNum : 0;
          (updated as any)[field] = num;

          const rowInterState =
            headerInterState ||
            (Math.abs(updated.igstAmount) > 0 && updated.cgstAmount === 0 && updated.sgstAmount === 0);

          if (
            field === 'quantity' ||
            field === 'unitPrice' ||
            field === 'discount' ||
            field === 'discountPercent' ||
            field === 'cessAmount'
          ) {
            const gross = decMul(updated.quantity, updated.unitPrice);
            updated.grossAmount = gross;
            if (field === 'discountPercent') {
              updated.discount = decPct(gross, num);
            }
            updated.taxableValue = decSub(gross, updated.discount || 0);
            if (updated.gstRate > 0) {
              const gstTotal = decPct(updated.taxableValue, updated.gstRate);
              if (rowInterState) {
                updated.igstAmount = gstTotal;
                updated.cgstAmount = 0;
                updated.sgstAmount = 0;
              } else {
                const half = roundDecimal(gstTotal / 2, 2);
                updated.cgstAmount = half;
                updated.sgstAmount = decSub(gstTotal, half);
                updated.igstAmount = 0;
              }
            }
            updated.lineTotal = decSum([
              updated.taxableValue,
              updated.cgstAmount,
              updated.sgstAmount,
              updated.igstAmount,
              updated.cessAmount || 0,
            ]);
          } else if (field === 'gstRate') {
            const gstTotal = decPct(updated.taxableValue, num);
            if (rowInterState) {
              updated.igstAmount = gstTotal;
              updated.cgstAmount = 0;
              updated.sgstAmount = 0;
            } else {
              const half = roundDecimal(gstTotal / 2, 2);
              updated.cgstAmount = half;
              updated.sgstAmount = decSub(gstTotal, half);
              updated.igstAmount = 0;
            }
            updated.lineTotal = decSum([
              updated.taxableValue,
              updated.cgstAmount,
              updated.sgstAmount,
              updated.igstAmount,
              updated.cessAmount || 0,
            ]);
          }
        }
        return updated;
      })
    );
  };

  const handleUpdateItemExtraColumn = (itemId: string, colName: string, value: string) => {
    setBillItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        return {
          ...it,
          extraColumns: {
            ...(it.extraColumns || {}),
            [colName]: value,
          },
        };
      })
    );
  };

  const handleAddDynamicItemColumn = () => {
    const clean = newItemColumnName.trim();
    if (!clean) return;
    setBillItems((prev) =>
      prev.map((it) => ({
        ...it,
        extraColumns: {
          ...(it.extraColumns || {}),
          [clean]: it.extraColumns?.[clean] || '',
        },
      }))
    );
    const colKey = `itm:${clean}`;
    setSelectedColumnKeys((prev) => (prev.includes(colKey) ? prev : [...prev, colKey]));
    setNewItemColumnName('');
    showToast(`Added custom column "${clean}"!`);
  };

  const handleAddDynamicHeaderField = () => {
    const k = newHeaderFieldKey.trim();
    if (!k) return;
    setExtraHeaderFields((prev) => ({ ...prev, [k]: newHeaderFieldVal.trim() }));
    const colKey = `hdr:${k}`;
    setSelectedColumnKeys((prev) => (prev.includes(colKey) ? prev : [...prev, colKey]));
    setNewHeaderFieldKey('');
    setNewHeaderFieldVal('');
    showToast(`Added custom bill field "${k}"!`);
  };

  const handleAddItemRow = () => {
    const defaultExtras: Record<string, string> = {};
    activeDynamicItemColumnNames.forEach((c) => {
      defaultExtras[c] = '';
    });
    setBillItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        itemName: 'New Product / Item',
        hsnSac: '',
        quantity: 1,
        unit: 'PCS',
        unitPrice: 0,
        discount: 0,
        taxableValue: 0,
        gstRate: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        lineTotal: 0,
        extraColumns: defaultExtras,
      },
    ]);
  };

  const handleRemoveItem = (id: string) => {
    setBillItems((prev) => prev.filter((item) => item.id !== id));
  };

  // Manual Save / Append Current Bill to Master Sheet
  const handleSaveCurrentToMasterSheet = () => {
    if (!uploadedFileName && !extractedText.trim() && billItems.length === 0) {
      showToast('Please upload a document or enter bill details first.');
      return;
    }

    // Central Day 6 release gate: block saving multi-invoice, QR mismatch, same-page multi-invoice, or ambiguous drafts
    const manualSaveGate = evaluateDay6PersistenceGate(liveBoundaryAnalysis, {
      action: 'manual_save',
    });
    if (manualSaveGate.blocked) {
      setPendingDuplicateSave(null);
      setIsBoundaryBannerCollapsed(false);
      showToast(manualSaveGate.userFacingMessage);
      return;
    }

    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const resolvedShopName = shopName.trim() || 'Shop / Vendor';
    const resolvedInvoiceNumber = invoiceNumber.trim() || `INV-${Date.now().toString().slice(-5)}`;

    const reviewRouting = evaluateBillSaveReviewRouting({
      rawConfidence: confidenceScore,
      auditStatus: currentBillAudit.status,
      firmRole: currentFirmRole,
      boundaryRequiresManualReview: Boolean(liveBoundaryAnalysis?.requiresManualReview),
    });
    const autoNeedsReview = reviewRouting.autoNeedsReview;
    const initialApproval: BillApprovalStatus = reviewRouting.initialApproval;

    const preservedRawSnapshot = cloneImmutableRawOcrSnapshot(rawOcrSnapshotRef.current);
    const newBill: NoSQLBillRecord = {
      id: `BILL-${Date.now()}`,
      clientId: activeClientId,
      fileName: uploadedFileName || 'Manual_Bill.pdf',
      shopName: resolvedShopName,
      sellerGstin: sellerGstin.trim(),
      buyerName: buyerName.trim(),
      buyerGstin: buyerGstin.trim(),
      invoiceNumber: resolvedInvoiceNumber,
      billDate: billDate || new Date().toISOString().slice(0, 10),
      placeOfSupply: placeOfSupply.trim(),
      voucherType,
      paymentMode,
      subtotal: effectiveSaveSubtotal,
      cgstAmount,
      sgstAmount,
      igstAmount,
      taxAmount,
      discountAmount,
      grandTotal: effectiveSaveGrandTotal,
      confidence: reviewRouting.normalizedConfidence,
      rawText: extractedText,
      createdAt: nowStr,
      extraHeaderFields,
      items: billItems,
      approvalStatus: initialApproval,
      needsReview: autoNeedsReview,
      auditTrail: [
        {
          action: 'Uploaded',
          byEmail: currentUser?.email || 'Local Workspace User',
          byRole: currentFirmRole,
          timestamp: nowStr,
          note: `Saved from Scanner Editor (${initialApproval})`,
        },
      ],
      ...editorStateToBillExtendedFields(currentExtendedEditorState),
      ...(Object.keys(fieldEvidence).length > 0 ? { fieldEvidence } : {}),
      ...(preservedRawSnapshot ? { rawOcrSnapshot: preservedRawSnapshot } : {}),
    };

    // Check savedBills collection for any existing bill with the same invoiceNumber and shopName
    const normalizedInv = resolvedInvoiceNumber.trim().toLowerCase();
    const normalizedShop = resolvedShopName.trim().toLowerCase();
    const matchingBills = filterBillsByClientWorkspace(savedBills, activeClientId).filter(
      (b) =>
        b.invoiceNumber.trim().toLowerCase() === normalizedInv &&
        b.shopName.trim().toLowerCase() === normalizedShop
    );

    if (matchingBills.length > 0) {
      setPendingDuplicateSave({
        newBill,
        existingBill: matchingBills[0],
        matchCount: matchingBills.length,
      });
      showToast(
        `Duplicate Detected: Invoice "${resolvedInvoiceNumber}" for "${resolvedShopName}" already exists.`
      );
      return;
    }

    setPendingDuplicateSave(null);
    setActiveAutoSavedBillId(newBill.id);
    savedBillsRef.current = [newBill, ...savedBillsRef.current];
    setSavedBills((prev) => [newBill, ...prev]);
    if (currentUser) {
      saveBillToUserAccount(currentUser.uid, newBill, activeClientId);
    }
    markBillsAsRecentlyAdded([newBill.id]);
    showToast(`Added "${newBill.shopName}" (₹${newBill.grandTotal.toFixed(2)}) as 1 Row in Master Sheet!`);
  };

  const handleMergePendingIntoExistingBill = () => {
    if (!pendingDuplicateSave) return;
    const mergeGate = evaluateDay6PersistenceGate(liveBoundaryAnalysis, { action: 'manual_save' });
    if (mergeGate.blocked) {
      setPendingDuplicateSave(null);
      setIsBoundaryBannerCollapsed(false);
      showToast(mergeGate.userFacingMessage);
      return;
    }
    const { newBill, existingBill } = pendingDuplicateSave;

    const mergedItems: NoSQLBillItem[] = [
      ...existingBill.items,
      ...newBill.items.map((it, idx) => ({
        ...it,
        id: `${it.id}-merged-${Date.now()}-${idx}`,
      })),
    ];

    const mergedExtraHeaders: Record<string, string> = {
      ...(existingBill.extraHeaderFields || {}),
      ...(newBill.extraHeaderFields || {}),
    };

    const mergedSubtotal = decAdd(existingBill.subtotal, newBill.subtotal);
    const mergedCgst = decAdd(existingBill.cgstAmount, newBill.cgstAmount);
    const mergedSgst = decAdd(existingBill.sgstAmount, newBill.sgstAmount);
    const mergedIgst = decAdd(existingBill.igstAmount, newBill.igstAmount);
    const mergedTax = decAdd(existingBill.taxAmount, newBill.taxAmount);
    const mergedDiscount = decAdd(existingBill.discountAmount, newBill.discountAmount);
    const mergedGrandTotal = decAdd(existingBill.grandTotal, newBill.grandTotal);
    const combinedRawText =
      newBill.rawText && newBill.rawText !== existingBill.rawText
        ? [existingBill.rawText, newBill.rawText].filter(Boolean).join('\n\n--- MERGED BILL ---\n\n')
        : existingBill.rawText;

    const { rawOcrSnapshot: _discardExistingSnapshot, ...existingBillWithoutSnapshot } = existingBill;
    const preservedExistingSnapshot = preserveRawOcrSnapshot(existingBill.rawOcrSnapshot);
    const mergedRecord: NoSQLBillRecord = {
      ...existingBillWithoutSnapshot,
      sellerGstin: newBill.sellerGstin || existingBill.sellerGstin,
      buyerName: newBill.buyerName || existingBill.buyerName,
      buyerGstin: newBill.buyerGstin || existingBill.buyerGstin,
      placeOfSupply: newBill.placeOfSupply || existingBill.placeOfSupply,
      subtotal: mergedSubtotal,
      cgstAmount: mergedCgst,
      sgstAmount: mergedSgst,
      igstAmount: mergedIgst,
      taxAmount: mergedTax,
      discountAmount: mergedDiscount,
      grandTotal: mergedGrandTotal,
      rawText: combinedRawText,
      extraHeaderFields: mergedExtraHeaders,
      items: mergedItems,
      ...mergeBillExtendedFieldsForDuplicate(existingBill, newBill),
      ...(() => {
        const mergedEv = mergeBillFieldEvidenceForDuplicate(
          existingBill.fieldEvidence,
          newBill.fieldEvidence,
          existingBill.items.length
        );
        return mergedEv && Object.keys(mergedEv).length > 0 ? { fieldEvidence: mergedEv } : {};
      })(),
      ...(preservedExistingSnapshot ? { rawOcrSnapshot: preservedExistingSnapshot } : {}),
    };

    savedBillsRef.current = savedBillsRef.current.map((b) => (b.id === existingBill.id ? mergedRecord : b));
    setSavedBills((prev) => prev.map((b) => (b.id === existingBill.id ? mergedRecord : b)));
    setActiveAutoSavedBillId(existingBill.id);
    if (currentUser) {
      saveBillToUserAccount(currentUser.uid, mergedRecord, activeClientId);
    }
    markBillsAsRecentlyAdded([existingBill.id]);
    setPendingDuplicateSave(null);
    showToast(
      `Merged ${newBill.items.length} item(s) into Invoice "${existingBill.invoiceNumber}" (New Total: ₹${mergedGrandTotal.toFixed(2)})!`
    );
  };

  const handleReplaceExistingBillWithPending = () => {
    if (!pendingDuplicateSave) return;
    const replaceGate = evaluateDay6PersistenceGate(liveBoundaryAnalysis, { action: 'manual_save' });
    if (replaceGate.blocked) {
      setPendingDuplicateSave(null);
      setIsBoundaryBannerCollapsed(false);
      showToast(replaceGate.userFacingMessage);
      return;
    }
    const { newBill, existingBill } = pendingDuplicateSave;
    const { rawOcrSnapshot: _discardIncomingSnapshot, ...newBillWithoutSnapshot } = newBill;
    const preservedExistingSnapshot = preserveRawOcrSnapshot(existingBill.rawOcrSnapshot);
    const updatedRecord: NoSQLBillRecord = {
      ...newBillWithoutSnapshot,
      id: existingBill.id,
      createdAt: existingBill.createdAt,
      ...(preservedExistingSnapshot ? { rawOcrSnapshot: preservedExistingSnapshot } : {}),
    };
    savedBillsRef.current = savedBillsRef.current.map((b) => (b.id === existingBill.id ? updatedRecord : b));
    setSavedBills((prev) => prev.map((b) => (b.id === existingBill.id ? updatedRecord : b)));
    setActiveAutoSavedBillId(existingBill.id);
    if (currentUser) {
      saveBillToUserAccount(currentUser.uid, updatedRecord, activeClientId);
    }
    markBillsAsRecentlyAdded([existingBill.id]);
    setPendingDuplicateSave(null);
    showToast(
      `Overwrote existing Invoice "${existingBill.invoiceNumber}" for "${existingBill.shopName}" (₹${updatedRecord.grandTotal.toFixed(2)})!`
    );
  };

  const handleForceAddPendingDuplicate = () => {
    if (!pendingDuplicateSave) return;
    const forceGate = evaluateDay6PersistenceGate(liveBoundaryAnalysis, { action: 'manual_save' });
    if (forceGate.blocked) {
      setPendingDuplicateSave(null);
      setIsBoundaryBannerCollapsed(false);
      showToast(forceGate.userFacingMessage);
      return;
    }
    const { newBill } = pendingDuplicateSave;
    savedBillsRef.current = [newBill, ...savedBillsRef.current];
    setSavedBills((prev) => [newBill, ...prev]);
    setActiveAutoSavedBillId(newBill.id);
    if (currentUser) {
      saveBillToUserAccount(currentUser.uid, newBill, activeClientId);
    }
    markBillsAsRecentlyAdded([newBill.id]);
    setPendingDuplicateSave(null);
    showToast(`Saved duplicate Invoice "${newBill.invoiceNumber}" as a new entry in Master Sheet!`);
  };

  // ---------------------------------------------------------------------------
  // Build Rows for Master Excel Sheet
  // Default 'bill_wise' = 1 Bill per Row!
  // If a bill has multiple products (e.g. Grocery Shopping), Product 1, Product 2... columns populate!
  // ---------------------------------------------------------------------------
  const activeSelectedColumnDefs = useMemo(
    () => allAvailableColumns.filter((c) => selectedColumnKeys.includes(c.key)),
    [allAvailableColumns, selectedColumnKeys]
  );

  const workspaceScopedBills = useMemo(
    () => filterBillsByClientWorkspace(savedBills, activeClientId),
    [savedBills, activeClientId]
  );

  const filteredBills = useMemo(() => {
    return savedBills.filter((b) => {
      // Strict client workspace scope filter in guest mode (legacy bills without clientId belong only to DEFAULT_CLIENT_ID)
      if (!currentUser && (b.clientId || DEFAULT_CLIENT_ID) !== activeClientId) {
        return false;
      }
      // Review Queue & Approval Status filter (Part 4 & Part 5.4)
      const status = b.approvalStatus || 'Approved';
      if (reviewQueueFilter === 'NEEDS_REVIEW' && !b.needsReview && status !== 'Pending Review') {
        return false;
      }
      if (reviewQueueFilter === 'PENDING_APPROVAL' && status !== 'Pending Review') {
        return false;
      }
      if (reviewQueueFilter === 'APPROVED' && status !== 'Approved') {
        return false;
      }
      if (reviewQueueFilter === 'REJECTED' && status !== 'Rejected') {
        return false;
      }

      const q = searchQuery.toLowerCase();
      const matchesQ =
        !q ||
        b.fileName?.toLowerCase().includes(q) ||
        b.shopName.toLowerCase().includes(q) ||
        b.invoiceNumber.toLowerCase().includes(q) ||
        b.sellerGstin.toLowerCase().includes(q) ||
        b.rawText.toLowerCase().includes(q) ||
        b.items.some((it) => it.itemName.toLowerCase().includes(q) || it.hsnSac.toLowerCase().includes(q));
      const matchesDate = !dateFilter || b.billDate.includes(dateFilter);
      return matchesQ && matchesDate;
    });
  }, [savedBills, searchQuery, dateFilter, currentUser, activeClientId, reviewQueueFilter]);

  const masterSheetRows = useMemo(() => {
    const rows: Array<{ id: string; billId: string; cells: Record<string, string | number> }> = [];

    if (masterSheetMode === 'bill_wise') {
      // 1 BILL = 1 SINGLE ROW!
      // Shows Which Bill (fileName), Bill Date, Invoice No, Shop Name, Total Cost,
      // AND if the bill has multiple products (like grocery shopping), fills Product 1, Product 2, Product 3... columns!
      filteredBills.forEach((bill) => {
        const cells: Record<string, string | number> = {};
        const totalQty = bill.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
        const combinedItems =
          bill.items.length > 0 ? bill.items.map((i) => i.itemName).join(', ') : bill.shopName || 'Bill Entry';
        const combinedHsn = Array.from(new Set(bill.items.map((i) => i.hsnSac).filter(Boolean))).join(', ');

        activeSelectedColumnDefs.forEach((col) => {
          if (col.key.startsWith('prod_')) {
            const prodIdx = parseInt(col.key.replace('prod_', ''), 10) - 1;
            // Only populate Product 1..N columns if this bill has multiple products (> 1), or if user selected it
            if (bill.items && bill.items[prodIdx]) {
              const it = bill.items[prodIdx];
              const priceStr = it.lineTotal ? ` — ₹${Number(it.lineTotal).toFixed(2)}` : '';
              const qtyStr = it.quantity && it.quantity !== 1 ? ` (${it.quantity} ${it.unit || 'x'})` : '';
              cells[col.key] = `${it.itemName}${qtyStr}${priceStr}`;
            } else {
              cells[col.key] = '-';
            }
          } else if (col.key.startsWith('hdr:')) {
            const rawK = col.key.slice(4);
            cells[col.key] = bill.extraHeaderFields?.[rawK] ?? '';
          } else if (col.key.startsWith('itm:')) {
            const rawK = col.key.slice(4);
            const vals = bill.items.map((i) => i.extraColumns?.[rawK]).filter(Boolean);
            cells[col.key] = vals.join(', ');
          } else if (col.key === 'fileName') {
            cells[col.key] = bill.fileName || 'Uploaded_Bill';
          } else if (col.key === 'itemName') {
            cells[col.key] = combinedItems;
          } else if (col.key === 'hsnSac') {
            cells[col.key] = combinedHsn;
          } else if (col.key === 'quantity') {
            cells[col.key] = totalQty;
          } else if (col.key === 'grossAmount') {
            cells[col.key] = decSum(
              bill.items.map((i) =>
                typeof i.grossAmount === 'number' ? i.grossAmount : decMul(i.quantity, i.unitPrice)
              )
            );
          } else if (col.key === 'discountPercent') {
            cells[col.key] = '';
          } else if (col.key === 'cessAmount') {
            cells[col.key] = decSum(bill.items.map((i) => i.cessAmount || 0));
          } else if (col.key === 'taxableValue') {
            cells[col.key] = bill.subtotal;
          } else if (col.key === 'grandTotal') {
            cells[col.key] = bill.grandTotal;
          } else if (col.key === 'cgstAmount') {
            cells[col.key] = bill.cgstAmount;
          } else if (col.key === 'sgstAmount') {
            cells[col.key] = bill.sgstAmount;
          } else if (col.key === 'igstAmount') {
            cells[col.key] = bill.igstAmount;
          } else if (col.key === 'taxAmount') {
            cells[col.key] = bill.taxAmount;
          } else if (col.key === 'isBillOfEntry') {
            cells[col.key] =
              typeof bill.isBillOfEntry === 'boolean' ? (bill.isBillOfEntry ? 'Yes' : 'No') : '';
          } else {
            cells[col.key] = (bill as any)[col.key] ?? '';
          }
        });
        rows.push({
          id: `${bill.id}_summary`,
          billId: bill.id,
          cells,
        });
      });
    } else {
      // Optional CA Item-Wise Breakdown (only when explicitly toggled by CA)
      filteredBills.forEach((bill) => {
        const itemsToUse =
          bill.items && bill.items.length > 0
            ? bill.items
            : [
                {
                  id: `${bill.id}-summary`,
                  itemName: bill.shopName || 'Bill Entry',
                  hsnSac: '',
                  quantity: 1,
                  unit: 'NOS',
                  unitPrice: bill.subtotal,
                  discount: bill.discountAmount,
                  taxableValue: bill.subtotal,
                  gstRate: 0,
                  cgstAmount: bill.cgstAmount,
                  sgstAmount: bill.sgstAmount,
                  igstAmount: bill.igstAmount,
                  lineTotal: bill.grandTotal,
                  extraColumns: {},
                },
              ];

        itemsToUse.forEach((item, idx) => {
          const cells: Record<string, string | number> = {};
          activeSelectedColumnDefs.forEach((col) => {
            if (col.key.startsWith('hdr:')) {
              const rawK = col.key.slice(4);
              cells[col.key] = bill.extraHeaderFields?.[rawK] ?? '';
            } else if (col.key.startsWith('itm:')) {
              const rawK = col.key.slice(4);
              cells[col.key] = item.extraColumns?.[rawK] ?? '';
            } else if (col.key === 'fileName') {
              cells[col.key] = bill.fileName || 'Uploaded_Bill';
            } else if (col.key === 'grandTotal') {
              cells[col.key] = item.lineTotal || bill.grandTotal;
            } else if (col.key === 'isBillOfEntry') {
              cells[col.key] =
                typeof bill.isBillOfEntry === 'boolean' ? (bill.isBillOfEntry ? 'Yes' : 'No') : '';
            } else if (col.category === 'HEADER') {
              cells[col.key] = (bill as any)[col.key] ?? '';
            } else {
              cells[col.key] = (item as any)[col.key] ?? '';
            }
          });
          rows.push({
            id: `${bill.id}_${item.id}_${idx}`,
            billId: bill.id,
            cells,
          });
        });
      });
    }

    return rows;
  }, [filteredBills, masterSheetMode, activeSelectedColumnDefs]);

  // Calculate Column Totals for Footer Row
  const columnTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    activeSelectedColumnDefs.forEach((col) => {
      if (col.isNumeric) {
        totals[col.key] = Number(
          masterSheetRows
            .reduce((sum, r) => sum + (parseFloat(String(r.cells[col.key] || 0)) || 0), 0)
            .toFixed(2)
        );
      }
    });
    return totals;
  }, [activeSelectedColumnDefs, masterSheetRows]);

  // ---------------------------------------------------------------------------
  // Windowed Virtual Rendering for Master Spreadsheet Table (1,000s of CA bills)
  // ---------------------------------------------------------------------------
  const MASTER_ROW_HEIGHT = 40;
  const MASTER_VIEWPORT_HEIGHT = 560;
  const MASTER_OVERSCAN = 10;
  const masterTableScrollRef = useRef<HTMLDivElement | null>(null);
  const masterScrollRafRef = useRef<number | null>(null);
  const [masterTableScrollTop, setMasterTableScrollTop] = useState<number>(0);
  const [masterViewportHeight, setMasterViewportHeight] = useState<number>(MASTER_VIEWPORT_HEIGHT);

  const recentlyAddedBillIdSet = useMemo(
    () => new Set(recentlyAddedBillIds),
    [recentlyAddedBillIds]
  );

  const handleMasterTableScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const nextScrollTop = e.currentTarget.scrollTop;
    const nextClientHeight = e.currentTarget.clientHeight;
    if (masterScrollRafRef.current !== null) {
      cancelAnimationFrame(masterScrollRafRef.current);
    }
    masterScrollRafRef.current = requestAnimationFrame(() => {
      setMasterTableScrollTop(nextScrollTop);
      if (nextClientHeight > 0 && nextClientHeight !== masterViewportHeight) {
        setMasterViewportHeight(nextClientHeight);
      }
      masterScrollRafRef.current = null;
    });
  };

  useEffect(() => {
    return () => {
      if (masterScrollRafRef.current !== null) {
        cancelAnimationFrame(masterScrollRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setMasterTableScrollTop(0);
    if (masterTableScrollRef.current) {
      masterTableScrollRef.current.scrollTop = 0;
    }
  }, [searchQuery, dateFilter, masterSheetMode]);

  useEffect(() => {
    const container = masterTableScrollRef.current;
    if (!container) return;
    const measureViewport = () => {
      if (container.clientHeight > 0) {
        setMasterViewportHeight(container.clientHeight);
      }
    };
    measureViewport();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measureViewport);
      observer.observe(container);
      return () => observer.disconnect();
    }
  }, [activeTab, masterSheetRows.length]);

  useEffect(() => {
    const maxScrollTop = Math.max(0, masterSheetRows.length * MASTER_ROW_HEIGHT - masterViewportHeight);
    if (masterTableScrollTop > maxScrollTop) {
      setMasterTableScrollTop(maxScrollTop);
    }
  }, [masterSheetRows.length, masterViewportHeight, masterTableScrollTop]);

  const virtualMasterWindow = useMemo(() => {
    const totalRows = masterSheetRows.length;
    if (totalRows === 0) {
      return {
        totalRows: 0,
        startIndex: 0,
        endIndex: 0,
        visibleRows: [] as typeof masterSheetRows,
        paddingTop: 0,
        paddingBottom: 0,
      };
    }
    const effectiveViewportHeight = masterViewportHeight > 0 ? masterViewportHeight : MASTER_VIEWPORT_HEIGHT;
    const rawStartIndex = Math.floor(masterTableScrollTop / MASTER_ROW_HEIGHT);
    const clampedStart = Math.min(rawStartIndex, Math.max(0, totalRows - 1));
    const startIndex = Math.max(0, clampedStart - MASTER_OVERSCAN);
    const visibleCount = Math.ceil(effectiveViewportHeight / MASTER_ROW_HEIGHT) + MASTER_OVERSCAN * 2;
    const endIndex = Math.min(totalRows, startIndex + visibleCount);
    const visibleRows = masterSheetRows.slice(startIndex, endIndex);
    const paddingTop = startIndex * MASTER_ROW_HEIGHT;
    const paddingBottom = Math.max(0, (totalRows - endIndex) * MASTER_ROW_HEIGHT);

    return {
      totalRows,
      startIndex,
      endIndex,
      visibleRows,
      paddingTop,
      paddingBottom,
    };
  }, [masterSheetRows, masterTableScrollTop, masterViewportHeight]);

  // ---------------------------------------------------------------------------
  // Real Multi-Sheet .XLSX Excel Export
  // ---------------------------------------------------------------------------
  const handleExportMasterExcelXlsx = () => {
    if (masterSheetRows.length === 0) {
      showToast('No bills in the sheet yet. Scan a bill first!');
      return;
    }

    const exportData: Record<string, string | number>[] = masterSheetRows.map((row, idx) => {
      const obj: Record<string, string | number> = { 'Sr. No': idx + 1 };
      activeSelectedColumnDefs.forEach((col) => {
        const cleanHeader = col.label.replace(' (Extra)', '');
        obj[cleanHeader] = row.cells[col.key] ?? '';
      });
      return obj;
    });

    const totalsRow: Record<string, string | number> = { 'Sr. No': 'TOTAL' };
    activeSelectedColumnDefs.forEach((col, i) => {
      const cleanHeader = col.label.replace(' (Extra)', '');
      if (col.isNumeric) {
        totalsRow[cleanHeader] = columnTotals[col.key] ?? 0;
      } else if (i === 0) {
        totalsRow[cleanHeader] = `GRAND TOTAL (${masterSheetRows.length} Bills)`;
      } else {
        totalsRow[cleanHeader] = '';
      }
    });
    exportData.push(totalsRow);

    const wb = XLSX.utils.book_new();
    const wsMaster = XLSX.utils.json_to_sheet(exportData);

    const colWidths = Object.keys(exportData[0] || {}).map((key) => ({
      wch: Math.max(key.length + 5, 18),
    }));
    wsMaster['!cols'] = colWidths;

    XLSX.utils.book_append_sheet(wb, wsMaster, 'CASaarthiAI_Bills_Sheet');

    const textSheetData = filteredBills.map((b, i) => ({
      'Sr. No': i + 1,
      'Bill / File Name': b.fileName,
      'Bill Date': b.billDate,
      'Bill / Invoice No': b.invoiceNumber,
      'Shop / Party Name': b.shopName,
      'Seller GSTIN': b.sellerGstin,
      'Total Cost (₹)': b.grandTotal,
      'Exact Extracted Text': b.rawText,
    }));
    const wsText = XLSX.utils.json_to_sheet(textSheetData);
    XLSX.utils.book_append_sheet(wb, wsText, 'Exact_Extracted_Text');

    XLSX.writeFile(wb, `CA_Saarthi_AI_Bills_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast(`Exported ${masterSheetRows.length} rows to ${BRAND_NAME} Excel (.xlsx)!`);
  };

  const handleExportMasterCsv = () => {
    if (masterSheetRows.length === 0) {
      showToast('No bills in the sheet yet. Scan a bill first!');
      return;
    }
    const filename = `CA_Saarthi_AI_Bills_${new Date().toISOString().slice(0, 10)}.csv`;
    exportMasterRowsToCsv(masterSheetRows, activeSelectedColumnDefs, columnTotals, filename);
    showToast(`Exported ${masterSheetRows.length} rows to CSV (${filename})!`);
  };

  const handleExportMasterJson = () => {
    if (filteredBills.length === 0) {
      showToast('No bills in the sheet yet. Scan a bill first!');
      return;
    }
    const filename = `CASaarthiAI_Invoices_${new Date().toISOString().slice(0, 10)}.json`;
    exportBillsToJsonFile(filteredBills, filename);
    showToast(`Exported ${filteredBills.length} structured invoices to JSON (${filename})!`);
  };

  const handleExportMasterSql = () => {
    if (filteredBills.length === 0) {
      showToast('No bills in the sheet yet. Scan a bill first!');
      return;
    }
    const filename = `CASaarthiAI_Accounting_${new Date().toISOString().slice(0, 10)}.sql`;
    exportBillsToSqlFile(filteredBills, filename);
    showToast(`Exported ${filteredBills.length} invoices & line items to SQL (${filename})!`);
  };

  // Real-time CA Audit & Validation for Active Bill Draft (includes Day 4 deterministic line-item reconciliation)
  const currentBillAudit = useMemo(
    () =>
      auditBillDraftOrRecord(
        {
          id: activeAutoSavedBillId || undefined,
          shopName,
          sellerGstin,
          buyerGstin,
          invoiceNumber,
          billDate,
          voucherType,
          subtotal: effectiveSaveSubtotal,
          cgstAmount,
          sgstAmount,
          igstAmount,
          taxAmount,
          discountAmount,
          otherCharges,
          roundOff,
          grandTotal: effectiveSaveGrandTotal,
          confidence: confidenceScore,
          items: billItems,
          taxMode: detectedTaxMode,
          discountBasis: detectedDiscountBasis,
          fieldEvidence,
        },
        savedBills
      ),
    [
      activeAutoSavedBillId,
      shopName,
      sellerGstin,
      buyerGstin,
      invoiceNumber,
      billDate,
      voucherType,
      effectiveSaveSubtotal,
      cgstAmount,
      sgstAmount,
      igstAmount,
      taxAmount,
      discountAmount,
      otherCharges,
      roundOff,
      effectiveSaveGrandTotal,
      confidenceScore,
      billItems,
      detectedTaxMode,
      detectedDiscountBasis,
      fieldEvidence,
      savedBills,
    ]
  );

  // Supplier-Wise / GSTIN-Wise Summary Rollup for GSTR-2B Reconciliation
  const supplierSummaryRows = useMemo(() => computeSupplierSummary(filteredBills), [filteredBills]);

  const handleOpenWorkspaceTab = useCallback(
    (
      tab:
        | 'scanner'
        | 'master_sheet'
        | 'dashboard'
        | 'history'
        | 'gstr2b'
        | 'clients_team'
        | 'accuracy_api' = 'scanner',
      mode?: UserProfileMode
    ) => {
      if (mode) {
        handleSwitchUserMode(mode);
      }
      setActiveTab(tab);
      navigateTo('/app');
    },
    [navigateTo]
  );

  const handleExportTxt = (textToDownload: string, filename = 'Extracted_Exact_Text.txt') => {
    const blob = new Blob([textToDownload], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded exact text file: ${filename}`);
  };

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    showToast('Copied 100% exact text to clipboard!');
  };

  const handleDeleteRecord = (id: string) => {
    setSavedBills((prev) => prev.filter((b) => b.id !== id));
    setSavedDocuments((prev) => prev.filter((d) => d.id !== id));
    if (currentUser) {
      deleteBillFromUserAccount(currentUser.uid, id, activeClientId);
      deleteDocumentFromUserAccount(currentUser.uid, id, activeClientId);
    }
    showToast(`Deleted record.`);
  };

  const activeClientObj = useMemo(
    () => clients.find((c) => c.id === activeClientId) || DEFAULT_CLIENT_PROFILE,
    [clients, activeClientId]
  );

  const [showExtendedFieldsEditor, setShowExtendedFieldsEditor] = useState<boolean>(false);

  const handleVerifyLiveGstin = async () => {
    const clean = sellerGstin.trim().toUpperCase();
    if (clean.length !== 15) {
      showToast('Enter a valid 15-character Seller GSTIN first.');
      return;
    }
    setGstVerifyLoading(true);
    setGstVerifyResult(null);
    try {
      const resp = await fetch('/api/gstin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gstin: clean }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        showToast(data?.error || 'GSTIN verification failed.');
      } else {
        setGstVerifyResult({
          status: data?.data?.status || data?.data?.sts || 'Verified',
          tradeName: data?.data?.tradeName || data?.data?.tradeNam || data?.data?.lgnm || '',
          legalName: data?.data?.legalName || data?.data?.lgnm || '',
        });
        showToast(`Verified GSTIN ${clean} with live API.`);
      }
    } catch (err: any) {
      showToast(err?.message || 'Unable to connect to GSTIN verification endpoint.');
    } finally {
      setGstVerifyLoading(false);
    }
  };

  const handleApproveOrRejectBill = (
    billId: string,
    newStatus: BillApprovalStatus,
    rejectionReason?: string
  ) => {
    if (currentFirmRole === 'Staff' && (newStatus === 'Approved' || newStatus === 'Rejected')) {
      showToast('Role restriction: Only Owner/CA or Reviewer can Approve or Reject bills.');
      return;
    }
    if (newStatus === 'Approved') {
      const associatedAnalysis =
        billBoundaryAnalysisMapRef.current.get(billId) ||
        (activeDraftIdentityRef.current === billId ? liveBoundaryAnalysis : null);
      const approvalGate = evaluateDay6PersistenceGate(associatedAnalysis, {
        action: 'approval',
      });
      if (approvalGate.blocked) {
        showToast(approvalGate.userFacingMessage);
        return;
      }
    }
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    setSavedBills((prev) =>
      prev.map((b) => {
        if (b.id !== billId) return b;
        const entry: BillAuditTrailEntry = {
          action:
            newStatus === 'Approved'
              ? 'Approved'
              : newStatus === 'Rejected'
              ? 'Rejected'
              : 'Submitted for Review',
          byEmail: currentUser?.email || 'Local CA Reviewer',
          byRole: currentFirmRole,
          timestamp: nowStr,
          note: rejectionReason || `Status updated to ${newStatus}`,
        };
        const updated: NoSQLBillRecord = {
          ...b,
          approvalStatus: newStatus,
          rejectionReason: newStatus === 'Rejected' ? rejectionReason || 'Flagged by reviewer' : '',
          needsReview: newStatus === 'Approved' ? false : b.needsReview,
          auditTrail: [...(b.auditTrail || []), entry],
        };
        if (currentUser) {
          saveBillToUserAccount(currentUser.uid, updated, activeClientId);
        }
        return updated;
      })
    );
    showToast(`Bill marked as "${newStatus}".`);
  };

  // Keep bulk selection clean when switching clients or after deleting bills
  useEffect(() => {
    const validIds = new Set(savedBills.map((b) => b.id));
    setSelectedMasterBillIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
    setConfirmBulkDelete(false);
  }, [savedBills, activeClientId]);

  const toggleMasterBillSelection = (billId: string) => {
    setConfirmBulkDelete(false);
    setSelectedMasterBillIds((prev) =>
      prev.includes(billId) ? prev.filter((id) => id !== billId) : [...prev, billId]
    );
  };

  const uniqueVisibleMasterBillIds = useMemo(() => {
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const row of masterSheetRows) {
      if (row.billId && !seen.has(row.billId)) {
        seen.add(row.billId);
        ids.push(row.billId);
      }
    }
    return ids;
  }, [masterSheetRows]);

  const selectedMasterBillIdSet = useMemo(
    () => new Set(selectedMasterBillIds),
    [selectedMasterBillIds]
  );

  const allVisibleMasterBillsSelected =
    uniqueVisibleMasterBillIds.length > 0 &&
    uniqueVisibleMasterBillIds.every((id) => selectedMasterBillIdSet.has(id));

  const toggleSelectAllVisibleMasterBills = () => {
    setConfirmBulkDelete(false);
    if (allVisibleMasterBillsSelected) {
      const visibleSet = new Set(uniqueVisibleMasterBillIds);
      setSelectedMasterBillIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedMasterBillIds((prev) => {
        const merged = new Set([...prev, ...uniqueVisibleMasterBillIds]);
        return Array.from(merged);
      });
    }
  };

  const handleBulkApproveOrRejectBills = (
    newStatus: BillApprovalStatus,
    rejectionReason?: string
  ) => {
    if (selectedMasterBillIds.length === 0) return;
    if (currentFirmRole === 'Staff' && (newStatus === 'Approved' || newStatus === 'Rejected')) {
      showToast(
        'Role restriction: Only Owner/CA or Reviewer can approve or reject bills / केवल Owner/CA या Reviewer ही बिल स्वीकृत या अस्वीकार कर सकते हैं।'
      );
      return;
    }

    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const targetSet = new Set(selectedMasterBillIds);
    let updatedCount = 0;
    let skippedBlockedCount = 0;

    setSavedBills((prev) =>
      prev.map((b) => {
        if (!targetSet.has(b.id)) return b;
        if (newStatus === 'Approved') {
          const associatedAnalysis =
            billBoundaryAnalysisMapRef.current.get(b.id) ||
            (activeDraftIdentityRef.current === b.id ? liveBoundaryAnalysis : null);
          const approvalGate = evaluateDay6PersistenceGate(associatedAnalysis, {
            action: 'approval',
          });
          if (approvalGate.blocked) {
            skippedBlockedCount += 1;
            return b;
          }
        }
        updatedCount += 1;
        const entry: BillAuditTrailEntry = {
          action:
            newStatus === 'Approved'
              ? 'Approved'
              : newStatus === 'Rejected'
              ? 'Rejected'
              : 'Submitted for Review',
          byEmail: currentUser?.email || 'Local CA Reviewer',
          byRole: currentFirmRole,
          timestamp: nowStr,
          note: rejectionReason || `Bulk status updated to ${newStatus}`,
        };
        const updated: NoSQLBillRecord = {
          ...b,
          approvalStatus: newStatus,
          rejectionReason: newStatus === 'Rejected' ? rejectionReason || 'Flagged by reviewer' : '',
          needsReview: newStatus === 'Approved' ? false : b.needsReview,
          auditTrail: [...(b.auditTrail || []), entry],
        };
        if (currentUser) {
          saveBillToUserAccount(currentUser.uid, updated, activeClientId);
        }
        return updated;
      })
    );

    setConfirmBulkDelete(false);
    setSelectedMasterBillIds([]);
    if (newStatus === 'Approved') {
      showToast(
        skippedBlockedCount > 0
          ? `${updatedCount} approved (${skippedBlockedCount} need review first) / ${updatedCount} बिल स्वीकृत (${skippedBlockedCount} समीक्षा आवश्यक)`
          : `${updatedCount} bill(s) approved / ${updatedCount} बिल स्वीकृत किए गए।`
      );
    } else {
      showToast(`${updatedCount} bill(s) marked "${newStatus}" / ${updatedCount} बिल अस्वीकार किए गए।`);
    }
  };

  const handleBulkDeleteSelectedBills = () => {
    if (selectedMasterBillIds.length === 0) return;
    const targetSet = new Set(selectedMasterBillIds);
    const deleteCount = targetSet.size;
    setSavedBills((prev) => prev.filter((b) => !targetSet.has(b.id)));
    setSavedDocuments((prev) => prev.filter((d) => !targetSet.has(d.id)));
    if (currentUser) {
      for (const id of targetSet) {
        deleteBillFromUserAccount(currentUser.uid, id, activeClientId);
        deleteDocumentFromUserAccount(currentUser.uid, id, activeClientId);
      }
    }
    setSelectedMasterBillIds([]);
    setConfirmBulkDelete(false);
    showToast(`Deleted ${deleteCount} bill(s) / ${deleteCount} बिल हटाए गए।`);
  };

  const getSelectedMasterExportPayload = () => {
    const selectedRows = masterSheetRows.filter((row) => selectedMasterBillIdSet.has(row.billId));
    const selectedBills = filteredBills.filter((bill) => selectedMasterBillIdSet.has(bill.id));
    const selectedTotals: Record<string, number> = {};
    activeSelectedColumnDefs.forEach((col) => {
      if (col.isNumeric) {
        selectedTotals[col.key] = Number(
          selectedRows
            .reduce((sum, r) => sum + (parseFloat(String(r.cells[col.key] || 0)) || 0), 0)
            .toFixed(2)
        );
      }
    });
    return { selectedRows, selectedBills, selectedTotals };
  };

  const handleExportSelectedBillsXlsx = () => {
    const { selectedRows, selectedBills, selectedTotals } = getSelectedMasterExportPayload();
    if (selectedRows.length === 0 || selectedBills.length === 0) {
      showToast('Select at least 1 bill to export / निर्यात के लिए कम से कम 1 बिल चुनें।');
      return;
    }

    const exportData: Record<string, string | number>[] = selectedRows.map((row, idx) => {
      const obj: Record<string, string | number> = { 'Sr. No': idx + 1 };
      activeSelectedColumnDefs.forEach((col) => {
        const cleanHeader = col.label.replace(' (Extra)', '');
        obj[cleanHeader] = row.cells[col.key] ?? '';
      });
      return obj;
    });

    const totalsRow: Record<string, string | number> = { 'Sr. No': 'TOTAL' };
    activeSelectedColumnDefs.forEach((col, i) => {
      const cleanHeader = col.label.replace(' (Extra)', '');
      if (col.isNumeric) {
        totalsRow[cleanHeader] = selectedTotals[col.key] ?? 0;
      } else if (i === 0) {
        totalsRow[cleanHeader] = `SELECTED TOTAL (${selectedBills.length} Bills / ${selectedRows.length} Rows)`;
      } else {
        totalsRow[cleanHeader] = '';
      }
    });
    exportData.push(totalsRow);

    const wb = XLSX.utils.book_new();
    const wsMaster = XLSX.utils.json_to_sheet(exportData);
    wsMaster['!cols'] = Object.keys(exportData[0] || {}).map((key) => ({
      wch: Math.max(key.length + 5, 18),
    }));
    XLSX.utils.book_append_sheet(wb, wsMaster, 'CASaarthiAI_Bills_Sheet');

    const textSheetData = selectedBills.map((b, i) => ({
      'Sr. No': i + 1,
      'Bill / File Name': b.fileName,
      'Bill Date': b.billDate,
      'Bill / Invoice No': b.invoiceNumber,
      'Shop / Party Name': b.shopName,
      'Seller GSTIN': b.sellerGstin,
      'Total Cost (₹)': b.grandTotal,
      'Exact Extracted Text': b.rawText,
    }));
    const wsText = XLSX.utils.json_to_sheet(textSheetData);
    XLSX.utils.book_append_sheet(wb, wsText, 'Exact_Extracted_Text');

    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `CA_Saarthi_AI_Selected_${selectedBills.length}_Bills_${dateStr}.xlsx`;
    XLSX.writeFile(wb, filename);
    showToast(
      `Exported ${selectedBills.length} selected bill(s) (${selectedRows.length} rows) to Excel (.xlsx) / ${selectedBills.length} चुने गए बिल एक्सेल में निर्यात किए गए।`
    );
  };

  const handleExportSelectedBillsCsv = () => {
    const { selectedRows, selectedBills, selectedTotals } = getSelectedMasterExportPayload();
    if (selectedRows.length === 0 || selectedBills.length === 0) {
      showToast('Select at least 1 bill to export / निर्यात के लिए कम से कम 1 बिल चुनें।');
      return;
    }

    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `CA_Saarthi_AI_Selected_${selectedBills.length}_Bills_${dateStr}.csv`;
    exportMasterRowsToCsv(selectedRows, activeSelectedColumnDefs, selectedTotals, filename);
    showToast(
      `Exported ${selectedBills.length} selected bill(s) (${selectedRows.length} rows) to CSV / ${selectedBills.length} चुने गए बिल CSV में निर्यात किए गए।`
    );
  };

  const handleExportSelectedBillsTallyXml = () => {
    const { selectedBills } = getSelectedMasterExportPayload();
    if (selectedBills.length === 0) {
      showToast('Select at least 1 bill to export / निर्यात के लिए कम से कम 1 बिल चुनें।');
      return;
    }

    const validation = validateBillsForTallyExport(selectedBills, tallySettings);
    const blockedCount = validation.blockedIssues.length;

    if (validation.validBills.length === 0) {
      showToast(
        `0 of ${selectedBills.length} selected bill(s) ready for TallyPrime XML (${blockedCount} need review) / चुने गए ${selectedBills.length} बिल Tally XML के लिए तैयार नहीं हैं (${blockedCount} समीक्षा आवश्यक)।`
      );
      return;
    }

    const safeClientSlug =
      (activeClientObj?.name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_') || 'Client';
    const filename = `CASaarthiAI_TallyPrime_Selected_${safeClientSlug}.xml`;
    downloadTallyPrimeXml(validation.validBills, tallySettings, filename);

    if (blockedCount > 0) {
      showToast(
        `Exported ${validation.validBills.length} bill(s) to TallyPrime XML (${blockedCount} skipped — review errors) / ${validation.validBills.length} बिल Tally XML में निर्यात (${blockedCount} त्रुटि के कारण छोड़े गए)।`
      );
    } else {
      showToast(
        `Exported ${validation.validBills.length} selected bill(s) to TallyPrime XML / ${validation.validBills.length} चुने गए बिल Tally XML में निर्यात किए गए।`
      );
    }
  };

  const handleJumpToFixBill = (billId: string) => {
    const target = savedBills.find((b) => b.id === billId);
    if (!target) return;
    const reopened = buildReopenedBillEditorState(target);
    activeDraftIdentityRef.current = reopened.activeDraftIdentity;
    setActiveAutoSavedBillId(reopened.activeAutoSavedBillId);
    setActiveBoundaryAnalysis(billBoundaryAnalysisMapRef.current.get(billId) ?? null);
    setInspectedBatchItem(null);
    setIsBoundaryBannerCollapsed(false);
    setPendingDuplicateSave(null);
    setUploadedFileName(reopened.uploadedFileName);
    setConfidenceScore(reopened.confidenceScore);
    setShopName(reopened.shopName);
    setSellerGstin(reopened.sellerGstin);
    setBuyerName(reopened.buyerName);
    setBuyerGstin(reopened.buyerGstin);
    setInvoiceNumber(reopened.invoiceNumber);
    setBillDate(reopened.billDate);
    setPlaceOfSupply(reopened.placeOfSupply);
    setVoucherType(reopened.voucherType);
    setPaymentMode(reopened.paymentMode);
    setExtraHeaderFields(reopened.extraHeaderFields);
    setCgstAmount(reopened.cgstAmount);
    setSgstAmount(reopened.sgstAmount);
    setIgstAmount(reopened.igstAmount);
    setTaxAmount(reopened.taxAmount);
    setDiscountAmount(reopened.discountAmount);
    setBillItems(reopened.billItems);
    setExtractedSubtotal(reopened.extractedSubtotal);
    setExtractedGrandTotal(reopened.extractedGrandTotal);
    setDetectedTaxMode(reopened.detectedTaxMode);
    setDetectedDiscountBasis(reopened.detectedDiscountBasis);
    setExtractedText(reopened.extractedText);
    applyExtendedEditorState(reopened.extendedEditorState);
    applyFieldEvidenceState(reopened.fieldEvidence);
    rawOcrSnapshotRef.current = reopened.rawOcrSnapshot ?? null;
    setIsTallyModalOpen(false);
    setActiveTab('scanner');
    showToast(`Loaded "${target.invoiceNumber}" into Scanner Editor for correction.`);
  };

  const currentPreviewImg = previewImages[activePageIndex] || null;
  const totalTaxableAllBills = savedBills.reduce((s, b) => s + (Number(b.subtotal) || 0), 0);
  const totalGstAllBills = savedBills.reduce((s, b) => s + (Number(b.taxAmount) || 0), 0);
  const totalGrandAllBills = savedBills.reduce((s, b) => s + (Number(b.grandTotal) || 0), 0);

  const [dashboardChartType, setDashboardChartType] = useState<'area' | 'bar'>('area');

  const monthlySpendingData = useMemo(() => {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const map = new Map<
      string,
      {
        yearMonthKey: string;
        month: string;
        totalSpend: number;
        taxableSpend: number;
        gstSpend: number;
        billCount: number;
      }
    >();

    savedBills.forEach((bill) => {
      const rawDate = (bill.billDate || bill.createdAt || '').trim();
      let year = new Date().getFullYear();
      let monthIndex = new Date().getMonth();

      // Match YYYY-MM-DD or YYYY/MM/DD
      const isoMatch = rawDate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      // Match DD/MM/YYYY or DD-MM-YYYY
      const dmyMatch = rawDate.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);

      if (isoMatch) {
        year = Number(isoMatch[1]);
        monthIndex = Math.max(0, Math.min(11, Number(isoMatch[2]) - 1));
      } else if (dmyMatch) {
        const yRaw = dmyMatch[3];
        year = yRaw.length === 2 ? Number(`20${yRaw}`) : Number(yRaw);
        monthIndex = Math.max(0, Math.min(11, Number(dmyMatch[2]) - 1));
      } else {
        const parsed = new Date(rawDate);
        if (!Number.isNaN(parsed.getTime())) {
          year = parsed.getFullYear();
          monthIndex = parsed.getMonth();
        }
      }

      const yearMonthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
      const label = `${monthNames[monthIndex]} ${year}`;

      const existing = map.get(yearMonthKey) || {
        yearMonthKey,
        month: label,
        totalSpend: 0,
        taxableSpend: 0,
        gstSpend: 0,
        billCount: 0,
      };

      existing.totalSpend = Number((existing.totalSpend + (Number(bill.grandTotal) || 0)).toFixed(2));
      existing.taxableSpend = Number((existing.taxableSpend + (Number(bill.subtotal) || 0)).toFixed(2));
      existing.gstSpend = Number((existing.gstSpend + (Number(bill.taxAmount) || 0)).toFixed(2));
      existing.billCount += 1;

      map.set(yearMonthKey, existing);
    });

    return Array.from(map.values()).sort((a, b) => a.yearMonthKey.localeCompare(b.yearMonthKey));
  }, [savedBills]);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-main)] text-[var(--text-main)] pb-16 md:pb-0 transition-colors duration-300">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 flex items-center gap-3 bg-indigo-600 text-white px-4 py-3 rounded-xl shadow-2xl border border-indigo-400/30 text-xs sm:text-sm font-medium sm:max-w-md">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          <span className="min-w-0 break-words">{toastMessage}</span>
          <button onClick={() => setToastMessage(null)} className="text-indigo-200 hover:text-white ml-auto shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Duplicate Bill Detection & Resolution Modal */}
      {pendingDuplicateSave && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="duplicate-invoice-modal-title"
        >
          <div className="w-full max-w-2xl rounded-2xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[var(--border-color)] bg-amber-500/10">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3
                      id="duplicate-invoice-modal-title"
                      className="text-base font-bold text-[var(--text-main)]"
                    >
                      Duplicate Invoice Detected
                    </h3>
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      {pendingDuplicateSave.matchCount > 1
                        ? `${pendingDuplicateSave.matchCount} Existing Matches`
                        : 'Exact Match Found'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    An entry with Invoice Number{' '}
                    <span className="font-mono font-bold text-indigo-500">
                      {pendingDuplicateSave.existingBill.invoiceNumber}
                    </span>{' '}
                    and Shop Name{' '}
                    <span className="font-bold text-[var(--text-main)]">
                      {pendingDuplicateSave.existingBill.shopName}
                    </span>{' '}
                    already exists in your Master Sheet. Choose how you would like to proceed:
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingDuplicateSave(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                aria-label="Close duplicate invoice modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Side-by-Side Comparison of Existing Record vs Incoming Bill */}
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Existing Record Card */}
                <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Existing Record in Sheet
                    </span>
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">
                      {pendingDuplicateSave.existingBill.billDate}
                    </span>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[var(--text-main)] truncate">
                      {pendingDuplicateSave.existingBill.shopName}
                    </div>
                    <div className="text-xs font-mono text-indigo-500 font-semibold mt-0.5">
                      Inv #{pendingDuplicateSave.existingBill.invoiceNumber}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-color)] text-xs">
                    <div>
                      <span className="block text-[11px] text-[var(--text-muted)]">Line Items</span>
                      <span className="font-mono font-bold tabular-nums">
                        {pendingDuplicateSave.existingBill.items.length} item(s)
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[var(--text-muted)]">Taxable / GST</span>
                      <span className="font-mono font-semibold tabular-nums">
                        ₹{pendingDuplicateSave.existingBill.subtotal.toFixed(2)} / ₹
                        {pendingDuplicateSave.existingBill.taxAmount.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-[var(--border-color)] flex items-center justify-between">
                    <span className="text-xs text-[var(--text-muted)] font-medium">Grand Total</span>
                    <span className="text-sm font-mono font-black tabular-nums text-[var(--text-main)]">
                      ₹{pendingDuplicateSave.existingBill.grandTotal.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Incoming New Record Card */}
                <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/5 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-500">
                      Current Bill to Save
                    </span>
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">
                      {pendingDuplicateSave.newBill.billDate}
                    </span>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[var(--text-main)] truncate">
                      {pendingDuplicateSave.newBill.shopName}
                    </div>
                    <div className="text-xs font-mono text-indigo-500 font-semibold mt-0.5">
                      Inv #{pendingDuplicateSave.newBill.invoiceNumber}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-indigo-500/20 text-xs">
                    <div>
                      <span className="block text-[11px] text-[var(--text-muted)]">Line Items</span>
                      <span className="font-mono font-bold tabular-nums">
                        {pendingDuplicateSave.newBill.items.length} item(s)
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[var(--text-muted)]">Taxable / GST</span>
                      <span className="font-mono font-semibold tabular-nums">
                        ₹{pendingDuplicateSave.newBill.subtotal.toFixed(2)} / ₹
                        {pendingDuplicateSave.newBill.taxAmount.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-indigo-500/20 flex items-center justify-between">
                    <span className="text-xs text-[var(--text-muted)] font-medium">Grand Total</span>
                    <span className="text-sm font-mono font-black tabular-nums text-indigo-500">
                      ₹{pendingDuplicateSave.newBill.grandTotal.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Resolution Action Choices */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Select Resolution Action
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Option 1: Merge Items */}
                  <button
                    type="button"
                    onClick={handleMergePendingIntoExistingBill}
                    className="flex flex-col justify-between text-left p-3.5 rounded-xl border border-indigo-500/40 bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20 transition-all cursor-pointer group"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">1. Merge Items</span>
                        <Layers className="w-4 h-4 text-indigo-200 group-hover:scale-110 transition-transform" />
                      </div>
                      <p className="text-[11px] text-indigo-100 leading-snug">
                        Append {pendingDuplicateSave.newBill.items.length} item(s) into the existing record and combine totals.
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-indigo-400/30 flex items-center justify-between text-[11px] font-mono font-bold tabular-nums">
                      <span>
                        {pendingDuplicateSave.existingBill.items.length +
                          pendingDuplicateSave.newBill.items.length}{' '}
                        Items
                      </span>
                      <span>
                        ₹
                        {(
                          pendingDuplicateSave.existingBill.grandTotal +
                          pendingDuplicateSave.newBill.grandTotal
                        ).toFixed(2)}
                      </span>
                    </div>
                  </button>

                  {/* Option 2: Overwrite Record */}
                  <button
                    type="button"
                    onClick={handleReplaceExistingBillWithPending}
                    className="flex flex-col justify-between text-left p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-500/20 transition-all cursor-pointer group"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">2. Overwrite Record</span>
                        <CheckCircle2 className="w-4 h-4 text-emerald-200 group-hover:scale-110 transition-transform" />
                      </div>
                      <p className="text-[11px] text-emerald-100 leading-snug">
                        Replace the existing Master Sheet record with this newly extracted bill.
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-emerald-400/30 flex items-center justify-between text-[11px] font-mono font-bold tabular-nums">
                      <span>{pendingDuplicateSave.newBill.items.length} Items</span>
                      <span>₹{pendingDuplicateSave.newBill.grandTotal.toFixed(2)}</span>
                    </div>
                  </button>

                  {/* Option 3: Save as Duplicate Entry */}
                  <button
                    type="button"
                    onClick={handleForceAddPendingDuplicate}
                    className="flex flex-col justify-between text-left p-3.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] hover:bg-indigo-500/10 hover:border-indigo-500/40 text-[var(--text-main)] transition-all cursor-pointer group"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">3. Save as Duplicate</span>
                        <Plus className="w-4 h-4 text-indigo-500 group-hover:scale-110 transition-transform" />
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                        Keep the existing bill unchanged and add this bill as a separate row.
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-[var(--border-color)] flex items-center justify-between text-[11px] font-mono font-bold tabular-nums text-indigo-500">
                      <span>+1 New Row</span>
                      <span>₹{pendingDuplicateSave.newBill.grandTotal.toFixed(2)}</span>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-[var(--bg-subtle)] border-t border-[var(--border-color)] flex items-center justify-between">
              <span className="text-[11px] text-[var(--text-muted)]">
                Tip: Merging items keeps 1 row per invoice while preserving all line-item details.
              </span>
              <button
                type="button"
                onClick={() => setPendingDuplicateSave(null)}
                className="px-4 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] hover:bg-rose-500/10 hover:text-rose-500 hover:border-rose-500/30 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Account Sign-In Modal (Firebase Auth + Cloud Firestore Workspace Sync) */}
      {isSignInModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ledgersutra-signin-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-[var(--border-color)] bg-[var(--bg-subtle)]">
              <div className="flex items-center gap-3">
                <div className="relative p-0.5 rounded-xl bg-gradient-to-br from-sky-500/40 via-amber-400/40 to-indigo-500/40 shadow-sm shrink-0">
                  <img
                    src="/ca-saarthi-icon.svg"
                    alt="CA Saarthi AI mark"
                    width={36}
                    height={36}
                    className="w-9 h-9 rounded-[10px] object-contain block"
                  />
                </div>
                <div>
                  <h3
                    id="ledgersutra-signin-modal-title"
                    className="font-display text-base font-extrabold tracking-tight flex items-center gap-1.5"
                  >
                    <span className="inline-flex items-baseline">
                      <span className="text-[var(--text-main)]">C</span>
                      <span className="bg-gradient-to-b from-amber-400 via-amber-500 to-orange-500 bg-clip-text text-transparent">
                        A
                      </span>
                    </span>
                    <span className="text-[var(--text-main)]">Saarthi</span>
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-xs font-black tracking-wider bg-gradient-to-r from-cyan-500/15 to-sky-500/15 border border-cyan-500/30 bg-clip-padding">
                      <span className="bg-gradient-to-r from-cyan-500 via-sky-500 to-teal-400 dark:from-cyan-300 dark:via-sky-400 dark:to-teal-300 bg-clip-text text-transparent">
                        AI
                      </span>
                    </span>
                    <span className="text-[var(--text-main)] font-bold text-sm">Cloud Login</span>
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Sign in with your verified Google account to sync your CA database
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsSignInModalOpen(false);
                  setPendingPlanId(null);
                }}
                aria-label="Close sign in dialog"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {signInAuthNotice && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 leading-relaxed flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <span>{signInAuthNotice}</span>
                </div>
              )}

              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-4 space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Included with your Cloud Database account
                </p>
                <ul className="space-y-2 text-xs text-[var(--text-main)]">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Private Firestore database isolated strictly to your Google UID</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Multi-client GSTIN workspaces, Tally XML settings &amp; bill history</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Automatic migration of any invoices already scanned in this session</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleGoogleSignIn(true)}
                disabled={isSigningIn}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-100 dark:hover:bg-white text-slate-900 border border-slate-300 text-sm font-semibold shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                <span>{isSigningIn ? 'Signing in with Google...' : 'Continue with Google'}</span>
              </button>

              <p className="text-[11px] text-[var(--text-muted)] text-center leading-relaxed flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Secured by Google OAuth 2.0 &amp; Firebase Cloud Firestore</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Top Navigation Header — Clean 3-Zone Sticky Bar + Mobile Menu */}
      <header className="sticky top-0 z-30 bg-[var(--bg-header)] backdrop-blur-md border-b border-[var(--border-color)] transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand Logo & Wordmark */}
          <a
            href={currentPath === '/hi' || currentPath.startsWith('/hi/') ? '/hi' : '/'}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                setIsMobileMenuOpen(false);
                navigateTo(currentPath === '/hi' || currentPath.startsWith('/hi/') ? '/hi' : '/');
              }
            }}
            className="flex items-center gap-2.5 sm:gap-3 cursor-pointer group whitespace-nowrap shrink-0 text-left min-w-0"
          >
            <div className="relative p-0.5 rounded-xl bg-gradient-to-br from-sky-400/50 via-amber-400/50 to-indigo-500/50 shadow-sm group-hover:shadow-md group-hover:scale-105 transition-all duration-200 shrink-0">
              <img
                src="/ca-saarthi-icon.svg"
                alt="CA Saarthi AI logo"
                width={40}
                height={40}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] object-contain block"
              />
            </div>
            <div className="flex flex-col justify-center leading-none">
              <span className="font-display font-extrabold text-base sm:text-[21px] tracking-tight whitespace-nowrap shrink-0 flex items-center gap-1 sm:gap-1.5">
                <span className="inline-flex items-baseline">
                  <span className="text-[var(--text-main)] group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    C
                  </span>
                  <span className="bg-gradient-to-b from-amber-400 via-amber-500 to-orange-500 bg-clip-text text-transparent drop-shadow-[0_1px_1px_rgba(245,158,11,0.2)]">
                    A
                  </span>
                </span>
                <span className="text-[var(--text-main)] group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                  Saarthi
                </span>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] sm:text-xs font-black tracking-wider bg-gradient-to-r from-cyan-500/15 via-sky-500/15 to-teal-500/15 border border-cyan-500/35 shadow-2xs">
                  <span className="bg-gradient-to-r from-cyan-600 via-sky-500 to-teal-500 dark:from-cyan-300 dark:via-sky-400 dark:to-teal-300 bg-clip-text text-transparent">
                    AI
                  </span>
                </span>
              </span>
              <span className="hidden sm:block text-[9px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] mt-0.5">
                {currentPath === '/hi' || currentPath.startsWith('/hi/')
                  ? 'बिल स्कैनिंग और डेटा ऑटोमेशन'
                  : 'Bill Scanning & Data Automation'}
              </span>
            </div>
          </a>

          {/* Zone 2: Client Switcher + Concise Route Links (Desktop) */}
          <div className="hidden md:flex items-center gap-6 min-w-0">
            <div className="flex items-center gap-1.5 bg-[var(--bg-subtle)] px-2.5 py-1 rounded-lg border border-[var(--border-color)] shrink-0">
              <Briefcase className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <select
                aria-label="Select Active Client Workspace"
                value={activeClientId}
                onChange={(e) => {
                  const chosen = clients.find((c) => c.id === e.target.value);
                  handleSwitchActiveClient(
                    e.target.value,
                    chosen ? `Switched workspace to "${chosen.name}" (${chosen.financialYear})` : undefined
                  );
                }}
                className="bg-transparent text-xs font-semibold text-[var(--text-main)] focus:outline-none max-w-[160px] truncate cursor-pointer"
              >
                {clients.filter((c) => !c.archived || c.id === activeClientId).length === 0 ? (
                  <option value={DEFAULT_CLIENT_ID} className="bg-[var(--bg-card)] text-[var(--text-main)]">
                    {DEFAULT_CLIENT_PROFILE.name} ({DEFAULT_CLIENT_PROFILE.financialYear})
                  </option>
                ) : (
                  clients
                    .filter((c) => !c.archived || c.id === activeClientId)
                    .map((c) => (
                      <option key={c.id} value={c.id} className="bg-[var(--bg-card)] text-[var(--text-main)]">
                        {c.name} ({c.financialYear})
                      </option>
                    ))
                )}
              </select>
              <button
                type="button"
                onClick={() => handleOpenWorkspaceTab('clients_team')}
                title="Add or Manage Clients"
                className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 cursor-pointer whitespace-nowrap shrink-0"
              >
                {currentPath === '/hi' || currentPath.startsWith('/hi/') ? '+क्लाइंट' : '+Client'}
              </button>
            </div>

            <nav aria-label="Primary site navigation" className="flex items-center gap-5 text-xs font-medium">
              {(currentPath === '/hi' || currentPath.startsWith('/hi/')
                ? [
                    { path: '/hi', label: 'होम', active: currentPath === '/hi' },
                    { path: '/app', label: 'वर्कस्पेस', active: currentPath === '/app' },
                    { path: '/hi/features', label: 'फीचर्स', active: currentPath === '/hi/features' },
                    { path: '/hi/pricing', label: 'प्राइसिंग', active: currentPath === '/hi/pricing' },
                    { path: '/blog', label: 'CA ब्लॉग', active: currentPath.startsWith('/blog') },
                    { path: '/api-docs', label: 'API', active: currentPath === '/api-docs' },
                  ]
                : [
                    { path: '/', label: 'Home', active: currentPath === '/' },
                    { path: '/app', label: 'Workspace', active: currentPath === '/app' },
                    { path: '/pricing', label: 'Pricing', active: currentPath === '/pricing' },
                    { path: '/blog', label: 'Blog', active: currentPath.startsWith('/blog') },
                    { path: '/api-docs', label: 'API', active: currentPath === '/api-docs' },
                  ]
              ).map((navItem) => (
                <a
                  key={navItem.path}
                  href={navItem.path}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                      e.preventDefault();
                      navigateTo(navItem.path);
                    }
                  }}
                  className={`py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    navItem.active
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 font-semibold'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {navItem.label}
                </a>
              ))}
            </nav>
          </div>

          {/* Zone 3: Sign-In, Theme Toggle & Mobile Menu Trigger */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {currentUser ? (
              <div className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-2 pr-1 sm:pr-1.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/5 shrink-0">
                {currentUser.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.displayName || 'Signed in CA user avatar'}
                    width={24}
                    height={24}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-emerald-500/40 shrink-0"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    {(currentUser.displayName || currentUser.email || 'U').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="hidden sm:block max-w-[125px]">
                  <p className="text-[11px] font-semibold leading-tight truncate">
                    {currentUser.displayName || currentUser.email?.split('@')[0]}
                  </p>
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium leading-tight truncate">
                    {currentFirmRole}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  title="Sign Out of Workspace"
                  className="p-1.5 rounded-md hover:bg-rose-500/10 text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleGoogleSignIn(false)}
                disabled={isSigningIn}
                className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">
                  {isSigningIn
                    ? '...'
                    : currentPath === '/hi' || currentPath.startsWith('/hi/')
                    ? 'साइन इन'
                    : 'Sign in'}
                </span>
                <span className="hidden sm:inline">
                  {isSigningIn
                    ? currentPath === '/hi' || currentPath.startsWith('/hi/')
                      ? 'साइन इन हो रहा है...'
                      : 'Signing in...'
                    : currentPath === '/hi' || currentPath.startsWith('/hi/')
                    ? 'साइन इन'
                    : 'Sign in'}
                </span>
              </button>
            )}

            {/* Live Accent Color Switcher (Desktop/Tablet) */}
            <div
              role="group"
              aria-label="Select UI Accent Color"
              className="hidden sm:flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] shrink-0"
            >
              {(
                [
                  { id: 'teal', label: 'Teal', swatch: '#0D9488' },
                  { id: 'cobalt', label: 'Cobalt', swatch: '#2563EB' },
                  { id: 'copper', label: 'Copper', swatch: '#C2410C' },
                ] as const
              ).map((acc) => {
                const isSelected = accentTheme === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setAccentTheme(acc.id)}
                    title={`Switch UI Accent to ${acc.label}`}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                      style={{ backgroundColor: acc.swatch }}
                    />
                    <span className="hidden lg:inline">{acc.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Light/Dark Theme"
              className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] hover:bg-[var(--bg-subtle)] text-[var(--text-main)] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {theme === 'light' ? (
                <>
                  <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-indigo-600 shrink-0" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              ) : (
                <>
                  <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-400 shrink-0" />
                  <span className="hidden sm:inline">Light</span>
                </>
              )}
            </button>

            {/* Mobile Drawer Toggle Button */}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle Mobile Navigation Menu"
              aria-expanded={isMobileMenuOpen}
              className="md:hidden flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-main)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
            >
              {isMobileMenuOpen ? (
                <X className="w-4 h-4 text-indigo-500" />
              ) : (
                <Layers className="w-4 h-4 text-indigo-500" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Slide-Down Navigation, Client Workspace & Theme Drawer */}
        {isMobileMenuOpen && (
          <div className="md:hidden border-t border-[var(--border-color)] bg-[var(--bg-card)] px-4 py-4 space-y-4 shadow-xl">
            {/* Mobile Account Sign-In / Signed-In Row */}
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)]">
              {currentUser ? (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {(currentUser.displayName || currentUser.email || 'U').slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-main)] truncate">
                        {currentUser.displayName || currentUser.email}
                      </p>
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold truncate">
                        {currentUser.email} · {currentFirmRole}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      handleGoogleSignOut();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--text-main)]">CA Saarthi AI Workspace</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                      Sync GSTIN clients, Tally XML &amp; bills
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      handleGoogleSignIn(false);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Sign In
                  </button>
                </>
              )}
            </div>

            {/* Active Client Workspace Selector */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <span>Active Client Workspace</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    handleOpenWorkspaceTab('clients_team');
                  }}
                  className="text-indigo-600 dark:text-indigo-400 font-semibold cursor-pointer"
                >
                  + Manage Clients
                </button>
              </div>
              <div className="flex items-center gap-2 bg-[var(--bg-subtle)] px-3 py-2.5 rounded-xl border border-[var(--border-color)]">
                <Briefcase className="w-4 h-4 text-indigo-500 shrink-0" />
                <select
                  aria-label="Select Active Client Workspace Mobile"
                  value={activeClientId}
                  onChange={(e) => {
                    const chosen = clients.find((c) => c.id === e.target.value);
                    handleSwitchActiveClient(
                      e.target.value,
                      chosen ? `Switched workspace to "${chosen.name}" (${chosen.financialYear})` : undefined
                    );
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full bg-transparent text-xs font-semibold text-[var(--text-main)] focus:outline-none truncate"
                >
                  {clients.filter((c) => !c.archived || c.id === activeClientId).length === 0 ? (
                    <option value={DEFAULT_CLIENT_ID} className="bg-[var(--bg-card)] text-[var(--text-main)]">
                      {DEFAULT_CLIENT_PROFILE.name} ({DEFAULT_CLIENT_PROFILE.financialYear})
                    </option>
                  ) : (
                    clients
                      .filter((c) => !c.archived || c.id === activeClientId)
                      .map((c) => (
                        <option key={c.id} value={c.id} className="bg-[var(--bg-card)] text-[var(--text-main)]">
                          {c.name} ({c.financialYear})
                        </option>
                      ))
                  )}
                </select>
              </div>
            </div>

            {/* Site Navigation Links */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                {currentPath === '/hi' || currentPath.startsWith('/hi/') ? 'पेज और संसाधन' : 'Pages & Resources'}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(currentPath === '/hi' || currentPath.startsWith('/hi/')
                  ? [
                      { path: '/hi', label: 'होम' },
                      { path: '/app', label: 'वर्कस्पेस' },
                      { path: '/hi/pricing', label: 'प्राइसिंग' },
                      { path: '/blog', label: 'CA ब्लॉग' },
                      { path: '/api-docs', label: 'REST API' },
                      { path: '/contact', label: 'डेमो बुक करें' },
                    ]
                  : [
                      { path: '/', label: 'Home' },
                      { path: '/app', label: 'Workspace' },
                      { path: '/pricing', label: 'Pricing' },
                      { path: '/blog', label: 'CA Blog' },
                      { path: '/api-docs', label: 'REST API' },
                      { path: '/contact', label: 'Book Demo' },
                    ]
                ).map((navItem) => {
                  const isActive =
                    navItem.path === '/blog'
                      ? currentPath.startsWith('/blog')
                      : currentPath === navItem.path;
                  return (
                    <a
                      key={navItem.path}
                      href={navItem.path}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          setIsMobileMenuOpen(false);
                          navigateTo(navItem.path);
                        }
                      }}
                      className={`px-3 py-2.5 rounded-xl text-xs font-semibold text-center border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-main)] border-[var(--border-color)]'
                      }`}
                    >
                      {navItem.label}
                    </a>
                  );
                })}
              </div>
            </div>

            {/* Mobile Accent Color Switcher */}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-color)]">
              <span className="text-xs font-semibold text-[var(--text-muted)]">UI Accent Theme</span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'teal', label: 'Teal', swatch: '#0D9488' },
                    { id: 'cobalt', label: 'Cobalt', swatch: '#2563EB' },
                    { id: 'copper', label: 'Copper', swatch: '#C2410C' },
                  ] as const
                ).map((acc) => {
                  const isSelected = accentTheme === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setAccentTheme(acc.id)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-main)] border-[var(--border-color)]'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: acc.swatch }}
                      />
                      <span>{acc.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 flex-1 space-y-8 sm:space-y-10">
        {/* Section 1: Hero Banner at the top of the root Homepage ('/' and '/hi') */}
        {(currentPath === '/' || currentPath === '/hi') && (
          <LedgerSutraHeroBanner
            onOpenWorkspaceTab={handleOpenWorkspaceTab}
            onTriggerUpload={() => fileInputRef.current?.click()}
            onNavigate={navigateTo}
            savedBillsCount={savedBills.length}
            currentPath={currentPath}
          />
        )}

        {/* Render Dedicated Marketing/SEO/Resource Page View when visiting non-root / non-app routes */}
        {currentPath !== '/' && currentPath !== '/hi' && currentPath !== '/app' && (
          <LedgerSutraRouteView
            currentPath={currentPath}
            onNavigate={navigateTo}
            onOpenWorkspaceTab={handleOpenWorkspaceTab}
            savedBillsCount={savedBills.length}
            activePlanId={activePlanId}
            isSignedIn={Boolean(currentUser)}
            activatingPlanId={activatingPlanId}
            onSelectSubscriptionPlan={handleSelectSubscriptionPlan}
          />
        )}

        {/* On standalone informational, pricing, trust, legal, blog, and /hi routes, defer the heavy live workspace behind a lightweight CTA so page-specific or localized Hindi content stays primary */}
        {(currentPath === '/hi' ||
          currentPath.startsWith('/blog') ||
          currentPath.startsWith('/resources') ||
          currentPath === '/pricing' ||
          currentPath === '/hi/pricing' ||
          currentPath === '/features' ||
          currentPath === '/hi/features' ||
          currentPath === '/how-it-works' ||
          currentPath === '/security' ||
          currentPath === '/privacy' ||
          currentPath === '/data-deletion' ||
          currentPath === '/terms' ||
          currentPath === '/about' ||
          currentPath === '/api-docs' ||
          currentPath === '/faq' ||
          currentPath === '/contact') &&
          !mountWorkspaceOnBlog && (
            <section
              id="live-ocr-workspace"
              className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 scroll-mt-20"
            >
              <div className="space-y-1.5 max-w-2xl">
                <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  {currentPath === '/hi' || currentPath.startsWith('/hi/')
                    ? 'इंटरैक्टिव CA इनवॉइस OCR और TallyPrime सैंडबॉक्स'
                    : 'Interactive CA Invoice OCR & TallyPrime Sandbox'}
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-main)]">
                  {currentPath === '/hi' || currentPath.startsWith('/hi/')
                    ? 'क्या आप GSTIN सत्यापन, TallyPrime XML एक्सपोर्ट या GSTR-2B मिलान का परीक्षण करना चाहते हैं?'
                    : 'Ready to test GSTIN validation, Tally XML export, or GSTR-2B matching?'}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                  {currentPath === '/hi' || currentPath.startsWith('/hi/')
                    ? '15-अंकीय GSTIN Mod-36 चेकसम सत्यापित करने और TallyPrime XML वाउचर एक्सपोर्ट करने के लिए हमारे लाइव वर्कस्पेस में परचेस PDF या फोटो बिल अपलोड करें।'
                    : 'Upload a purchase PDF or image bill in our live workspace to verify 15-digit GSTIN Mod-36 checksums and export TallyPrime XML vouchers.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMountWorkspaceOnBlog(true)}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
                >
                  {currentPath === '/hi' || currentPath.startsWith('/hi/')
                    ? 'लाइव वर्कस्पेस आज़माएं'
                    : 'Try the live workspace'}
                </button>
                <a
                  href="/app"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                      e.preventDefault();
                      handleOpenWorkspaceTab('scanner', 'ca_mode');
                    }
                  }}
                  className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-elevated)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
                >
                  {currentPath === '/hi' || currentPath.startsWith('/hi/')
                    ? 'पूर्ण वर्कस्पेस खोलें (/app) →'
                    : 'Open Full Workspace (/app) →'}
                </a>
              </div>
            </section>
          )}

        {/* LIVE INTERACTIVE OCR, GST VALIDATION & EXCEL WORKSPACE (hidden on 404 / 410 routes, and deferred on standalone informational/blog/hi routes until requested) */}
        {currentRouteAudit.routeKind !== 'obsolete_gone' &&
          currentRouteAudit.routeKind !== 'not_found' &&
          (!(
            currentPath === '/hi' ||
            currentPath.startsWith('/blog') ||
            currentPath.startsWith('/resources') ||
            currentPath === '/pricing' ||
            currentPath === '/hi/pricing' ||
            currentPath === '/features' ||
            currentPath === '/hi/features' ||
            currentPath === '/how-it-works' ||
            currentPath === '/security' ||
            currentPath === '/privacy' ||
            currentPath === '/data-deletion' ||
            currentPath === '/terms' ||
            currentPath === '/about' ||
            currentPath === '/api-docs' ||
            currentPath === '/faq' ||
            currentPath === '/contact'
          ) ||
            mountWorkspaceOnBlog) && (
        <div id="live-ocr-workspace" className="space-y-4 sm:space-y-5 scroll-mt-16 sm:scroll-mt-20">
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[var(--border-color)] pb-3.5">
              <div className="flex items-start sm:items-center gap-2.5">
                <ScanLine className="w-4 h-4 text-indigo-500 shrink-0 mt-1 sm:mt-0" />
                {currentPath === '/app' ? (
                  <h1 className="font-display text-sm sm:text-lg font-bold tracking-tight leading-snug">
                    {BRAND_NAME} Live Invoice OCR, GST Audit &amp; Tally Command Center
                  </h1>
                ) : (
                  <h2 className="font-display text-sm sm:text-lg font-bold tracking-tight leading-snug">
                    {BRAND_NAME} Live Invoice OCR, GST Audit &amp; Tally Command Center
                  </h2>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-[var(--text-muted)]">
                {currentUser ? (
                  <span className="font-medium tabular-nums">
                    Account History ({currentUser.email}) ·{' '}
                    <strong className="text-[var(--text-main)]">{savedBills.length} Bills</strong> ·{' '}
                    <strong className="text-[var(--text-main)]">{savedDocuments.length} Docs</strong>
                  </span>
                ) : (
                  <span className="tabular-nums">
                    Guest Session ({savedBills.length} Bills) ·{' '}
                    <button
                      onClick={() => setIsSignInModalOpen(true)}
                      disabled={isSigningIn}
                      className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Sign in to save history →
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => navigateTo('/pricing')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activePlanId === 'enterprise'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : activePlanId === 'pro'
                      ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                      : 'bg-[var(--bg-subtle)] border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  {SUBSCRIPTION_PLANS[activePlanId].shortLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setIsTallyModalOpen(true)}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Export Tally XML ({filteredBills.length})
                </button>
                {currentPath !== '/app' && (
                  <a
                    href="/app"
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        navigateTo('/app');
                      }
                    }}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Focus Mode (/app) →
                  </a>
                )}
              </div>
            </div>

            {/* Upper Live Client Financial KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {(() => {
                const currentClientObj =
                  clients.find((c) => c.id === activeClientId) || DEFAULT_CLIENT_PROFILE;
                const totalTaxable = filteredBills.reduce(
                  (acc, b) => acc + (Number(b.subtotal) || 0),
                  0
                );
                const totalGst = filteredBills.reduce(
                  (acc, b) => acc + (Number(b.taxAmount) || 0),
                  0
                );
                const pendingReviewCount = filteredBills.filter(
                  (b) => b.needsReview || b.approvalStatus === 'Pending Review'
                ).length;

                return (
                  <>
                    <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-2.5 sm:px-3.5 sm:py-2.5 min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-medium text-[var(--text-muted)] truncate">
                        Active Client Workspace
                      </p>
                      <p className="font-display text-xs sm:text-sm font-bold text-[var(--text-main)] truncate mt-0.5">
                        {currentClientObj.name}
                      </p>
                      <p className="text-[10px] sm:text-[11px] font-mono text-[var(--text-muted)] tabular-nums truncate">
                        {currentClientObj.gstin || 'GSTIN Unassigned'} · {currentClientObj.financialYear}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-2.5 sm:px-3.5 sm:py-2.5 min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-medium text-[var(--text-muted)] truncate">
                        Client Register Volume
                      </p>
                      <p className="font-mono text-sm sm:text-base font-bold text-[var(--text-main)] tabular-nums truncate mt-0.5">
                        {filteredBills.length} Invoices
                      </p>
                      <p className="text-[10px] sm:text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                        {pendingReviewCount > 0
                          ? `${pendingReviewCount} flagged for CA review`
                          : 'All bills audit-verified'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-2.5 sm:px-3.5 sm:py-2.5 min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-medium text-[var(--text-muted)] truncate">
                        Total Taxable Value
                      </p>
                      <p className="font-mono text-sm sm:text-base font-bold text-[var(--text-main)] tabular-nums truncate mt-0.5">
                        ₹{totalTaxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                      <p className="text-[10px] sm:text-[11px] text-[var(--text-muted)] truncate">
                        Purchase ledger debit base
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-2.5 sm:px-3.5 sm:py-2.5 min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-medium text-[var(--text-muted)] truncate">
                        Total GST / Book ITC
                      </p>
                      <p className="font-mono text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums truncate mt-0.5">
                        ₹{totalGst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                      <p className="text-[10px] sm:text-[11px] text-[var(--text-muted)] truncate">
                        CGST + SGST + IGST input credit
                      </p>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Unified Single-Line Workspace Navigation Bar */}
            <nav
              aria-label="Workspace tool tabs"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
            >
              {[
                { id: 'scanner' as const, label: 'Scan & Audit', icon: ScanLine, locked: false },
                { id: 'master_sheet' as const, label: `Master Sheet (${savedBills.length})`, icon: FileSpreadsheet, locked: false },
                {
                  id: 'gstr2b' as const,
                  label: 'GSTR-2B Match',
                  icon: ShieldCheck,
                  locked: !hasPlanEntitlement(activePlanId, 'gstr2bReconciliation'),
                },
                { id: 'clients_team' as const, label: 'Clients & Team', icon: Briefcase, locked: false },
                { id: 'accuracy_api' as const, label: 'QA & API Keys', icon: Code2, locked: false },
                { id: 'dashboard' as const, label: 'Analytics', icon: LayoutDashboard, locked: false },
                { id: 'history' as const, label: 'Raw Text', icon: Database, locked: false },
              ].map((t) => {
                const Icon = t.icon;
                const isActive = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-color)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.label}</span>
                    {t.locked && <Lock className="w-3 h-3 opacity-75 shrink-0" />}
                  </button>
                );
              })}
            </nav>
          </div>
        {activeTab === 'scanner' && (
          <div className="space-y-5 sm:space-y-6">
            {/* Top Action Bar: Mode Switcher (Normal User vs CA) + File Upload */}
            <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)] p-3.5 sm:p-5 shadow-xs space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[var(--text-muted)]">Select Mode:</span>
                    <button
                      onClick={() => handleSwitchUserMode('normal_user')}
                      className={`w-full sm:w-auto flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        userMode === 'normal_user'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="sm:hidden">Normal User Mode (1 Row / Bill)</span>
                      <span className="hidden sm:inline">Normal User Mode (1 Row per Bill + Grocery Product Columns)</span>
                    </button>
                    <button
                      onClick={() => handleSwitchUserMode('ca_mode')}
                      className={`w-full sm:w-auto flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        userMode === 'ca_mode'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      <Briefcase className="w-3.5 h-3.5 shrink-0" />
                      <span className="sm:hidden">CA / GST Audit Mode</span>
                      <span className="hidden sm:inline">CA / GST Audit Mode (Specific GST Columns)</span>
                    </button>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] pt-0.5 leading-relaxed">
                    {userMode === 'normal_user'
                      ? 'Normal User Mode: Each uploaded bill creates 1 single row (Bill Name, Date, Bill No, Shop Name & Total Cost). If a bill has multiple products (like Grocery Shopping), Product 1, Product 2... columns expand automatically!'
                      : 'CA Mode: Extracts specific accounting columns (Bill Name, Date, Invoice No, Seller GSTIN, Taxable Value, CGST, SGST, IGST & Grand Total) and merges multiple bills into one Excel sheet.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
                  <input
                    id="workspace-bill-upload-input"
                    aria-label="Upload PDF or image purchase bills"
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isProcessing}
                    className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm shadow-indigo-500/20 transition-all cursor-pointer"
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>{uploadedFileName ? 'Upload Next PDF / Image Bill' : 'Upload PDF / Image Bill'}</span>
                  </button>

                  <input
                    id="workspace-excel-append-input"
                    aria-label="Select an existing Excel or CSV file to append bills"
                    ref={excelImportInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleImportExistingExcel}
                    className="hidden"
                  />
                  <button
                    onClick={() => excelImportInputRef.current?.click()}
                    className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-400 border border-emerald-600/30 text-xs font-semibold transition-all cursor-pointer"
                    title="Select an existing Excel sheet to append newly scanned bills into it"
                  >
                    <FilePlus2 className="w-4 h-4 shrink-0" />
                    <span>Append to Existing Excel (.xlsx)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Guided Upload -> Scan -> Review & Export Strip for Faster CA Turnaround */}
            <GuidedUploadToReviewRail
              stage={
                isProcessing
                  ? 'scanning'
                  : previewImages.length > 0 || uploadedFileName || extractedText.trim().length > 0
                  ? !activePersistenceGate.blocked && sellerGstin.trim() && invoiceNumber.trim()
                    ? 'ready'
                    : 'review'
                  : 'upload'
              }
              onStepClick={(step) => {
                if (step === 'upload') {
                  if (!isProcessing) fileInputRef.current?.click();
                } else if (step === 'review') {
                  document.getElementById('workspace-bill-review-card')?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start',
                  });
                }
              }}
            />

            {/* Dedicated Batch Invoice Upload & File Processing Queue Section */}
            <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)] p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-color)] pb-3.5">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-500 border border-indigo-500/20 flex items-center justify-center shrink-0">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold tracking-tight">
                        Batch Invoice Upload &amp; File Processing Queue
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-muted)] border border-[var(--border-color)]">
                        {
                          batchQueue.filter(
                            (q) => q.status === 'completed' || q.status === 'completed_with_warnings'
                          ).length
                        }{' '}
                        / {batchQueue.length} Completed
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      Drop or select multiple PDF (up to 10 pages per file), JPG, or PNG invoices together. Track individual page-level OCR &amp; GST extraction progress in real time.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="workspace-batch-upload-input"
                    aria-label="Select multiple PDF, JPG, JPEG, PNG, or WEBP invoices for batch processing"
                    ref={batchFileInputRef}
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    onClick={() => batchFileInputRef.current?.click()}
                    disabled={isProcessing}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-all cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Select Multiple Invoices
                  </button>
                  <button
                    onClick={handleLoadSampleBatchQueue}
                    disabled={isProcessing}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-indigo-500/10 hover:text-indigo-500 disabled:opacity-50 text-xs font-semibold border border-[var(--border-color)] transition-all cursor-pointer"
                    title="Generate and scan 3 sample GST & retail invoices in batch mode"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    Run Demo Batch (3 Invoices)
                  </button>
                  {batchQueue.some((q) => q.status === 'error') && (
                    <button
                      onClick={handleRetryAllFailedQueueItems}
                      disabled={isProcessing}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 border border-amber-500/30 text-xs font-semibold transition-all cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry Failed
                    </button>
                  )}
                  {batchQueue.some(
                    (q) => q.status === 'completed' || q.status === 'completed_with_warnings'
                  ) && (
                    <button
                      onClick={handleClearCompletedQueueItems}
                      disabled={isProcessing}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-color)] text-xs font-semibold transition-all cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      Clear Completed
                    </button>
                  )}
                  {batchQueue.length > 0 && (
                    <button
                      onClick={handleClearAllQueueItems}
                      disabled={isProcessing}
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-rose-500/10 text-[var(--text-muted)] hover:text-rose-500 disabled:opacity-40 border border-[var(--border-color)] text-xs font-semibold transition-all cursor-pointer"
                      title="Clear all items from queue"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear All
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-File Drag & Drop Zone */}
              <div
                {...batchScanOverlay.containerProps}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  batchScanOverlay.dismiss();
                  if (!isProcessing) setIsBatchDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsBatchDragOver(false);
                }}
                onDrop={handleBatchDrop}
                onClick={() => {
                  batchScanOverlay.dismiss();
                  if (!isProcessing) batchFileInputRef.current?.click();
                }}
                className={`relative overflow-hidden rounded-xl border-2 border-dashed p-4 sm:p-5 transition-all cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-4 ${
                  isBatchDragOver
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-[var(--border-color)] hover:border-indigo-500/60 bg-[var(--bg-subtle)]/60'
                }`}
              >
                <CaSaarthiScanOverlay
                  visible={batchScanOverlay.visible}
                  onDismiss={batchScanOverlay.dismiss}
                  mode="batch"
                  roundedClassName="rounded-[10px]"
                />
                <div className="flex items-center gap-3.5 text-center sm:text-left flex-col sm:flex-row">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-bold">
                      Drag &amp; drop multiple invoice PDFs or images here, or click to browse
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Supports multi-select (.PDF up to 10 pages, .JPG, .JPEG, .PNG up to 20 MB per file) • Auto-merges into Master Excel Sheet
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono tabular-nums px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-muted)] font-semibold">
                    PDF (1–10 Pages) • JPG • PNG
                  </span>
                </div>
              </div>

              {/* Batch Queue Progress Summary & Individual File Queue Rows */}
              {batchQueue.length > 0 && (
                <div className="space-y-3 pt-1">
                  {/* Overall Batch Progress Bar & Metrics */}
                  {(() => {
                    const totalFiles = batchQueue.length;
                    const completedFiles = batchQueue.filter((q) => q.status === 'completed').length;
                    const warningFiles = batchQueue.filter(
                      (q) => q.status === 'completed_with_warnings'
                    ).length;
                    const processingFiles = batchQueue.filter((q) => q.status === 'processing').length;
                    const queuedFiles = batchQueue.filter((q) => q.status === 'queued').length;
                    const errorFiles = batchQueue.filter((q) => q.status === 'error').length;
                    const overallPercent = Math.round(
                      batchQueue.reduce((sum, q) => sum + q.progress, 0) / Math.max(1, totalFiles)
                    );
                    const batchTotalAmount = batchQueue.reduce(
                      (sum, q) => sum + (q.extractedSummary?.grandTotal || 0),
                      0
                    );

                    return (
                      <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)] p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-bold">
                              Overall Batch Progress:{' '}
                              <span className="font-mono tabular-nums text-indigo-500">{overallPercent}%</span>
                            </span>
                            <span className="text-[var(--text-muted)] font-mono tabular-nums">
                              Total: <strong>{totalFiles}</strong>
                            </span>
                            <span className="text-emerald-500 font-mono tabular-nums font-semibold">
                              Done: {completedFiles}
                            </span>
                            {warningFiles > 0 && (
                              <span className="text-amber-500 font-mono tabular-nums font-semibold">
                                Completed with Warnings: {warningFiles}
                              </span>
                            )}
                            {(processingFiles > 0 || queuedFiles > 0) && (
                              <span className="text-indigo-500 font-mono tabular-nums font-semibold">
                                Active/Queued: {processingFiles + queuedFiles}
                              </span>
                            )}
                            {errorFiles > 0 && (
                              <span className="text-rose-500 font-mono tabular-nums font-semibold">
                                Failed: {errorFiles}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            {batchTotalAmount > 0 && (
                              <span className="text-xs font-bold font-mono tabular-nums text-emerald-500">
                                Batch Total: ₹{batchTotalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            )}
                            {(completedFiles > 0 || warningFiles > 0) && (
                              <button
                                onClick={() => setActiveTab('master_sheet')}
                                className="text-xs font-bold text-indigo-500 hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <FileSpreadsheet className="w-3.5 h-3.5" />
                                View in Excel Sheet →
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="w-full h-2 bg-[var(--bg-card)] rounded-full overflow-hidden border border-[var(--border-color)]">
                          <div
                            className="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
                            style={{ width: `${overallPercent}%` }}
                          />
                        </div>
                      </div>
                    );
                  })()}

                  {/* Individual File Queue List */}
                  <div className="max-h-[380px] overflow-y-auto space-y-2 pr-1">
                    {batchQueue.map((item, idx) => {
                      const isItemScanning = item.status === 'processing';
                      const isItemDone = item.status === 'completed';
                      const isItemWarning = item.status === 'completed_with_warnings';
                      const isItemError = item.status === 'error';

                      return (
                        <div
                          key={item.id}
                          className={`rounded-xl border p-3 transition-all ${
                            isItemScanning
                              ? 'border-indigo-500/50 bg-indigo-500/5'
                              : isItemWarning
                              ? 'border-amber-500/40 bg-amber-500/5'
                              : isItemDone
                              ? 'border-emerald-500/25 bg-[var(--bg-subtle)]/50'
                              : isItemError
                              ? 'border-rose-500/40 bg-rose-500/5'
                              : 'border-[var(--border-color)] bg-[var(--bg-subtle)]/30'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] w-5 shrink-0">
                                #{idx + 1}
                              </span>
                              <span
                                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                                  item.fileType === 'PDF'
                                    ? 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20'
                                    : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                                }`}
                              >
                                {item.fileType}
                              </span>
                              <span className="text-xs font-bold truncate" title={item.fileName}>
                                {item.fileName}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                                ({item.fileSize})
                              </span>
                              {item.totalPages && item.totalPages > 1 && (
                                <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-color)] text-indigo-500">
                                  Page {item.currentPageNumber || item.totalPages} of {item.totalPages}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isItemScanning && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-500">
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                  {item.pageStates?.some((p) => p.status === 'Retrying')
                                    ? 'Retrying Page'
                                    : 'Scanning'}
                                </span>
                              )}
                              {isItemDone && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-500">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {item.savedToMaster ? 'Saved to Sheet' : 'Review Required'}
                                </span>
                              )}
                              {isItemWarning && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-500">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  {item.persistenceOutcome === 'save_blocked'
                                    ? 'Save Blocked — Review'
                                    : item.persistenceOutcome === 'partially_completed'
                                    ? 'Partially Completed'
                                    : 'Manual Review Required'}
                                </span>
                              )}
                              {isItemError && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-500">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  Failed
                                </span>
                              )}
                              {item.status === 'queued' && (
                                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                                  Queued
                                </span>
                              )}

                              <span className="text-xs font-mono tabular-nums font-bold w-10 text-right">
                                {item.progress}%
                              </span>

                              {(isItemError || isItemWarning) && !isProcessing && (
                                <button
                                  onClick={() => handleRetryQueueItem(item.id)}
                                  className="px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 text-[11px] font-semibold border border-amber-500/20 cursor-pointer"
                                  title="Retry scanning this invoice"
                                >
                                  Retry
                                </button>
                              )}

                              {!isItemScanning && (
                                <button
                                  onClick={() => handleRemoveQueueItem(item.id)}
                                  className="p-1 rounded-lg hover:bg-rose-500/10 text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer"
                                  title="Remove from queue"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Individual File Progress Bar */}
                          <div className="w-full h-2 bg-[var(--bg-card)] rounded-full overflow-hidden border border-[var(--border-color)]">
                            <div
                              className={`h-full transition-all duration-300 ${
                                isItemError
                                  ? 'bg-rose-500'
                                  : isItemWarning
                                  ? 'bg-amber-500'
                                  : isItemDone
                                  ? 'bg-emerald-500'
                                  : isItemScanning
                                  ? 'bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-500'
                                  : 'bg-slate-400/40'
                              }`}
                              style={{ width: `${Math.max(item.status === 'processing' ? 8 : 0, item.progress)}%` }}
                            />
                          </div>

                          {/* Stage Label & Extracted Summary */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mt-2 text-[11px]">
                            <span className="text-[var(--text-muted)] truncate" title={item.stageLabel}>
                              {item.stageLabel}
                            </span>
                            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px]">
                              {item.boundaryAnalysis &&
                                (item.boundaryAnalysis.hasMultipleInvoiceGroups ||
                                  item.boundaryAnalysis.hasQrMismatch ||
                                  item.boundaryAnalysis.hasMultipleInvoicesOnSamePage ||
                                  item.boundaryAnalysis.requiresManualReview) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!item.boundaryAnalysis) return;
                                      const isolated = selectBatchItemForInspection(
                                        {
                                          editorBoundaryAnalysis: activeBoundaryAnalysis,
                                          inspectedBatchItem,
                                        },
                                        {
                                          itemId: item.id,
                                          fileName: item.fileName,
                                          analysis: item.boundaryAnalysis,
                                        }
                                      );
                                      setInspectedBatchItem(isolated.inspectedBatchItem);
                                    }}
                                    className="font-sans text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20 cursor-pointer"
                                    title="Inspect preserved boundary & QR review details for this file (read-only preview)"
                                  >
                                    Inspect {item.boundaryAnalysis.proposedGroups.length} Draft Group
                                    {item.boundaryAnalysis.proposedGroups.length === 1 ? '' : 's'}
                                  </button>
                                )}
                              {item.extractedSummary && (
                                <>
                                  <span className="font-sans font-semibold text-[var(--text-main)] truncate max-w-[180px]">
                                    {item.extractedSummary.shopName}
                                  </span>
                                  <span className="text-[var(--text-muted)]">•</span>
                                  <span className="text-[var(--text-muted)]">
                                    #{item.extractedSummary.invoiceNumber}
                                  </span>
                                  <span className="text-[var(--text-muted)]">•</span>
                                  <span className="text-[var(--text-muted)]">
                                    {item.extractedSummary.itemCount}{' '}
                                    {item.extractedSummary.itemCount === 1 ? 'item' : 'items'}
                                  </span>
                                  <span className="text-[var(--text-muted)]">•</span>
                                  <span className="font-bold text-emerald-500">
                                    ₹
                                    {item.extractedSummary.grandTotal.toLocaleString('en-IN', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Page-by-Page Status Strip for Multipage PDFs */}
                          {item.pageStates && item.pageStates.length > 1 && (
                            <div className="mt-2 pt-2 border-t border-[var(--border-color)]/60 flex flex-wrap items-center gap-1.5">
                              {item.pageStates.map((ps) => {
                                const badgeTone =
                                  ps.status === 'Completed'
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                                    : ps.status === 'Needs Review'
                                    ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                    : ps.status === 'Retrying'
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/40'
                                    : ps.status === 'Failed'
                                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                    : ps.status === 'Processing'
                                    ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30'
                                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-color)]';
                                return (
                                  <span
                                    key={ps.pageNumber}
                                    title={ps.failureReason ? `Page ${ps.pageNumber}: ${ps.failureReason}` : `Page ${ps.pageNumber}: ${ps.status}`}
                                    className={`text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-md border ${badgeTone}`}
                                  >
                                    P{ps.pageNumber}: {ps.status}
                                    {ps.retryCount > 0 ? ` (Retry ${ps.retryCount})` : ''}
                                    {ps.status === 'Failed' && ps.failureReason ? ` — ${ps.failureReason}` : ''}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Interactive Scanning Progress Banner with Page-Level Progress & Recovery Strip */}
            {isProcessing && (
              <div className="bg-[var(--bg-card)] rounded-2xl border-2 border-indigo-500/40 p-5 shadow-lg animate-pulse-glow space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-600/15 border border-indigo-500/30 flex items-center justify-center text-indigo-500 shrink-0">
                      <RefreshCw className="w-6 h-6 animate-spin" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-indigo-500">
                          {batchStatusText || `Stage ${scanStepIndex + 1} of ${SCANNING_STEPS.length} (${ocrProgressPercent}%)`}
                        </span>
                        {activeTotalPages > 1 && (
                          <span className="text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-500 border border-indigo-500/25">
                            Page {activeCurrentPageNumber} of {activeTotalPages} • {ocrProgressPercent}%
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold mt-0.5">{SCANNING_STEPS[scanStepIndex]?.title}</h3>
                      <p className="text-xs text-[var(--text-muted)]">{SCANNING_STEPS[scanStepIndex]?.subtitle}</p>
                    </div>
                  </div>
                  <div className="w-full md:w-64">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--text-muted)] mb-1">
                      <span>
                        {activeTotalPages > 1
                          ? `Page ${activeCurrentPageNumber} / ${activeTotalPages}`
                          : 'Document Progress'}
                      </span>
                      <span className="font-bold text-indigo-500">{ocrProgressPercent}%</span>
                    </div>
                    <div className="w-full h-2.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-500 transition-all duration-300"
                        style={{ width: `${Math.max(15, ocrProgressPercent)}%` }}
                      />
                    </div>
                  </div>
                </div>

                {activePageStates.length > 0 && (
                  <div className="pt-2.5 border-t border-[var(--border-color)] flex flex-wrap items-center gap-1.5">
                    {activePageStates.map((ps) => {
                      const tone =
                        ps.status === 'Completed'
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                          : ps.status === 'Needs Review'
                          ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                          : ps.status === 'Retrying'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/40'
                          : ps.status === 'Failed'
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                          : ps.status === 'Processing'
                          ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-color)]';
                      return (
                        <span
                          key={ps.pageNumber}
                          className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md border ${tone}`}
                        >
                          Page {ps.pageNumber}: {ps.status}
                          {ps.retryCount > 0 ? ` (Retry ${ps.retryCount})` : ''}
                          {ps.failureReason ? ` — ${ps.failureReason}` : ''}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Post-Scan Multipage Page-Level Status & Completed with Warnings Summary */}
            {!isProcessing && activePageStates.length > 1 && (
              <div
                className={`rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  activeDocumentStatus === 'completed_with_warnings'
                    ? 'border-amber-500/40 bg-amber-500/5'
                    : 'border-emerald-500/25 bg-[var(--bg-card)]'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold">
                    Multipage PDF Result ({activePageStates.length} Pages):
                  </span>
                  {activeDocumentStatus === 'completed_with_warnings' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Completed with Warnings
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Completed ({activePageStates.length}/{activePageStates.length} pages)
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {activePageStates.map((ps) => {
                    const tone =
                      ps.status === 'Completed'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                        : ps.status === 'Needs Review'
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                        : ps.status === 'Failed'
                        ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-color)]';
                    return (
                      <span
                        key={ps.pageNumber}
                        title={ps.failureReason ? `Page ${ps.pageNumber}: ${ps.failureReason}` : `Page ${ps.pageNumber}: ${ps.status}`}
                        className={`text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-md border ${tone}`}
                      >
                        Page {ps.pageNumber}: {ps.status}
                        {ps.status === 'Failed' && ps.failureReason ? ` (${ps.failureReason})` : ''}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Read-Only Batch Queue Item Inspection Drawer (strictly isolated from active editor persistence gate) */}
            {!isProcessing && inspectedBatchItem && (
              <div className="rounded-2xl border border-indigo-500/40 bg-indigo-500/5 p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-indigo-700 dark:text-indigo-300">
                      Batch Queue Read-Only Inspection: {inspectedBatchItem.fileName} (
                      {inspectedBatchItem.analysis.proposedGroups.length}{' '}
                      {inspectedBatchItem.analysis.proposedGroups.length === 1 ? 'Draft Group' : 'Draft Groups'})
                    </span>
                    <span className="px-2 py-0.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                      Read-Only Batch Preview — Does Not Change Active Editor or Save Gate
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedBatchItem(null)}
                    className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] px-2 py-0.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] cursor-pointer"
                  >
                    Close Batch Preview
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {inspectedBatchItem.analysis.proposedGroups.map((group) => (
                    <div
                      key={group.groupId}
                      className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] p-3 space-y-1 text-xs"
                    >
                      <div className="font-semibold text-[var(--text-main)]">
                        Draft #{group.groupIndex + 1} · Pages {group.sourcePageNumbers.join(', ')}
                        {group.detectedHeaderSummary.invoiceNumber
                          ? ` (${group.detectedHeaderSummary.invoiceNumber})`
                          : ''}
                      </div>
                      {group.qrCandidates.length > 0 && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {group.qrOcrComparison.summaryMessage}
                        </div>
                      )}
                      {group.reviewReasons.length > 0 && (
                        <ul className="list-disc pl-4 text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                          {group.reviewReasons.slice(0, 3).map((r, rIdx) => (
                            <li key={rIdx}>{r}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Day 6 Transient Multi-Invoice Draft Groups & Independent e-Invoice QR Evidence */}
            {!isProcessing &&
              liveBoundaryAnalysis &&
              (activePersistenceGate.blocked ||
                liveBoundaryAnalysis.hasMultipleInvoiceGroups ||
                liveBoundaryAnalysis.requiresManualReview ||
                liveBoundaryAnalysis.proposedGroups.some((g) => g.qrCandidates.length > 0)) && (
                <div
                  className={`rounded-2xl border p-4 space-y-3 ${
                    activePersistenceGate.blocked ||
                    liveBoundaryAnalysis.hasQrMismatch ||
                    liveBoundaryAnalysis.hasMultipleInvoicesOnSamePage ||
                    liveBoundaryAnalysis.requiresManualReview
                      ? 'border-amber-500/40 bg-amber-500/5'
                      : 'border-[var(--border-color)] bg-[var(--bg-card)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">
                        Invoice Boundaries &amp; QR Evidence ({liveBoundaryAnalysis.proposedGroups.length}{' '}
                        {liveBoundaryAnalysis.proposedGroups.length === 1 ? 'Draft Group' : 'Draft Groups'})
                      </span>
                      <span className="px-2 py-0.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-muted)] text-[10px] font-semibold">
                        Draft Only — Not Auto-Saved / Not Auto-Approved
                      </span>
                      {activePersistenceGate.blocked && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-semibold text-[10px]">
                          <AlertTriangle className="w-3 h-3" />
                          Save &amp; Approval Blocked Pending Review
                        </span>
                      )}
                      {!activePersistenceGate.blocked && liveBoundaryAnalysis.requiresManualReview && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold text-[10px]">
                          <AlertTriangle className="w-3 h-3" />
                          Needs Review
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsBoundaryBannerCollapsed((prev) => !prev)}
                      className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] px-2 py-0.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] cursor-pointer"
                    >
                      {isBoundaryBannerCollapsed ? 'Expand Details' : 'Collapse Details'}
                    </button>
                  </div>

                  {activePersistenceGate.blocked && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                      <div className="font-bold">{activePersistenceGate.userFacingMessage}</div>
                      {liveBoundaryAnalysis.hasMultipleInvoiceGroups && (
                        <p className="text-[11px] opacity-90">
                          Original PDF pages ({liveBoundaryAnalysis.preservedPageNumbers.join(', ')}) and
                          all page-level OCR evidence remain preserved below for review. The editor preview
                          below is NOT split into individual invoices yet — upload each invoice separately
                          before saving to the Master Sheet.
                        </p>
                      )}
                    </div>
                  )}

                  {!isBoundaryBannerCollapsed && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {liveBoundaryAnalysis.proposedGroups.map((group) => (
                        <div
                          key={group.groupId}
                          className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] p-3 space-y-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="font-semibold text-[var(--text-main)]">
                              Draft #{group.groupIndex + 1} · Pages {group.sourcePageNumbers.join(', ')}
                              {group.detectedHeaderSummary.invoiceNumber
                                ? ` (${group.detectedHeaderSummary.invoiceNumber})`
                                : ''}
                            </div>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                                group.needsReview
                                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                              }`}
                            >
                              {group.needsReview ? 'Needs Review' : group.boundaryDecision.replace(/_/g, ' ')}
                            </span>
                          </div>

                          {group.qrCandidates.length > 0 && (
                            <div
                              className={`rounded-lg border p-2 text-[11px] space-y-1 ${
                                group.qrOcrComparison.status === 'mismatch' ||
                                group.qrOcrComparison.status === 'multiple_irp_qrs'
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                                  : 'border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-main)]'
                              }`}
                            >
                              <div className="font-semibold">{group.qrOcrComparison.summaryMessage}</div>
                              {group.qrOcrComparison.conflictingFields.length > 0 && (
                                <ul className="list-disc pl-4 space-y-0.5">
                                  {group.qrOcrComparison.conflictingFields.map((c) => (
                                    <li key={c.field}>
                                      <span className="font-mono">{c.field}</span>: Printed OCR &ldquo;{c.printedValue}&rdquo; vs QR &ldquo;{c.qrValue}&rdquo;
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}

                          {group.reviewReasons.length > 0 && (
                            <ul className="list-disc pl-4 text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                              {group.reviewReasons.slice(0, 3).map((r, rIdx) => (
                                <li key={rIdx}>{r}</li>
                              ))}
                            </ul>
                          )}

                          {previewImages.length > 0 && group.sourcePageNumbers[0] && (
                            <button
                              type="button"
                              onClick={() =>
                                setActivePageIndex(
                                  Math.max(0, Math.min(previewImages.length - 1, group.sourcePageNumbers[0] - 1))
                                )
                              }
                              className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              {liveBoundaryAnalysis.hasMultipleInvoiceGroups
                                ? `Preview Page ${group.sourcePageNumbers[0]} (viewer only — editor is not split)`
                                : `Jump viewer to Page ${group.sourcePageNumbers[0]}`}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

            {/* Visible Extraction Fallback / Timeout / Page-Cap Notices */}
            {!isProcessing && extractionNotices.length > 0 && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Extraction Notice — Manual Verification Recommended</span>
                  </div>
                  <ul className="space-y-1 text-[var(--text-main)] list-disc pl-4">
                    {extractionNotices.map((notice, idx) => (
                      <li key={idx}>{notice}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setExtractionNotices([])}
                  className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] px-2 py-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Main 2-Column Workspace: Left = Visual Preview + Exact Text, Right = Bill Summary & Items */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* LEFT COLUMN (5 cols): Document Preview & 100% Exact Text Output */}
              <div className="lg:col-span-5 space-y-5">
                <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)] overflow-hidden shadow-xs">
                  <div className="px-4 py-3 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-subtle)]">
                    <div className="flex items-center gap-2">
                      <Eye className="w-4 h-4 text-indigo-500" />
                      <span className="text-xs font-bold">Document Preview</span>
                      {uploadedFileName && (
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-500 font-medium truncate max-w-[180px]">
                          {uploadedFileName}
                        </span>
                      )}
                    </div>

                    {previewImages.length > 1 && (
                      <div className="flex items-center gap-1.5 bg-[var(--bg-card)] px-2 py-1 rounded-lg border border-[var(--border-color)]">
                        <button
                          onClick={() => setActivePageIndex((p) => Math.max(0, p - 1))}
                          disabled={activePageIndex === 0}
                          className="p-0.5 disabled:opacity-40 hover:text-indigo-500 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[11px] font-bold">
                          Page {activePageIndex + 1} / {previewImages.length}
                        </span>
                        <button
                          onClick={() => setActivePageIndex((p) => Math.min(previewImages.length - 1, p + 1))}
                          disabled={activePageIndex === previewImages.length - 1}
                          className="p-0.5 disabled:opacity-40 hover:text-indigo-500 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-[var(--bg-subtle)]">
                    {!currentPreviewImg ? (
                      <div
                        {...singleScanOverlay.containerProps}
                        onClick={() => {
                          singleScanOverlay.dismiss();
                          fileInputRef.current?.click();
                        }}
                        className="relative overflow-hidden border-2 border-dashed border-[var(--border-color)] hover:border-indigo-500/60 rounded-2xl p-8 text-center cursor-pointer transition-all bg-[var(--bg-card)]"
                      >
                        <CaSaarthiScanOverlay
                          visible={singleScanOverlay.visible}
                          onDismiss={singleScanOverlay.dismiss}
                          mode="single"
                          roundedClassName="rounded-[14px]"
                        />
                        <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center mx-auto mb-3">
                          <Upload className="w-6 h-6" />
                        </div>
                        <h3 className="text-sm font-bold">Click to Upload PDF or Image Bill</h3>
                        <p className="text-xs text-[var(--text-muted)] mt-1">
                          Upload 1st, 2nd, or multiple PDFs/Images back-to-back without reloading
                        </p>
                      </div>
                    ) : (
                      <BillImageViewer
                        src={currentPreviewImg}
                        alt="Document page preview"
                        isProcessing={isProcessing}
                        pageIndex={activePageIndex}
                        totalPages={previewImages.length}
                        onPrevPage={() => setActivePageIndex((p) => Math.max(0, p - 1))}
                        onNextPage={() =>
                          setActivePageIndex((p) => Math.min(previewImages.length - 1, p + 1))
                        }
                      />
                    )}
                  </div>
                </div>

                {/* 100% Exact Verbatim Extracted Text Box */}
                <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)] p-4 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-indigo-500" />
                        Exact Image / PDF to Text Output
                      </h3>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Instant text extraction — copy or download as .TXT
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={handleDeepReScanExactText}
                        disabled={previewImages.length === 0 || isProcessing}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20 disabled:opacity-40 text-[11px] font-semibold border border-indigo-500/20 cursor-pointer"
                        title="Re-scan visual page image with High-DPI AI Vision OCR"
                      >
                        <Sparkles className="w-3 h-3" /> Deep Enhance Text
                      </button>
                      <button
                        onClick={() => handleCopyText(extractedText)}
                        disabled={!extractedText.trim()}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-indigo-500/10 hover:text-indigo-500 disabled:opacity-40 text-[11px] font-semibold border border-[var(--border-color)] cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copy Text
                      </button>
                      <button
                        onClick={() =>
                          handleExportTxt(
                            extractedText,
                            `${(uploadedFileName || 'Document').replace(/\.[^.]+$/, '')}_Exact_Text.txt`
                          )
                        }
                        disabled={!extractedText.trim()}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-indigo-500/10 hover:text-indigo-500 disabled:opacity-40 text-[11px] font-semibold border border-[var(--border-color)] cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> .TXT
                      </button>
                    </div>
                  </div>

                  <textarea
                    value={extractedText}
                    onChange={(e) => setExtractedText(e.target.value)}
                    rows={11}
                    placeholder="Upload any PDF or Image above — complete readable text will appear here..."
                    className="w-full rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)] p-3 font-mono text-xs leading-relaxed focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* RIGHT COLUMN (7 cols): Bill Details & Expandable Product Columns */}
              <div id="workspace-bill-review-card" className="lg:col-span-7 space-y-5 scroll-mt-20">
                <div
                  className={`bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)] p-5 shadow-xs space-y-5 ${
                    !isProcessing &&
                    (activeDocumentStatus === 'completed' ||
                      activeDocumentStatus === 'completed_with_warnings')
                      ? 'saarthi-review-ready-ring'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                        <Layers className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold">
                            {userMode === 'normal_user'
                              ? 'Bill Summary & Grocery/Product Details'
                              : 'CA GST Bill & Dynamic NoSQL Fields'}
                          </h3>
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                            1 Bill = 1 Row in Excel
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)]">
                          {billItems.length > 1
                            ? `Multiple products detected (${billItems.length} items) — Product 1..Product ${billItems.length} columns automatically added!`
                            : 'Single-cost bill — only Bill Name, Date, Shop Name & Total Cost are added without extra rows.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setShowNoSqlJsonModal(true)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-indigo-500/10 text-[11px] font-semibold border border-[var(--border-color)] cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5 text-indigo-500" /> NoSQL JSON
                      </button>
                      <button
                        onClick={() => setActiveTab('master_sheet')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 text-xs font-bold shadow-xs cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        View Merged Excel Sheet ({savedBills.length} Bills)
                      </button>
                    </div>
                  </div>

                  {/* Quick-Review Action Strip (Save or Upload Next Without Scrolling) */}
                  {(previewImages.length > 0 || uploadedFileName || extractedText.trim().length > 0) && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                        <span className="text-[var(--text-muted)]">
                          GSTIN:{' '}
                          <strong className={sellerGstin.trim() ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                            {sellerGstin.trim() ? sellerGstin.trim().slice(0, 15) : 'Missing'}
                          </strong>
                        </span>
                        <span className="text-[var(--text-muted)]">
                          Inv: <strong className="text-[var(--text-main)]">{invoiceNumber.trim() || '—'}</strong>
                        </span>
                        <span className="text-[var(--text-muted)]">
                          Total:{' '}
                          <strong className="text-indigo-600 dark:text-indigo-400">
                            ₹{effectiveSaveGrandTotal.toFixed(2)}
                          </strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isProcessing}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)] text-[var(--text-main)] border border-[var(--border-color)] text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Upload Next</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveCurrentToMasterSheet}
                          disabled={isProcessing}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                            activePersistenceGate.blocked
                              ? 'bg-amber-600 hover:bg-amber-700'
                              : 'bg-indigo-600 hover:bg-indigo-700'
                          }`}
                        >
                          {activePersistenceGate.blocked ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          <span>{activePersistenceGate.blocked ? 'Needs Review' : 'Save Row'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Core Bill Identification Fields (Which Bill, Date, Bill No, Shop Name, GSTIN) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                        Bill / File Name
                      </label>
                      <input
                        type="text"
                        value={uploadedFileName || ''}
                        onChange={(e) => setUploadedFileName(e.target.value)}
                        placeholder="e.g. Grocery_Bill_Oct.pdf"
                        className="w-full bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">
                          Shop / Party Name
                        </label>
                        <FieldEvidenceBadge fieldLabel="Shop / Party Name" evidence={fieldEvidence.shopName} />
                      </div>
                      <input
                        type="text"
                        value={shopName}
                        onChange={(e) => {
                          markManualFieldChange('shopName', shopName, e.target.value);
                          setShopName(e.target.value);
                        }}
                        placeholder="e.g. D-Mart / Reliance Smart"
                        className="w-full bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">
                          Bill / Invoice No
                        </label>
                        <FieldEvidenceBadge fieldLabel="Invoice Number" evidence={fieldEvidence.invoiceNumber} />
                      </div>
                      <input
                        type="text"
                        value={invoiceNumber}
                        onChange={(e) => {
                          markManualFieldChange('invoiceNumber', invoiceNumber, e.target.value);
                          setInvoiceNumber(e.target.value);
                        }}
                        placeholder="e.g. INV-2026-104"
                        className="w-full bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl px-3 py-2 text-xs font-mono font-semibold focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">
                          Bill Date
                        </label>
                        <FieldEvidenceBadge fieldLabel="Bill Date" evidence={fieldEvidence.billDate} align="left" />
                      </div>
                      <input
                        type="date"
                        value={billDate}
                        onChange={(e) => {
                          markManualFieldChange('billDate', billDate, e.target.value);
                          setBillDate(e.target.value);
                        }}
                        className="w-full bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">
                          Seller GSTIN (15-Char)
                        </label>
                        <FieldEvidenceBadge fieldLabel="Seller GSTIN" evidence={fieldEvidence.sellerGstin} />
                      </div>
                      <input
                        type="text"
                        value={sellerGstin}
                        onChange={(e) => {
                          const nextVal = e.target.value.toUpperCase();
                          markManualFieldChange('sellerGstin', sellerGstin, nextVal);
                          setSellerGstin(nextVal);
                        }}
                        placeholder="e.g. 24ABCDE1234F1Z5"
                        className="w-full bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl px-3 py-2 text-xs font-mono font-semibold focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)]">
                          Buyer GSTIN / State
                        </label>
                        <FieldEvidenceBadge
                          fieldLabel="Buyer GSTIN"
                          evidence={fieldEvidence.buyerGstin || fieldEvidence.placeOfSupply}
                        />
                      </div>
                      <input
                        type="text"
                        value={buyerGstin || placeOfSupply}
                        onChange={(e) => {
                          const nextVal = e.target.value.toUpperCase();
                          markManualFieldChange('buyerGstin', buyerGstin || placeOfSupply, nextVal);
                          setBuyerGstin(nextVal);
                        }}
                        placeholder="Optional Buyer GSTIN"
                        className="w-full bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl px-3 py-2 text-xs font-mono font-semibold focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Real-Time CA GSTIN, Duplicate & Tax Math Validation Panel */}
                  <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 text-[var(--text-main)]">
                        <ShieldCheck className="w-4 h-4 text-indigo-500" />
                        CA Pre-Accounting Validation &amp; GST Audit Status
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {gstVerifyConfigured ? (
                          <button
                            type="button"
                            onClick={handleVerifyLiveGstin}
                            disabled={gstVerifyLoading}
                            className="px-2.5 py-0.5 rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[10px] font-bold cursor-pointer"
                          >
                            {gstVerifyLoading ? 'Verifying GSTIN...' : 'Verify GSTIN status'}
                          </button>
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)] bg-[var(--bg-card)] px-2 py-0.5 rounded border border-[var(--border-color)]">
                            GSTIN verification available when API is configured
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border ${
                            currentBillAudit.status === 'VERIFIED'
                              ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                              : currentBillAudit.status === 'EXCEPTION'
                              ? 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                              : 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                          }`}
                        >
                          {currentBillAudit.status === 'VERIFIED'
                            ? 'GST & Math Verified'
                            : currentBillAudit.status === 'EXCEPTION'
                            ? 'Audit Exception Flagged'
                            : 'Review Recommended'}
                        </span>
                      </div>
                    </div>

                    {gstVerifyResult && (
                      <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-500 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong>Live GSTIN Status:</strong> {gstVerifyResult.status}{' '}
                          {gstVerifyResult.tradeName ? `• ${gstVerifyResult.tradeName}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => setGstVerifyResult(null)}
                          className="text-[10px] underline cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {currentBillAudit.flags.map((flag, fIdx) => (
                        <div
                          key={fIdx}
                          className={`p-2 rounded-lg border text-[11px] flex items-start gap-2 ${
                            flag.severity === 'ok'
                              ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                              : flag.severity === 'error'
                              ? 'bg-rose-500/5 border-rose-500/20 text-rose-600 dark:text-rose-400'
                              : 'bg-amber-500/5 border-amber-500/20 text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {flag.severity === 'ok' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <span className="font-bold block">{flag.label}</span>
                            <span className="opacity-85 leading-snug block">{flag.detail}</span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Collapsible Part 5 Extended Fields Editor */}
                    <div className="pt-2 border-t border-[var(--border-color)]">
                      <button
                        type="button"
                        onClick={() => setShowExtendedFieldsEditor((prev) => !prev)}
                        className="text-[11px] font-bold text-indigo-500 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform ${
                            showExtendedFieldsEditor ? 'rotate-90' : ''
                          }`}
                        />
                        Extended E-Invoice, Bank, PO &amp; Bill of Entry Fields (IRN, E-Way Bill, PAN, IFSC, Round-Off)
                      </button>

                      {showExtendedFieldsEditor && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-3 pt-2 border-t border-[var(--border-color)] text-xs">
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                E-Invoice IRN
                              </label>
                              <FieldEvidenceBadge fieldLabel="E-Invoice IRN" evidence={fieldEvidence.irn} align="left" />
                            </div>
                            <input
                              type="text"
                              value={irn}
                              onChange={(e) => {
                                markManualFieldChange('irn', irn, e.target.value);
                                setIrn(e.target.value);
                              }}
                              placeholder="64-char IRN hash"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                E-Way Bill No
                              </label>
                              <FieldEvidenceBadge fieldLabel="E-Way Bill No" evidence={fieldEvidence.ewayBillNo} />
                            </div>
                            <input
                              type="text"
                              value={ewayBillNo}
                              onChange={(e) => {
                                markManualFieldChange('ewayBillNo', ewayBillNo, e.target.value);
                                setEwayBillNo(e.target.value);
                              }}
                              placeholder="12-digit EWB"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                E-Invoice QR Data
                              </label>
                              <FieldEvidenceBadge fieldLabel="E-Invoice QR" evidence={fieldEvidence.eInvoiceQr} />
                            </div>
                            <input
                              type="text"
                              value={eInvoiceQr}
                              onChange={(e) => {
                                markManualFieldChange('eInvoiceQr', eInvoiceQr, e.target.value);
                                setEInvoiceQr(e.target.value);
                              }}
                              placeholder="Signed QR payload"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Supplier PAN
                              </label>
                              <FieldEvidenceBadge fieldLabel="Supplier PAN" evidence={fieldEvidence.supplierPan} align="left" />
                            </div>
                            <input
                              type="text"
                              value={supplierPan}
                              onChange={(e) => {
                                const nextVal = e.target.value.toUpperCase();
                                markManualFieldChange('supplierPan', supplierPan, nextVal);
                                setSupplierPan(nextVal);
                              }}
                              placeholder="ABCDE1234F"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Supplier State
                              </label>
                              <FieldEvidenceBadge fieldLabel="Supplier State" evidence={fieldEvidence.supplierState} />
                            </div>
                            <input
                              type="text"
                              value={supplierState}
                              onChange={(e) => {
                                markManualFieldChange('supplierState', supplierState, e.target.value);
                                setSupplierState(e.target.value);
                              }}
                              placeholder="e.g. Maharashtra"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Supplier Address
                              </label>
                              <FieldEvidenceBadge fieldLabel="Supplier Address" evidence={fieldEvidence.supplierAddress} />
                            </div>
                            <input
                              type="text"
                              value={supplierAddress}
                              onChange={(e) => {
                                markManualFieldChange('supplierAddress', supplierAddress, e.target.value);
                                setSupplierAddress(e.target.value);
                              }}
                              placeholder="Supplier registered address"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Buyer State
                              </label>
                              <FieldEvidenceBadge fieldLabel="Buyer State" evidence={fieldEvidence.buyerState} align="left" />
                            </div>
                            <input
                              type="text"
                              value={buyerState}
                              onChange={(e) => {
                                markManualFieldChange('buyerState', buyerState, e.target.value);
                                setBuyerState(e.target.value);
                              }}
                              placeholder="e.g. Karnataka"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Buyer Address
                              </label>
                              <FieldEvidenceBadge fieldLabel="Buyer Address" evidence={fieldEvidence.buyerAddress} />
                            </div>
                            <input
                              type="text"
                              value={buyerAddress}
                              onChange={(e) => {
                                markManualFieldChange('buyerAddress', buyerAddress, e.target.value);
                                setBuyerAddress(e.target.value);
                              }}
                              placeholder="Buyer billing address"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                PO Number
                              </label>
                              <FieldEvidenceBadge fieldLabel="PO Number" evidence={fieldEvidence.poNumber} align="left" />
                            </div>
                            <input
                              type="text"
                              value={poNumber}
                              onChange={(e) => {
                                markManualFieldChange('poNumber', poNumber, e.target.value);
                                setPoNumber(e.target.value);
                              }}
                              placeholder="PO-2026-01"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Due Date
                              </label>
                              <FieldEvidenceBadge fieldLabel="Due Date" evidence={fieldEvidence.dueDate} />
                            </div>
                            <input
                              type="date"
                              value={dueDate}
                              onChange={(e) => {
                                markManualFieldChange('dueDate', dueDate, e.target.value);
                                setDueDate(e.target.value);
                              }}
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Payment Terms
                              </label>
                              <FieldEvidenceBadge fieldLabel="Payment Terms" evidence={fieldEvidence.paymentTerms} />
                            </div>
                            <input
                              type="text"
                              value={paymentTerms}
                              onChange={(e) => {
                                markManualFieldChange('paymentTerms', paymentTerms, e.target.value);
                                setPaymentTerms(e.target.value);
                              }}
                              placeholder="Net 30 Days"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Currency
                              </label>
                              <FieldEvidenceBadge fieldLabel="Currency" evidence={fieldEvidence.currency} align="left" />
                            </div>
                            <input
                              type="text"
                              value={currency}
                              onChange={(e) => {
                                const nextVal = e.target.value.toUpperCase();
                                markManualFieldChange('currency', currency, nextVal);
                                setCurrency(nextVal);
                              }}
                              placeholder="INR"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Other Charges (₹)
                              </label>
                              <FieldEvidenceBadge fieldLabel="Other Charges" evidence={fieldEvidence.otherCharges} />
                            </div>
                            <input
                              type="number"
                              step="0.01"
                              value={otherCharges ?? ''}
                              onChange={(e) => {
                                const nextVal = parseEditorNumberInput(e.target.value);
                                markManualFieldChange('otherCharges', otherCharges, nextVal);
                                setOtherCharges(nextVal);
                              }}
                              placeholder="0.00"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Round-Off (₹)
                              </label>
                              <FieldEvidenceBadge fieldLabel="Round-Off" evidence={fieldEvidence.roundOff} />
                            </div>
                            <input
                              type="number"
                              step="0.01"
                              value={roundOff ?? ''}
                              onChange={(e) => {
                                const nextVal = parseEditorNumberInput(e.target.value);
                                markManualFieldChange('roundOff', roundOff, nextVal);
                                setRoundOff(nextVal);
                              }}
                              placeholder="0.00"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Bank Name
                              </label>
                              <FieldEvidenceBadge fieldLabel="Bank Name" evidence={fieldEvidence.bankName} align="left" />
                            </div>
                            <input
                              type="text"
                              value={bankName}
                              onChange={(e) => {
                                markManualFieldChange('bankName', bankName, e.target.value);
                                setBankName(e.target.value);
                              }}
                              placeholder="HDFC / ICICI / SBI"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Bank A/C No
                              </label>
                              <FieldEvidenceBadge fieldLabel="Bank A/C No" evidence={fieldEvidence.bankAccountNo} />
                            </div>
                            <input
                              type="text"
                              value={bankAccountNo}
                              onChange={(e) => {
                                markManualFieldChange('bankAccountNo', bankAccountNo, e.target.value);
                                setBankAccountNo(e.target.value);
                              }}
                              placeholder="Account Number"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Bank IFSC
                              </label>
                              <FieldEvidenceBadge fieldLabel="Bank IFSC" evidence={fieldEvidence.bankIfsc} />
                            </div>
                            <input
                              type="text"
                              value={bankIfsc}
                              onChange={(e) => {
                                const nextVal = e.target.value.toUpperCase();
                                markManualFieldChange('bankIfsc', bankIfsc, nextVal);
                                setBankIfsc(nextVal);
                              }}
                              placeholder="HDFC0001234"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Bill of Entry (BOE) No
                              </label>
                              <FieldEvidenceBadge fieldLabel="BOE Number" evidence={fieldEvidence.boeNumber} align="left" />
                            </div>
                            <input
                              type="text"
                              value={boeNumber}
                              onChange={(e) => {
                                markManualFieldChange('boeNumber', boeNumber, e.target.value);
                                setBoeNumber(e.target.value);
                              }}
                              placeholder="For Import BOE"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                BOE Date
                              </label>
                              <FieldEvidenceBadge fieldLabel="BOE Date" evidence={fieldEvidence.boeDate} />
                            </div>
                            <input
                              type="date"
                              value={boeDate}
                              onChange={(e) => {
                                markManualFieldChange('boeDate', boeDate, e.target.value);
                                setBoeDate(e.target.value);
                              }}
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="block text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Port Code
                              </label>
                              <FieldEvidenceBadge fieldLabel="Port Code" evidence={fieldEvidence.portCode} />
                            </div>
                            <input
                              type="text"
                              value={portCode}
                              onChange={(e) => {
                                const nextVal = e.target.value.toUpperCase();
                                markManualFieldChange('portCode', portCode, nextVal);
                                setPortCode(nextVal);
                              }}
                              placeholder="e.g. INNSA1"
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2.5 py-1.5 text-xs font-mono"
                            />
                          </div>
                          <div className="sm:col-span-3 flex items-center gap-2 pt-1">
                            <input
                              id="extended-is-bill-of-entry"
                              type="checkbox"
                              checked={Boolean(isBillOfEntry)}
                              onChange={(e) => {
                                markManualFieldChange('isBillOfEntry', Boolean(isBillOfEntry), e.target.checked);
                                setIsBillOfEntry(e.target.checked);
                              }}
                              className="w-3.5 h-3.5 accent-indigo-600 rounded cursor-pointer"
                            />
                            <label
                              htmlFor="extended-is-bill-of-entry"
                              className="text-[11px] font-semibold text-[var(--text-main)] cursor-pointer"
                            >
                              Import Bill of Entry (Customs BOE)
                            </label>
                            <FieldEvidenceBadge
                              fieldLabel="Bill of Entry Flag"
                              evidence={fieldEvidence.isBillOfEntry}
                              align="left"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Products / Items List in this Bill */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          Products / Items in this Bill ({billItems.length})
                        </label>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          If multiple products exist (like Grocery Shopping), each product automatically gets its own column in the Merged Sheet!
                        </p>
                      </div>
                      <button
                        onClick={handleAddItemRow}
                        className="flex items-center gap-1 text-xs font-semibold text-indigo-500 hover:text-indigo-400 px-2.5 py-1 rounded-lg bg-indigo-500/10 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Product
                      </button>
                    </div>

                    <div className="border border-[var(--border-color)] rounded-xl overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[540px]">
                        <thead>
                          <tr className="bg-[var(--bg-subtle)] text-[10px] font-bold uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
                            <th className="py-2 px-2.5 w-10">#</th>
                            <th className="py-2 px-2.5">Product / Item Name</th>
                            {userMode === 'ca_mode' && <th className="py-2 px-2 w-20">HSN/SAC</th>}
                            <th className="py-2 px-2 w-16 text-right">Qty</th>
                            <th className="py-2 px-2 w-24 text-right">Rate (₹)</th>
                            {userMode === 'ca_mode' && <th className="py-2 px-2 w-16 text-right">GST%</th>}
                            <th className="py-2 px-2.5 w-28 text-right">Amount (₹)</th>
                            <th className="py-2 px-2 w-8"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-xs">
                          <AnimatePresence initial={false}>
                            {billItems.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="py-5 text-center text-xs text-[var(--text-muted)]">
                                  Upload a bill to extract products or total cost automatically.
                                </td>
                              </tr>
                            ) : (
                              billItems.map((item, idx) => (
                                <motion.tr
                                  key={item.id}
                                  initial={{ opacity: 0, x: -14, y: -4 }}
                                  animate={{ opacity: 1, x: 0, y: 0 }}
                                  exit={{ opacity: 0, x: 14 }}
                                  transition={{
                                    duration: 0.26,
                                    ease: [0.22, 1, 0.36, 1],
                                    delay: Math.min(idx * 0.03, 0.2),
                                  }}
                                  className="excel-row-slide-in hover:bg-[var(--bg-subtle)]/60"
                                >
                                  <td className="p-1.5 px-2.5 font-mono text-[11px] text-[var(--text-muted)]">
                                    <div className="flex flex-col items-start gap-0.5">
                                      <span>P{idx + 1}</span>
                                      <FieldEvidenceBadge
                                        fieldLabel={`Line Item P${idx + 1}`}
                                        evidence={fieldEvidence[`items[${idx}]`]}
                                        align="left"
                                      />
                                      <LineItemAuditBadge
                                        rowIndex={idx}
                                        result={currentBillAudit.lineItemReconciliation?.rowResults[idx]}
                                        align="left"
                                      />
                                    </div>
                                  </td>
                                  <td className="p-1.5">
                                    <input
                                      type="text"
                                      value={item.itemName}
                                      onChange={(e) => handleUpdateItem(item.id, 'itemName', e.target.value)}
                                      className="w-full bg-transparent px-2 py-1 rounded border border-transparent focus:border-indigo-500 focus:bg-[var(--bg-card)] focus:outline-none font-medium"
                                    />
                                    {userMode === 'ca_mode' &&
                                      (item.discount !== 0 ||
                                        (item.cessAmount || 0) !== 0 ||
                                        item.uomConversion) && (
                                        <div className="px-2 pt-0.5 text-[10px] text-[var(--text-muted)] flex flex-wrap gap-x-2">
                                          {item.discount !== 0 && (
                                            <span>
                                              Disc: ₹{Number(item.discount).toFixed(2)}
                                              {typeof item.discountPercent === 'number'
                                                ? ` (${item.discountPercent}%)`
                                                : ''}
                                            </span>
                                          )}
                                          {(item.cessAmount || 0) !== 0 && (
                                            <span>Cess: ₹{Number(item.cessAmount).toFixed(2)}</span>
                                          )}
                                          {item.uomConversion && (
                                            <span>
                                              UOM: {item.uomConversion.rawExpression || `1 ${item.unit} = ${item.uomConversion.factor} ${item.uomConversion.baseUnit}`}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                  </td>
                                  {userMode === 'ca_mode' && (
                                    <td className="p-1.5">
                                      <input
                                        type="text"
                                        value={item.hsnSac}
                                        onChange={(e) => handleUpdateItem(item.id, 'hsnSac', e.target.value)}
                                        placeholder="HSN"
                                        className="w-full bg-transparent px-1.5 py-1 rounded border border-transparent focus:border-indigo-500 focus:bg-[var(--bg-card)] font-mono text-[11px]"
                                      />
                                    </td>
                                  )}
                                  <td className="p-1.5">
                                    <input
                                      type="number"
                                      step="any"
                                      value={item.quantity}
                                      onChange={(e) => handleUpdateItem(item.id, 'quantity', e.target.value)}
                                      className="w-full text-right bg-transparent px-1.5 py-1 rounded border border-transparent focus:border-indigo-500 focus:bg-[var(--bg-card)] font-mono"
                                    />
                                  </td>
                                  <td className="p-1.5">
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={item.unitPrice}
                                      onChange={(e) => handleUpdateItem(item.id, 'unitPrice', e.target.value)}
                                      className="w-full text-right bg-transparent px-1.5 py-1 rounded border border-transparent focus:border-indigo-500 focus:bg-[var(--bg-card)] font-mono"
                                    />
                                  </td>
                                  {userMode === 'ca_mode' && (
                                    <td className="p-1.5">
                                      <input
                                        type="number"
                                        step="any"
                                        value={item.gstRate}
                                        onChange={(e) => handleUpdateItem(item.id, 'gstRate', e.target.value)}
                                        className="w-full text-right bg-transparent px-1.5 py-1 rounded border border-transparent focus:border-indigo-500 focus:bg-[var(--bg-card)] font-mono"
                                      />
                                    </td>
                                  )}
                                  <td className="p-1.5 text-right font-mono font-bold pr-2.5">
                                    ₹{Number(item.lineTotal || 0).toFixed(2)}
                                  </td>
                                  <td className="p-1.5 text-center">
                                    <button
                                      onClick={() => handleRemoveItem(item.id)}
                                      className="text-[var(--text-muted)] hover:text-rose-500 p-1 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </motion.tr>
                              ))
                            )}
                          </AnimatePresence>
                        </tbody>
                      </table>
                    </div>

                    <InvoiceReconciliationBar
                      report={currentBillAudit.lineItemReconciliation}
                      extractedGrandTotal={extractedGrandTotal}
                      calculatedGrandTotal={calculatedGrandTotal}
                    />
                  </div>

                  {/* Summary Totals & Save Action */}
                  <div className="bg-[var(--bg-subtle)] rounded-xl p-3.5 sm:p-4 border border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="grid grid-cols-1 xs:grid-cols-3 sm:grid-cols-3 gap-3 sm:gap-4 text-xs">
                      <div className="flex xs:block items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="block text-[var(--text-muted)]">Net / Subtotal</span>
                          <FieldEvidenceBadge fieldLabel="Subtotal" evidence={fieldEvidence.subtotal} align="left" />
                        </div>
                        <span className="font-mono font-bold text-sm">
                          ₹{effectiveSaveSubtotal.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex xs:block items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="block text-[var(--text-muted)]">Tax / GST</span>
                          <FieldEvidenceBadge fieldLabel="Tax / GST" evidence={fieldEvidence.taxAmount} align="left" />
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          value={taxAmount}
                          onChange={(e) => {
                            const nextVal = parseFloat(e.target.value) || 0;
                            markManualFieldChange('taxAmount', taxAmount, nextVal);
                            setTaxAmount(nextVal);
                          }}
                          className="w-28 xs:w-24 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg px-2 py-1 xs:py-0.5 font-mono font-bold text-xs"
                        />
                      </div>
                      <div className="flex xs:block items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="block text-[var(--text-muted)]">Total Bill Cost</span>
                          <FieldEvidenceBadge fieldLabel="Grand Total" evidence={fieldEvidence.grandTotal} />
                        </div>
                        <span className="font-mono font-black text-base text-indigo-500">
                          ₹{effectiveSaveGrandTotal.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
                      <button
                        onClick={handleSaveCurrentToMasterSheet}
                        aria-disabled={activePersistenceGate.blocked}
                        title={
                          activePersistenceGate.blocked
                            ? activePersistenceGate.userFacingMessage
                            : 'Add current verified invoice row to Master Sheet'
                        }
                        className={`w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold shadow-md cursor-pointer ${
                          activePersistenceGate.blocked
                            ? 'bg-amber-600/80 hover:bg-amber-600 text-white shadow-amber-500/20'
                            : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-500/20'
                        }`}
                      >
                        {activePersistenceGate.blocked ? (
                          <AlertTriangle className="w-4 h-4" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                        <span>
                          {activePersistenceGate.blocked
                            ? 'Save Blocked — Review Required'
                            : 'Add Bill Row to Sheet'}
                        </span>
                      </button>
                      <button
                        onClick={handleExportMasterExcelXlsx}
                        className="w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-500/20 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                        <span>Download Excel (.XLSX)</span>
                      </button>
                    </div>
                  </div>

                  {activePersistenceGate.blocked && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                      <span>{activePersistenceGate.userFacingMessage}</span>
                    </div>
                  )}

                  {/* Duplicate Invoice Warning & Merge Suggestion Banner */}
                  {pendingDuplicateSave && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3 animate-in fade-in duration-200">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                          <div>
                            <h4 className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                              Duplicate Invoice &amp; Vendor Combination Detected
                            </h4>
                            <p className="text-xs text-[var(--text-main)] mt-0.5 leading-relaxed">
                              An entry for Invoice{' '}
                              <span className="font-mono font-bold text-indigo-500">
                                {pendingDuplicateSave.existingBill.invoiceNumber}
                              </span>{' '}
                              from{' '}
                              <span className="font-bold">
                                {pendingDuplicateSave.existingBill.shopName}
                              </span>{' '}
                              already exists in your Master Sheet (dated{' '}
                              <span className="font-mono">{pendingDuplicateSave.existingBill.billDate}</span>,{' '}
                              {pendingDuplicateSave.existingBill.items.length} item(s), Total:{' '}
                              <span className="font-mono font-bold">
                                ₹{pendingDuplicateSave.existingBill.grandTotal.toFixed(2)}
                              </span>
                              ). Would you like to merge these items into the existing bill or add a separate row?
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={() => setPendingDuplicateSave(null)}
                          className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1 cursor-pointer"
                          title="Dismiss Warning"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          onClick={handleMergePendingIntoExistingBill}
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          Merge Items &amp; Totals into Existing Row (₹
                          {(
                            pendingDuplicateSave.existingBill.grandTotal +
                            pendingDuplicateSave.newBill.grandTotal
                          ).toFixed(2)}
                          )
                        </button>
                        <button
                          onClick={handleReplaceExistingBillWithPending}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Overwrite Existing Row
                        </button>
                        <button
                          onClick={handleForceAddPendingDuplicate}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subtle)] text-[var(--text-main)] border border-[var(--border-color)] text-xs font-semibold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add as Separate Row Anyway
                        </button>
                        <button
                          onClick={() => setPendingDuplicateSave(null)}
                          className="px-3 py-2 rounded-lg text-xs font-semibold text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 2: MERGED EXCEL SHEET (1 ROW PER BILL + DYNAMIC PRODUCT COLUMNS)  */}
        {/* ===================================================================== */}
        {activeTab === 'master_sheet' && (
          <div className="space-y-6">
            <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)] p-5 shadow-xs space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-500 border border-indigo-500/20">
                      1 Bill = 1 Row • Dynamic Product Columns
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      {savedBills.length} Bills Added • {activeSelectedColumnDefs.length} Active Columns
                    </span>
                  </div>
                  <h2 className="text-lg font-bold mt-1">
                    {BRAND_NAME} Merged Excel Register (Normal User &amp; CA GST Audit)
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Every bill is stored on a single row with its Bill Name, Date, Bill No, Shop Name, GSTIN &amp; Total Cost. Bills with multiple products automatically expand Product 1, Product 2... columns!
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setIsTallyModalOpen(true)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-500/20 cursor-pointer"
                  >
                    <Download className="w-4 h-4" /> Export to Tally (XML) / Zoho / Busy
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-indigo-500/10 text-xs font-semibold border border-[var(--border-color)] cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-indigo-500" /> Scan &amp; Add Next Bill
                  </button>
                  <button
                    onClick={() => excelImportInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-indigo-500/10 text-xs font-semibold border border-[var(--border-color)] cursor-pointer"
                  >
                    <FilePlus2 className="w-4 h-4 text-emerald-500" /> Append Existing .XLSX
                  </button>
                  <button
                    onClick={handleExportMasterExcelXlsx}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer"
                  >
                    <Download className="w-4 h-4" /> .XLSX
                  </button>
                  <button
                    onClick={handleExportMasterCsv}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-indigo-500/10 text-xs font-bold border border-[var(--border-color)] cursor-pointer"
                    title="Export Register as UTF-8 CSV"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-500" /> .CSV
                  </button>
                  <button
                    onClick={handleExportMasterJson}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-indigo-500/10 text-xs font-bold border border-[var(--border-color)] cursor-pointer"
                    title="Export Structured Invoices as JSON"
                  >
                    <Code2 className="w-3.5 h-3.5 text-indigo-500" /> .JSON
                  </button>
                  <button
                    onClick={handleExportMasterSql}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-indigo-500/10 text-xs font-bold border border-[var(--border-color)] cursor-pointer"
                    title="Export Relational SQL CREATE TABLE + INSERT Script"
                  >
                    <Database className="w-3.5 h-3.5 text-indigo-500" /> .SQL
                  </button>
                </div>
              </div>

              {/* Review Queue & Approval Status Filter Strip (Part 4.2 & Part 5.4) */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mr-1">
                    Review Queue &amp; Approval Filter:
                  </span>
                  {(
                    [
                      { key: 'ALL', label: `All Bills (${savedBills.length})` },
                      {
                        key: 'NEEDS_REVIEW',
                        label: `Needs Review Queue (${
                          savedBills.filter((b) => b.needsReview || b.approvalStatus === 'Pending Review').length
                        })`,
                      },
                      {
                        key: 'PENDING_APPROVAL',
                        label: `Pending Approval (${
                          savedBills.filter((b) => b.approvalStatus === 'Pending Review').length
                        })`,
                      },
                      {
                        key: 'APPROVED',
                        label: `Approved (${
                          savedBills.filter((b) => !b.approvalStatus || b.approvalStatus === 'Approved').length
                        })`,
                      },
                      {
                        key: 'REJECTED',
                        label: `Rejected (${savedBills.filter((b) => b.approvalStatus === 'Rejected').length})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setReviewQueueFilter(tab.key)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        reviewQueueFilter === tab.key
                          ? 'bg-indigo-600 text-white'
                          : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-color)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Active Client: <strong className="text-[var(--text-main)]">{activeClientObj.name}</strong> • Role:{' '}
                  <strong className="text-indigo-500">{currentFirmRole}</strong>
                </span>
              </div>

              {/* Column Presets & Checkboxes */}
              <div className="bg-[var(--bg-subtle)] rounded-xl p-4 border border-[var(--border-color)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold flex items-center gap-1.5">
                    <Columns className="w-4 h-4 text-indigo-500" />
                    Select Columns to Show & Export ({activeSelectedColumnDefs.length} Columns):
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => handleSwitchUserMode('normal_user')}
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border cursor-pointer ${
                        userMode === 'normal_user'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-[var(--bg-card)] border-[var(--border-color)]'
                      }`}
                    >
                      Normal User (Bill, Date, Cost + Grocery Products)
                    </button>
                    <button
                      onClick={() => handleSwitchUserMode('ca_mode')}
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border cursor-pointer ${
                        userMode === 'ca_mode'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-[var(--bg-card)] border-[var(--border-color)]'
                      }`}
                    >
                      CA GST Summary (GSTIN, Taxable, CGST, SGST, Total)
                    </button>
                    <button
                      onClick={() => setSelectedColumnKeys(allAvailableColumns.map((c) => c.key))}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-500 border border-indigo-500/20 cursor-pointer"
                    >
                      Select All Columns
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {allAvailableColumns.map((col) => {
                    const checked = selectedColumnKeys.includes(col.key);
                    const isProd = col.category === 'MULTI_PRODUCT';
                    return (
                      <label
                        key={col.key}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer select-none transition-all ${
                          checked
                            ? isProd
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-main)]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedColumnKeys((prev) =>
                              prev.includes(col.key) ? prev.filter((k) => k !== col.key) : [...prev, col.key]
                            );
                          }}
                          className="hidden"
                        />
                        {checked && <Check className="w-3 h-3" />}
                        <span>{col.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Row Mode Switcher & Search */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-[var(--bg-subtle)] p-1 rounded-xl border border-[var(--border-color)] overflow-x-auto no-scrollbar max-w-full">
                  <button
                    onClick={() => {
                      setShowSupplierSummary(false);
                      setMasterSheetMode('bill_wise');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      !showSupplierSummary && masterSheetMode === 'bill_wise'
                        ? 'bg-indigo-600 text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    1 Bill = 1 Row (Summary)
                  </button>
                  <button
                    onClick={() => {
                      setShowSupplierSummary(false);
                      setMasterSheetMode('item_wise');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      !showSupplierSummary && masterSheetMode === 'item_wise'
                        ? 'bg-indigo-600 text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    CA Detailed Line-Item Rows
                  </button>
                  <button
                    onClick={() => setShowSupplierSummary(true)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      showSupplierSummary
                        ? 'bg-emerald-600 text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    Supplier-Wise GSTR Rollup ({supplierSummaryRows.length})
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 w-full sm:w-auto">
                  <div className="flex-1 sm:flex-initial space-y-1">
                    <label
                      htmlFor="bulk-register-search"
                      className="block text-[11px] font-semibold text-[var(--text-main)]"
                    >
                      Search invoices
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <input
                        id="bulk-register-search"
                        name="invoiceSearch"
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search bill, shop, GSTIN, product..."
                        className="w-full sm:w-56 bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl pl-8 pr-3 py-2 sm:py-1.5 text-xs text-[var(--text-main)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus:border-indigo-600"
                      />
                    </div>
                  </div>
                  <div className="w-full sm:w-auto space-y-1">
                    <label
                      htmlFor="bulk-register-date-filter"
                      className="block text-[11px] font-semibold text-[var(--text-main)]"
                    >
                      Filter by invoice date
                    </label>
                    <input
                      id="bulk-register-date-filter"
                      name="invoiceDateFilter"
                      type="date"
                      value={dateFilter}
                      onChange={(e) => setDateFilter(e.target.value)}
                      className="w-full sm:w-auto bg-[var(--bg-subtle)] border border-[var(--border-color)] rounded-xl px-2.5 py-2 sm:py-1.5 text-xs text-[var(--text-main)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus:border-indigo-600"
                    />
                  </div>
                </div>
              </div>

              {/* Supplier-Wise / GSTIN-Wise Summary Table (when toggled) */}
              {showSupplierSummary && (
                <div className="border border-emerald-500/30 rounded-xl overflow-x-auto bg-emerald-500/5 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      Supplier-Wise / GSTIN-Wise Summary for GSTR-2B Reconciliation
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Grouped by Normalized 15-Char Seller GSTIN or Vendor Name
                    </span>
                  </div>
                  <table className="w-full text-left border-collapse text-xs bg-[var(--bg-card)] rounded-lg overflow-hidden">
                    <thead>
                      <tr className="bg-[var(--bg-subtle)] text-[11px] font-bold uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
                        <th className="py-2.5 px-3">Supplier / Party Name</th>
                        <th className="py-2.5 px-3">Seller GSTIN</th>
                        <th className="py-2.5 px-3">GST State</th>
                        <th className="py-2.5 px-3 text-right">Bills</th>
                        <th className="py-2.5 px-3 text-right">Taxable (₹)</th>
                        <th className="py-2.5 px-3 text-right">Total GST (₹)</th>
                        <th className="py-2.5 px-3 text-right">Grand Total (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)]">
                      {supplierSummaryRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-[var(--text-muted)]">
                            No supplier records yet. Scan bills to generate GSTR vendor summaries.
                          </td>
                        </tr>
                      ) : (
                        supplierSummaryRows.map((sup) => (
                          <tr key={sup.supplierKey} className="hover:bg-[var(--bg-subtle)]/50">
                            <td className="py-2.5 px-3 font-bold">{sup.shopName}</td>
                            <td className="py-2.5 px-3 font-mono">
                              <span
                                className={
                                  sup.gstinValid ? 'text-emerald-500 font-semibold' : 'text-amber-500'
                                }
                              >
                                {sup.sellerGstin}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-[var(--text-muted)]">{sup.stateName}</td>
                            <td className="py-2.5 px-3 text-right font-mono">{sup.invoiceCount}</td>
                            <td className="py-2.5 px-3 text-right font-mono">₹{sup.totalTaxable.toFixed(2)}</td>
                            <td className="py-2.5 px-3 text-right font-mono text-amber-500">
                              ₹{sup.totalTax.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-500">
                              ₹{sup.totalGrand.toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Master Spreadsheet Table (Virtualized for High-Volume CA Ledgers) */}
              {masterSheetRows.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-color)] text-[11px] text-[var(--text-muted)]">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
                    <span>
                      Virtualized Grid: Showing rows{' '}
                      <strong className="text-[var(--text-main)] font-mono">
                        {virtualMasterWindow.startIndex + 1}–{virtualMasterWindow.endIndex}
                      </strong>{' '}
                      of{' '}
                      <strong className="text-[var(--text-main)] font-mono">
                        {masterSheetRows.length.toLocaleString('en-IN')}
                      </strong>{' '}
                      ({virtualMasterWindow.visibleRows.length} active DOM rows)
                    </span>
                  </div>
                  {masterSheetRows.length > 15 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (masterTableScrollRef.current) {
                            masterTableScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-[var(--bg-card)] hover:bg-indigo-500/10 border border-[var(--border-color)] text-[10px] font-semibold text-[var(--text-main)] cursor-pointer"
                      >
                        Jump to Top
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (masterTableScrollRef.current) {
                            masterTableScrollRef.current.scrollTo({
                              top: masterTableScrollRef.current.scrollHeight,
                              behavior: 'smooth',
                            });
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-[var(--bg-card)] hover:bg-indigo-500/10 border border-[var(--border-color)] text-[10px] font-semibold text-[var(--text-main)] cursor-pointer"
                      >
                        Jump to Bottom
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Bulk Selection Action Bar (English + Hindi Labels) */}
              {selectedMasterBillIds.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text-main)]">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-600 text-white font-mono tabular-nums text-[11px]">
                      {selectedMasterBillIds.length}
                    </span>
                    <span>
                      {selectedMasterBillIds.length} bill(s) selected / {selectedMasterBillIds.length} बिल चुने गए
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMasterBillIds([]);
                        setConfirmBulkDelete(false);
                      }}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Clear / चयन हटाएं
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Direct Selected-Bills Exports */}
                    <button
                      type="button"
                      onClick={handleExportSelectedBillsXlsx}
                      title="Export only selected bills to Excel (.xlsx) / केवल चुने गए बिल एक्सेल में डाउनलोड करें"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/12 hover:bg-emerald-600 hover:text-white text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>.XLSX / एक्सेल</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportSelectedBillsCsv}
                      title="Export only selected bills to CSV / केवल चुने गए बिल CSV में डाउनलोड करें"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-subtle)] text-[var(--text-main)] border border-[var(--border-color)] text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>.CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportSelectedBillsTallyXml}
                      title="Export valid selected bills to TallyPrime XML / केवल सही चुने गए बिल Tally XML में डाउनलोड करें"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/12 hover:bg-indigo-600 hover:text-white text-indigo-700 dark:text-indigo-300 border border-indigo-500/35 text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Tally XML / टैली</span>
                    </button>

                    <span className="hidden sm:inline-block h-4 w-px bg-indigo-500/25 mx-0.5" aria-hidden="true" />

                    {currentFirmRole !== 'Staff' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleBulkApproveOrRejectBills('Approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve / स्वीकृत करें</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleBulkApproveOrRejectBills('Rejected', 'Bulk flagged for tax / GSTIN review')
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Reject / अस्वीकार करें</span>
                        </button>
                      </>
                    )}

                    {!confirmBulkDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmBulkDelete(true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600/15 hover:bg-rose-600 hover:text-white text-rose-600 dark:text-rose-400 border border-rose-500/30 text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete / हटाएं</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleBulkDeleteSelectedBills}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Confirm ({selectedMasterBillIds.length}) / पक्का हटाएं</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDelete(false)}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-[11px] font-semibold text-[var(--text-main)] cursor-pointer whitespace-nowrap"
                        >
                          Cancel / रद्द
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div
                ref={masterTableScrollRef}
                onScroll={handleMasterTableScroll}
                className="border border-[var(--border-color)] rounded-xl overflow-auto max-h-[560px] relative"
              >
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-subtle)] shadow-2xs">
                    <tr className="bg-[var(--bg-subtle)] text-[11px] font-bold uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
                      <th className="py-3 px-3 w-10">
                        <input
                          type="checkbox"
                          checked={allVisibleMasterBillsSelected}
                          onChange={toggleSelectAllVisibleMasterBills}
                          disabled={uniqueVisibleMasterBillIds.length === 0}
                          aria-label="Select all visible bills / सभी दिखाई देने वाले बिल चुनें"
                          title="Select all visible bills / सभी दिखाई देने वाले बिल चुनें"
                          className="w-4 h-4 rounded accent-indigo-600 cursor-pointer disabled:opacity-40 align-middle"
                        />
                      </th>
                      <th className="py-3 px-3 w-12">#</th>
                      {activeSelectedColumnDefs.map((col) => (
                        <th
                          key={col.key}
                          className={`py-3 px-3 whitespace-nowrap ${col.isNumeric ? 'text-right' : ''} ${
                            col.category === 'MULTI_PRODUCT' ? 'text-emerald-500' : ''
                          }`}
                        >
                          {col.label.replace(' (Extra)', '')}
                        </th>
                      ))}
                      <th className="py-3 px-3 text-right w-40">Approval / Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)] text-xs">
                    {masterSheetRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={activeSelectedColumnDefs.length + 3}
                          className="py-12 text-center text-[var(--text-muted)]"
                        >
                          No bills match the current filter. Upload a PDF or Image bill in the Scanner tab to add your first row!
                          <span className="block text-[11px] mt-1">
                            इस फ़िल्टर के लिए कोई बिल नहीं मिला। पहला बिल जोड़ने के लिए स्कैनर टैब से PDF या फोटो अपलोड करें।
                          </span>
                        </td>
                      </tr>
                    ) : (
                      <>
                        {virtualMasterWindow.paddingTop > 0 && (
                          <tr aria-hidden="true" style={{ height: `${virtualMasterWindow.paddingTop}px` }}>
                            <td colSpan={activeSelectedColumnDefs.length + 3} className="p-0 border-0" />
                          </tr>
                        )}
                        {virtualMasterWindow.visibleRows.map((row, visibleIdx) => {
                          const idx = virtualMasterWindow.startIndex + visibleIdx;
                          const isNewlyAdded = recentlyAddedBillIdSet.has(row.billId);
                          const isSelected = selectedMasterBillIdSet.has(row.billId);
                          const billObj = savedBills.find((b) => b.id === row.billId);
                          const approvalStatus = billObj?.approvalStatus || 'Approved';
                          return (
                            <tr
                              key={row.id}
                              style={{ height: `${MASTER_ROW_HEIGHT}px` }}
                              className={`${
                                isNewlyAdded ? 'excel-row-newly-added' : 'excel-row-slide-in'
                              } ${isSelected ? 'bg-indigo-500/10' : 'hover:bg-[var(--bg-subtle)]/60'}`}
                            >
                              <td className="py-2 px-3 whitespace-nowrap">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleMasterBillSelection(row.billId)}
                                  aria-label={`Select bill ${row.billId} / बिल चुनें`}
                                  className="w-4 h-4 rounded accent-indigo-600 cursor-pointer align-middle"
                                />
                              </td>
                              <td className="py-2 px-3 font-mono text-[var(--text-muted)] whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5">
                                  <span>{idx + 1}</span>
                                  {isNewlyAdded && (
                                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                                      NEW
                                    </span>
                                  )}
                                  {billObj?.needsReview && (
                                    <span
                                      title="Needs CA Review"
                                      className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-500 border border-amber-500/30"
                                    >
                                      REVIEW
                                    </span>
                                  )}
                                </span>
                              </td>
                              {activeSelectedColumnDefs.map((col) => {
                                const val = row.cells[col.key];
                                const formattedVal =
                                  col.isNumeric && typeof val === 'number'
                                    ? col.key === 'quantity' || col.key === 'gstRate'
                                      ? String(val)
                                      : `₹${val.toFixed(2)}`
                                    : val !== undefined && val !== ''
                                    ? String(val)
                                    : '-';
                                return (
                                  <td
                                    key={col.key}
                                    title={formattedVal}
                                    className={`py-2 px-3 whitespace-nowrap max-w-[260px] truncate ${
                                      col.isNumeric ? 'text-right font-mono font-semibold' : ''
                                    } ${col.key === 'grandTotal' ? 'text-indigo-500 font-bold' : ''}`}
                                  >
                                    {formattedVal}
                                  </td>
                                );
                              })}
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  {currentFirmRole !== 'Staff' && approvalStatus !== 'Approved' && (
                                    <button
                                      type="button"
                                      onClick={() => handleApproveOrRejectBill(row.billId, 'Approved')}
                                      title="Approve Bill for Tally & GSTR-2B"
                                      className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      Approve
                                    </button>
                                  )}
                                  {currentFirmRole !== 'Staff' && approvalStatus !== 'Rejected' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleApproveOrRejectBill(row.billId, 'Rejected', 'Tax / GSTIN discrepancy')
                                      }
                                      title="Reject Bill"
                                      className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold cursor-pointer"
                                    >
                                      Reject
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleJumpToFixBill(row.billId)}
                                    title="Edit / Fix in Scanner"
                                    className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-500 text-[10px] font-bold cursor-pointer"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    onClick={() => handleDeleteRecord(row.billId)}
                                    title="Remove Bill from Sheet"
                                    className="text-[var(--text-muted)] hover:text-rose-500 p-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {virtualMasterWindow.paddingBottom > 0 && (
                          <tr aria-hidden="true" style={{ height: `${virtualMasterWindow.paddingBottom}px` }}>
                            <td colSpan={activeSelectedColumnDefs.length + 3} className="p-0 border-0" />
                          </tr>
                        )}
                      </>
                    )}
                  </tbody>
                  {masterSheetRows.length > 0 && (
                    <tfoot className="sticky bottom-0 z-10 bg-[var(--bg-card)] shadow-[0_-1px_0_var(--border-color)]">
                      <tr className="bg-indigo-600/10 border-t-2 border-indigo-500/30 font-bold text-xs">
                        <td />
                        <td className="py-3 px-3 text-indigo-500">SUM</td>
                        {activeSelectedColumnDefs.map((col, i) => (
                          <td
                            key={col.key}
                            className={`py-3 px-3 ${col.isNumeric ? 'text-right font-mono text-indigo-500' : ''}`}
                          >
                            {col.isNumeric
                              ? col.key === 'quantity'
                                ? columnTotals[col.key]
                                : col.key === 'gstRate'
                                ? '-'
                                : `₹${(columnTotals[col.key] || 0).toFixed(2)}`
                              : i === 0
                              ? `TOTAL (${masterSheetRows.length} Bills)`
                              : ''}
                          </td>
                        ))}
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 3: DASHBOARD                                                      */}
        {/* ===================================================================== */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[var(--bg-card)] p-5 rounded-2xl border border-[var(--border-color)] shadow-xs">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Total Bills Scanned</span>
                <p className="text-3xl font-black mt-2">{savedBills.length}</p>
                <p className="text-xs text-emerald-500 mt-1">1 Row per Bill in Sheet</p>
              </div>
              <div className="bg-[var(--bg-card)] p-5 rounded-2xl border border-[var(--border-color)] shadow-xs">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Total Taxable / Net</span>
                <p className="text-2xl font-black mt-2 font-mono">₹{totalTaxableAllBills.toFixed(2)}</p>
                <p className="text-xs text-[var(--text-muted)] mt-1">Before Taxes</p>
              </div>
              <div className="bg-[var(--bg-card)] p-5 rounded-2xl border border-[var(--border-color)] shadow-xs">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Total GST / Tax</span>
                <p className="text-2xl font-black mt-2 font-mono text-amber-500">₹{totalGstAllBills.toFixed(2)}</p>
                <p className="text-xs text-[var(--text-muted)] mt-1">Combined GST</p>
              </div>
              <div className="bg-[var(--bg-card)] p-5 rounded-2xl border border-[var(--border-color)] shadow-xs">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Total Spend / Grand Total</span>
                <p className="text-2xl font-black mt-2 font-mono text-indigo-500">₹{totalGrandAllBills.toFixed(2)}</p>
                <p className="text-xs text-[var(--text-muted)] mt-1">Across All Merged Bills</p>
              </div>
            </div>

            {/* Monthly Spending Trends Chart (Recharts) */}
            <div className="bg-[var(--bg-card)] p-5 sm:p-6 rounded-2xl border border-[var(--border-color)] shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <LayoutDashboard className="w-4 h-4 text-indigo-500" />
                    Monthly Spending Trends
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Visualizes monthly Grand Total, Taxable Value, and GST from your saved bills ({monthlySpendingData.length}{' '}
                    active month{monthlySpendingData.length === 1 ? '' : 's'})
                  </p>
                </div>

                <div className="flex items-center gap-1.5 bg-[var(--bg-subtle)] p-1 rounded-xl border border-[var(--border-color)] self-start sm:self-auto">
                  <button
                    onClick={() => setDashboardChartType('area')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      dashboardChartType === 'area'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    Trend Area Chart
                  </button>
                  <button
                    onClick={() => setDashboardChartType('bar')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      dashboardChartType === 'bar'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    Monthly Bar Breakdown
                  </button>
                </div>
              </div>

              {monthlySpendingData.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-[var(--border-color)] rounded-xl bg-[var(--bg-subtle)]">
                  <p className="text-xs text-[var(--text-muted)]">
                    No saved bills yet. Scan and add bills in the Scanner tab to view monthly spending trends!
                  </p>
                </div>
              ) : (
                <>
                  <div className="h-80 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {dashboardChartType === 'area' ? (
                        <AreaChart data={monthlySpendingData} margin={{ top: 10, right: 20, left: 10, bottom: 5 }}>
                          <defs>
                            <linearGradient id="grandTotalGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#6366f1" stopOpacity={0.45} />
                              <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                            </linearGradient>
                            <linearGradient id="taxableGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke={theme === 'dark' ? '#1e293b' : '#e2e8f0'}
                          />
                          <XAxis
                            dataKey="month"
                            tick={{ fill: theme === 'dark' ? '#94a3b8' : '#64748b', fontSize: 12 }}
                          />
                          <YAxis
                            tickFormatter={(val) => `₹${val}`}
                            tick={{ fill: theme === 'dark' ? '#94a3b8' : '#64748b', fontSize: 12 }}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: theme === 'dark' ? '#0f172a' : '#ffffff',
                              borderColor: theme === 'dark' ? '#1e293b' : '#e2e8f0',
                              borderRadius: '12px',
                              fontSize: '12px',
                            }}
                            formatter={(value: any, name: any) => [`₹${Number(value || 0).toFixed(2)}`, String(name || '')]}
                          />
                          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                          <Area
                            type="monotone"
                            dataKey="totalSpend"
                            name="Grand Total Spend (₹)"
                            stroke="#6366f1"
                            strokeWidth={2.5}
                            fillOpacity={1}
                            fill="url(#grandTotalGradient)"
                          />
                          <Area
                            type="monotone"
                            dataKey="taxableSpend"
                            name="Taxable / Net Amount (₹)"
                            stroke="#10b981"
                            strokeWidth={2}
                            fillOpacity={1}
                            fill="url(#taxableGradient)"
                          />
                          <Area
                            type="monotone"
                            dataKey="gstSpend"
                            name="Total GST / Tax (₹)"
                            stroke="#f59e0b"
                            strokeWidth={2}
                            fillOpacity={0.15}
                            fill="#f59e0b"
                          />
                        </AreaChart>
                      ) : (
                        <BarChart data={monthlySpendingData} margin={{ top: 10, right: 20, left: 10, bottom: 5 }}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke={theme === 'dark' ? '#1e293b' : '#e2e8f0'}
                          />
                          <XAxis
                            dataKey="month"
                            tick={{ fill: theme === 'dark' ? '#94a3b8' : '#64748b', fontSize: 12 }}
                          />
                          <YAxis
                            tickFormatter={(val) => `₹${val}`}
                            tick={{ fill: theme === 'dark' ? '#94a3b8' : '#64748b', fontSize: 12 }}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: theme === 'dark' ? '#0f172a' : '#ffffff',
                              borderColor: theme === 'dark' ? '#1e293b' : '#e2e8f0',
                              borderRadius: '12px',
                              fontSize: '12px',
                            }}
                            formatter={(value: any, name: any) => [`₹${Number(value || 0).toFixed(2)}`, String(name || '')]}
                          />
                          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                          <Bar
                            dataKey="taxableSpend"
                            name="Taxable / Net Amount (₹)"
                            fill="#10b981"
                            radius={[6, 6, 0, 0]}
                          />
                          <Bar
                            dataKey="gstSpend"
                            name="Total GST / Tax (₹)"
                            fill="#f59e0b"
                            radius={[6, 6, 0, 0]}
                          />
                          <Bar
                            dataKey="totalSpend"
                            name="Grand Total Spend (₹)"
                            fill="#6366f1"
                            radius={[6, 6, 0, 0]}
                          />
                        </BarChart>
                      )}
                    </ResponsiveContainer>
                  </div>

                  {/* Monthly Summary Breakdown Table */}
                  <div className="border border-[var(--border-color)] rounded-xl overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[var(--bg-subtle)] text-[11px] font-bold uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
                          <th className="py-2.5 px-3">Month</th>
                          <th className="py-2.5 px-3 text-right">Bills Scanned</th>
                          <th className="py-2.5 px-3 text-right">Taxable / Net (₹)</th>
                          <th className="py-2.5 px-3 text-right">Total GST / Tax (₹)</th>
                          <th className="py-2.5 px-3 text-right">Grand Total Spend (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)]">
                        {monthlySpendingData.map((row) => (
                          <tr key={row.yearMonthKey} className="hover:bg-[var(--bg-subtle)]/50">
                            <td className="py-2.5 px-3 font-semibold">{row.month}</td>
                            <td className="py-2.5 px-3 text-right font-mono">{row.billCount}</td>
                            <td className="py-2.5 px-3 text-right font-mono">₹{row.taxableSpend.toFixed(2)}</td>
                            <td className="py-2.5 px-3 text-right font-mono text-amber-500">
                              ₹{row.gstSpend.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-500">
                              ₹{row.totalSpend.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 4: EXACT TEXT ARCHIVE & SAVED DOCUMENTS                           */}
        {/* ===================================================================== */}
        {activeTab === 'history' && (
          <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)] p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Saved Verbatim Text History ({savedDocuments.length})</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {currentUser
                    ? `Synced to your personal Google account (${currentUser.email})`
                    : 'View, copy, or download the exact extracted text of every scanned PDF or Image'}
                </p>
              </div>
              {!currentUser && (
                <button
                  onClick={() => setIsSignInModalOpen(true)}
                  disabled={isSigningIn}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isSigningIn ? 'Signing in...' : 'Sign in to Save History'}</span>
                </button>
              )}
            </div>

            {savedDocuments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                No documents scanned yet. Upload a PDF or Image in the Scanner tab.
              </p>
            ) : (
              <div className="space-y-3">
                {savedDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold">{doc.fileName}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-500 font-semibold">
                          {doc.fileType} • {doc.pageCount} Page(s)
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">{doc.createdAt}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleCopyText(doc.extractedText)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-xs font-semibold cursor-pointer"
                        >
                          Copy Exact Text
                        </button>
                        <button
                          onClick={() => handleExportTxt(doc.extractedText, `${doc.fileName}_Exact.txt`)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Download .TXT
                        </button>
                        <button
                          onClick={() => handleDeleteRecord(doc.id)}
                          title="Delete Document from History"
                          className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <pre className="text-xs font-mono bg-[var(--bg-card)] p-3 rounded-lg border border-[var(--border-color)] max-h-48 overflow-y-auto whitespace-pre-wrap">
                      {doc.extractedText}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {/* ===================================================================== */}
        {/* TAB 5: GSTR-2B RECONCILIATION ENGINE (PART 2)                         */}
        {/* ===================================================================== */}
        {activeTab === 'gstr2b' && (
          hasPlanEntitlement(activePlanId, 'gstr2bReconciliation') ? (
            <Gstr2bReconciliationTab
              bills={savedBills}
              activeClient={activeClientObj}
              showToast={showToast}
            />
          ) : (
            <PlanGateCard
              featureTitle="GSTR-2B Reconciliation, Vendor Follow-Ups & GSTR-3B Working"
              featureDescription="Match B2B, B2BA, CDNR & CDNRA portal statements against your Purchase Register, group missing ITC by vendor GSTIN for WhatsApp/Email follow-ups, and export GSTR-3B Table 4 & HSN working papers."
              requiredPlanId="pro"
              activePlanId={activePlanId}
              isSignedIn={Boolean(currentUser)}
              isActivating={activatingPlanId === 'pro'}
              onSelectPlan={handleSelectSubscriptionPlan}
              onViewPricing={() => navigateTo('/pricing')}
            />
          )
        )}

        {/* ===================================================================== */}
        {/* TAB 6: CLIENT-WISE WORKSPACE & TEAM ACCESS (PARTS 3 & 4)              */}
        {/* ===================================================================== */}
        {activeTab === 'clients_team' && (
          <ClientsAndTeamPanel
            clients={clients}
            activeClientId={activeClientId}
            onSelectClient={(id) => {
              const found = clients.find((c) => c.id === id);
              handleSwitchActiveClient(
                id,
                found ? `Switched active client to "${found.name}"` : undefined
              );
            }}
            onSaveClient={async (client) => {
              const isExisting = clients.some((c) => c.id === client.id);
              if (!isExisting && !canCreateAdditionalClient(activePlanId, clients.length)) {
                showToast(
                  `Client limit reached for ${SUBSCRIPTION_PLANS[activePlanId].name}. Activate the ₹0 Launch Offer to add more clients.`
                );
                return;
              }
              setClients((prev) => {
                const exists = prev.some((c) => c.id === client.id);
                return exists ? prev.map((c) => (c.id === client.id ? client : c)) : [...prev, client];
              });
              if (currentUser) {
                await saveClientToFirestore(currentUser.uid, client);
              }
            }}
            onDeleteClient={async (clientId) => {
              setClients((prev) => prev.filter((c) => c.id !== clientId));
              if (activeClientId === clientId) handleSwitchActiveClient(DEFAULT_CLIENT_ID);
              if (currentUser) {
                await deleteClientFromFirestore(currentUser.uid, clientId);
              }
              showToast('Deleted client workspace.');
            }}
            bills={savedBills}
            teamMembers={teamMembers}
            currentFirmRole={currentFirmRole}
            onChangeFirmRole={setCurrentFirmRole}
            onSaveTeamMember={async (member) => {
              if (!hasPlanEntitlement(activePlanId, 'teamRbac')) {
                showToast('Team Access RBAC requires Firm / Enterprise (₹0 Launch Offer).');
                return;
              }
              setTeamMembers((prev) => [...prev.filter((m) => m.id !== member.id), member]);
              if (currentUser) {
                await saveTeamMemberToFirestore(currentUser.uid, member);
              }
            }}
            onRemoveTeamMember={async (memberId) => {
              setTeamMembers((prev) => prev.filter((m) => m.id !== memberId));
              if (currentUser) {
                await deleteTeamMemberFromFirestore(currentUser.uid, memberId);
              }
              showToast('Removed team member.');
            }}
            activePlanId={activePlanId}
            isSignedIn={Boolean(currentUser)}
            activatingPlanId={activatingPlanId}
            onSelectSubscriptionPlan={handleSelectSubscriptionPlan}
            onViewPricing={() => navigateTo('/pricing')}
            showToast={showToast}
          />
        )}

        {/* ===================================================================== */}
        {/* TAB 7: ACCURACY BENCHMARK, API KEYS & PRIVACY DELETE (PARTS 5, 6, 9)  */}
        {/* ===================================================================== */}
        {activeTab === 'accuracy_api' && (
          <AccuracyAndApiPanel
            bills={workspaceScopedBills}
            apiKeys={apiKeys}
            isLoggedIn={Boolean(currentUser)}
            activePlanId={activePlanId}
            activatingPlanId={activatingPlanId}
            onSelectSubscriptionPlan={handleSelectSubscriptionPlan}
            onViewPricing={() => navigateTo('/pricing')}
            onGenerateApiKey={async (label) => {
              if (!currentUser) {
                showToast('Please sign in with a verified Google account to manage API keys.');
                return undefined as any;
              }
              if (!hasPlanEntitlement(activePlanId, 'apiKeysAccess')) {
                showToast('Developer API Keys require Firm / Enterprise (₹0 Launch Offer).');
                return undefined as any;
              }
              try {
                const created = await createAndSaveApiKeyToFirestore(currentUser.uid, label);
                showToast('Generated new API key.');
                return created;
              } catch (err) {
                const msg =
                  err instanceof Error && err.message
                    ? err.message
                    : 'Public REST API key registration is temporarily unavailable.';
                showToast(msg);
                return undefined as any;
              }
            }}
            onRevokeApiKey={async (keyId, keyHash) => {
              if (!currentUser) {
                showToast('Please sign in with a verified Google account to revoke API keys.');
                return;
              }
              try {
                await revokeApiKeyInFirestore(currentUser.uid, keyId, keyHash);
                showToast('API key revoked.');
              } catch (err) {
                const msg =
                  err instanceof Error && err.message
                    ? err.message
                    : 'Could not confirm API key revocation. Please retry.';
                showToast(msg);
              }
            }}
            onDeleteAllUserData={async (): Promise<AccountDataDeletionResult> => {
              const knownClientIds = Array.from(
                new Set([activeClientId, ...clients.map((c) => c.id)])
              );
              const result = await runCompleteAccountDataDeletion({
                isSignedIn: Boolean(currentUser),
                deleteFirestoreData: currentUser
                  ? () => deleteEntireUserAccountDataFromFirestore(currentUser.uid, knownClientIds)
                  : undefined,
                storage: typeof window !== 'undefined' ? window.localStorage : null,
                onClearMemoryState: () => {
                  suppressPostDeletionResyncRef.current = true;
                  setSavedBills([]);
                  setSavedDocuments([]);
                  setClients([]);
                  setActiveClientId(DEFAULT_CLIENT_ID);
                  setTeamMembers([]);
                  setApiKeys([]);
                  setTallySettings(DEFAULT_TALLY_SETTINGS);
                  setBatchQueue([]);
                  setRecentlyAddedBillIds([]);
                  setSearchQuery('');
                  setDateFilter('');
                  setReviewQueueFilter('ALL');
                  setGstVerifyResult(null);
                  setIsTallyModalOpen(false);
                  resetActiveScannerDraft();
                },
              });
              showToast(formatAccountDeletionSummary(result, Boolean(currentUser)));
              return result;
            }}
            showToast={showToast}
          />
        )}
        </div>
        )}

        {/* TallyPrime XML, Zoho Books CSV & Busy Excel Export Modal (Part 1) */}
        <TallyExportModal
          isOpen={isTallyModalOpen}
          onClose={() => setIsTallyModalOpen(false)}
          bills={filteredBills}
          tallySettings={tallySettings}
          onSaveTallySettings={(next) => {
            setTallySettings(next);
            if (currentUser) {
              saveTallySettingsToFirestore(currentUser.uid, next);
            }
          }}
          onJumpToFixBill={handleJumpToFixBill}
          activeClientName={activeClientObj.name}
          activePlanId={activePlanId}
          isSignedIn={Boolean(currentUser)}
          activatingPlanId={activatingPlanId}
          onSelectSubscriptionPlan={handleSelectSubscriptionPlan}
          showToast={showToast}
        />

        {/* 11-Section Conversion-Focused CA Homepage (shown on root '/' and '/hi') */}
        {(currentPath === '/' || currentPath === '/hi') && (
          <LedgerSutraHomepageSections
            onNavigate={navigateTo}
            onOpenWorkspaceTab={handleOpenWorkspaceTab}
            onTriggerUpload={() => fileInputRef.current?.click()}
            savedBillsCount={savedBills.length}
            onSignInRequest={() => setIsSignInModalOpen(true)}
            currentPath={currentPath}
            activePlanId={activePlanId}
            isSignedIn={Boolean(currentUser)}
            activatingPlanId={activatingPlanId}
            onSelectSubscriptionPlan={handleSelectSubscriptionPlan}
          />
        )}
      </main>

      {/* NoSQL Raw JSON Document Modal */}
      {showNoSqlJsonModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Code2 className="w-4 h-4 text-indigo-500" />
                {BRAND_NAME} Dynamic NoSQL Document Structure
              </h3>
              <button onClick={() => setShowNoSqlJsonModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="text-xs font-mono bg-[var(--bg-subtle)] p-4 rounded-xl border border-[var(--border-color)] max-h-[420px] overflow-auto">
              {JSON.stringify(
                {
                  app: BRAND_NAME,
                  domain: SITE_DOMAIN,
                  currentBill: {
                    fileName: uploadedFileName,
                    shopName,
                    sellerGstin,
                    invoiceNumber,
                    billDate,
                    grandTotal: calculatedGrandTotal,
                    auditStatus: currentBillAudit.status,
                    productCount: billItems.length,
                    products: billItems,
                  },
                },
                null,
                2
              )}
            </pre>
          </div>
        </div>
      )}

      {/* Comprehensive SaaS Footer with CA SEO Links, Resource Guides & Disclaimer */}
      <LedgerSutraFooter
        onNavigate={navigateTo}
        onOpenWorkspaceTab={handleOpenWorkspaceTab}
        currentPath={currentPath}
      />

      {/* Mobile Fixed Thumb-Zone Bottom Navigation Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-header)] backdrop-blur-md border-t border-[var(--border-color)] grid grid-cols-5 items-center h-14 px-1"
      >
        <a
          href={currentPath === '/hi' || currentPath.startsWith('/hi/') ? '/hi' : '/'}
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              setIsMobileMenuOpen(false);
              navigateTo(currentPath === '/hi' || currentPath.startsWith('/hi/') ? '/hi' : '/');
            }
          }}
          className={`flex flex-col items-center justify-center h-full gap-0.5 cursor-pointer ${
            (currentPath === '/' || currentPath === '/hi') && activeTab === 'scanner' && !isMobileMenuOpen
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span className="text-[10px] leading-none">
            {currentPath === '/hi' || currentPath.startsWith('/hi/') ? 'होम' : 'Home'}
          </span>
        </a>

        <a
          href="/app"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              setIsMobileMenuOpen(false);
              handleOpenWorkspaceTab('scanner');
            }
          }}
          className={`flex flex-col items-center justify-center h-full gap-0.5 cursor-pointer ${
            activeTab === 'scanner' && currentPath === '/app'
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <ScanLine className="w-4 h-4" />
          <span className="text-[10px] leading-none">
            {currentPath === '/hi' || currentPath.startsWith('/hi/') ? 'बिल स्कैन' : 'Scan Bill'}
          </span>
        </a>

        <a
          href="/app"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              setIsMobileMenuOpen(false);
              handleOpenWorkspaceTab('master_sheet');
            }
          }}
          className={`flex flex-col items-center justify-center h-full gap-0.5 cursor-pointer ${
            activeTab === 'master_sheet'
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span className="text-[10px] leading-none tabular-nums">
            {currentPath === '/hi' || currentPath.startsWith('/hi/')
              ? `शीट (${savedBills.length})`
              : `Sheet (${savedBills.length})`}
          </span>
        </a>

        <a
          href={currentPath === '/hi' || currentPath.startsWith('/hi/') ? '/hi/gstr-2b-reconciliation-excel' : '/gstr-2b-reconciliation-excel'}
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              setIsMobileMenuOpen(false);
              handleOpenWorkspaceTab('gstr2b');
            }
          }}
          className={`flex flex-col items-center justify-center h-full gap-0.5 cursor-pointer ${
            activeTab === 'gstr2b'
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span className="text-[10px] leading-none">GSTR-2B</span>
        </a>

        <button
          type="button"
          onClick={() => {
            setIsMobileMenuOpen((prev) => !prev);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex flex-col items-center justify-center h-full gap-0.5 cursor-pointer ${
            isMobileMenuOpen
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span className="text-[10px] leading-none">
            {currentPath === '/hi' || currentPath.startsWith('/hi/') ? 'मेनू' : 'Menu'}
          </span>
        </button>
      </nav>
    </div>
  );
}

// Part 9.4: Production Error Boundary wrapping the entire application
class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected UI error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[CA Saarthi AI ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-6">
          <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-slate-900 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-400 font-bold text-base">
              <AlertTriangle className="w-5 h-5" />
              <span>CA Saarthi AI Workspace Recovery</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              The interface encountered an unexpected rendering error. Your saved invoices and client workspaces in Firestore remain safe.
            </p>
            <pre className="text-[11px] font-mono bg-slate-950 p-3 rounded-lg border border-slate-800 text-rose-300 overflow-x-auto">
              {this.state.errorMessage}
            </pre>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.reload();
              }}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              Reload CA Saarthi AI Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function WrappedApp(props: AppLaunchProps = {}) {
  return (
    <AppErrorBoundary>
      <App {...props} />
    </AppErrorBoundary>
  );
}
