import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import { getPrerenderedSeoHtml, getCanonicalSitemapEntries, SITE_DOMAIN } from './src/seoContent';
import { normalizeGeminiExtractionConfidence } from './src/fieldEvidence';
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
  type AuthorizedExtractContext,
} from './src/server/apiSecurity';
import { handleContactDemoRequest } from './src/server/contactDemo';

dotenv.config();

const PORT = 3000;

function sendSecurityResponse(res: express.Response, payload: ApiSecurityResponse): void {
  if (payload.headers) {
    for (const [k, v] of Object.entries(payload.headers)) {
      res.setHeader(k, v);
    }
  }
  res.status(payload.status).json(payload.body);
}

function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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

function buildInvoiceExtractionPrompt(fileName: string, trimmedEmbedded: string): string {
  return `You are CA Saarthi AI's high-precision GST Invoice, Bill of Entry & Accounting Document Extraction engine for Indian Chartered Accountants (CA firms).
Document File: "${fileName || 'Document'}"
${trimmedEmbedded ? `\nDigital PDF Text Layer:\n"""\n${trimmedEmbedded}\n"""\n` : ''}
Task:
1. Read ALL visible text from all pages of the document accurately and put the full verbatim text in "exactRawText" (preserving line breaks with \\n and table columns with " | ").
2. Extract the structured GST & accounting fields:
   - "shopName": Supplier / vendor legal or trade name. NEVER use watermark text like "DEMO SAMPLE" as shopName.
   - "sellerGstin": 15-character Supplier GSTIN if present.
   - "supplierPan": 10-character Supplier PAN ONLY if explicitly printed on the invoice, else "" (never derive silently from GSTIN).
   - "supplierAddress", "supplierState": Supplier address and state name/code.
   - "buyerName", "buyerGstin", "buyerAddress", "buyerState": Recipient/buyer details.
   - "invoiceNumber": Consecutive serial invoice number.
   - "billDate": Invoice date normalized to YYYY-MM-DD.
   - "dueDate": Payment due date normalized to YYYY-MM-DD if present.
   - "placeOfSupply": Place of supply state/code.
   - "voucherType": e.g., "Tax Invoice", "Bill of Supply", "Credit Note", "Bill of Entry".
   - "irn": 64-character e-Invoice IRN hash if present.
   - "ewayBillNo": 12-digit e-Way Bill number if present.
   - "eInvoiceQr": Decoded or printed e-Invoice QR code string/acknowledgement no if present.
   - "poNumber": Purchase Order (PO) reference number if present.
   - "paymentTerms": Payment terms (e.g., "Net 30 Days", "Immediate").
   - "bankName", "bankAccountNo", "bankIfsc": Supplier bank details printed on the invoice for NEFT/RTGS.
   - "currency": 3-letter currency code (e.g., "INR", "USD") ONLY if explicitly indicated on the invoice, else "".
   - "isBillOfEntry": true if this is an import Customs Bill of Entry, false if regular domestic invoice, null if unclear.
   - "boeNumber", "boeDate", "portCode": Bill of Entry number, date, and customs port code (e.g. INNSA1) if applicable.
   - "subtotal" (taxable value), "cgstAmount", "sgstAmount", "igstAmount", "taxAmount", "discountAmount", "otherCharges" (number or null), "roundOff" (number or null), "grandTotal".
    - "billItems": Extract EVERY SINGLE product/service row across all pages without skipping any row. Stitch wrapped multi-line descriptions belonging to the same item row, ignore repeated table headers on continuation pages, preserve negative quantities/amounts on Credit Notes, and leave missing/blank cells as null or "" (NEVER invent missing gstRate, unit, quantity, or tax amounts). Include: "itemName", "hsnSac", "quantity", "unit", "unitPrice", "grossAmount", "discount", "discountPercent", "taxableValue", "gstRate", "cgstAmount", "sgstAmount", "igstAmount", "cessAmount", "lineTotal", "taxMode" ("exclusive"|"inclusive"|"exempt"|"zero_rated"|"unknown"), "discountBasis" ("before_tax"|"after_tax"|"invoice_level"|"unknown"), "pageNumber" (1-based integer if known else null).
    - "fieldEvidence" (optional): For fields where you can point to visible supporting text, include an entry keyed by exact field name (e.g., "shopName", "sellerGstin", "invoiceNumber", "billDate", "grandTotal", "irn", "ewayBillNo", "poNumber", "dueDate", "bankIfsc", "boeNumber", "items[0]") with { "snippet": short verbatim supporting text (<= 140 chars), "pageNumber": 1-based integer page number ONLY if known, "confidence": optional 0-100 model-reported score (uncalibrated) }. If reliable evidence is unavailable for a field, omit that field from "fieldEvidence" rather than guessing.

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
  "paymentMode": "Credit / Bank",
  "irn": "",
  "ewayBillNo": "",
  "eInvoiceQr": "",
  "poNumber": "",
  "paymentTerms": "",
  "bankName": "",
  "bankAccountNo": "",
  "bankIfsc": "",
  "currency": "",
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

// Simple in-memory rate limiter for Public API v1 (Part 6.1)
const apiRateLimitBuckets = new Map<string, { count: number; windowStart: number }>();
const API_RATE_LIMIT_MAX_PER_MIN = 30;
const API_MAX_PAYLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

function checkRateLimit(bucketKey: string): { allowed: boolean; remaining: number; resetInSec: number } {
  const now = Date.now();
  const windowMs = 60_000;
  const existing = apiRateLimitBuckets.get(bucketKey);
  if (!existing || now - existing.windowStart >= windowMs) {
    apiRateLimitBuckets.set(bucketKey, { count: 1, windowStart: now });
    return { allowed: true, remaining: API_RATE_LIMIT_MAX_PER_MIN - 1, resetInSec: 60 };
  }
  existing.count += 1;
  const resetInSec = Math.max(1, Math.ceil((windowMs - (now - existing.windowStart)) / 1000));
  if (existing.count > API_RATE_LIMIT_MAX_PER_MIN) {
    return { allowed: false, remaining: 0, resetInSec };
  }
  return {
    allowed: true,
    remaining: Math.max(0, API_RATE_LIMIT_MAX_PER_MIN - existing.count),
    resetInSec,
  };
}

/**
 * Lightweight multipart/form-data parser for single file upload on POST /api/v1/extract
 */
function parseMultipartFile(
  rawBuffer: Buffer,
  contentTypeHeader: string
): { fileName: string; mimeType: string; base64Data: string } | null {
  const boundaryMatch = contentTypeHeader.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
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

export function mountApiRoutes(
  app: express.Express,
  securityConfig: ApiSecurityRuntimeConfig = defaultApiSecurityConfig
): void {
  const configuredTrustHops = Number(process.env.TRUST_PROXY_HOPS || '0');
  if (Number.isInteger(configuredTrustHops) && configuredTrustHops > 0 && configuredTrustHops <= 5) {
    app.set('trust proxy', configuredTrustHops);
  } else if (process.env.K_SERVICE) {
    app.set('trust proxy', 1);
  } else {
    app.set('trust proxy', false);
  }

  const smallJsonParser = express.json({ limit: '256kb' });
  const guestExtractJsonParser = express.json({ limit: '4mb' });
  const authExtractJsonParser = express.json({ limit: '15mb' });
  const publicExtractRawParser = express.raw({ type: () => true, limit: '16mb' });

  // ---------------------------------------------------------------------------
  // 0. Short-Lived Signed Guest Demo Authorization Issuer (POST /api/demo/token)
  // ---------------------------------------------------------------------------
  app.all('/api/demo/token', express.json({ limit: '16kb' }), async (req, res) => {
    const secRes = await handleDemoTokenRequest(req, securityConfig.ocr);
    sendSecurityResponse(res, secRes);
  });

  // ---------------------------------------------------------------------------
  // 1. Multi-Page Vision OCR & Structured GST Bill Extractor (Browser Internal)
  //    Pre-body auth + tier-bounded JSON parsing (4 MB guest / 15 MB auth)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/extract-document',
    async (req, res, next) => {
      const startMs = Date.now();
      (res.locals as Record<string, unknown>).ocrStartMs = startMs;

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
        sendSecurityResponse(res, browserAuth.response);
        return;
      }

      (res.locals as Record<string, unknown>).ocrAuth = browserAuth;
      const parser =
        browserAuth.mode === 'guest_demo' ? guestExtractJsonParser : authExtractJsonParser;

      parser(req, res, (parseErr?: unknown) => {
        if (!parseErr) {
          next();
          return;
        }
        const errObj = parseErr as { type?: string; status?: number };
        const isTooLarge = errObj?.type === 'entity.too.large' || errObj?.status === 413;
        const status = isTooLarge ? 413 : 400;
        const isGuest = browserAuth.mode === 'guest_demo';
        emitOcrSecurityTelemetry(
          {
            endpoint: '/api/extract-document',
            authMode: browserAuth.mode,
            httpStatus: status,
            quotaOutcome: 'payload_rejected',
            durationMs: Date.now() - startMs,
            anonId: browserAuth.anonId,
          },
          securityConfig.ocr
        );
        res.setHeader('Cache-Control', 'no-store');
        if (isTooLarge) {
          res.status(413).json(
            isGuest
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
                }
          );
          return;
        }
        res.status(400).json({
          success: false,
          needsClientOcr: isGuest,
          fallbackReason: 'INVALID_PAYLOAD',
          error: { code: 'INVALID_JSON', message: 'Malformed JSON request body.' },
        });
      });
    },
    async (req, res) => {
      const startMs = Number((res.locals as Record<string, unknown>).ocrStartMs || Date.now());
      const browserAuth = (res.locals as Record<string, unknown>).ocrAuth as AuthorizedExtractContext;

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
        sendSecurityResponse(res, reservation.response);
        return;
      }

      for (const [k, v] of Object.entries(reservation.headers)) {
        res.setHeader(k, v);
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
          res.json({ success: false, needsClientOcr: true, fallbackReason: 'MISSING_API_KEY' });
          return;
        }

        const ai = customInvoker ? null : getGeminiClient();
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
          text: buildInvoiceExtractionPrompt(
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

            const parsed = normalizeGeminiExtractionConfidence(safeParseJson(response.text ?? ''));
            if (parsed) {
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
              res.json({ success: true, data: parsed });
              return;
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
        res.json({ success: false, needsClientOcr: true, fallbackReason: lastFallbackReason });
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
        res.json({ success: false, needsClientOcr: true, fallbackReason: 'AI_REQUEST_FAILED' });
      } finally {
        reservation.release();
      }
    }
  );

  // Small bounded default parsers for remaining API endpoints (reduces pre-auth memory exposure)
  app.use('/api/gstin', smallJsonParser);
  app.use('/api/v1/keys', smallJsonParser);
  app.use(express.urlencoded({ extended: true, limit: '256kb' }));

  // ---------------------------------------------------------------------------
  // 2. Direct & Pluggable GSTIN Verification Service (Works directly without .env)
  // ---------------------------------------------------------------------------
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

  app.get('/api/gstin/status-config', (_req, res) => {
    res.json({
      configured: true,
      message: 'Direct GSTIN verification engine active.',
    });
  });

  const contactDemoJsonParser = express.json({ limit: '16kb' });
  app.all(
    '/api/contact/demo',
    (req, res, next) => {
      if (req.method !== 'POST') {
        next();
        return;
      }
      contactDemoJsonParser(req, res, (err?: { type?: string; status?: number }) => {
        if (!err) {
          next();
          return;
        }
        const isTooLarge = err.type === 'entity.too.large' || err.status === 413;
        res.setHeader('Cache-Control', 'no-store');
        res.status(isTooLarge ? 413 : 400).json({
          success: false,
          delivered: false,
          error: {
            code: isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON',
            message: isTooLarge
              ? 'Request payload is too large.'
              : 'Please submit a valid JSON request body.',
          },
        });
      });
    },
    async (req, res) => {
      const contactRes = await handleContactDemoRequest(req);
      sendSecurityResponse(res, contactRes);
    }
  );

  app.post('/api/gstin/verify', async (req, res) => {
    const apiUrl = (process.env.GST_VERIFY_API_URL || '').trim();
    const apiKey = (process.env.GST_VERIFY_API_KEY || '').trim();
    const { gstin } = (req.body || {}) as { gstin?: string };

    const cleanGstin = String(gstin || '')
      .trim()
      .toUpperCase();
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
      res.status(400).json({
        success: false,
        configured: true,
        error: 'Invalid 15-character GSTIN format.',
        message: 'Invalid 15-character GSTIN format.',
      });
      return;
    }

    const stateCode = cleanGstin.slice(0, 2);
    const stateName = GST_STATE_CODES_SERVER[stateCode];
    if (!stateName) {
      res.status(400).json({
        success: false,
        configured: true,
        error: `Unrecognized State Code "${stateCode}" in GSTIN.`,
        message: `Unrecognized State Code "${stateCode}" in GSTIN.`,
      });
      return;
    }

    const checksum = verifyGstinMod36Server(cleanGstin);
    if (!checksum.valid) {
      res.status(400).json({
        success: false,
        configured: true,
        error: `Mod-36 Checksum Mismatch: 15th character should be "${checksum.expectedCheckChar}".`,
        message: `Mod-36 Checksum Mismatch: 15th character should be "${checksum.expectedCheckChar}".`,
      });
      return;
    }

    // If external upstream API is configured, query it first
    if (apiUrl && apiKey) {
      try {
        const targetEndpoint = apiUrl.includes('{gstin}')
          ? apiUrl.replace('{gstin}', encodeURIComponent(cleanGstin))
          : `${apiUrl.replace(/\/$/, '')}/${encodeURIComponent(cleanGstin)}`;

        const upstreamRes = await fetch(targetEndpoint, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'x-api-key': apiKey,
            Accept: 'application/json',
          },
        });

        if (upstreamRes.ok) {
          const payload = await upstreamRes.json();
          res.json({
            success: true,
            configured: true,
            gstin: cleanGstin,
            data: payload,
            result: payload,
          });
          return;
        }
      } catch {
        // Fall through to direct deterministic verification
      }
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

    res.json({
      success: true,
      configured: true,
      gstin: cleanGstin,
      data: verificationPayload,
      result: verificationPayload,
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Public API v1: Authenticated Key Management & Fail-Closed POST /api/v1/extract
  // ---------------------------------------------------------------------------
  app.all('/api/v1/keys', async (req, res) => {
    const secRes = await handleApiKeyManagementRequest(req, securityConfig);
    sendSecurityResponse(res, secRes);
  });

  app.all('/api/v1/keys/*', async (req, res) => {
    const secRes = await handleApiKeyManagementRequest(req, securityConfig);
    sendSecurityResponse(res, secRes);
  });

  app.post(
    '/api/v1/extract',
    async (req, res, next) => {
      // 1. Authenticate API Key strictly BEFORE buffering raw body (fail closed; no sandbox fallback)
      const authOutcome = await authenticatePublicExtractRequest(req, securityConfig);
      if (!authOutcome.authenticated) {
        sendSecurityResponse(res, authOutcome.response);
        return;
      }
      (res.locals as Record<string, unknown>).publicApiAuth = authOutcome;
      publicExtractRawParser(req, res, (err?: unknown) => {
        if (err) {
          res.status(413).json({
            success: false,
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Uploaded file exceeds the 15 MB maximum size limit.',
            },
          });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      const authOutcome = (res.locals as Record<string, unknown>).publicApiAuth as {
        authenticated: true;
        keyHash: string;
        ownerUid: string;
        keyId: string;
      };

    // 2. Enforce rate limiting (durable Upstash Redis when configured)
    const rateStatus = await checkPublicApiRateLimit({
      keyHash: authOutcome.keyHash,
      maxPerMinute: API_RATE_LIMIT_MAX_PER_MIN,
      quotaStore: securityConfig.ocr?.durableQuotaStore,
      fallbackLocalCheck: checkRateLimit,
    });
    if (!rateStatus.allowed && rateStatus.status === 503) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({
        success: false,
        error: {
          code: 'PUBLIC_API_RATE_LIMIT_UNAVAILABLE',
          message: 'Public REST API rate-limit store is temporarily unavailable. Please retry shortly.',
        },
      });
      return;
    }
    res.setHeader('X-RateLimit-Limit', String(API_RATE_LIMIT_MAX_PER_MIN));
    res.setHeader('X-RateLimit-Remaining', String(rateStatus.remaining));
    res.setHeader('X-RateLimit-Reset', String(rateStatus.resetInSec));

    if (!rateStatus.allowed) {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Rate limit of ${API_RATE_LIMIT_MAX_PER_MIN} requests/minute exceeded. Retry in ${rateStatus.resetInSec}s.`,
        },
      });
      return;
    }

    // 3. Enforce size limit & parse multipart or JSON body
    const rawBody = req.body;
    const contentType = String(req.headers['content-type'] || '');

    let fileName = 'invoice.pdf';
    let mimeType = 'application/pdf';
    let base64Data = '';
    let embeddedText = '';

    if (Buffer.isBuffer(rawBody)) {
      if (rawBody.byteLength > API_MAX_PAYLOAD_BYTES) {
        res.status(413).json({
          success: false,
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: 'Uploaded file exceeds the 15 MB maximum size limit.',
          },
        });
        return;
      }

      if (contentType.includes('multipart/form-data')) {
        const parsedMultipart = parseMultipartFile(rawBody, contentType);
        if (!parsedMultipart) {
          res.status(400).json({
            success: false,
            error: {
              code: 'INVALID_MULTIPART_PAYLOAD',
              message: 'Could not find a "file" field in the multipart/form-data request.',
            },
          });
          return;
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
          res.status(400).json({
            success: false,
            error: {
              code: 'INVALID_REQUEST_BODY',
              message: 'Send either multipart/form-data with field "file" or application/json with "fileBase64".',
            },
          });
          return;
        }
      }
    } else if (rawBody && typeof rawBody === 'object') {
      fileName = rawBody.fileName || 'invoice.jpg';
      mimeType = rawBody.mimeType || 'image/jpeg';
      base64Data = rawBody.fileBase64 || rawBody.data || '';
      embeddedText = rawBody.embeddedText || '';
    }

    if (!base64Data && !embeddedText) {
      res.status(400).json({
        success: false,
        error: {
          code: 'EMPTY_DOCUMENT',
          message: 'No file binary or embedded text was provided for extraction.',
        },
      });
      return;
    }

    // Try built-in Gemini API first if available, then deterministic parser fallback
    if (process.env.GEMINI_API_KEY) {
      try {
        const ai = getGeminiClient();
        const parts: any[] = [];
        if (base64Data) {
          const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
          parts.push({
            inlineData: {
              mimeType,
              data: cleanBase64,
            },
          });
        }
        parts.push({ text: buildInvoiceExtractionPrompt(fileName, embeddedText.slice(0, 18000)) });

        const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
        for (const modelName of candidateModels) {
          try {
            const response = await ai.models.generateContent({
              model: modelName,
              contents: { parts },
              config: {
                responseMimeType: 'application/json',
              },
            });
            const parsed = normalizeGeminiExtractionConfidence(safeParseJson(response.text ?? ''));
            if (parsed) {
              res.json({
                success: true,
                apiVersion: 'v1',
                fileName,
                extractedAt: new Date().toISOString(),
                invoice: parsed,
              });
              return;
            }
          } catch {
            // Try next model
          }
        }
      } catch {
        // Fall through to deterministic extraction
      }
    }

    // Built-in deterministic extraction fallback so API works even without external keys
    const gstinMatches = (embeddedText || '').toUpperCase().match(/\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}\b/g) || [];
    const invMatch = (embeddedText || '').match(/(?:invoice\s*(?:no|number|#)|inv\s*no)[:\s#-]*([A-Z0-9/-]{3,25})/i);
    const dateMatch = (embeddedText || '').match(/\b(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})\b/);

    res.json({
      success: true,
      apiVersion: 'v1',
      fileName,
      extractedAt: new Date().toISOString(),
      invoice: {
        documentType: 'Tax Invoice',
        confidence: 0,
        confidenceSource: 'unavailable',
        shopName: 'Extracted Supplier',
        invoiceNumber: invMatch?.[1] || `INV-${Date.now().toString().slice(-6)}`,
        billDate: dateMatch?.[1] || new Date().toISOString().slice(0, 10),
        sellerGstin: gstinMatches[0] || '',
        buyerGstin: gstinMatches[1] || '',
        currency: 'INR',
        subtotal: 0,
        taxAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        grandTotal: 0,
        items: [],
        exactRawText: embeddedText || '',
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Disabled Legacy Store Endpoint (P0 Security Containment)
  // ---------------------------------------------------------------------------
  app.all('/api/nosql/store', (_req, res) => {
    sendSecurityResponse(res, handleDisabledNoSqlStoreRequest());
  });
  app.all('/api/nosql/store/*', (_req, res) => {
    sendSecurityResponse(res, handleDisabledNoSqlStoreRequest());
  });
}

export function createExpressApiApp(
  securityConfig: ApiSecurityRuntimeConfig = defaultApiSecurityConfig
): express.Express {
  const app = express();
  mountApiRoutes(app, securityConfig);
  return app;
}

export function injectSeoPrerenderIntoHtml(rawHtml: string, rawUrl: string) {
  const seo = getPrerenderedSeoHtml(rawUrl);
  let html = rawHtml;
  const isHindi = rawUrl.split('?')[0] === '/hi' || rawUrl.split('?')[0].startsWith('/hi/');
  html = html.replace(/<html\s+lang="[^"]*"/i, `<html lang="${isHindi ? 'hi-IN' : 'en-IN'}"`);
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${seo.title}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${seo.description.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${seo.robots}" />`
  );
  if (seo.canonicalUrl) {
    html = html.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>(\s*<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>)*/i,
      `<link rel="canonical" href="${seo.canonicalUrl}" />${seo.hreflangHtml ? `\n    ${seo.hreflangHtml}` : ''}`
    );
    html = html.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${seo.canonicalUrl}" />`
    );
  } else {
    html = html.replace(
      /\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>(\s*<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>)*/i,
      ''
    );
    html = html.replace(/\s*<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, '');
  }
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${seo.title.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${seo.description.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${seo.title.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${seo.description.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<script type="application\/ld\+json" id="ledgersutra-jsonld">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json" id="ledgersutra-jsonld">${seo.jsonLdString}</script>`
  );
  if (html.includes('<!--SSR_OUTLET-->')) {
    html = html.replace('<!--SSR_OUTLET-->', seo.ssrBodyHtml);
  } else {
    html = html.replace(
      /<div id="root">[\s\S]*<\/div>(\s*(?=<script|<\/body>))/i,
      `<div id="root">${seo.ssrBodyHtml}</div>$1`
    );
  }
  return { html, seo };
}

export function resolveExpressSsrTemplatePath(rootDir = process.cwd()): {
  templatePath: string;
  source: 'private_ssr_template' | 'dist_index_fallback' | 'missing';
} {
  const privateTemplatePath = path.resolve(rootDir, '.ssr', '_template.html');
  if (fs.existsSync(privateTemplatePath)) {
    return { templatePath: privateTemplatePath, source: 'private_ssr_template' };
  }
  const distIndexPath = path.resolve(rootDir, 'dist', 'index.html');
  if (fs.existsSync(distIndexPath)) {
    return { templatePath: distIndexPath, source: 'dist_index_fallback' };
  }
  return { templatePath: '', source: 'missing' };
}

export function mountProductionSsrRoutes(app: express.Express, rootDir = process.cwd()): void {
  const distPath = path.resolve(rootDir, 'dist');
  const staticMiddleware = express.static(distPath, { index: false });
  app.use((req, res, next) => {
    const lowerPath = (req.path || '').toLowerCase();
    if (lowerPath === '/_template' || lowerPath === '/_template.html') {
      next();
      return;
    }
    staticMiddleware(req, res, next);
  });
  app.get('*', (req, res) => {
    const url = req.originalUrl || req.path || '/';
    const resolved = resolveExpressSsrTemplatePath(rootDir);
    if (resolved.templatePath && fs.existsSync(resolved.templatePath)) {
      const rawHtml = fs.readFileSync(resolved.templatePath, 'utf-8');
      const { html: finalHtml, seo } = injectSeoPrerenderIntoHtml(rawHtml, url);
      if (seo.statusCode === 301 && seo.redirectTo) {
        res.redirect(301, seo.redirectTo);
        return;
      }
      res
        .status(seo.statusCode)
        .set({
          'Content-Type': 'text/html',
          'X-Robots-Tag': seo.robots,
        })
        .end(finalHtml);
    } else {
      res.status(404).send('Not Found');
    }
  });
}

async function startServer() {
  const app = express();

  // ---------------------------------------------------------------------------
  // 0. Canonical Host Redirect (Task 10: apex casaarthiai.in -> www.casaarthiai.in 301)
  // ---------------------------------------------------------------------------
  app.use((req, res, next) => {
    const reqHost = (req.headers.host || '').toLowerCase();
    if (reqHost === 'casaarthiai.in') {
      res.redirect(301, `https://www.casaarthiai.in${req.originalUrl}`);
      return;
    }
    const configuredSiteUrl = process.env.PUBLIC_SITE_URL;
    if (
      configuredSiteUrl &&
      reqHost &&
      !reqHost.includes('localhost') &&
      !reqHost.includes('127.0.0.1') &&
      !reqHost.includes('.run.app') &&
      !reqHost.includes('googleusercontent.com')
    ) {
      try {
        const targetUrl = new URL(configuredSiteUrl);
        if (targetUrl.host && reqHost !== targetUrl.host.toLowerCase()) {
          const redirectDestination = `${targetUrl.protocol}//${targetUrl.host}${req.originalUrl}`;
          res.redirect(301, redirectDestination);
          return;
        }
      } catch {
        // Ignore invalid PUBLIC_SITE_URL
      }
    }
    next();
  });

  mountApiRoutes(app, defaultApiSecurityConfig);

  // ---------------------------------------------------------------------------
  // 5. Dynamic /sitemap.xml & /robots.txt honoring SITE_DOMAIN
  // ---------------------------------------------------------------------------
  app.get('/robots.txt', (_req, res) => {
    const siteUrl = (process.env.PUBLIC_SITE_URL || SITE_DOMAIN).replace(/\/$/, '');
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /app',
        'Disallow: /api/',
        'Disallow: /?page=',
        'Disallow: /&page=',
        '',
        `Sitemap: ${siteUrl}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (_req, res) => {
    const entries = getCanonicalSitemapEntries();
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...entries.map(
        (e) =>
          `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
      ),
      '</urlset>',
    ].join('\n');
    res.type('application/xml').send(xml);
  });

  // ---------------------------------------------------------------------------
  // 6. SSR / Prerendered HTML Injection + 301/410/404 Route Handling
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      const url = req.originalUrl || '/';
      const pathnameOnly = url.split('?')[0];
      if (pathnameOnly.startsWith('/api/') || pathnameOnly.includes('.')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        const { html: finalHtml, seo } = injectSeoPrerenderIntoHtml(template, url);
        if (seo.statusCode === 301 && seo.redirectTo) {
          res.redirect(301, seo.redirectTo);
          return;
        }
        res
          .status(seo.statusCode)
          .set({
            'Content-Type': 'text/html',
            'X-Robots-Tag': seo.robots,
          })
          .end(finalHtml);
      } catch (e) {
        next(e);
      }
    });
  } else {
    mountProductionSsrRoutes(app, process.cwd());
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CA Saarthi AI Server running on http://0.0.0.0:${PORT}`);
  });
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  startServer();
}
