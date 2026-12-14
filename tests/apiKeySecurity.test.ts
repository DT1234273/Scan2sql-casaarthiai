import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createExpressApiApp } from '../server';
import { createVercelApiHandler } from '../api/index';
import {
  createTestDurableApiKeyStore,
  createUnavailableDurableApiKeyStore,
  defaultApiSecurityConfig,
  sha256Hex,
  type ApiSecurityRuntimeConfig,
  type DurableApiKeyRecord,
  type DurableApiKeyStore,
  type FirebaseIdTokenVerifier,
} from '../src/server/apiSecurity';
import {
  executeFirestoreAccountDeletion,
  formatAccountDeletionSummary,
  runCompleteAccountDataDeletion,
  type FirestoreAccountDeletionAdapter,
} from '../src/accountDeletion';

// ---------------------------------------------------------------------------
// Synthetic Test Fixtures & Dual-Runtime Harnesses (Express + Vercel)
// ---------------------------------------------------------------------------

const SYNTHETIC_TOKENS: Record<string, { uid: string; email: string; emailVerified: boolean }> = {
  'tok-user-a-verified': { uid: 'synth_user_a', email: 'a@example.test', emailVerified: true },
  'tok-user-b-verified': { uid: 'synth_user_b', email: 'b@example.test', emailVerified: true },
  'tok-user-unverified': { uid: 'synth_user_u', email: 'u@example.test', emailVerified: false },
};

const mockVerifyIdToken: FirebaseIdTokenVerifier = async (token: string) => {
  return SYNTHETIC_TOKENS[token] ?? null;
};

interface HttpTestRequest {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}

interface HttpTestResponse {
  status: number;
  headers: Record<string, string>;
  body: any;
  rawText: string;
}

async function callVercel(
  handler: ReturnType<typeof createVercelApiHandler>,
  reqSpec: HttpTestRequest
): Promise<HttpTestResponse> {
  let statusCode = 200;
  const respHeaders: Record<string, string> = {};
  let jsonBody: any = null;

  const mockReq = {
    method: reqSpec.method,
    url: reqSpec.path,
    headers: Object.fromEntries(
      Object.entries(reqSpec.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    ),
    body: reqSpec.body,
  };

  const mockRes = {
    setHeader(name: string, val: string) {
      respHeaders[name.toLowerCase()] = String(val);
    },
    status(code: number) {
      statusCode = code;
      return mockRes;
    },
    json(payload: unknown) {
      jsonBody = payload;
      return mockRes;
    },
    send(payload: unknown) {
      jsonBody = payload;
      return mockRes;
    },
  };

  await handler(mockReq, mockRes);
  const rawText = typeof jsonBody === 'string' ? jsonBody : JSON.stringify(jsonBody ?? {});
  return { status: statusCode, headers: respHeaders, body: jsonBody, rawText };
}

async function withExpressServer<T>(
  config: ApiSecurityRuntimeConfig,
  fn: (callExpress: (reqSpec: HttpTestRequest) => Promise<HttpTestResponse>) => Promise<T>
): Promise<T> {
  const app = createExpressApiApp(config);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;

  const callExpress = async (reqSpec: HttpTestRequest): Promise<HttpTestResponse> => {
    const payload =
      reqSpec.body === undefined
        ? undefined
        : typeof reqSpec.body === 'string'
        ? reqSpec.body
        : JSON.stringify(reqSpec.body);

    const headers: Record<string, string> = { ...(reqSpec.headers || {}) };
    if (payload !== undefined && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`http://127.0.0.1:${port}${reqSpec.path}`, {
      method: reqSpec.method,
      headers,
      body: reqSpec.method === 'GET' || reqSpec.method === 'HEAD' ? undefined : payload,
    });
    const rawText = await res.text();
    let parsed: any = rawText;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // leave raw text
    }
    const respHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      respHeaders[k.toLowerCase()] = v;
    });
    return { status: res.status, headers: respHeaders, body: parsed, rawText };
  };

  try {
    return await fn(callExpress);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function createThrowingDurableStore(): DurableApiKeyStore {
  return {
    isConfigured: true,
    backendName: 'throwing_test_store',
    validateActiveKey: async () => {
      throw new Error('Simulated durable backend timeout');
    },
    registerKey: async () => {
      throw new Error('Simulated durable backend timeout');
    },
    revokeKey: async () => {
      throw new Error('Simulated durable backend timeout');
    },
    revokeAllKeysForOwner: async () => {
      throw new Error('Simulated durable backend timeout');
    },
  };
}

// ---------------------------------------------------------------------------
// 1. /api/nosql/store is disabled (410) with zero leakage on Express & Vercel
// ---------------------------------------------------------------------------
test('1. Unauthenticated GET and POST /api/nosql/store return 410 and zero private data or hashes on both runtimes', async () => {
  const vercelHandler = createVercelApiHandler(defaultApiSecurityConfig);

  await withExpressServer(defaultApiSecurityConfig, async (callExpress) => {
    for (const method of ['GET', 'POST'] as const) {
      const reqSpec: HttpTestRequest = {
        method,
        path: '/api/nosql/store',
        body: method === 'POST' ? { bills: [{ id: 'synth_1' }], documents: [] } : undefined,
      };
      const [expRes, verRes] = await Promise.all([
        callExpress(reqSpec),
        callVercel(vercelHandler, reqSpec),
      ]);

      for (const [runtime, res] of [
        ['Express', expRes],
        ['Vercel', verRes],
      ] as const) {
        assert.equal(res.status, 410, `${runtime} ${method} /api/nosql/store must return 410`);
        assert.equal(res.body?.success, false);
        assert.equal(res.body?.error?.code, 'STORE_ENDPOINT_DISABLED');
        assert.equal(res.headers['cache-control'], 'no-store');
        assert.equal('store' in (res.body || {}), false);
        assert.doesNotMatch(res.rawText, /apiKeyHashes|keyHash|ls_live_|bills|documents/i);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Unauthenticated POST /api/v1/extract rejected (403) on Express & Vercel
// ---------------------------------------------------------------------------
test('2. Unauthenticated POST /api/v1/extract is rejected (403) on both Express and Vercel', async () => {
  const backing = new Map<string, DurableApiKeyRecord>();
  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  };
  const vercelHandler = createVercelApiHandler(config);

  await withExpressServer(config, async (callExpress) => {
    const reqSpec: HttpTestRequest = {
      method: 'POST',
      path: '/api/v1/extract',
      body: { fileName: 'synth.pdf', embeddedText: 'Tax Invoice INV-SYNTH-01 Total 1180' },
    };
    const [expRes, verRes] = await Promise.all([
      callExpress(reqSpec),
      callVercel(vercelHandler, reqSpec),
    ]);

    for (const [runtime, res] of [
      ['Express', expRes],
      ['Vercel', verRes],
    ] as const) {
      assert.equal(res.status, 403, `${runtime} must reject unauthenticated /api/v1/extract with 403`);
      assert.equal(res.body?.success, false);
      assert.equal(res.body?.error?.code, 'INVALID_OR_REVOKED_API_KEY');
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Browser OCR (/api/extract-document) works cleanly and stays separate from /api/v1/extract
// ---------------------------------------------------------------------------
test('3. Browser OCR (/api/extract-document) authorizes Firebase ID token & server-issued demo token while rejecting spoofed headers, API keys & unauthenticated scripts', async () => {
  const savedGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY; // Deterministic MISSING_API_KEY response proves auth passed without external network call

  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createUnavailableDurableApiKeyStore(),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: {
      suppressConsoleTelemetry: true,
    },
  };
  const vercelHandler = createVercelApiHandler(config);

  try {
    await withExpressServer(config, async (callExpress) => {
      // 3a. Signed-in Firebase user succeeds
      const signedInReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/extract-document',
        headers: {
          Authorization: 'Bearer tok-user-a-verified',
        },
        body: { fileName: 'synth-page.jpg', embeddedText: 'Synthetic invoice text' },
      };
      const [expSigned, verSigned] = await Promise.all([
        callExpress(signedInReq),
        callVercel(vercelHandler, signedInReq),
      ]);
      assert.equal(expSigned.status, 200);
      assert.equal(verSigned.status, 200);
      assert.equal(expSigned.body?.needsClientOcr, true);
      assert.equal(verSigned.body?.needsClientOcr, true);

      // 3b. Spoofed same-origin browser headers without Firebase or server-signed demo token are rejected (401)
      for (const clientType of ['web-workspace', 'web-demo']) {
        const spoofedReq: HttpTestRequest = {
          method: 'POST',
          path: '/api/extract-document',
          headers: {
            'X-CA-Saarthi-Client': clientType,
            'Sec-Fetch-Site': 'same-origin',
            Origin: 'https://www.casaarthiai.in',
            Referer: 'https://www.casaarthiai.in/app',
            'X-Forwarded-Host': 'www.casaarthiai.in',
          },
          body: { fileName: 'synth-demo.jpg', embeddedText: 'Synthetic demo invoice' },
        };
        const [expSpoofed, verSpoofed] = await Promise.all([
          callExpress(spoofedReq),
          callVercel(vercelHandler, spoofedReq),
        ]);
        assert.equal(expSpoofed.status, 401, `Express must reject spoofed ${clientType}`);
        assert.equal(verSpoofed.status, 401, `Vercel must reject spoofed ${clientType}`);
        assert.equal(expSpoofed.body?.error?.code, 'AUTHENTICATION_REQUIRED');
        assert.equal(verSpoofed.body?.error?.code, 'AUTHENTICATION_REQUIRED');
      }

      // 3c. Raw ls_live_ API key sent to /api/extract-document is rejected with 403
      const apiKeyReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer ls_live_0123456789abcdef0123456789abcdef' },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic' },
      };
      const [expKey, verKey] = await Promise.all([
        callExpress(apiKeyReq),
        callVercel(vercelHandler, apiKeyReq),
      ]);
      assert.equal(expKey.status, 403);
      assert.equal(verKey.status, 403);
      assert.equal(expKey.body?.error?.code, 'USE_PUBLIC_REST_ENDPOINT');
      assert.equal(verKey.body?.error?.code, 'USE_PUBLIC_REST_ENDPOINT');

      // 3d. Forged Bearer token is rejected with 401
      const forgedReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Authorization: 'Bearer forged.jwt.token' },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic' },
      };
      const [expForged, verForged] = await Promise.all([
        callExpress(forgedReq),
        callVercel(vercelHandler, forgedReq),
      ]);
      assert.equal(expForged.status, 401);
      assert.equal(verForged.status, 401);

      // 3e. Unauthenticated cross-origin script request is rejected with 401
      const scriptReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/extract-document',
        headers: { Origin: 'https://evil.example.test' },
        body: { fileName: 'synth.jpg', embeddedText: 'Synthetic' },
      };
      const [expScript, verScript] = await Promise.all([
        callExpress(scriptReq),
        callVercel(vercelHandler, scriptReq),
      ]);
      assert.equal(expScript.status, 401);
      assert.equal(verScript.status, 401);
      assert.equal(expScript.body?.error?.code, 'AUTHENTICATION_REQUIRED');
      assert.equal(verScript.body?.error?.code, 'AUTHENTICATION_REQUIRED');
    });
  } finally {
    if (savedGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = savedGeminiKey;
    }
  }
});

// ---------------------------------------------------------------------------
// 4. Missing API key NEVER falls back to PUBLIC_API_SANDBOX_KEY
// ---------------------------------------------------------------------------
test('4. Missing API key does not fall back to PUBLIC_API_SANDBOX_KEY even when env var is set', async () => {
  const prevSandbox = process.env.PUBLIC_API_SANDBOX_KEY;
  process.env.PUBLIC_API_SANDBOX_KEY = 'ls_live_synthetic_sandbox_env_should_never_work';

  const backing = new Map<string, DurableApiKeyRecord>();
  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  };
  const vercelHandler = createVercelApiHandler(config);

  try {
    await withExpressServer(config, async (callExpress) => {
      // No key header
      const noHeaderReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/v1/extract',
        body: { fileName: 'synth.pdf', embeddedText: 'Invoice INV-100' },
      };
      const [expNoKey, verNoKey] = await Promise.all([
        callExpress(noHeaderReq),
        callVercel(vercelHandler, noHeaderReq),
      ]);
      assert.equal(expNoKey.status, 403);
      assert.equal(verNoKey.status, 403);

      // Explicitly passing the old sandbox env value is also rejected (not registered in durable store)
      const sandboxHeaderReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/v1/extract',
        headers: { Authorization: `Bearer ${process.env.PUBLIC_API_SANDBOX_KEY}` },
        body: { fileName: 'synth.pdf', embeddedText: 'Invoice INV-100' },
      };
      const [expSandbox, verSandbox] = await Promise.all([
        callExpress(sandboxHeaderReq),
        callVercel(vercelHandler, sandboxHeaderReq),
      ]);
      assert.equal(expSandbox.status, 403);
      assert.equal(verSandbox.status, 403);
    });
  } finally {
    if (prevSandbox === undefined) {
      delete process.env.PUBLIC_API_SANDBOX_KEY;
    } else {
      process.env.PUBLIC_API_SANDBOX_KEY = prevSandbox;
    }
  }
});

// ---------------------------------------------------------------------------
// 5. Invalid and revoked API keys rejected (403); active registered key succeeds (200)
// ---------------------------------------------------------------------------
test('5. Invalid and revoked API keys are rejected (403) while an active registered key succeeds (200) on both runtimes', async () => {
  const savedGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const backing = new Map<string, DurableApiKeyRecord>();
  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: {
      suppressConsoleTelemetry: true,
      ocrModelInvoker: async () => ({
        text: JSON.stringify({
          confidence: 95,
          shopName: 'Synthetic GST Supplier Pvt Ltd',
          invoiceNumber: 'INV-SYNTH-2026',
          billDate: '2026-12-01',
          sellerGstin: '27AABCU9603R1ZM',
          subtotal: 1000,
          taxAmount: 180,
          grandTotal: 1180,
        }),
      }),
    },
  };
  const vercelHandler = createVercelApiHandler(config);

  const syntheticActiveKey = 'ls_live_synth_active_key_111111111111111111';
  const syntheticActiveHash = sha256Hex(syntheticActiveKey);
  const syntheticInvalidKey = 'ls_live_synth_invalid_key_99999999999999999';

  try {
    await withExpressServer(config, async (callExpress) => {
      // Register synthetic key as authenticated User A
      const regRes = await callExpress({
        method: 'POST',
        path: '/api/v1/keys/register',
        headers: { Authorization: 'Bearer tok-user-a-verified' },
        body: {
          keyId: 'KEY_SYNTH_1',
          keyHash: syntheticActiveHash,
          keyPrefix: 'ls_live_synth_',
          label: 'Synthetic ERP Key',
        },
      });
      assert.equal(regRes.status, 200);

      // Active key succeeds on both Express & Vercel
      const extractReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/v1/extract',
        headers: { Authorization: `Bearer ${syntheticActiveKey}` },
        body: {
          fileName: 'synthetic-gst.pdf',
          embeddedText: 'Invoice No: INV-SYNTH-2026 Date: 2026-12-01 GSTIN 27AABCU9603R1ZM',
        },
      };
      const [expOk, verOk] = await Promise.all([
        callExpress(extractReq),
        callVercel(vercelHandler, extractReq),
      ]);
      assert.equal(expOk.status, 200);
      assert.equal(verOk.status, 200);
      assert.equal(expOk.body?.success, true);
      assert.equal(verOk.body?.success, true);
      assert.equal(expOk.body?.apiVersion, 'v1');
      assert.equal(verOk.body?.apiVersion, 'v1');

      // Invalid key rejected on both
      const invalidReq: HttpTestRequest = {
        method: 'POST',
        path: '/api/v1/extract',
        headers: { 'x-api-key': syntheticInvalidKey },
        body: { fileName: 'synthetic-gst.pdf', embeddedText: 'Invoice No: INV-1' },
      };
      const [expInv, verInv] = await Promise.all([
        callExpress(invalidReq),
        callVercel(vercelHandler, invalidReq),
      ]);
      assert.equal(expInv.status, 403);
      assert.equal(verInv.status, 403);

      // Revoke the key as owner User A
      const revRes = await callVercel(vercelHandler, {
        method: 'POST',
        path: '/api/v1/keys/revoke',
        headers: { Authorization: 'Bearer tok-user-a-verified' },
        body: { keyHash: syntheticActiveHash },
      });
      assert.equal(revRes.status, 200);

      // Revoked key is immediately rejected on both Express & Vercel
      const [expRev, verRev] = await Promise.all([
        callExpress(extractReq),
        callVercel(vercelHandler, extractReq),
      ]);
      assert.equal(expRev.status, 403);
      assert.equal(verRev.status, 403);
      assert.equal(expRev.body?.error?.code, 'INVALID_OR_REVOKED_API_KEY');
      assert.equal(verRev.body?.error?.code, 'INVALID_OR_REVOKED_API_KEY');
    });
  } finally {
    if (savedGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = savedGeminiKey;
    }
  }
});

// ---------------------------------------------------------------------------
// 6. Unauthenticated key registration & revocation rejected (401); unverified email rejected (403)
// ---------------------------------------------------------------------------
test('6. Unauthenticated API key registration and revocation are rejected (401) and unverified email is rejected (403) on both runtimes', async () => {
  const backing = new Map<string, DurableApiKeyRecord>();
  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  };
  const vercelHandler = createVercelApiHandler(config);
  const hash = sha256Hex('ls_live_synth_unauth_attempt_0000000000');

  await withExpressServer(config, async (callExpress) => {
    const endpoints: HttpTestRequest[] = [
      { method: 'POST', path: '/api/v1/keys/register', body: { keyHash: hash } },
      { method: 'POST', path: '/api/v1/keys/revoke', body: { keyHash: hash } },
      { method: 'POST', path: '/api/v1/keys/revoke-all', body: {} },
      { method: 'DELETE', path: '/api/v1/keys', body: { keyHash: hash } },
    ];

    for (const reqSpec of endpoints) {
      // No Authorization header -> 401
      const [expNoAuth, verNoAuth] = await Promise.all([
        callExpress(reqSpec),
        callVercel(vercelHandler, reqSpec),
      ]);
      assert.equal(expNoAuth.status, 401, `Express ${reqSpec.method} ${reqSpec.path}`);
      assert.equal(verNoAuth.status, 401, `Vercel ${reqSpec.method} ${reqSpec.path}`);

      // Invalid token -> 401
      const badTokReq = { ...reqSpec, headers: { Authorization: 'Bearer not-a-valid-token' } };
      const [expBad, verBad] = await Promise.all([
        callExpress(badTokReq),
        callVercel(vercelHandler, badTokReq),
      ]);
      assert.equal(expBad.status, 401);
      assert.equal(verBad.status, 401);

      // Unverified email -> 403
      const unverifiedReq = { ...reqSpec, headers: { Authorization: 'Bearer tok-user-unverified' } };
      const [expUnv, verUnv] = await Promise.all([
        callExpress(unverifiedReq),
        callVercel(vercelHandler, unverifiedReq),
      ]);
      assert.equal(expUnv.status, 403);
      assert.equal(verUnv.status, 403);
      assert.equal(expUnv.body?.error?.code, 'EMAIL_NOT_VERIFIED');
      assert.equal(verUnv.body?.error?.code, 'EMAIL_NOT_VERIFIED');
    }

    assert.equal(backing.size, 0, 'No key should be registered by unauthenticated/unverified callers');
  });
});

// ---------------------------------------------------------------------------
// 7. Cross-user key registration and revocation rejected (403) on Express & Vercel
// ---------------------------------------------------------------------------
test('7. Cross-user key registration and revocation are rejected (403) while preserving victim key state', async () => {
  const backing = new Map<string, DurableApiKeyRecord>();
  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  };
  const vercelHandler = createVercelApiHandler(config);

  const userAKey = 'ls_live_synth_user_a_owned_222222222222222';
  const userAHash = sha256Hex(userAKey);
  const forgedHash = sha256Hex('ls_live_synth_forged_owner_333333333333333');

  await withExpressServer(config, async (callExpress) => {
    // 7a. User A tries to register with mismatched body uid/ownerUid -> 403
    const mismatchReq: HttpTestRequest = {
      method: 'POST',
      path: '/api/v1/keys/register',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyHash: forgedHash, ownerUid: 'synth_user_b' },
    };
    const [expMis, verMis] = await Promise.all([
      callExpress(mismatchReq),
      callVercel(vercelHandler, mismatchReq),
    ]);
    assert.equal(expMis.status, 403);
    assert.equal(verMis.status, 403);
    assert.equal(expMis.body?.error?.code, 'CROSS_USER_OPERATION_FORBIDDEN');
    assert.equal(verMis.body?.error?.code, 'CROSS_USER_OPERATION_FORBIDDEN');

    // 7b. User A legitimately registers their own key
    const regOk = await callExpress({
      method: 'POST',
      path: '/api/v1/keys/register',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyId: 'KEY_A_1', keyHash: userAHash, keyPrefix: 'ls_live_synth_' },
    });
    assert.equal(regOk.status, 200);
    assert.equal(backing.get(userAHash)?.ownerUid, 'synth_user_a');

    // 7c. User B attempts to revoke User A's keyHash -> 403 on both runtimes
    const crossRevokeReq: HttpTestRequest = {
      method: 'POST',
      path: '/api/v1/keys/revoke',
      headers: { Authorization: 'Bearer tok-user-b-verified' },
      body: { keyHash: userAHash },
    };
    const [expCrossRev, verCrossRev] = await Promise.all([
      callExpress(crossRevokeReq),
      callVercel(vercelHandler, crossRevokeReq),
    ]);
    assert.equal(expCrossRev.status, 403);
    assert.equal(verCrossRev.status, 403);
    assert.equal(expCrossRev.body?.error?.code, 'CROSS_USER_OPERATION_FORBIDDEN');
    assert.equal(verCrossRev.body?.error?.code, 'CROSS_USER_OPERATION_FORBIDDEN');

    // 7d. User B attempts to overwrite/re-register User A's keyHash -> 403 on both runtimes
    const crossRegReq: HttpTestRequest = {
      method: 'POST',
      path: '/api/v1/keys/register',
      headers: { Authorization: 'Bearer tok-user-b-verified' },
      body: { keyId: 'KEY_HIJACK', keyHash: userAHash },
    };
    const [expCrossReg, verCrossReg] = await Promise.all([
      callExpress(crossRegReq),
      callVercel(vercelHandler, crossRegReq),
    ]);
    assert.equal(expCrossReg.status, 403);
    assert.equal(verCrossReg.status, 403);

    // User A's key MUST remain active and owned by synth_user_a
    assert.equal(backing.get(userAHash)?.status, 'active');
    assert.equal(backing.get(userAHash)?.ownerUid, 'synth_user_a');
  });
});

// ---------------------------------------------------------------------------
// 8. Revocation persists across separate cold-start instances
// ---------------------------------------------------------------------------
test('8. Revocation works across separate cold-start Vercel handler instances and separate Express app instances', async () => {
  const savedGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const sharedBacking = new Map<string, DurableApiKeyRecord>();
  const makeConfig = (): ApiSecurityRuntimeConfig => ({
    durableKeyStore: createTestDurableApiKeyStore(sharedBacking),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: {
      suppressConsoleTelemetry: true,
      ocrModelInvoker: async () => ({
        text: JSON.stringify({
          confidence: 95,
          shopName: 'Synthetic Coldstart Supplier',
          invoiceNumber: 'INV-CS-2',
          billDate: '2026-12-01',
          subtotal: 500,
          taxAmount: 90,
          grandTotal: 590,
        }),
      }),
    },
  });

  const synthKey1 = 'ls_live_synth_coldstart_key_aaaaaaaaaaaa';
  const synthHash1 = sha256Hex(synthKey1);
  const synthKey2 = 'ls_live_synth_coldstart_key_bbbbbbbbbbbb';
  const synthHash2 = sha256Hex(synthKey2);

  try {
    // Cold-start Vercel Instance #1 registers both keys
    const vercelInstance1 = createVercelApiHandler(makeConfig());
    const r1 = await callVercel(vercelInstance1, {
      method: 'POST',
      path: '/api/v1/keys/register',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyId: 'KEY_CS_1', keyHash: synthHash1 },
    });
    const r2 = await callVercel(vercelInstance1, {
      method: 'POST',
      path: '/api/v1/keys/register',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyId: 'KEY_CS_2', keyHash: synthHash2 },
    });
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);

    // Cold-start Vercel Instance #2 revokes key 1
    const vercelInstance2 = createVercelApiHandler(makeConfig());
    const rev1 = await callVercel(vercelInstance2, {
      method: 'POST',
      path: '/api/v1/keys/revoke',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyHash: synthHash1 },
    });
    assert.equal(rev1.status, 200);

    // Brand-new Cold-start Vercel Instance #3 AND fresh Express instance reject key 1 and accept key 2
    const vercelInstance3 = createVercelApiHandler(makeConfig());
    await withExpressServer(makeConfig(), async (callExpressFresh) => {
      const k1Req: HttpTestRequest = {
        method: 'POST',
        path: '/api/v1/extract',
        headers: { Authorization: `Bearer ${synthKey1}` },
        body: { fileName: 'synth.pdf', embeddedText: 'Invoice INV-CS-1' },
      };
      const k2Req: HttpTestRequest = {
        method: 'POST',
        path: '/api/v1/extract',
        headers: { Authorization: `Bearer ${synthKey2}` },
        body: { fileName: 'synth.pdf', embeddedText: 'Invoice INV-CS-2' },
      };

      assert.equal((await callVercel(vercelInstance3, k1Req)).status, 403);
      assert.equal((await callExpressFresh(k1Req)).status, 403);
      assert.equal((await callVercel(vercelInstance3, k2Req)).status, 200);
      assert.equal((await callExpressFresh(k2Req)).status, 200);

      // Express revokes all remaining keys for User A
      const revAll = await callExpressFresh({
        method: 'POST',
        path: '/api/v1/keys/revoke-all',
        headers: { Authorization: 'Bearer tok-user-a-verified' },
        body: {},
      });
      assert.equal(revAll.status, 200);
      assert.equal(revAll.body?.revokedCount, 1);

      // Cold-start Vercel Instance #4 rejects key 2 immediately
      const vercelInstance4 = createVercelApiHandler(makeConfig());
      assert.equal((await callVercel(vercelInstance4, k2Req)).status, 403);
    });
  } finally {
    if (savedGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = savedGeminiKey;
    }
  }
});

// ---------------------------------------------------------------------------
// 9. Durable store unavailable or throwing fails closed (503) on both runtimes
// ---------------------------------------------------------------------------
test('9. Unconfigured or failing durable store returns fail-closed 503 on both Express and Vercel', async () => {
  const configs: Array<{ label: string; config: ApiSecurityRuntimeConfig }> = [
    {
      label: 'default_unconfigured',
      config: {
        durableKeyStore: createUnavailableDurableApiKeyStore(),
        verifyIdToken: mockVerifyIdToken,
        firebaseProjectId: 'test-project',
      },
    },
    {
      label: 'throwing_backend',
      config: {
        durableKeyStore: createThrowingDurableStore(),
        verifyIdToken: mockVerifyIdToken,
        firebaseProjectId: 'test-project',
      },
    },
  ];

  const synthKey = 'ls_live_synth_failclosed_44444444444444444';
  const synthHash = sha256Hex(synthKey);

  for (const { label, config } of configs) {
    const vercelHandler = createVercelApiHandler(config);
    await withExpressServer(config, async (callExpress) => {
      const probes: Array<{ req: HttpTestRequest; expectedCode: string }> = [
        {
          req: {
            method: 'POST',
            path: '/api/v1/extract',
            headers: { Authorization: `Bearer ${synthKey}` },
            body: { fileName: 'synth.pdf', embeddedText: 'Invoice INV-503' },
          },
          expectedCode: 'PUBLIC_API_KEY_STORE_UNAVAILABLE',
        },
        {
          req: {
            method: 'POST',
            path: '/api/v1/keys/register',
            headers: { Authorization: 'Bearer tok-user-a-verified' },
            body: { keyId: 'KEY_503', keyHash: synthHash },
          },
          expectedCode: 'DURABLE_KEY_STORE_UNAVAILABLE',
        },
        {
          req: {
            method: 'POST',
            path: '/api/v1/keys/revoke',
            headers: { Authorization: 'Bearer tok-user-a-verified' },
            body: { keyHash: synthHash },
          },
          expectedCode: 'DURABLE_KEY_STORE_UNAVAILABLE',
        },
        {
          req: {
            method: 'POST',
            path: '/api/v1/keys/revoke-all',
            headers: { Authorization: 'Bearer tok-user-a-verified' },
            body: {},
          },
          expectedCode: 'DURABLE_KEY_STORE_UNAVAILABLE',
        },
      ];

      for (const { req, expectedCode } of probes) {
        const [expRes, verRes] = await Promise.all([
          callExpress(req),
          callVercel(vercelHandler, req),
        ]);
        assert.equal(expRes.status, 503, `Express (${label}) ${req.path} must fail closed with 503`);
        assert.equal(verRes.status, 503, `Vercel (${label}) ${req.path} must fail closed with 503`);
        assert.equal(expRes.body?.error?.code, expectedCode);
        assert.equal(verRes.body?.error?.code, expectedCode);
      }
    });
  }
});

// ---------------------------------------------------------------------------
// 10. Account deletion reports partial_failure when server revocation fails & completes on retry
// ---------------------------------------------------------------------------
test('10. Account deletion never reports completed when API-key revocation fails, retains key/root docs for retry, and completes once revocation succeeds', async () => {
  const synthKey = 'ls_live_synth_delete_flow_555555555555555';
  const synthHash = sha256Hex(synthKey);

  const state = {
    profileExists: true,
    bills: new Map([['bill_1', true]]),
    apiKeys: new Map([['KEY_DEL_1', synthHash]]),
  };

  const adapter: FirestoreAccountDeletionAdapter = {
    listClientIds: async () => ['client_default'],
    listClientBillIds: async () => Array.from(state.bills.keys()),
    deleteClientBill: async (_u, _c, id) => {
      state.bills.delete(id);
    },
    listClientDocumentIds: async () => [],
    deleteClientDocument: async () => {},
    deleteClientDoc: async () => {},
    listLegacyBillIds: async () => [],
    deleteLegacyBill: async () => {},
    listLegacyDocumentIds: async () => [],
    deleteLegacyDocument: async () => {},
    listTeamMemberIds: async () => [],
    deleteTeamMember: async () => {},
    listApiKeys: async () =>
      Array.from(state.apiKeys.entries()).map(([id, keyHash]) => ({ id, keyHash })),
    deleteApiKey: async (_u, id) => {
      state.apiKeys.delete(id);
    },
    deleteUserProfile: async () => {
      state.profileExists = false;
    },
  };

  // 10a. Attempt 1: Server revocation fails with 503 (durable store unavailable)
  const unavailableVercel = createVercelApiHandler({
    durableKeyStore: createUnavailableDurableApiKeyStore(),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  });

  let memoryCleared = false;
  const firstAttempt = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    storage: null,
    onClearMemoryState: () => {
      memoryCleared = true;
    },
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'synth_user_a',
        actorEmailVerified: true,
        targetUserId: 'synth_user_a',
        adapter,
        requireApiKeyRevocation: true,
        revokeApiKeyHash: async (keyHash) => {
          const res = await callVercel(unavailableVercel, {
            method: 'POST',
            path: '/api/v1/keys/revoke',
            headers: { Authorization: 'Bearer tok-user-a-verified' },
            body: { keyHash },
          });
          if (res.status < 200 || res.status >= 300) {
            const err = new Error(res.body?.error?.message || 'Revocation unavailable') as Error & {
              code: string;
            };
            err.code = res.status === 503 ? 'unavailable' : 'unknown';
            throw err;
          }
        },
      }),
  });

  assert.equal(firstAttempt.status, 'partial_failure');
  assert.equal(firstAttempt.retryable, true);
  assert.equal(firstAttempt.memoryCleared, false);
  assert.equal(memoryCleared, false);
  assert.equal(firstAttempt.firestoreDeleted.bills, 1);
  assert.equal(firstAttempt.firestoreDeleted.apiKeys, 0);
  assert.equal(firstAttempt.firestoreDeleted.userProfileDeleted, false);
  assert.equal(state.apiKeys.has('KEY_DEL_1'), true, 'Firestore apiKey doc must stay intact until revoked');
  assert.equal(state.profileExists, true, 'User root profile must stay intact until all keys are revoked');
  assert.ok(firstAttempt.failures.some((f) => f.scope === 'api_keys' && f.code === 'unavailable'));

  const firstSummary = formatAccountDeletionSummary(firstAttempt, true);
  assert.match(firstSummary, /Partial deletion/i);
  assert.doesNotMatch(firstSummary, new RegExp(synthHash, 'i'));
  assert.doesNotMatch(firstSummary, /ls_live_/i);

  // 10b. Attempt 2 (Retry): Durable store is configured; key was registered, now revoked & purged cleanly
  const sharedBacking = new Map<string, DurableApiKeyRecord>();
  const workingConfig: ApiSecurityRuntimeConfig = {
    durableKeyStore: createTestDurableApiKeyStore(sharedBacking),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  };
  const workingVercel = createVercelApiHandler(workingConfig);

  const seedReg = await callVercel(workingVercel, {
    method: 'POST',
    path: '/api/v1/keys/register',
    headers: { Authorization: 'Bearer tok-user-a-verified' },
    body: { keyId: 'KEY_DEL_1', keyHash: synthHash },
  });
  assert.equal(seedReg.status, 200);

  const retryAttempt = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    storage: null,
    onClearMemoryState: () => {
      memoryCleared = true;
    },
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'synth_user_a',
        actorEmailVerified: true,
        targetUserId: 'synth_user_a',
        adapter,
        requireApiKeyRevocation: true,
        revokeApiKeyHash: async (keyHash) => {
          const res = await callVercel(workingVercel, {
            method: 'POST',
            path: '/api/v1/keys/revoke',
            headers: { Authorization: 'Bearer tok-user-a-verified' },
            body: { keyHash },
          });
          if (res.status < 200 || res.status >= 300) {
            throw new Error('Revocation failed');
          }
        },
      }),
  });

  assert.equal(retryAttempt.status, 'completed');
  assert.equal(retryAttempt.retryable, false);
  assert.equal(retryAttempt.memoryCleared, true);
  assert.equal(memoryCleared, true);
  assert.equal(retryAttempt.firestoreDeleted.apiKeys, 1);
  assert.equal(retryAttempt.firestoreDeleted.userProfileDeleted, true);
  assert.equal(state.apiKeys.size, 0);
  assert.equal(state.profileExists, false);

  // Confirmed: the deleted user's API key is rejected (403) on /api/v1/extract
  const postDeleteExtract = await callVercel(workingVercel, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { Authorization: `Bearer ${synthKey}` },
    body: { fileName: 'synth.pdf', embeddedText: 'Invoice INV-POST-DEL' },
  });
  assert.equal(postDeleteExtract.status, 403);
});

// ---------------------------------------------------------------------------
// 11. Zero leakage of private invoice data or key hashes across all public error responses
// ---------------------------------------------------------------------------
test('11. No private invoice data, tokens, or API-key hashes appear in any public or error response', async () => {
  const secretKey = 'ls_live_synth_never_echo_6666666666666666';
  const secretHash = sha256Hex(secretKey);
  const secretToken = 'tok-forged-secret-token-xyz';
  const secretInvoiceMarker = 'CONFIDENTIAL_SYNTH_GSTIN_27AAAAA0000A1Z5';

  const vercelHandler = createVercelApiHandler({
    durableKeyStore: createUnavailableDurableApiKeyStore(),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  });

  const probes: HttpTestRequest[] = [
    { method: 'GET', path: '/api/nosql/store' },
    {
      method: 'POST',
      path: '/api/v1/extract',
      headers: { Authorization: `Bearer ${secretKey}` },
      body: { fileName: 'secret.pdf', embeddedText: secretInvoiceMarker },
    },
    {
      method: 'POST',
      path: '/api/v1/keys/register',
      headers: { Authorization: `Bearer ${secretToken}` },
      body: { keyHash: secretHash },
    },
    {
      method: 'POST',
      path: '/api/v1/keys/revoke',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyHash: secretHash },
    },
    {
      method: 'POST',
      path: '/api/extract-document',
      headers: { Authorization: `Bearer ${secretKey}` },
      body: { fileName: 'secret.pdf', embeddedText: secretInvoiceMarker },
    },
  ];

  await withExpressServer(
    {
      durableKeyStore: createUnavailableDurableApiKeyStore(),
      verifyIdToken: mockVerifyIdToken,
      firebaseProjectId: 'test-project',
    },
    async (callExpress) => {
      for (const reqSpec of probes) {
        const [expRes, verRes] = await Promise.all([
          callExpress(reqSpec),
          callVercel(vercelHandler, reqSpec),
        ]);
        for (const res of [expRes, verRes]) {
          assert.equal(res.rawText.includes(secretKey), false, 'Must never echo raw API key');
          assert.equal(res.rawText.includes(secretHash), false, 'Must never echo SHA-256 keyHash');
          assert.equal(res.rawText.includes(secretToken), false, 'Must never echo bearer token');
          assert.equal(
            res.rawText.includes(secretInvoiceMarker),
            false,
            'Must never echo invoice content in auth/error responses'
          );
        }
      }
    }
  );
});

// ---------------------------------------------------------------------------
// 12. Express vs. Vercel security behavior equivalence matrix
// ---------------------------------------------------------------------------
test('12. Express and Vercel runtimes return identical status codes and error codes across all security routes', async () => {
  const backing = new Map<string, DurableApiKeyRecord>();
  const config: ApiSecurityRuntimeConfig = {
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
  };
  const vercelHandler = createVercelApiHandler(config);

  const matrix: HttpTestRequest[] = [
    { method: 'GET', path: '/api/nosql/store' },
    { method: 'POST', path: '/api/nosql/store', body: { bills: [] } },
    { method: 'POST', path: '/api/v1/extract', body: { fileName: 'a.pdf', embeddedText: 'x' } },
    {
      method: 'POST',
      path: '/api/v1/extract',
      headers: { Authorization: 'Bearer ls_live_nonexistent_0000' },
      body: { fileName: 'a.pdf', embeddedText: 'x' },
    },
    { method: 'GET', path: '/api/v1/keys/register' },
    { method: 'POST', path: '/api/v1/keys/register', body: { keyHash: 'bad' } },
    {
      method: 'POST',
      path: '/api/v1/keys/register',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyHash: 'not-a-sha256-hex' },
    },
    {
      method: 'POST',
      path: '/api/v1/keys/revoke',
      headers: { Authorization: 'Bearer tok-user-a-verified' },
      body: { keyHash: 'not-a-sha256-hex' },
    },
    {
      method: 'POST',
      path: '/api/extract-document',
      body: { fileName: 'a.jpg', embeddedText: 'x' },
    },
    {
      method: 'POST',
      path: '/api/extract-document',
      headers: { Authorization: 'Bearer ls_live_wrong_endpoint' },
      body: { fileName: 'a.jpg', embeddedText: 'x' },
    },
  ];

  await withExpressServer(config, async (callExpress) => {
    for (const reqSpec of matrix) {
      const [expRes, verRes] = await Promise.all([
        callExpress(reqSpec),
        callVercel(vercelHandler, reqSpec),
      ]);
      assert.equal(
        expRes.status,
        verRes.status,
        `Status mismatch for ${reqSpec.method} ${reqSpec.path}: Express=${expRes.status} vs Vercel=${verRes.status}`
      );
      assert.equal(
        expRes.body?.error?.code,
        verRes.body?.error?.code,
        `Error code mismatch for ${reqSpec.method} ${reqSpec.path}`
      );
    }
  });
});
