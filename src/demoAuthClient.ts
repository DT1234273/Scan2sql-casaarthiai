// ============================================================================
// In-Memory Server-Issued Guest Demo Authorization Client
// - Never generates tokens on the client.
// - Never stores tokens in localStorage, sessionStorage, or cookies.
// - Immediately signals local OCR fallback when quota is exceeded or cloud
//   demo infrastructure is not configured (fail closed, no infinite retries).
// ============================================================================

export const GUEST_DEMO_MAX_PAYLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

export type GuestDemoTokenResult =
  | { ok: true; token: string; expiresAt: number }
  | { ok: false; fallbackReason: string; httpStatus: number };

interface CachedDemoToken {
  token: string;
  expiresAtMs: number;
}

let inMemoryDemoToken: CachedDemoToken | null = null;
let cloudDemoBlockedUntilMs = 0;
let cloudDemoBlockReason = '';

export function resetGuestDemoTokenCache(): void {
  inMemoryDemoToken = null;
  cloudDemoBlockedUntilMs = 0;
  cloudDemoBlockReason = '';
}

export function markGuestCloudDemoUnavailable(reason: string, cooldownMs = 60_000): void {
  inMemoryDemoToken = null;
  cloudDemoBlockedUntilMs = Date.now() + cooldownMs;
  cloudDemoBlockReason = reason || 'DEMO_CLOUD_UNAVAILABLE';
}

export async function acquireGuestDemoToken(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<GuestDemoTokenResult> {
  const now = Date.now();

  // Do not silently retry cloud OCR during quota/unavailability cooldown
  if (cloudDemoBlockedUntilMs > now && cloudDemoBlockReason) {
    return {
      ok: false,
      fallbackReason: cloudDemoBlockReason,
      httpStatus: cloudDemoBlockReason === 'DEMO_QUOTA_EXCEEDED' ? 429 : 503,
    };
  }

  // Reuse valid in-memory server-signed token if > 15s remaining
  if (inMemoryDemoToken && inMemoryDemoToken.expiresAtMs - now > 15_000) {
    return {
      ok: true,
      token: inMemoryDemoToken.token,
      expiresAt: Math.floor(inMemoryDemoToken.expiresAtMs / 1000),
    };
  }

  try {
    const res = await fetchImpl('/api/demo/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal,
    });

    let json: Record<string, unknown> = {};
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      json = {};
    }

    if (res.ok && json.success === true && typeof json.demoToken === 'string' && json.demoToken) {
      const expiresAtSec =
        typeof json.expiresAt === 'number' && Number.isFinite(json.expiresAt)
          ? json.expiresAt
          : Math.floor(now / 1000) + 240;
      inMemoryDemoToken = {
        token: json.demoToken,
        expiresAtMs: expiresAtSec * 1000,
      };
      return {
        ok: true,
        token: json.demoToken,
        expiresAt: expiresAtSec,
      };
    }

    const fallbackReason =
      typeof json.fallbackReason === 'string' && json.fallbackReason
        ? json.fallbackReason
        : res.status === 429
        ? 'DEMO_QUOTA_EXCEEDED'
        : 'DEMO_CLOUD_UNAVAILABLE';

    // Stop retrying cloud demo when quota is exhausted or infrastructure is disabled
    if (res.status === 429 || res.status === 503 || res.status === 403) {
      markGuestCloudDemoUnavailable(fallbackReason, res.status === 429 ? 120_000 : 60_000);
    }

    return {
      ok: false,
      fallbackReason,
      httpStatus: res.status,
    };
  } catch {
    return {
      ok: false,
      fallbackReason: 'DEMO_CLOUD_UNAVAILABLE',
      httpStatus: 503,
    };
  }
}

export interface ParsedExtractErrorResponse {
  needsClientOcr: boolean;
  fallbackReason: string;
}

export function parseExtractDocumentErrorBody(
  httpStatus: number,
  body: unknown
): ParsedExtractErrorResponse {
  const obj =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const fallbackReason =
    typeof obj.fallbackReason === 'string' && obj.fallbackReason.trim()
      ? obj.fallbackReason.trim()
      : `HTTP_${httpStatus}`;
  const needsClientOcr =
    obj.needsClientOcr === true ||
    fallbackReason === 'DEMO_QUOTA_EXCEEDED' ||
    fallbackReason === 'DEMO_CLOUD_UNAVAILABLE' ||
    fallbackReason === 'DEMO_PAYLOAD_TOO_LARGE' ||
    fallbackReason === 'DEMO_IMAGE_LIMIT_EXCEEDED' ||
    fallbackReason === 'DEMO_AUTH_REQUIRED' ||
    fallbackReason === 'AUTHENTICATION_REQUIRED';

  if (
    fallbackReason === 'DEMO_QUOTA_EXCEEDED' ||
    fallbackReason === 'DEMO_CLOUD_UNAVAILABLE'
  ) {
    markGuestCloudDemoUnavailable(
      fallbackReason,
      fallbackReason === 'DEMO_QUOTA_EXCEEDED' ? 120_000 : 60_000
    );
  } else if (fallbackReason === 'DEMO_AUTH_REQUIRED') {
    inMemoryDemoToken = null;
  }

  return { needsClientOcr, fallbackReason };
}
