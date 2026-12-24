import fs from 'fs';
import path from 'path';
import {
  getPrerenderedSeoHtml,
  getCanonicalSitemapEntries,
  renderSitemapXml,
} from '../src/seoContent';

// ---------------------------------------------------------------------------
// 1. Preserve Committed Brand Icons & Static Assets (Never Overwrite with Placeholders)
// ---------------------------------------------------------------------------
const BRAND_STATIC_ASSETS = [
  'favicon.ico',
  'favicon.svg',
  'favicon-48x48.png',
  'favicon-96x96.png',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'ca-saarthi-icon.svg',
  'site.webmanifest',
  'og-default.png',
] as const;

function ensureStaticBrandAssets(publicDir: string, distDir: string) {
  if (!fs.existsSync(distDir)) return;
  for (const assetName of BRAND_STATIC_ASSETS) {
    const srcPath = path.join(publicDir, assetName);
    const dstPath = path.join(distDir, assetName);
    if (fs.existsSync(srcPath) && !fs.existsSync(dstPath)) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Prerender HTML for Every Canonical Route into dist/
// ---------------------------------------------------------------------------
function injectRouteSeoIntoTemplate(rawHtml: string, routePath: string): string {
  const seo = getPrerenderedSeoHtml(routePath);
  const isHindi = routePath === '/hi' || routePath.startsWith('/hi/');
  let html = rawHtml;

  html = html.replace(/<html\s+lang="[^"]*"/i, `<html lang="${isHindi ? 'hi-IN' : 'en-IN'}"`);
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${seo.title}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${seo.description.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${seo.robots}" />`
  );

  // Omit canonical & hreflang tags on 404/410 error pages so obsolete routes are never
  // associated with the homepage by search engines.
  if (seo.canonicalUrl) {
    html = html.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>(\s*<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>)*/i,
      `<link rel="canonical" href="${seo.canonicalUrl}" />${seo.hreflangHtml ? `\n    ${seo.hreflangHtml}` : ''}`
    );
    html = html.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${seo.canonicalUrl}" />`
    );
  } else {
    html = html.replace(
      /\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>(\s*<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>)*/i,
      ''
    );
    html = html.replace(/\s*<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, '');
  }

  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${seo.title.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${seo.description.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${seo.title.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${seo.description.replace(/"/g, '&quot;')}" />`
  );
  html = html.replace(
    /<script type="application\/ld\+json" id="ledgersutra-jsonld">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json" id="ledgersutra-jsonld">${seo.jsonLdString}</script>`
  );
  html = html.replace('<!--SSR_OUTLET-->', seo.ssrBodyHtml);
  return html;
}

function runPrerender() {
  const rootDir = process.cwd();
  const publicDir = path.join(rootDir, 'public');
  const distDir = path.join(rootDir, 'dist');

  ensureStaticBrandAssets(publicDir, distDir);

  const distIndexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(distIndexPath)) {
    console.log('[prerender] Preserved static brand assets in public/ (dist/ not built yet).');
    return;
  }

  const baseTemplate = fs.readFileSync(distIndexPath, 'utf-8');
  // Preserve unmodified template with <!--SSR_OUTLET--> outside public dist/ for Express production SSR
  // so static hosts (e.g. Vercel outputDirectory: "dist") never publish /_template or /_template.html.
  const ssrDir = path.join(rootDir, '.ssr');
  fs.mkdirSync(ssrDir, { recursive: true });
  fs.writeFileSync(path.join(ssrDir, '_template.html'), baseTemplate, 'utf-8');
  // Ensure no stale internal template remains inside public dist/
  fs.rmSync(path.join(distDir, '_template.html'), { force: true });
  const entries = getCanonicalSitemapEntries();
  const routesToPrerender = new Set<string>(['/']);

  for (const entry of entries) {
    try {
      const u = new URL(entry.loc);
      routesToPrerender.add(u.pathname || '/');
    } catch {
      // ignore
    }
  }
  // Also prerender /app shell (with noindex, nofollow)
  routesToPrerender.add('/app');

  let count = 0;
  for (const routePath of routesToPrerender) {
    const renderedHtml = injectRouteSeoIntoTemplate(baseTemplate, routePath);
    if (routePath === '/') {
      fs.writeFileSync(distIndexPath, renderedHtml, 'utf-8');
    } else {
      const cleanRel = routePath.replace(/^\/+/, '');
      const routeDir = path.join(distDir, cleanRel);
      fs.mkdirSync(routeDir, { recursive: true });
      fs.writeFileSync(path.join(routeDir, 'index.html'), renderedHtml, 'utf-8');
      // Also write flat .html for cleanUrls compatibility on static hosts
      fs.writeFileSync(path.join(distDir, `${cleanRel}.html`), renderedHtml, 'utf-8');
    }
    count++;
  }

  // Also emit dist/404.html for unknown routes on static hosts (Vercel / Netlify / Cloudflare)
  const notFoundHtml = injectRouteSeoIntoTemplate(baseTemplate, '/404');
  fs.writeFileSync(path.join(distDir, '404.html'), notFoundHtml, 'utf-8');

  // Emit authoritative sitemap.xml into dist/ matching dynamic Express /sitemap.xml byte-for-byte
  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), renderSitemapXml(entries), 'utf-8');

  console.log(`[prerender] Successfully prerendered ${count} routes + 404.html + sitemap.xml (preserving real brand icons) into dist/.`);
}

runPrerender();
