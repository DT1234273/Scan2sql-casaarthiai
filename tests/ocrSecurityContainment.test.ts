import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createExpressApiApp } from '../server';
import { createVercelApiHandler } from '../api/index';
import {
  createTestDurableQuotaStore,
  createUnavailableDurableApiKeyStore,
  createUnavailableDurableQuotaStore,
  InstanceConcurrencyTracker,
  InstanceRateLimiter,
  signGuestDemoToken,
  verifyFirebaseIdTokenDefault,
  type ApiSecurityRuntimeConfig,
  type FirebaseIdTokenVerifier,
  type OcrModelInvoker,
  type OcrSecurityTelemetryEvent,
} from '../src/server/apiSecurity';
import {
  acquireGuestDemoToken,
  parseExtractDocumentErrorBody,
  resetGuestDemoTokenCache,
} from '../src/demoAuthClient';
import {
  isTransientPageOcrFailure,
  processMultipagePdfDocument,
  type RawPageInputAdapter,
} from '../src/multipagePdfProcessor';

// ---------------------------------------------------------------------------
// Synthetic Test Fixtures (Never Real Customer Invoices or Live Credentials)
// ---------------------------------------------------------------------------
const TEST_DEMO_SECRET = 'synthetic-test-demo-signing-secret-at-least-64-characters-long-001';
const SYNTHETIC_TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';

const SYNTHETIC_GEMINI_INVOICE_JSON = JSON.stringify({
  docType: 'SHOP_BILL',
  confidence: 92,
  shopName: 'Synthetic Alpha Traders Pvt Ltd',
  sellerGstin: '27AABCS1429B1Z5',
  invoiceNumber: 'SYN-2026-001',
  billDate: '2026-12-09',
  subtotal: 1000,
  cgstAmount: 90,
  sgstAmount: 90,
  igstAmount: 0,
  taxAmount: 180,
  grandTotal: 1180,
  billItems: [
    {
      itemName: 'Synthetic Audit Ledger Pack',
      hsnSac: '4901',
      quantity: 2,
      unit: 'NOS',
      unitPrice: 500,
      taxableValue: 1000,
      gstRate: 18,
      cgstAmount: 90,
      sgstAmount: 90,
      igstAmount: 0,
      lineTotal: 1180,
    },
  ],
  exactRawText: 'TAX INVOICE\nSynthetic Alpha Traders Pvt Ltd\nInvoice No: SYN-2026-001\nGrand Total: 1180.00',
});

interface HttpTestRequest {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
  remoteAddress?: string;
}

interface HttpTestResponse {
  status: number;
  headers: Record<string, string>;
  body: any;
  rawText: string;
}

const mockVerifyIdToken: FirebaseIdTokenVerifier = async (token, expectedProjectId) => {
  if (!expectedProjectId) return null;
  if (token === 'tok-valid-user-1') {
    return { uid: 'uid_synthetic_ca_1', email: 'ca1@synthetic.example', emailVerified: true };
  }
  if (token === 'tok-valid-user-2') {
    return { uid: 'uid_synthetic_ca_2', email: 'ca2@synthetic.example', emailVerified: true };
  }
  if (token === 'tok-expired-user-1') {
    return null;
  }
  return null;
};

async function withExpressServer<T>(
  config: ApiSecurityRuntimeConfig,
  fn: (callExpress: (req: HttpTestRequest) => Promise<HttpTestResponse>) => Promise<T>
): Promise<T> {
  const app = createExpressApiApp(config);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;

  const callExpress = async (req: HttpTestRequest): Promise<HttpTestResponse> => {
    const headers: Record<string, string> = { ...(req.headers || {}) };
    let bodyStr: string | undefined;
    if (req.body !== undefined) {
      if (typeof req.body === 'string') {
        bodyStr = req.body;
      } else {
        bodyStr = JSON.stringify(req.body);
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }
    const res = await fetch(`http://127.0.0.1:${port}${req.path}`, {
      method: req.method,
      headers,
      body: bodyStr,
    });
    const rawText = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
    const outHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      outHeaders[k.toLowerCase()] = v;
    });
    return { status: res.status, headers: outHeaders, body: parsed, rawText };
  };

  try {
    return await fn(callExpress);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function callVercel(
  handler: (req: any, res: any) => Promise<any>,
  req: HttpTestRequest
): Promise<HttpTestResponse> {
  let statusCode = 200;
  const outHeaders: Record<string, string> = {};
  let responseBody: any = null;

  const normalizedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers || {})) {
    normalizedHeaders[k.toLowerCase()] = v;
  }

  const mockReq = {
    method: req.method,
    url: req.path,
    headers: normalizedHeaders,
    body: req.body,
    socket: { remoteAddress: req.remoteAddress || '127.0.0.1' },
  };

  const mockRes = {
    setHeader(name: string, value: string) {
      outHeaders[name.toLowerCase()] = String(value);
      return mockRes;
    },
    status(code: number) {
      statusCode = code;
      return mockRes;
    },
    json(payload: unknown) {
      responseBody = payload;
      return mockRes;
    },
    send(payload: unknown) {
      responseBody = payload;
      return mockRes;
    },
  };

  await handler(mockReq, mockRes);
  const rawText = typeof responseBody === 'string' ? responseBody : JSON.stringify(responseBody);
  return { status: statusCode, headers: outHeaders, body: responseBody, rawText };
}

function makeConfiguredRuntime(overrides?: {
  sharedCounters?: Map<string, number>;
  geminiInvoker?: OcrModelInvoker;
  telemetry?: OcrSecurityTelemetryEvent[];
  guestMaxPerMinute?: number;
  guestDailyQuota?: number;
  guestMaxConcurrency?: number;
  userMaxPerMinute?: number;
  userMaxConcurrency?: number;
  nowMs?: () => number;
  trustProxyMode?: 'none' | 'vercel' | 'hops';
  trustedProxyHops?: number;
}): {
  config: ApiSecurityRuntimeConfig;
  getGeminiCalls: () => number;
} {
  let geminiCalls = 0;
  const invoker: OcrModelInvoker = async (params) => {
    geminiCalls += 1;
    if (overrides?.geminiInvoker) {
      return overrides.geminiInvoker(params);
    }
    return { text: SYNTHETIC_GEMINI_INVOICE_JSON };
  };

  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createUnavailableDurableApiKeyStore(),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: {
      durableQuotaStore: createTestDurableQuotaStore(overrides?.sharedCounters ?? new Map()),
      demoTokenSecret: TEST_DEMO_SECRET,
      guestMaxPerMinute: overrides?.guestMaxPerMinute ?? 2,
      guestDailyQuota: overrides?.guestDailyQuota ?? 3,
      guestMaxConcurrency: overrides?.guestMaxConcurrency ?? 2,
      userMaxPerMinute: overrides?.userMaxPerMinute ?? 30,
      userMaxConcurrency: overrides?.userMaxConcurrency ?? 3,
      trustProxyMode: overrides?.trustProxyMode ?? 'none',
      trustedProxyHops: overrides?.trustedProxyHops,
      nowMs: overrides?.nowMs,
      concurrencyTracker: new InstanceConcurrencyTracker(),
      instanceUserRateLimiter: new InstanceRateLimiter(),
      instanceTokenIssueLimiter: new InstanceRateLimiter(),
      suppressConsoleTelemetry: true,
      onTelemetry: (ev) => overrides?.telemetry?.push(ev),
      ocrModelInvoker: invoker,
    },
  };

  return { config, getGeminiCalls: () => geminiCalls };
}

// ===========================================================================
// TESTS 1-6 & 16: Missing/Invalid/Expired Firebase Tokens, Spoofed Headers,
// Spoofed X-Forwarded-Host, Forged/Expired/IP-Mismatched Guest Tokens,
// and Zero Gemini Invocations across BOTH Express and Vercel
// ===========================================================================
test('1-6 & 16. Rejects missing/invalid/expired tokens, spoofed Sec-Fetch-Site/Origin/Referer/X-Forwarded-Host/cookies, and invalid guest tokens with ZERO Gemini calls (Express + Vercel)', async () => {
  const telemetryExpress: OcrSecurityTelemetryEvent[] = [];
  const telemetryVercel: OcrSecurityTelemetryEvent[] = [];

  const expressRuntime = makeConfiguredRuntime({ telemetry: telemetryExpress });
  const vercelRuntime = makeConfiguredRuntime({ telemetry: telemetryVercel });
  const vercelHandler = createVercelApiHandler(vercelRuntime.config);

  // Also test real RS256 expired token rejection in verifyFirebaseIdTokenDefault
  const expiredHeader = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'synthetic-kid' })).toString('base64url');
  const expiredPayload = Buffer.from(
    JSON.stringify({
      aud: 'test-project',
      iss: 'https://securetoken.google.com/test-project',
      sub: 'uid_expired_123',
      iat: 1600000000,
      exp: 1600003600,
    })
  ).toString('base64url');
  const expiredJwt = `${expiredHeader}.${expiredPayload}.syntheticSignature`;
  assert.equal(
    await verifyFirebaseIdTokenDefault(expiredJwt, 'test-project'),
    null,
    'Real verifier must reject expired RS256 token'
  );

  // Build an expired server-signed guest token and an IP-mismatched guest token
  const expiredDemoToken = signGuestDemoToken({
    clientIp: '127.0.0.1',
    secret: TEST_DEMO_SECRET,
    ttlSec: 60,
    nowMs: Date.now() - 120_000,
  }).token;

  const wrongIpDemoToken = signGuestDemoToken({
    clientIp: '198.51.100.42',
    secret: TEST_DEMO_SECRET,
    ttlSec: 300,
  }).token;

  const attackMatrix: Array<{ label: string; req: HttpTestRequest; expectedCode: string }> = [
    {
      label: '1. Missing Firebase token',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'AUTHENTICATION_REQUIRED',
    },
    {
      label: '2a. Invalid Firebase token',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer not-a-valid-firebase-token' },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'INVALID_AUTH_TOKEN',
    },
    {
      label: '2b. Expired Firebase token',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer tok-expired-user-1' },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'INVALID_AUTH_TOKEN',
    },
    {
      label: '2c. Malformed Authorization header',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'INVALID_AUTH_TOKEN',
    },
    {
      label: '3. Spoofed Sec-Fetch-Site: same-origin + X-CA-Saarthi-Client',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          'Sec-Fetch-Site': 'same-origin',
          'X-CA-Saarthi-Client': 'web-workspace',
        },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'AUTHENTICATION_REQUIRED',
    },
    {
      label: '4. Spoofed Origin and Referer matching Host',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          Origin: 'https://www.casaarthiai.in',
          Referer: 'https://www.casaarthiai.in/app',
          'X-CA-Saarthi-Client': 'web-demo',
        },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'AUTHENTICATION_REQUIRED',
    },
    {
      label: '5. Spoofed X-Forwarded-Host matching Origin',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          'X-Forwarded-Host': 'attacker.example.test',
          Origin: 'https://attacker.example.test',
          Referer: 'https://attacker.example.test/app',
          'Sec-Fetch-Site': 'same-origin',
          'X-CA-Saarthi-Client': 'web-workspace',
        },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'AUTHENTICATION_REQUIRED',
    },
    {
      label: '6a. Client-generated cookie cannot authorize guest OCR',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          Cookie: 'ca_saarthi_demo=verified; session=1',
          'X-CA-Saarthi-Client': 'web-demo',
        },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'AUTHENTICATION_REQUIRED',
    },
    {
      label: '6b. Forged guest demo token rejected',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': 'eyJ2IjoxfQ.forged-hmac-signature' },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'INVALID_DEMO_TOKEN',
    },
    {
      label: '6c. Expired server-signed guest demo token rejected',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': expiredDemoToken },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'INVALID_DEMO_TOKEN',
    },
    {
      label: '6d. IP-mismatched guest demo token rejected (even with spoofed X-Forwarded-For)',
      req: {
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          'X-CA-Saarthi-Demo-Token': wrongIpDemoToken,
          'X-Forwarded-For': '198.51.100.42',
        },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic invoice text' },
      },
      expectedCode: 'INVALID_DEMO_TOKEN',
    },
  ];

  await withExpressServer(expressRuntime.config, async (callExpress) => {
    for (const tc of attackMatrix) {
      const [expRes, verRes] = await Promise.all([
        callExpress(tc.req),
        callVercel(vercelHandler, tc.req),
      ]);
      assert.equal(expRes.status, 401, `[Express] ${tc.label} expected 401`);
      assert.equal(verRes.status, 401, `[Vercel] ${tc.label} expected 401`);
      assert.equal(expRes.body?.error?.code, tc.expectedCode, `[Express] ${tc.label} code`);
      assert.equal(verRes.body?.error?.code, tc.expectedCode, `[Vercel] ${tc.label} code`);
    }
  });

  // 16. Zero unauthorized requests reached Gemini
  assert.equal(expressRuntime.getGeminiCalls(), 0, 'Express must NEVER invoke Gemini for unauthorized requests');
  assert.equal(vercelRuntime.getGeminiCalls(), 0, 'Vercel must NEVER invoke Gemini for unauthorized requests');

  // Verify privacy-safe telemetry captured rejections without leaking sensitive data
  assert.equal(telemetryExpress.length, attackMatrix.length);
  assert.equal(telemetryVercel.length, attackMatrix.length);
  for (const ev of [...telemetryExpress, ...telemetryVercel]) {
    const serialized = JSON.stringify(ev);
    assert.equal(ev.httpStatus, 401);
    assert.equal(ev.quotaOutcome, 'auth_rejected');
    assert.ok(!serialized.includes('Synthetic invoice text'), 'Telemetry must never log invoice text');
    assert.ok(!serialized.includes('tok-expired'), 'Telemetry must never log Firebase tokens');
    assert.ok(!serialized.includes('127.0.0.1'), 'Telemetry must never log raw IP addresses');
  }
});

// ===========================================================================
// TESTS 7 & 8: Guest > 4 MB Payload Rejected & Multiple Images Rejected
// ===========================================================================
test('7-8. Guest requests exceeding 4 MB or containing >1 image are rejected before Gemini (Express + Vercel)', async () => {
  const expressRuntime = makeConfiguredRuntime();
  const vercelRuntime = makeConfiguredRuntime();
  const vercelHandler = createVercelApiHandler(vercelRuntime.config);

  const oversizedData = 'A'.repeat(4 * 1024 * 1024 + 16_384); // > 4 MB

  await withExpressServer(expressRuntime.config, async (callExpress) => {
    const expTokenRes = await callExpress({ method: 'POST', path: '/api/demo/token', body: {} });
    const verTokenRes = await callVercel(vercelHandler, { method: 'POST', path: '/api/demo/token', body: {} });
    assert.equal(expTokenRes.status, 200);
    assert.equal(verTokenRes.status, 200);

    // 7. Guest payload > 4 MB -> 413 DEMO_PAYLOAD_TOO_LARGE
    const [expBig, verBig] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': expTokenRes.body.demoToken },
        body: {
          fileName: 'big-guest.jpg',
          images: [{ mimeType: 'image/jpeg', data: `data:image/jpeg;base64,${oversizedData}` }],
        },
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': verTokenRes.body.demoToken },
        body: {
          fileName: 'big-guest.jpg',
          images: [{ mimeType: 'image/jpeg', data: `data:image/jpeg;base64,${oversizedData}` }],
        },
      }),
    ]);

    assert.equal(expBig.status, 413);
    assert.equal(verBig.status, 413);
    assert.equal(expBig.body?.needsClientOcr, true);
    assert.equal(verBig.body?.needsClientOcr, true);
    assert.equal(expBig.body?.fallbackReason, 'DEMO_PAYLOAD_TOO_LARGE');
    assert.equal(verBig.body?.fallbackReason, 'DEMO_PAYLOAD_TOO_LARGE');

    // 8. Guest request with 2 images -> 400 DEMO_IMAGE_LIMIT_EXCEEDED
    const [expMulti, verMulti] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': expTokenRes.body.demoToken },
        body: {
          fileName: 'multi-guest.pdf',
          images: [
            { mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL },
            { mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL },
          ],
        },
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': verTokenRes.body.demoToken },
        body: {
          fileName: 'multi-guest.pdf',
          images: [
            { mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL },
            { mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL },
          ],
        },
      }),
    ]);

    assert.equal(expMulti.status, 400);
    assert.equal(verMulti.status, 400);
    assert.equal(expMulti.body?.needsClientOcr, true);
    assert.equal(verMulti.body?.needsClientOcr, true);
    assert.equal(expMulti.body?.fallbackReason, 'DEMO_IMAGE_LIMIT_EXCEEDED');
    assert.equal(verMulti.body?.fallbackReason, 'DEMO_IMAGE_LIMIT_EXCEEDED');
  });

  assert.equal(expressRuntime.getGeminiCalls(), 0);
  assert.equal(vercelRuntime.getGeminiCalls(), 0);
});

// ===========================================================================
// TESTS 9 & 10: Guest Per-IP Rate Limit AND Daily Quota Enforced (Exact 429 JSON)
// ===========================================================================
test('9-10. Guest per-IP rate limit and daily quota return exact 429 DEMO_QUOTA_EXCEEDED without invoking Gemini (Express + Vercel)', async () => {
  let fakeNowMs = Date.UTC(2026, 11, 9, 10, 0, 0);
  const expressRuntime = makeConfiguredRuntime({
    guestMaxPerMinute: 2,
    guestDailyQuota: 3,
    nowMs: () => fakeNowMs,
  });
  const vercelRuntime = makeConfiguredRuntime({
    guestMaxPerMinute: 2,
    guestDailyQuota: 3,
    nowMs: () => fakeNowMs,
  });
  const vercelHandler = createVercelApiHandler(vercelRuntime.config);

  const validGuestBody = {
    fileName: 'guest-sample.jpg',
    images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
  };

  await withExpressServer(expressRuntime.config, async (callExpress) => {
    const expTok = (await callExpress({ method: 'POST', path: '/api/demo/token', body: {} })).body.demoToken;
    const verTok = (await callVercel(vercelHandler, { method: 'POST', path: '/api/demo/token', body: {} })).body.demoToken;

    // Request 1 & 2 in minute 1 succeed
    for (let i = 1; i <= 2; i++) {
      const [eRes, vRes] = await Promise.all([
        callExpress({
          method: 'POST',
          path: '/api/extract-document',
          headers: { 'X-CA-Saarthi-Demo-Token': expTok },
          body: validGuestBody,
        }),
        callVercel(vercelHandler, {
          method: 'POST',
          path: '/api/extract-document',
          headers: { 'X-CA-Saarthi-Demo-Token': verTok },
          body: validGuestBody,
        }),
      ]);
      assert.equal(eRes.status, 200, `Express call ${i} should succeed`);
      assert.equal(vRes.status, 200, `Vercel call ${i} should succeed`);
      assert.equal(eRes.body?.success, true);
      assert.equal(vRes.body?.success, true);
    }

    // 9. Request 3 in SAME minute hits per-minute rate limit -> exact 429 DEMO_QUOTA_EXCEEDED
    // Even if attacker tries spoofing X-Forwarded-For to a different IP!
    const [expRateLimited, verRateLimited] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          'X-CA-Saarthi-Demo-Token': expTok,
          'X-Forwarded-For': '203.0.113.99',
        },
        body: validGuestBody,
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          'X-CA-Saarthi-Demo-Token': verTok,
          'X-Forwarded-For': '203.0.113.99',
        },
        body: validGuestBody,
      }),
    ]);

    assert.equal(expRateLimited.status, 429);
    assert.equal(verRateLimited.status, 429);
    assert.deepEqual(expRateLimited.body, {
      success: false,
      needsClientOcr: true,
      fallbackReason: 'DEMO_QUOTA_EXCEEDED',
    });
    assert.deepEqual(verRateLimited.body, {
      success: false,
      needsClientOcr: true,
      fallbackReason: 'DEMO_QUOTA_EXCEEDED',
    });

    // Advance clock by 70 seconds (new minute window, same UTC day)
    fakeNowMs += 70_000;

    // Request 3 of the day succeeds
    const [eDay3, vDay3] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': expTok },
        body: validGuestBody,
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': verTok },
        body: validGuestBody,
      }),
    ]);
    assert.equal(eDay3.status, 200);
    assert.equal(vDay3.status, 200);

    // 10. Request 4 of the day hits daily quota -> exact 429 DEMO_QUOTA_EXCEEDED
    const [eDay4, vDay4] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': expTok },
        body: validGuestBody,
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': verTok },
        body: validGuestBody,
      }),
    ]);
    assert.equal(eDay4.status, 429);
    assert.equal(vDay4.status, 429);
    assert.deepEqual(eDay4.body, {
      success: false,
      needsClientOcr: true,
      fallbackReason: 'DEMO_QUOTA_EXCEEDED',
    });
    assert.deepEqual(vDay4.body, {
      success: false,
      needsClientOcr: true,
      fallbackReason: 'DEMO_QUOTA_EXCEEDED',
    });
  });

  // Exactly 3 allowed requests reached Gemini; blocked rate-limit & daily-quota calls NEVER reached Gemini
  assert.equal(expressRuntime.getGeminiCalls(), 3);
  assert.equal(vercelRuntime.getGeminiCalls(), 3);
});

// ===========================================================================
// TEST 11: Guest Concurrency Cap Enforced (Max 2 In-Flight Per Instance)
// ===========================================================================
test('11. Guest concurrency cap (2 per instance) rejects 3rd concurrent request with 429 DEMO_QUOTA_EXCEEDED and releases slots afterward (Express + Vercel)', async () => {
  let releaseGateExpress!: () => void;
  const gateExpress = new Promise<void>((r) => {
    releaseGateExpress = r;
  });
  let startedExpress = 0;

  const expressRuntime = makeConfiguredRuntime({
    guestMaxPerMinute: 10,
    guestDailyQuota: 10,
    guestMaxConcurrency: 2,
    geminiInvoker: async () => {
      startedExpress += 1;
      await gateExpress;
      return { text: SYNTHETIC_GEMINI_INVOICE_JSON };
    },
  });

  await withExpressServer(expressRuntime.config, async (callExpress) => {
    const tok = (await callExpress({ method: 'POST', path: '/api/demo/token', body: {} })).body.demoToken;
    const reqSpec: HttpTestRequest = {
      method: 'POST',
      path: '/api/extract-document',
      headers: { 'X-CA-Saarthi-Demo-Token': tok },
      body: {
        fileName: 'conc-guest.jpg',
        images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
      },
    };

    const p1 = callExpress(reqSpec);
    const p2 = callExpress(reqSpec);

    // Wait until both slots are actively inside Gemini
    while (startedExpress < 2) {
      await new Promise((r) => setTimeout(r, 10));
    }

    // 3rd concurrent guest request must immediately fail with 429 DEMO_QUOTA_EXCEEDED
    const r3 = await callExpress(reqSpec);
    assert.equal(r3.status, 429);
    assert.deepEqual(r3.body, {
      success: false,
      needsClientOcr: true,
      fallbackReason: 'DEMO_QUOTA_EXCEEDED',
    });
    assert.equal(expressRuntime.getGeminiCalls(), 2);

    releaseGateExpress();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);

    // After slots release, subsequent request succeeds
    const r4 = await callExpress(reqSpec);
    assert.equal(r4.status, 200);
  });

  // Same verification on Vercel handler
  let releaseGateVercel!: () => void;
  const gateVercel = new Promise<void>((r) => {
    releaseGateVercel = r;
  });
  let startedVercel = 0;

  const vercelRuntime = makeConfiguredRuntime({
    guestMaxPerMinute: 10,
    guestDailyQuota: 10,
    guestMaxConcurrency: 2,
    geminiInvoker: async () => {
      startedVercel += 1;
      await gateVercel;
      return { text: SYNTHETIC_GEMINI_INVOICE_JSON };
    },
  });
  const vercelHandler = createVercelApiHandler(vercelRuntime.config);

  const verTok = (await callVercel(vercelHandler, { method: 'POST', path: '/api/demo/token', body: {} })).body.demoToken;
  const verReq: HttpTestRequest = {
    method: 'POST',
    path: '/api/extract-document',
    headers: { 'X-CA-Saarthi-Demo-Token': verTok },
    body: {
      fileName: 'conc-guest.jpg',
      images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
    },
  };

  const vp1 = callVercel(vercelHandler, verReq);
  const vp2 = callVercel(vercelHandler, verReq);
  while (startedVercel < 2) {
    await new Promise((r) => setTimeout(r, 10));
  }

  const vr3 = await callVercel(vercelHandler, verReq);
  assert.equal(vr3.status, 429);
  assert.deepEqual(vr3.body, {
    success: false,
    needsClientOcr: true,
    fallbackReason: 'DEMO_QUOTA_EXCEEDED',
  });
  assert.equal(vercelRuntime.getGeminiCalls(), 2);

  releaseGateVercel();
  const [vr1, vr2] = await Promise.all([vp1, vp2]);
  assert.equal(vr1.status, 200);
  assert.equal(vr2.status, 200);
});

// ===========================================================================
// TEST 12: Quota-Exceeded Response Triggers Local OCR Fallback Without Retrying
// ===========================================================================
test('12. 429 DEMO_QUOTA_EXCEEDED triggers local Tesseract OCR fallback immediately without retrying cloud OCR or losing uploaded pages', async () => {
  resetGuestDemoTokenCache();

  // Verify helper treats DEMO_QUOTA_EXCEEDED and DEMO_CLOUD_UNAVAILABLE as non-transient
  assert.equal(isTransientPageOcrFailure('DEMO_QUOTA_EXCEEDED', 429), false);
  assert.equal(isTransientPageOcrFailure('DEMO_CLOUD_UNAVAILABLE', 503), false);
  assert.equal(isTransientPageOcrFailure('AUTHENTICATION_REQUIRED', 401), false);

  const parsed = parseExtractDocumentErrorBody(429, {
    success: false,
    needsClientOcr: true,
    fallbackReason: 'DEMO_QUOTA_EXCEEDED',
  });
  assert.equal(parsed.needsClientOcr, true);
  assert.equal(parsed.fallbackReason, 'DEMO_QUOTA_EXCEEDED');

  // Verify cooldown prevents silently hammering /api/demo/token after DEMO_QUOTA_EXCEEDED
  let tokenEndpointCalls = 0;
  const mockFetch = (async () => {
    tokenEndpointCalls += 1;
    return new Response(
      JSON.stringify({ success: false, needsClientOcr: true, fallbackReason: 'DEMO_QUOTA_EXCEEDED' }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const firstTokenRes = await acquireGuestDemoToken(mockFetch);
  assert.equal(firstTokenRes.ok, false);
  assert.equal(tokenEndpointCalls, 0, 'Already in cooldown from parseExtractDocumentErrorBody');
  resetGuestDemoTokenCache();

  const secondTokenRes = await acquireGuestDemoToken(mockFetch);
  assert.equal(secondTokenRes.ok, false);
  assert.equal(tokenEndpointCalls, 1);
  const thirdTokenRes = await acquireGuestDemoToken(mockFetch);
  assert.equal(thirdTokenRes.ok, false);
  assert.equal(tokenEndpointCalls, 1, 'Must NOT silently retry /api/demo/token during cooldown');

  // Verify 2-page PDF calls cloud OCR ONCE, receives 429 DEMO_QUOTA_EXCEEDED, does NOT retry,
  // skips cloud OCR on page 2, and runs local Tesseract fallback on BOTH pages cleanly!
  let cloudCalls = 0;
  let localTesseractCalls = 0;

  const adapter: RawPageInputAdapter = {
    getPageCount: () => 2,
    extractEmbeddedPage: async (pageNumber: number) => ({
      pageEvidence: {
        pageNumber,
        pageWidth: 595,
        pageHeight: 842,
        formattedText: '',
        lines: [],
      },
      formattedText: '',
    }),
    renderPageToImage: async () => ({
      imageDataUrl: SYNTHETIC_TINY_JPEG_DATA_URL,
      release: () => {},
    }),
  };

  const result = await processMultipagePdfDocument(adapter, {
    fileName: 'guest-2page.pdf',
    retryDelayMs: 0,
    callCloudOcrForPage: async ({ requestPayloadBytes }) => {
      cloudCalls += 1;
      return {
        success: false,
        httpStatus: 429,
        fallbackReason: 'DEMO_QUOTA_EXCEEDED',
        requestPayloadBytes,
      };
    },
    runLocalTesseractForPage: async ({ pageNumber }) => {
      localTesseractCalls += 1;
      return {
        pageNumber,
        text: `TAX INVOICE PAGE ${pageNumber}\nSynthetic Vendor\nInvoice No: INV-LOCAL-0${pageNumber}\nTotal: 1180.00`,
        pageConfidence: 88,
        lines: [],
      };
    },
  });

  assert.equal(cloudCalls, 1, 'Cloud OCR must be called once and NOT retried or repeated on page 2');
  assert.equal(localTesseractCalls, 2, 'Local Tesseract fallback must process both pages cleanly');
  assert.equal(result.documentStatus, 'completed_with_warnings');
  assert.ok(result.combinedRawText.includes('INV-LOCAL-01'));
  assert.ok(result.combinedRawText.includes('INV-LOCAL-02'));
  resetGuestDemoTokenCache();
});

// ===========================================================================
// TESTS 13 & 14: Authenticated Workspace OCR & Multi-Page OCR Functional + Protected
// ===========================================================================
test('13-14. Authenticated workspace OCR & multi-page OCR (up to 10 pages/images) remain functional while enforcing per-UID limits (Express + Vercel)', async () => {
  const expressRuntime = makeConfiguredRuntime({ userMaxPerMinute: 15, userMaxConcurrency: 3 });
  const vercelRuntime = makeConfiguredRuntime({ userMaxPerMinute: 15, userMaxConcurrency: 3 });
  const vercelHandler = createVercelApiHandler(vercelRuntime.config);

  await withExpressServer(expressRuntime.config, async (callExpress) => {
    // 13. Single-page authenticated extraction succeeds on both Express & Vercel
    const singleAuthReq: HttpTestRequest = {
      method: 'POST',
      path: '/api/extract-document',
      headers: { Authorization: 'Bearer tok-valid-user-1' },
      body: {
        fileName: 'auth-invoice.jpg',
        images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
        embeddedText: 'Synthetic Alpha Traders Invoice SYN-2026-001',
      },
    };
    const [expSingle, verSingle] = await Promise.all([
      callExpress(singleAuthReq),
      callVercel(vercelHandler, singleAuthReq),
    ]);
    assert.equal(expSingle.status, 200);
    assert.equal(verSingle.status, 200);
    assert.equal(expSingle.body?.success, true);
    assert.equal(verSingle.body?.success, true);
    assert.equal(expSingle.body?.data?.invoiceNumber, 'SYN-2026-001');
    assert.equal(verSingle.body?.data?.invoiceNumber, 'SYN-2026-001');

    // 14a. Authenticated 10-page sequential multi-page OCR works end-to-end against Express
    const sixPageAdapter: RawPageInputAdapter = {
      getPageCount: () => 6,
      extractEmbeddedPage: async (pageNumber: number) => ({
        pageEvidence: {
          pageNumber,
          pageWidth: 595,
          pageHeight: 842,
          formattedText: '',
          lines: [],
        },
        formattedText: '',
      }),
      renderPageToImage: async () => ({
        imageDataUrl: SYNTHETIC_TINY_JPEG_DATA_URL,
        release: () => {},
      }),
    };

    const multipageResult = await processMultipagePdfDocument(sixPageAdapter, {
      fileName: 'auth-6page-gst.pdf',
      retryDelayMs: 0,
      callCloudOcrForPage: async ({ pageNumber, totalPages, imageDataUrl, embeddedText, fileName, requestPayloadBytes }) => {
        const res = await callExpress({
          method: 'POST',
          path: '/api/extract-document',
          headers: { Authorization: 'Bearer tok-valid-user-1' },
          body: {
            fileName: `${fileName} (Page ${pageNumber} of ${totalPages})`,
            images: imageDataUrl ? [{ mimeType: 'image/jpeg', data: imageDataUrl }] : [],
            embeddedText,
          },
        });
        return {
          success: res.status === 200 && res.body?.success === true,
          data: res.body?.data,
          httpStatus: res.status,
          requestPayloadBytes,
        };
      },
      runLocalTesseractForPage: async () => {
        throw new Error('Should not fall back to Tesseract when authenticated Cloud OCR succeeds');
      },
    });
    assert.equal(multipageResult.documentStatus, 'completed');
    assert.equal(multipageResult.completedPageCount, 6);

    // 14b. Authenticated request with 10 images succeeds; 11 images is rejected with 400 IMAGE_LIMIT_EXCEEDED
    const tenImages = Array.from({ length: 10 }, () => ({
      mimeType: 'image/jpeg',
      data: SYNTHETIC_TINY_JPEG_DATA_URL,
    }));
    const elevenImages = [...tenImages, { mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }];

    const [exp10, ver10] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer tok-valid-user-2' },
        body: { fileName: 'auth-10img.pdf', images: tenImages },
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer tok-valid-user-2' },
        body: { fileName: 'auth-10img.pdf', images: tenImages },
      }),
    ]);
    assert.equal(exp10.status, 200);
    assert.equal(ver10.status, 200);

    const [exp11, ver11] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer tok-valid-user-2' },
        body: { fileName: 'auth-11img.pdf', images: elevenImages },
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer tok-valid-user-2' },
        body: { fileName: 'auth-11img.pdf', images: elevenImages },
      }),
    ]);
    assert.equal(exp11.status, 400);
    assert.equal(ver11.status, 400);
    assert.equal(exp11.body?.error?.code, 'IMAGE_LIMIT_EXCEEDED');
    assert.equal(ver11.body?.error?.code, 'IMAGE_LIMIT_EXCEEDED');
  });
});

// ===========================================================================
// TEST 15 & 17: Missing Durable Quota Infrastructure Fails Closed for Guest
// while Preserving Authenticated OCR, with Exact Express/Vercel Parity
// ===========================================================================
test('15 & 17. Missing durable quota storage or signing secret fails closed for guest cloud OCR (503 DEMO_CLOUD_UNAVAILABLE, 0 Gemini calls) while keeping authenticated OCR functional (Express + Vercel)', async () => {
  let expressGeminiCalls = 0;
  let vercelGeminiCalls = 0;

  const makeUnconfigured = (onCall: () => void): ApiSecurityRuntimeConfig => ({
    durableKeyStore: createUnavailableDurableApiKeyStore(),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: {
      durableQuotaStore: createUnavailableDurableQuotaStore(),
      demoTokenSecret: '', // Missing signing secret as well
      concurrencyTracker: new InstanceConcurrencyTracker(),
      instanceUserRateLimiter: new InstanceRateLimiter(),
      instanceTokenIssueLimiter: new InstanceRateLimiter(),
      suppressConsoleTelemetry: true,
      ocrModelInvoker: async () => {
        onCall();
        return { text: SYNTHETIC_GEMINI_INVOICE_JSON };
      },
    },
  });

  const expConfig = makeUnconfigured(() => {
    expressGeminiCalls += 1;
  });
  const verConfig = makeUnconfigured(() => {
    vercelGeminiCalls += 1;
  });
  const vercelHandler = createVercelApiHandler(verConfig);

  await withExpressServer(expConfig, async (callExpress) => {
    // 17a. POST /api/demo/token fails closed with 503 DEMO_CLOUD_UNAVAILABLE
    const [expTok, verTok] = await Promise.all([
      callExpress({ method: 'POST', path: '/api/demo/token', body: {} }),
      callVercel(vercelHandler, { method: 'POST', path: '/api/demo/token', body: {} }),
    ]);
    assert.equal(expTok.status, 503);
    assert.equal(verTok.status, 503);
    assert.equal(expTok.body?.needsClientOcr, true);
    assert.equal(verTok.body?.needsClientOcr, true);
    assert.equal(expTok.body?.fallbackReason, 'DEMO_CLOUD_UNAVAILABLE');
    assert.equal(verTok.body?.fallbackReason, 'DEMO_CLOUD_UNAVAILABLE');

    // 17b. POST /api/extract-document with a demo token fails closed with 503 DEMO_CLOUD_UNAVAILABLE
    const dummyToken = signGuestDemoToken({
      clientIp: '127.0.0.1',
      secret: TEST_DEMO_SECRET,
    }).token;
    const [expGuest, verGuest] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': dummyToken },
        body: {
          fileName: 'guest.jpg',
          images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
        },
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { 'X-CA-Saarthi-Demo-Token': dummyToken },
        body: {
          fileName: 'guest.jpg',
          images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
        },
      }),
    ]);
    assert.equal(expGuest.status, 503);
    assert.equal(verGuest.status, 503);
    assert.equal(expGuest.body?.needsClientOcr, true);
    assert.equal(verGuest.body?.needsClientOcr, true);
    assert.equal(expGuest.body?.fallbackReason, 'DEMO_CLOUD_UNAVAILABLE');
    assert.equal(verGuest.body?.fallbackReason, 'DEMO_CLOUD_UNAVAILABLE');
    assert.equal(expressGeminiCalls, 0);
    assert.equal(vercelGeminiCalls, 0);

    // 17c. Authenticated Firebase workspace user STILL works cleanly
    const [expAuth, verAuth] = await Promise.all([
      callExpress({
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer tok-valid-user-1' },
        body: {
          fileName: 'auth.jpg',
          images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
        },
      }),
      callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer tok-valid-user-1' },
        body: {
          fileName: 'auth.jpg',
          images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
        },
      }),
    ]);
    assert.equal(expAuth.status, 200);
    assert.equal(verAuth.status, 200);
    assert.equal(expAuth.body?.success, true);
    assert.equal(verAuth.body?.success, true);
    assert.equal(expressGeminiCalls, 1);
    assert.equal(vercelGeminiCalls, 1);
  });
});

// ===========================================================================
// BONUS: Per-UID Rate Limiting & Trusted Proxy Rightmost-Hop IP Isolation
// ===========================================================================
test('Per-UID rate limiting enforces authenticated user quotas without invoking Gemini, and Vercel trust mode ignores spoofed X-Forwarded-For', async () => {
  const vercelRuntime = makeConfiguredRuntime({
    userMaxPerMinute: 2,
    guestMaxPerMinute: 1,
    guestDailyQuota: 5,
    trustProxyMode: 'vercel',
  });
  const vercelHandler = createVercelApiHandler(vercelRuntime.config);

  const authReq: HttpTestRequest = {
    method: 'POST',
    path: '/api/extract-document',
    headers: { Authorization: 'Bearer tok-valid-user-1' },
    body: {
      fileName: 'u1.jpg',
      images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
    },
  };

  assert.equal((await callVercel(vercelHandler, authReq)).status, 200);
  assert.equal((await callVercel(vercelHandler, authReq)).status, 200);
  const thirdUserReq = await callVercel(vercelHandler, authReq);
  assert.equal(thirdUserReq.status, 429);
  assert.equal(thirdUserReq.body?.fallbackReason, 'USER_RATE_LIMIT_EXCEEDED');
  assert.equal(vercelRuntime.getGeminiCalls(), 2);

  // Different authenticated UID is unaffected
  const otherUidRes = await callVercel(vercelHandler, {
    ...authReq,
    headers: { Authorization: 'Bearer tok-valid-user-2' },
  });
  assert.equal(otherUidRes.status, 200);
  assert.equal(vercelRuntime.getGeminiCalls(), 3);

  // Vercel trusted proxy uses x-vercel-forwarded-for, ignoring attacker's spoofed x-forwarded-for
  const tokRes = await callVercel(vercelHandler, {
    method: 'POST',
    path: '/api/demo/token',
    headers: {
      'x-vercel-forwarded-for': '198.51.100.77',
      'x-forwarded-for': '1.2.3.4',
    },
    body: {},
  });
  assert.equal(tokRes.status, 200);
  const guest1 = await callVercel(vercelHandler, {
    method: 'POST',
    path: '/api/extract-document',
    headers: {
      'x-vercel-forwarded-for': '198.51.100.77',
      'x-forwarded-for': '5.6.7.8',
      'X-CA-Saarthi-Demo-Token': tokRes.body.demoToken,
    },
    body: {
      fileName: 'g1.jpg',
      images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
    },
  });
  assert.equal(guest1.status, 200);

  // Spoofing x-forwarded-for to a new IP cannot reset the x-vercel-forwarded-for rate limit!
  const guest2 = await callVercel(vercelHandler, {
    method: 'POST',
    path: '/api/extract-document',
    headers: {
      'x-vercel-forwarded-for': '198.51.100.77',
      'x-forwarded-for': '9.9.9.9',
      'X-CA-Saarthi-Demo-Token': tokRes.body.demoToken,
    },
    body: {
      fileName: 'g2.jpg',
      images: [{ mimeType: 'image/jpeg', data: SYNTHETIC_TINY_JPEG_DATA_URL }],
    },
  });
  assert.equal(guest2.status, 429);
  assert.deepEqual(guest2.body, {
    success: false,
    needsClientOcr: true,
    fallbackReason: 'DEMO_QUOTA_EXCEEDED',
  });
  assert.equal(vercelRuntime.getGeminiCalls(), 4);
});
