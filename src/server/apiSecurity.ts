import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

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
  reason = 'Durable server-side API key storage is not configured. Configure Firebase Admin Firestore IAM or a managed durable store before enabling public REST API keys.'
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
}

/**
 * Authorizes POST /api/extract-document for the internal browser OCR workflow
 * (signed-in workspace scanner, guest workspace scanner, and homepage demo),
 * keeping it strictly separate from public REST API key authentication.
 */
export async function authorizeBrowserExtractRequest(
  req: GenericHttpRequest,
  config?: {
    verifyIdToken?: FirebaseIdTokenVerifier;
    firebaseProjectId?: string;
  }
): Promise<{ allowed: true; mode: 'firebase_user' | 'same_origin_browser'; uid?: string } | { allowed: false; response: ApiSecurityResponse }> {
  const bearer = extractBearerToken(req.headers);
  const projectId = config?.firebaseProjectId ?? resolveFirebaseProjectId();
  const verifier = config?.verifyIdToken ?? verifyFirebaseIdTokenDefault;

  // If a Bearer token is supplied, it MUST be a valid Firebase ID token (reject forged tokens & raw API keys)
  if (bearer) {
    if (bearer.startsWith('ls_live_')) {
      return {
        allowed: false,
        response: {
          status: 403,
          body: {
            success: false,
            error: {
              code: 'USE_PUBLIC_REST_ENDPOINT',
              message: 'API keys must be sent to POST /api/v1/extract, not /api/extract-document.',
            },
          },
        },
      };
    }

    const verified = await verifier(bearer, projectId);
    if (!verified) {
      return {
        allowed: false,
        response: {
          status: 401,
          body: {
            success: false,
            error: {
              code: 'INVALID_AUTH_TOKEN',
              message: 'Invalid or expired authentication session. Please sign in again.',
            },
          },
        },
      };
    }

    return { allowed: true, mode: 'firebase_user', uid: verified.uid };
  }

  // Otherwise permit verified same-origin browser requests from the web workspace or homepage demo
  const clientMarker = getHeaderValue(req.headers, 'x-ca-saarthi-client').toLowerCase();
  const isKnownClient = clientMarker === 'web-workspace' || clientMarker === 'web-demo';

  const secFetchSite = getHeaderValue(req.headers, 'sec-fetch-site').toLowerCase();
  const hostHeader = (
    getHeaderValue(req.headers, 'x-forwarded-host') || getHeaderValue(req.headers, 'host')
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  const originHeader = getHeaderValue(req.headers, 'origin');
  const refererHeader = getHeaderValue(req.headers, 'referer');

  let originMatchesHost = false;
  if (hostHeader && (originHeader || refererHeader)) {
    try {
      const sourceUrl = new URL(originHeader || refererHeader);
      originMatchesHost = sourceUrl.host.toLowerCase() === hostHeader;
    } catch {
      originMatchesHost = false;
    }
  }

  const isSameOrigin = secFetchSite === 'same-origin' || originMatchesHost;

  if (isKnownClient && isSameOrigin) {
    return { allowed: true, mode: 'same_origin_browser' };
  }

  return {
    allowed: false,
    response: {
      status: 401,
      body: {
        success: false,
        error: {
          code: 'BROWSER_SESSION_REQUIRED',
          message:
            'Browser OCR requests must originate from the CA Saarthi AI workspace or include a valid Firebase ID token. For programmatic access, use POST /api/v1/extract with an API key.',
        },
      },
    },
  };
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
  durableKeyStore: createUnavailableDurableApiKeyStore(),
  verifyIdToken: verifyFirebaseIdTokenDefault,
};
