import jsQR, { type QRCode, type Options as JsQrOptions } from 'jsqr';

/**
 * Day 6 — Independent e-Invoice QR Decoding & OCR Cross-Check Module
 *
 * TRUST & SECURITY BOUNDARIES (STRICT):
 * - QR decoding is NOT digital-signature verification.
 * - Never claims a QR is authentic, cryptographically verified, or IRP-verified.
 * - Never pins an expired public key, never fetches remote public keys, never calls IRP APIs.
 * - Never logs raw QR payloads or invoice details to console or external services.
 * - Keeps QR evidence strictly transient (never modifies Firestore schema).
 * - Uses only documented NIC/GSTN IRP Signed QR schema mappings.
 */

export const MAX_QR_DECODE_ATTEMPTS = 6;
export const QR_SIGNATURE_UNVERIFIED_STATUS = 'QR decoded — signature not verified' as const;

export type QrPayloadCategory =
  | 'irp_einvoice_candidate'
  | 'upi_payment'
  | 'other_or_unknown';

export type IrpDocumentTypeCode = 'INV' | 'CRN' | 'DBN';

/**
 * Strictly documented NIC / GSTN IRP Signed QR `data` fields only.
 * No invented property names.
 */
export interface IrpQrExtractedFields {
  supplierGstin?: string; // SellerGstin
  recipientGstin?: string; // BuyerGstin
  invoiceNumber?: string; // DocNo
  invoiceDateRaw?: string; // DocDt (typically DD/MM/YYYY in NIC IRP spec)
  invoiceDateNormalized?: string; // YYYY-MM-DD normalized for deterministic comparison
  documentTypeCode?: IrpDocumentTypeCode; // DocTyp (INV | CRN | DBN)
  documentTypeLabel?: 'Tax Invoice' | 'Credit Note' | 'Debit Note';
  mainHsnCode?: string; // MainHsnCode
  irn?: string; // Irn (64-char hex)
  irnGenerationDate?: string; // IrnDt
  lineItemCount?: number; // ItemCnt
  invoiceValue?: number; // TotInvVal (included in documented NIC IRP QR schema)
}

export interface QrBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DecodedQrCandidate {
  candidateIndex: number;
  pageNumber: number;
  category: QrPayloadCategory;
  statusLabel: string;
  signatureVerified: false;
  payloadByteLength: number;
  regionLabel: string;
  boundingBox?: QrBoundingBox;
  irpFields?: IrpQrExtractedFields;
  classificationReasons: string[];
}

export interface PageQrEvidence {
  pageNumber: number;
  attemptsUsed: number;
  maxAttempts: number;
  candidates: DecodedQrCandidate[];
  irpCandidates: DecodedQrCandidate[];
  hasMultipleIrpCandidates: boolean;
  transientOnly: true;
}

export interface QrOcrPrintedFields {
  supplierGstin?: string;
  buyerGstin?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  documentType?: string;
  irn?: string;
  grandTotal?: number;
  hsnCodes?: string[];
}

export type QrComparableFieldName =
  | 'supplierGstin'
  | 'recipientGstin'
  | 'invoiceNumber'
  | 'invoiceDate'
  | 'documentType'
  | 'irn'
  | 'invoiceValue'
  | 'mainHsnCode';

export interface QrOcrFieldComparison {
  field: QrComparableFieldName;
  printedValue: string;
  qrValue: string;
  matched: boolean;
  note: string;
}

export interface QrOcrComparisonResult {
  status: 'no_irp_qr' | 'matched' | 'mismatch' | 'multiple_irp_qrs';
  signatureVerified: false;
  trustStatusLabel: string;
  needsReview: boolean;
  matchedFields: QrComparableFieldName[];
  conflictingFields: QrOcrFieldComparison[];
  comparisons: QrOcrFieldComparison[];
  warnings: string[];
  summaryMessage: string;
}

export type JsQrDecoderFn = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  providedOptions?: JsQrOptions
) => QRCode | null;

function resolveDefaultJsQrDecoder(): JsQrDecoderFn {
  const maybeModule: unknown = jsQR;
  if (typeof maybeModule === 'function') {
    return maybeModule as JsQrDecoderFn;
  }
  if (
    maybeModule &&
    typeof maybeModule === 'object' &&
    'default' in maybeModule &&
    typeof (maybeModule as { default?: unknown }).default === 'function'
  ) {
    return (maybeModule as { default: JsQrDecoderFn }).default;
  }
  throw new Error('jsqr decoder is unavailable.');
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const IRN_HEX_REGEX = /^[0-9a-fA-F]{64}$/;
const BASE64URL_SEGMENT_REGEX = /^[A-Za-z0-9_-]+$/;

const DOC_TYPE_MAP: Record<IrpDocumentTypeCode, 'Tax Invoice' | 'Credit Note' | 'Debit Note'> = {
  INV: 'Tax Invoice',
  CRN: 'Credit Note',
  DBN: 'Debit Note',
};

function decodeBase64UrlToUtf8(segment: string): string | null {
  if (!segment || !BASE64URL_SEGMENT_REGEX.test(segment)) {
    return null;
  }
  try {
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(padLen);

    if (typeof Buffer !== 'undefined') {
      return Buffer.from(padded, 'base64').toString('utf8');
    }
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeQrDateToIso(rawDate: string | undefined): string | undefined {
  const cleaned = String(rawDate || '').trim();
  if (!cleaned) return undefined;

  // YYYY-MM-DD
  const isoMatch = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (NIC IRP DocDt format is DD/MM/YYYY)
  const dmyMatch = cleaned.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return undefined;
}

function normalizeDocTypeForComparison(raw: string | undefined): IrpDocumentTypeCode | undefined {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return undefined;
  if (val === 'INV' || /TAX\s*INVOICE|INVOICE|BILL\s*OF\s*SUPPLY/.test(val)) return 'INV';
  if (val === 'CRN' || /CREDIT\s*NOTE/.test(val)) return 'CRN';
  if (val === 'DBN' || /DEBIT\s*NOTE/.test(val)) return 'DBN';
  return undefined;
}

function normalizeInvoiceNumberForComparison(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function isUpiOrPaymentQr(rawPayload: string): boolean {
  const trimmed = rawPayload.trim();
  if (/^upi:\/\/(pay|mandate|collect)/i.test(trimmed)) {
    return true;
  }
  if (/^https?:\/\/[^/\s]*(?:paytm|phonepe|gpay|bharatpe|upi)[^\s]*[?&]pa=/i.test(trimmed)) {
    return true;
  }
  // Standard EMVCo / BharatQR merchant presented QR starts with payload format indicator "000201"
  if (/^000201/.test(trimmed) && (/A000000524/i.test(trimmed) || /5802IN/.test(trimmed))) {
    return true;
  }
  return false;
}

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.byteLength(str, 'utf8');
  }
  return str.length;
}

/**
 * Classifies a decoded QR payload into:
 * 1. `irp_einvoice_candidate` — strictly matching documented NIC/GSTN IRP Signed QR JWS schema
 * 2. `upi_payment` — UPI or BharatQR payment URI
 * 3. `other_or_unknown` — anything else (including arbitrary non-IRP JSON)
 *
 * Never performs cryptographic verification and never claims IRP authenticity.
 */
export function classifyAndParseQrPayload(
  rawPayload: string,
  meta?: {
    pageNumber?: number;
    candidateIndex?: number;
    regionLabel?: string;
    boundingBox?: QrBoundingBox;
  }
): DecodedQrCandidate {
  const pageNumber = meta?.pageNumber ?? 1;
  const candidateIndex = meta?.candidateIndex ?? 0;
  const regionLabel = meta?.regionLabel ?? 'direct_payload';
  const boundingBox = meta?.boundingBox;
  const trimmed = String(rawPayload || '').trim();
  const payloadByteLength = getUtf8ByteLength(trimmed);

  // 1. Check UPI / payment QR first
  if (isUpiOrPaymentQr(trimmed)) {
    return {
      candidateIndex,
      pageNumber,
      category: 'upi_payment',
      statusLabel: 'UPI / payment QR (not an IRP e-invoice QR)',
      signatureVerified: false,
      payloadByteLength,
      regionLabel,
      ...(boundingBox ? { boundingBox } : {}),
      classificationReasons: ['Payload matches UPI / BharatQR payment URI format.'],
    };
  }

  // 2. Check documented NIC/GSTN IRP Signed QR JWS compact serialization (header.payload.signature)
  const segments = trimmed.split('.');
  if (segments.length === 3 && segments.every((seg) => seg.length > 0 && BASE64URL_SEGMENT_REGEX.test(seg))) {
    const headerStr = decodeBase64UrlToUtf8(segments[0]);
    const payloadStr = decodeBase64UrlToUtf8(segments[1]);

    if (headerStr && payloadStr) {
      try {
        const headerObj = JSON.parse(headerStr);
        const payloadObj = JSON.parse(payloadStr);

        if (
          headerObj &&
          typeof headerObj === 'object' &&
          !Array.isArray(headerObj) &&
          payloadObj &&
          typeof payloadObj === 'object' &&
          !Array.isArray(payloadObj) &&
          'data' in payloadObj
        ) {
          let irpDataObj: Record<string, unknown> | null = null;
          if (typeof payloadObj.data === 'string') {
            const parsedData = JSON.parse(payloadObj.data);
            if (parsedData && typeof parsedData === 'object' && !Array.isArray(parsedData)) {
              irpDataObj = parsedData as Record<string, unknown>;
            }
          } else if (
            payloadObj.data &&
            typeof payloadObj.data === 'object' &&
            !Array.isArray(payloadObj.data)
          ) {
            irpDataObj = payloadObj.data as Record<string, unknown>;
          }

          if (irpDataObj) {
            // Use ONLY documented NIC IRP signed QR schema property names:
            // SellerGstin, BuyerGstin, DocNo, DocTyp, DocDt, TotInvVal, ItemCnt, MainHsnCode, Irn, IrnDt
            const sellerGstinRaw =
              typeof irpDataObj.SellerGstin === 'string'
                ? irpDataObj.SellerGstin.trim().toUpperCase()
                : '';
            const buyerGstinRaw =
              typeof irpDataObj.BuyerGstin === 'string'
                ? irpDataObj.BuyerGstin.trim().toUpperCase()
                : '';
            const docNoRaw =
              typeof irpDataObj.DocNo === 'string' ? irpDataObj.DocNo.trim() : '';
            const docTypRaw =
              typeof irpDataObj.DocTyp === 'string'
                ? irpDataObj.DocTyp.trim().toUpperCase()
                : '';
            const docDtRaw =
              typeof irpDataObj.DocDt === 'string' ? irpDataObj.DocDt.trim() : '';
            const mainHsnRaw =
              typeof irpDataObj.MainHsnCode === 'string' || typeof irpDataObj.MainHsnCode === 'number'
                ? String(irpDataObj.MainHsnCode).trim()
                : '';
            const irnRaw =
              typeof irpDataObj.Irn === 'string' ? irpDataObj.Irn.trim().toLowerCase() : '';
            const irnDtRaw =
              typeof irpDataObj.IrnDt === 'string' ? irpDataObj.IrnDt.trim() : '';

            const itemCntNum =
              irpDataObj.ItemCnt !== undefined && irpDataObj.ItemCnt !== null && irpDataObj.ItemCnt !== ''
                ? Number(irpDataObj.ItemCnt)
                : NaN;
            const totInvValNum =
              irpDataObj.TotInvVal !== undefined &&
              irpDataObj.TotInvVal !== null &&
              irpDataObj.TotInvVal !== ''
                ? Number(irpDataObj.TotInvVal)
                : NaN;

            // Strict validation: require documented SellerGstin (valid 15-char GSTIN), DocNo, and 64-char hex Irn
            const hasValidSellerGstin = GSTIN_REGEX.test(sellerGstinRaw);
            const hasDocNo = docNoRaw.length > 0;
            const hasValidIrn = IRN_HEX_REGEX.test(irnRaw);

            if (hasValidSellerGstin && hasDocNo && hasValidIrn) {
              const docTypeCode: IrpDocumentTypeCode | undefined =
                docTypRaw === 'INV' || docTypRaw === 'CRN' || docTypRaw === 'DBN'
                  ? docTypRaw
                  : undefined;

              const irpFields: IrpQrExtractedFields = {
                supplierGstin: sellerGstinRaw,
                ...(buyerGstinRaw ? { recipientGstin: buyerGstinRaw } : {}),
                invoiceNumber: docNoRaw,
                ...(docDtRaw ? { invoiceDateRaw: docDtRaw } : {}),
                ...(normalizeQrDateToIso(docDtRaw)
                  ? { invoiceDateNormalized: normalizeQrDateToIso(docDtRaw) }
                  : {}),
                ...(docTypeCode
                  ? {
                      documentTypeCode: docTypeCode,
                      documentTypeLabel: DOC_TYPE_MAP[docTypeCode],
                    }
                  : {}),
                ...(mainHsnRaw ? { mainHsnCode: mainHsnRaw } : {}),
                irn: irnRaw,
                ...(irnDtRaw ? { irnGenerationDate: irnDtRaw } : {}),
                ...(Number.isInteger(itemCntNum) && itemCntNum >= 0
                  ? { lineItemCount: itemCntNum }
                  : {}),
                ...(Number.isFinite(totInvValNum) ? { invoiceValue: totInvValNum } : {}),
              };

              return {
                candidateIndex,
                pageNumber,
                category: 'irp_einvoice_candidate',
                statusLabel: QR_SIGNATURE_UNVERIFIED_STATUS,
                signatureVerified: false,
                payloadByteLength,
                regionLabel,
                ...(boundingBox ? { boundingBox } : {}),
                irpFields,
                classificationReasons: [
                  'Decoded JWS payload matches documented NIC/GSTN IRP QR schema (SellerGstin, DocNo, Irn).',
                  'Cryptographic signature was NOT verified — treat as unverified independent evidence only.',
                ],
              };
            }
          }
        }
      } catch {
        // Malformed JSON inside JWT payload — fall through to other_or_unknown
      }
    }
  }

  // 3. Anything else (plain text, URLs, arbitrary JSON, malformed tokens) is other_or_unknown
  return {
    candidateIndex,
    pageNumber,
    category: 'other_or_unknown',
    statusLabel: 'Other / unknown QR (not an IRP e-invoice QR)',
    signatureVerified: false,
    payloadByteLength,
    regionLabel,
    ...(boundingBox ? { boundingBox } : {}),
    classificationReasons: [
      'Decoded QR payload does not match documented NIC/GSTN IRP signed QR JWS schema or UPI payment URI.',
    ],
  };
}

function computeQrBoundingBox(
  code: QRCode,
  offsetX = 0,
  offsetY = 0
): QrBoundingBox | undefined {
  const loc = code.location;
  if (!loc) return undefined;
  const xs = [
    loc.topLeftCorner.x,
    loc.topRightCorner.x,
    loc.bottomLeftCorner.x,
    loc.bottomRightCorner.x,
  ];
  const ys = [
    loc.topLeftCorner.y,
    loc.topRightCorner.y,
    loc.bottomLeftCorner.y,
    loc.bottomRightCorner.y,
  ];
  const minX = Math.max(0, Math.floor(Math.min(...xs)));
  const maxX = Math.ceil(Math.max(...xs));
  const minY = Math.max(0, Math.floor(Math.min(...ys)));
  const maxY = Math.ceil(Math.max(...ys));
  return {
    x: minX + offsetX,
    y: minY + offsetY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

function maskBoundingBoxWhite(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  box: QrBoundingBox
): void {
  const pad = 6;
  const startX = Math.max(0, box.x - pad);
  const endX = Math.min(imgWidth, box.x + box.width + pad);
  const startY = Math.max(0, box.y - pad);
  const endY = Math.min(imgHeight, box.y + box.height + pad);

  for (let y = startY; y < endY; y++) {
    let offset = (y * imgWidth + startX) * 4;
    for (let x = startX; x < endX; x++) {
      rgba[offset] = 255;
      rgba[offset + 1] = 255;
      rgba[offset + 2] = 255;
      rgba[offset + 3] = 255;
      offset += 4;
    }
  }
}

function cropRgbaRegion(
  src: Uint8ClampedArray,
  srcWidth: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    const srcStart = ((ry + y) * srcWidth + rx) * 4;
    const srcEnd = srcStart + rw * 4;
    out.set(src.subarray(srcStart, srcEnd), y * rw * 4);
  }
  return out;
}

/**
 * Decodes QR codes from raw RGBA image data using the existing `jsqr` dependency.
 * Uses strictly bounded attempts (`<= MAX_QR_DECODE_ATTEMPTS`) and releases working buffers immediately.
 */
export function decodeQrCodesFromImageData(
  imageData: { data: Uint8ClampedArray; width: number; height: number },
  options?: {
    pageNumber?: number;
    maxAttempts?: number;
    decoder?: JsQrDecoderFn;
  }
): PageQrEvidence {
  const pageNumber = options?.pageNumber ?? 1;
  const maxAttempts = Math.min(
    MAX_QR_DECODE_ATTEMPTS,
    Math.max(1, Math.floor(options?.maxAttempts ?? MAX_QR_DECODE_ATTEMPTS))
  );
  const decoder = options?.decoder ?? resolveDefaultJsQrDecoder();

  const { width, height } = imageData;
  if (!width || !height || imageData.data.length < width * height * 4) {
    return {
      pageNumber,
      attemptsUsed: 0,
      maxAttempts,
      candidates: [],
      irpCandidates: [],
      hasMultipleIrpCandidates: false,
      transientOnly: true,
    };
  }

  let workingCopy: Uint8ClampedArray | null = new Uint8ClampedArray(imageData.data);
  const seenPayloads = new Set<string>();
  const candidates: DecodedQrCandidate[] = [];
  let attemptsUsed = 0;

  try {
    // Phase A: Full-frame scan + bounded masked-out re-scans (detects 1 or multiple QRs on a page)
    while (attemptsUsed < Math.min(2, maxAttempts)) {
      attemptsUsed++;
      const found = decoder(workingCopy, width, height, { inversionAttempts: 'attemptBoth' });
      if (!found || !found.data || !found.data.trim()) {
        break;
      }
      const box = computeQrBoundingBox(found, 0, 0);
      const normPayload = found.data.trim();
      if (!seenPayloads.has(normPayload)) {
        seenPayloads.add(normPayload);
        candidates.push(
          classifyAndParseQrPayload(normPayload, {
            pageNumber,
            candidateIndex: candidates.length,
            regionLabel: attemptsUsed === 1 ? 'full_page' : `masked_pass_${attemptsUsed}`,
            boundingBox: box,
          })
        );
      }
      if (box) {
        maskBoundingBoxWhite(workingCopy, width, height, box);
      } else {
        break;
      }
    }

    // Phase B: Bounded quadrant scans on remaining attempt budget (helps detect small QRs on A4 pages)
    if (attemptsUsed < maxAttempts && width >= 64 && height >= 64) {
      const halfW = Math.floor(width / 2);
      const halfH = Math.floor(height / 2);
      const overlapX = Math.floor(width * 0.08);
      const overlapY = Math.floor(height * 0.08);

      const quadrants: Array<{ label: string; x: number; y: number; w: number; h: number }> = [
        // Top-right first: standard Indian e-Invoice QR placement
        {
          label: 'top_right',
          x: Math.max(0, halfW - overlapX),
          y: 0,
          w: width - Math.max(0, halfW - overlapX),
          h: Math.min(height, halfH + overlapY),
        },
        {
          label: 'top_left',
          x: 0,
          y: 0,
          w: Math.min(width, halfW + overlapX),
          h: Math.min(height, halfH + overlapY),
        },
        {
          label: 'bottom_right',
          x: Math.max(0, halfW - overlapX),
          y: Math.max(0, halfH - overlapY),
          w: width - Math.max(0, halfW - overlapX),
          h: height - Math.max(0, halfH - overlapY),
        },
        {
          label: 'bottom_left',
          x: 0,
          y: Math.max(0, halfH - overlapY),
          w: Math.min(width, halfW + overlapX),
          h: height - Math.max(0, halfH - overlapY),
        },
      ];

      for (const quad of quadrants) {
        if (attemptsUsed >= maxAttempts) break;
        attemptsUsed++;
        let regionBuf: Uint8ClampedArray | null = cropRgbaRegion(
          workingCopy,
          width,
          quad.x,
          quad.y,
          quad.w,
          quad.h
        );
        try {
          const found = decoder(regionBuf, quad.w, quad.h, { inversionAttempts: 'attemptBoth' });
          if (found && found.data && found.data.trim()) {
            const normPayload = found.data.trim();
            const box = computeQrBoundingBox(found, quad.x, quad.y);
            if (!seenPayloads.has(normPayload)) {
              seenPayloads.add(normPayload);
              candidates.push(
                classifyAndParseQrPayload(normPayload, {
                  pageNumber,
                  candidateIndex: candidates.length,
                  regionLabel: quad.label,
                  boundingBox: box,
                })
              );
            }
            if (box) {
              maskBoundingBoxWhite(workingCopy, width, height, box);
            }
          }
        } finally {
          regionBuf = null;
        }
      }
    }
  } finally {
    workingCopy = null;
    seenPayloads.clear();
  }

  const irpCandidates = candidates.filter((c) => c.category === 'irp_einvoice_candidate');
  return {
    pageNumber,
    attemptsUsed,
    maxAttempts,
    candidates,
    irpCandidates,
    hasMultipleIrpCandidates: irpCandidates.length > 1,
    transientOnly: true,
  };
}

/**
 * Decodes QR codes directly from an already-rendered HTMLCanvasElement without retaining memory.
 */
export function decodeQrCodesFromCanvas(
  canvas: HTMLCanvasElement,
  options?: {
    pageNumber?: number;
    maxAttempts?: number;
  }
): PageQrEvidence {
  const pageNumber = options?.pageNumber ?? 1;
  const maxAttempts = options?.maxAttempts ?? MAX_QR_DECODE_ATTEMPTS;

  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
      return {
        pageNumber,
        attemptsUsed: 0,
        maxAttempts,
        candidates: [],
        irpCandidates: [],
        hasMultipleIrpCandidates: false,
        transientOnly: true,
      };
    }
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return decodeQrCodesFromImageData(imgData, { pageNumber, maxAttempts });
  } catch {
    return {
      pageNumber,
      attemptsUsed: 0,
      maxAttempts,
      candidates: [],
      irpCandidates: [],
      hasMultipleIrpCandidates: false,
      transientOnly: true,
    };
  }
}

/**
 * Browser helper for single image uploads: decodes QR codes using a temporary canvas
 * and releases canvas backing store immediately in `finally`.
 */
export async function decodeQrCodesFromDataUrl(
  imageDataUrl: string,
  options?: {
    pageNumber?: number;
    maxAttempts?: number;
  }
): Promise<PageQrEvidence> {
  const pageNumber = options?.pageNumber ?? 1;
  const maxAttempts = options?.maxAttempts ?? MAX_QR_DECODE_ATTEMPTS;

  if (typeof document === 'undefined' || typeof Image === 'undefined' || !imageDataUrl) {
    return {
      pageNumber,
      attemptsUsed: 0,
      maxAttempts,
      candidates: [],
      irpCandidates: [],
      hasMultipleIrpCandidates: false,
      transientOnly: true,
    };
  }

  return new Promise<PageQrEvidence>((resolve) => {
    const img = new Image();
    img.onload = () => {
      let tempCanvas: HTMLCanvasElement | null = document.createElement('canvas');
      try {
        // Cap working canvas dimensions to avoid excessive memory allocation on huge photos
        const maxDim = 2200;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (Math.max(w, h) > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        tempCanvas.width = w;
        tempCanvas.height = h;
        const ctx = tempCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve({
            pageNumber,
            attemptsUsed: 0,
            maxAttempts,
            candidates: [],
            irpCandidates: [],
            hasMultipleIrpCandidates: false,
            transientOnly: true,
          });
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(decodeQrCodesFromCanvas(tempCanvas, { pageNumber, maxAttempts }));
      } catch {
        resolve({
          pageNumber,
          attemptsUsed: 0,
          maxAttempts,
          candidates: [],
          irpCandidates: [],
          hasMultipleIrpCandidates: false,
          transientOnly: true,
        });
      } finally {
        if (tempCanvas) {
          tempCanvas.width = 0;
          tempCanvas.height = 0;
          tempCanvas = null;
        }
      }
    };
    img.onerror = () => {
      resolve({
        pageNumber,
        attemptsUsed: 0,
        maxAttempts,
        candidates: [],
        irpCandidates: [],
        hasMultipleIrpCandidates: false,
        transientOnly: true,
      });
    };
    img.src = imageDataUrl;
  });
}

/**
 * Compares independent IRP QR evidence against printed OCR evidence for a page or proposed invoice group.
 *
 * - Preserves printed OCR value and decoded QR value separately on conflicts.
 * - Never overwrites OCR values with QR values.
 * - Flags Needs Review on any field conflict or multiple conflicting IRP QR candidates.
 * - Uses "QR decoded — signature not verified" even when all fields match.
 */
export function compareQrEvidenceWithOcr(params: {
  qrCandidates: DecodedQrCandidate[];
  ocrFields: QrOcrPrintedFields;
}): QrOcrComparisonResult {
  const irpCandidates = params.qrCandidates.filter(
    (c) => c.category === 'irp_einvoice_candidate' && c.irpFields
  );

  if (irpCandidates.length === 0) {
    return {
      status: 'no_irp_qr',
      signatureVerified: false,
      trustStatusLabel: 'No IRP e-invoice QR candidate decoded',
      needsReview: false,
      matchedFields: [],
      conflictingFields: [],
      comparisons: [],
      warnings: [],
      summaryMessage:
        params.qrCandidates.length > 0
          ? `${params.qrCandidates.length} non-IRP QR code(s) decoded (UPI/other); no IRP e-invoice QR candidate found.`
          : 'No QR code decoded.',
    };
  }

  // Deduplicate identical IRP QRs across continuation pages (same IRN + DocNo + SellerGstin)
  const uniqueIrpByKey = new Map<string, DecodedQrCandidate>();
  for (const cand of irpCandidates) {
    const f = cand.irpFields!;
    const key = `${(f.irn || '').toLowerCase()}::${normalizeInvoiceNumberForComparison(f.invoiceNumber)}::${(f.supplierGstin || '').toUpperCase()}`;
    if (!uniqueIrpByKey.has(key)) {
      uniqueIrpByKey.set(key, cand);
    }
  }
  const distinctIrpCandidates = Array.from(uniqueIrpByKey.values());

  const warnings: string[] = [];
  if (distinctIrpCandidates.length > 1) {
    warnings.push(
      `Multiple distinct IRP e-invoice QR candidates (${distinctIrpCandidates.length}) were decoded within the same scope (${QR_SIGNATURE_UNVERIFIED_STATUS}). Manual review required.`
    );
  }

  const primaryIrp = distinctIrpCandidates[0].irpFields!;
  const ocr = params.ocrFields;
  const comparisons: QrOcrFieldComparison[] = [];

  // 1. Supplier GSTIN
  if (primaryIrp.supplierGstin && ocr.supplierGstin?.trim()) {
    const printedVal = ocr.supplierGstin.trim().toUpperCase();
    const qrVal = primaryIrp.supplierGstin.trim().toUpperCase();
    const matched = printedVal === qrVal;
    comparisons.push({
      field: 'supplierGstin',
      printedValue: printedVal,
      qrValue: qrVal,
      matched,
      note: matched
        ? 'Supplier GSTIN matches decoded IRP QR.'
        : `QR/OCR mismatch on supplierGstin: printed "${printedVal}" vs QR "${qrVal}".`,
    });
  }

  // 2. Recipient / Buyer GSTIN (skip URP when buyer GSTIN is blank)
  if (
    primaryIrp.recipientGstin &&
    primaryIrp.recipientGstin !== 'URP' &&
    ocr.buyerGstin?.trim()
  ) {
    const printedVal = ocr.buyerGstin.trim().toUpperCase();
    const qrVal = primaryIrp.recipientGstin.trim().toUpperCase();
    const matched = printedVal === qrVal;
    comparisons.push({
      field: 'recipientGstin',
      printedValue: printedVal,
      qrValue: qrVal,
      matched,
      note: matched
        ? 'Recipient GSTIN matches decoded IRP QR.'
        : `QR/OCR mismatch on recipientGstin: printed "${printedVal}" vs QR "${qrVal}".`,
    });
  }

  // 3. Invoice Number
  if (primaryIrp.invoiceNumber && ocr.invoiceNumber?.trim()) {
    const printedRaw = ocr.invoiceNumber.trim();
    const qrRaw = primaryIrp.invoiceNumber.trim();
    const matched =
      normalizeInvoiceNumberForComparison(printedRaw) ===
      normalizeInvoiceNumberForComparison(qrRaw);
    comparisons.push({
      field: 'invoiceNumber',
      printedValue: printedRaw,
      qrValue: qrRaw,
      matched,
      note: matched
        ? 'Invoice number matches decoded IRP QR.'
        : `QR/OCR mismatch on invoiceNumber: printed "${printedRaw}" vs QR "${qrRaw}".`,
    });
  }

  // 4. Invoice Date
  if (primaryIrp.invoiceDateNormalized && ocr.invoiceDate?.trim()) {
    const printedIso = normalizeQrDateToIso(ocr.invoiceDate) || ocr.invoiceDate.trim();
    const qrIso = primaryIrp.invoiceDateNormalized;
    const matched = printedIso === qrIso;
    comparisons.push({
      field: 'invoiceDate',
      printedValue: ocr.invoiceDate.trim(),
      qrValue: primaryIrp.invoiceDateRaw || qrIso,
      matched,
      note: matched
        ? 'Invoice date matches decoded IRP QR.'
        : `QR/OCR mismatch on invoiceDate: printed "${ocr.invoiceDate.trim()}" vs QR "${primaryIrp.invoiceDateRaw || qrIso}".`,
    });
  }

  // 5. Document Type
  if (primaryIrp.documentTypeCode && ocr.documentType?.trim()) {
    const printedDocCode = normalizeDocTypeForComparison(ocr.documentType);
    if (printedDocCode) {
      const matched = printedDocCode === primaryIrp.documentTypeCode;
      comparisons.push({
        field: 'documentType',
        printedValue: ocr.documentType.trim(),
        qrValue: `${primaryIrp.documentTypeCode} (${primaryIrp.documentTypeLabel || primaryIrp.documentTypeCode})`,
        matched,
        note: matched
          ? 'Document type matches decoded IRP QR.'
          : `QR/OCR mismatch on documentType: printed "${ocr.documentType.trim()}" vs QR "${primaryIrp.documentTypeCode}".`,
      });
    }
  }

  // 6. IRN
  if (primaryIrp.irn && ocr.irn?.trim()) {
    const printedIrn = ocr.irn.trim().toLowerCase();
    const qrIrn = primaryIrp.irn.trim().toLowerCase();
    const matched = printedIrn === qrIrn;
    comparisons.push({
      field: 'irn',
      printedValue: printedIrn,
      qrValue: qrIrn,
      matched,
      note: matched
        ? 'IRN matches decoded IRP QR.'
        : 'QR/OCR mismatch on IRN: printed IRN differs from decoded QR IRN.',
    });
  }

  // 7. Invoice Value (TotInvVal — only when present in verified IRP schema & OCR grandTotal)
  if (
    typeof primaryIrp.invoiceValue === 'number' &&
    Number.isFinite(primaryIrp.invoiceValue) &&
    typeof ocr.grandTotal === 'number' &&
    Number.isFinite(ocr.grandTotal) &&
    ocr.grandTotal > 0
  ) {
    const diff = Math.abs(ocr.grandTotal - primaryIrp.invoiceValue);
    const matched = diff <= 1.0;
    comparisons.push({
      field: 'invoiceValue',
      printedValue: ocr.grandTotal.toFixed(2),
      qrValue: primaryIrp.invoiceValue.toFixed(2),
      matched,
      note: matched
        ? 'Invoice total matches decoded IRP QR value.'
        : `QR/OCR mismatch on invoiceValue: printed ${ocr.grandTotal.toFixed(2)} vs QR ${primaryIrp.invoiceValue.toFixed(2)}.`,
    });
  }

  // 8. Main HSN Code (when OCR HSN codes are provided)
  if (primaryIrp.mainHsnCode && Array.isArray(ocr.hsnCodes) && ocr.hsnCodes.length > 0) {
    const cleanQrHsn = primaryIrp.mainHsnCode.replace(/\s+/g, '');
    const normalizedOcrHsns = ocr.hsnCodes.map((h) => h.replace(/\s+/g, '')).filter(Boolean);
    if (normalizedOcrHsns.length > 0) {
      const matched = normalizedOcrHsns.some(
        (h) => h === cleanQrHsn || h.startsWith(cleanQrHsn) || cleanQrHsn.startsWith(h)
      );
      comparisons.push({
        field: 'mainHsnCode',
        printedValue: normalizedOcrHsns.join(', '),
        qrValue: cleanQrHsn,
        matched,
        note: matched
          ? 'Main HSN code matches printed line-item HSN.'
          : `QR/OCR mismatch on mainHsnCode: printed "${normalizedOcrHsns.join(', ')}" vs QR "${cleanQrHsn}".`,
      });
    }
  }

  const matchedFields = comparisons.filter((c) => c.matched).map((c) => c.field);
  const conflictingFields = comparisons.filter((c) => !c.matched);

  for (const conflict of conflictingFields) {
    warnings.push(`${conflict.note} (${QR_SIGNATURE_UNVERIFIED_STATUS})`);
  }

  if (distinctIrpCandidates.length > 1) {
    return {
      status: 'multiple_irp_qrs',
      signatureVerified: false,
      trustStatusLabel: QR_SIGNATURE_UNVERIFIED_STATUS,
      needsReview: true,
      matchedFields,
      conflictingFields,
      comparisons,
      warnings,
      summaryMessage: `${QR_SIGNATURE_UNVERIFIED_STATUS} — ${distinctIrpCandidates.length} distinct IRP QR candidates detected; manual review required.`,
    };
  }

  if (conflictingFields.length > 0) {
    const fieldList = conflictingFields.map((c) => c.field).join(', ');
    return {
      status: 'mismatch',
      signatureVerified: false,
      trustStatusLabel: QR_SIGNATURE_UNVERIFIED_STATUS,
      needsReview: true,
      matchedFields,
      conflictingFields,
      comparisons,
      warnings,
      summaryMessage: `QR/OCR mismatch detected on ${fieldList} (${QR_SIGNATURE_UNVERIFIED_STATUS}). Printed OCR values were preserved; manual review required.`,
    };
  }

  return {
    status: 'matched',
    signatureVerified: false,
    trustStatusLabel: QR_SIGNATURE_UNVERIFIED_STATUS,
    needsReview: false,
    matchedFields,
    conflictingFields: [],
    comparisons,
    warnings: [],
    summaryMessage:
      matchedFields.length > 0
        ? `${QR_SIGNATURE_UNVERIFIED_STATUS}; decoded QR fields matched printed OCR (${matchedFields.join(', ')}).`
        : `${QR_SIGNATURE_UNVERIFIED_STATUS}; IRP QR decoded (no overlapping printed OCR fields available for comparison).`,
  };
}

/**
 * Minimal releasable canvas contract used for deterministic backing-store cleanup.
 */
export interface ReleasableCanvasLike {
  width: number;
  height: number;
}

/**
 * Executes canvas work and guarantees `canvas.width = 0; canvas.height = 0` inside `finally`,
 * even if PDF rendering, image drawing, or QR decoding throws an exception.
 */
export async function withGuaranteedCanvasCleanup<
  TCanvas extends ReleasableCanvasLike,
  TResult,
>(canvas: TCanvas, work: (canvas: TCanvas) => Promise<TResult> | TResult): Promise<TResult> {
  try {
    return await work(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Avoids duplicate QR decoding across 1.0x preview and 2.0x scanned renders:
 * - On embedded-text pages (`embeddedTextSufficient === true`), 2.0x rendering is skipped,
 *   so QR decoding runs once on the 1.0x preview canvas.
 * - On scanned/image-only pages (`embeddedTextSufficient === false`), 2.0x rendering will run
 *   immediately, so 1.0x QR decoding is skipped and QR decoding runs once at 2.0x clarity.
 */
export function shouldRunPreviewQrDecode(embeddedTextSufficient: boolean): boolean {
  return Boolean(embeddedTextSufficient);
}

/**
 * Decides whether 2.0x canvas QR decoding should run for a page.
 * Skips redundant decoding if an adequate IRP e-invoice QR candidate was already decoded for this page.
 */
export function shouldRunHiResQrDecode(existingQr?: PageQrEvidence): boolean {
  return !existingQr || existingQr.irpCandidates.length === 0;
}

