import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OBSOLETE_PERSONAL_FINANCE_PREFIXES } from '../src/seoContent';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const CANONICAL_HOST = 'www.casaarthiai.in';
export const CANONICAL_ORIGIN = `https://${CANONICAL_HOST}`;
export const INDEXNOW_MAX_URLS_PER_BATCH = 10_000;
export const INDEXNOW_DEFAULT_TIMEOUT_MS = 10_000;
export const INDEXNOW_MIN_TIMEOUT_MS = 100;
export const INDEXNOW_MAX_TIMEOUT_MS = 120_000;

export type IndexNowEventType = 'added' | 'updated' | 'deleted';

const VALID_EVENTS = new Set<IndexNowEventType>(['added', 'updated', 'deleted']);
const INDEXNOW_KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/;
const PRIVATE_PATH_PREFIXES = ['/app', '/api', '/_template', '/__gonepath'] as const;
const NON_PAGE_PATHS = new Set(['/robots.txt', '/sitemap.xml', '/site.webmanifest']);
const DISALLOWED_QUERY_PARAMS = new Set([
  '__gonepath',
  'page',
  'p',
  'sort',
  'filter',
  'category',
  'tag',
  'q',
  'search',
]);

export interface IndexNowKeyValidationResult {
  valid: boolean;
  keyFilename: string;
  key?: string;
  reason?: string;
}

export interface IndexNowUrlRejection {
  url: string;
  reason: string;
}

export interface IndexNowUrlValidationResult {
  validUrls: string[];
  duplicatesRemoved: number;
  rejected: IndexNowUrlRejection[];
}

export interface IndexNowPayload {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
}

export interface SubmitIndexNowOptions {
  event?: IndexNowEventType;
  publicDir?: string;
  keyFilename?: string;
  dryRun?: boolean;
  endpoint?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export type IndexNowErrorCode =
  | 'REQUEST_TIMEOUT'
  | 'NETWORK_ERROR'
  | 'HTTP_400'
  | 'HTTP_403'
  | 'HTTP_422'
  | 'HTTP_429'
  | 'HTTP_ERROR';

export interface SubmitIndexNowResult {
  accepted: boolean;
  dryRun: boolean;
  event: IndexNowEventType;
  endpoint: string;
  statusCode?: number;
  errorCode?: IndexNowErrorCode;
  retryAfter?: string;
  retryAfterSeconds?: number;
  keyFilename: string;
  submittedCount: number;
  duplicatesRemoved: number;
  rejected: IndexNowUrlRejection[];
  note: string;
}

function isRetiredLegacyPath(lowerNormalizedPath: string): boolean {
  return OBSOLETE_PERSONAL_FINANCE_PREFIXES.some(
    (prefix) => lowerNormalizedPath === prefix || lowerNormalizedPath.startsWith(`${prefix}/`)
  );
}

export function parseRetryAfterHeader(
  rawHeader: string | null | undefined,
  nowMs = Date.now()
): { retryAfter?: string; retryAfterSeconds?: number } {
  const trimmed = String(rawHeader ?? '').trim();
  if (!trimmed) return {};
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return { retryAfter: trimmed, retryAfterSeconds: seconds };
    }
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return {
      retryAfter: trimmed,
      retryAfterSeconds: Math.max(0, Math.ceil((parsedDate - nowMs) / 1000)),
    };
  }
  return { retryAfter: trimmed };
}

function describeIndexNowStatus(
  status: number,
  keyFilename: string,
  retryAfterInfo: { retryAfter?: string; retryAfterSeconds?: number }
): { accepted: boolean; errorCode?: IndexNowErrorCode; note: string } {
  if (status === 200) {
    return {
      accepted: true,
      note: 'HTTP 200 received: URLs were accepted by IndexNow for crawling/review. This does NOT guarantee search engine indexing or ranking.',
    };
  }
  if (status === 202) {
    return {
      accepted: true,
      note: 'HTTP 202 received: URLs were accepted by IndexNow (key validation pending). This does NOT guarantee search engine indexing or ranking.',
    };
  }
  if (status === 400) {
    return {
      accepted: false,
      errorCode: 'HTTP_400',
      note: 'HTTP 400 Bad Request: IndexNow rejected the request format or JSON payload. Verify host, key, keyLocation, and urlList encoding.',
    };
  }
  if (status === 403) {
    return {
      accepted: false,
      errorCode: 'HTTP_403',
      note: `HTTP 403 Forbidden: IndexNow rejected the key or could not validate ${CANONICAL_ORIGIN}/${keyFilename}. Confirm the file is publicly reachable with HTTP 200 and exact UTF-8 content.`,
    };
  }
  if (status === 422) {
    return {
      accepted: false,
      errorCode: 'HTTP_422',
      note: 'HTTP 422 Unprocessable Entity: One or more URLs do not belong to the declared host or the key does not match the IndexNow schema.',
    };
  }
  if (status === 429) {
    const waitHint =
      retryAfterInfo.retryAfterSeconds !== undefined
        ? ` Retry-After indicates waiting at least ${retryAfterInfo.retryAfterSeconds} second(s) before a manual retry.`
        : retryAfterInfo.retryAfter
        ? ` Retry-After header: "${retryAfterInfo.retryAfter}".`
        : ' Wait before retrying manually.';
    return {
      accepted: false,
      errorCode: 'HTTP_429',
      note: `HTTP 429 Too Many Requests: Rate limited by IndexNow (potential spam threshold). No automatic retry was performed.${waitHint}`,
    };
  }
  return {
    accepted: false,
    errorCode: 'HTTP_ERROR',
    note: `IndexNow returned unexpected HTTP ${status}. Verify endpoint availability and hosted key file at ${CANONICAL_ORIGIN}/${keyFilename}.`,
  };
}

export function isValidIndexNowKey(rawKey: string): boolean {
  return INDEXNOW_KEY_PATTERN.test(rawKey);
}

/**
 * Validates that a local UTF-8 IndexNow key verification file matches the IndexNow spec:
 * - Filename must be `<key>.txt`
 * - `<key>` must be 8-128 characters using `[a-zA-Z0-9-]`
 * - UTF-8 file contents (strict, no BOM or extra whitespace) must equal `<key>` exactly
 */
export function validateIndexNowKeyFile(keyFilePath: string): IndexNowKeyValidationResult {
  const keyFilename = path.basename(keyFilePath);
  if (!keyFilename.endsWith('.txt')) {
    return { valid: false, keyFilename, reason: 'IndexNow key file must have a .txt extension.' };
  }

  const expectedKey = keyFilename.slice(0, -4);
  if (!isValidIndexNowKey(expectedKey)) {
    return {
      valid: false,
      keyFilename,
      reason: 'Key filename stem must be 8-128 characters containing only letters, digits, or hyphens.',
    };
  }

  if (!fs.existsSync(keyFilePath)) {
    return { valid: false, keyFilename, reason: `Key file not found: ${keyFilename}` };
  }

  const rawBuffer = fs.readFileSync(keyFilePath);
  // Reject UTF-8 BOM
  if (
    rawBuffer.length >= 3 &&
    rawBuffer[0] === 0xef &&
    rawBuffer[1] === 0xbb &&
    rawBuffer[2] === 0xbf
  ) {
    return { valid: false, keyFilename, reason: 'Key file must not include a UTF-8 BOM.' };
  }

  const content = rawBuffer.toString('utf8');
  if (content !== expectedKey) {
    return {
      valid: false,
      keyFilename,
      reason: 'Key file UTF-8 content must exactly match its filename stem with no extra whitespace.',
    };
  }

  return { valid: true, keyFilename, key: content };
}

/**
 * Discovers the active public IndexNow key file inside `publicDir`.
 * Refuses ambiguous setups (zero or multiple valid key files unless `preferredKeyFilename` is specified).
 */
export function discoverAndValidateIndexNowKeyFile(
  publicDir = path.resolve(process.cwd(), 'public'),
  preferredKeyFilename?: string
): { key: string; keyFilename: string; keyLocation: string } {
  if (preferredKeyFilename) {
    const safeName = path.basename(preferredKeyFilename);
    const result = validateIndexNowKeyFile(path.join(publicDir, safeName));
    if (!result.valid || !result.key) {
      throw new Error(`Invalid IndexNow key file (${safeName}): ${result.reason}`);
    }
    return {
      key: result.key,
      keyFilename: result.keyFilename,
      keyLocation: `${CANONICAL_ORIGIN}/${result.keyFilename}`,
    };
  }

  if (!fs.existsSync(publicDir)) {
    throw new Error(`Public directory not found: ${publicDir}`);
  }

  const candidates = fs
    .readdirSync(publicDir)
    .filter((name) => name.endsWith('.txt') && name.toLowerCase() !== 'robots.txt')
    .map((name) => validateIndexNowKeyFile(path.join(publicDir, name)))
    .filter((res): res is IndexNowKeyValidationResult & { key: string } => res.valid && Boolean(res.key));

  if (candidates.length === 0) {
    throw new Error(`No valid IndexNow key file found in ${publicDir}`);
  }
  if (candidates.length > 1) {
    throw new Error(
      `Multiple valid IndexNow key files found (${candidates.map((c) => c.keyFilename).join(', ')}). Specify --key-file.`
    );
  }

  const chosen = candidates[0];
  return {
    key: chosen.key,
    keyFilename: chosen.keyFilename,
    keyLocation: `${CANONICAL_ORIGIN}/${chosen.keyFilename}`,
  };
}

function normalizeCheckPath(rawPathname: string): string {
  const collapsed = rawPathname.replace(/\/+/g, '/');
  if (collapsed === '/') return '/';
  return collapsed.replace(/\/+$/, '') || '/';
}

/**
 * Validates and deduplicates explicitly supplied IndexNow URLs.
 * Allows added, updated, and deleted canonical-host public URLs while strictly rejecting:
 * - Wrong scheme, non-canonical host, apex domain, preview URLs, localhost, ports, credentials
 * - Fragments (#...)
 * - Private/internal routes (/app, /api/, /_template, /__gonePath, disallowed query params)
 * - Verification/system files (robots.txt, sitemap.xml, key file)
 */
export function validateAndNormalizeIndexNowUrls(
  rawUrls: string[],
  options: {
    event?: IndexNowEventType;
    keyFilename?: string;
    maxUrls?: number;
  } = {}
): IndexNowUrlValidationResult {
  const event: IndexNowEventType = options.event ?? 'updated';
  const maxUrls = options.maxUrls ?? INDEXNOW_MAX_URLS_PER_BATCH;
  const keyPath = options.keyFilename ? `/${options.keyFilename.toLowerCase()}` : null;
  const seen = new Set<string>();
  const validUrls: string[] = [];
  const rejected: IndexNowUrlRejection[] = [];
  let duplicatesRemoved = 0;

  for (const input of rawUrls) {
    const trimmed = String(input ?? '').trim();
    if (!trimmed) {
      rejected.push({ url: String(input ?? ''), reason: 'Empty URL entry.' });
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      rejected.push({ url: trimmed, reason: 'Malformed URL.' });
      continue;
    }

    if (parsed.protocol !== 'https:') {
      rejected.push({ url: trimmed, reason: 'Only https:// URLs are allowed.' });
      continue;
    }

    if (parsed.username || parsed.password) {
      rejected.push({ url: trimmed, reason: 'URLs with embedded credentials are not allowed.' });
      continue;
    }

    if (parsed.host !== CANONICAL_HOST) {
      rejected.push({
        url: trimmed,
        reason: `Host must be exactly ${CANONICAL_HOST} (got ${parsed.host}).`,
      });
      continue;
    }

    if (parsed.hash) {
      rejected.push({ url: trimmed, reason: 'URLs with hash fragments (#...) are not allowed.' });
      continue;
    }

    const normalizedPath = normalizeCheckPath(parsed.pathname);
    const lowerPath = normalizedPath.toLowerCase();

    if (
      PRIVATE_PATH_PREFIXES.some(
        (prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`)
      )
    ) {
      rejected.push({ url: trimmed, reason: `Private or internal route is excluded: ${normalizedPath}` });
      continue;
    }

    if (lowerPath === '/_template.html') {
      rejected.push({ url: trimmed, reason: 'Internal template route is excluded.' });
      continue;
    }

    if (NON_PAGE_PATHS.has(lowerPath) || (keyPath && lowerPath === keyPath)) {
      rejected.push({ url: trimmed, reason: `Non-page system/verification file is excluded: ${normalizedPath}` });
      continue;
    }

    let blockedQueryKey: string | null = null;
    for (const key of parsed.searchParams.keys()) {
      const lowerKey = key.toLowerCase();
      // Always reject internal __gonePath parameter even for deleted notifications.
      if (lowerKey === '__gonepath') {
        blockedQueryKey = key;
        break;
      }
      // For permanently removed legacy routes under --event deleted, allow legacy
      // pagination/filter query params (e.g. /schemes?page=48) so crawlers re-check 410.
      if (DISALLOWED_QUERY_PARAMS.has(lowerKey)) {
        const allowLegacyDeletedParam =
          event === 'deleted' && isRetiredLegacyPath(lowerPath);
        if (!allowLegacyDeletedParam) {
          blockedQueryKey = key;
          break;
        }
      }
    }
    if (blockedQueryKey) {
      rejected.push({
        url: trimmed,
        reason: `Disallowed query parameter is excluded: ${blockedQueryKey}`,
      });
      continue;
    }

    // Sort query parameters deterministically so ?a=1&b=2 and ?b=2&a=1 deduplicate cleanly
    const sortedParams = new URLSearchParams(parsed.searchParams);
    sortedParams.sort();
    const normalizedSearch = sortedParams.toString();

    // Preserve canonical root slash and clean non-root paths (without trailing slash)
    const canonicalFormatted = `${CANONICAL_ORIGIN}${normalizedPath}${
      normalizedSearch ? `?${normalizedSearch}` : ''
    }`;

    if (seen.has(canonicalFormatted)) {
      duplicatesRemoved += 1;
      continue;
    }

    seen.add(canonicalFormatted);
    validUrls.push(canonicalFormatted);
  }

  if (validUrls.length > maxUrls) {
    throw new Error(
      `IndexNow batch contains ${validUrls.length} URLs, exceeding the maximum of ${maxUrls} per request.`
    );
  }

  return { validUrls, duplicatesRemoved, rejected };
}

export function buildIndexNowPayload(params: {
  key: string;
  keyFilename: string;
  urlList: string[];
  host?: string;
}): IndexNowPayload {
  const host = params.host ?? CANONICAL_HOST;
  if (host !== CANONICAL_HOST) {
    throw new Error(`Invalid IndexNow host "${host}". Expected "${CANONICAL_HOST}".`);
  }
  if (!isValidIndexNowKey(params.key)) {
    throw new Error('Invalid IndexNow key format.');
  }
  if (params.keyFilename !== `${params.key}.txt`) {
    throw new Error('IndexNow keyFilename must exactly match <key>.txt.');
  }
  if (!Array.isArray(params.urlList) || params.urlList.length === 0) {
    throw new Error('IndexNow urlList must contain at least one valid URL.');
  }
  return {
    host,
    key: params.key,
    keyLocation: `${CANONICAL_ORIGIN}/${params.keyFilename}`,
    urlList: [...params.urlList],
  };
}

export async function submitIndexNowUrls(
  rawUrls: string[],
  options: SubmitIndexNowOptions = {}
): Promise<SubmitIndexNowResult> {
  const event: IndexNowEventType = options.event ?? 'updated';
  if (!VALID_EVENTS.has(event)) {
    throw new Error(`Unsupported event "${event}". Use added, updated, or deleted.`);
  }

  const env = options.env ?? process.env;
  const dryRun = Boolean(options.dryRun);
  const endpoint = options.endpoint ?? INDEXNOW_ENDPOINT;
  const timeoutMs = options.timeoutMs ?? INDEXNOW_DEFAULT_TIMEOUT_MS;

  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < INDEXNOW_MIN_TIMEOUT_MS ||
    timeoutMs > INDEXNOW_MAX_TIMEOUT_MS
  ) {
    throw new Error(
      `Invalid timeoutMs "${timeoutMs}". Expected an integer between ${INDEXNOW_MIN_TIMEOUT_MS} and ${INDEXNOW_MAX_TIMEOUT_MS}.`
    );
  }

  if (!dryRun && env.VERCEL_ENV === 'preview') {
    throw new Error('Refusing to submit IndexNow notifications from a Vercel preview deployment.');
  }

  const { key, keyFilename } = discoverAndValidateIndexNowKeyFile(
    options.publicDir,
    options.keyFilename
  );

  const validation = validateAndNormalizeIndexNowUrls(rawUrls, { event, keyFilename });
  if (validation.rejected.length > 0) {
    const first = validation.rejected[0];
    throw new Error(
      `Rejected ${validation.rejected.length} invalid URL(s). First failure: "${first.url}" — ${first.reason}`
    );
  }
  if (validation.validUrls.length === 0) {
    throw new Error('No valid URLs provided. Pass explicit canonical URLs (do not submit full sitemap on every build).');
  }

  const payload = buildIndexNowPayload({
    key,
    keyFilename,
    urlList: validation.validUrls,
  });

  if (dryRun) {
    return {
      accepted: true,
      dryRun: true,
      event,
      endpoint,
      keyFilename,
      submittedCount: payload.urlList.length,
      duplicatesRemoved: validation.duplicatesRemoved,
      rejected: validation.rejected,
      note: 'Dry run only — no HTTP request was sent to IndexNow.',
    };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch is unavailable in this Node.js runtime.');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`IndexNow request timed out after ${timeoutMs}ms.`));
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut || controller.signal.aborted) {
      return {
        accepted: false,
        dryRun: false,
        event,
        endpoint,
        errorCode: 'REQUEST_TIMEOUT',
        keyFilename,
        submittedCount: payload.urlList.length,
        duplicatesRemoved: validation.duplicatesRemoved,
        rejected: validation.rejected,
        note: `IndexNow request timed out after ${timeoutMs}ms. No automatic retry was performed.`,
      };
    }
    const safeReason =
      err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200);
    return {
      accepted: false,
      dryRun: false,
      event,
      endpoint,
      errorCode: 'NETWORK_ERROR',
      keyFilename,
      submittedCount: payload.urlList.length,
      duplicatesRemoved: validation.duplicatesRemoved,
      rejected: validation.rejected,
      note: `Network error contacting IndexNow (${safeReason}). No automatic retry was performed.`,
    };
  } finally {
    clearTimeout(timeoutHandle);
  }

  const retryAfterInfo =
    response.status === 429
      ? parseRetryAfterHeader(response.headers?.get?.('retry-after'))
      : {};
  const statusOutcome = describeIndexNowStatus(response.status, keyFilename, retryAfterInfo);

  return {
    accepted: statusOutcome.accepted,
    dryRun: false,
    event,
    endpoint,
    statusCode: response.status,
    errorCode: statusOutcome.errorCode,
    retryAfter: retryAfterInfo.retryAfter,
    retryAfterSeconds: retryAfterInfo.retryAfterSeconds,
    keyFilename,
    submittedCount: payload.urlList.length,
    duplicatesRemoved: validation.duplicatesRemoved,
    rejected: validation.rejected,
    note: statusOutcome.note,
  };
}

function parseCliArgs(argv: string[]): {
  event: IndexNowEventType;
  dryRun: boolean;
  help: boolean;
  keyFilename?: string;
  timeoutMs?: number;
  urls: string[];
} {
  let event: IndexNowEventType = 'updated';
  let dryRun = false;
  let help = false;
  let keyFilename: string | undefined;
  let timeoutMs: number | undefined;
  const urls: string[] = [];

  const parseTimeoutValue = (rawVal: string): number => {
    if (!/^\d+$/.test(rawVal)) {
      throw new Error(
        `Invalid --timeout-ms value "${rawVal}". Expected an integer between ${INDEXNOW_MIN_TIMEOUT_MS} and ${INDEXNOW_MAX_TIMEOUT_MS}.`
      );
    }
    const parsed = Number(rawVal);
    if (parsed < INDEXNOW_MIN_TIMEOUT_MS || parsed > INDEXNOW_MAX_TIMEOUT_MS) {
      throw new Error(
        `Invalid --timeout-ms value "${rawVal}". Expected an integer between ${INDEXNOW_MIN_TIMEOUT_MS} and ${INDEXNOW_MAX_TIMEOUT_MS}.`
      );
    }
    return parsed;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--event=')) {
      const val = arg.slice('--event='.length) as IndexNowEventType;
      if (!VALID_EVENTS.has(val)) {
        throw new Error(`Invalid --event value "${val}". Expected added, updated, or deleted.`);
      }
      event = val;
    } else if (arg === '--event' && i + 1 < argv.length) {
      const val = argv[++i] as IndexNowEventType;
      if (!VALID_EVENTS.has(val)) {
        throw new Error(`Invalid --event value "${val}". Expected added, updated, or deleted.`);
      }
      event = val;
    } else if (arg.startsWith('--timeout-ms=')) {
      timeoutMs = parseTimeoutValue(arg.slice('--timeout-ms='.length));
    } else if (arg === '--timeout-ms' && i + 1 < argv.length) {
      timeoutMs = parseTimeoutValue(argv[++i]);
    } else if (arg.startsWith('--key-file=')) {
      keyFilename = arg.slice('--key-file='.length);
    } else if (arg === '--key-file' && i + 1 < argv.length) {
      keyFilename = argv[++i];
    } else if (arg.startsWith('--urls=')) {
      urls.push(...arg.slice('--urls='.length).split(',').filter(Boolean));
    } else if (arg === '--urls') {
      // consume subsequent non-flag arguments
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        urls.push(argv[++i]);
      }
    } else if (!arg.startsWith('--')) {
      urls.push(arg);
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }

  return { event, dryRun, help, keyFilename, timeoutMs, urls };
}

async function runCli() {
  const args = parseCliArgs(process.argv.slice(2));

  if (args.help) {
    console.log(
      [
        'Usage:',
        '  npm run indexnow:submit -- [--event added|updated|deleted] [--dry-run] [--timeout-ms <ms>] <url1> [url2 ...]',
        '',
        'Notes:',
        `  - Only accepts canonical URLs under ${CANONICAL_ORIGIN}`,
        '  - Rejects private routes (/app, /api/), preview URLs, fragments, and duplicates',
        '  - Added, updated, and deleted URLs use the shared IndexNow endpoint (crawlers re-verify 200/404/410 status)',
        '  - Parameterized legacy URLs (e.g. /schemes?page=48) are permitted ONLY under --event deleted',
        '  - Does NOT run automatically on build and never submits the entire sitemap blindly',
      ].join('\n')
    );
    return;
  }

  const result = await submitIndexNowUrls(args.urls, {
    event: args.event,
    dryRun: args.dryRun,
    keyFilename: args.keyFilename,
    timeoutMs: args.timeoutMs,
  });

  console.log(
    JSON.stringify(
      {
        accepted: result.accepted,
        dryRun: result.dryRun,
        event: result.event,
        endpoint: result.endpoint,
        statusCode: result.statusCode ?? null,
        errorCode: result.errorCode ?? null,
        retryAfter: result.retryAfter ?? null,
        retryAfterSeconds: result.retryAfterSeconds ?? null,
        keyFile: result.keyFilename,
        submittedCount: result.submittedCount,
        duplicatesRemoved: result.duplicatesRemoved,
        note: result.note,
      },
      null,
      2
    )
  );

  if (!result.accepted) {
    process.exitCode = 1;
  }
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  runCli().catch((err) => {
    console.error(`[indexnow] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
