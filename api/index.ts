import { GoogleGenAI } from '@google/genai';
import {
  authenticatePublicExtractRequest,
  authorizeBrowserExtractRequest,
  checkPublicApiRateLimit,
  defaultApiSecurityConfig,
  emitOcrSecurityTelemetry,
  handleApiKeyManagementRequest,
  handleDemoTokenRequest,
  handleDisabledNoSqlStoreRequest,
  OCR_CANDIDATE_MODELS,
  OCR_MODEL_TIMEOUT_MS,
  validateAndReserveExtractDocument,
  type ApiSecurityResponse,
  type ApiSecurityRuntimeConfig,
} from '../src/server/apiSecurity.js';
import {
  handleContactDemoRequest,
  type ContactDemoRuntimeOptions,
} from '../src/server/contactDemo.js';

const API_MAX_PAYLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
const API_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const API_RATE_LIMIT_MAX_PER_MIN = 30;

const RETIRED_GONE_PREFIXES: readonly string[] = [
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

function normalizeGonePathname(rawPath: string): string {
  const withoutHash = String(rawPath || '/').split('#')[0].split('?')[0].trim();
  const collapsed = withoutHash.replace(/\/+/g, '/').replace(/\/+$/, '');
  if (!collapsed) return '/';
  return collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
}

function isRetiredGonePath(cleanPath: string): boolean {
  const lower = cleanPath.toLowerCase();
  return RETIRED_GONE_PREFIXES.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}/`)
  );
}

function escapeHtmlText(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderRetired410Html(cleanPath: string): string {
  const escapedPath = escapeHtmlText(cleanPath);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>410 Gone — Page Permanently Removed | CA Saarthi AI</title>
    <meta name="description" content="This discontinued URL has been permanently removed. CA Saarthi AI is a dedicated B2B GST invoice OCR, TallyPrime XML, and GSTR-2B reconciliation platform for Indian Chartered Accountants." />
    <meta name="robots" content="noindex, nofollow" />
  </head>
  <body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b132b;color:#f8fafc;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;">
    <main style="max-width:640px;width:100%;background:#111c3a;border:1px solid rgba(251,191,36,0.35);border-radius:16px;padding:32px;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#fbbf24;">
        HTTP 410 Gone &middot; Page Permanently Removed &middot; noindex, nofollow
      </p>
      <h1 style="margin:0 0 12px;font-size:26px;line-height:1.25;color:#ffffff;">
        410 Gone — Page Permanently Removed
      </h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#cbd5e1;">
        The URL <code style="background:rgba(15,23,42,0.75);padding:2px 6px;border-radius:6px;font-size:13px;color:#f8fafc;">${escapedPath}</code>
        has been permanently removed and de-indexed. <strong>CA Saarthi AI</strong> focuses exclusively on GST invoice OCR,
        GSTR-2B reconciliation, TallyPrime XML export, and accounting automation for Indian Chartered Accountants.
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:12px;">
        <a href="https://www.casaarthiai.in/" style="display:inline-block;padding:10px 16px;border-radius:10px;background:#4f46e5;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;">
          Go to CA Saarthi AI Homepage
        </a>
        <a href="https://www.casaarthiai.in/app" style="display:inline-block;padding:10px 16px;border-radius:10px;background:rgba(255,255,255,0.08);border:1px solid rgba(148,163,184,0.35);color:#f8fafc;font-size:13px;font-weight:600;text-decoration:none;">
          Open CA Invoice OCR Workspace (/app)
        </a>
      </div>
    </main>
  </body>
</html>`;
}

function sendSecurityResponse(res: any, secRes: ApiSecurityResponse) {
  if (secRes.headers) {
    for (const [k, v] of Object.entries(secRes.headers)) {
      if (typeof res.setHeader === 'function') {
        res.setHeader(k, v);
      }
    }
  }
  return res.status(secRes.status).json(secRes.body);
}

function safeParseJson(rawInput: string): any | null {
  const cleaned = rawInput
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function normalizeConfidenceFields(parsedRaw: Record<string, unknown>): Record<string, unknown> {
  const rawConf = parsedRaw.confidence;
  const numConf =
    rawConf === undefined || rawConf === null || rawConf === '' || typeof rawConf === 'boolean'
      ? NaN
      : typeof rawConf === 'number'
      ? rawConf
      : typeof rawConf === 'string' && rawConf.trim() !== ''
      ? Number(rawConf.trim())
      : NaN;
  const validConf =
    Number.isFinite(numConf) && numConf >= 0 && numConf <= 100
      ? Number(numConf.toFixed(1))
      : null;
  return {
    ...parsedRaw,
    confidence: validConf !== null ? validConf : 0,
    confidenceSource: validConf !== null && validConf > 0 ? 'model_reported' : 'unavailable',
  };
}

function parseMultipartFile(
  rawBuffer: Buffer,
  contentType: string
): { fileName: string; mimeType: string; base64Data: string } | null {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) return null;
  const boundary = `--${boundaryMatch[1] || boundaryMatch[2]}`;
  const rawBinary = rawBuffer.toString('latin1');
  const parts = rawBinary.split(boundary);

  for (const part of parts) {
    if (!part || part === '--\r\n' || part === '--') continue;
    const headerEndIndex = part.indexOf('\r\n\r\n');
    if (headerEndIndex === -1) continue;
    const headerBlock = part.slice(0, headerEndIndex);
    if (!/name="file"|filename=/i.test(headerBlock)) continue;

    const fileNameMatch = headerBlock.match(/filename="([^"]+)"/i);
    const mimeMatch = headerBlock.match(/Content-Type:\s*([^\r\n;]+)/i);
    let bodyLatin1 = part.slice(headerEndIndex + 4);
    if (bodyLatin1.endsWith('\r\n')) {
      bodyLatin1 = bodyLatin1.slice(0, -2);
    }
    const fileBuf = Buffer.from(bodyLatin1, 'latin1');
    return {
      fileName: fileNameMatch ? fileNameMatch[1] : 'uploaded-invoice.pdf',
      mimeType: mimeMatch ? mimeMatch[1].trim() : 'application/pdf',
      base64Data: fileBuf.toString('base64'),
    };
  }
  return null;
}

const GST_STATE_CODES_SERVER: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh',
};

const PAN_ENTITY_TYPES: Record<string, string> = {
  C: 'Company / Corporate',
  P: 'Individual / Proprietorship',
  H: 'Hindu Undivided Family (HUF)',
  F: 'Partnership Firm / LLP',
  A: 'Association of Persons (AOP)',
  T: 'Trust',
  B: 'Body of Individuals (BOI)',
  L: 'Local Authority',
  J: 'Artificial Juridical Person',
  G: 'Government Agency',
};

function verifyGstinMod36Server(gstin: string): { valid: boolean; expectedCheckChar: string } {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let factor = 2;
  let sum = 0;
  for (let i = 13; i >= 0; i--) {
    const codePoint = chars.indexOf(gstin[i]);
    if (codePoint === -1) return { valid: false, expectedCheckChar: '' };
    let addend = factor * codePoint;
    factor = factor === 2 ? 1 : 2;
    addend = Math.floor(addend / 36) + (addend % 36);
    sum += addend;
  }
  const remainder = sum % 36;
  const checkCodePoint = (36 - remainder) % 36;
  const expectedCheckChar = chars[checkCodePoint];
  return { valid: gstin[14] === expectedCheckChar, expectedCheckChar };
}

function buildExtractionPrompt(fileName: string, trimmedEmbedded: string): string {
  return `You are CA Saarthi AI's high-precision GST Invoice, Bill of Entry & Accounting Document Extraction engine for Indian Chartered Accountants (CA firms).
Document File: "${fileName || 'Document'}"
${trimmedEmbedded ? `\nDigital PDF Text Layer:\n"""\n${trimmedEmbedded}\n"""\n` : ''}
Task:
1. Read ALL visible text from all pages of the document accurately and put the full verbatim text in "exactRawText" (preserving line breaks with \\n and table columns with " | ").
2. Extract the structured GST & accounting fields ONLY when explicitly visible on the document (leave "" for missing strings, null for missing numbers/booleans — NEVER invent missing values):
   - "shopName": Supplier / vendor legal or trade name. NEVER use watermark text like "DEMO SAMPLE" as shopName.
   - "sellerGstin": 15-character Supplier GSTIN if present.
   - "supplierPan": 10-character Supplier PAN ONLY if explicitly printed on the invoice, else "" (never derive silently from GSTIN).
   - "supplierAddress", "supplierState": Supplier address and state name/code if printed.
   - "buyerName", "buyerGstin", "buyerAddress", "buyerState": Recipient/buyer details if printed.
   - "invoiceNumber": Consecutive serial invoice number.
   - "billDate": Invoice date normalized to YYYY-MM-DD.
   - "dueDate": Payment due date normalized to YYYY-MM-DD if printed, else "".
   - "placeOfSupply": Place of supply state/code.
   - "voucherType": e.g., "Tax Invoice", "Bill of Supply", "Credit Note", "Bill of Entry".
   - "irn": 64-character e-Invoice IRN hash if present.
   - "ewayBillNo": 12-digit e-Way Bill number if present.
   - "eInvoiceQr": Decoded or printed e-Invoice QR code string/acknowledgement no if present.
   - "poNumber": Purchase Order (PO) reference number if present.
   - "paymentTerms": Payment terms (e.g., "Net 30 Days", "Immediate") if printed.
   - "bankName", "bankAccountNo", "bankIfsc": Supplier bank details printed on the invoice for NEFT/RTGS.
   - "currency": 3-letter currency code (e.g., "INR", "USD") ONLY if explicitly indicated on the invoice, else "".
   - "isBillOfEntry": true if this is an import Customs Bill of Entry, false if regular domestic invoice, null if unclear.
   - "boeNumber", "boeDate", "portCode": Bill of Entry number, date (YYYY-MM-DD), and customs port code (e.g. INNSA1) if applicable.
   - "subtotal" (taxable value), "cgstAmount", "sgstAmount", "igstAmount", "taxAmount", "discountAmount", "otherCharges" (number or null), "roundOff" (number or null), "grandTotal".
   - "billItems": Extract EVERY SINGLE product/service row across all pages without skipping any row. Stitch wrapped multi-line descriptions belonging to the same item row, ignore repeated table headers on continuation pages, preserve negative quantities/amounts on Credit Notes, and leave missing/blank cells as null or "" (NEVER invent missing gstRate, unit, quantity, or tax amounts). Include: "itemName", "hsnSac", "quantity", "unit", "unitPrice", "grossAmount", "discount", "discountPercent", "taxableValue", "gstRate", "cgstAmount", "sgstAmount", "igstAmount", "cessAmount", "lineTotal", "taxMode" ("exclusive"|"inclusive"|"exempt"|"zero_rated"|"unknown"), "discountBasis" ("before_tax"|"after_tax"|"invoice_level"|"unknown"), "pageNumber" (1-based integer if known else null).
   - "fieldEvidence" (optional): Keyed by exact field name (e.g., "shopName", "sellerGstin", "invoiceNumber", "billDate", "grandTotal", "irn", "ewayBillNo", "poNumber", "dueDate", "bankIfsc", "boeNumber", "items[0]") with { "snippet": short verbatim supporting text (<= 140 chars), "pageNumber": 1-based page integer ONLY if known, "confidence": optional 0-100 model-reported uncalibrated score }. Omit fields when reliable evidence is unavailable.

Return ONLY a valid JSON object matching this exact schema:
{
  "docType": "SHOP_BILL",
  "confidence": 96,
  "shopName": "",
  "sellerGstin": "",
  "supplierPan": "",
  "supplierAddress": "",
  "supplierState": "",
  "buyerName": "",
  "buyerGstin": "",
  "buyerAddress": "",
  "buyerState": "",
  "invoiceNumber": "",
  "billDate": "YYYY-MM-DD",
  "dueDate": "",
  "placeOfSupply": "",
  "voucherType": "Tax Invoice",
  "paymentMode": "Cash / UPI",
  "paymentTerms": "",
  "poNumber": "",
  "irn": "",
  "ewayBillNo": "",
  "eInvoiceQr": "",
  "currency": "",
  "bankName": "",
  "bankAccountNo": "",
  "bankIfsc": "",
  "isBillOfEntry": null,
  "boeNumber": "",
  "boeDate": "",
  "portCode": "",
  "subtotal": 0,
  "cgstAmount": 0,
  "sgstAmount": 0,
  "igstAmount": 0,
  "taxAmount": 0,
  "discountAmount": 0,
  "otherCharges": null,
  "roundOff": null,
  "grandTotal": 0,
  "extraHeaderFields": [],
  "billItems": [
    {
      "itemName": "",
      "hsnSac": "",
      "quantity": null,
      "unit": "",
      "unitPrice": null,
      "grossAmount": null,
      "discount": null,
      "discountPercent": null,
      "taxableValue": null,
      "gstRate": null,
      "cgstAmount": null,
      "sgstAmount": null,
      "igstAmount": null,
      "cessAmount": null,
      "lineTotal": null,
      "taxMode": "unknown",
      "discountBasis": "unknown",
      "pageNumber": null,
      "extraColumns": []
    }
  ],
  "fieldEvidence": {
    "invoiceNumber": { "snippet": "", "pageNumber": 1, "confidence": 90 }
  },
  "exactRawText": ""
}`;
}

export function createVercelApiHandler(
  securityConfig: ApiSecurityRuntimeConfig = defaultApiSecurityConfig,
  contactDemoOptions?: ContactDemoRuntimeOptions
) {
  const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

  const checkRateLimit = (
    keyHash: string
  ): { allowed: boolean; remaining: number; resetInSec: number } => {
    const now = Date.now();
    const bucket = rateLimitBuckets.get(keyHash);
    if (!bucket || now >= bucket.resetAt) {
      rateLimitBuckets.set(keyHash, { count: 1, resetAt: now + API_RATE_LIMIT_WINDOW_MS });
      return {
        allowed: true,
        remaining: API_RATE_LIMIT_MAX_PER_MIN - 1,
        resetInSec: Math.ceil(API_RATE_LIMIT_WINDOW_MS / 1000),
      };
    }
    if (bucket.count >= API_RATE_LIMIT_MAX_PER_MIN) {
      return {
        allowed: false,
        remaining: 0,
        resetInSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    }
    bucket.count += 1;
    return {
      allowed: true,
      remaining: API_RATE_LIMIT_MAX_PER_MIN - bucket.count,
      resetInSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  };

  return async function handler(req: any, res: any) {
    const url = String(req.url || '');
    let pathname = url.split('?')[0];
    let goneParam: string | null = null;
    try {
      const parsedUrl = new URL(url || '/', 'https://www.casaarthiai.in');
      pathname = parsedUrl.pathname;
      goneParam = parsedUrl.searchParams.get('__gonePath');
    } catch {
      pathname = url.split('?')[0] || '/';
    }
    const method = String(req.method || 'GET').toUpperCase();

    // 0. Permanently retired legacy routes rewritten here via vercel.json (HTTP 410 Gone)
    const normalizedPathname = normalizeGonePathname(pathname);
    const normalizedGoneParam = goneParam !== null ? normalizeGonePathname(goneParam) : null;
    const candidateGonePath =
      normalizedGoneParam !== null && isRetiredGonePath(normalizedGoneParam)
        ? normalizedGoneParam
        : isRetiredGonePath(normalizedPathname)
        ? normalizedPathname
        : null;

    if (candidateGonePath && isRetiredGonePath(candidateGonePath)) {
      if (typeof res.setHeader === 'function') {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      }
      if (method === 'GET' || method === 'HEAD') {
        if (typeof res.setHeader === 'function') {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
        const html = method === 'HEAD' ? '' : renderRetired410Html(candidateGonePath);
        if (typeof res.send === 'function') {
          return res.status(410).send(html);
        }
        return res.status(410).end(html);
      }
      if (typeof res.setHeader === 'function') {
        res.setHeader('Cache-Control', 'no-store');
      }
      return res.status(410).json({
        success: false,
        error: {
          code: 'RESOURCE_GONE',
          message: '410 Gone — Page Permanently Removed',
        },
      });
    }

    // 1. Handle /api/gstin/status-config
    if (pathname === '/api/gstin/status-config') {
      return res.status(200).json({
        configured: true,
        message: 'Direct GSTIN verification engine active.',
      });
    }

    // 2. Handle /api/gstin/verify
    if (pathname === '/api/gstin/verify' && method === 'POST') {
      const { gstin } = (req.body || {}) as { gstin?: string };
      const cleanGstin = String(gstin || '').trim().toUpperCase();
      if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
        return res.status(400).json({
          success: false,
          configured: true,
          error: 'Invalid 15-character GSTIN format.',
          message: 'Invalid 15-character GSTIN format.',
        });
      }
      const stateCode = cleanGstin.slice(0, 2);
      const stateName = GST_STATE_CODES_SERVER[stateCode];
      if (!stateName) {
        return res.status(400).json({
          success: false,
          configured: true,
          error: `Unrecognized State Code "${stateCode}" in GSTIN.`,
          message: `Unrecognized State Code "${stateCode}" in GSTIN.`,
        });
      }
      const checksum = verifyGstinMod36Server(cleanGstin);
      if (!checksum.valid) {
        return res.status(400).json({
          success: false,
          configured: true,
          error: `Mod-36 Checksum Mismatch: 15th character should be "${checksum.expectedCheckChar}".`,
          message: `Mod-36 Checksum Mismatch: 15th character should be "${checksum.expectedCheckChar}".`,
        });
      }
      const pan = cleanGstin.slice(2, 12);
      const entityChar = pan[3] || 'C';
      const constitution = PAN_ENTITY_TYPES[entityChar] || 'Registered Taxpayer';
      const verificationPayload = {
        status: 'Valid Structure & Mod-36 Checksum Verified',
        sts: 'Active (Checksum Verified)',
        gstin: cleanGstin,
        pan,
        stateCode,
        stateName,
        constitution,
        tradeName: `${stateName} (${constitution} • PAN: ${pan})`,
        legalName: `PAN ${pan} (${constitution})`,
      };
      return res.status(200).json({
        success: true,
        configured: true,
        gstin: cleanGstin,
        data: verificationPayload,
        result: verificationPayload,
      });
    }

    // 3. Disabled Legacy Store Endpoint (P0 Security Containment)
    if (pathname === '/api/nosql/store' || pathname.startsWith('/api/nosql/store/')) {
      return sendSecurityResponse(res, handleDisabledNoSqlStoreRequest());
    }

    // 4. Authenticated API Key Registration & Revocation (Firebase ID Token Required)
    if (pathname === '/api/v1/keys' || pathname.startsWith('/api/v1/keys/')) {
      const secRes = await handleApiKeyManagementRequest(req, securityConfig);
      return sendSecurityResponse(res, secRes);
    }

    // 4b. Short-Lived Signed Guest Demo Authorization Issuer: POST /api/demo/token
    if (pathname === '/api/demo/token') {
      const secRes = await handleDemoTokenRequest(req, securityConfig.ocr);
      return sendSecurityResponse(res, secRes);
    }

    // 4c. Contact & Book a Demo Email Delivery: POST /api/contact/demo
    if (pathname === '/api/contact/demo') {
      const contactRes = await handleContactDemoRequest(req, contactDemoOptions);
      return sendSecurityResponse(res, contactRes);
    }

    // 5. Internal Browser OCR Workflow: POST /api/extract-document
    if (pathname === '/api/extract-document' && method === 'POST') {
      const startMs = Date.now();
      const browserAuth = await authorizeBrowserExtractRequest(req, securityConfig);
      if (!browserAuth.allowed) {
        emitOcrSecurityTelemetry(
          {
            endpoint: '/api/extract-document',
            authMode: browserAuth.authMode,
            httpStatus: browserAuth.response.status,
            quotaOutcome: browserAuth.quotaOutcome,
            durationMs: Date.now() - startMs,
            anonId: browserAuth.anonId,
          },
          securityConfig.ocr
        );
        return sendSecurityResponse(res, browserAuth.response);
      }

      // If Vercel passed raw string/Buffer body, check size BEFORE JSON.parse
      if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
        const rawBytes = Buffer.isBuffer(req.body)
          ? req.body.byteLength
          : Buffer.byteLength(req.body, 'utf8');
        if (rawBytes > browserAuth.maxPayloadBytes) {
          const isGuest = browserAuth.mode === 'guest_demo';
          emitOcrSecurityTelemetry(
            {
              endpoint: '/api/extract-document',
              authMode: browserAuth.mode,
              httpStatus: 413,
              quotaOutcome: 'payload_rejected',
              durationMs: Date.now() - startMs,
              anonId: browserAuth.anonId,
            },
            securityConfig.ocr
          );
          return sendSecurityResponse(res, {
            status: 413,
            headers: { 'Cache-Control': 'no-store' },
            body: isGuest
              ? {
                  success: false,
                  needsClientOcr: true,
                  fallbackReason: 'DEMO_PAYLOAD_TOO_LARGE',
                  error: {
                    code: 'GUEST_PAYLOAD_TOO_LARGE',
                    message:
                      'Guest demo requests are limited to 4 MB. Sign in for up to 15 MB or use local OCR.',
                  },
                }
              : {
                  success: false,
                  needsClientOcr: false,
                  fallbackReason: 'PAYLOAD_TOO_LARGE',
                  error: {
                    code: 'PAYLOAD_TOO_LARGE',
                    message: 'Request payload exceeds the 15 MB maximum size limit.',
                  },
                },
          });
        }
        try {
          req = {
            ...req,
            body: JSON.parse(
              Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body
            ),
          };
        } catch {
          emitOcrSecurityTelemetry(
            {
              endpoint: '/api/extract-document',
              authMode: browserAuth.mode,
              httpStatus: 400,
              quotaOutcome: 'payload_rejected',
              durationMs: Date.now() - startMs,
              anonId: browserAuth.anonId,
            },
            securityConfig.ocr
          );
          return sendSecurityResponse(res, {
            status: 400,
            headers: { 'Cache-Control': 'no-store' },
            body: {
              success: false,
              needsClientOcr: browserAuth.mode === 'guest_demo',
              fallbackReason: 'INVALID_PAYLOAD',
              error: { code: 'INVALID_JSON', message: 'Malformed JSON request body.' },
            },
          });
        }
      }

      const reservation = await validateAndReserveExtractDocument(
        req,
        browserAuth,
        securityConfig.ocr
      );
      if (!reservation.allowed) {
        emitOcrSecurityTelemetry(
          {
            endpoint: '/api/extract-document',
            authMode: browserAuth.mode,
            httpStatus: reservation.response.status,
            quotaOutcome: reservation.quotaOutcome,
            durationMs: Date.now() - startMs,
            anonId: browserAuth.anonId,
          },
          securityConfig.ocr
        );
        return sendSecurityResponse(res, reservation.response);
      }

      if (typeof res.setHeader === 'function') {
        for (const [k, v] of Object.entries(reservation.headers)) {
          res.setHeader(k, v);
        }
      }

      try {
        const customInvoker = securityConfig.ocr?.ocrModelInvoker;
        if (!customInvoker && !process.env.GEMINI_API_KEY) {
          emitOcrSecurityTelemetry(
            {
              endpoint: '/api/extract-document',
              authMode: browserAuth.mode,
              httpStatus: 200,
              quotaOutcome: 'model_fallback',
              durationMs: Date.now() - startMs,
              anonId: browserAuth.anonId,
            },
            securityConfig.ocr
          );
          return res.status(200).json({
            success: false,
            needsClientOcr: true,
            fallbackReason: 'MISSING_API_KEY',
          });
        }

        const ai = customInvoker
          ? null
          : new GoogleGenAI({
              apiKey: process.env.GEMINI_API_KEY,
              httpOptions: {
                headers: {
                  'User-Agent': 'aistudio-build',
                },
              },
            });

        const parts: Array<Record<string, unknown>> = [];
        for (const img of reservation.normalizedImages) {
          const cleanBase64 = img.data.includes(',') ? img.data.split(',')[1] : img.data;
          parts.push({
            inlineData: {
              mimeType: img.mimeType || 'image/jpeg',
              data: cleanBase64,
            },
          });
        }

        parts.push({
          text: buildExtractionPrompt(
            reservation.fileName || 'Document',
            reservation.trimmedEmbeddedText
          ),
        });

        let lastFallbackReason: 'AI_TIMEOUT' | 'AI_PARSE_ERROR' | 'AI_REQUEST_FAILED' =
          'AI_REQUEST_FAILED';

        for (const modelName of OCR_CANDIDATE_MODELS) {
          let timerId: ReturnType<typeof setTimeout> | undefined;
          try {
            const timeoutPromise = new Promise<never>((_, reject) => {
              timerId = setTimeout(() => reject(new Error('AI_TIMEOUT')), OCR_MODEL_TIMEOUT_MS);
            });
            const modelPromise = customInvoker
              ? customInvoker({ model: modelName, parts, timeoutMs: OCR_MODEL_TIMEOUT_MS })
              : ai!.models.generateContent({
                  model: modelName,
                  contents: { parts },
                  config: {
                    responseMimeType: 'application/json',
                  },
                });
            const response = await Promise.race([modelPromise, timeoutPromise]);
            if (timerId) clearTimeout(timerId);

            const parsedRaw = safeParseJson(response.text ?? '');
            if (parsedRaw && typeof parsedRaw === 'object' && !Array.isArray(parsedRaw)) {
              const parsed = normalizeConfidenceFields(parsedRaw);
              if (!parsed.exactRawText && reservation.trimmedEmbeddedText) {
                parsed.exactRawText = reservation.trimmedEmbeddedText;
              }
              emitOcrSecurityTelemetry(
                {
                  endpoint: '/api/extract-document',
                  authMode: browserAuth.mode,
                  httpStatus: 200,
                  quotaOutcome: 'allowed',
                  durationMs: Date.now() - startMs,
                  anonId: browserAuth.anonId,
                },
                securityConfig.ocr
              );
              return res.status(200).json({ success: true, data: parsed });
            }
            lastFallbackReason = 'AI_PARSE_ERROR';
          } catch (err: unknown) {
            if (timerId) clearTimeout(timerId);
            if (err instanceof Error && err.message === 'AI_TIMEOUT') {
              lastFallbackReason = 'AI_TIMEOUT';
            } else {
              lastFallbackReason = 'AI_REQUEST_FAILED';
            }
          }
        }

        emitOcrSecurityTelemetry(
          {
            endpoint: '/api/extract-document',
            authMode: browserAuth.mode,
            httpStatus: 200,
            quotaOutcome: 'model_fallback',
            durationMs: Date.now() - startMs,
            anonId: browserAuth.anonId,
          },
          securityConfig.ocr
        );
        return res.status(200).json({
          success: false,
          needsClientOcr: true,
          fallbackReason: lastFallbackReason,
        });
      } catch {
        emitOcrSecurityTelemetry(
          {
            endpoint: '/api/extract-document',
            authMode: browserAuth.mode,
            httpStatus: 200,
            quotaOutcome: 'model_fallback',
            durationMs: Date.now() - startMs,
            anonId: browserAuth.anonId,
          },
          securityConfig.ocr
        );
        return res.status(200).json({
          success: false,
          needsClientOcr: true,
          fallbackReason: 'AI_REQUEST_FAILED',
        });
      } finally {
        reservation.release();
      }
    }

    // 6. Public REST API: POST /api/v1/extract (Strict API Key Auth Only — Fail Closed)
    if (pathname === '/api/v1/extract' && method === 'POST') {
      const authResult = await authenticatePublicExtractRequest(req, securityConfig);
      if (!authResult.authenticated) {
        return sendSecurityResponse(res, authResult.response);
      }

      const rateStatus = await checkPublicApiRateLimit({
        keyHash: authResult.keyHash,
        maxPerMinute: API_RATE_LIMIT_MAX_PER_MIN,
        quotaStore: securityConfig.ocr?.durableQuotaStore,
        fallbackLocalCheck: checkRateLimit,
      });
      if (!rateStatus.allowed && rateStatus.status === 503) {
        if (typeof res.setHeader === 'function') {
          res.setHeader('Cache-Control', 'no-store');
        }
        return res.status(503).json({
          success: false,
          error: {
            code: 'PUBLIC_API_RATE_LIMIT_UNAVAILABLE',
            message: 'Public REST API rate-limit store is temporarily unavailable. Please retry shortly.',
          },
        });
      }
      if (typeof res.setHeader === 'function') {
        res.setHeader('X-RateLimit-Limit', String(API_RATE_LIMIT_MAX_PER_MIN));
        res.setHeader('X-RateLimit-Remaining', String(rateStatus.remaining));
        res.setHeader('X-RateLimit-Reset', String(rateStatus.resetInSec));
      }

      if (!rateStatus.allowed) {
        return res.status(429).json({
          success: false,
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: `Rate limit of ${API_RATE_LIMIT_MAX_PER_MIN} requests/minute exceeded. Retry in ${rateStatus.resetInSec}s.`,
          },
        });
      }

      const rawBody = req.body;
      const contentType = String(req.headers?.['content-type'] || req.headers?.['Content-Type'] || '');

      let fileName = 'invoice.pdf';
      let mimeType = 'application/pdf';
      let base64Data = '';
      let embeddedText = '';

      if (Buffer.isBuffer(rawBody)) {
        if (rawBody.byteLength > API_MAX_PAYLOAD_BYTES) {
          return res.status(413).json({
            success: false,
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Uploaded file exceeds the 15 MB maximum size limit.',
            },
          });
        }
        if (contentType.includes('multipart/form-data')) {
          const parsedMultipart = parseMultipartFile(rawBody, contentType);
          if (!parsedMultipart) {
            return res.status(400).json({
              success: false,
              error: {
                code: 'INVALID_MULTIPART_PAYLOAD',
                message: 'Could not find a "file" field in the multipart/form-data request.',
              },
            });
          }
          fileName = parsedMultipart.fileName;
          mimeType = parsedMultipart.mimeType;
          base64Data = parsedMultipart.base64Data;
        } else {
          try {
            const jsonBody = JSON.parse(rawBody.toString('utf8'));
            fileName = jsonBody.fileName || 'invoice.jpg';
            mimeType = jsonBody.mimeType || 'image/jpeg';
            base64Data = jsonBody.fileBase64 || jsonBody.data || '';
            embeddedText = jsonBody.embeddedText || '';
          } catch {
            return res.status(400).json({
              success: false,
              error: {
                code: 'INVALID_REQUEST_BODY',
                message: 'Send either multipart/form-data with field "file" or application/json with "fileBase64".',
              },
            });
          }
        }
      } else if (typeof rawBody === 'string') {
        const rawBytes = Buffer.byteLength(rawBody, 'utf8');
        if (rawBytes > API_MAX_PAYLOAD_BYTES) {
          return res.status(413).json({
            success: false,
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Uploaded file exceeds the 15 MB maximum size limit.',
            },
          });
        }
        if (contentType.includes('multipart/form-data')) {
          const parsedMultipart = parseMultipartFile(Buffer.from(rawBody, 'latin1'), contentType);
          if (!parsedMultipart) {
            return res.status(400).json({
              success: false,
              error: {
                code: 'INVALID_MULTIPART_PAYLOAD',
                message: 'Could not find a "file" field in the multipart/form-data request.',
              },
            });
          }
          fileName = parsedMultipart.fileName;
          mimeType = parsedMultipart.mimeType;
          base64Data = parsedMultipart.base64Data;
        } else {
          try {
            const jsonBody = JSON.parse(rawBody);
            fileName = jsonBody.fileName || 'invoice.jpg';
            mimeType = jsonBody.mimeType || 'image/jpeg';
            base64Data = jsonBody.fileBase64 || jsonBody.data || '';
            embeddedText = jsonBody.embeddedText || '';
          } catch {
            return res.status(400).json({
              success: false,
              error: {
                code: 'INVALID_REQUEST_BODY',
                message: 'Send either multipart/form-data with field "file" or application/json with "fileBase64".',
              },
            });
          }
        }
      } else if (rawBody && typeof rawBody === 'object') {
        const rawBodyBytes = Buffer.byteLength(JSON.stringify(rawBody), 'utf8');
        if (rawBodyBytes > API_MAX_PAYLOAD_BYTES) {
          return res.status(413).json({
            success: false,
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Uploaded file exceeds the 15 MB maximum size limit.',
            },
          });
        }
        fileName = rawBody.fileName || 'invoice.jpg';
        mimeType = rawBody.mimeType || 'image/jpeg';
        base64Data =
          rawBody.fileBase64 ||
          rawBody.data ||
          (Array.isArray(rawBody.images) && rawBody.images[0]?.data ? rawBody.images[0].data : '');
        if (!rawBody.mimeType && Array.isArray(rawBody.images) && rawBody.images[0]?.mimeType) {
          mimeType = rawBody.images[0].mimeType;
        }
        embeddedText = rawBody.embeddedText || '';
      }

      const trimmedEmbedded =
        typeof embeddedText === 'string' ? embeddedText.trim().slice(0, 18000) : '';

      if (!base64Data && !trimmedEmbedded) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'EMPTY_DOCUMENT',
            message: 'No file binary or embedded text was provided for extraction.',
          },
        });
      }

      const customInvoker = securityConfig.ocr?.ocrModelInvoker;
      if (!customInvoker && !process.env.GEMINI_API_KEY) {
        if (typeof res.setHeader === 'function') {
          res.setHeader('Cache-Control', 'no-store');
        }
        return res.status(503).json({
          success: false,
          apiVersion: 'v1',
          fileName,
          needsClientOcr: true,
          fallbackReason: 'MISSING_API_KEY',
          ...(trimmedEmbedded ? { exactRawText: trimmedEmbedded } : {}),
          error: {
            code: 'EXTRACTION_SERVICE_UNAVAILABLE',
            message:
              'Cloud invoice extraction service is currently unavailable. Retry later or use local browser OCR fallback.',
          },
        });
      }

      let lastFailureReason: 'AI_TIMEOUT' | 'AI_PARSE_ERROR' | 'AI_REQUEST_FAILED' =
        'AI_REQUEST_FAILED';

      try {
        const ai = customInvoker
          ? null
          : new GoogleGenAI({
              apiKey: process.env.GEMINI_API_KEY,
              httpOptions: {
                headers: {
                  'User-Agent': 'aistudio-build',
                },
              },
            });

        const parts: Array<Record<string, unknown>> = [];
        if (base64Data) {
          const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
          parts.push({
            inlineData: {
              mimeType,
              data: cleanBase64,
            },
          });
        }
        parts.push({
          text: buildExtractionPrompt(fileName, trimmedEmbedded),
        });

        for (const modelName of OCR_CANDIDATE_MODELS) {
          let timerId: ReturnType<typeof setTimeout> | undefined;
          try {
            const timeoutPromise = new Promise<never>((_, reject) => {
              timerId = setTimeout(() => reject(new Error('AI_TIMEOUT')), OCR_MODEL_TIMEOUT_MS);
            });
            const modelPromise = customInvoker
              ? customInvoker({ model: modelName, parts, timeoutMs: OCR_MODEL_TIMEOUT_MS })
              : ai!.models.generateContent({
                  model: modelName,
                  contents: { parts },
                  config: {
                    responseMimeType: 'application/json',
                  },
                });
            const response = await Promise.race([modelPromise, timeoutPromise]);
            if (timerId) clearTimeout(timerId);

            const parsedRaw = safeParseJson(response.text ?? '');
            if (parsedRaw && typeof parsedRaw === 'object' && !Array.isArray(parsedRaw)) {
              const parsed = normalizeConfidenceFields(parsedRaw);
              if (!parsed.exactRawText && trimmedEmbedded) {
                parsed.exactRawText = trimmedEmbedded;
              }
              return res.status(200).json({
                success: true,
                apiVersion: 'v1',
                fileName,
                extractedAt: new Date().toISOString(),
                invoice: parsed,
              });
            }
            lastFailureReason = 'AI_PARSE_ERROR';
          } catch (err: unknown) {
            if (timerId) clearTimeout(timerId);
            if (err instanceof Error && err.message === 'AI_TIMEOUT') {
              lastFailureReason = 'AI_TIMEOUT';
            } else {
              lastFailureReason = 'AI_REQUEST_FAILED';
            }
          }
        }
      } catch {
        lastFailureReason = 'AI_REQUEST_FAILED';
      }

      if (typeof res.setHeader === 'function') {
        res.setHeader('Cache-Control', 'no-store');
      }

      const errorCode =
        lastFailureReason === 'AI_TIMEOUT'
          ? 'EXTRACTION_UPSTREAM_TIMEOUT'
          : lastFailureReason === 'AI_PARSE_ERROR'
          ? 'EXTRACTION_INVALID_MODEL_RESPONSE'
          : 'EXTRACTION_UPSTREAM_FAILED';

      const errorMessage =
        lastFailureReason === 'AI_TIMEOUT'
          ? 'Invoice extraction timed out across all configured upstream AI models. Retry later or use local browser OCR fallback.'
          : lastFailureReason === 'AI_PARSE_ERROR'
          ? 'Upstream AI models returned an unparseable extraction response. Retry later or use local browser OCR fallback.'
          : 'Invoice extraction failed across all configured upstream AI models. Retry later or use local browser OCR fallback.';

      return res.status(502).json({
        success: false,
        apiVersion: 'v1',
        fileName,
        needsClientOcr: true,
        fallbackReason: lastFailureReason,
        ...(trimmedEmbedded ? { exactRawText: trimmedEmbedded } : {}),
        error: {
          code: errorCode,
          message: errorMessage,
        },
      });
    }

    return res.status(404).json({ error: 'Not Found' });
  };
}

export default createVercelApiHandler(defaultApiSecurityConfig);
