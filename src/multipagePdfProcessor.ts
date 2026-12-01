import {
  extractStructuredPdfPageEvidence,
  type PdfPageEvidence,
  type TesseractPageEvidence,
} from './fieldEvidence';

export const DEFAULT_MAX_PDF_PAGES = 10;
export const MAX_REST_PAYLOAD_BYTES = 15 * 1024 * 1024; // 15 MB REST API body limit
export const MAX_WORKSPACE_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB workspace file upload limit
export const PER_PAGE_REQUEST_TIMEOUT_MS = 25000; // 25-second per-page client request timeout
export const MIN_EMBEDDED_PAGE_TEXT_CHARS = 25;
export const MIN_OCR_READABLE_TEXT_CHARS = 15;
export const MAX_TRANSIENT_PAGE_RETRIES = 1;

export type PdfPageProcessingStatus =
  | 'Queued'
  | 'Processing'
  | 'Retrying'
  | 'Completed'
  | 'Needs Review'
  | 'Failed';

export type PageExtractionSource =
  | 'embedded_pdf_text'
  | 'gemini_vision'
  | 'tesseract_fallback'
  | 'none';

export interface PageProcessingStateRecord {
  pageNumber: number;
  status: PdfPageProcessingStatus;
  source: PageExtractionSource;
  attemptCount: number;
  retryCount: number;
  retryReason?: string;
  failureReason?: string;
  latencyMs: number;
  requestPayloadBytes: number;
  extractedCharCount: number;
}

export interface MultipageProgressSnapshot {
  currentPageNumber: number;
  totalPages: number;
  overallPercent: number;
  stageLabel: string;
  pageStates: PageProcessingStateRecord[];
  completedCount: number;
  needsReviewCount: number;
  failedCount: number;
  retriedPages: number[];
  documentStatus: 'processing' | 'completed' | 'completed_with_warnings' | 'failed';
}

export class PdfPageLimitExceededError extends Error {
  public readonly detectedPageCount: number;
  public readonly supportedMaxPages: number;
  public readonly fileName: string;

  constructor(fileName: string, detectedPageCount: number, supportedMaxPages: number) {
    const message = `PDF "${fileName}" has ${detectedPageCount} pages, which exceeds the supported maximum limit of ${supportedMaxPages} pages per file. No pages were silently truncated — please split the PDF into parts of up to ${supportedMaxPages} pages.`;
    super(message);
    this.name = 'PdfPageLimitExceededError';
    this.fileName = fileName;
    this.detectedPageCount = detectedPageCount;
    this.supportedMaxPages = supportedMaxPages;
  }
}

export interface CloudPageExtractionResponse {
  success: boolean;
  data?: Record<string, unknown>;
  fallbackReason?: string;
  httpStatus?: number;
  requestPayloadBytes?: number;
}

export interface RawPageInputAdapter {
  getPageCount: () => Promise<number> | number;
  extractEmbeddedPage: (pageNumber: number) => Promise<{
    pageEvidence: PdfPageEvidence;
    formattedText: string;
  }>;
  renderPageToImage: (pageNumber: number) => Promise<{
    imageDataUrl: string;
    release: () => void;
  }>;
}

export interface MultipageProcessorOptions {
  fileName: string;
  maxPages?: number;
  ocrLang?: string;
  perPageTimeoutMs?: number;
  retryDelayMs?: number;
  maxRestPayloadBytes?: number;
  callCloudOcrForPage: (params: {
    pageNumber: number;
    totalPages: number;
    imageDataUrl?: string;
    embeddedText: string;
    fileName: string;
    timeoutMs: number;
    requestPayloadBytes: number;
  }) => Promise<CloudPageExtractionResponse>;
  runLocalTesseractForPage: (params: {
    pageNumber: number;
    totalPages: number;
    imageDataUrl: string;
    ocrLang: string;
    onProgress?: (progress0to1: number) => void;
  }) => Promise<TesseractPageEvidence>;
  onProgress?: (snapshot: MultipageProgressSnapshot) => void;
}

export interface ProcessedPageOutput {
  pageNumber: number;
  state: PageProcessingStateRecord;
  text: string;
  pdfPageEvidence?: PdfPageEvidence;
  tesseractPageEvidence?: TesseractPageEvidence;
  aiData?: Record<string, unknown>;
  previewThumbnailDataUrl?: string;
}

export interface MultipageDocumentProcessingResult {
  fileName: string;
  totalPages: number;
  documentStatus: 'completed' | 'completed_with_warnings' | 'failed';
  hasPartialFailure: boolean;
  combinedRawText: string;
  orderedPages: ProcessedPageOutput[];
  pageStates: PageProcessingStateRecord[];
  pdfPages: PdfPageEvidence[];
  tesseractPages: TesseractPageEvidence[];
  mergedAiData: Record<string, unknown> | null;
  notices: string[];
  completedPageCount: number;
  needsReviewPageCount: number;
  failedPageCount: number;
  retriedPageNumbers: number[];
  maxConcurrentRenderedImages: number;
  maxRequestPayloadBytes: number;
  totalLatencyMs: number;
  perPageLatenciesMs: Record<number, number>;
  progressHistory: MultipageProgressSnapshot[];
}

/**
 * Existing text-quality check: verifies embedded PDF text has sufficient length (>= 25 chars)
 * and meaningful alphanumeric or Indic characters rather than whitespace/garbled symbols.
 */
export function isEmbeddedPageTextSufficient(rawText: string): boolean {
  const trimmed = String(rawText || '').trim();
  if (trimmed.length < MIN_EMBEDDED_PAGE_TEXT_CHARS) {
    return false;
  }
  const meaningfulChars = (trimmed.match(/[A-Za-z0-9\u0900-\u097F]/g) || []).length;
  return meaningfulChars >= 10;
}

/**
 * Verifies whether OCR-extracted text meets the existing minimum readable threshold (>= 15 chars).
 */
export function isOcrTextReadable(rawText: string): boolean {
  const trimmed = String(rawText || '').trim();
  if (trimmed.length < MIN_OCR_READABLE_TEXT_CHARS) {
    return false;
  }
  const meaningfulChars = (trimmed.match(/[A-Za-z0-9\u0900-\u097F]/g) || []).length;
  return meaningfulChars >= 6;
}

/**
 * Determines whether a cloud OCR failure is transient (eligible for 1 page-level retry)
 * vs. permanent (must NOT be retried).
 */
export function isTransientPageOcrFailure(
  fallbackReason?: string,
  httpStatus?: number
): boolean {
  if (typeof httpStatus === 'number') {
    if (httpStatus === 408 || httpStatus === 429 || httpStatus >= 500) {
      return true;
    }
    if (httpStatus >= 400 && httpStatus < 500) {
      return false;
    }
  }
  const reason = String(fallbackReason || '').toUpperCase().trim();
  if (!reason) return false;
  if (
    reason === 'CLIENT_TIMEOUT' ||
    reason === 'AI_TIMEOUT' ||
    reason === 'TIMEOUT' ||
    reason === 'NETWORK_ERROR' ||
    reason === 'HTTP_408' ||
    reason === 'HTTP_429' ||
    reason === 'RATE_LIMIT' ||
    reason === 'RATE_LIMITED' ||
    reason === 'HTTP_500' ||
    reason === 'HTTP_502' ||
    reason === 'HTTP_503' ||
    reason === 'HTTP_504' ||
    reason === 'AI_REQUEST_FAILED' ||
    reason === 'SERVER_ERROR'
  ) {
    return true;
  }
  return false;
}

/**
 * Estimates the UTF-8 byte size of the JSON payload sent to /api/extract-document.
 */
export function measureExtractRequestPayloadBytes(payload: {
  images: Array<{ mimeType: string; data: string }>;
  embeddedText: string;
  fileName: string;
}): number {
  const jsonStr = JSON.stringify(payload);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(jsonStr).byteLength;
  }
  return Buffer.byteLength(jsonStr, 'utf8');
}

/**
 * Merges structured Gemini AI responses across pages 1..N in original PDF order:
 * - Preserves supplier/buyer/header identity fields from the first page that supplies them
 *   (and fills any extended footer/bank fields found on later pages).
 * - Preserves all `billItems` in strict page order 1..N with accurate `pageNumber`.
 * - Resolves invoice-level totals (`subtotal`, `cgstAmount`, `sgstAmount`, `igstAmount`,
 *   `taxAmount`, `discountAmount`, `otherCharges`, `roundOff`, `grandTotal`) from the last
 *   page that contains explicit summary totals, or falls back to summing extracted items.
 */
export function mergeOrderedPageAiData(
  orderedPages: ProcessedPageOutput[],
  combinedRawText: string
): Record<string, unknown> | null {
  const pagesWithAi = orderedPages.filter((p) => p.aiData && typeof p.aiData === 'object');
  if (pagesWithAi.length === 0) {
    return null;
  }

  const merged: Record<string, unknown> = {
    docType: 'SHOP_BILL',
    confidence: 0,
    shopName: '',
    sellerGstin: '',
    supplierPan: '',
    supplierAddress: '',
    supplierState: '',
    buyerName: '',
    buyerGstin: '',
    buyerAddress: '',
    buyerState: '',
    invoiceNumber: '',
    billDate: '',
    dueDate: '',
    placeOfSupply: '',
    voucherType: 'Tax Invoice',
    paymentMode: 'Cash / UPI',
    paymentTerms: '',
    poNumber: '',
    irn: '',
    ewayBillNo: '',
    eInvoiceQr: '',
    currency: '',
    bankName: '',
    bankAccountNo: '',
    bankIfsc: '',
    isBillOfEntry: null,
    boeNumber: '',
    boeDate: '',
    portCode: '',
    subtotal: null,
    cgstAmount: null,
    sgstAmount: null,
    igstAmount: null,
    taxAmount: null,
    discountAmount: null,
    otherCharges: null,
    roundOff: null,
    grandTotal: null,
    extraHeaderFields: [],
    billItems: [],
    fieldEvidence: {},
    exactRawText: combinedRawText,
  };

  const stringHeaderKeys = [
    'shopName',
    'sellerGstin',
    'supplierPan',
    'supplierAddress',
    'supplierState',
    'buyerName',
    'buyerGstin',
    'buyerAddress',
    'buyerState',
    'invoiceNumber',
    'billDate',
    'dueDate',
    'placeOfSupply',
    'voucherType',
    'paymentMode',
    'paymentTerms',
    'poNumber',
    'irn',
    'ewayBillNo',
    'eInvoiceQr',
    'currency',
    'bankName',
    'bankAccountNo',
    'bankIfsc',
    'boeNumber',
    'boeDate',
    'portCode',
  ];

  const numericTotalKeys = [
    'subtotal',
    'cgstAmount',
    'sgstAmount',
    'igstAmount',
    'taxAmount',
    'discountAmount',
    'otherCharges',
    'roundOff',
    'grandTotal',
  ];

  const allBillItems: Record<string, unknown>[] = [];
  const mergedEvidence: Record<string, unknown> = {};
  const mergedExtraHeaders: Array<{ key: string; value: string }> = [];
  const seenExtraHeaderKeys = new Set<string>();
  const confidences: number[] = [];

  for (const pageOut of orderedPages) {
    const d = pageOut.aiData;
    if (!d) continue;

    const conf = Number(d.confidence);
    if (Number.isFinite(conf) && conf > 0) {
      confidences.push(conf);
    }

    for (const key of stringHeaderKeys) {
      const currentVal = String(merged[key] || '').trim();
      const incomingVal = typeof d[key] === 'string' ? String(d[key]).trim() : '';
      if (!currentVal && incomingVal) {
        merged[key] = incomingVal;
      } else if (
        (key === 'voucherType' && currentVal === 'Tax Invoice' && incomingVal && incomingVal !== 'Tax Invoice') ||
        (key === 'paymentMode' && currentVal === 'Cash / UPI' && incomingVal && incomingVal !== 'Cash / UPI')
      ) {
        merged[key] = incomingVal;
      }
    }

    if (merged.isBillOfEntry === null && typeof d.isBillOfEntry === 'boolean') {
      merged.isBillOfEntry = d.isBillOfEntry;
    }

    // Invoice summary totals on multi-page invoices usually appear on the final page.
    // Overwrite with later page's printed totals when non-null and non-zero (or when still null).
    for (const totalKey of numericTotalKeys) {
      const rawVal = d[totalKey];
      if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
        const num = Number(rawVal);
        if (Number.isFinite(num)) {
          if (merged[totalKey] === null || num !== 0) {
            merged[totalKey] = num;
          }
        }
      }
    }

    if (Array.isArray(d.extraHeaderFields)) {
      for (const entry of d.extraHeaderFields) {
        if (entry && typeof entry === 'object' && 'key' in entry && 'value' in entry) {
          const k = String((entry as any).key || '').trim();
          const v = String((entry as any).value ?? '').trim();
          if (k && !seenExtraHeaderKeys.has(k.toLowerCase())) {
            seenExtraHeaderKeys.add(k.toLowerCase());
            mergedExtraHeaders.push({ key: k, value: v });
          }
        }
      }
    }

    if (d.fieldEvidence && typeof d.fieldEvidence === 'object') {
      for (const [fKey, fEv] of Object.entries(d.fieldEvidence as Record<string, unknown>)) {
        if (!fEv || typeof fEv !== 'object') continue;
        if (!mergedEvidence[fKey]) {
          mergedEvidence[fKey] = {
            ...(fEv as Record<string, unknown>),
            pageNumber:
              typeof (fEv as any).pageNumber === 'number' && (fEv as any).pageNumber >= 1
                ? (fEv as any).pageNumber
                : pageOut.pageNumber,
          };
        }
      }
    }

    if (Array.isArray(d.billItems)) {
      for (const rawItem of d.billItems) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const itemObj = { ...(rawItem as Record<string, unknown>) };
        const existingPage = Number(itemObj.pageNumber);
        itemObj.pageNumber =
          Number.isInteger(existingPage) && existingPage >= 1
            ? existingPage
            : pageOut.pageNumber;
        allBillItems.push(itemObj);
      }
    }
  }

  merged.confidence =
    confidences.length > 0
      ? Number((confidences.reduce((a, b) => a + b, 0) / confidences.length).toFixed(1))
      : 0;
  merged.extraHeaderFields = mergedExtraHeaders;
  merged.billItems = allBillItems;
  merged.fieldEvidence = mergedEvidence;
  merged.exactRawText = combinedRawText;

  return merged;
}

/**
 * Executes bounded, sequential page-by-page PDF processing with:
 * - Explicit page-limit enforcement (default 10 pages, zero silent truncation)
 * - Embedded PDF text check first (preserving existing >= 25 char quality check)
 * - Single-page rendering when embedded text is insufficient (maxConcurrentRenderedImages === 1)
 * - 15 MB per-request REST body guard and 25-second per-page client timeout
 * - Exactly 1 retry for transient page-level errors (never retrying permanent errors)
 * - Per-page local Tesseract (eng+hin) fallback when cloud OCR fails
 * - Partial failure resilience (preserving all completed pages in original PDF order)
 * - Monotonic progress updates that never decrease or reset to zero on retry
 */
export async function processMultipagePdfDocument(
  adapter: RawPageInputAdapter,
  options: MultipageProcessorOptions
): Promise<MultipageDocumentProcessingResult> {
  const docStartTime = Date.now();
  const maxPages = options.maxPages ?? DEFAULT_MAX_PDF_PAGES;
  const ocrLang = options.ocrLang ?? 'eng+hin';
  const perPageTimeoutMs = options.perPageTimeoutMs ?? PER_PAGE_REQUEST_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? 150;
  const maxRestPayloadBytes = options.maxRestPayloadBytes ?? MAX_REST_PAYLOAD_BYTES;

  const totalPages = await adapter.getPageCount();
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error(`Invalid PDF page count (${totalPages}) for "${options.fileName}".`);
  }

  // Requirement 2 & 7.12: Never silently truncate PDFs above the configured page limit.
  if (totalPages > maxPages) {
    throw new PdfPageLimitExceededError(options.fileName, totalPages, maxPages);
  }

  const pageStates: PageProcessingStateRecord[] = Array.from({ length: totalPages }, (_, idx) => ({
    pageNumber: idx + 1,
    status: 'Queued',
    source: 'none',
    attemptCount: 0,
    retryCount: 0,
    latencyMs: 0,
    requestPayloadBytes: 0,
    extractedCharCount: 0,
  }));

  const progressHistory: MultipageProgressSnapshot[] = [];
  let highestPercentEmitted = 0;

  const emitMonotonicProgress = (
    currentPageNumber: number,
    candidatePercent: number,
    stageLabel: string,
    docStatus: MultipageProgressSnapshot['documentStatus'] = 'processing'
  ) => {
    const clampedCandidate = Math.min(100, Math.max(0, Math.round(candidatePercent)));
    const monotonicPercent = Math.max(highestPercentEmitted, clampedCandidate);
    highestPercentEmitted = monotonicPercent;

    const completedCount = pageStates.filter((p) => p.status === 'Completed').length;
    const needsReviewCount = pageStates.filter((p) => p.status === 'Needs Review').length;
    const failedCount = pageStates.filter((p) => p.status === 'Failed').length;
    const retriedPages = pageStates.filter((p) => p.retryCount > 0).map((p) => p.pageNumber);

    const snapshot: MultipageProgressSnapshot = {
      currentPageNumber,
      totalPages,
      overallPercent: monotonicPercent,
      stageLabel,
      pageStates: pageStates.map((s) => ({ ...s })),
      completedCount,
      needsReviewCount,
      failedCount,
      retriedPages,
      documentStatus: docStatus,
    };

    progressHistory.push(snapshot);
    options.onProgress?.(snapshot);
  };

  let activeRenderedImages = 0;
  let maxConcurrentRenderedImages = 0;
  let maxRequestPayloadBytes = 0;
  const perPageLatenciesMs: Record<number, number> = {};
  const orderedPages: ProcessedPageOutput[] = [];
  const notices: string[] = [];

  emitMonotonicProgress(1, 5, `Queued ${totalPages} PDF page(s) for sequential extraction...`);

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const pageNum = pageIndex + 1;
    const pageState = pageStates[pageIndex];
    const pageStartMs = Date.now();

    // Base progress bands per page so overallPercent moves monotonically across 1..totalPages
    const pageBandStart = 8 + Math.floor((pageIndex / totalPages) * 84);
    const pageBandMid = 8 + Math.floor(((pageIndex + 0.45) / totalPages) * 84);
    const pageBandLate = 8 + Math.floor(((pageIndex + 0.75) / totalPages) * 84);
    const pageBandDone = 8 + Math.floor(((pageIndex + 1) / totalPages) * 84);

    pageState.status = 'Processing';
    emitMonotonicProgress(
      pageNum,
      pageBandStart,
      `Page ${pageNum} of ${totalPages}: Extracting embedded PDF coordinate text...`
    );

    let embeddedEvidence: PdfPageEvidence | undefined;
    let embeddedText = '';
    try {
      const extracted = await adapter.extractEmbeddedPage(pageNum);
      embeddedEvidence = extracted.pageEvidence;
      embeddedText = String(extracted.formattedText || '').trim();
    } catch {
      embeddedText = '';
    }

    const hasSufficientEmbeddedText = isEmbeddedPageTextSufficient(embeddedText);

    if (hasSufficientEmbeddedText) {
      // Embedded text is high quality — no page image needs to be rendered for OCR.
      const reqPayloadBytes = measureExtractRequestPayloadBytes({
        images: [],
        embeddedText,
        fileName: options.fileName,
      });
      pageState.requestPayloadBytes = reqPayloadBytes;
      maxRequestPayloadBytes = Math.max(maxRequestPayloadBytes, reqPayloadBytes);

      let aiData: Record<string, unknown> | undefined;
      if (reqPayloadBytes <= maxRestPayloadBytes) {
        pageState.attemptCount = 1;
        emitMonotonicProgress(
          pageNum,
          pageBandMid,
          `Page ${pageNum} of ${totalPages}: Structuring digital PDF text layer...`
        );
        let cloudRes = await options.callCloudOcrForPage({
          pageNumber: pageNum,
          totalPages,
          embeddedText,
          fileName: options.fileName,
          timeoutMs: perPageTimeoutMs,
          requestPayloadBytes: reqPayloadBytes,
        });

        if (
          !cloudRes.success &&
          isTransientPageOcrFailure(cloudRes.fallbackReason, cloudRes.httpStatus)
        ) {
          pageState.status = 'Retrying';
          pageState.retryCount = 1;
          pageState.retryReason = String(cloudRes.fallbackReason || `HTTP_${cloudRes.httpStatus || 503}`);
          emitMonotonicProgress(
            pageNum,
            pageBandMid,
            `Page ${pageNum} of ${totalPages}: Retrying after transient ${pageState.retryReason} (attempt 2 of 2)...`
          );
          if (retryDelayMs > 0) {
            await new Promise((r) => setTimeout(r, retryDelayMs));
          }
          pageState.attemptCount = 2;
          cloudRes = await options.callCloudOcrForPage({
            pageNumber: pageNum,
            totalPages,
            embeddedText,
            fileName: options.fileName,
            timeoutMs: perPageTimeoutMs,
            requestPayloadBytes: reqPayloadBytes,
          });
        }

        if (cloudRes.success && cloudRes.data) {
          aiData = cloudRes.data;
        }
      }

      const aiText = aiData && typeof aiData.exactRawText === 'string' ? aiData.exactRawText.trim() : '';
      const finalPageText = embeddedText.length >= aiText.length ? embeddedText : aiText;

      pageState.status = 'Completed';
      pageState.source = 'embedded_pdf_text';
      pageState.extractedCharCount = finalPageText.length;
      pageState.latencyMs = Math.max(1, Date.now() - pageStartMs);
      perPageLatenciesMs[pageNum] = pageState.latencyMs;

      orderedPages.push({
        pageNumber: pageNum,
        state: { ...pageState },
        text: finalPageText,
        pdfPageEvidence: embeddedEvidence,
        aiData,
      });

      emitMonotonicProgress(
        pageNum,
        pageBandDone,
        `Page ${pageNum} of ${totalPages}: Completed via embedded PDF text (${finalPageText.length} chars).`
      );
      continue;
    }

    // Step 4: Embedded text is insufficient (< 25 chars). Render ONLY this single page.
    emitMonotonicProgress(
      pageNum,
      pageBandMid,
      `Page ${pageNum} of ${totalPages}: Rendering 2.0x High-DPI page image for OCR...`
    );

    let activeImageDataUrl = '';
    let releaseRenderedPage: (() => void) | null = null;
    let previewThumbUrl: string | undefined;

    try {
      const rendered = await adapter.renderPageToImage(pageNum);
      activeImageDataUrl = rendered.imageDataUrl;
      releaseRenderedPage = rendered.release;
      previewThumbUrl = activeImageDataUrl;

      activeRenderedImages++;
      maxConcurrentRenderedImages = Math.max(maxConcurrentRenderedImages, activeRenderedImages);

      const mimeType = activeImageDataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
      const reqPayloadBytes = measureExtractRequestPayloadBytes({
        images: [{ mimeType, data: activeImageDataUrl }],
        embeddedText,
        fileName: options.fileName,
      });
      pageState.requestPayloadBytes = reqPayloadBytes;
      maxRequestPayloadBytes = Math.max(maxRequestPayloadBytes, reqPayloadBytes);

      // Step 3 & 7.13: Enforce existing 15 MB REST request body limit per page request
      if (reqPayloadBytes > maxRestPayloadBytes) {
        const sizeMb = (reqPayloadBytes / (1024 * 1024)).toFixed(2);
        const limitMsg = `Page ${pageNum} image payload (${sizeMb} MB) exceeds the 15 MB REST request limit.`;
        pageState.status = 'Failed';
        pageState.source = 'none';
        pageState.failureReason = limitMsg;
        pageState.latencyMs = Math.max(1, Date.now() - pageStartMs);
        perPageLatenciesMs[pageNum] = pageState.latencyMs;
        notices.push(`Page ${pageNum} of ${totalPages} failed: ${limitMsg}`);
        orderedPages.push({
          pageNumber: pageNum,
          state: { ...pageState },
          text: '',
          pdfPageEvidence: embeddedEvidence,
          previewThumbnailDataUrl: previewThumbUrl,
        });
        emitMonotonicProgress(pageNum, pageBandDone, `Page ${pageNum} of ${totalPages}: Failed (${limitMsg})`);
        continue;
      }

      // Step 5: Send individual page to Gemini Vision extraction endpoint (25s timeout)
      pageState.attemptCount = 1;
      emitMonotonicProgress(
        pageNum,
        pageBandMid,
        `Page ${pageNum} of ${totalPages}: Running Cloud Vision OCR...`
      );

      let cloudRes = await options.callCloudOcrForPage({
        pageNumber: pageNum,
        totalPages,
        imageDataUrl: activeImageDataUrl,
        embeddedText,
        fileName: options.fileName,
        timeoutMs: perPageTimeoutMs,
        requestPayloadBytes: reqPayloadBytes,
      });

      // Step 4: One retry only for transient page-level network, timeout, HTTP 429 or 5xx errors
      if (
        !cloudRes.success &&
        isTransientPageOcrFailure(cloudRes.fallbackReason, cloudRes.httpStatus)
      ) {
        const transientReason = String(
          cloudRes.fallbackReason || `HTTP_${cloudRes.httpStatus || 503}`
        );
        pageState.status = 'Retrying';
        pageState.retryCount = 1;
        pageState.retryReason = transientReason;

        emitMonotonicProgress(
          pageNum,
          pageBandMid,
          `Page ${pageNum} of ${totalPages}: Retrying Cloud Vision OCR after transient ${transientReason} (attempt 2 of 2)...`
        );

        if (retryDelayMs > 0) {
          await new Promise((r) => setTimeout(r, retryDelayMs));
        }

        pageState.attemptCount = 2;
        cloudRes = await options.callCloudOcrForPage({
          pageNumber: pageNum,
          totalPages,
          imageDataUrl: activeImageDataUrl,
          embeddedText,
          fileName: options.fileName,
          timeoutMs: perPageTimeoutMs,
          requestPayloadBytes: reqPayloadBytes,
        });
      }

      const cloudAiText =
        cloudRes.success && cloudRes.data && typeof cloudRes.data.exactRawText === 'string'
          ? String(cloudRes.data.exactRawText).trim()
          : '';
      const cloudAiItems =
        cloudRes.success && cloudRes.data && Array.isArray(cloudRes.data.billItems)
          ? cloudRes.data.billItems
          : [];

      if (cloudRes.success && cloudRes.data && (isOcrTextReadable(cloudAiText) || cloudAiItems.length > 0)) {
        const effectiveText =
          cloudAiText.length >= embeddedText.length ? cloudAiText : embeddedText;
        pageState.status = 'Completed';
        pageState.source = 'gemini_vision';
        pageState.extractedCharCount = effectiveText.length;
        pageState.latencyMs = Math.max(1, Date.now() - pageStartMs);
        perPageLatenciesMs[pageNum] = pageState.latencyMs;

        orderedPages.push({
          pageNumber: pageNum,
          state: { ...pageState },
          text: effectiveText,
          pdfPageEvidence: embeddedEvidence,
          aiData: cloudRes.data,
          previewThumbnailDataUrl: previewThumbUrl,
        });

        emitMonotonicProgress(
          pageNum,
          pageBandDone,
          `Page ${pageNum} of ${totalPages}: Completed via Cloud Vision OCR${
            pageState.retryCount > 0 ? ' (recovered on retry)' : ''
          }.`
        );
        continue;
      }

      // Step 6: Cloud OCR failed (after allowed retry if transient, or permanent/empty response) -> Run local Tesseract.js for this page
      const cloudFailReason = String(
        cloudRes.fallbackReason ||
          (cloudRes.httpStatus ? `HTTP_${cloudRes.httpStatus}` : 'EMPTY_AI_TEXT')
      );

      emitMonotonicProgress(
        pageNum,
        pageBandLate,
        `Page ${pageNum} of ${totalPages}: Cloud OCR unavailable (${cloudFailReason}) — running local Tesseract (eng+hin) fallback...`
      );

      let tesseractEvidence: TesseractPageEvidence | undefined;
      let tesseractErr: string | undefined;
      try {
        tesseractEvidence = await options.runLocalTesseractForPage({
          pageNumber: pageNum,
          totalPages,
          imageDataUrl: activeImageDataUrl,
          ocrLang,
          onProgress: (p) => {
            const subPct = pageBandLate + Math.floor(p * Math.max(1, pageBandDone - pageBandLate));
            emitMonotonicProgress(
              pageNum,
              subPct,
              `Page ${pageNum} of ${totalPages}: Local Tesseract OCR (${Math.round(p * 100)}%)...`
            );
          },
        });
      } catch (tErr: unknown) {
        tesseractErr = tErr instanceof Error ? tErr.message : String(tErr || 'Tesseract error');
      }

      const tesseractText = String(tesseractEvidence?.text || '').trim();
      const combinedFallbackPageText =
        tesseractText.length >= embeddedText.length ? tesseractText : embeddedText;

      if (isOcrTextReadable(combinedFallbackPageText)) {
        pageState.status = 'Needs Review';
        pageState.source = 'tesseract_fallback';
        pageState.extractedCharCount = combinedFallbackPageText.length;
        pageState.latencyMs = Math.max(1, Date.now() - pageStartMs);
        perPageLatenciesMs[pageNum] = pageState.latencyMs;

        notices.push(
          `Page ${pageNum} of ${totalPages}: Cloud Vision OCR fell back (${cloudFailReason}${
            pageState.retryCount > 0 ? ` after ${pageState.retryCount} retry` : ''
          }) — recovered via local Tesseract (${ocrLang}) OCR. Marked Needs Review.`
        );

        orderedPages.push({
          pageNumber: pageNum,
          state: { ...pageState },
          text: combinedFallbackPageText,
          pdfPageEvidence: embeddedEvidence,
          tesseractPageEvidence: tesseractEvidence,
          previewThumbnailDataUrl: previewThumbUrl,
        });

        emitMonotonicProgress(
          pageNum,
          pageBandDone,
          `Page ${pageNum} of ${totalPages}: Recovered via local Tesseract OCR (Needs Review).`
        );
      } else {
        // Both Cloud Vision OCR and local Tesseract failed to extract readable text on this page
        const failReason = tesseractErr
          ? `Cloud OCR failed (${cloudFailReason}) and local Tesseract failed (${tesseractErr}).`
          : `Cloud OCR failed (${cloudFailReason}) and local Tesseract returned insufficient readable text (${combinedFallbackPageText.length} chars).`;

        pageState.status = 'Failed';
        pageState.source = 'none';
        pageState.failureReason = failReason;
        pageState.extractedCharCount = 0;
        pageState.latencyMs = Math.max(1, Date.now() - pageStartMs);
        perPageLatenciesMs[pageNum] = pageState.latencyMs;

        notices.push(`Page ${pageNum} of ${totalPages} failed: ${failReason}`);

        orderedPages.push({
          pageNumber: pageNum,
          state: { ...pageState },
          text: '',
          pdfPageEvidence: embeddedEvidence,
          tesseractPageEvidence: tesseractEvidence,
          previewThumbnailDataUrl: previewThumbUrl,
        });

        emitMonotonicProgress(
          pageNum,
          pageBandDone,
          `Page ${pageNum} of ${totalPages}: Failed — ${failReason}`
        );
      }
    } catch (renderErr: unknown) {
      const msg =
        renderErr instanceof Error ? renderErr.message : String(renderErr || 'Page render failed');
      pageState.status = 'Failed';
      pageState.source = 'none';
      pageState.failureReason = `Failed to render PDF page ${pageNum}: ${msg}`;
      pageState.latencyMs = Math.max(1, Date.now() - pageStartMs);
      perPageLatenciesMs[pageNum] = pageState.latencyMs;

      notices.push(`Page ${pageNum} of ${totalPages} failed: ${pageState.failureReason}`);

      orderedPages.push({
        pageNumber: pageNum,
        state: { ...pageState },
        text: '',
        pdfPageEvidence: embeddedEvidence,
      });

      emitMonotonicProgress(
        pageNum,
        pageBandDone,
        `Page ${pageNum} of ${totalPages}: Failed — ${pageState.failureReason}`
      );
    } finally {
      // Step 3 & 7.14: Always release active rendered page image and canvas resources before next page
      if (activeImageDataUrl) {
        activeImageDataUrl = '';
        activeRenderedImages = Math.max(0, activeRenderedImages - 1);
      }
      if (releaseRenderedPage) {
        try {
          releaseRenderedPage();
        } catch {
          // ignore cleanup warnings
        }
      }
    }
  }

  // Step 7: Combine completed page results in strict original PDF order (1..totalPages)
  orderedPages.sort((a, b) => a.pageNumber - b.pageNumber);

  const completedTextBlocks: string[] = [];
  const pdfPages: PdfPageEvidence[] = [];
  const tesseractPages: TesseractPageEvidence[] = [];

  for (const pageOut of orderedPages) {
    if (pageOut.pdfPageEvidence && pageOut.pdfPageEvidence.lines.length > 0) {
      pdfPages.push(pageOut.pdfPageEvidence);
    }
    if (pageOut.tesseractPageEvidence) {
      tesseractPages.push(pageOut.tesseractPageEvidence);
    }
    if (
      (pageOut.state.status === 'Completed' || pageOut.state.status === 'Needs Review') &&
      pageOut.text.trim()
    ) {
      completedTextBlocks.push(
        totalPages > 1
          ? `=== Page ${pageOut.pageNumber} ===\n${pageOut.text.trim()}`
          : pageOut.text.trim()
      );
    }
  }

  const combinedRawText = completedTextBlocks.join('\n\n').trim();
  const completedPageCount = pageStates.filter((p) => p.status === 'Completed').length;
  const needsReviewPageCount = pageStates.filter((p) => p.status === 'Needs Review').length;
  const failedPageCount = pageStates.filter((p) => p.status === 'Failed').length;
  const retriedPageNumbers = pageStates.filter((p) => p.retryCount > 0).map((p) => p.pageNumber);

  const readablePageCount = completedPageCount + needsReviewPageCount;
  const hasPartialFailure = failedPageCount > 0 && readablePageCount > 0;

  let documentStatus: MultipageDocumentProcessingResult['documentStatus'];
  if (readablePageCount === 0) {
    documentStatus = 'failed';
  } else if (failedPageCount > 0 || needsReviewPageCount > 0) {
    documentStatus = 'completed_with_warnings';
  } else {
    documentStatus = 'completed';
  }

  if (hasPartialFailure) {
    const failedNums = pageStates
      .filter((p) => p.status === 'Failed')
      .map((p) => p.pageNumber)
      .join(', ');
    const preservedNums = pageStates
      .filter((p) => p.status === 'Completed' || p.status === 'Needs Review')
      .map((p) => p.pageNumber)
      .join(', ');
    notices.unshift(
      `Partial document extraction: Page(s) ${failedNums} of ${totalPages} remained unreadable and require manual verification. Completed page(s) (${preservedNums}) were preserved in order.`
    );
  }

  const mergedAiData = mergeOrderedPageAiData(orderedPages, combinedRawText);
  const totalLatencyMs = Math.max(1, Date.now() - docStartTime);

  const finalStageLabel =
    documentStatus === 'failed'
      ? `Extraction failed — all ${totalPages} page(s) unreadable`
      : documentStatus === 'completed_with_warnings'
      ? `Completed with warnings (${readablePageCount} of ${totalPages} page(s) extracted, ${failedPageCount} failed)`
      : `Completed all ${totalPages} page(s) successfully`;

  emitMonotonicProgress(totalPages, 100, finalStageLabel, documentStatus);

  return {
    fileName: options.fileName,
    totalPages,
    documentStatus,
    hasPartialFailure,
    combinedRawText,
    orderedPages,
    pageStates: pageStates.map((s) => ({ ...s })),
    pdfPages,
    tesseractPages,
    mergedAiData,
    notices,
    completedPageCount,
    needsReviewPageCount,
    failedPageCount,
    retriedPageNumbers,
    maxConcurrentRenderedImages,
    maxRequestPayloadBytes,
    totalLatencyMs,
    perPageLatenciesMs,
    progressHistory,
  };
}
