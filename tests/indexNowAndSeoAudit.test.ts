import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_MAX_URLS_PER_BATCH,
  CANONICAL_HOST,
  CANONICAL_ORIGIN,
  validateIndexNowKeyFile,
  discoverAndValidateIndexNowKeyFile,
  validateAndNormalizeIndexNowUrls,
  buildIndexNowPayload,
  parseRetryAfterHeader,
  submitIndexNowUrls,
} from '../scripts/indexnow-submit';
import {
  OBSOLETE_PERSONAL_FINANCE_PREFIXES,
  RESOURCE_ARTICLES,
  resolveRouteAudit,
  resolvePageSeoMetadata,
  getHreflangAlternates,
  getCanonicalSitemapEntries,
  renderSitemapXml,
} from '../src/seoContent';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

test('public IndexNow key file exists, is valid UTF-8 with no BOM/whitespace, and matches its filename stem', () => {
  const discovered = discoverAndValidateIndexNowKeyFile(PUBLIC_DIR);
  assert.match(discovered.key, /^[a-f0-9]{32}$/);
  assert.equal(discovered.keyFilename, `${discovered.key}.txt`);
  assert.equal(discovered.keyLocation, `${CANONICAL_ORIGIN}/${discovered.keyFilename}`);

  const fullPath = path.join(PUBLIC_DIR, discovered.keyFilename);
  const check = validateIndexNowKeyFile(fullPath);
  assert.equal(check.valid, true);
  assert.equal(check.key, discovered.key);
});

test('validateIndexNowKeyFile rejects BOM, trailing newline, wrong content, and bad filenames', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'indexnow-key-test-'));
  try {
    const sampleKey = 'abcdef0123456789abcdef0123456789';

    // Trailing newline rejected
    const nlPath = path.join(tmpDir, `${sampleKey}.txt`);
    fs.writeFileSync(nlPath, `${sampleKey}\n`, 'utf8');
    assert.equal(validateIndexNowKeyFile(nlPath).valid, false);

    // UTF-8 BOM rejected
    fs.writeFileSync(
      nlPath,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(sampleKey, 'utf8')])
    );
    assert.equal(validateIndexNowKeyFile(nlPath).valid, false);

    // Content mismatch rejected
    fs.writeFileSync(nlPath, '00000000000000000000000000000000', 'utf8');
    assert.equal(validateIndexNowKeyFile(nlPath).valid, false);

    // Short filename stem rejected
    const shortPath = path.join(tmpDir, 'short.txt');
    fs.writeFileSync(shortPath, 'short', 'utf8');
    assert.equal(validateIndexNowKeyFile(shortPath).valid, false);

    // Exact match accepted
    fs.writeFileSync(nlPath, sampleKey, 'utf8');
    assert.equal(validateIndexNowKeyFile(nlPath).valid, true);

    // Ambiguous multiple valid key files rejected
    const secondKey = '11111111222222223333333344444444';
    fs.writeFileSync(path.join(tmpDir, `${secondKey}.txt`), secondKey, 'utf8');
    assert.throws(() => discoverAndValidateIndexNowKeyFile(tmpDir), /Multiple valid IndexNow key files/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateAndNormalizeIndexNowUrls accepts canonical URLs, removes duplicates, and rejects invalid/wrong-host/private/preview URLs', () => {
  const { keyFilename } = discoverAndValidateIndexNowKeyFile(PUBLIC_DIR);
  const result = validateAndNormalizeIndexNowUrls(
    [
      // Valid (including duplicates and trailing slash variant)
      'https://www.casaarthiai.in/',
      'https://www.casaarthiai.in',
      'https://www.casaarthiai.in/features',
      'https://www.casaarthiai.in/features/',
      'https://www.casaarthiai.in/hi/gst-invoice-to-tally',
      'https://www.casaarthiai.in/blog/gstr-2b-reconciliation-in-excel-step-by-step',
      // Invalid / rejected
      '',
      'not-a-url',
      'http://www.casaarthiai.in/pricing',
      'https://casaarthiai.in/pricing',
      'https://preview-abc.vercel.app/pricing',
      'https://ais-dev-example.asia-southeast1.run.app/pricing',
      'http://localhost:3000/features',
      'https://example.com/features',
      'https://user:pass@www.casaarthiai.in/features',
      'https://www.casaarthiai.in/features#top',
      'https://www.casaarthiai.in/app',
      'https://www.casaarthiai.in/app/settings',
      'https://www.casaarthiai.in/api/extract-document',
      'https://www.casaarthiai.in/api//v1/extract',
      'https://www.casaarthiai.in/_template.html',
      'https://www.casaarthiai.in/schemes?page=2',
      'https://www.casaarthiai.in/?__gonePath=/schemes',
      'https://www.casaarthiai.in/robots.txt',
      'https://www.casaarthiai.in/sitemap.xml',
      `https://www.casaarthiai.in/${keyFilename}`,
    ],
    { keyFilename }
  );

  assert.deepEqual(result.validUrls, [
    'https://www.casaarthiai.in/',
    'https://www.casaarthiai.in/features',
    'https://www.casaarthiai.in/hi/gst-invoice-to-tally',
    'https://www.casaarthiai.in/blog/gstr-2b-reconciliation-in-excel-step-by-step',
  ]);
  assert.equal(result.duplicatesRemoved, 2);
  assert.equal(result.rejected.length, 20);
});

test('buildIndexNowPayload and submitIndexNowUrls enforce official endpoint, payload format, events, preview block, and honest acceptance message', async () => {
  const { key, keyFilename } = discoverAndValidateIndexNowKeyFile(PUBLIC_DIR);

  const payload = buildIndexNowPayload({
    key,
    keyFilename,
    urlList: ['https://www.casaarthiai.in/pricing'],
  });
  assert.deepEqual(payload, {
    host: CANONICAL_HOST,
    key,
    keyLocation: `${CANONICAL_ORIGIN}/${keyFilename}`,
    urlList: ['https://www.casaarthiai.in/pricing'],
  });
  assert.throws(() =>
    buildIndexNowPayload({
      key,
      keyFilename,
      host: 'casaarthiai.in',
      urlList: ['https://www.casaarthiai.in/pricing'],
    })
  );

  // Refuses empty URL list
  await assert.rejects(() => submitIndexNowUrls([], { dryRun: true }), /No valid URLs/);

  // Refuses Vercel preview environment on live submit
  await assert.rejects(
    () =>
      submitIndexNowUrls(['https://www.casaarthiai.in/pricing'], {
        env: { VERCEL_ENV: 'preview' },
      }),
    /preview deployment/i
  );

  // Dry run sends zero network requests
  let called = 0;
  const dryRes = await submitIndexNowUrls(['https://www.casaarthiai.in/pricing'], {
    dryRun: true,
    event: 'added',
    fetchImpl: (async () => {
      called++;
      return new Response(null, { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(called, 0);
  assert.equal(dryRes.dryRun, true);
  assert.equal(dryRes.event, 'added');

  // Live submit (mocked) verifies official endpoint, POST body, 202 accepted, and deleted URL event
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const liveRes = await submitIndexNowUrls(
    ['https://www.casaarthiai.in/disclaimer', 'https://www.casaarthiai.in/disclaimer'],
    {
      event: 'deleted',
      env: { VERCEL_ENV: 'production' },
      fetchImpl: (async (url, init) => {
        capturedUrl = String(url);
        capturedInit = init;
        return new Response(null, { status: 202 });
      }) as typeof fetch,
    }
  );
  assert.equal(capturedUrl, INDEXNOW_ENDPOINT);
  assert.equal(capturedInit?.method, 'POST');
  assert.equal(
    (capturedInit?.headers as Record<string, string>)['Content-Type'],
    'application/json; charset=utf-8'
  );
  assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
    host: CANONICAL_HOST,
    key,
    keyLocation: `${CANONICAL_ORIGIN}/${keyFilename}`,
    urlList: ['https://www.casaarthiai.in/disclaimer'],
  });
  assert.equal(liveRes.accepted, true);
  assert.equal(liveRes.statusCode, 202);
  assert.equal(liveRes.duplicatesRemoved, 1);
  assert.match(liveRes.note, /does NOT guarantee search engine indexing/i);

  // Rejected HTTP response returns accepted: false
  const failRes = await submitIndexNowUrls(['https://www.casaarthiai.in/pricing'], {
    event: 'updated',
    fetchImpl: (async () => new Response(null, { status: 422 })) as typeof fetch,
  });
  assert.equal(failRes.accepted, false);
  assert.equal(failRes.statusCode, 422);
});

test('package.json keeps build decoupled from IndexNow submission and preserves robots.txt', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  assert.equal(pkg.scripts['indexnow:submit'], 'tsx scripts/indexnow-submit.ts');
  assert.equal(/indexnow/i.test(pkg.scripts.build || ''), false, 'build must not auto-submit IndexNow');

  const robots = fs.readFileSync(path.join(PUBLIC_DIR, 'robots.txt'), 'utf8');
  assert.ok(robots.includes('Disallow: /app'));
  assert.ok(robots.includes('Disallow: /api/'));
  assert.ok(robots.includes('Sitemap: https://www.casaarthiai.in/sitemap.xml'));
});

test('legacy /disclaimer and all obsolete Paisa Saarthi prefixes align across seoContent.ts, api/index.ts, and vercel.json as 410 Gone', () => {
  assert.ok(OBSOLETE_PERSONAL_FINANCE_PREFIXES.includes('/disclaimer'));

  const audit = resolveRouteAudit('/disclaimer');
  assert.equal(audit.routeKind, 'obsolete_gone');
  assert.equal(audit.statusCode, 410);
  assert.equal(audit.robots, 'noindex, nofollow');
  assert.equal(audit.redirectTo, undefined);

  const seo = resolvePageSeoMetadata('/disclaimer');
  assert.equal(seo.statusCode, 410);
  assert.equal(seo.canonicalUrl, '');

  const apiSrc = fs.readFileSync(path.join(ROOT_DIR, 'api', 'index.ts'), 'utf8');
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8')) as {
    redirects?: Array<{ source: string; destination: string; permanent?: boolean }>;
    rewrites?: Array<{ source: string; destination: string }>;
  };

  for (const prefix of OBSOLETE_PERSONAL_FINANCE_PREFIXES) {
    assert.ok(apiSrc.includes(`'${prefix}'`), `api/index.ts missing retired prefix ${prefix}`);
    assert.ok(
      (vercelCfg.rewrites ?? []).some(
        (r) => r.source === prefix && r.destination === `/api/index?__gonePath=${prefix}`
      ),
      `vercel.json missing 410 rewrite for ${prefix}`
    );
    assert.ok(
      !(vercelCfg.redirects ?? []).some((r) => r.source === prefix),
      `vercel.json must not 301-redirect retired prefix ${prefix}`
    );
  }

  // Root apex -> www 301 redirect remains intact
  assert.ok(
    (vercelCfg.redirects ?? []).some(
      (r) =>
        r.source === '/:path*' &&
        r.destination === 'https://www.casaarthiai.in/:path*' &&
        r.permanent === true
    ),
    'apex to www 301 redirect must remain intact'
  );
});

test('public/sitemap.xml matches blogData.ts lastmod dates, contains zero legacy URLs, and preserves symmetric EN/HI hreflang pairs', () => {
  const xml = fs.readFileSync(path.join(PUBLIC_DIR, 'sitemap.xml'), 'utf8');
  const xmlEntries = [
    ...xml.matchAll(
      /<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>\s*<changefreq>([^<]+)<\/changefreq>\s*<priority>([^<]+)<\/priority>\s*<\/url>/g
    ),
  ].map((m) => ({ loc: m[1], lastmod: m[2], changefreq: m[3], priority: m[4] }));
  const xmlMap = new Map(xmlEntries.map((e) => [e.loc, e]));

  for (const article of RESOURCE_ARTICLES) {
    const loc = `${CANONICAL_ORIGIN}/blog/${article.slug}`;
    const expectedDate = article.modifiedDate || article.publishedDate;
    const entry = xmlMap.get(loc);
    assert.ok(entry, `Missing blog article in public/sitemap.xml: ${loc}`);
    assert.equal(entry.lastmod, expectedDate, `Stale lastmod for ${loc}`);
  }

  for (const entry of getCanonicalSitemapEntries()) {
    const u = new URL(entry.loc);
    assert.equal(u.origin, CANONICAL_ORIGIN);
    const meta = resolvePageSeoMetadata(u.pathname);
    assert.equal(meta.statusCode, 200);
    assert.equal(meta.robots, 'index, follow');
    assert.equal(meta.canonicalUrl, entry.loc);
    const alt = getHreflangAlternates(u.pathname);
    if (alt) {
      assert.ok(xmlMap.has(alt.enUrl), `Missing EN hreflang peer in sitemap: ${alt.enUrl}`);
      assert.ok(xmlMap.has(alt.hiUrl), `Missing HI hreflang peer in sitemap: ${alt.hiUrl}`);
    }
  }

  for (const prefix of OBSOLETE_PERSONAL_FINANCE_PREFIXES) {
    assert.ok(!xml.includes(`${CANONICAL_ORIGIN}${prefix}`), `Retired path ${prefix} must not be in sitemap.xml`);
  }
});

test('built dist/ publishes matching IndexNow key file and authoritative sitemap.xml byte-for-byte', (t) => {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    t.skip('dist/ not built yet');
    return;
  }
  const { keyFilename } = discoverAndValidateIndexNowKeyFile(PUBLIC_DIR);
  const pubBytes = fs.readFileSync(path.join(PUBLIC_DIR, keyFilename));
  const distPath = path.join(DIST_DIR, keyFilename);
  assert.ok(fs.existsSync(distPath), `dist/${keyFilename} missing after build`);
  assert.ok(fs.readFileSync(distPath).equals(pubBytes));

  // Verify static public/sitemap.xml, dynamic renderSitemapXml(), and built dist/sitemap.xml agree on all 39 URLs
  const canonicalXml = renderSitemapXml(getCanonicalSitemapEntries());
  const parseEntries = (xml: string) =>
    [
      ...xml.matchAll(
        /<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>\s*<changefreq>([^<]+)<\/changefreq>\s*<priority>([^<]+)<\/priority>\s*<\/url>/g
      ),
    ].map((m) => ({ loc: m[1], lastmod: m[2], changefreq: m[3], priority: m[4] }));

  const pubEntries = parseEntries(fs.readFileSync(path.join(PUBLIC_DIR, 'sitemap.xml'), 'utf8'));
  const distEntries = parseEntries(fs.readFileSync(path.join(DIST_DIR, 'sitemap.xml'), 'utf8'));
  const fnEntries = parseEntries(canonicalXml);
  assert.equal(fnEntries.length, 39);
  assert.deepEqual(pubEntries, fnEntries, 'public/sitemap.xml must match getCanonicalSitemapEntries()');
  assert.deepEqual(distEntries, fnEntries, 'dist/sitemap.xml must match getCanonicalSitemapEntries()');
  assert.equal(
    fs.readFileSync(path.join(DIST_DIR, 'sitemap.xml'), 'utf8'),
    canonicalXml,
    'dist/sitemap.xml must equal renderSitemapXml() byte-for-byte'
  );
});

test('IndexNow enforces 10,000-URL batch cap, deduplicates reordered query params, and safely scopes parameterized deleted URLs', async () => {
  const { keyFilename } = discoverAndValidateIndexNowKeyFile(PUBLIC_DIR);

  // Query param order normalization & deduplication (allowed non-disallowed params)
  const dedup = validateAndNormalizeIndexNowUrls(
    [
      'https://www.casaarthiai.in/features?b=2&a=1',
      'https://www.casaarthiai.in/features/?a=1&b=2',
    ],
    { keyFilename }
  );
  assert.deepEqual(dedup.validUrls, ['https://www.casaarthiai.in/features?a=1&b=2']);
  assert.equal(dedup.duplicatesRemoved, 1);

  // Parameterized retired legacy URL allowed ONLY under event: 'deleted'
  const deletedLegacy = validateAndNormalizeIndexNowUrls(
    ['https://www.casaarthiai.in/schemes?page=48'],
    { event: 'deleted', keyFilename }
  );
  assert.deepEqual(deletedLegacy.validUrls, ['https://www.casaarthiai.in/schemes?page=48']);
  assert.equal(deletedLegacy.rejected.length, 0);

  // Still rejected under event: 'updated'
  const updatedLegacy = validateAndNormalizeIndexNowUrls(
    ['https://www.casaarthiai.in/schemes?page=48'],
    { event: 'updated', keyFilename }
  );
  assert.equal(updatedLegacy.validUrls.length, 0);
  assert.equal(updatedLegacy.rejected.length, 1);

  // Even under event: 'deleted', non-retired parameterized, private, __gonePath, and preview URLs remain rejected
  const blockedDeleted = validateAndNormalizeIndexNowUrls(
    [
      'https://www.casaarthiai.in/pricing?page=2',
      'https://www.casaarthiai.in/app?page=1',
      'https://www.casaarthiai.in/api/v1/extract?page=1',
      'https://www.casaarthiai.in/schemes?__gonePath=/features',
      'https://preview.vercel.app/schemes?page=48',
    ],
    { event: 'deleted', keyFilename }
  );
  assert.equal(blockedDeleted.validUrls.length, 0);
  assert.equal(blockedDeleted.rejected.length, 5);

  // Batch overflow (> 10,000 unique URLs) rejected; 10,000 unique + duplicate accepted in dry-run
  const tenThousand = Array.from(
    { length: INDEXNOW_MAX_URLS_PER_BATCH },
    (_, i) => `https://www.casaarthiai.in/blog/post-${i}`
  );
  const exactMaxRes = await submitIndexNowUrls([...tenThousand, tenThousand[0]], {
    dryRun: true,
    event: 'updated',
  });
  assert.equal(exactMaxRes.submittedCount, INDEXNOW_MAX_URLS_PER_BATCH);
  assert.equal(exactMaxRes.duplicatesRemoved, 1);

  const overflow = [...tenThousand, 'https://www.casaarthiai.in/blog/post-overflow'];
  assert.throws(
    () => validateAndNormalizeIndexNowUrls(overflow, { keyFilename }),
    /exceeding the maximum of 10000/
  );
});

test('IndexNow handles HTTP 200, 202, 400, 403, 422, 429 (with Retry-After and zero retries), network failures, and timeouts', async () => {
  const cases: Array<{
    status: number;
    headers?: Record<string, string>;
    expectedAccepted: boolean;
    expectedCode?: string;
    notePattern: RegExp;
  }> = [
    { status: 200, expectedAccepted: true, notePattern: /does NOT guarantee search engine indexing/i },
    { status: 202, expectedAccepted: true, notePattern: /key validation pending/i },
    { status: 400, expectedAccepted: false, expectedCode: 'HTTP_400', notePattern: /Bad Request/i },
    { status: 403, expectedAccepted: false, expectedCode: 'HTTP_403', notePattern: /Forbidden/i },
    { status: 422, expectedAccepted: false, expectedCode: 'HTTP_422', notePattern: /Unprocessable Entity/i },
    {
      status: 429,
      headers: { 'Retry-After': '120' },
      expectedAccepted: false,
      expectedCode: 'HTTP_429',
      notePattern: /No automatic retry.*120 second\(s\)/i,
    },
  ];

  for (const tc of cases) {
    let calls = 0;
    const res = await submitIndexNowUrls(['https://www.casaarthiai.in/pricing'], {
      fetchImpl: (async () => {
        calls++;
        return new Response(null, { status: tc.status, headers: tc.headers });
      }) as typeof fetch,
    });
    assert.equal(calls, 1, `HTTP ${tc.status} must not perform uncontrolled retries`);
    assert.equal(res.accepted, tc.expectedAccepted);
    assert.equal(res.statusCode, tc.status);
    assert.equal(res.errorCode, tc.expectedCode);
    assert.match(res.note, tc.notePattern);
    if (tc.status === 429) {
      assert.equal(res.retryAfter, '120');
      assert.equal(res.retryAfterSeconds, 120);
    }
  }

  // HTTP-date Retry-After parsing
  const futureDate = new Date(Date.UTC(2026, 11, 24, 14, 2, 0)).toUTCString();
  const parsedDate = parseRetryAfterHeader(futureDate, Date.UTC(2026, 11, 24, 14, 0, 0));
  assert.equal(parsedDate.retryAfterSeconds, 120);

  // Network failure handled cleanly (zero retries)
  let netCalls = 0;
  const netRes = await submitIndexNowUrls(['https://www.casaarthiai.in/pricing'], {
    fetchImpl: (async () => {
      netCalls++;
      throw new TypeError('fetch failed');
    }) as typeof fetch,
  });
  assert.equal(netCalls, 1);
  assert.equal(netRes.accepted, false);
  assert.equal(netRes.errorCode, 'NETWORK_ERROR');
  assert.match(netRes.note, /Network error/i);

  // Timeout aborts cleanly and reports REQUEST_TIMEOUT (zero retries)
  let timeoutCalls = 0;
  const timeoutRes = await submitIndexNowUrls(['https://www.casaarthiai.in/pricing'], {
    timeoutMs: 100,
    fetchImpl: (async (_url, init) => {
      timeoutCalls++;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    }) as typeof fetch,
  });
  assert.equal(timeoutCalls, 1);
  assert.equal(timeoutRes.accepted, false);
  assert.equal(timeoutRes.errorCode, 'REQUEST_TIMEOUT');
  assert.match(timeoutRes.note, /timed out after 100ms/i);
});

test('IndexNow CLI validates flags, exits non-zero on invalid args, and runs --dry-run cleanly', () => {
  const runCli = (args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'scripts/indexnow-submit.ts', ...args], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
    });

  // --help exits 0
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);

  // --dry-run exits 0 with accepted JSON
  const dry = runCli(['--dry-run', '--event=updated', '--timeout-ms=5000', 'https://www.casaarthiai.in/pricing']);
  assert.equal(dry.status, 0);
  const dryJson = JSON.parse(dry.stdout) as { dryRun: boolean; accepted: boolean; submittedCount: number };
  assert.equal(dryJson.dryRun, true);
  assert.equal(dryJson.accepted, true);
  assert.equal(dryJson.submittedCount, 1);

  // Invalid flags & missing URLs exit non-zero
  for (const badArgs of [
    ['--unknown-flag'],
    ['--event=invalid', 'https://www.casaarthiai.in/pricing'],
    ['--timeout-ms=0', 'https://www.casaarthiai.in/pricing'],
    ['--timeout-ms=abc', 'https://www.casaarthiai.in/pricing'],
    [],
  ]) {
    const res = runCli(badArgs);
    assert.equal(res.status, 1, `Expected exit code 1 for args: ${JSON.stringify(badArgs)}`);
    assert.match(res.stderr, /\[indexnow\]/);
  }
});
