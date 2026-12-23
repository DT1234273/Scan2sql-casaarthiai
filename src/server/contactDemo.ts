import nodemailer from 'nodemailer';
import {
  anonymizeIdentifier,
  resolveTrustedClientIp,
  type ExtendedHttpRequest,
} from './ocrSecurity.js';
import type { ApiSecurityResponse } from './apiSecurity.js';

export const DEMO_RECIPIENT_EMAIL = 'support@casaarthiai.in' as const;
export const DEMO_EMAIL_SUBJECT = 'New Demo Walkthrough Request — CA Saarthi AI' as const;
export const DEFAULT_SOURCE_PAGE_URL = 'https://www.casaarthiai.in/contact' as const;

export const CONTACT_PAYLOAD_MAX_BYTES = 16 * 1024; // 16 KB
export const CONTACT_MIN_DWELL_MS = 1_500;
export const CONTACT_MAX_FUTURE_SKEW_MS = 60_000;
export const CONTACT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const CONTACT_IP_RATE_LIMIT_MAX = 5;
export const CONTACT_EMAIL_RATE_LIMIT_MAX = 3;
export const CONTACT_PROVIDER_TIMEOUT_MS = 10_000;
export const CONTACT_MAX_MEMORY_BUCKETS = 10_000;

const EMAIL_FORMAT_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,24}$/;
const SENDER_HEADER_REGEX =
  /^(?:[^<>\r\n"]{1,80}\s*<)?[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,24}>?$/;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]+/g;
const LETTER_OR_DIGIT_REGEX = /[\p{L}\p{N}]/gu;

export interface ValidatedDemoRequest {
  organizationName: string;
  workEmail: string;
  sourcePageUrl: string;
}

export interface ContactFieldErrors {
  organizationName?: string;
  workEmail?: string;
}

export type DemoInputValidationResult =
  | {
      ok: true;
      data: ValidatedDemoRequest;
    }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'SPAM_DETECTED';
      message: string;
      fieldErrors?: ContactFieldErrors;
    };

export interface BuiltDemoEmailContent {
  to: typeof DEMO_RECIPIENT_EMAIL;
  replyTo: string;
  subject: typeof DEMO_EMAIL_SUBJECT;
  text: string;
  html: string;
  submittedAt: string;
}

export type ResolvedEmailProviderConfig =
  | {
      provider: 'resend';
      apiKey: string;
      from: string;
      apiBaseUrl: string;
    }
  | {
      provider: 'smtp';
      host: string;
      port: number;
      secure: boolean;
      user: string;
      pass: string;
      from: string;
    }
  | {
      provider: 'none';
      missing: string[];
    };

export interface ContactEmailSendResult {
  accepted: boolean;
  provider: 'resend' | 'smtp';
  messageId?: string;
  errorCode?: 'PROVIDER_TIMEOUT' | 'PROVIDER_REJECTED' | 'PROVIDER_ERROR';
  errorDetail?: string;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export interface ContactRateLimiter {
  checkAndConsume(key: string, maxRequests: number, windowMs: number): Promise<RateLimitCheckResult>;
}

export interface SmtpTransporterLike {
  sendMail(mailOptions: {
    from: string;
    to: string;
    replyTo: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<{
    messageId?: string;
    accepted?: Array<string | { address?: string }>;
    rejected?: Array<string | { address?: string }>;
  }>;
  close?: () => void;
}

export interface ContactDemoRuntimeOptions {
  env?: NodeJS.ProcessEnv;
  rateLimiter?: ContactRateLimiter;
  fetchFn?: typeof fetch;
  smtpTransporterFactory?: (config: {
    host: string;
    port: number;
    secure: boolean;
    auth: { user: string; pass: string };
    connectionTimeout: number;
    greetingTimeout: number;
    socketTimeout: number;
  }) => SmtpTransporterLike;
  nowFn?: () => number;
  trustProxyMode?: 'none' | 'vercel' | 'hops';
  trustedProxyHops?: number;
  providerTimeoutMs?: number;
  minDwellMs?: number;
}

function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS_REGEX, ' ').replace(/\s+/g, ' ').trim();
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractAddressString(entry: string | { address?: string } | undefined): string {
  if (!entry) return '';
  if (typeof entry === 'string') return entry.trim().toLowerCase();
  return typeof entry.address === 'string' ? entry.address.trim().toLowerCase() : '';
}

function sanitizeSourcePageUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return DEFAULT_SOURCE_PAGE_URL;
  const cleaned = stripControlChars(rawUrl);
  if (!cleaned) return DEFAULT_SOURCE_PAGE_URL;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_SOURCE_PAGE_URL;
    }
    return parsed.toString().slice(0, 500);
  } catch {
    return DEFAULT_SOURCE_PAGE_URL;
  }
}

export function isValidWorkEmailAddress(rawEmail: string): boolean {
  const email = rawEmail.trim();
  if (email.length < 5 || email.length > 254) return false;
  if (/[\r\n\0\s]/.test(email)) return false;
  if (email.includes('..')) return false;
  if (!EMAIL_FORMAT_REGEX.test(email)) return false;
  const atIndex = email.indexOf('@');
  if (atIndex <= 0 || atIndex !== email.lastIndexOf('@')) return false;
  const local = email.slice(0, atIndex);
  if (local.startsWith('.') || local.endsWith('.')) return false;
  return true;
}

export function validateDemoRequestInput(
  rawBody: unknown,
  options?: { nowMs?: number; minDwellMs?: number }
): DemoInputValidationResult {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Please provide your organization name and work email address.',
    };
  }

  const body = rawBody as Record<string, unknown>;
  const nowMs = options?.nowMs ?? Date.now();
  const minDwellMs = options?.minDwellMs ?? CONTACT_MIN_DWELL_MS;

  // 1. Honeypot trap — silently reject bots without ever calling email provider
  const honeypot = typeof body.website === 'string' ? body.website.trim() : '';
  if (honeypot.length > 0) {
    return {
      ok: false,
      code: 'SPAM_DETECTED',
      message: `Submission could not be accepted. Please refresh the page and try again, or email ${DEMO_RECIPIENT_EMAIL} directly.`,
    };
  }

  // 2. Minimum form dwell check when timestamp is supplied by the browser form
  if (body.formRenderedAtMs !== undefined && body.formRenderedAtMs !== null) {
    const renderedAt = Number(body.formRenderedAtMs);
    if (
      !Number.isFinite(renderedAt) ||
      renderedAt > nowMs + CONTACT_MAX_FUTURE_SKEW_MS ||
      nowMs - renderedAt < minDwellMs
    ) {
      return {
        ok: false,
        code: 'SPAM_DETECTED',
        message: `Please wait a moment before submitting the form, or email ${DEMO_RECIPIENT_EMAIL} directly.`,
      };
    }
  }

  const rawOrg =
    typeof body.organizationName === 'string'
      ? body.organizationName
      : typeof body.organization === 'string'
      ? body.organization
      : '';
  const rawEmail =
    typeof body.workEmail === 'string'
      ? body.workEmail
      : typeof body.email === 'string'
      ? body.email
      : '';

  const organizationName = stripControlChars(rawOrg);
  const workEmail = rawEmail.replace(CONTROL_CHARS_REGEX, '').trim().toLowerCase();

  const fieldErrors: ContactFieldErrors = {};

  if (!organizationName) {
    fieldErrors.organizationName = 'Please enter your CA firm or organization name.';
  } else if (organizationName.length < 2) {
    fieldErrors.organizationName = 'Organization name must be at least 2 characters.';
  } else if (organizationName.length > 120) {
    fieldErrors.organizationName = 'Organization name must be 120 characters or fewer.';
  } else if ((organizationName.match(LETTER_OR_DIGIT_REGEX) || []).length < 2) {
    fieldErrors.organizationName = 'Please enter a valid organization name.';
  }

  if (!workEmail) {
    fieldErrors.workEmail = 'Please enter your work email address.';
  } else if (!isValidWorkEmailAddress(workEmail)) {
    fieldErrors.workEmail = 'Please enter a valid work email address (e.g. partner@cafirm.in).';
  }

  if (Object.keys(fieldErrors).length > 0) {
    const firstMessage = fieldErrors.organizationName || fieldErrors.workEmail || 'Invalid form input.';
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: firstMessage,
      fieldErrors,
    };
  }

  // Note: Any client-supplied recipient / to / cc / bcc field is intentionally ignored.
  const sourcePageUrl = sanitizeSourcePageUrl(body.sourcePageUrl);

  return {
    ok: true,
    data: {
      organizationName,
      workEmail,
      sourcePageUrl,
    },
  };
}

export function formatSubmissionTimestamp(date: Date): string {
  try {
    const ist = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'medium',
      hour12: true,
    }).format(date);
    return `${ist} IST (${date.toISOString()})`;
  } catch {
    return date.toISOString();
  }
}

export function buildDemoEmailContent(
  validated: ValidatedDemoRequest,
  submittedAtDate: Date = new Date()
): BuiltDemoEmailContent {
  const submittedAt = submittedAtDate.toISOString();
  const formattedTime = formatSubmissionTimestamp(submittedAtDate);

  const text = [
    'New Demo Walkthrough Request — CA Saarthi AI',
    '',
    `Organization Name: ${validated.organizationName}`,
    `Work Email Address: ${validated.workEmail}`,
    `Submitted At: ${formattedTime}`,
    `Source Page URL: ${validated.sourcePageUrl}`,
  ].join('\n');

  const safeOrg = escapeHtml(validated.organizationName);
  const safeEmail = escapeHtml(validated.workEmail);
  const safeTime = escapeHtml(formattedTime);
  const safeUrl = escapeHtml(validated.sourcePageUrl);

  const html = `<!doctype html>
<html lang="en">
  <body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
      <h2 style="margin:0 0 16px;font-size:18px;color:#1e293b;">New Demo Walkthrough Request &mdash; CA Saarthi AI</h2>
      <table style="width:100%;border-collapse:collapse;font-size:14px;line-height:1.5;">
        <tr>
          <td style="padding:8px 0;font-weight:600;color:#475569;width:170px;vertical-align:top;">Organization Name</td>
          <td style="padding:8px 0;color:#0f172a;">${safeOrg}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;font-weight:600;color:#475569;vertical-align:top;">Work Email Address</td>
          <td style="padding:8px 0;color:#0f172a;"><a href="mailto:${safeEmail}" style="color:#4f46e5;">${safeEmail}</a></td>
        </tr>
        <tr>
          <td style="padding:8px 0;font-weight:600;color:#475569;vertical-align:top;">Submitted At</td>
          <td style="padding:8px 0;color:#0f172a;">${safeTime}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;font-weight:600;color:#475569;vertical-align:top;">Source Page URL</td>
          <td style="padding:8px 0;color:#0f172a;word-break:break-all;"><a href="${safeUrl}" style="color:#4f46e5;">${safeUrl}</a></td>
        </tr>
      </table>
    </div>
  </body>
</html>`;

  return {
    to: DEMO_RECIPIENT_EMAIL,
    replyTo: validated.workEmail,
    subject: DEMO_EMAIL_SUBJECT,
    text,
    html,
    submittedAt,
  };
}

function isValidSenderHeader(value: string): boolean {
  const cleaned = value.trim();
  if (!cleaned || /[\r\n\0]/.test(cleaned)) return false;
  return SENDER_HEADER_REGEX.test(cleaned);
}

export function resolveEmailProviderConfig(
  env: NodeJS.ProcessEnv = process.env
): ResolvedEmailProviderConfig {
  const resendApiKey = (env.RESEND_API_KEY || '').trim();
  const smtpHost = (env.SMTP_HOST || '').trim();
  const smtpPortRaw = (env.SMTP_PORT || '').trim();
  const smtpUser = (env.SMTP_USER || '').trim();
  const smtpPass = (env.SMTP_PASS || '').trim();
  const smtpSecureRaw = (env.SMTP_SECURE || '').trim().toLowerCase();
  const fromAddress = (env.CONTACT_EMAIL_FROM || '').trim();

  if (resendApiKey) {
    if (!fromAddress || !isValidSenderHeader(fromAddress)) {
      return { provider: 'none', missing: ['CONTACT_EMAIL_FROM'] };
    }
    const apiBaseUrl = (env.RESEND_API_BASE_URL || 'https://api.resend.com').replace(/\/+$/, '');
    return {
      provider: 'resend',
      apiKey: resendApiKey,
      from: fromAddress,
      apiBaseUrl,
    };
  }

  if (smtpHost || smtpUser || smtpPass) {
    const missing: string[] = [];
    if (!smtpHost) missing.push('SMTP_HOST');
    if (!smtpUser) missing.push('SMTP_USER');
    if (!smtpPass) missing.push('SMTP_PASS');

    const port = smtpPortRaw ? Number(smtpPortRaw) : 587;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      missing.push('SMTP_PORT');
    }

    const effectiveFrom = fromAddress || smtpUser;
    if (!effectiveFrom || !isValidSenderHeader(effectiveFrom)) {
      missing.push('CONTACT_EMAIL_FROM');
    }

    if (missing.length > 0) {
      return { provider: 'none', missing };
    }

    const secure =
      smtpSecureRaw === 'true' || smtpSecureRaw === '1'
        ? true
        : smtpSecureRaw === 'false' || smtpSecureRaw === '0'
        ? false
        : port === 465;

    return {
      provider: 'smtp',
      host: smtpHost,
      port,
      secure,
      user: smtpUser,
      pass: smtpPass,
      from: effectiveFrom,
    };
  }

  return {
    provider: 'none',
    missing: ['RESEND_API_KEY + CONTACT_EMAIL_FROM (or SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS)'],
  };
}

export async function sendDemoEmailViaResend(params: {
  config: Extract<ResolvedEmailProviderConfig, { provider: 'resend' }>;
  email: BuiltDemoEmailContent;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<ContactEmailSendResult> {
  const fetchFn = params.fetchFn ?? fetch;
  const timeoutMs = params.timeoutMs ?? CONTACT_PROVIDER_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(`${params.config.apiBaseUrl}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: params.config.from,
        to: [params.email.to],
        reply_to: params.email.replyTo,
        subject: params.email.subject,
        text: params.email.text,
        html: params.email.html,
      }),
      signal: controller.signal,
    });

    let payload: Record<string, unknown> | null = null;
    try {
      const json = await response.json();
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        payload = json as Record<string, unknown>;
      }
    } catch {
      payload = null;
    }

    if (!response.ok) {
      return {
        accepted: false,
        provider: 'resend',
        errorCode: 'PROVIDER_REJECTED',
        errorDetail: `HTTP_${response.status}`,
      };
    }

    const messageId = typeof payload?.id === 'string' ? payload.id.trim() : '';
    if (!messageId) {
      return {
        accepted: false,
        provider: 'resend',
        errorCode: 'PROVIDER_ERROR',
        errorDetail: 'MISSING_MESSAGE_ID',
      };
    }

    return {
      accepted: true,
      provider: 'resend',
      messageId,
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      accepted: false,
      provider: 'resend',
      errorCode: isAbort ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
      errorDetail: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendDemoEmailViaSmtp(params: {
  config: Extract<ResolvedEmailProviderConfig, { provider: 'smtp' }>;
  email: BuiltDemoEmailContent;
  transporterFactory?: ContactDemoRuntimeOptions['smtpTransporterFactory'];
  timeoutMs?: number;
}): Promise<ContactEmailSendResult> {
  const timeoutMs = params.timeoutMs ?? CONTACT_PROVIDER_TIMEOUT_MS;
  const createTransport =
    params.transporterFactory ??
    ((opts) => nodemailer.createTransport(opts) as unknown as SmtpTransporterLike);

  const transporter = createTransport({
    host: params.config.host,
    port: params.config.port,
    secure: params.config.secure,
    auth: {
      user: params.config.user,
      pass: params.config.pass,
    },
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error('SMTP_TIMEOUT');
        err.name = 'AbortError';
        reject(err);
      }, timeoutMs);
    });

    const info = await Promise.race([
      transporter.sendMail({
        from: params.config.from,
        to: params.email.to,
        replyTo: params.email.replyTo,
        subject: params.email.subject,
        text: params.email.text,
        html: params.email.html,
      }),
      timeoutPromise,
    ]);

    const messageId = typeof info?.messageId === 'string' ? info.messageId.trim() : '';
    const acceptedList = Array.isArray(info?.accepted)
      ? info.accepted.map(extractAddressString).filter(Boolean)
      : [];
    const rejectedList = Array.isArray(info?.rejected)
      ? info.rejected.map(extractAddressString).filter(Boolean)
      : [];

    const targetLower = DEMO_RECIPIENT_EMAIL.toLowerCase();
    const isRejected = rejectedList.includes(targetLower);
    const isAccepted = acceptedList.includes(targetLower);

    if (!messageId || isRejected || !isAccepted) {
      return {
        accepted: false,
        provider: 'smtp',
        errorCode: isRejected ? 'PROVIDER_REJECTED' : 'PROVIDER_ERROR',
        errorDetail: isRejected
          ? 'RECIPIENT_REJECTED'
          : !isAccepted
          ? 'RECIPIENT_NOT_ACCEPTED'
          : 'MISSING_MESSAGE_ID',
      };
    }

    return {
      accepted: true,
      provider: 'smtp',
      messageId,
    };
  } catch (err: unknown) {
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.message === 'SMTP_TIMEOUT');
    return {
      accepted: false,
      provider: 'smtp',
      errorCode: isTimeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
      errorDetail: isTimeout ? 'TIMEOUT' : 'SMTP_SEND_FAILED',
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (typeof transporter.close === 'function') {
      try {
        transporter.close();
      } catch {
        // Ignore close errors after send completion.
      }
    }
  }
}

export function createInMemoryContactRateLimiter(
  nowFn: () => number = () => Date.now(),
  maxBuckets: number = CONTACT_MAX_MEMORY_BUCKETS
): ContactRateLimiter {
  const buckets = new Map<string, { count: number; resetAtMs: number }>();

  const pruneExpired = (nowMs: number) => {
    for (const [k, entry] of buckets.entries()) {
      if (nowMs >= entry.resetAtMs) {
        buckets.delete(k);
      }
    }
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  };

  return {
    async checkAndConsume(
      key: string,
      maxRequests: number,
      windowMs: number
    ): Promise<RateLimitCheckResult> {
      const nowMs = nowFn();
      const existing = buckets.get(key);
      if (!existing || nowMs >= existing.resetAtMs) {
        if (buckets.size >= maxBuckets) {
          pruneExpired(nowMs);
        }
        buckets.set(key, { count: 1, resetAtMs: nowMs + windowMs });
        return {
          allowed: true,
          remaining: Math.max(0, maxRequests - 1),
          retryAfterSec: Math.ceil(windowMs / 1000),
        };
      }
      if (existing.count >= maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
        };
      }
      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - existing.count),
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
      };
    },
  };
}

export function createUpstashContactRateLimiter(
  redisUrl: string,
  redisToken: string,
  fallbackLimiter: ContactRateLimiter,
  fetchFn: typeof fetch = fetch
): ContactRateLimiter {
  const cleanUrl = redisUrl.replace(/\/+$/, '');
  return {
    async checkAndConsume(
      key: string,
      maxRequests: number,
      windowMs: number
    ): Promise<RateLimitCheckResult> {
      const ttlSec = Math.max(1, Math.ceil(windowMs / 1000));
      const namespacedKey = `casaarthi:contact:${key}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3_000);
      try {
        const res = await fetchFn(`${cleanUrl}/pipeline`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${redisToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            ['INCR', namespacedKey],
            ['EXPIRE', namespacedKey, String(ttlSec), 'NX'],
            ['TTL', namespacedKey],
          ]),
          signal: controller.signal,
        });
        if (!res.ok) {
          return fallbackLimiter.checkAndConsume(key, maxRequests, windowMs);
        }
        const rows = (await res.json()) as Array<{ result?: unknown }>;
        const count = Number(rows?.[0]?.result ?? 0);
        const remainingTtl = Number(rows?.[2]?.result ?? ttlSec);
        if (!Number.isFinite(count) || count <= 0) {
          return fallbackLimiter.checkAndConsume(key, maxRequests, windowMs);
        }
        const retryAfterSec =
          Number.isFinite(remainingTtl) && remainingTtl > 0 ? Math.ceil(remainingTtl) : ttlSec;
        if (count > maxRequests) {
          return {
            allowed: false,
            remaining: 0,
            retryAfterSec,
          };
        }
        return {
          allowed: true,
          remaining: Math.max(0, maxRequests - count),
          retryAfterSec,
        };
      } catch {
        return fallbackLimiter.checkAndConsume(key, maxRequests, windowMs);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

const sharedInMemoryRateLimiter = createInMemoryContactRateLimiter();

function resolveDefaultRateLimiter(env: NodeJS.ProcessEnv): ContactRateLimiter {
  const redisUrl = (env.UPSTASH_REDIS_REST_URL || '').trim();
  const redisToken = (env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (redisUrl && redisToken) {
    return createUpstashContactRateLimiter(redisUrl, redisToken, sharedInMemoryRateLimiter);
  }
  return sharedInMemoryRateLimiter;
}

function buildNoStoreHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'Cache-Control': 'no-store',
    ...(extra || {}),
  };
}

export async function handleContactDemoRequest(
  req: ExtendedHttpRequest,
  options?: ContactDemoRuntimeOptions
): Promise<ApiSecurityResponse> {
  const env = options?.env ?? process.env;
  const nowFn = options?.nowFn ?? (() => Date.now());
  const method = String(req.method || 'GET').toUpperCase();

  if (method !== 'POST') {
    return {
      status: 405,
      headers: buildNoStoreHeaders({ Allow: 'POST' }),
      body: {
        success: false,
        delivered: false,
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Only POST requests are allowed on this endpoint.',
        },
      },
    };
  }

  // Enforce strict payload size cap before parsing
  let parsedBody: unknown = req.body;
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
    const rawBytes = Buffer.isBuffer(req.body)
      ? req.body.byteLength
      : Buffer.byteLength(req.body, 'utf8');
    if (rawBytes > CONTACT_PAYLOAD_MAX_BYTES) {
      return {
        status: 413,
        headers: buildNoStoreHeaders(),
        body: {
          success: false,
          delivered: false,
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: 'Request payload is too large.',
          },
        },
      };
    }
    try {
      const rawText = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
      parsedBody = rawText.trim() ? JSON.parse(rawText) : {};
    } catch {
      return {
        status: 400,
        headers: buildNoStoreHeaders(),
        body: {
          success: false,
          delivered: false,
          error: {
            code: 'INVALID_JSON',
            message: 'Please submit a valid JSON request body.',
          },
        },
      };
    }
  } else if (req.body && typeof req.body === 'object') {
    try {
      const approxBytes = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (approxBytes > CONTACT_PAYLOAD_MAX_BYTES) {
        return {
          status: 413,
          headers: buildNoStoreHeaders(),
          body: {
            success: false,
            delivered: false,
            error: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'Request payload is too large.',
            },
          },
        };
      }
    } catch {
      return {
        status: 400,
        headers: buildNoStoreHeaders(),
        body: {
          success: false,
          delivered: false,
          error: {
            code: 'INVALID_JSON',
            message: 'Please submit a valid JSON request body.',
          },
        },
      };
    }
  }

  const rateLimiter = options?.rateLimiter ?? resolveDefaultRateLimiter(env);
  const clientIp = resolveTrustedClientIp(req, {
    trustProxyMode: options?.trustProxyMode,
    trustedProxyHops: options?.trustedProxyHops,
  });
  const ipKey = `ip:${anonymizeIdentifier(clientIp, env.DEMO_TOKEN_SECRET)}`;

  const ipRate = await rateLimiter.checkAndConsume(
    ipKey,
    CONTACT_IP_RATE_LIMIT_MAX,
    CONTACT_RATE_LIMIT_WINDOW_MS
  );
  if (!ipRate.allowed) {
    return {
      status: 429,
      headers: buildNoStoreHeaders({ 'Retry-After': String(ipRate.retryAfterSec) }),
      body: {
        success: false,
        delivered: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many demo requests from this connection. Please wait ${ipRate.retryAfterSec} seconds and try again, or email ${DEMO_RECIPIENT_EMAIL} directly.`,
        },
      },
    };
  }

  const validation = validateDemoRequestInput(parsedBody, {
    nowMs: nowFn(),
    minDwellMs: options?.minDwellMs,
  });
  if (!validation.ok) {
    return {
      status: 400,
      headers: buildNoStoreHeaders(),
      body: {
        success: false,
        delivered: false,
        error: {
          code: validation.code,
          message: validation.message,
          ...(validation.fieldErrors ? { fieldErrors: validation.fieldErrors } : {}),
        },
      },
    };
  }

  const providerConfig = resolveEmailProviderConfig(env);
  if (providerConfig.provider === 'none') {
    console.warn(
      `[contact-demo] Outbound email not configured. Missing: ${providerConfig.missing.join(', ')}`
    );
    return {
      status: 503,
      headers: buildNoStoreHeaders(),
      body: {
        success: false,
        delivered: false,
        error: {
          code: 'EMAIL_NOT_CONFIGURED',
          message: `Email delivery is not configured on the server yet. Please email ${DEMO_RECIPIENT_EMAIL} directly with your firm name and work email.`,
        },
      },
    };
  }

  const emailKey = `email:${anonymizeIdentifier(validation.data.workEmail, env.DEMO_TOKEN_SECRET)}`;
  const emailRate = await rateLimiter.checkAndConsume(
    emailKey,
    CONTACT_EMAIL_RATE_LIMIT_MAX,
    CONTACT_RATE_LIMIT_WINDOW_MS
  );
  if (!emailRate.allowed) {
    return {
      status: 429,
      headers: buildNoStoreHeaders({ 'Retry-After': String(emailRate.retryAfterSec) }),
      body: {
        success: false,
        delivered: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `A demo request for this email address was already submitted recently. Please wait ${emailRate.retryAfterSec} seconds before retrying, or email ${DEMO_RECIPIENT_EMAIL} directly.`,
        },
      },
    };
  }

  const emailContent = buildDemoEmailContent(validation.data, new Date(nowFn()));
  const sendResult =
    providerConfig.provider === 'resend'
      ? await sendDemoEmailViaResend({
          config: providerConfig,
          email: emailContent,
          fetchFn: options?.fetchFn,
          timeoutMs: options?.providerTimeoutMs,
        })
      : await sendDemoEmailViaSmtp({
          config: providerConfig,
          email: emailContent,
          transporterFactory: options?.smtpTransporterFactory,
          timeoutMs: options?.providerTimeoutMs,
        });

  if (!sendResult.accepted || !sendResult.messageId) {
    console.warn(
      `[contact-demo] Delivery failed via ${sendResult.provider}: code=${sendResult.errorCode || 'UNKNOWN'} detail=${sendResult.errorDetail || 'NONE'}`
    );
    return {
      status: 502,
      headers: buildNoStoreHeaders(),
      body: {
        success: false,
        delivered: false,
        error: {
          code: 'EMAIL_DELIVERY_FAILED',
          message: `We could not deliver your request right now. Your details have been kept — please try again in a moment or email ${DEMO_RECIPIENT_EMAIL} directly.`,
        },
      },
    };
  }

  return {
    status: 200,
    headers: buildNoStoreHeaders(),
    body: {
      success: true,
      delivered: true,
      provider: sendResult.provider,
      messageId: sendResult.messageId,
      recipient: DEMO_RECIPIENT_EMAIL,
      submittedAt: emailContent.submittedAt,
    },
  };
}
