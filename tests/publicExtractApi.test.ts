import test from 'node:test';
import assert from 'node:assert/strict';
import { createVercelApiHandler } from '../api/index';
import {
  createTestDurableApiKeyStore,
  createUnavailableDurableApiKeyStore,
  sha256Hex,
  type ApiSecurityRuntimeConfig,
  type DurableApiKeyRecord,
  type FirebaseIdTokenVerifier,
} from '../src/server/apiSecurity';
import {
  createTestDurableQuotaStore,
  InstanceConcurrencyTracker,
  InstanceRateLimiter,
  OCR_CANDIDATE_MODELS,
  type OcrModelInvoker,
} from '../src/server/ocrSecurity';
import {
  parseExtractDocumentErrorBody,
  resetGuestDemoTokenCache,
} from '../src/demoAuthClient';

interface MockReqSpec {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
  remoteAddress?: string;
}

interface MockResResult {
  status: number;
  headers: Record<string, string>;
  body: any;
  rawText: string;
}

const SYNTH_API_KEY = 'ls_live_public_extract_regression_key_0001';
const SYNTH_API_KEY_HASH = sha256Hex(SYNTH_API_KEY);
const DEMO_SIGNING_SECRET = 'synth-demo-signing-secret-at-least-32-chars-012345';

const mockVerifyIdToken: FirebaseIdTokenVerifier = async (token: string) => {
  if (token === 'tok-verified-ca') {
    return { uid: 'uid_ca_regression', email: 'ca@example.test', emailVerified: true };
  }
  return null;
};

async function invokeVercel(
  handler: ReturnType<typeof createVercelApiHandler>,
  spec: MockReqSpec
): Promise<MockResResult> {
  let statusCode = 200;
  const respHeaders: Record<string, string> = {};
  let payload: any = null;

  const mockReq = {
    method: spec.method,
    url: spec.path,
    headers: Object.fromEntries(
      Object.entries(spec.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    ),
    body: spec.body,
    socket: { remoteAddress: spec.remoteAddress || '198.51.100.42' },
  };

  const mockRes = {
    setHeader(name: string, value: string) {
      respHeaders[name.toLowerCase()] = String(value);
    },
    status(code: number) {
      statusCode = code;
      return mockRes;
    },
    json(data: unknown) {
      payload = data;
      return mockRes;
    },
    send(data: unknown) {
      payload = data;
      return mockRes;
    },
  };

  await handler(mockReq, mockRes);
  const rawText = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
  return { status: statusCode, headers: respHeaders, body: payload, rawText };
}

function makeSeededStore(active = true): Map<string, DurableApiKeyRecord> {
  const backing = new Map<string, DurableApiKeyRecord>();
  backing.set(SYNTH_API_KEY_HASH, {
    keyHash: SYNTH_API_KEY_HASH,
    keyId: 'KEY_REG_1',
    keyPrefix: 'ls_live_public_',
    ownerUid: 'uid_ca_regression',
    label: 'Regression Key',
    status: active ? 'active' : 'revoked',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...(active ? {} : { revokedAt: '2026-12-02T00:00:00.000Z' }),
  });
  return backing;
}

function makePublicConfig(options?: {
  ocrModelInvoker?: OcrModelInvoker;
  activeKey?: boolean;
}): ApiSecurityRuntimeConfig {
  const backing = makeSeededStore(options?.activeKey ?? true);
  return {
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: {
      suppressConsoleTelemetry: true,
      ...(options?.ocrModelInvoker ? { ocrModelInvoker: options.ocrModelInvoker } : {}),
    },
  };
}

function assertNoSyntheticPlaceholderInvoice(res: MockResResult): void {
  assert.equal(res.body?.success, false, 'Failure response must never report success: true');
  assert.equal('invoice' in (res.body || {}), false, 'Failure response must not contain an invoice object');
  assert.doesNotMatch(res.rawText, /Extracted Supplier/i, 'Must never synthesize placeholder supplier name');
  assert.doesNotMatch(res.rawText, /"invoiceNumber"\s*:\s*"INV-\d{6}"/, 'Must never synthesize INV-xxxxxx invoice number');
  assert.doesNotMatch(res.rawText, /"subtotal"\s*:\s*0/, 'Must never fabricate zero subtotal');
  assert.doesNotMatch(res.rawText, /"grandTotal"\s*:\s*0/, 'Must never fabricate zero grandTotal');
}

// ---------------------------------------------------------------------------
// Scenario A: Gemini API key absent
// ---------------------------------------------------------------------------
test('A. POST /api/v1/extract returns structured 503 failure without synthetic invoice when GEMINI_API_KEY is absent', async () => {
  const savedGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const consoleCalls: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args: unknown[]) => consoleCalls.push(args.map(String).join(' '));
  console.warn = (...args: unknown[]) => consoleCalls.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => consoleCalls.push(args.map(String).join(' '));

  try {
    const handler = createVercelApiHandler(makePublicConfig());
    const suppliedText = 'Tax Invoice #A-404 GSTIN 27AABCU9603R1ZM Bank Acct 9988776655 Total 2360';

    // A1. Request with supplied embeddedText preserves exactRawText only from the supplied document
    const textRes = await invokeVercel(handler, {
      method: 'POST',
      path: '/api/v1/extract',
      headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
      body: {
        fileName: 'vendor-bill.pdf',
        embeddedText: suppliedText,
      },
    });

    assert.equal(textRes.status, 503);
    assert.equal(textRes.headers['cache-control'], 'no-store');
    assertNoSyntheticPlaceholderInvoice(textRes);
    assert.equal(textRes.body?.apiVersion, 'v1');
    assert.equal(textRes.body?.fileName, 'vendor-bill.pdf');
    assert.equal(textRes.body?.needsClientOcr, true);
    assert.equal(textRes.body?.fallbackReason, 'MISSING_API_KEY');
    assert.equal(textRes.body?.error?.code, 'EXTRACTION_SERVICE_UNAVAILABLE');
    assert.equal(typeof textRes.body?.error?.message, 'string');
    assert.equal(textRes.body?.exactRawText, suppliedText);

    // Existing client fallback helper detects the failure cleanly
    const parsedFallback = parseExtractDocumentErrorBody(textRes.status, textRes.body);
    assert.equal(parsedFallback.needsClientOcr, true);
    assert.equal(parsedFallback.fallbackReason, 'MISSING_API_KEY');

    // A2. Request with image binary only (no embeddedText) omits exactRawText completely
    const binaryRes = await invokeVercel(handler, {
      method: 'POST',
      path: '/api/v1/extract',
      headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
      body: {
        fileName: 'scan-only.jpg',
        mimeType: 'image/jpeg',
        fileBase64: Buffer.from('synthetic-jpeg-bytes').toString('base64'),
      },
    });

    assert.equal(binaryRes.status, 503);
    assertNoSyntheticPlaceholderInvoice(binaryRes);
    assert.equal('exactRawText' in (binaryRes.body || {}), false);

    // Must never log invoice contents, GSTINs, bank details, or API keys
    const combinedLogs = consoleCalls.join('\n');
    assert.equal(combinedLogs.includes(suppliedText), false);
    assert.equal(combinedLogs.includes('27AABCU9603R1ZM'), false);
    assert.equal(combinedLogs.includes('9988776655'), false);
    assert.equal(combinedLogs.includes(SYNTH_API_KEY), false);
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    if (savedGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = savedGeminiKey;
    }
  }
});

// ---------------------------------------------------------------------------
// Scenario B: Both Gemini model attempts fail (and invalid JSON responses)
// ---------------------------------------------------------------------------
test('B. POST /api/v1/extract returns explicit 502 failure when all Gemini models fail or return invalid JSON, distinct from 400 and 503', async () => {
  const attemptedModels: string[] = [];
  const failingInvoker: OcrModelInvoker = async ({ model }) => {
    attemptedModels.push(model);
    throw new Error(`Upstream 500 from ${model}`);
  };

  const failHandler = createVercelApiHandler(
    makePublicConfig({ ocrModelInvoker: failingInvoker })
  );

  // B1. Both models throw -> 502 EXTRACTION_UPSTREAM_FAILED
  const upstreamRes = await invokeVercel(failHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: {
      fileName: 'supplier-invoice.pdf',
      embeddedText: 'Supplier: Reliable Traders Inv 101',
    },
  });

  assert.deepEqual(attemptedModels, [...OCR_CANDIDATE_MODELS]);
  assert.equal(upstreamRes.status, 502);
  assert.equal(upstreamRes.headers['cache-control'], 'no-store');
  assertNoSyntheticPlaceholderInvoice(upstreamRes);
  assert.equal(upstreamRes.body?.needsClientOcr, true);
  assert.equal(upstreamRes.body?.fallbackReason, 'AI_REQUEST_FAILED');
  assert.equal(upstreamRes.body?.error?.code, 'EXTRACTION_UPSTREAM_FAILED');
  assert.equal(upstreamRes.body?.exactRawText, 'Supplier: Reliable Traders Inv 101');

  // B2. Invalid / non-object JSON from all models -> 502 EXTRACTION_INVALID_MODEL_RESPONSE
  const parseAttempts: string[] = [];
  const malformedInvoker: OcrModelInvoker = async ({ model }) => {
    parseAttempts.push(model);
    return { text: model === OCR_CANDIDATE_MODELS[0] ? 'not valid json {{{' : '["array-not-object"]' };
  };
  const parseHandler = createVercelApiHandler(
    makePublicConfig({ ocrModelInvoker: malformedInvoker })
  );
  const parseRes = await invokeVercel(parseHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: {
      fileName: 'corrupt-model.jpg',
      mimeType: 'image/jpeg',
      fileBase64: Buffer.from('img-bytes').toString('base64'),
    },
  });

  assert.deepEqual(parseAttempts, [...OCR_CANDIDATE_MODELS]);
  assert.equal(parseRes.status, 502);
  assertNoSyntheticPlaceholderInvoice(parseRes);
  assert.equal(parseRes.body?.fallbackReason, 'AI_PARSE_ERROR');
  assert.equal(parseRes.body?.error?.code, 'EXTRACTION_INVALID_MODEL_RESPONSE');
  assert.equal('exactRawText' in (parseRes.body || {}), false);

  // B3. Empty input stays cleanly distinguishable as HTTP 400 EMPTY_DOCUMENT
  const emptyRes = await invokeVercel(failHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: { fileName: 'empty.pdf', embeddedText: '   ' },
  });
  assert.equal(emptyRes.status, 400);
  assert.equal(emptyRes.body?.error?.code, 'EMPTY_DOCUMENT');
});

// ---------------------------------------------------------------------------
// Scenario C: Gemini timeout
// ---------------------------------------------------------------------------
test('C. POST /api/v1/extract returns explicit timeout failure with usable client OCR fallback signal', async () => {
  const timedOutModels: string[] = [];
  const timeoutInvoker: OcrModelInvoker = async ({ model }) => {
    timedOutModels.push(model);
    throw new Error('AI_TIMEOUT');
  };

  const handler = createVercelApiHandler(
    makePublicConfig({ ocrModelInvoker: timeoutInvoker })
  );

  const res = await invokeVercel(handler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: {
      fileName: 'slow-scan.pdf',
      mimeType: 'application/pdf',
      fileBase64: Buffer.from('pdf-bytes').toString('base64'),
    },
  });

  assert.deepEqual(timedOutModels, [...OCR_CANDIDATE_MODELS]);
  assert.equal(res.status, 502);
  assert.equal(res.headers['cache-control'], 'no-store');
  assertNoSyntheticPlaceholderInvoice(res);
  assert.equal(res.body?.needsClientOcr, true);
  assert.equal(res.body?.fallbackReason, 'AI_TIMEOUT');
  assert.equal(res.body?.error?.code, 'EXTRACTION_UPSTREAM_TIMEOUT');
  assert.equal('exactRawText' in (res.body || {}), false);

  const parsedFallback = parseExtractDocumentErrorBody(res.status, res.body);
  assert.equal(parsedFallback.needsClientOcr, true);
  assert.equal(parsedFallback.fallbackReason, 'AI_TIMEOUT');
});

// ---------------------------------------------------------------------------
// Scenario D: Successful Gemini extraction (including fallback to second model)
// ---------------------------------------------------------------------------
test('D. POST /api/v1/extract preserves existing structured 200 response for genuine parsed extraction', async () => {
  let callCount = 0;
  const fallbackSuccessInvoker: OcrModelInvoker = async ({ model }) => {
    callCount += 1;
    if (callCount === 1) {
      throw new Error(`Transient error on ${model}`);
    }
    return {
      text: JSON.stringify({
        docType: 'SHOP_BILL',
        confidence: 94.5,
        shopName: 'Bharat Steel & Hardware Pvt Ltd',
        sellerGstin: '27AABCU9603R1ZM',
        invoiceNumber: 'BSH/2026-27/0198',
        billDate: '2026-11-18',
        currency: 'INR',
        subtotal: 10000,
        cgstAmount: 900,
        sgstAmount: 900,
        igstAmount: 0,
        taxAmount: 1800,
        grandTotal: 11800,
        billItems: [
          {
            itemName: 'TMT Steel Bars 12mm',
            hsnSac: '7214',
            quantity: 10,
            unit: 'PCS',
            unitPrice: 1000,
            taxableValue: 10000,
            gstRate: 18,
            cgstAmount: 900,
            sgstAmount: 900,
            igstAmount: 0,
            lineTotal: 11800,
          },
        ],
        exactRawText: '',
      }),
    };
  };

  const handler = createVercelApiHandler(
    makePublicConfig({ ocrModelInvoker: fallbackSuccessInvoker })
  );
  const suppliedText = 'Bharat Steel & Hardware Pvt Ltd\nInvoice BSH/2026-27/0198\nTotal 11800';

  const res = await invokeVercel(handler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: {
      fileName: 'bharat-steel.pdf',
      embeddedText: suppliedText,
    },
  });

  assert.equal(callCount, 2);
  assert.equal(res.status, 200);
  assert.equal(res.body?.success, true);
  assert.equal(res.body?.apiVersion, 'v1');
  assert.equal(res.body?.fileName, 'bharat-steel.pdf');
  assert.equal(typeof res.body?.extractedAt, 'string');
  assert.equal(res.body?.invoice?.shopName, 'Bharat Steel & Hardware Pvt Ltd');
  assert.equal(res.body?.invoice?.invoiceNumber, 'BSH/2026-27/0198');
  assert.equal(res.body?.invoice?.billDate, '2026-11-18');
  assert.equal(res.body?.invoice?.grandTotal, 11800);
  assert.equal(res.body?.invoice?.igstAmount, 0);
  assert.equal(res.body?.invoice?.confidence, 94.5);
  assert.equal(res.body?.invoice?.confidenceSource, 'model_reported');
  assert.equal(res.body?.invoice?.exactRawText, suppliedText);
});

// ---------------------------------------------------------------------------
// Scenario E: Public API authentication, rate limiting, and 15 MB payload cap
// ---------------------------------------------------------------------------
test('E. POST /api/v1/extract enforces API-key auth, fail-closed store, 30 req/min rate limit, and 15 MB payload limit', async () => {
  let invokerCalls = 0;
  const okInvoker: OcrModelInvoker = async () => {
    invokerCalls += 1;
    return {
      text: JSON.stringify({
        confidence: 92,
        shopName: 'Apex Traders',
        invoiceNumber: 'AT-01',
        billDate: '2026-12-01',
        grandTotal: 118,
      }),
    };
  };

  // E1. Missing & invalid keys rejected (403) before any AI call
  const activeHandler = createVercelApiHandler(makePublicConfig({ ocrModelInvoker: okInvoker }));
  const noKeyRes = await invokeVercel(activeHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    body: { fileName: 'a.pdf', embeddedText: 'Inv 1' },
  });
  assert.equal(noKeyRes.status, 403);
  assert.equal(noKeyRes.body?.error?.code, 'INVALID_OR_REVOKED_API_KEY');

  const badKeyRes = await invokeVercel(activeHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { 'x-api-key': 'ls_live_not_registered_000000' },
    body: { fileName: 'a.pdf', embeddedText: 'Inv 1' },
  });
  assert.equal(badKeyRes.status, 403);
  assert.equal(badKeyRes.body?.error?.code, 'INVALID_OR_REVOKED_API_KEY');

  // E2. Revoked key rejected (403)
  const revokedHandler = createVercelApiHandler(
    makePublicConfig({ ocrModelInvoker: okInvoker, activeKey: false })
  );
  const revRes = await invokeVercel(revokedHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: { fileName: 'a.pdf', embeddedText: 'Inv 1' },
  });
  assert.equal(revRes.status, 403);
  assert.equal(revRes.body?.error?.code, 'INVALID_OR_REVOKED_API_KEY');

  // E3. Unconfigured durable key store fails closed (503)
  const unconfiguredHandler = createVercelApiHandler({
    durableKeyStore: createUnavailableDurableApiKeyStore(),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: { ocrModelInvoker: okInvoker, suppressConsoleTelemetry: true },
  });
  const unconfRes = await invokeVercel(unconfiguredHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: { fileName: 'a.pdf', embeddedText: 'Inv 1' },
  });
  assert.equal(unconfRes.status, 503);
  assert.equal(unconfRes.body?.error?.code, 'PUBLIC_API_KEY_STORE_UNAVAILABLE');
  assert.equal(invokerCalls, 0, 'Rejected auth requests must never reach the AI invoker');

  // E4. Payload > 15 MB rejected with 413 PAYLOAD_TOO_LARGE
  const oversizedHandler = createVercelApiHandler(makePublicConfig({ ocrModelInvoker: okInvoker }));
  const oversizedBuffer = Buffer.alloc(15 * 1024 * 1024 + 64, 'a');
  const payloadRes = await invokeVercel(oversizedHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: {
      Authorization: `Bearer ${SYNTH_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: oversizedBuffer,
  });
  assert.equal(payloadRes.status, 413);
  assert.equal(payloadRes.body?.error?.code, 'PAYLOAD_TOO_LARGE');

  // E5. Rate limiting: 30 requests allowed, 31st returns 429 RATE_LIMIT_EXCEEDED
  const rateHandler = createVercelApiHandler(makePublicConfig({ ocrModelInvoker: okInvoker }));
  for (let i = 1; i <= 30; i += 1) {
    const r = await invokeVercel(rateHandler, {
      method: 'POST',
      path: '/api/v1/extract',
      headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
      body: { fileName: `inv-${i}.pdf`, embeddedText: `Invoice ${i}` },
    });
    assert.equal(r.status, 200, `Request ${i} of 30 should succeed`);
    assert.equal(r.headers['x-ratelimit-limit'], '30');
    assert.equal(r.headers['x-ratelimit-remaining'], String(30 - i));
  }
  const rateLimitedRes = await invokeVercel(rateHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${SYNTH_API_KEY}` },
    body: { fileName: 'inv-31.pdf', embeddedText: 'Invoice 31' },
  });
  assert.equal(rateLimitedRes.status, 429);
  assert.equal(rateLimitedRes.body?.error?.code, 'RATE_LIMIT_EXCEEDED');
  assert.equal(rateLimitedRes.headers['x-ratelimit-remaining'], '0');
});

// ---------------------------------------------------------------------------
// Scenario F: Internal browser OCR (/api/extract-document & /api/demo/token) preserved
// ---------------------------------------------------------------------------
test('F. Internal browser OCR preserves Firebase auth, signed guest-token verification, server-side quotas, and local OCR fallback', async () => {
  resetGuestDemoTokenCache();

  const quotaStore = createTestDurableQuotaStore();
  const browserInvoker: OcrModelInvoker = async () => ({
    text: JSON.stringify({
      confidence: 95,
      shopName: 'Kiran Electricals',
      invoiceNumber: 'KE-900',
      billDate: '2026-12-05',
      grandTotal: 590,
      exactRawText: 'Kiran Electricals KE-900',
    }),
  });

  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createUnavailableDurableApiKeyStore(),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: {
      durableQuotaStore: quotaStore,
      demoTokenSecret: DEMO_SIGNING_SECRET,
      guestMaxPerMinute: 1,
      guestDailyQuota: 2,
      concurrencyTracker: new InstanceConcurrencyTracker(),
      instanceUserRateLimiter: new InstanceRateLimiter(),
      instanceTokenIssueLimiter: new InstanceRateLimiter(),
      suppressConsoleTelemetry: true,
      ocrModelInvoker: browserInvoker,
    },
  };

  const handler = createVercelApiHandler(config);

  // F1. Signed-in Firebase user extracts cleanly
  const firebaseRes = await invokeVercel(handler, {
    method: 'POST',
    path: '/api/extract-document',
    headers: { Authorization: 'Bearer tok-verified-ca' },
    body: { fileName: 'ca-bill.jpg', embeddedText: 'Kiran Electricals KE-900' },
  });
  assert.equal(firebaseRes.status, 200);
  assert.equal(firebaseRes.body?.success, true);
  assert.equal(firebaseRes.body?.data?.shopName, 'Kiran Electricals');

  // F2. Unauthenticated browser request remains rejected (401)
  const unauthRes = await invokeVercel(handler, {
    method: 'POST',
    path: '/api/extract-document',
    body: { fileName: 'guest.jpg', embeddedText: 'Unauth' },
  });
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.body?.error?.code, 'AUTHENTICATION_REQUIRED');

  // F3. Server-signed guest demo token succeeds once, then hits server-side quota with local Tesseract fallback signal
  const tokenRes = await invokeVercel(handler, {
    method: 'POST',
    path: '/api/demo/token',
    headers: {
      Origin: 'https://www.casaarthiai.in',
      'Sec-Fetch-Site': 'same-origin',
    },
    body: {},
  });
  assert.equal(tokenRes.status, 200);
  assert.equal(tokenRes.body?.success, true);
  assert.equal(typeof tokenRes.body?.demoToken, 'string');

  const guest1 = await invokeVercel(handler, {
    method: 'POST',
    path: '/api/extract-document',
    headers: { 'X-CA-Saarthi-Demo-Token': tokenRes.body.demoToken },
    body: { fileName: 'guest-1.jpg', embeddedText: 'Guest demo invoice 1' },
  });
  assert.equal(guest1.status, 200);
  assert.equal(guest1.body?.success, true);

  const guest2 = await invokeVercel(handler, {
    method: 'POST',
    path: '/api/extract-document',
    headers: { 'X-CA-Saarthi-Demo-Token': tokenRes.body.demoToken },
    body: { fileName: 'guest-2.jpg', embeddedText: 'Guest demo invoice 2' },
  });
  assert.equal(guest2.status, 429);
  assert.equal(guest2.body?.needsClientOcr, true);
  assert.equal(guest2.body?.fallbackReason, 'DEMO_QUOTA_EXCEEDED');

  const parsedGuestFallback = parseExtractDocumentErrorBody(guest2.status, guest2.body);
  assert.equal(parsedGuestFallback.needsClientOcr, true);
  assert.equal(parsedGuestFallback.fallbackReason, 'DEMO_QUOTA_EXCEEDED');
});
