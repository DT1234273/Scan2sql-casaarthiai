import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  authorizeExtractDocumentRequest,
  createDefaultOcrQuotaStore,
  type ExtractAuthorizationResult,
  type OcrQuotaStore,
  type OcrSecurityRuntimeOptions,
} from './ocrSecurity.js';

export * from './ocrSecurity.js';

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export type FirebaseIdTokenVerifier = (
  idToken: string,
  expectedProjectId: string
) => Promise<VerifiedFirebaseToken | null>;

export interface DurableApiKeyRecord {
  keyHash: string;
  keyId: string;
  keyPrefix: string;
  label: string;
  ownerUid: string;
  status: 'active' | 'revoked';
  createdAt: string;
  revokedAt?: string;
}

export type DurableKeyLookupResult =
  | { outcome: 'active'; record: DurableApiKeyRecord }
  | { outcome: 'invalid_or_revoked' }
  | { outcome: 'store_unavailable'; reason: string };

export type DurableKeyMutationResult =
  | { outcome: 'ok'; revokedCount?: number }
  | { outcome: 'forbidden'; reason: string }
  | { outcome: 'not_found' }
  | { outcome: 'store_unavailable'; reason: string };

export interface DurableApiKeyStore {
  readonly isConfigured: boolean;
  readonly backendName: string;
  validateActiveKey: (keyHash: string) => Promise<DurableKeyLookupResult>;
  registerKey: (params: {
    ownerUid: string;
    keyId: string;
    keyHash: string;
    keyPrefix: string;
    label: string;
  }) => Promise<DurableKeyMutationResult>;
  revokeKey: (params: {
    ownerUid: string;
    keyHash?: string;
    keyId?: string;
  }) => Promise<DurableKeyMutationResult>;
  revokeAllKeysForOwner: (ownerUid: string) => Promise<DurableKeyMutationResult>;
}

export interface ApiSecurityResponse {
  status: number;
  headers?: Record<string, string>;
  body: Record<string, unknown>;
}

export interface GenericHttpRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;
let cachedFirebaseProjectId: string | null = null;

export function resolveFirebaseProjectId(): string {
  const fromEnv = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  if (fromEnv) return fromEnv;
  if (cachedFirebaseProjectId !== null) return cachedFirebaseProjectId;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: unknown;
      };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        cachedFirebaseProjectId = parsed.projectId.trim();
        return cachedFirebaseProjectId;
      }
    }
  } catch {
    // Ignore file read failures; fail closed if projectId cannot be resolved.
  }
  cachedFirebaseProjectId = '';
  return '';
}

export function getHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) return String(v[0] || '').trim();
      return String(v || '').trim();
    }
  }
  return '';
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX_REGEX.test(value);
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const raw = Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAtMs > now) {
    return cachedCerts.certs;
  }

  try {
    const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL);
    if (!res.ok) return null;
    const certs = (await res.json()) as Record<string, string>;
    if (!certs || typeof certs !== 'object') return null;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
    cachedCerts = {
      certs,
      expiresAtMs: now + maxAgeSec * 1000,
    };
    return certs;
  } catch {
    return null;
  }
}

/**
 * Cryptographically verifies a Firebase Auth RS256 ID token against Google's
 * official SecureToken X.509 public certificates (requires no GCP IAM).
 */
export async function verifyFirebaseIdTokenDefault(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseToken | null> {
  if (!idToken || !expectedProjectId) return null;
  const segments = idToken.split('.');
  if (segments.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = segments;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return null;

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  const authTime = Number(payload.auth_time);
  const aud = String(payload.aud || '');
  const iss = String(payload.iss || '');
  const sub = String(payload.sub || '');

  if (!Number.isFinite(exp) || exp <= nowSec) return null;
  if (!Number.isFinite(iat) || iat > nowSec + 300) return null;
  if (Number.isFinite(authTime) && authTime > nowSec + 300) return null;
  if (aud !== expectedProjectId) return null;
  if (iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
  if (!sub || !VALID_ID_REGEX.test(sub)) return null;

  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs?.[header.kid];
  if (!certPem) return null;

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const paddedSig = sigB64.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (paddedSig.length % 4)) % 4;
    const sigBuf = Buffer.from(paddedSig + '='.repeat(padLen), 'base64');
    const valid = verifier.verify(certPem, sigBuf);
    if (!valid) return null;
  } catch {
    return null;
  }

  return {
    uid: sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: payload.email_verified === true,
  };
}

/**
 * Default fail-closed durable store used when no verified server-side durable
 * store (Firebase Admin Firestore IAM or managed KV/SQL) is configured.
 * Never falls back to /tmp or local nosql_store.json.
 */
export function createUnavailableDurableApiKeyStore(
  reason = 'Durable server-side API key storage is not configured. Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN before enabling public REST API keys.'
): DurableApiKeyStore {
  return {
    isConfigured: false,
    backendName: 'unconfigured_fail_closed',
    validateActiveKey: async () => ({ outcome: 'store_unavailable', reason }),
    registerKey: async () => ({ outcome: 'store_unavailable', reason }),
    revokeKey: async () => ({ outcome: 'store_unavailable', reason }),
    revokeAllKeysForOwner: async () => ({ outcome: 'store_unavailable', reason }),
  };
}

const API_KEY_HASH_PREFIX = 'apikey:hash:';
const API_KEY_OWNER_SET_PREFIX = 'apikey:owner:';
const API_KEY_ID_INDEX_PREFIX = 'apikey:id:';
const UPSTASH_TIMEOUT_MS = 3000;

const LUA_REGISTER_API_KEY = `
local existing = redis.call('GET', KEYS[1])
if existing then
  local ok, parsed = pcall(cjson.decode, existing)
  if not ok or type(parsed) ~= 'table' then
    return 'ERR_CORRUPT'
  end
  if parsed.ownerUid ~= ARGV[1] then
    return 'FORBIDDEN'
  end
end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SADD', KEYS[2], ARGV[3])
redis.call('SET', KEYS[3], ARGV[3])
return 'OK'
`;

const LUA_REVOKE_API_KEY = `
local existing = redis.call('GET', KEYS[1])
if not existing then
  return 'NOT_FOUND'
end
local ok, parsed = pcall(cjson.decode, existing)
if not ok or type(parsed) ~= 'table' then
  return 'ERR_CORRUPT'
end
if parsed.ownerUid ~= ARGV[1] then
  return 'FORBIDDEN'
end
if parsed.status == 'revoked' then
  return 'ALREADY_REVOKED'
end
parsed.status = 'revoked'
parsed.revokedAt = ARGV[2]
redis.call('SET', KEYS[1], cjson.encode(parsed))
return 'REVOKED'
`;

function validateUpstashRestUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const isHttps = parsed.protocol === 'https:';
  const isLocalLoopbackHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (!isHttps && !isLocalLoopbackHttp) {
    return null;
  }
  return trimmed.replace(/\/+$/, '');
}

/**
 * Durable Upstash Redis REST API-key store.
 * Stores only SHA-256 key hashes and minimal metadata (never raw API keys or PII).
 * Uses atomic Lua scripts to prevent cross-user ownership races.
 * Fails closed (`store_unavailable`) on invalid URL, timeout, HTTP error, or Redis error.
 */
export function createUpstashRedisApiKeyStore(
  restUrl: string,
  restToken: string
): DurableApiKeyStore {
  const cleanUrl = validateUpstashRestUrl(restUrl);
  const cleanToken = String(restToken || '').trim();
  if (!cleanUrl || !cleanToken) {
    return createUnavailableDurableApiKeyStore(
      'Invalid UPSTASH_REDIS_REST_URL or missing UPSTASH_REDIS_REST_TOKEN.'
    );
  }
  const endpointUrl = cleanUrl;

  const unavailableReason =
    'Durable Upstash Redis API key store is unreachable or returned an error. Failing closed.';

  async function runCommand(
    command: Array<string | number>
  ): Promise<{ ok: true; result: unknown } | { ok: false }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTASH_TIMEOUT_MS);
    try {
      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) return { ok: false };
      const json = (await res.json()) as { result?: unknown; error?: string };
      if (!json || typeof json !== 'object') return { ok: false };
      if (typeof json.error === 'string' && json.error.length > 0) return { ok: false };
      return { ok: true, result: json.result };
    } catch {
      clearTimeout(timeout);
      return { ok: false };
    }
  }

  async function runPipeline(
    commands: Array<Array<string | number>>
  ): Promise<{ ok: true; results: Array<{ result?: unknown; error?: string }> } | { ok: false }> {
    if (commands.length === 0) return { ok: true, results: [] };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTASH_TIMEOUT_MS);
    try {
      const res = await fetch(`${cleanUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(commands),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) return { ok: false };
      const json = await res.json();
      if (!Array.isArray(json) || json.length !== commands.length) return { ok: false };
      const items = json as Array<{ result?: unknown; error?: string }>;
      if (items.some((item) => !item || typeof item !== 'object' || (typeof item.error === 'string' && item.error.length > 0))) {
        return { ok: false };
      }
      return { ok: true, results: items };
    } catch {
      clearTimeout(timeout);
      return { ok: false };
    }
  }

  function parseRecord(raw: unknown): DurableApiKeyRecord | null {
    if (typeof raw !== 'string' || !raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<DurableApiKeyRecord>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !isValidSha256Hex(parsed.keyHash) ||
        typeof parsed.ownerUid !== 'string' ||
        !parsed.ownerUid ||
        typeof parsed.keyId !== 'string' ||
        !parsed.keyId ||
        (parsed.status !== 'active' && parsed.status !== 'revoked')
      ) {
        return null;
      }
      return {
        keyHash: parsed.keyHash,
        keyId: parsed.keyId,
        keyPrefix: typeof parsed.keyPrefix === 'string' ? parsed.keyPrefix : 'ls_live_',
        label: typeof parsed.label === 'string' ? parsed.label : 'CA Saarthi AI API Key',
        ownerUid: parsed.ownerUid,
        status: parsed.status,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
        ...(typeof parsed.revokedAt === 'string' ? { revokedAt: parsed.revokedAt } : {}),
      };
    } catch {
      return null;
    }
  }

  return {
    isConfigured: true,
    backendName: 'upstash_redis_rest',
    validateActiveKey: async (keyHash) => {
      if (!isValidSha256Hex(keyHash)) {
        return { outcome: 'invalid_or_revoked' };
      }
      const res = await runCommand(['GET', `${API_KEY_HASH_PREFIX}${keyHash}`]);
      if (!res.ok) {
        return { outcome: 'store_unavailable', reason: unavailableReason };
      }
      if (res.result === null || res.result === undefined) {
        return { outcome: 'invalid_or_revoked' };
      }
      const record = parseRecord(res.result);
      if (!record || record.keyHash !== keyHash || record.status !== 'active') {
        return { outcome: 'invalid_or_revoked' };
      }
      return { outcome: 'active', record };
    },
    registerKey: async ({ ownerUid, keyId, keyHash, keyPrefix, label }) => {
      if (!isValidSha256Hex(keyHash) || !VALID_ID_REGEX.test(ownerUid) || !VALID_ID_REGEX.test(keyId)) {
        return { outcome: 'forbidden', reason: 'Invalid key identifier or owner identifier.' };
      }
      const record: DurableApiKeyRecord = {
        keyHash,
        keyId,
        keyPrefix: String(keyPrefix || 'ls_live_').slice(0, 24),
        label: String(label || 'CA Saarthi AI API Key').slice(0, 120),
        ownerUid,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      const res = await runCommand([
        'EVAL',
        LUA_REGISTER_API_KEY,
        3,
        `${API_KEY_HASH_PREFIX}${keyHash}`,
        `${API_KEY_OWNER_SET_PREFIX}${ownerUid}`,
        `${API_KEY_ID_INDEX_PREFIX}${ownerUid}:${keyId}`,
        ownerUid,
        JSON.stringify(record),
        keyHash,
      ]);
      if (!res.ok) {
        return { outcome: 'store_unavailable', reason: unavailableReason };
      }
      if (res.result === 'FORBIDDEN') {
        return { outcome: 'forbidden', reason: 'Key hash belongs to another account.' };
      }
      if (res.result !== 'OK') {
        return { outcome: 'store_unavailable', reason: unavailableReason };
      }
      return { outcome: 'ok' };
    },
    revokeKey: async ({ ownerUid, keyHash, keyId }) => {
      if (!VALID_ID_REGEX.test(ownerUid)) {
        return { outcome: 'forbidden', reason: 'Invalid owner identifier.' };
      }
      let targetHash = keyHash && isValidSha256Hex(keyHash) ? keyHash : '';
      if (!targetHash && keyId && VALID_ID_REGEX.test(keyId)) {
        const lookup = await runCommand(['GET', `${API_KEY_ID_INDEX_PREFIX}${ownerUid}:${keyId}`]);
        if (!lookup.ok) {
          return { outcome: 'store_unavailable', reason: unavailableReason };
        }
        if (typeof lookup.result === 'string' && isValidSha256Hex(lookup.result)) {
          targetHash = lookup.result;
        }
      }
      if (!targetHash) {
        return { outcome: 'not_found' };
      }
      const res = await runCommand([
        'EVAL',
        LUA_REVOKE_API_KEY,
        1,
        `${API_KEY_HASH_PREFIX}${targetHash}`,
        ownerUid,
        new Date().toISOString(),
      ]);
      if (!res.ok) {
        return { outcome: 'store_unavailable', reason: unavailableReason };
      }
      if (res.result === 'NOT_FOUND') return { outcome: 'not_found' };
      if (res.result === 'FORBIDDEN') {
        return { outcome: 'forbidden', reason: 'Cross-user key revocation is forbidden.' };
      }
      if (res.result === 'ALREADY_REVOKED') return { outcome: 'ok', revokedCount: 0 };
      if (res.result === 'REVOKED') return { outcome: 'ok', revokedCount: 1 };
      return { outcome: 'store_unavailable', reason: unavailableReason };
    },
    revokeAllKeysForOwner: async (ownerUid) => {
      if (!VALID_ID_REGEX.test(ownerUid)) {
        return { outcome: 'forbidden', reason: 'Invalid owner identifier.' };
      }
      const membersRes = await runCommand(['SMEMBERS', `${API_KEY_OWNER_SET_PREFIX}${ownerUid}`]);
      if (!membersRes.ok) {
        return { outcome: 'store_unavailable', reason: unavailableReason };
      }
      const rawHashes = Array.isArray(membersRes.result) ? membersRes.result : [];
      const validHashes = rawHashes.filter((h): h is string => isValidSha256Hex(h));
      if (validHashes.length === 0) {
        return { outcome: 'ok', revokedCount: 0 };
      }
      const nowIso = new Date().toISOString();
      const commands = validHashes.map((hash) => [
        'EVAL',
        LUA_REVOKE_API_KEY,
        1,
        `${API_KEY_HASH_PREFIX}${hash}`,
        ownerUid,
        nowIso,
      ]);
      const pipeRes = await runPipeline(commands);
      if (!pipeRes.ok) {
        return { outcome: 'store_unavailable', reason: unavailableReason };
      }
      let revokedCount = 0;
      for (const item of pipeRes.results) {
        if (item.result === 'REVOKED') revokedCount += 1;
      }
      return { outcome: 'ok', revokedCount };
    },
  };
}

/**
 * Dynamically resolves the durable API-key store from runtime environment variables
 * (using the repository's existing Upstash Redis REST infrastructure).
 * Fails closed (`store_unavailable`) whenever Upstash Redis is unconfigured.
 */
export function createDefaultDurableApiKeyStore(): DurableApiKeyStore {
  const resolveStore = (): DurableApiKeyStore => {
    const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim();
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    if (url && token) {
      return createUpstashRedisApiKeyStore(url, token);
    }
    return createUnavailableDurableApiKeyStore();
  };

  return {
    get isConfigured() {
      return resolveStore().isConfigured;
    },
    get backendName() {
      return resolveStore().backendName;
    },
    validateActiveKey: (keyHash) => resolveStore().validateActiveKey(keyHash),
    registerKey: (params) => resolveStore().registerKey(params),
    revokeKey: (params) => resolveStore().revokeKey(params),
    revokeAllKeysForOwner: (ownerUid) => resolveStore().revokeAllKeysForOwner(ownerUid),
  };
}

/**
 * Checks Public REST API rate limit using durable Upstash Redis when configured,
 * falling back to the provided instance-local limiter only when no durable store
 * is configured (e.g., local test harnesses). Fails closed (`store_unavailable`) if
 * a configured durable store is unreachable.
 */
export async function checkPublicApiRateLimit(params: {
  keyHash: string;
  maxPerMinute: number;
  quotaStore?: OcrQuotaStore;
  fallbackLocalCheck: (keyHash: string) => { allowed: boolean; remaining: number; resetInSec: number };
}): Promise<
  | { allowed: true; remaining: number; resetInSec: number; durable: boolean }
  | { allowed: false; status: 429; remaining: 0; resetInSec: number; durable: boolean }
  | { allowed: false; status: 503; reason: string }
> {
  const store = params.quotaStore ?? createDefaultOcrQuotaStore();
  if (!store.isConfigured) {
    const local = params.fallbackLocalCheck(params.keyHash);
    if (!local.allowed) {
      return { allowed: false, status: 429, remaining: 0, resetInSec: local.resetInSec, durable: false };
    }
    return { allowed: true, remaining: local.remaining, resetInSec: local.resetInSec, durable: false };
  }

  try {
    const bucketId = `pubapi_${sha256Hex(`pubapi:${params.keyHash}`).slice(0, 24)}`;
    const res = await store.consumeUserRateLimit({
      uidHash: bucketId,
      maxPerMinute: params.maxPerMinute,
    });
    if (res.outcome === 'store_unavailable') {
      return { allowed: false, status: 503, reason: res.reason };
    }
    if (res.outcome === 'rate_limited') {
      return { allowed: false, status: 429, remaining: 0, resetInSec: res.resetInSec, durable: true };
    }
    if (res.outcome === 'allowed') {
      return { allowed: true, remaining: res.remainingMinute, resetInSec: res.resetInSec, durable: true };
    }
    return { allowed: false, status: 503, reason: 'Durable rate-limit store returned an unexpected outcome.' };
  } catch {
    return { allowed: false, status: 503, reason: 'Durable rate-limit store encountered an error.' };
  }
}

/**
 * In-memory durable store implementation strictly for automated regression testing
 * of cross-instance/cold-start revocation, owner isolation, and fail-closed paths.
 */
export function createTestDurableApiKeyStore(
  sharedBackingMap: Map<string, DurableApiKeyRecord> = new Map()
): DurableApiKeyStore {
  return {
    isConfigured: true,
    backendName: 'test_shared_durable_store',
    validateActiveKey: async (keyHash) => {
      const rec = sharedBackingMap.get(keyHash);
      if (!rec || rec.status !== 'active') {
        return { outcome: 'invalid_or_revoked' };
      }
      return { outcome: 'active', record: { ...rec } };
    },
    registerKey: async ({ ownerUid, keyId, keyHash, keyPrefix, label }) => {
      const existing = sharedBackingMap.get(keyHash);
      if (existing && existing.ownerUid !== ownerUid) {
        return { outcome: 'forbidden', reason: 'Key hash belongs to another account.' };
      }
      sharedBackingMap.set(keyHash, {
        keyHash,
        keyId,
        keyPrefix,
        label,
        ownerUid,
        status: 'active',
        createdAt: new Date().toISOString(),
      });
      return { outcome: 'ok' };
    },
    revokeKey: async ({ ownerUid, keyHash, keyId }) => {
      let target: DurableApiKeyRecord | undefined;
      if (keyHash) {
        target = sharedBackingMap.get(keyHash);
      } else if (keyId) {
        for (const rec of sharedBackingMap.values()) {
          if (rec.keyId === keyId && rec.ownerUid === ownerUid) {
            target = rec;
            break;
          }
        }
      }
      if (!target) {
        return { outcome: 'not_found' };
      }
      if (target.ownerUid !== ownerUid) {
        return { outcome: 'forbidden', reason: 'Cross-user key revocation is forbidden.' };
      }
      target.status = 'revoked';
      target.revokedAt = new Date().toISOString();
      sharedBackingMap.set(target.keyHash, target);
      return { outcome: 'ok', revokedCount: 1 };
    },
    revokeAllKeysForOwner: async (ownerUid) => {
      let revokedCount = 0;
      const now = new Date().toISOString();
      for (const [hash, rec] of sharedBackingMap.entries()) {
        if (rec.ownerUid === ownerUid && rec.status !== 'revoked') {
          rec.status = 'revoked';
          rec.revokedAt = now;
          sharedBackingMap.set(hash, rec);
          revokedCount += 1;
        }
      }
      return { outcome: 'ok', revokedCount };
    },
  };
}

/**
 * Disabled /api/nosql/store response: closes unauthenticated exposure of
 * API-key hashes and guest invoice/document records without deleting stored files.
 */
export function handleDisabledNoSqlStoreRequest(): ApiSecurityResponse {
  return {
    status: 410,
    headers: { 'Cache-Control': 'no-store' },
    body: {
      success: false,
      error: {
        code: 'STORE_ENDPOINT_DISABLED',
        message:
          'This endpoint is disabled. Guest workspace data is stored locally in your browser; sign in for private Firestore cloud sync.',
      },
    },
  };
}

function extractBearerToken(headers?: Record<string, string | string[] | undefined>): string {
  const authHeader = getHeaderValue(headers, 'authorization');
  if (!authHeader.toLowerCase().startsWith('bearer ')) return '';
  return authHeader.slice(7).trim();
}

function extractSubmittedApiKey(headers?: Record<string, string | string[] | undefined>): string {
  const bearer = extractBearerToken(headers);
  if (bearer) return bearer;
  return getHeaderValue(headers, 'x-api-key');
}

export interface ApiSecurityRuntimeConfig {
  durableKeyStore: DurableApiKeyStore;
  verifyIdToken?: FirebaseIdTokenVerifier;
  firebaseProjectId?: string;
  ocr?: OcrSecurityRuntimeOptions;
}

/**
 * Authorizes POST /api/extract-document strictly via either:
 *  1) Verified Firebase ID token (Authorization: Bearer <idToken>), OR
 *  2) Server-issued short-lived signed guest demo token (X-CA-Saarthi-Demo-Token)
 *     when durable quota storage and signing infrastructure are configured.
 *
 * NEVER trusts Origin, Referer, Sec-Fetch-Site, X-Forwarded-Host, cookies,
 * or X-CA-Saarthi-Client headers as authentication.
 */
export async function authorizeBrowserExtractRequest(
  req: GenericHttpRequest & { socket?: { remoteAddress?: string }; ip?: string },
  config?: {
    verifyIdToken?: FirebaseIdTokenVerifier;
    firebaseProjectId?: string;
    ocr?: OcrSecurityRuntimeOptions;
  }
): Promise<ExtractAuthorizationResult> {
  const projectId = config?.firebaseProjectId ?? resolveFirebaseProjectId();
  const verifier = config?.verifyIdToken ?? verifyFirebaseIdTokenDefault;
  return authorizeExtractDocumentRequest(req, {
    verifyIdToken: verifier,
    firebaseProjectId: projectId,
    ocrOptions: config?.ocr,
  });
}

/**
 * Authenticates POST /api/v1/extract strictly via explicit API key header and
 * the authoritative durable store. Never falls back to PUBLIC_API_SANDBOX_KEY
 * or ephemeral /tmp/local JSON files. Fails closed (503) if the durable store
 * is unavailable or unconfigured.
 */
export async function authenticatePublicExtractRequest(
  req: GenericHttpRequest,
  config: ApiSecurityRuntimeConfig
): Promise<
  | { authenticated: true; keyHash: string; ownerUid: string; keyId: string }
  | { authenticated: false; response: ApiSecurityResponse }
> {
  const rawKey = extractSubmittedApiKey(req.headers);

  if (!rawKey) {
    return {
      authenticated: false,
      response: {
        status: 403,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          error: {
            code: 'INVALID_OR_REVOKED_API_KEY',
            message:
              'An active API key is required in Authorization: Bearer <key> or x-api-key header.',
          },
        },
      },
    };
  }

  const keyHash = sha256Hex(rawKey);

  try {
    const lookup = await config.durableKeyStore.validateActiveKey(keyHash);
    if (lookup.outcome === 'store_unavailable') {
      return {
        authenticated: false,
        response: {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            error: {
              code: 'PUBLIC_API_KEY_STORE_UNAVAILABLE',
              message:
                'Public REST API extraction is temporarily unavailable because durable API key verification storage is not configured or unreachable.',
            },
          },
        },
      };
    }

    if (lookup.outcome !== 'active') {
      return {
        authenticated: false,
        response: {
          status: 403,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            error: {
              code: 'INVALID_OR_REVOKED_API_KEY',
              message: 'The provided API key is invalid, revoked, or deleted.',
            },
          },
        },
      };
    }

    return {
      authenticated: true,
      keyHash,
      ownerUid: lookup.record.ownerUid,
      keyId: lookup.record.keyId,
    };
  } catch {
    return {
      authenticated: false,
      response: {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          error: {
            code: 'PUBLIC_API_KEY_STORE_UNAVAILABLE',
            message:
              'Public REST API extraction failed closed because durable API key verification storage encountered an error.',
          },
        },
      },
    };
  }
}

/**
 * Unified authenticated handler for API key registration, single-key revocation,
 * and account-wide revocation across both Express and Vercel.
 *
 * Security invariants:
 * - Requires a valid Firebase ID token in Authorization: Bearer <idToken>.
 * - Requires email_verified === true.
 * - Derives ownerUid strictly from verifiedToken.uid (rejects mismatched body uid/ownerUid with 403).
 * - Fails closed (503) if the authoritative durable store is unavailable.
 * - Never returns key hashes or private records.
 */
export async function handleApiKeyManagementRequest(
  req: GenericHttpRequest,
  config: ApiSecurityRuntimeConfig
): Promise<ApiSecurityResponse> {
  const method = String(req.method || 'GET').toUpperCase();
  const url = String(req.url || '');

  if (method !== 'POST' && method !== 'DELETE') {
    return {
      status: 405,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Use POST or DELETE with a verified Firebase ID token.',
        },
      },
    };
  }

  const idToken = extractBearerToken(req.headers);
  if (!idToken) {
    return {
      status: 401,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        error: {
          code: 'AUTHENTICATION_REQUIRED',
          message: 'A verified Firebase ID token in Authorization: Bearer <token> is required.',
        },
      },
    };
  }

  const projectId = config.firebaseProjectId ?? resolveFirebaseProjectId();
  const verifier = config.verifyIdToken ?? verifyFirebaseIdTokenDefault;
  const verified = await verifier(idToken, projectId);

  if (!verified) {
    return {
      status: 401,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        error: {
          code: 'INVALID_AUTH_TOKEN',
          message: 'Invalid or expired Firebase ID token.',
        },
      },
    };
  }

  if (!verified.emailVerified) {
    return {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        error: {
          code: 'EMAIL_NOT_VERIFIED',
          message: 'A verified email address is required to manage API keys.',
        },
      },
    };
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
    string,
    unknown
  >;

  // Reject any attempt to specify a different owner UID in the request body
  const bodyUid = typeof body.uid === 'string' ? body.uid.trim() : '';
  const bodyOwnerUid = typeof body.ownerUid === 'string' ? body.ownerUid.trim() : '';
  if (
    (bodyUid && bodyUid !== verified.uid) ||
    (bodyOwnerUid && bodyOwnerUid !== verified.uid)
  ) {
    return {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        error: {
          code: 'CROSS_USER_OPERATION_FORBIDDEN',
          message: 'You can only manage API keys owned by your authenticated account.',
        },
      },
    };
  }

  const ownerUid = verified.uid;
  const actionRaw = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
  const isRevokeAll =
    actionRaw === 'revoke_all' ||
    url.includes('/api/v1/keys/revoke-all') ||
    (method === 'DELETE' && !body.keyHash && !body.keyId);
  const isSingleRevoke =
    !isRevokeAll &&
    (actionRaw === 'revoke' || url.includes('/api/v1/keys/revoke') || method === 'DELETE');

  try {
    if (isRevokeAll) {
      const res = await config.durableKeyStore.revokeAllKeysForOwner(ownerUid);
      if (res.outcome === 'store_unavailable') {
        return {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            error: {
              code: 'DURABLE_KEY_STORE_UNAVAILABLE',
              message:
                'Could not confirm API key revocation because durable key storage is unavailable.',
            },
          },
        };
      }
      if (res.outcome === 'forbidden') {
        return {
          status: 403,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            error: { code: 'FORBIDDEN', message: res.reason },
          },
        };
      }
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        body: { success: true, revokedCount: res.outcome === 'ok' ? res.revokedCount ?? 0 : 0 },
      };
    }

    if (isSingleRevoke) {
      const keyHash = typeof body.keyHash === 'string' ? body.keyHash.trim().toLowerCase() : '';
      const keyId = typeof body.keyId === 'string' ? body.keyId.trim() : '';
      if (!isValidSha256Hex(keyHash) && (!keyId || !VALID_ID_REGEX.test(keyId))) {
        return {
          status: 400,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            error: {
              code: 'INVALID_KEY_IDENTIFIER',
              message: 'A valid 64-character SHA-256 keyHash or keyId is required to revoke a key.',
            },
          },
        };
      }

      const res = await config.durableKeyStore.revokeKey({
        ownerUid,
        keyHash: isValidSha256Hex(keyHash) ? keyHash : undefined,
        keyId: keyId && VALID_ID_REGEX.test(keyId) ? keyId : undefined,
      });

      if (res.outcome === 'store_unavailable') {
        return {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            error: {
              code: 'DURABLE_KEY_STORE_UNAVAILABLE',
              message:
                'Could not confirm API key revocation because durable key storage is unavailable.',
            },
          },
        };
      }
      if (res.outcome === 'forbidden') {
        return {
          status: 403,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            error: {
              code: 'CROSS_USER_OPERATION_FORBIDDEN',
              message: 'You cannot revoke an API key owned by another account.',
            },
          },
        };
      }
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: true,
          revokedCount: res.outcome === 'ok' ? res.revokedCount ?? 1 : 0,
        },
      };
    }

    // Key registration (POST /api/v1/keys/register)
    const keyHash = typeof body.keyHash === 'string' ? body.keyHash.trim().toLowerCase() : '';
    if (!isValidSha256Hex(keyHash)) {
      return {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          error: {
            code: 'INVALID_KEY_HASH',
            message: 'A valid 64-character lowercase SHA-256 keyHash is required.',
          },
        },
      };
    }

    const rawKeyId = typeof body.keyId === 'string' ? body.keyId.trim() : '';
    const keyId = rawKeyId && VALID_ID_REGEX.test(rawKeyId) ? rawKeyId : `KEY_${Date.now()}`;
    const keyPrefix =
      typeof body.keyPrefix === 'string' && body.keyPrefix.trim()
        ? body.keyPrefix.trim().slice(0, 24)
        : 'ls_live_';
    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim().slice(0, 120)
        : typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 120)
        : 'CA Saarthi AI API Key';

    const res = await config.durableKeyStore.registerKey({
      ownerUid,
      keyId,
      keyHash,
      keyPrefix,
      label,
    });

    if (res.outcome === 'store_unavailable') {
      return {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          error: {
            code: 'DURABLE_KEY_STORE_UNAVAILABLE',
            message:
              'API key registration is disabled until durable server-side key storage is configured.',
          },
        },
      };
    }

    if (res.outcome === 'forbidden') {
      return {
        status: 403,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          error: {
            code: 'CROSS_USER_OPERATION_FORBIDDEN',
            message: 'Key registration conflict with another account.',
          },
        },
      };
    }

    return {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: { success: true },
    };
  } catch {
    return {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        error: {
          code: 'DURABLE_KEY_STORE_UNAVAILABLE',
          message: 'Durable API key storage encountered an error. Operation failed closed.',
        },
      },
    };
  }
}

export const defaultApiSecurityConfig: ApiSecurityRuntimeConfig = {
  durableKeyStore: createDefaultDurableApiKeyStore(),
  verifyIdToken: verifyFirebaseIdTokenDefault,
};
