import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import express from 'express';
import { getCanonicalSitemapEntries, resolvePageSeoMetadata } from '../src/seoContent';
import { mountProductionSsrRoutes, resolveExpressSsrTemplatePath } from '../server';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SSR_DIR = path.join(ROOT_DIR, '.ssr');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

async function withExpressServer<T>(
  rootDir: string,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const app = express();
  mountProductionSsrRoutes(app, rootDir);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object', 'Express test server failed to bind');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

test('1. Build output excludes dist/_template.html and places private SSR template in .ssr/_template.html', (t) => {
  if (!fs.existsSync(DIST_DIR)) {
    t.skip('dist/ not built yet; run npm run build first');
    return;
  }

  // dist/_template.html must NOT exist anywhere in dist/
  assert.equal(
    fs.existsSync(path.join(DIST_DIR, '_template.html')),
    false,
    'dist/_template.html must NOT be emitted into public static dist/'
  );

  const allDistFiles = walkFiles(DIST_DIR).map((f) => path.relative(DIST_DIR, f));
  const templateFilesInDist = allDistFiles.filter((rel) => /_?template/i.test(rel));
  assert.deepEqual(
    templateFilesInDist,
    [],
    `Unexpected internal template files found in dist/: ${templateFilesInDist.join(', ')}`
  );

  // .ssr/_template.html MUST exist outside dist/ with unmodified <!--SSR_OUTLET-->
  const privateTemplatePath = path.join(SSR_DIR, '_template.html');
  assert.equal(
    fs.existsSync(privateTemplatePath),
    true,
    '.ssr/_template.html must be generated outside dist/ for Express production SSR'
  );
  const templateHtml = fs.readFileSync(privateTemplatePath, 'utf-8');
  assert.ok(
    templateHtml.includes('<!--SSR_OUTLET-->'),
    '.ssr/_template.html must preserve the <!--SSR_OUTLET--> placeholder'
  );
  assert.ok(
    /<script\s+type="module"/i.test(templateHtml),
    '.ssr/_template.html must retain the built Vite module script'
  );
});

test('2. All prerendered routes in dist/ retain expected metadata, canonicals, and SSR HTML with zero raw <!--SSR_OUTLET--> leaks', (t) => {
  if (!fs.existsSync(DIST_DIR)) {
    t.skip('dist/ not built yet; run npm run build first');
    return;
  }

  const entries = getCanonicalSitemapEntries();
  assert.ok(entries.length >= 30, 'Expected full canonical sitemap route set');

  for (const entry of entries) {
    const pathname = new URL(entry.loc).pathname || '/';
    const expected = resolvePageSeoMetadata(pathname);
    const htmlPath =
      pathname === '/'
        ? path.join(DIST_DIR, 'index.html')
        : path.join(DIST_DIR, pathname.replace(/^\/+/, ''), 'index.html');

    assert.equal(fs.existsSync(htmlPath), true, `Missing prerendered HTML for ${pathname}`);
    const html = fs.readFileSync(htmlPath, 'utf-8');

    assert.ok(html.includes(`<title>${expected.title}</title>`), `Title mismatch on ${pathname}`);
    assert.ok(
      html.includes(`<meta name="robots" content="${expected.robots}" />`),
      `Robots mismatch on ${pathname}`
    );
    assert.ok(
      html.includes(`<link rel="canonical" href="${expected.canonicalUrl}" />`),
      `Canonical mismatch on ${pathname}`
    );
    assert.ok(
      html.includes('<script type="application/ld+json" id="ledgersutra-jsonld">'),
      `Missing JSON-LD on ${pathname}`
    );
    assert.equal(
      html.includes('<!--SSR_OUTLET-->'),
      false,
      `Public prerendered page ${pathname} leaked raw <!--SSR_OUTLET--> marker`
    );
  }

  // Verify /app shell has noindex, follow and no raw outlet
  const appHtml = fs.readFileSync(path.join(DIST_DIR, 'app', 'index.html'), 'utf-8');
  assert.ok(appHtml.includes('<meta name="robots" content="noindex, follow" />'));
  assert.equal(appHtml.includes('<!--SSR_OUTLET-->'), false);

  // Verify 404.html has noindex, nofollow, no canonical, and no raw outlet
  const notFoundHtml = fs.readFileSync(path.join(DIST_DIR, '404.html'), 'utf-8');
  assert.ok(notFoundHtml.includes('<meta name="robots" content="noindex, nofollow" />'));
  assert.equal(/<link\s+rel="canonical"/i.test(notFoundHtml), false);
  assert.equal(notFoundHtml.includes('<!--SSR_OUTLET-->'), false);
});

test('3. Express production SSR injects route content via .ssr/_template.html and rejects /_template & /_template.html with 404 noindex', async (t) => {
  if (!fs.existsSync(DIST_DIR) || !fs.existsSync(path.join(SSR_DIR, '_template.html'))) {
    t.skip('dist/ and .ssr/_template.html not built yet; run npm run build first');
    return;
  }

  const resolved = resolveExpressSsrTemplatePath(ROOT_DIR);
  assert.equal(resolved.source, 'private_ssr_template');
  assert.equal(resolved.templatePath, path.join(SSR_DIR, '_template.html'));

  await withExpressServer(ROOT_DIR, async (baseUrl) => {
    // Canonical route SSR injection via private template
    const featuresRes = await fetch(`${baseUrl}/features`);
    const featuresHtml = await featuresRes.text();
    const expectedFeatures = resolvePageSeoMetadata('/features');
    assert.equal(featuresRes.status, 200);
    assert.equal(featuresRes.headers.get('x-robots-tag'), 'index, follow');
    assert.ok(featuresHtml.includes(`<title>${expectedFeatures.title}</title>`));
    assert.ok(featuresHtml.includes(`<link rel="canonical" href="${expectedFeatures.canonicalUrl}" />`));
    assert.ok(featuresHtml.includes(expectedFeatures.h1));
    assert.equal(featuresHtml.includes('<!--SSR_OUTLET-->'), false);

    // Blog article SSR injection
    const blogRes = await fetch(`${baseUrl}/blog/ocr-for-gst-invoices-complete-guide`);
    const blogHtml = await blogRes.text();
    assert.equal(blogRes.status, 200);
    assert.ok(blogHtml.includes('How can an Indian SMB or CA firm make old paper invoices searchable?'));
    assert.equal(blogHtml.includes('<!--SSR_OUTLET-->'), false);

    // Public template exposure routes MUST return 404 + noindex, nofollow + no canonical
    for (const badPath of ['/_template', '/_template.html']) {
      const res = await fetch(`${baseUrl}${badPath}`);
      const body = await res.text();
      assert.equal(res.status, 404, `${badPath} must return HTTP 404`);
      assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
      assert.ok(body.includes('<meta name="robots" content="noindex, nofollow" />'));
      assert.equal(/<link\s+rel="canonical"/i.test(body), false, `${badPath} must omit canonical`);
      assert.equal(body.includes('<!--SSR_OUTLET-->'), false, `${badPath} must never expose raw SSR outlet`);
    }

    // Retired legacy routes MUST return HTTP 410 Gone + X-Robots-Tag: noindex, nofollow + no canonical + no old copy
    for (const gonePath of [
      '/schemes',
      '/blog/pm-suraksha-bima-yojana',
      '/blog/kisan-credit-card-kcc',
      '/calculators/budget-planner',
    ]) {
      const goneRes = await fetch(`${baseUrl}${gonePath}`, { redirect: 'manual' });
      const goneHtml = await goneRes.text();
      assert.equal(goneRes.status, 410, `${gonePath} must return HTTP 410 Gone`);
      assert.equal(goneRes.headers.get('x-robots-tag'), 'noindex, nofollow');
      assert.ok(goneHtml.includes('<meta name="robots" content="noindex, nofollow" />'));
      assert.equal(/<link\s+rel="canonical"/i.test(goneHtml), false, `${gonePath} must omit canonical`);
      assert.equal(/<meta\s+property="og:url"/i.test(goneHtml), false, `${gonePath} must omit og:url`);
      assert.equal(/Paisa Saarthi/i.test(goneHtml), false, `${gonePath} must not contain Paisa Saarthi branding`);
    }
  });
});

test('4. Express production SSR safely falls back to dist/index.html when .ssr/_template.html is missing', async (t) => {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    t.skip('dist/index.html not built yet; run npm run build first');
    return;
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-saarthi-ssr-fallback-'));
  try {
    const tmpDist = path.join(tmpRoot, 'dist');
    fs.mkdirSync(tmpDist, { recursive: true });
    fs.copyFileSync(path.join(DIST_DIR, 'index.html'), path.join(tmpDist, 'index.html'));

    // Seed a decoy stale dist/_template.html to prove Express never reads or serves dist/_template.html
    fs.writeFileSync(
      path.join(tmpDist, '_template.html'),
      '<!doctype html><html><body><div id="root">STALE_DIST_TEMPLATE_MUST_NOT_BE_USED<!--SSR_OUTLET--></div></body></html>',
      'utf-8'
    );

    // Confirm .ssr/ does not exist and resolver falls back cleanly to dist/index.html (never dist/_template.html)
    const resolved = resolveExpressSsrTemplatePath(tmpRoot);
    assert.equal(resolved.source, 'dist_index_fallback');
    assert.equal(resolved.templatePath, path.join(tmpDist, 'index.html'));

    await withExpressServer(tmpRoot, async (baseUrl) => {
      const expectedHome = resolvePageSeoMetadata('/');
      const expectedPricing = resolvePageSeoMetadata('/pricing');

      const escapeHtml = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

      const res = await fetch(`${baseUrl}/pricing`);
      const html = await res.text();
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-robots-tag'), 'index, follow');
      assert.ok(html.includes(`<title>${expectedPricing.title}</title>`));
      assert.ok(html.includes(`<link rel="canonical" href="${expectedPricing.canonicalUrl}" />`));
      assert.ok(
        html.includes(`<h1>${escapeHtml(expectedPricing.h1)}</h1>`),
        'Fallback must inject /pricing H1 into #root'
      );
      assert.equal(
        html.includes('STALE_DIST_TEMPLATE_MUST_NOT_BE_USED'),
        false,
        'Express must never read dist/_template.html'
      );
      assert.equal(
        html.includes(`<h1>${escapeHtml(expectedHome.h1)}</h1>`),
        false,
        'Fallback must replace prerendered homepage #root body rather than leaving it behind'
      );
      assert.equal(
        (html.match(/id="prerendered-route-shell"/g) || []).length,
        1,
        'Fallback must contain exactly one prerendered-route-shell inside #root'
      );

      // Even if a stale dist/_template.html existed on disk, /_template and /_template.html return 404 noindex
      for (const badPath of ['/_template', '/_template.html']) {
        const badRes = await fetch(`${baseUrl}${badPath}`);
        const badBody = await badRes.text();
        assert.equal(badRes.status, 404);
        assert.equal(badRes.headers.get('x-robots-tag'), 'noindex, nofollow');
        assert.equal(badBody.includes('STALE_DIST_TEMPLATE_MUST_NOT_BE_USED'), false);
      }
    });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('5. Prerender script regenerates .ssr/_template.html recursively and deletes any stale dist/_template.html', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-saarthi-prerender-iso-'));
  try {
    const tmpDist = path.join(tmpRoot, 'dist');
    fs.mkdirSync(tmpDist, { recursive: true });
    fs.symlinkSync(path.join(ROOT_DIR, 'public'), path.join(tmpRoot, 'public'), 'dir');

    // Seed dist/index.html (unmodified Vite output) AND a pre-existing stale dist/_template.html
    const baseIndexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
    fs.writeFileSync(path.join(tmpDist, 'index.html'), baseIndexHtml, 'utf-8');
    fs.writeFileSync(path.join(tmpDist, '_template.html'), 'STALE_TEMPLATE', 'utf-8');

    const tsxBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'tsx');
    execFileSync(tsxBin, [path.join(ROOT_DIR, 'scripts', 'prerender.ts')], {
      cwd: tmpRoot,
      stdio: 'pipe',
    });

    assert.equal(
      fs.existsSync(path.join(tmpDist, '_template.html')),
      false,
      'prerender.ts must remove any stale dist/_template.html'
    );
    const regeneratedPrivateTemplate = path.join(tmpRoot, '.ssr', '_template.html');
    assert.equal(
      fs.existsSync(regeneratedPrivateTemplate),
      true,
      'prerender.ts must create .ssr/_template.html recursively'
    );
    assert.ok(
      fs.readFileSync(regeneratedPrivateTemplate, 'utf-8').includes('<!--SSR_OUTLET-->'),
      'Regenerated .ssr/_template.html must contain <!--SSR_OUTLET-->'
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
