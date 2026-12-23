import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createExpressApiApp } from '../server';
import { createVercelApiHandler } from '../api/index';
import {
  checkPublicApiRateLimit,
  createDefaultDurableApiKeyStore,
  createTestDurableApiKeyStore,
  createUpstashRedisApiKeyStore,
  sha256Hex,
  type ApiSecurityRuntimeConfig,
  type DurableApiKeyRecord,
  type FirebaseIdTokenVerifier,
} from '../src/server/apiSecurity';
import {
  createTestDurableQuotaStore,
  createUpstashRedisQuotaStore,
  type OcrQuotaStore,
} from '../src/server/ocrSecurity';
import {
  validateBillsForTallyExport,
} from '../src/tallyAndExports';
import { DEFAULT_TALLY_SETTINGS } from '../src/caWorkspaceTypes';

const SYNTH_TOKENS: Record<string, { uid: string; email: string; emailVerified: boolean }> = {
  'tok-owner-a': { uid: 'owner_a', email: 'a@example.test', emailVerified: true },
  'tok-owner-b': { uid: 'owner_b', email: 'b@example.test', emailVerified: true },
};

const mockVerifyIdToken: FirebaseIdTokenVerifier = async (token: string) => {
  return SYNTH_TOKENS[token] ?? null;
};

interface MockUpstashState {
  kv: Map<string, string>;
  sets: Map<string, Set<string>>;
  expectedToken: string;
  forceHttpStatus?: number;
  forceRedisError?: string;
  seenBodies: string[];
}

function execMockRedisCommand(
  state: MockUpstashState,
  cmd: Array<string | number>
): { result?: unknown; error?: string } {
  if (state.forceRedisError) {
    return { error: state.forceRedisError };
  }
  const op = String(cmd[0] || '').toUpperCase();
  if (op === 'GET') {
    const key = String(cmd[1]);
    return { result: state.kv.has(key) ? state.kv.get(key)! : null };
  }
  if (op === 'SMEMBERS') {
    const key = String(cmd[1]);
    return { result: Array.from(state.sets.get(key) || []) };
  }
  if (op === 'INCR') {
    const key = String(cmd[1]);
    const next = Number(state.kv.get(key) || '0') + 1;
    state.kv.set(key, String(next));
    return { result: next };
  }
  if (op === 'EXPIRE') {
    return { result: 1 };
  }
  if (op === 'EVAL') {
    const script = String(cmd[1] || '');
    const numKeys = Number(cmd[2] || 0);
    const keys = cmd.slice(3, 3 + numKeys).map(String);
    const args = cmd.slice(3 + numKeys).map(String);

    if (script.includes("redis.call('SADD'")) {
      const [hashKey, ownerSetKey, idIndexKey] = keys;
      const [ownerUid, recordJson, keyHash] = args;
      const existing = state.kv.get(hashKey);
      if (existing) {
        try {
          const parsed = JSON.parse(existing) as { ownerUid?: string };
          if (parsed.ownerUid !== ownerUid) {
            return { result: 'FORBIDDEN' };
          }
        } catch {
          return { result: 'ERR_CORRUPT' };
        }
      }
      state.kv.set(hashKey, recordJson);
      if (!state.sets.has(ownerSetKey)) state.sets.set(ownerSetKey, new Set());
      state.sets.get(ownerSetKey)!.add(keyHash);
      state.kv.set(idIndexKey, keyHash);
      return { result: 'OK' };
    }

    if (script.includes("parsed.status = 'revoked'")) {
      const [hashKey] = keys;
      const [ownerUid, revokedAt] = args;
      const existing = state.kv.get(hashKey);
      if (!existing) return { result: 'NOT_FOUND' };
      try {
        const parsed = JSON.parse(existing) as {
          ownerUid?: string;
          status?: string;
          revokedAt?: string;
        };
        if (parsed.ownerUid !== ownerUid) return { result: 'FORBIDDEN' };
        if (parsed.status === 'revoked') return { result: 'ALREADY_REVOKED' };
        parsed.status = 'revoked';
        parsed.revokedAt = revokedAt;
        state.kv.set(hashKey, JSON.stringify(parsed));
        return { result: 'REVOKED' };
      } catch {
        return { result: 'ERR_CORRUPT' };
      }
    }
  }
  return { error: `ERR unsupported mock command ${op}` };
}

async function withMockUpstashServer<T>(
  initialToken: string,
  fn: (ctx: { url: string; state: MockUpstashState }) => Promise<T>
): Promise<T> {
  const state: MockUpstashState = {
    kv: new Map(),
    sets: new Map(),
    expectedToken: initialToken,
    seenBodies: [],
  };

  const server = http.createServer((req, res) => {
    const auth = String(req.headers.authorization || '');
    if (auth !== `Bearer ${state.expectedToken}`) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'WRONGPASS invalid credentials' }));
      return;
    }
    if (state.forceHttpStatus) {
      res.statusCode = state.forceHttpStatus;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Injected HTTP error' }));
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      state.seenBodies.push(raw);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      try {
        const parsed = JSON.parse(raw);
        if ((req.url || '').startsWith('/pipeline') && Array.isArray(parsed)) {
          const out = parsed.map((cmd) => execMockRedisCommand(state, cmd));
          res.end(JSON.stringify(out));
          return;
        }
        if (Array.isArray(parsed)) {
          res.end(JSON.stringify(execMockRedisCommand(state, parsed)));
          return;
        }
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid command payload' }));
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    return await fn({ url: `http://127.0.0.1:${port}`, state });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function callVercel(
  handler: ReturnType<typeof createVercelApiHandler>,
  reqSpec: { method: string; path: string; headers?: Record<string, string>; body?: unknown }
) {
  let status = 200;
  const headers: Record<string, string> = {};
  let body: any = null;
  const req = {
    method: reqSpec.method,
    url: reqSpec.path,
    headers: Object.fromEntries(
      Object.entries(reqSpec.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    ),
    body: reqSpec.body,
  };
  const res = {
    setHeader(name: string, val: string) {
      headers[name.toLowerCase()] = String(val);
    },
    status(code: number) {
      status = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
    send(payload: unknown) {
      body = payload;
      return res;
    },
  };
  await handler(req, res);
  return { status, headers, body, rawText: JSON.stringify(body ?? {}) };
}

test('1. Upstash Redis API key store supports full lifecycle, owner isolation, keyId revocation, and never persists raw keys', async () => {
  await withMockUpstashServer('synth-upstash-token-secret', async ({ url, state }) => {
    const store = createUpstashRedisApiKeyStore(url, 'synth-upstash-token-secret');
    assert.equal(store.isConfigured, true);
    assert.equal(store.backendName, 'upstash_redis_rest');

    const rawKeyA1 = 'ls_live_synth_upstash_a1_0000000000000000';
    const hashA1 = sha256Hex(rawKeyA1);
    const rawKeyA2 = 'ls_live_synth_upstash_a2_1111111111111111';
    const hashA2 = sha256Hex(rawKeyA2);
    const rawKeyB1 = 'ls_live_synth_upstash_b1_2222222222222222';
    const hashB1 = sha256Hex(rawKeyB1);

    // Register A1, A2, B1
    assert.deepEqual(
      await store.registerKey({
        ownerUid: 'owner_a',
        keyId: 'KEY_A1',
        keyHash: hashA1,
        keyPrefix: 'ls_live_synth_',
        label: 'Owner A Primary',
      }),
      { outcome: 'ok' }
    );
    assert.deepEqual(
      await store.registerKey({
        ownerUid: 'owner_a',
        keyId: 'KEY_A2',
        keyHash: hashA2,
        keyPrefix: 'ls_live_synth_',
        label: 'Owner A Secondary',
      }),
      { outcome: 'ok' }
    );
    assert.deepEqual(
      await store.registerKey({
        ownerUid: 'owner_b',
        keyId: 'KEY_B1',
        keyHash: hashB1,
        keyPrefix: 'ls_live_synth_',
        label: 'Owner B Key',
      }),
      { outcome: 'ok' }
    );

    // Validate active
    const lookupA1 = await store.validateActiveKey(hashA1);
    assert.equal(lookupA1.outcome, 'active');
    if (lookupA1.outcome === 'active') {
      assert.equal(lookupA1.record.ownerUid, 'owner_a');
      assert.equal(lookupA1.record.keyId, 'KEY_A1');
    }

    // Raw keys must never be sent to or persisted in Redis
    const allSent = state.seenBodies.join('\n');
    assert.equal(allSent.includes(rawKeyA1), false);
    assert.equal(allSent.includes(rawKeyA2), false);
    assert.equal(allSent.includes(rawKeyB1), false);

    // Cross-user overwrite and revoke rejected
    const hijack = await store.registerKey({
      ownerUid: 'owner_b',
      keyId: 'KEY_HIJACK',
      keyHash: hashA1,
      keyPrefix: 'ls_live_',
      label: 'Hijack',
    });
    assert.equal(hijack.outcome, 'forbidden');

    const crossRevoke = await store.revokeKey({ ownerUid: 'owner_b', keyHash: hashA1 });
    assert.equal(crossRevoke.outcome, 'forbidden');

    // Revoke A1 by keyId only
    assert.deepEqual(
      await store.revokeKey({ ownerUid: 'owner_a', keyId: 'KEY_A1' }),
      { outcome: 'ok', revokedCount: 1 }
    );
    assert.deepEqual(await store.validateActiveKey(hashA1), { outcome: 'invalid_or_revoked' });

    // Re-revoking is idempotent (revokedCount: 0)
    assert.deepEqual(
      await store.revokeKey({ ownerUid: 'owner_a', keyHash: hashA1 }),
      { outcome: 'ok', revokedCount: 0 }
    );

    // Revoke-all for Owner A revokes only A2 and leaves Owner B active
    assert.deepEqual(await store.revokeAllKeysForOwner('owner_a'), {
      outcome: 'ok',
      revokedCount: 1,
    });
    assert.deepEqual(await store.validateActiveKey(hashA2), { outcome: 'invalid_or_revoked' });
    assert.equal((await store.validateActiveKey(hashB1)).outcome, 'active');
  });
});

test('2. Upstash Redis API key store and quota store fail closed on HTTP 500, HTTP 200 Redis error, invalid URL, and missing env vars', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
  try {
    // Missing env vars
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const defaultStore = createDefaultDurableApiKeyStore();
    assert.equal(defaultStore.isConfigured, false);
    assert.equal(
      (await defaultStore.validateActiveKey(sha256Hex('ls_live_missing'))).outcome,
      'store_unavailable'
    );

    // Non-HTTPS external URL rejected
    const insecureStore = createUpstashRedisApiKeyStore('http://evil.example.test', 'tok');
    assert.equal(insecureStore.isConfigured, false);
    assert.equal(
      (await insecureStore.validateActiveKey(sha256Hex('ls_live_insecure'))).outcome,
      'store_unavailable'
    );

    await withMockUpstashServer('synth-token-failclosed', async ({ url, state }) => {
      const apiKeyStore = createUpstashRedisApiKeyStore(url, 'synth-token-failclosed');
      const quotaStore = createUpstashRedisQuotaStore(url, 'synth-token-failclosed');

      // HTTP 500 -> store_unavailable
      state.forceHttpStatus = 500;
      assert.equal(
        (await apiKeyStore.validateActiveKey(sha256Hex('ls_live_500'))).outcome,
        'store_unavailable'
      );
      assert.equal(
        (await quotaStore.consumeGuestQuota({ ipHash: 'ip1', maxPerMinute: 2, maxPerDay: 3 })).outcome,
        'store_unavailable'
      );

      // HTTP 200 with item-level Redis error -> MUST fail closed (never default counters to 0!)
      state.forceHttpStatus = undefined;
      state.forceRedisError = 'ERR max daily request limit exceeded';
      assert.equal(
        (await apiKeyStore.validateActiveKey(sha256Hex('ls_live_redis_err'))).outcome,
        'store_unavailable'
      );
      assert.equal(
        (await quotaStore.consumeGuestQuota({ ipHash: 'ip1', maxPerMinute: 2, maxPerDay: 3 })).outcome,
        'store_unavailable'
      );
      assert.equal(
        (await quotaStore.consumeUserRateLimit({ uidHash: 'u1', maxPerMinute: 30 })).outcome,
        'store_unavailable'
      );
    });
  } finally {
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
  }
});

test('3. Default durable store resolves env vars lazily across Vercel and Express and enforces durable 30 req/min rate limit', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevGemini = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    await withMockUpstashServer('synth-token-live-env', async ({ url }) => {
      process.env.UPSTASH_REDIS_REST_URL = url;
      process.env.UPSTASH_REDIS_REST_TOKEN = 'synth-token-live-env';

      const config: ApiSecurityRuntimeConfig = {
        durableKeyStore: createDefaultDurableApiKeyStore(),
        verifyIdToken: mockVerifyIdToken,
        firebaseProjectId: 'test-project',
        ocr: {
          suppressConsoleTelemetry: true,
          ocrModelInvoker: async () => ({
            text: JSON.stringify({
              confidence: 92,
              shopName: 'Synthetic Supplier',
              invoiceNumber: 'INV-UPSTASH-1',
              billDate: '2026-12-01',
              subtotal: 100,
              taxAmount: 18,
              grandTotal: 118,
            }),
          }),
        },
      };

      const vercelA = createVercelApiHandler(config);
      const vercelB = createVercelApiHandler(config);
      const rawKey = 'ls_live_synth_cross_runtime_999999999999';
      const keyHash = sha256Hex(rawKey);

      const regRes = await callVercel(vercelA, {
        method: 'POST',
        path: '/api/v1/keys/register',
        headers: { authorization: 'Bearer tok-owner-a' },
        body: { keyId: 'KEY_CROSS_1', keyHash, keyPrefix: 'ls_live_synth_', label: 'Cross Runtime' },
      });
      assert.equal(regRes.status, 200);

      // Verify separate Express app authenticates the key registered via Vercel A
      const expressApp = createExpressApiApp(config);
      const expressServer = http.createServer(expressApp);
      await new Promise<void>((resolve) => expressServer.listen(0, '127.0.0.1', () => resolve()));
      const { port } = expressServer.address() as AddressInfo;
      try {
        const expRes = await fetch(`http://127.0.0.1:${port}/api/v1/extract`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${rawKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ fileName: 'synth.pdf', embeddedText: 'Tax Invoice INV-1' }),
        });
        assert.equal(expRes.status, 200);
        assert.equal(expRes.headers.get('x-ratelimit-limit'), '30');

        // Revoke via Vercel B and confirm Express rejects immediately
        const revRes = await callVercel(vercelB, {
          method: 'POST',
          path: '/api/v1/keys/revoke',
          headers: { authorization: 'Bearer tok-owner-a' },
          body: { keyId: 'KEY_CROSS_1' },
        });
        assert.equal(revRes.status, 200);

        const expAfterRev = await fetch(`http://127.0.0.1:${port}/api/v1/extract`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${rawKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ fileName: 'synth.pdf', embeddedText: 'Tax Invoice INV-1' }),
        });
        assert.equal(expAfterRev.status, 403);
      } finally {
        await new Promise<void>((resolve) => expressServer.close(() => resolve()));
      }
    });
  } finally {
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});

test('4. Durable Public REST API rate limit enforces 30 req/min across separate instances and fails closed (503) if store errors', async () => {
  const sharedCounters = new Map<string, number>();
  const sharedQuotaStore = createTestDurableQuotaStore(sharedCounters);
  const backing = new Map<string, DurableApiKeyRecord>();
  const rawKey = 'ls_live_synth_ratelimit_1234567890123456';
  const keyHash = sha256Hex(rawKey);
  backing.set(keyHash, {
    keyHash,
    keyId: 'KEY_RL_1',
    keyPrefix: 'ls_live_synth_',
    label: 'RL Key',
    ownerUid: 'owner_a',
    status: 'active',
    createdAt: new Date().toISOString(),
  });

  // Verify helper directly across alternating checks
  for (let i = 0; i < 30; i += 1) {
    const ok = await checkPublicApiRateLimit({
      keyHash,
      maxPerMinute: 30,
      quotaStore: sharedQuotaStore,
      fallbackLocalCheck: () => ({ allowed: true, remaining: 29, resetInSec: 60 }),
    });
    assert.equal(ok.allowed, true, `Request ${i + 1} should be allowed`);
    if (ok.allowed) assert.equal(ok.durable, true);
  }
  const blocked = await checkPublicApiRateLimit({
    keyHash,
    maxPerMinute: 30,
    quotaStore: sharedQuotaStore,
    fallbackLocalCheck: () => ({ allowed: true, remaining: 29, resetInSec: 60 }),
  });
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) assert.equal(blocked.status, 429);

  // Verify Vercel handler returns 503 when configured durable rate-limit store is unavailable
  const failingQuotaStore: OcrQuotaStore = {
    isConfigured: true,
    backendName: 'failing_quota_store',
    consumeGuestQuota: async () => ({ outcome: 'store_unavailable', reason: 'down' }),
    consumeUserRateLimit: async () => ({ outcome: 'store_unavailable', reason: 'down' }),
  };
  const vercelHandler = createVercelApiHandler({
    durableKeyStore: createTestDurableApiKeyStore(backing),
    verifyIdToken: mockVerifyIdToken,
    firebaseProjectId: 'test-project',
    ocr: { durableQuotaStore: failingQuotaStore, suppressConsoleTelemetry: true },
  });
  const rl503 = await callVercel(vercelHandler, {
    method: 'POST',
    path: '/api/v1/extract',
    headers: { authorization: `Bearer ${rawKey}` },
    body: { fileName: 'synth.pdf', embeddedText: 'Tax Invoice INV-RL' },
  });
  assert.equal(rl503.status, 503);
  assert.equal(rl503.body?.error?.code, 'PUBLIC_API_RATE_LIMIT_UNAVAILABLE');
});

test('5. Tally onlyExportApprovedBills compares approvalStatus case-insensitively while blocking non-approved bills', () => {
  const baseBill = {
    id: 'bill_base',
    fileName: 'inv.pdf',
    shopName: 'Synthetic Supplier',
    sellerGstin: '27AABCU9603R1ZM',
    buyerName: 'Synthetic Buyer',
    buyerGstin: '27AABCU9603R1ZM',
    invoiceNumber: 'INV-001',
    billDate: '2026-12-01',
    placeOfSupply: 'Maharashtra (27)',
    voucherType: 'Purchase',
    paymentMode: 'Credit',
    subtotal: 1000,
    cgstAmount: 90,
    sgstAmount: 90,
    igstAmount: 0,
    taxAmount: 180,
    discountAmount: 0,
    grandTotal: 1180,
    confidence: 95,
    rawText: '',
    createdAt: '2026-12-01',
    items: [],
    extraHeaderFields: {},
  };

  const settings = { ...DEFAULT_TALLY_SETTINGS, onlyExportApprovedBills: true };

  // Approved variations must pass
  for (const status of ['Approved', 'approved', ' APPROVED ', undefined]) {
    const res = validateBillsForTallyExport(
      [{ ...baseBill, id: `b_${String(status)}`, ...(status !== undefined ? { approvalStatus: status } : {}) } as any],
      settings
    );
    assert.equal(res.validBills.length, 1, `Expected status "${String(status)}" to pass`);
    assert.equal(res.blockedIssues.length, 0);
  }

  // Non-approved statuses must remain blocked with original label preserved
  for (const status of ['Pending Review', 'pending_review', 'Rejected', 'rejected']) {
    const res = validateBillsForTallyExport(
      [{ ...baseBill, id: `b_${status}`, approvalStatus: status } as any],
      settings
    );
    assert.equal(res.validBills.length, 0, `Expected status "${status}" to be blocked`);
    assert.equal(res.blockedIssues.length, 1);
    assert.match(res.blockedIssues[0].reasons[0], new RegExp(`"${status}"`));
  }
});
