import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolvePageSeoMetadata,
  resolveRouteAudit,
  buildJsonLdGraph,
  getPrerenderedSeoHtml,
  getCanonicalSitemapEntries,
  RESOURCE_ARTICLES,
  API_DOCS_SPEC,
  HOMEPAGE_FAQS,
  PRACTICE_PRICING_PLANS,
  SECURITY_ARCHITECTURE_SECTIONS,
  PRIVACY_POLICY_SECTIONS,
} from '../src/seoContent';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function readPngHeader(filePath: string) {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.subarray(0, 8).equals(pngSig), `${filePath} must have valid PNG signature`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `${filePath} must start with IHDR`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf.readUInt8(24);
  const colorType = buf.readUInt8(25);
  return { width, height, bitDepth, colorType, size: buf.length };
}

function readIcoEntries(filePath: string) {
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length >= 22, 'ICO file too small');
  assert.equal(buf.readUInt16LE(0), 0, 'ICO reserved header must be 0');
  assert.equal(buf.readUInt16LE(2), 1, 'ICO type must be 1');
  const count = buf.readUInt16LE(4);
  const entries: Array<{ width: number; height: number; bytesInRes: number; offset: number }> = [];
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16;
    const rawW = buf.readUInt8(base);
    const rawH = buf.readUInt8(base + 1);
    entries.push({
      width: rawW === 0 ? 256 : rawW,
      height: rawH === 0 ? 256 : rawH,
      bytesInRes: buf.readUInt32LE(base + 8),
      offset: buf.readUInt32LE(base + 12),
    });
  }
  return { count, entries, size: buf.length };
}

test('brand PNG favicons and app icons exist with exact square RGBA dimensions', () => {
  const expectedIcons: Array<[string, number]> = [
    ['favicon-48x48.png', 48],
    ['favicon-96x96.png', 96],
    ['apple-touch-icon.png', 180],
    ['icon-192.png', 192],
    ['icon-512.png', 512],
  ];

  for (const [filename, expectedSize] of expectedIcons) {
    const fullPath = path.join(PUBLIC_DIR, filename);
    assert.ok(fs.existsSync(fullPath), `Missing public/${filename}`);
    const info = readPngHeader(fullPath);
    assert.equal(info.width, expectedSize, `${filename} width must be ${expectedSize}`);
    assert.equal(info.height, expectedSize, `${filename} height must be ${expectedSize}`);
    assert.equal(info.bitDepth, 8, `${filename} must be 8-bit per channel`);
    assert.equal(info.colorType, 6, `${filename} must be RGBA (colorType 6) for clean transparency`);
    assert.ok(info.size > 1500, `${filename} looks too small to be the real brand emblem`);
  }
});

test('public/favicon.ico is a multi-resolution (16, 32, 48) brand ICO, not a solid-box placeholder', () => {
  const icoPath = path.join(PUBLIC_DIR, 'favicon.ico');
  assert.ok(fs.existsSync(icoPath), 'Missing public/favicon.ico');
  const ico = readIcoEntries(icoPath);
  assert.equal(ico.count, 3, 'favicon.ico should contain 16x16, 32x32, and 48x48 entries');
  const sizes = ico.entries.map((e) => `${e.width}x${e.height}`);
  assert.deepEqual(sizes, ['16x16', '32x32', '48x48']);
  assert.ok(ico.size > 3000, `favicon.ico (${ico.size} bytes) must not be a tiny generated placeholder`);
});

test('public/site.webmanifest declares valid brand icons and metadata', () => {
  const manifestPath = path.join(PUBLIC_DIR, 'site.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'Missing public/site.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  assert.equal(manifest.name, 'CA Saarthi AI');
  assert.equal(manifest.short_name, 'CA Saarthi AI');
  assert.equal(manifest.theme_color, '#0B132B');
  assert.ok(Array.isArray(manifest.icons), 'manifest.icons must be an array');
  const iconSrcs = manifest.icons.map((i: { src: string; sizes: string }) => `${i.src}:${i.sizes}`);
  assert.ok(iconSrcs.includes('/icon-192.png:192x192'));
  assert.ok(iconSrcs.includes('/icon-512.png:512x512'));
});

test('index.html declares clean brand favicon links without sizes="any" on .ico', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
  assert.ok(indexHtml.includes('<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />'));
  assert.ok(indexHtml.includes('<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />'));
  assert.ok(indexHtml.includes('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />'));
  assert.ok(indexHtml.includes('<link rel="shortcut icon" href="/favicon.ico" />'));
  assert.ok(indexHtml.includes('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />'));
  assert.ok(indexHtml.includes('<link rel="manifest" href="/site.webmanifest" />'));
  assert.ok(!/favicon\.ico"[^>]*sizes="any"|sizes="any"[^>]*favicon\.ico"/i.test(indexHtml), 'Must not use sizes="any" on favicon.ico');
});

test('scripts/prerender.ts does not contain placeholder PNG/ICO generator functions', () => {
  const prerenderSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'prerender.ts'), 'utf-8');
  assert.ok(!prerenderSrc.includes('createSolidGradientPng'), 'createSolidGradientPng must be removed');
  assert.ok(!prerenderSrc.includes('createFaviconIcoFromPng'), 'createFaviconIcoFromPng must be removed');
});

test('/register (404) and /schemes (410) emit noindex, nofollow and empty canonicalUrl', () => {
  const registerSeo = resolvePageSeoMetadata('/register');
  assert.equal(registerSeo.statusCode, 404);
  assert.equal(registerSeo.robots, 'noindex, nofollow');
  assert.equal(registerSeo.canonicalUrl, '');

  const schemesSeo = resolvePageSeoMetadata('/schemes');
  assert.equal(schemesSeo.statusCode, 410);
  assert.equal(schemesSeo.robots, 'noindex, nofollow');
  assert.equal(schemesSeo.canonicalUrl, '');

  const prerendered404 = getPrerenderedSeoHtml('/register');
  assert.equal(prerendered404.statusCode, 404);
  assert.equal(prerendered404.canonicalUrl, '');
  assert.equal(prerendered404.hreflangHtml, '');
});

test('Organization and blog publisher JSON-LD schemas reference 512x512 /icon-512.png', () => {
  for (const routePath of ['/', '/features', '/pricing', '/blog']) {
    const graphObj = buildJsonLdGraph(routePath) as { '@graph': Array<Record<string, unknown>> };
    const org = graphObj['@graph'].find((node) => node['@type'] === 'Organization') as
      | { logo?: { url?: string; width?: number; height?: number } }
      | undefined;
    assert.ok(org?.logo, `Organization.logo missing on ${routePath}`);
    assert.equal(org.logo.url, 'https://www.casaarthiai.in/icon-512.png');
    assert.equal(org.logo.width, 512);
    assert.equal(org.logo.height, 512);
  }

  const blogSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'blogData.ts'), 'utf-8');
  assert.ok(blogSrc.includes("url: `${SITE_DOMAIN}/icon-512.png`"), 'blogData.ts Organization.logo must reference /icon-512.png');
  assert.ok(blogSrc.includes('width: 512'), 'blogData.ts Organization.logo must declare width: 512');
  assert.ok(blogSrc.includes('height: 512'), 'blogData.ts Organization.logo must declare height: 512');
});

test('built dist/ preserves brand icons identically and strips canonical/og:url from 404.html', (t) => {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    t.skip('dist/ not built yet');
    return;
  }

  // Verify build did not overwrite favicon.ico or any PNG icon
  for (const asset of [
    'favicon.ico',
    'favicon-48x48.png',
    'favicon-96x96.png',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-512.png',
    'site.webmanifest',
  ]) {
    const pubBytes = fs.readFileSync(path.join(PUBLIC_DIR, asset));
    const distBytes = fs.readFileSync(path.join(DIST_DIR, asset));
    assert.ok(distBytes.equals(pubBytes), `dist/${asset} must match public/${asset} byte-for-byte`);
  }

  // Verify dist/404.html has noindex, nofollow and NO canonical or og:url pointing to homepage
  const html404 = fs.readFileSync(path.join(DIST_DIR, '404.html'), 'utf-8');
  assert.ok(html404.includes('<meta name="robots" content="noindex, nofollow" />'));
  assert.ok(!/<link\s+rel="canonical"/i.test(html404), '404.html must omit <link rel="canonical">');
  assert.ok(!/<meta\s+property="og:url"/i.test(html404), '404.html must omit <meta property="og:url">');

  // Verify consistent icon markup across homepage and key prerendered routes
  for (const relPath of [
    'index.html',
    'features/index.html',
    'pricing/index.html',
    'hi/index.html',
    'app/index.html',
    '404.html',
  ]) {
    const html = fs.readFileSync(path.join(DIST_DIR, relPath), 'utf-8');
    assert.ok(html.includes('href="/favicon-96x96.png"'), `${relPath} missing 96x96 favicon`);
    assert.ok(html.includes('href="/favicon-48x48.png"'), `${relPath} missing 48x48 favicon`);
    assert.ok(html.includes('href="/favicon.ico"'), `${relPath} missing favicon.ico`);
    assert.ok(html.includes('href="/apple-touch-icon.png"'), `${relPath} missing apple-touch-icon`);
    assert.ok(html.includes('href="/site.webmanifest"'), `${relPath} missing site.webmanifest`);
  }
});

test('API docs and FAQs document active API key auth, fail-closed errors, and no default sandbox fallback', () => {
  const apiDocsBlob = [
    API_DOCS_SPEC.authDescription,
    API_DOCS_SPEC.limitsDescription,
    ...API_DOCS_SPEC.auxiliaryEndpoints.map((e) => e.summary),
    ...API_DOCS_SPEC.errorCodes.map((e) => `${e.status} ${e.code} ${e.description}`),
    getPrerenderedSeoHtml('/api-docs').ssrBodyHtml,
  ].join('\n');

  assert.ok(!/built-in default sandbox/i.test(apiDocsBlob), '/api-docs must not claim a built-in default sandbox key');
  assert.ok(!/falls back to.*sandbox key/i.test(apiDocsBlob), '/api-docs must not claim sandbox key fallback');
  assert.ok(apiDocsBlob.includes('INVALID_OR_REVOKED_API_KEY'), '/api-docs must document 403 INVALID_OR_REVOKED_API_KEY');
  assert.ok(apiDocsBlob.includes('PUBLIC_API_KEY_STORE_UNAVAILABLE'), '/api-docs must document 503 PUBLIC_API_KEY_STORE_UNAVAILABLE');
  assert.ok(apiDocsBlob.includes('EXTRACTION_SERVICE_UNAVAILABLE'), '/api-docs must document 503 EXTRACTION_SERVICE_UNAVAILABLE');
  assert.ok(apiDocsBlob.includes('EXTRACTION_UPSTREAM_FAILED'), '/api-docs must document 502 upstream extraction failure');
  assert.ok(apiDocsBlob.includes('15 MB') && apiDocsBlob.includes('30 requests/minute'), '/api-docs must state 15 MB and 30 requests/minute limits');

  const apiFaq = HOMEPAGE_FAQS.find((f) => /\bAPI\b/.test(f.question));
  assert.ok(apiFaq, 'API FAQ must exist');
  assert.ok(apiFaq.answer.includes('Workspace (/app) > QA & API'), 'REST API FAQ must reference Workspace (/app) > QA & API');
  assert.ok(!apiFaq.answer.includes('Settings > API'), 'REST API FAQ must not reference obsolete Settings > API path');
  assert.ok(apiFaq.answer.includes('HTTP 403') && apiFaq.answer.includes('HTTP 503'), 'REST API FAQ must document 403 and 503 auth error behavior');
});

test('public docs distinguish guest demo, signed-in workspace, local fallback, and API limits while preserving plan pricing', () => {
  const pricingAmounts = PRACTICE_PRICING_PLANS.map((p) => p.price);
  assert.deepEqual(pricingAmounts, ['₹0 / month', '₹1,499 / month', '₹3,999 / month']);

  const starterText = PRACTICE_PRICING_PLANS[0].features.join('\n');
  assert.ok(starterText.includes('4 MB') && starterText.includes('1 image'), 'Starter plan must state 4 MB / 1 image guest cloud demo limit');
  assert.ok(starterText.includes('10 pages/PDF') && starterText.includes('20 MB'), 'Starter plan must state 10 pages/PDF and 20 MB workspace guard');
  assert.ok(starterText.includes('30 req/min'), 'Starter plan must state signed-in 30 req/min limit');

  assert.ok(API_DOCS_SPEC.limitsDescription.includes('4 MB'), 'API limitsDescription must state 4 MB guest cloud cap');
  assert.ok(API_DOCS_SPEC.limitsDescription.includes('20 MB'), 'API limitsDescription must state 20 MB workspace upload guard');
  assert.ok(API_DOCS_SPEC.limitsDescription.includes('10 pages per PDF'), 'API limitsDescription must state 10 pages per PDF cap');
  assert.ok(API_DOCS_SPEC.limitsDescription.includes('15 MB'), 'API limitsDescription must state 15 MB signed-in & public API cap');

  const invoiceOcrHtml = getPrerenderedSeoHtml('/invoice-ocr-for-ca').ssrBodyHtml;
  assert.ok(!/12\+\s*page/i.test(invoiceOcrHtml), 'Dedicated invoice OCR page must not contain outdated 12+ page typo');
});

test('privacy, security, terms, and FAQs accurately disclose dual guest quota tracking and persistent OCR record storage', () => {
  const privacyText = PRIVACY_POLICY_SECTIONS.flatMap((s) => [s.title, ...s.paragraphs, ...(s.bullets ?? [])]).join('\n');
  const securityText = SECURITY_ARCHITECTURE_SECTIONS.flatMap((s) => [s.title, ...s.paragraphs, ...(s.bullets ?? [])]).join('\n');
  const termsHtml = getPrerenderedSeoHtml('/terms').ssrBodyHtml;
  const faqText = HOMEPAGE_FAQS.map((f) => f.answer).join('\n');

  assert.ok(privacyText.includes('ledgersutra_demo_scans_YYYY-MM-DD'), '/privacy must document the homepage localStorage demo scan counter key');
  assert.ok(/server-side/i.test(privacyText) && /browser-local/i.test(privacyText), '/privacy must document both server-side and browser-local guest quota tracking');
  assert.ok(!/3 custom uploads per browser per day/i.test(termsHtml), '/terms must not claim guest quota is browser-only');
  assert.ok(securityText.includes('rawText / extractedText'), '/security must disclose persistent storage of extracted records and rawText / extractedText');
  assert.ok(privacyText.includes('rawText / extractedText'), '/privacy must disclose persistent storage of extracted records and rawText / extractedText');
  assert.ok(faqText.includes('rawText / extractedText'), 'FAQs must disclose persistent storage of extracted records and rawText / extractedText');
});

test('retired Paisa Saarthi / personal-finance pages return HTTP 410 Gone, are absent from sitemap/nav/blog/JSON-LD, and preserve CA Saarthi AI routes', () => {
  const retiredPaths = [
    '/blog/pm-suraksha-bima-yojana',
    '/blog/kisan-credit-card-kcc',
    '/calculators/budget-planner',
  ];

  const sitemapEntries = getCanonicalSitemapEntries();
  const sitemapLocs = sitemapEntries.map((entry) => entry.loc);
  const publicSitemapXml = fs.readFileSync(path.join(PUBLIC_DIR, 'sitemap.xml'), 'utf-8');
  const articleSlugs = new Set(RESOURCE_ARTICLES.map((a) => a.slug));

  for (const retiredPath of retiredPaths) {
    // 1. Both clean and query-string variants resolve as 410 Gone without redirectTo
    for (const candidateUrl of [retiredPath, `${retiredPath}/`, `${retiredPath}?utm_source=legacy`]) {
      const audit = resolveRouteAudit(candidateUrl);
      assert.equal(audit.routeKind, 'obsolete_gone', `${candidateUrl} must resolve to obsolete_gone`);
      assert.equal(audit.statusCode, 410, `${candidateUrl} must return status 410`);
      assert.equal(audit.robots, 'noindex, nofollow', `${candidateUrl} must return noindex, nofollow`);
      assert.equal(audit.redirectTo, undefined, `${candidateUrl} must NOT 301-redirect to homepage`);
    }

    // 2. SEO metadata & prerendered shell omit canonical/hreflang/og:url and obsolete Paisa Saarthi wording
    const seo = resolvePageSeoMetadata(retiredPath);
    assert.equal(seo.statusCode, 410);
    assert.equal(seo.robots, 'noindex, nofollow');
    assert.equal(seo.canonicalUrl, '');
    assert.equal(seo.redirectTo, undefined);
    assert.ok(!/Paisa Saarthi/i.test(`${seo.title} ${seo.h1} ${seo.description}`));

    const prerender = getPrerenderedSeoHtml(retiredPath);
    assert.equal(prerender.statusCode, 410);
    assert.equal(prerender.robots, 'noindex, nofollow');
    assert.equal(prerender.canonicalUrl, '');
    assert.equal(prerender.hreflangHtml, '');
    assert.ok(!/Paisa Saarthi|Suraksha Bima|Kisan Credit Card|Budget Planner/i.test(`${prerender.title} ${prerender.description}`));
    assert.ok(!/Suraksha Bima|Kisan Credit Card|Budget Planner/i.test(prerender.ssrBodyHtml));

    // 3. Structured data contains no BlogPosting / Calculator SoftwareApplication for retired URL
    const graphObj = buildJsonLdGraph(retiredPath) as { '@graph': Array<Record<string, unknown>> };
    const graphTypes = graphObj['@graph'].map((node) => node['@type']);
    assert.ok(!graphTypes.includes('BlogPosting'), `${retiredPath} must not emit BlogPosting JSON-LD`);

    // 4. Excluded from canonical sitemap and XML sitemap and blog catalog
    assert.ok(!sitemapLocs.some((loc) => loc.includes(retiredPath)), `${retiredPath} must be absent from canonical sitemap`);
    assert.ok(!publicSitemapXml.includes(retiredPath), `${retiredPath} must be absent from public/sitemap.xml`);
  }

  // Ensure retired blog slugs are absent from RESOURCE_ARTICLES and XML sitemap has zero legacy slugs
  assert.equal(articleSlugs.has('pm-suraksha-bima-yojana'), false);
  assert.equal(articleSlugs.has('kisan-credit-card-kcc'), false);
  assert.ok(!/pm-suraksha-bima-yojana|kisan-credit-card-kcc|budget-planner|paisa-saarthi/i.test(publicSitemapXml));

  // Verify legitimate CA Saarthi AI routes & GST blog articles remain 200 indexable
  const preservedCaRoutes = [
    '/',
    '/hi',
    '/features',
    '/pricing',
    '/blog',
    '/blog/how-to-import-purchase-invoices-into-tallyprime-from-pdf',
    '/blog/gstr-2b-reconciliation-in-excel-step-by-step',
    '/gst-invoice-to-tally',
    '/api-docs',
  ];
  for (const caRoute of preservedCaRoutes) {
    const seo = resolvePageSeoMetadata(caRoute);
    assert.equal(seo.statusCode, 200, `${caRoute} must remain 200 OK`);
    assert.equal(seo.robots, 'index, follow', `${caRoute} must remain index, follow`);
    assert.ok(seo.canonicalUrl.startsWith('https://www.casaarthiai.in'), `${caRoute} must retain canonical URL`);
  }
});


