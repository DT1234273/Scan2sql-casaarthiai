import crypto from 'crypto';
import type {
  ApiSecurityResponse,
  FirebaseIdTokenVerifier,
  GenericHttpRequest,
} from './apiSecurity.js';

// ---------------------------------------------------------------------------
// Constants & Bounded Limits
// ---------------------------------------------------------------------------
export const GUEST_MAX_PAYLOAD_BYTES = 4 * 1024 * 1024; // 4 MB strict guest cap
export const GUEST_MAX_IMAGES = 1;
export const GUEST_RATE_LIMIT_MAX_PER_MIN = 2;
export const GUEST_DAILY_QUOTA_MAX = 3;
export const GUEST_MAX_CONCURRENCY = 2; // 1-2 concurrent guest requests per instance

export const AUTH_MAX_PAYLOAD_BYTES = 15 * 1024 * 1024; // 15 MB authenticated cap
export const AUTH_MAX_IMAGES = 10; // Preserves legitimate authenticated multi-page OCR
export const AUTH_RATE_LIMIT_MAX_PER_MIN = 30;
export const AUTH_MAX_CONCURRENCY = 3; // Per-UID concurrent OCR requests per instance

export const DEMO_TOKEN_TTL_SECONDS = 300; // 5 minutes short-lived server-signed token
export const DEMO_TOKEN_MIN_SECRET_LENGTH = 32;
export const DEMO_TOKEN_ISSUE_RATE_MAX_PER_MIN = 10;
export const OCR_MODEL_TIMEOUT_MS = 11_000;
export const OCR_CANDIDATE_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type OcrAuthMode = 'firebase_user' | 'guest_demo' | 'api_key' | 'unauthenticated';

export type OcrQuotaOutcome =
  | 'allowed'
  | 'rate_limited'
  | 'daily_quota_exceeded'
  | 'concurrency_limited'
  | 'store_unavailable'
  | 'auth_rejected'
  | 'payload_rejected'
  | 'model_fallback'
  | 'skipped';

export interface OcrSecurityTelemetryEvent {
  timestamp: string;
  endpoint: '/api/extract-document' | '/api/demo/token' | '/api/v1/extract';
  authMode: OcrAuthMode;
  httpStatus: number;
  quotaOutcome: OcrQuotaOutcome;
  durationMs: number;
  anonId: string;
}

export type QuotaConsumeResult =
  | {
      outcome: 'allowed';
      remainingMinute: number;
      remainingDaily?: number;
      resetInSec: number;
    }
  | {
      outcome: 'rate_limited';
      resetInSec: number;
    }
  | {
      outcome: 'daily_quota_exceeded';
      resetInSec: number;
    }
  | {
      outcome: 'store_unavailable';
      reason: string;
    };

export interface OcrQuotaStore {
  readonly isConfigured: boolean;
  readonly backendName: string;
  consumeGuestQuota: (params: {
    ipHash: string;
    maxPerMinute: number;
    maxPerDay: number;
    nowMs?: number;
  }) => Promise<QuotaConsumeResult>;
  consumeUserRateLimit: (params: {
    uidHash: string;
    maxPerMinute: number;
    nowMs?: number;
  }) => Promise<QuotaConsumeResult>;
}

export type TurnstileTokenVerifier = (
  token: string,
  remoteIp: string
) => Promise<{ success: boolean }>;

export interface OcrModelInvocationParams {
  model: string;
  parts: Array<Record<string, unknown>>;
  timeoutMs: number;
}

export type OcrModelInvoker = (
  params: OcrModelInvocationParams
) => Promise<{ text: string }>;

export interface OcrSecurityRuntimeOptions {
  /**
   * Durable cross-instance quota store (e.g., Upstash Redis REST).
   * When unconfigured, guest cloud OCR fails closed and falls back to local Tesseract.
   */
  durableQuotaStore?: OcrQuotaStore;
  /**
   * Server-side HMAC signing secret for short-lived guest demo tokens (min 32 chars).
   * Falls back to process.env.DEMO_TOKEN_SECRET. Never hardcoded; if missing, guest cloud OCR fails closed.
   */
  demoTokenSecret?: string;
  /**
   * Optional Cloudflare Turnstile secret/verifier for /api/demo/token.
   */
  turnstileSecretKey?: string;
  verifyTurnstileToken?: TurnstileTokenVerifier;
  /**
   * Trusted proxy mode for client IP extraction.
   * - 'none': ignore X-Forwarded-For completely; use socket remoteAddress.
   * - 'vercel': trust Vercel Edge Network x-vercel-forwarded-for / x-real-ip.
   * - 'hops': read X-Forwarded-For from the right using trustedProxyHops.
   */
  trustProxyMode?: 'none' | 'vercel' | 'hops';
  trustedProxyHops?: number;
  /**
   * Configurable limits (defaults enforced strictly).
   */
  guestMaxPerMinute?: number;
  guestDailyQuota?: number;
  guestMaxConcurrency?: number;
  userMaxPerMinute?: number;
  userMaxConcurrency?: number;
  demoTokenTtlSec?: number;
  /**
   * Optional clock override for deterministic expiration/quota testing.
   */
  nowMs?: () => number;
  /**
   * Injectable instance concurrency tracker & user limiter (keeps test instances isolated).
   */
  concurrencyTracker?: InstanceConcurrencyTracker;
  instanceUserRateLimiter?: InstanceRateLimiter;
  instanceTokenIssueLimiter?: InstanceRateLimiter;
  /**
   * Privacy-safe telemetry hook (never includes invoice text, images, tokens, or PII).
   */
  onTelemetry?: (event: OcrSecurityTelemetryEvent) => void;
  suppressConsoleTelemetry?: boolean;
  /**
   * Injectable Gemini model invoker for deterministic testing without external network calls.
   */
  ocrModelInvoker?: OcrModelInvoker;
}

export interface ExtendedHttpRequest extends GenericHttpRequest {
  socket?: { remoteAddress?: string };
  ip?: string;
}

export interface AuthorizedExtractContext {
  allowed: true;
  mode: 'firebase_user' | 'guest_demo';
  uid?: string;
  anonId: string;
  ipHash: string;
  maxPayloadBytes: number;
  maxImages: number;
}

export interface RejectedExtractContext {
  allowed: false;
  authMode: OcrAuthMode;
  quotaOutcome: OcrQuotaOutcome;
  anonId: string;
  response: ApiSecurityResponse;
}

export type ExtractAuthorizationResult = AuthorizedExtractContext | RejectedExtractContext;

export interface ExtractReservationResult {
  allowed: true;
  headers: Record<string, string>;
  release: () => void;
  normalizedImages: Array<{ mimeType: string; data: string }>;
  trimmedEmbeddedText: string;
  fileName: string;
}

export interface ExtractReservationRejected {
  allowed: false;
  quotaOutcome: OcrQuotaOutcome;
  response: ApiSecurityResponse;
}

// ---------------------------------------------------------------------------
// Privacy-Safe Telemetry & Hashing Helpers
// ---------------------------------------------------------------------------
const PROCESS_TELEMETRY_SALT = crypto.randomBytes(16).toString('hex');

function getHeader(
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

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function anonymizeIdentifier(rawId: string, secretSalt?: string): string {
  if (!rawId) return 'anonymous';
  const salt = secretSalt || PROCESS_TELEMETRY_SALT;
  return crypto
    .createHmac('sha256', salt)
    .update(rawId, 'utf8')
    .digest('hex')
    .slice(0, 12);
}

export function emitOcrSecurityTelemetry(
  event: Omit<OcrSecurityTelemetryEvent, 'timestamp'>,
  options?: OcrSecurityRuntimeOptions
): OcrSecurityTelemetryEvent {
  const safeEvent: OcrSecurityTelemetryEvent = {
    timestamp: new Date().toISOString(),
    endpoint: event.endpoint,
    authMode: event.authMode,
    httpStatus: event.httpStatus,
    quotaOutcome: event.quotaOutcome,
    durationMs: Math.max(0, Math.round(event.durationMs)),
    anonId: String(event.anonId || 'anonymous').slice(0, 16),
  };

  if (options?.onTelemetry) {
    try {
      options.onTelemetry(safeEvent);
    } catch {
      // Telemetry callbacks must never break request handling
    }
  }

  if (!options?.suppressConsoleTelemetry && process.env.NODE_ENV !== 'test') {
    console.info('[OCR_SECURITY_TELEMETRY]', JSON.stringify(safeEvent));
  }

  return safeEvent;
}

// ---------------------------------------------------------------------------
// Trusted Proxy Client IP Extraction (Never Trusts Arbitrary X-Forwarded-For/Host)
// ---------------------------------------------------------------------------
function normalizeIpAddress(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  // Strip IPv6-mapped IPv4 prefix
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  // Reject absurdly long or non-IP garbage
  if (trimmed.length > 64 || !/^[0-9a-fA-F:.,\s]+$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function resolveTrustedClientIp(
  req: ExtendedHttpRequest,
  options?: OcrSecurityRuntimeOptions
): string {
  const explicitMode = options?.trustProxyMode;
  const envTrustHopsRaw = Number(process.env.TRUST_PROXY_HOPS || '0');
  const envTrustHops =
    Number.isInteger(envTrustHopsRaw) && envTrustHopsRaw > 0 && envTrustHopsRaw <= 5
      ? envTrustHopsRaw
      : 0;

  let mode: 'none' | 'vercel' | 'hops' = explicitMode ?? 'none';
  let hops = options?.trustedProxyHops ?? envTrustHops;

  if (!explicitMode) {
    if (process.env.VERCEL === '1') {
      mode = 'vercel';
    } else if (hops > 0) {
      mode = 'hops';
    } else if (process.env.K_SERVICE) {
      // Google Cloud Run single trusted load balancer hop
      mode = 'hops';
      hops = 1;
    } else {
      mode = 'none';
    }
  }

  if (mode === 'vercel') {
    // Vercel Edge overwrites x-vercel-forwarded-for with the true client IP (unspoofable on Vercel Edge)
    const vercelXff = getHeader(req.headers, 'x-vercel-forwarded-for');
    if (vercelXff) {
      const parts = vercelXff
        .split(',')
        .map((p) => normalizeIpAddress(p))
        .filter(Boolean);
      if (parts.length > 0) {
        return parts[parts.length - 1];
      }
    }
    const realIp = normalizeIpAddress(getHeader(req.headers, 'x-real-ip'));
    if (realIp) return realIp;
  } else if (mode === 'hops' && hops > 0) {
    const xff = getHeader(req.headers, 'x-forwarded-for');
    if (xff) {
      const parts = xff
        .split(',')
        .map((p) => normalizeIpAddress(p))
        .filter(Boolean);
      if (parts.length > 0) {
        // Rightmost-hop extraction: ignores client-prepended spoofed X-Forwarded-For entries
        const targetIndex = Math.max(0, parts.length - hops);
        return parts[targetIndex];
      }
    }
  }

  // Direct socket remoteAddress (ignores arbitrary X-Forwarded-For headers when proxy is untrusted)
  const socketIp = normalizeIpAddress(req.socket?.remoteAddress || '');
  if (socketIp) return socketIp;

  const reqIp = normalizeIpAddress(req.ip || '');
  if (reqIp) return reqIp;

  return 'unknown_client';
}

// ---------------------------------------------------------------------------
// Instance-Local Concurrency & Rate Limit Trackers
// (Explicitly instance-local; NEVER presented as globally consistent serverless quotas)
// ---------------------------------------------------------------------------
export class InstanceConcurrencyTracker {
  private guestInFlight = 0;
  private readonly userInFlight = new Map<string, number>();

  acquireGuest(maxConcurrency: number): { acquired: true; release: () => void } | { acquired: false } {
    const cap = Math.max(1, Math.min(2, maxConcurrency));
    if (this.guestInFlight >= cap) {
      return { acquired: false };
    }
    this.guestInFlight += 1;
    let released = false;
    return {
      acquired: true,
      release: () => {
        if (released) return;
        released = true;
        this.guestInFlight = Math.max(0, this.guestInFlight - 1);
      },
    };
  }

  acquireUser(
    uid: string,
    maxConcurrency: number
  ): { acquired: true; release: () => void } | { acquired: false } {
    const cap = Math.max(1, maxConcurrency);
    const current = this.userInFlight.get(uid) || 0;
    if (current >= cap) {
      return { acquired: false };
    }
    this.userInFlight.set(uid, current + 1);
    let released = false;
    return {
      acquired: true,
      release: () => {
        if (released) return;
        released = true;
        const next = Math.max(0, (this.userInFlight.get(uid) || 1) - 1);
        if (next === 0) {
          this.userInFlight.delete(uid);
        } else {
          this.userInFlight.set(uid, next);
        }
      },
    };
  }

  getGuestInFlight(): number {
    return this.guestInFlight;
  }

  getUserInFlight(uid: string): number {
    return this.userInFlight.get(uid) || 0;
  }
}

export class InstanceRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAtMs: number }>();

  consume(
    bucketKey: string,
    maxPerWindow: number,
    windowMs = 60_000,
    nowMs = Date.now()
  ): { allowed: boolean; remaining: number; resetInSec: number } {
    const existing = this.buckets.get(bucketKey);
    if (!existing || nowMs >= existing.resetAtMs) {
      this.buckets.set(bucketKey, { count: 1, resetAtMs: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, maxPerWindow - 1),
        resetInSec: Math.ceil(windowMs / 1000),
      };
    }
    if (existing.count >= maxPerWindow) {
      return {
        allowed: false,
        remaining: 0,
        resetInSec: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
      };
    }
    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, maxPerWindow - existing.count),
      resetInSec: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
    };
  }
}

const defaultConcurrencyTracker = new InstanceConcurrencyTracker();
const defaultInstanceUserRateLimiter = new InstanceRateLimiter();
const defaultInstanceTokenIssueLimiter = new InstanceRateLimiter();

// ---------------------------------------------------------------------------
// Durable Quota Store Implementations
// ---------------------------------------------------------------------------
export function createUnavailableDurableQuotaStore(
  reason = 'Durable OCR quota storage is not configured. Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (and DEMO_TOKEN_SECRET) to enable guest cloud OCR.'
): OcrQuotaStore {
  return {
    isConfigured: false,
    backendName: 'unconfigured_fail_closed',
    consumeGuestQuota: async () => ({ outcome: 'store_unavailable', reason }),
    consumeUserRateLimit: async () => ({ outcome: 'store_unavailable', reason }),
  };
}

/**
 * Durable Upstash Redis REST quota store (works identically across Express and
 * Vercel serverless instances via HTTPS pipeline without native TCP sockets).
 * Fails closed if Redis is unreachable.
 */
export function createUpstashRedisQuotaStore(
  restUrl: string,
  restToken: string
): OcrQuotaStore {
  const cleanUrl = restUrl.replace(/\/$/, '');

  async function runPipeline(
    commands: Array<Array<string | number>>
  ): Promise<Array<{ result?: unknown; error?: string }> | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${cleanUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${restToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(commands),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) return null;
      const json = await res.json();
      if (!Array.isArray(json)) return null;
      const items = json as Array<{ result?: unknown; error?: string }>;
      if (items.some((item) => !item || typeof item !== 'object' || (typeof item.error === 'string' && item.error.length > 0))) {
        return null;
      }
      return items;
    } catch {
      clearTimeout(timeout);
      return null;
    }
  }

  return {
    isConfigured: true,
    backendName: 'upstash_redis_rest',
    consumeGuestQuota: async ({ ipHash, maxPerMinute, maxPerDay, nowMs = Date.now() }) => {
      const minuteBucket = Math.floor(nowMs / 60_000);
      const dayStr = new Date(nowMs).toISOString().slice(0, 10);
      const minKey = `ocr:guest:min:${ipHash}:${minuteBucket}`;
      const dayKey = `ocr:guest:day:${ipHash}:${dayStr}`;

      const results = await runPipeline([
        ['INCR', minKey],
        ['EXPIRE', minKey, 120],
        ['INCR', dayKey],
        ['EXPIRE', dayKey, 90_000],
      ]);

      if (!results || results.length < 4) {
        return {
          outcome: 'store_unavailable',
          reason: 'Durable Redis quota store is unreachable. Failing closed for guest cloud OCR.',
        };
      }

      const minCount = Number(results[0]?.result);
      const dayCount = Number(results[2]?.result);
      if (!Number.isFinite(minCount) || !Number.isFinite(dayCount)) {
        return {
          outcome: 'store_unavailable',
          reason: 'Durable Redis quota store returned an invalid counter response.',
        };
      }
      const secondsIntoMinute = Math.floor((nowMs % 60_000) / 1000);
      const minResetSec = Math.max(1, 60 - secondsIntoMinute);

      if (dayCount > maxPerDay) {
        return { outcome: 'daily_quota_exceeded', resetInSec: 3600 };
      }
      if (minCount > maxPerMinute) {
        return { outcome: 'rate_limited', resetInSec: minResetSec };
      }

      return {
        outcome: 'allowed',
        remainingMinute: Math.max(0, maxPerMinute - minCount),
        remainingDaily: Math.max(0, maxPerDay - dayCount),
        resetInSec: minResetSec,
      };
    },
    consumeUserRateLimit: async ({ uidHash, maxPerMinute, nowMs = Date.now() }) => {
      const minuteBucket = Math.floor(nowMs / 60_000);
      const minKey = `ocr:user:min:${uidHash}:${minuteBucket}`;
      const results = await runPipeline([
        ['INCR', minKey],
        ['EXPIRE', minKey, 120],
      ]);
      if (!results || results.length < 2) {
        return {
          outcome: 'store_unavailable',
          reason: 'Durable Redis rate-limit store unreachable.',
        };
      }
      const minCount = Number(results[0]?.result);
      if (!Number.isFinite(minCount)) {
        return {
          outcome: 'store_unavailable',
          reason: 'Durable Redis rate-limit store returned an invalid counter response.',
        };
      }
      const secondsIntoMinute = Math.floor((nowMs % 60_000) / 1000);
      const resetInSec = Math.max(1, 60 - secondsIntoMinute);
      if (minCount > maxPerMinute) {
        return { outcome: 'rate_limited', resetInSec };
      }
      return {
        outcome: 'allowed',
        remainingMinute: Math.max(0, maxPerMinute - minCount),
        resetInSec,
      };
    },
  };
}

export function createDefaultOcrQuotaStore(): OcrQuotaStore {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (url && token) {
    return createUpstashRedisQuotaStore(url, token);
  }
  return createUnavailableDurableQuotaStore();
}

/**
 * Deterministic shared backing Map store strictly for automated regression testing
 * of durable per-IP rate limits, daily quotas, and Express/Vercel parity.
 */
export function createTestDurableQuotaStore(
  sharedCounters: Map<string, number> = new Map()
): OcrQuotaStore {
  return {
    isConfigured: true,
    backendName: 'test_shared_durable_quota_store',
    consumeGuestQuota: async ({ ipHash, maxPerMinute, maxPerDay, nowMs = Date.now() }) => {
      const minuteBucket = Math.floor(nowMs / 60_000);
      const dayStr = new Date(nowMs).toISOString().slice(0, 10);
      const minKey = `guest:min:${ipHash}:${minuteBucket}`;
      const dayKey = `guest:day:${ipHash}:${dayStr}`;

      const nextDay = (sharedCounters.get(dayKey) || 0) + 1;
      const nextMin = (sharedCounters.get(minKey) || 0) + 1;

      if (nextDay > maxPerDay) {
        return { outcome: 'daily_quota_exceeded', resetInSec: 3600 };
      }
      if (nextMin > maxPerMinute) {
        return { outcome: 'rate_limited', resetInSec: 60 };
      }

      sharedCounters.set(minKey, nextMin);
      sharedCounters.set(dayKey, nextDay);

      return {
        outcome: 'allowed',
        remainingMinute: Math.max(0, maxPerMinute - nextMin),
        remainingDaily: Math.max(0, maxPerDay - nextDay),
        resetInSec: 60,
      };
    },
    consumeUserRateLimit: async ({ uidHash, maxPerMinute, nowMs = Date.now() }) => {
      const minuteBucket = Math.floor(nowMs / 60_000);
      const minKey = `user:min:${uidHash}:${minuteBucket}`;
      const nextMin = (sharedCounters.get(minKey) || 0) + 1;
      if (nextMin > maxPerMinute) {
        return { outcome: 'rate_limited', resetInSec: 60 };
      }
      sharedCounters.set(minKey, nextMin);
      return {
        outcome: 'allowed',
        remainingMinute: Math.max(0, maxPerMinute - nextMin),
        resetInSec: 60,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Server-Issued Short-Lived Signed Guest Demo Tokens (HMAC-SHA256, IP-Bound)
// ---------------------------------------------------------------------------
interface DemoTokenPayload {
  v: 1;
  purpose: 'ca_saarthi_guest_demo';
  ipHash: string;
  iat: number;
  exp: number;
  jti: string;
}

function resolveDemoTokenSecret(options?: OcrSecurityRuntimeOptions): string {
  const secret = (options?.demoTokenSecret ?? process.env.DEMO_TOKEN_SECRET ?? '').trim();
  if (secret.length < DEMO_TOKEN_MIN_SECRET_LENGTH) {
    return '';
  }
  return secret;
}

function resolveQuotaStore(options?: OcrSecurityRuntimeOptions): OcrQuotaStore {
  return options?.durableQuotaStore ?? createDefaultOcrQuotaStore();
}

function computeIpHash(clientIp: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`ca_saarthi_demo_ip:${clientIp}`, 'utf8')
    .digest('hex');
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecodeToString(input: string): string | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
  } catch {
    return null;
  }
}

export function signGuestDemoToken(params: {
  clientIp: string;
  secret: string;
  ttlSec?: number;
  nowMs?: number;
}): { token: string; expiresAt: number; ipHash: string } {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const ttl = Math.max(30, Math.min(600, params.ttlSec ?? DEMO_TOKEN_TTL_SECONDS));
  const ipHash = computeIpHash(params.clientIp, params.secret);
  const payload: DemoTokenPayload = {
    v: 1,
    purpose: 'ca_saarthi_guest_demo',
    ipHash,
    iat: nowSec,
    exp: nowSec + ttl,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', params.secret)
    .update(payloadB64, 'utf8')
    .digest();
  const sigB64 = base64UrlEncode(sig);
  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt: payload.exp,
    ipHash,
  };
}

export function verifyGuestDemoToken(params: {
  token: string;
  clientIp: string;
  secret: string;
  nowMs?: number;
}): { valid: true; ipHash: string; exp: number } | { valid: false; reason: string } {
  const { token, clientIp, secret } = params;
  if (!secret || secret.length < DEMO_TOKEN_MIN_SECRET_LENGTH) {
    return { valid: false, reason: 'secret_unconfigured' };
  }
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'malformed_token' };
  }
  const [payloadB64, providedSigB64] = parts;
  const expectedSigB64 = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(payloadB64, 'utf8').digest()
  );
  if (!constantTimeStringEqual(providedSigB64, expectedSigB64)) {
    return { valid: false, reason: 'invalid_signature' };
  }

  const decoded = base64UrlDecodeToString(payloadB64);
  if (!decoded) return { valid: false, reason: 'malformed_payload' };

  let parsed: Partial<DemoTokenPayload>;
  try {
    parsed = JSON.parse(decoded) as Partial<DemoTokenPayload>;
  } catch {
    return { valid: false, reason: 'malformed_payload' };
  }

  if (parsed.v !== 1 || parsed.purpose !== 'ca_saarthi_guest_demo') {
    return { valid: false, reason: 'invalid_purpose' };
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp <= nowSec) {
    return { valid: false, reason: 'expired_token' };
  }
  if (typeof parsed.iat !== 'number' || !Number.isFinite(parsed.iat) || parsed.iat > nowSec + 30) {
    return { valid: false, reason: 'invalid_iat' };
  }
  if (parsed.exp - parsed.iat > 600) {
    return { valid: false, reason: 'ttl_exceeded' };
  }

  const expectedIpHash = computeIpHash(clientIp, secret);
  if (typeof parsed.ipHash !== 'string' || !constantTimeStringEqual(parsed.ipHash, expectedIpHash)) {
    return { valid: false, reason: 'ip_mismatch' };
  }

  return { valid: true, ipHash: expectedIpHash, exp: parsed.exp };
}

async function verifyTurnstileDefault(
  turnstileToken: string,
  remoteIp: string,
  secretKey: string
): Promise<{ success: boolean }> {
  if (!turnstileToken) return { success: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const form = new URLSearchParams();
    form.set('secret', secretKey);
    form.set('response', turnstileToken);
    if (remoteIp && remoteIp !== 'unknown_client') {
      form.set('remoteip', remoteIp);
    }
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return { success: false };
    const data = (await res.json()) as { success?: boolean };
    return { success: data?.success === true };
  } catch {
    clearTimeout(timeout);
    return { success: false };
  }
}

// ---------------------------------------------------------------------------
// POST /api/demo/token — Server-Verifiable Short-Lived Guest Demo Token Issuer
// ---------------------------------------------------------------------------
export async function handleDemoTokenRequest(
  req: ExtendedHttpRequest,
  options?: OcrSecurityRuntimeOptions
): Promise<ApiSecurityResponse> {
  const startMs = Date.now();
  const method = String(req.method || 'GET').toUpperCase();
  const clientIp = resolveTrustedClientIp(req, options);
  const anonId = anonymizeIdentifier(clientIp);

  if (method !== 'POST') {
    const resp: ApiSecurityResponse = {
      status: 405,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        needsClientOcr: true,
        fallbackReason: 'DEMO_CLOUD_UNAVAILABLE',
        error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST /api/demo/token.' },
      },
    };
    emitOcrSecurityTelemetry(
      {
        endpoint: '/api/demo/token',
        authMode: 'guest_demo',
        httpStatus: 405,
        quotaOutcome: 'auth_rejected',
        durationMs: Date.now() - startMs,
        anonId,
      },
      options
    );
    return resp;
  }

  const secret = resolveDemoTokenSecret(options);
  const quotaStore = resolveQuotaStore(options);

  // Fail closed when durable quota storage or signing secret is not configured
  if (!secret || !quotaStore.isConfigured) {
    const resp: ApiSecurityResponse = {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        needsClientOcr: true,
        fallbackReason: 'DEMO_CLOUD_UNAVAILABLE',
        error: {
          code: 'DEMO_INFRASTRUCTURE_UNAVAILABLE',
          message:
            'Guest cloud OCR demo is temporarily disabled until durable quota storage and signing infrastructure are configured. Local browser OCR remains available.',
        },
      },
    };
    emitOcrSecurityTelemetry(
      {
        endpoint: '/api/demo/token',
        authMode: 'guest_demo',
        httpStatus: 503,
        quotaOutcome: 'store_unavailable',
        durationMs: Date.now() - startMs,
        anonId,
      },
      options
    );
    return resp;
  }

  // Burst guard on token issuance per IP
  const tokenLimiter = options?.instanceTokenIssueLimiter ?? defaultInstanceTokenIssueLimiter;
  const nowMs = options?.nowMs ? options.nowMs() : Date.now();
  const issueCheck = tokenLimiter.consume(
    `demo_token:${computeIpHash(clientIp, secret)}`,
    DEMO_TOKEN_ISSUE_RATE_MAX_PER_MIN,
    60_000,
    nowMs
  );
  if (!issueCheck.allowed) {
    const resp: ApiSecurityResponse = {
      status: 429,
      headers: {
        'Cache-Control': 'no-store',
        'Retry-After': String(issueCheck.resetInSec),
      },
      body: {
        success: false,
        needsClientOcr: true,
        fallbackReason: 'DEMO_QUOTA_EXCEEDED',
      },
    };
    emitOcrSecurityTelemetry(
      {
        endpoint: '/api/demo/token',
        authMode: 'guest_demo',
        httpStatus: 429,
        quotaOutcome: 'rate_limited',
        durationMs: Date.now() - startMs,
        anonId,
      },
      options
    );
    return resp;
  }

  // Optional Turnstile verification when TURNSTILE_SECRET_KEY is configured
  const turnstileSecret = (
    options?.turnstileSecretKey ??
    process.env.TURNSTILE_SECRET_KEY ??
    ''
  ).trim();
  if (turnstileSecret || options?.verifyTurnstileToken) {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const submittedToken = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';
    const turnstileResult = options?.verifyTurnstileToken
      ? await options.verifyTurnstileToken(submittedToken, clientIp)
      : await verifyTurnstileDefault(submittedToken, clientIp, turnstileSecret);

    if (!turnstileResult.success) {
      const resp: ApiSecurityResponse = {
        status: 403,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          needsClientOcr: true,
          fallbackReason: 'DEMO_VERIFICATION_FAILED',
          error: {
            code: 'TURNSTILE_VERIFICATION_FAILED',
            message: 'Human verification failed. Local browser OCR remains available.',
          },
        },
      };
      emitOcrSecurityTelemetry(
        {
          endpoint: '/api/demo/token',
          authMode: 'guest_demo',
          httpStatus: 403,
          quotaOutcome: 'auth_rejected',
          durationMs: Date.now() - startMs,
          anonId,
        },
        options
      );
      return resp;
    }
  }

  const signed = signGuestDemoToken({
    clientIp,
    secret,
    ttlSec: options?.demoTokenTtlSec ?? DEMO_TOKEN_TTL_SECONDS,
    nowMs,
  });

  emitOcrSecurityTelemetry(
    {
      endpoint: '/api/demo/token',
      authMode: 'guest_demo',
      httpStatus: 200,
      quotaOutcome: 'allowed',
      durationMs: Date.now() - startMs,
      anonId,
    },
    options
  );

  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: {
      success: true,
      demoToken: signed.token,
      expiresAt: signed.expiresAt,
      maxPayloadBytes: GUEST_MAX_PAYLOAD_BYTES,
      maxImages: GUEST_MAX_IMAGES,
    },
  };
}

// ---------------------------------------------------------------------------
// POST /api/extract-document — Strict Pre-Body Authorization
// Never trusts Origin, Referer, Sec-Fetch-Site, X-Forwarded-Host, cookies,
// or custom client markers as authentication.
// ---------------------------------------------------------------------------
export async function authorizeExtractDocumentRequest(
  req: ExtendedHttpRequest,
  params: {
    verifyIdToken: FirebaseIdTokenVerifier;
    firebaseProjectId: string;
    ocrOptions?: OcrSecurityRuntimeOptions;
  }
): Promise<ExtractAuthorizationResult> {
  const { verifyIdToken, firebaseProjectId, ocrOptions } = params;
  const authHeader = getHeader(req.headers, 'authorization');
  const demoToken = getHeader(req.headers, 'x-ca-saarthi-demo-token');
  const clientIp = resolveTrustedClientIp(req, ocrOptions);
  const ipAnonId = anonymizeIdentifier(clientIp);
  const nowMs = ocrOptions?.nowMs ? ocrOptions.nowMs() : Date.now();

  // Path A: Authenticated Workspace (Firebase ID Token in Authorization: Bearer)
  if (authHeader) {
    if (!authHeader.toLowerCase().startsWith('bearer ')) {
      return {
        allowed: false,
        authMode: 'unauthenticated',
        quotaOutcome: 'auth_rejected',
        anonId: ipAnonId,
        response: {
          status: 401,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'INVALID_AUTH_TOKEN',
            error: {
              code: 'INVALID_AUTH_TOKEN',
              message: 'Malformed Authorization header. Expected Bearer <Firebase ID Token>.',
            },
          },
        },
      };
    }

    const bearer = authHeader.slice(7).trim();
    if (!bearer) {
      return {
        allowed: false,
        authMode: 'unauthenticated',
        quotaOutcome: 'auth_rejected',
        anonId: ipAnonId,
        response: {
          status: 401,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'INVALID_AUTH_TOKEN',
            error: {
              code: 'INVALID_AUTH_TOKEN',
              message: 'Missing bearer token. Please sign in again.',
            },
          },
        },
      };
    }

    // Reject public REST API keys sent to internal browser OCR route
    if (bearer.startsWith('ls_live_')) {
      return {
        allowed: false,
        authMode: 'api_key',
        quotaOutcome: 'auth_rejected',
        anonId: ipAnonId,
        response: {
          status: 403,
          headers: { 'Cache-Control': 'no-store' },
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

    const verified = await verifyIdToken(bearer, firebaseProjectId);
    if (!verified) {
      return {
        allowed: false,
        authMode: 'unauthenticated',
        quotaOutcome: 'auth_rejected',
        anonId: ipAnonId,
        response: {
          status: 401,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'INVALID_AUTH_TOKEN',
            error: {
              code: 'INVALID_AUTH_TOKEN',
              message: 'Invalid or expired authentication session. Please sign in again.',
            },
          },
        },
      };
    }

    return {
      allowed: true,
      mode: 'firebase_user',
      uid: verified.uid,
      anonId: anonymizeIdentifier(verified.uid),
      ipHash: anonymizeIdentifier(clientIp),
      maxPayloadBytes: AUTH_MAX_PAYLOAD_BYTES,
      maxImages: AUTH_MAX_IMAGES,
    };
  }

  // Path B: Guest Demo (Server-Issued Short-Lived Signed Token in X-CA-Saarthi-Demo-Token)
  if (demoToken) {
    const secret = resolveDemoTokenSecret(ocrOptions);
    const quotaStore = resolveQuotaStore(ocrOptions);

    // Fail closed if durable quota storage or signing secret is not configured
    if (!secret || !quotaStore.isConfigured) {
      return {
        allowed: false,
        authMode: 'guest_demo',
        quotaOutcome: 'store_unavailable',
        anonId: ipAnonId,
        response: {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'DEMO_CLOUD_UNAVAILABLE',
            error: {
              code: 'DEMO_INFRASTRUCTURE_UNAVAILABLE',
              message:
                'Guest cloud OCR requires durable quota storage and signing configuration. Local browser OCR fallback remains available.',
            },
          },
        },
      };
    }

    const tokenCheck = verifyGuestDemoToken({
      token: demoToken,
      clientIp,
      secret,
      nowMs,
    });

    if (!tokenCheck.valid) {
      return {
        allowed: false,
        authMode: 'guest_demo',
        quotaOutcome: 'auth_rejected',
        anonId: ipAnonId,
        response: {
          status: 401,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'DEMO_AUTH_REQUIRED',
            error: {
              code: 'INVALID_DEMO_TOKEN',
              message:
                'Invalid, expired, or mismatched guest demo authorization token. Request a fresh token or use local browser OCR.',
            },
          },
        },
      };
    }

    return {
      allowed: true,
      mode: 'guest_demo',
      anonId: tokenCheck.ipHash.slice(0, 12),
      ipHash: tokenCheck.ipHash,
      maxPayloadBytes: GUEST_MAX_PAYLOAD_BYTES,
      maxImages: GUEST_MAX_IMAGES,
    };
  }

  // Reject ALL unauthenticated requests — never trust Sec-Fetch-Site, Origin, Referer,
  // X-Forwarded-Host, X-CA-Saarthi-Client, or client cookies as authentication!
  return {
    allowed: false,
    authMode: 'unauthenticated',
    quotaOutcome: 'auth_rejected',
    anonId: ipAnonId,
    response: {
      status: 401,
      headers: { 'Cache-Control': 'no-store' },
      body: {
        success: false,
        needsClientOcr: true,
        fallbackReason: 'AUTHENTICATION_REQUIRED',
        error: {
          code: 'AUTHENTICATION_REQUIRED',
          message:
            'Cloud OCR requires a valid Firebase ID token or a server-issued guest demo token. Local browser OCR remains available.',
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Payload Validation, Concurrency Cap & Quota Reservation (Pre-Gemini Gate)
// ---------------------------------------------------------------------------
export async function validateAndReserveExtractDocument(
  req: ExtendedHttpRequest,
  authCtx: AuthorizedExtractContext,
  ocrOptions?: OcrSecurityRuntimeOptions
): Promise<ExtractReservationResult | ExtractReservationRejected> {
  const isGuest = authCtx.mode === 'guest_demo';
  const nowMs = ocrOptions?.nowMs ? ocrOptions.nowMs() : Date.now();

  // 1. Pre-check Content-Length header & actual body byte size before touching quotas or Gemini
  const contentLengthHeader = Number(getHeader(req.headers, 'content-length') || '0');
  const rawBodyObj =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  const serializedBytes = Buffer.byteLength(JSON.stringify(rawBodyObj), 'utf8');
  const effectivePayloadBytes = Math.max(
    Number.isFinite(contentLengthHeader) ? contentLengthHeader : 0,
    serializedBytes
  );

  if (effectivePayloadBytes > authCtx.maxPayloadBytes) {
    return {
      allowed: false,
      quotaOutcome: 'payload_rejected',
      response: {
        status: 413,
        headers: { 'Cache-Control': 'no-store' },
        body: isGuest
          ? {
              success: false,
              needsClientOcr: true,
              fallbackReason: 'DEMO_PAYLOAD_TOO_LARGE',
              error: {
                code: 'GUEST_PAYLOAD_TOO_LARGE',
                message: 'Guest demo requests are limited to 4 MB. Sign in for up to 15 MB or use local OCR.',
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
      },
    };
  }

  // 2. Validate images array, count cap, and MIME types
  const rawImages = rawBodyObj.images;
  const rawEmbeddedText = typeof rawBodyObj.embeddedText === 'string' ? rawBodyObj.embeddedText : '';
  const rawFileName = typeof rawBodyObj.fileName === 'string' ? rawBodyObj.fileName.slice(0, 180) : 'Document';

  if (rawImages !== undefined && !Array.isArray(rawImages)) {
    return {
      allowed: false,
      quotaOutcome: 'payload_rejected',
      response: {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          needsClientOcr: isGuest,
          fallbackReason: 'INVALID_PAYLOAD',
          error: { code: 'INVALID_PAYLOAD', message: '"images" must be an array.' },
        },
      },
    };
  }

  const imagesArr = Array.isArray(rawImages) ? rawImages : [];
  if (imagesArr.length > authCtx.maxImages) {
    return {
      allowed: false,
      quotaOutcome: 'payload_rejected',
      response: {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
        body: isGuest
          ? {
              success: false,
              needsClientOcr: true,
              fallbackReason: 'DEMO_IMAGE_LIMIT_EXCEEDED',
              error: {
                code: 'GUEST_IMAGE_LIMIT_EXCEEDED',
                message: 'Guest demo requests are limited to 1 image per request. Sign in for multi-page OCR.',
              },
            }
          : {
              success: false,
              needsClientOcr: false,
              fallbackReason: 'IMAGE_LIMIT_EXCEEDED',
              error: {
                code: 'IMAGE_LIMIT_EXCEEDED',
                message: `Requests are limited to ${AUTH_MAX_IMAGES} images per call.`,
              },
            },
      },
    };
  }

  const normalizedImages: Array<{ mimeType: string; data: string }> = [];
  for (const item of imagesArr) {
    if (!item || typeof item !== 'object') {
      return {
        allowed: false,
        quotaOutcome: 'payload_rejected',
        response: {
          status: 400,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: isGuest,
            fallbackReason: 'INVALID_PAYLOAD',
            error: { code: 'INVALID_IMAGE_ENTRY', message: 'Each image item must be an object.' },
          },
        },
      };
    }
    const imgObj = item as Record<string, unknown>;
    const rawMime = typeof imgObj.mimeType === 'string' && imgObj.mimeType.trim()
      ? imgObj.mimeType.trim().toLowerCase()
      : 'image/jpeg';
    if (!ALLOWED_IMAGE_MIME_TYPES.has(rawMime)) {
      return {
        allowed: false,
        quotaOutcome: 'payload_rejected',
        response: {
          status: 400,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: isGuest,
            fallbackReason: 'UNSUPPORTED_MEDIA_TYPE',
            error: {
              code: 'UNSUPPORTED_MEDIA_TYPE',
              message: 'Only JPEG, PNG, WebP, or PDF payloads are accepted.',
            },
          },
        },
      };
    }
    const rawData = typeof imgObj.data === 'string' ? imgObj.data.trim() : '';
    if (rawData) {
      normalizedImages.push({
        mimeType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
        data: rawData,
      });
    }
  }

  const trimmedEmbeddedText = rawEmbeddedText.trim().slice(0, 18_000);
  if (normalizedImages.length === 0 && !trimmedEmbeddedText) {
    return {
      allowed: false,
      quotaOutcome: 'payload_rejected',
      response: {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          success: false,
          needsClientOcr: false,
          fallbackReason: 'EMPTY_DOCUMENT',
          error: {
            code: 'EMPTY_DOCUMENT',
            message: 'Provide at least one image or extracted embedded text.',
          },
        },
      },
    };
  }

  // 3. Enforce per-instance concurrency cap BEFORE quota consumption & Gemini invocation
  const concurrencyTracker = ocrOptions?.concurrencyTracker ?? defaultConcurrencyTracker;
  const concurrencyGrant = isGuest
    ? concurrencyTracker.acquireGuest(ocrOptions?.guestMaxConcurrency ?? GUEST_MAX_CONCURRENCY)
    : concurrencyTracker.acquireUser(
        authCtx.uid || 'unknown_uid',
        ocrOptions?.userMaxConcurrency ?? AUTH_MAX_CONCURRENCY
      );

  if (!concurrencyGrant.acquired) {
    return {
      allowed: false,
      quotaOutcome: 'concurrency_limited',
      response: {
        status: 429,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': '5',
        },
        body: isGuest
          ? {
              success: false,
              needsClientOcr: true,
              fallbackReason: 'DEMO_QUOTA_EXCEEDED',
            }
          : {
              success: false,
              needsClientOcr: true,
              fallbackReason: 'CONCURRENCY_LIMIT_EXCEEDED',
              error: {
                code: 'CONCURRENCY_LIMIT_EXCEEDED',
                message: 'Too many concurrent OCR scans in progress for your account. Please retry shortly.',
              },
            },
      },
    };
  }

  // 4. Enforce durable quotas (guest fail-closed) / per-UID rate limits
  const quotaStore = resolveQuotaStore(ocrOptions);

  if (isGuest) {
    if (!quotaStore.isConfigured) {
      concurrencyGrant.release();
      return {
        allowed: false,
        quotaOutcome: 'store_unavailable',
        response: {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'DEMO_CLOUD_UNAVAILABLE',
            error: {
              code: 'DEMO_INFRASTRUCTURE_UNAVAILABLE',
              message:
                'Guest cloud OCR failed closed because durable quota storage is not configured. Local browser OCR remains available.',
            },
          },
        },
      };
    }

    const guestMaxPerMinute = ocrOptions?.guestMaxPerMinute ?? GUEST_RATE_LIMIT_MAX_PER_MIN;
    const guestDailyQuota = ocrOptions?.guestDailyQuota ?? GUEST_DAILY_QUOTA_MAX;

    let quotaResult: QuotaConsumeResult;
    try {
      quotaResult = await quotaStore.consumeGuestQuota({
        ipHash: authCtx.ipHash,
        maxPerMinute: guestMaxPerMinute,
        maxPerDay: guestDailyQuota,
        nowMs,
      });
    } catch {
      concurrencyGrant.release();
      return {
        allowed: false,
        quotaOutcome: 'store_unavailable',
        response: {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'DEMO_CLOUD_UNAVAILABLE',
            error: {
              code: 'DEMO_INFRASTRUCTURE_UNAVAILABLE',
              message: 'Durable quota store encountered an error. Local browser OCR remains available.',
            },
          },
        },
      };
    }

    if (quotaResult.outcome === 'store_unavailable') {
      concurrencyGrant.release();
      return {
        allowed: false,
        quotaOutcome: 'store_unavailable',
        response: {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'DEMO_CLOUD_UNAVAILABLE',
            error: {
              code: 'DEMO_INFRASTRUCTURE_UNAVAILABLE',
              message: quotaResult.reason,
            },
          },
        },
      };
    }

    if (quotaResult.outcome === 'rate_limited' || quotaResult.outcome === 'daily_quota_exceeded') {
      concurrencyGrant.release();
      return {
        allowed: false,
        quotaOutcome: quotaResult.outcome,
        response: {
          status: 429,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': String(quotaResult.resetInSec),
            'X-RateLimit-Remaining': '0',
          },
          // Exact contract specified in Section 2
          body: {
            success: false,
            needsClientOcr: true,
            fallbackReason: 'DEMO_QUOTA_EXCEEDED',
          },
        },
      };
    }

    return {
      allowed: true,
      headers: {
        'Cache-Control': 'no-store',
        'X-RateLimit-Limit': String(guestMaxPerMinute),
        'X-RateLimit-Remaining': String(quotaResult.remainingMinute),
        'X-RateLimit-Reset': String(quotaResult.resetInSec),
        ...(typeof quotaResult.remainingDaily === 'number'
          ? { 'X-Demo-Daily-Remaining': String(quotaResult.remainingDaily) }
          : {}),
      },
      release: concurrencyGrant.release,
      normalizedImages,
      trimmedEmbeddedText,
      fileName: rawFileName,
    };
  }

  // Authenticated Firebase user rate limiting:
  // Uses durable quota store when configured, otherwise falls back to instance-local per-UID limiter
  // (explicitly NOT globally consistent across serverless cold starts when durable store is absent).
  const userMaxPerMinute = ocrOptions?.userMaxPerMinute ?? AUTH_RATE_LIMIT_MAX_PER_MIN;
  let userRateStatus: { allowed: boolean; remaining: number; resetInSec: number };

  if (quotaStore.isConfigured) {
    try {
      const durableUserRes = await quotaStore.consumeUserRateLimit({
        uidHash: authCtx.anonId,
        maxPerMinute: userMaxPerMinute,
        nowMs,
      });
      if (durableUserRes.outcome === 'rate_limited') {
        userRateStatus = { allowed: false, remaining: 0, resetInSec: durableUserRes.resetInSec };
      } else if (durableUserRes.outcome === 'allowed') {
        userRateStatus = {
          allowed: true,
          remaining: durableUserRes.remainingMinute,
          resetInSec: durableUserRes.resetInSec,
        };
      } else {
        const localLimiter = ocrOptions?.instanceUserRateLimiter ?? defaultInstanceUserRateLimiter;
        userRateStatus = localLimiter.consume(authCtx.uid || authCtx.anonId, userMaxPerMinute, 60_000, nowMs);
      }
    } catch {
      const localLimiter = ocrOptions?.instanceUserRateLimiter ?? defaultInstanceUserRateLimiter;
      userRateStatus = localLimiter.consume(authCtx.uid || authCtx.anonId, userMaxPerMinute, 60_000, nowMs);
    }
  } else {
    const localLimiter = ocrOptions?.instanceUserRateLimiter ?? defaultInstanceUserRateLimiter;
    userRateStatus = localLimiter.consume(authCtx.uid || authCtx.anonId, userMaxPerMinute, 60_000, nowMs);
  }

  if (!userRateStatus.allowed) {
    concurrencyGrant.release();
    return {
      allowed: false,
      quotaOutcome: 'rate_limited',
      response: {
        status: 429,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': String(userRateStatus.resetInSec),
          'X-RateLimit-Limit': String(userMaxPerMinute),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(userRateStatus.resetInSec),
        },
        body: {
          success: false,
          needsClientOcr: true,
          fallbackReason: 'USER_RATE_LIMIT_EXCEEDED',
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: `Per-account OCR rate limit (${userMaxPerMinute}/minute) exceeded. Retry in ${userRateStatus.resetInSec}s or continue with local OCR.`,
          },
        },
      },
    };
  }

  return {
    allowed: true,
    headers: {
      'Cache-Control': 'no-store',
      'X-RateLimit-Limit': String(userMaxPerMinute),
      'X-RateLimit-Remaining': String(userRateStatus.remaining),
      'X-RateLimit-Reset': String(userRateStatus.resetInSec),
    },
    release: concurrencyGrant.release,
    normalizedImages,
    trimmedEmbeddedText,
    fileName: rawFileName,
  };
}
