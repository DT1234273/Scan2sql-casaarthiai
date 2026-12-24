import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT_DIR = process.cwd();

test('1. All relative imports/exports in Vercel serverless entrypoint graph use explicit .js ESM extensions', () => {
  const serverlessFiles = [
    path.join(ROOT_DIR, 'api', 'index.ts'),
    path.join(ROOT_DIR, 'src', 'server', 'apiSecurity.ts'),
    path.join(ROOT_DIR, 'src', 'server', 'contactDemo.ts'),
    path.join(ROOT_DIR, 'src', 'server', 'ocrSecurity.ts'),
  ];

  const relativeImportRegex = /(?:import|export)\s+(?:type\s+)?[\s\S]*?\s+from\s+['"](\.[^'"]+)['"]/g;

  for (const filePath of serverlessFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = relativeImportRegex.exec(content)) !== null) {
      const specifier = match[1];
      assert.ok(
        specifier.endsWith('.js'),
        `${path.relative(ROOT_DIR, filePath)} has extensionless ESM relative specifier "${specifier}". Use "${specifier}.js" for Vercel Node.js ESM compatibility.`
      );
    }
  }
});

test('2. Compiled Vercel serverless entrypoint (api/index.ts) loads natively under Node.js ESM ("type": "module") and handles all core security & health routes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-saarthi-vercel-esm-'));
  try {
    const tscBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'tsc');

    // Compile api/index.ts with strict NodeNext ESM resolution (matches Vercel Node.js ESM runtime)
    execFileSync(
      tscBin,
      [
        '--ignoreConfig',
        path.join(ROOT_DIR, 'api', 'index.ts'),
        '--outDir',
        tmpDir,
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        '--target',
        'ES2022',
        '--skipLibCheck',
        '--esModuleInterop',
      ],
      { cwd: ROOT_DIR, stdio: 'pipe' }
    );

    // Mirror production package.json ("type": "module") and node_modules into isolated test dir
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'vercel-esm-smoke', type: 'module' }),
      'utf8'
    );
    fs.symlinkSync(
      path.join(ROOT_DIR, 'node_modules'),
      path.join(tmpDir, 'node_modules'),
      'dir'
    );

    const compiledEntry = path.join(tmpDir, 'api', 'index.js');
    assert.ok(fs.existsSync(compiledEntry), 'Compiled api/index.js must exist');

    // Execute native Node.js (NO tsx, NO custom loader) to prove zero ERR_MODULE_NOT_FOUND at runtime
    const smokeScript = `
      import assert from 'node:assert/strict';
      import { pathToFileURL } from 'node:url';

      const mod = await import(pathToFileURL(${JSON.stringify(compiledEntry)}).href);
      const handler = mod.default;
      assert.equal(typeof handler, 'function', 'api/index.js default export must be a handler function');

      async function invoke(method, url, headers = {}, body = undefined) {
        let statusCode = 200;
        const outHeaders = {};
        let outBody = null;
        const req = {
          method,
          url,
          headers,
          body,
          socket: { remoteAddress: '127.0.0.1' },
        };
        const res = {
          setHeader(k, v) { outHeaders[k.toLowerCase()] = String(v); return res; },
          status(code) { statusCode = code; return res; },
          json(payload) { outBody = payload; return res; },
          send(payload) { outBody = payload; return res; },
        };
        await handler(req, res);
        return { status: statusCode, headers: outHeaders, body: outBody };
      }

      // 1. Health / GSTIN status endpoint
      const gstin = await invoke('GET', '/api/gstin/status-config');
      assert.equal(gstin.status, 200);
      assert.equal(gstin.body?.configured, true);

      // 2. Disabled NoSQL store returns 410
      const nosqlGet = await invoke('GET', '/api/nosql/store');
      assert.equal(nosqlGet.status, 410);
      assert.equal(nosqlGet.body?.error?.code, 'STORE_ENDPOINT_DISABLED');

      // 3. Unauthenticated /api/v1/keys/* returns 401
      const keysReg = await invoke('POST', '/api/v1/keys/register', {}, { keyHash: 'a'.repeat(64) });
      assert.equal(keysReg.status, 401);
      assert.equal(keysReg.body?.error?.code, 'AUTHENTICATION_REQUIRED');

      const keysRevoke = await invoke('POST', '/api/v1/keys/revoke', {}, { keyHash: 'a'.repeat(64) });
      assert.equal(keysRevoke.status, 401);

      // 4. Unauthenticated /api/v1/extract returns 403
      const v1NoKey = await invoke('POST', '/api/v1/extract', {}, { fileName: 's.pdf', embeddedText: 'x' });
      assert.equal(v1NoKey.status, 403);
      assert.equal(v1NoKey.body?.error?.code, 'INVALID_OR_REVOKED_API_KEY');

      // 5. POST /api/demo/token fails closed (503) when durable quota store & secret are unset
      const demoTok = await invoke('POST', '/api/demo/token', {}, {});
      assert.equal(demoTok.status, 503);
      assert.equal(demoTok.body?.needsClientOcr, true);
      assert.equal(demoTok.body?.fallbackReason, 'DEMO_CLOUD_UNAVAILABLE');

      // 6. /api/extract-document rejects missing auth (401)
      const extNoAuth = await invoke('POST', '/api/extract-document', {}, { fileName: 's.jpg', embeddedText: 'x' });
      assert.equal(extNoAuth.status, 401);
      assert.equal(extNoAuth.body?.error?.code, 'AUTHENTICATION_REQUIRED');

      // 7. /api/extract-document rejects spoofed browser headers (401)
      const extSpoof = await invoke('POST', '/api/extract-document', {
        'sec-fetch-site': 'same-origin',
        origin: 'https://www.casaarthiai.in',
        referer: 'https://www.casaarthiai.in/app',
        'x-forwarded-host': 'www.casaarthiai.in',
        'x-ca-saarthi-client': 'web-workspace',
      }, { fileName: 's.jpg', embeddedText: 'x' });
      assert.equal(extSpoof.status, 401);
      assert.equal(extSpoof.body?.error?.code, 'AUTHENTICATION_REQUIRED');

      // 8. /api/extract-document rejects invalid Firebase token (401)
      const extBadJwt = await invoke('POST', '/api/extract-document', {
        authorization: 'Bearer invalid.jwt.token',
      }, { fileName: 's.jpg', embeddedText: 'x' });
      assert.equal(extBadJwt.status, 401);
      assert.equal(extBadJwt.body?.error?.code, 'INVALID_AUTH_TOKEN');

      // 9. /api/extract-document rejects raw ls_live_ API key (403)
      const extApiKey = await invoke('POST', '/api/extract-document', {
        authorization: 'Bearer ls_live_wrong_endpoint_0000',
      }, { fileName: 's.jpg', embeddedText: 'x' });
      assert.equal(extApiKey.status, 403);
      assert.equal(extApiKey.body?.error?.code, 'USE_PUBLIC_REST_ENDPOINT');

      // 10. Retired legacy routes rewritten from vercel.json return HTTP 410 Gone + noindex, nofollow + no canonical
      for (const retiredPath of [
        '/blog/pm-suraksha-bima-yojana',
        '/blog/kisan-credit-card-kcc',
        '/calculators/budget-planner',
        '/disclaimer',
      ]) {
        const gone = await invoke('GET', '/api/index?__gonePath=' + encodeURIComponent(retiredPath));
        assert.equal(gone.status, 410, retiredPath + ' must return 410 Gone');
        assert.equal(gone.headers['x-robots-tag'], 'noindex, nofollow');
        assert.ok(String(gone.body).includes('<meta name="robots" content="noindex, nofollow" />'));
        assert.equal(/<link\\s+rel="canonical"/i.test(String(gone.body)), false);
        assert.equal(/<meta\\s+property="og:url"/i.test(String(gone.body)), false);
        assert.equal(/Paisa Saarthi/i.test(String(gone.body)), false);
      }

      // 10b. Direct /disclaimer, /disclaimer/, /disclaimer?anything=1, /disclaimer/old-subpage, and invalid __gonePath override all return 410 Gone
      for (const [method, rawUrl] of [
        ['GET', '/disclaimer'],
        ['GET', '/disclaimer/'],
        ['GET', '/disclaimer?anything=1'],
        ['GET', '/disclaimer/old-subpage'],
        ['GET', '/disclaimer?__gonePath=/features'],
        ['HEAD', '/disclaimer'],
        ['POST', '/disclaimer'],
      ]) {
        const res = await invoke(method, rawUrl);
        assert.equal(res.status, 410, method + ' ' + rawUrl + ' must return 410 Gone');
        assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
        if (method === 'GET') {
          assert.ok(String(res.body).includes('<meta name="robots" content="noindex, nofollow" />'));
          assert.equal(/<link\\s+rel="canonical"/i.test(String(res.body)), false);
          assert.equal(/<meta\\s+property="og:url"/i.test(String(res.body)), false);
        } else if (method === 'POST') {
          assert.equal(res.body?.error?.code, 'RESOURCE_GONE');
        }
      }

      // 11. Unallowlisted __gonePath cannot spoof 410 Gone
      const spoofGone = await invoke('GET', '/api/index?__gonePath=' + encodeURIComponent('/features'));
      assert.equal(spoofGone.status, 404);

      console.log('VERCEL_ESM_ENTRYPOINT_VERIFIED_OK');
    `;

    // Clear DEMO_TOKEN_SECRET / UPSTASH env vars in child process so fail-closed 503 is deterministic
    const cleanEnv: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'test' };
    delete cleanEnv.DEMO_TOKEN_SECRET;
    delete cleanEnv.UPSTASH_REDIS_REST_URL;
    delete cleanEnv.UPSTASH_REDIS_REST_TOKEN;
    delete cleanEnv.TURNSTILE_SECRET_KEY;

    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', smokeScript], {
      cwd: tmpDir,
      env: cleanEnv,
      encoding: 'utf8',
    });

    assert.ok(
      stdout.includes('VERCEL_ESM_ENTRYPOINT_VERIFIED_OK'),
      `Expected native Node ESM smoke verification output, got: ${stdout}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. vercel.json routes all retired legacy URLs to /api/index?__gonePath=... without 301-redirecting to homepage', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8')) as {
    redirects?: Array<{ source: string; destination: string }>;
    rewrites?: Array<{ source: string; destination: string }>;
  };

  const rewrites = vercelCfg.rewrites ?? [];
  const redirects = vercelCfg.redirects ?? [];

  for (const retiredPath of [
    '/blog/pm-suraksha-bima-yojana',
    '/blog/kisan-credit-card-kcc',
    '/calculators/budget-planner',
    '/disclaimer',
  ]) {
    assert.ok(
      rewrites.some(
        (rule) =>
          rule.source === retiredPath &&
          rule.destination === `/api/index?__gonePath=${retiredPath}`
      ),
      `vercel.json must rewrite ${retiredPath} to /api/index?__gonePath=${retiredPath}`
    );
    assert.ok(
      !redirects.some((rule) => rule.source === retiredPath),
      `vercel.json must not 301-redirect ${retiredPath}`
    );
  }

  // Explicit trailing-slash and subpath rewrites for /disclaimer must precede the catch-all /api/(.*) rewrite
  const apiCatchAllIndex = rewrites.findIndex(
    (rule) => rule.source === '/api/(.*)' && rule.destination === '/api/index'
  );
  assert.ok(apiCatchAllIndex >= 0, 'vercel.json must keep catch-all /api/(.*) rewrite');

  const expectedDisclaimerRewrites: Array<[string, string]> = [
    ['/disclaimer', '/api/index?__gonePath=/disclaimer'],
    ['/disclaimer/', '/api/index?__gonePath=/disclaimer'],
    ['/disclaimer/:rest*', '/api/index?__gonePath=/disclaimer/:rest*'],
  ];
  for (const [source, destination] of expectedDisclaimerRewrites) {
    const idx = rewrites.findIndex((rule) => rule.source === source && rule.destination === destination);
    assert.ok(idx >= 0, `vercel.json must rewrite ${source} to ${destination}`);
    assert.ok(idx < apiCatchAllIndex, `vercel.json rewrite ${source} must appear before /api/(.*)`);
    assert.ok(
      !redirects.some((rule) => rule.source === source),
      `vercel.json must not redirect ${source} to homepage or /terms`
    );
  }

  // Verify simulated Vercel rewrite mapping for all requested /disclaimer variants
  const matchDisclaimerRewrite = (rawUrl: string): string | null => {
    const u = new URL(rawUrl, 'https://www.casaarthiai.in');
    for (const rule of rewrites) {
      if (rule.source === u.pathname) {
        const dest = new URL(rule.destination, 'https://www.casaarthiai.in');
        for (const [k, v] of u.searchParams.entries()) {
          if (!dest.searchParams.has(k)) dest.searchParams.set(k, v);
        }
        return `${dest.pathname}${dest.search}`;
      }
      if (rule.source.endsWith('/:rest*')) {
        const prefix = rule.source.slice(0, -'/:rest*'.length);
        if (u.pathname.startsWith(`${prefix}/`) && u.pathname.length > prefix.length + 1) {
          const rest = u.pathname.slice(prefix.length + 1);
          const dest = new URL(
            rule.destination.replace(':rest*', rest),
            'https://www.casaarthiai.in'
          );
          for (const [k, v] of u.searchParams.entries()) {
            if (!dest.searchParams.has(k)) dest.searchParams.set(k, v);
          }
          return `${dest.pathname}${dest.search}`;
        }
      }
    }
    return null;
  };

  assert.equal(matchDisclaimerRewrite('/disclaimer'), '/api/index?__gonePath=/disclaimer');
  assert.equal(matchDisclaimerRewrite('/disclaimer/'), '/api/index?__gonePath=/disclaimer');
  assert.equal(
    matchDisclaimerRewrite('/disclaimer?anything=1'),
    '/api/index?__gonePath=%2Fdisclaimer&anything=1'
  );
  assert.equal(
    matchDisclaimerRewrite('/disclaimer/old-subpage'),
    '/api/index?__gonePath=/disclaimer/old-subpage'
  );
  assert.equal(
    matchDisclaimerRewrite('/disclaimer?__gonePath=/features'),
    '/api/index?__gonePath=/disclaimer'
  );

  const lastRewrite = rewrites[rewrites.length - 1];
  assert.deepEqual(lastRewrite, {
    source: '/api/(.*)',
    destination: '/api/index',
  });
});
