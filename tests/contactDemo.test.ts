import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTACT_EMAIL_RATE_LIMIT_MAX,
  CONTACT_IP_RATE_LIMIT_MAX,
  createInMemoryContactRateLimiter,
  DEFAULT_SOURCE_PAGE_URL,
  DEMO_EMAIL_SUBJECT,
  DEMO_RECIPIENT_EMAIL,
  handleContactDemoRequest,
  isValidWorkEmailAddress,
  validateDemoRequestInput,
  type ContactDemoRuntimeOptions,
} from '../src/server/contactDemo';
import { createVercelApiHandler } from '../api/index';
import { defaultApiSecurityConfig } from '../src/server/apiSecurity';

const BASE_NOW = 1_766_000_000_000;

function makePostReq(
  body: unknown,
  headers: Record<string, string> = {},
  remoteAddress = '203.0.113.10'
) {
  return {
    method: 'POST',
    url: '/api/contact/demo',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body,
    socket: { remoteAddress },
  };
}

function makeResendEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    RESEND_API_KEY: 're_test_key_placeholder',
    CONTACT_EMAIL_FROM: 'CA Saarthi AI <noreply@casaarthiai.in>',
    DEMO_TOKEN_SECRET: 'test-salt-value-at-least-32-characters-long',
    ...overrides,
  };
}

function makeSmtpEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    SMTP_HOST: 'smtp.example.in',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'mailer@casaarthiai.in',
    SMTP_PASS: 'test-smtp-pass',
    CONTACT_EMAIL_FROM: 'CA Saarthi AI <mailer@casaarthiai.in>',
    DEMO_TOKEN_SECRET: 'test-salt-value-at-least-32-characters-long',
    ...overrides,
  };
}

test('1. Valid submission via Resend delivers to support@casaarthiai.in and ignores spoofed recipients', async () => {
  let capturedUrl = '';
  const captured: { payload: Record<string, unknown> | null } = { payload: null };

  const opts: ContactDemoRuntimeOptions = {
    env: makeResendEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      captured.payload = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: 'resend-msg-123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  };

  const res = await handleContactDemoRequest(
    makePostReq({
      organizationName: 'Sharma & Associates Chartered Accountants',
      workEmail: 'Partner@CAFirm.in',
      sourcePageUrl: 'https://www.casaarthiai.in/contact?ref=header',
      formRenderedAtMs: BASE_NOW - 5_000,
      to: 'attacker@evil.example',
      recipient: 'attacker@evil.example',
      cc: 'attacker@evil.example',
      bcc: 'attacker@evil.example',
    }),
    opts
  );

  assert.equal(res.status, 200);
  assert.equal(res.headers?.['Cache-Control'], 'no-store');
  assert.equal(res.body.success, true);
  assert.equal(res.body.delivered, true);
  assert.equal(res.body.provider, 'resend');
  assert.equal(res.body.messageId, 'resend-msg-123');
  assert.equal(res.body.recipient, DEMO_RECIPIENT_EMAIL);

  assert.equal(capturedUrl, 'https://api.resend.com/emails');
  assert.ok(captured.payload);
  assert.deepEqual(captured.payload.to, ['support@casaarthiai.in']);
  assert.equal(captured.payload.subject, DEMO_EMAIL_SUBJECT);
  assert.equal(captured.payload.reply_to, 'partner@cafirm.in');
  assert.equal(captured.payload.cc, undefined);
  assert.equal(captured.payload.bcc, undefined);

  const textBody = String(captured.payload.text || '');
  assert.ok(textBody.includes('Sharma & Associates Chartered Accountants'));
  assert.ok(textBody.includes('partner@cafirm.in'));
  assert.ok(textBody.includes('https://www.casaarthiai.in/contact?ref=header'));
  assert.ok(textBody.includes('Submitted At:'));
});

test('2. Valid submission via SMTP confirms acceptance, escapes HTML, and strips control characters', async () => {
  const sent: { mail: Record<string, unknown> | null } = { mail: null };
  let closed = false;

  const opts: ContactDemoRuntimeOptions = {
    env: makeSmtpEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    smtpTransporterFactory: () => ({
      async sendMail(mailOptions) {
        sent.mail = mailOptions as unknown as Record<string, unknown>;
        return {
          messageId: '<smtp-msg-456@casaarthiai.in>',
          accepted: [DEMO_RECIPIENT_EMAIL],
          rejected: [],
        };
      },
      close() {
        closed = true;
      },
    }),
  };

  const res = await handleContactDemoRequest(
    makePostReq({
      organizationName: 'Mehta <script>alert(1)</script>\r\nBcc: evil@example.com',
      workEmail: 'ca@mehtafirm.in',
      sourcePageUrl: 'javascript:alert(1)',
      formRenderedAtMs: BASE_NOW - 4_000,
    }),
    opts
  );

  assert.equal(res.status, 200);
  assert.equal(res.body.delivered, true);
  assert.equal(res.body.provider, 'smtp');
  assert.equal(res.body.messageId, '<smtp-msg-456@casaarthiai.in>');
  assert.equal(res.body.recipient, DEMO_RECIPIENT_EMAIL);
  assert.equal(closed, true);

  assert.ok(sent.mail);
  assert.equal(sent.mail.to, 'support@casaarthiai.in');
  assert.equal(sent.mail.subject, DEMO_EMAIL_SUBJECT);
  assert.equal(sent.mail.replyTo, 'ca@mehtafirm.in');
  const html = String(sent.mail.html || '');
  assert.ok(!html.includes('<script>'), 'Raw <script> tag must never appear in HTML email');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes(DEFAULT_SOURCE_PAGE_URL), 'Invalid javascript: URL must fall back safely');
  const text = String(sent.mail.text || '');
  assert.ok(!text.includes('\r'), 'CR characters must be stripped from org name');
});

test('3. Validation rejects missing, malformed, oversized, non-POST, and invalid JSON requests', async () => {
  const limiter = createInMemoryContactRateLimiter(() => BASE_NOW);
  let providerCalled = false;
  const opts: ContactDemoRuntimeOptions = {
    env: makeResendEnv(),
    rateLimiter: limiter,
    nowFn: () => BASE_NOW,
    fetchFn: (async () => {
      providerCalled = true;
      return new Response(JSON.stringify({ id: 'should-not-run' }), { status: 200 });
    }) as typeof fetch,
  };

  assert.equal(isValidWorkEmailAddress('partner@cafirm.in'), true);
  assert.equal(isValidWorkEmailAddress('not-an-email'), false);
  assert.equal(isValidWorkEmailAddress('foo@bar'), false);
  assert.equal(isValidWorkEmailAddress('a..b@cafirm.in'), false);
  assert.equal(isValidWorkEmailAddress('a@b.c'), false);
  assert.equal(isValidWorkEmailAddress('user@cafirm.in\r\nBcc:x@y.com'), false);

  const methodRes = await handleContactDemoRequest({ method: 'GET', url: '/api/contact/demo' }, opts);
  assert.equal(methodRes.status, 405);

  const badJsonRes = await handleContactDemoRequest(makePostReq('{invalid json'), opts);
  assert.equal(badJsonRes.status, 400);

  const bigRes = await handleContactDemoRequest(
    makePostReq({ organizationName: 'A'.repeat(20_000), workEmail: 'ok@cafirm.in' }),
    opts
  );
  assert.equal(bigRes.status, 413);

  const emptyFields = validateDemoRequestInput(
    { organizationName: '', workEmail: '' },
    { nowMs: BASE_NOW }
  );
  assert.equal(emptyFields.ok, false);
  if (!emptyFields.ok) {
    assert.equal(emptyFields.code, 'VALIDATION_ERROR');
    assert.ok(emptyFields.fieldErrors?.organizationName);
    assert.ok(emptyFields.fieldErrors?.workEmail);
  }

  const shortOrg = validateDemoRequestInput(
    { organizationName: 'A', workEmail: 'partner@cafirm.in' },
    { nowMs: BASE_NOW }
  );
  assert.equal(shortOrg.ok, false);

  const invalidEmailRes = await handleContactDemoRequest(
    makePostReq({
      organizationName: 'Valid Firm LLP',
      workEmail: 'partner@invalid',
      formRenderedAtMs: BASE_NOW - 5_000,
    }),
    opts
  );
  assert.equal(invalidEmailRes.status, 400);
  assert.equal(providerCalled, false);
});

test('4. Never reports success when unconfigured, HTTP error, missing messageId, timeout, or SMTP rejected', async () => {
  const validBody = {
    organizationName: 'Desai & Co.',
    workEmail: 'info@desaico.in',
    formRenderedAtMs: BASE_NOW - 5_000,
  };

  // Unconfigured
  const unconfigured = await handleContactDemoRequest(makePostReq(validBody), {
    env: {},
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
  });
  assert.equal(unconfigured.status, 503);
  assert.equal(unconfigured.body.delivered, false);
  assert.equal((unconfigured.body.error as { code?: string })?.code, 'EMAIL_NOT_CONFIGURED');

  // Resend HTTP 500
  const resend500 = await handleContactDemoRequest(makePostReq(validBody), {
    env: makeResendEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    fetchFn: (async () => new Response('Internal error', { status: 500 })) as typeof fetch,
  });
  assert.equal(resend500.status, 502);
  assert.equal(resend500.body.delivered, false);

  // Resend HTTP 200 without message id must FAIL (no fake success)
  const resendNoId = await handleContactDemoRequest(makePostReq(validBody), {
    env: makeResendEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    fetchFn: (async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch,
  });
  assert.equal(resendNoId.status, 502);
  assert.equal(resendNoId.body.delivered, false);

  // Resend timeout
  const resendTimeout = await handleContactDemoRequest(makePostReq(validBody), {
    env: makeResendEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    fetchFn: (async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch,
  });
  assert.equal(resendTimeout.status, 502);
  assert.equal(resendTimeout.body.delivered, false);

  // SMTP rejected recipient
  const smtpRejected = await handleContactDemoRequest(makePostReq(validBody), {
    env: makeSmtpEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    smtpTransporterFactory: () => ({
      async sendMail() {
        return {
          messageId: '<msg-rej@example.in>',
          accepted: [],
          rejected: [DEMO_RECIPIENT_EMAIL],
        };
      },
    }),
  });
  assert.equal(smtpRejected.status, 502);
  assert.equal(smtpRejected.body.delivered, false);

  // SMTP missing messageId
  const smtpNoId = await handleContactDemoRequest(makePostReq(validBody), {
    env: makeSmtpEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    smtpTransporterFactory: () => ({
      async sendMail() {
        return {
          messageId: '',
          accepted: [DEMO_RECIPIENT_EMAIL],
          rejected: [],
        };
      },
    }),
  });
  assert.equal(smtpNoId.status, 502);
  assert.equal(smtpNoId.body.delivered, false);
});

test('5. Spam protection (honeypot + dwell time) and IP/email rate limiting block abuse', async () => {
  let providerCalls = 0;
  const limiter = createInMemoryContactRateLimiter(() => BASE_NOW);
  const opts: ContactDemoRuntimeOptions = {
    env: makeResendEnv(),
    rateLimiter: limiter,
    nowFn: () => BASE_NOW,
    fetchFn: (async () => {
      providerCalls += 1;
      return new Response(JSON.stringify({ id: `msg-${providerCalls}` }), { status: 200 });
    }) as typeof fetch,
  };

  // Honeypot triggered
  const honeypotRes = await handleContactDemoRequest(
    makePostReq(
      {
        organizationName: 'Bot Firm',
        workEmail: 'bot@example.com',
        website: 'https://spam.example',
        formRenderedAtMs: BASE_NOW - 10_000,
      },
      {},
      '198.51.100.1'
    ),
    opts
  );
  assert.equal(honeypotRes.status, 400);
  assert.equal((honeypotRes.body.error as { code?: string })?.code, 'SPAM_DETECTED');
  assert.equal(providerCalls, 0);

  // Too-fast submit (< 1500ms)
  const fastRes = await handleContactDemoRequest(
    makePostReq(
      {
        organizationName: 'Fast Bot',
        workEmail: 'fast@example.com',
        formRenderedAtMs: BASE_NOW - 200,
      },
      {},
      '198.51.100.2'
    ),
    opts
  );
  assert.equal(fastRes.status, 400);
  assert.equal((fastRes.body.error as { code?: string })?.code, 'SPAM_DETECTED');
  assert.equal(providerCalls, 0);

  // Per-IP rate limit (5 allowed, 6th blocked with 429)
  for (let i = 0; i < CONTACT_IP_RATE_LIMIT_MAX; i++) {
    const okRes = await handleContactDemoRequest(
      makePostReq(
        {
          organizationName: `CA Firm ${i}`,
          workEmail: `user${i}@cafirm.in`,
          formRenderedAtMs: BASE_NOW - 5_000,
        },
        {},
        '198.51.100.50'
      ),
      opts
    );
    assert.equal(okRes.status, 200);
  }
  const ipBlocked = await handleContactDemoRequest(
    makePostReq(
      {
        organizationName: 'CA Firm 6',
        workEmail: 'user6@cafirm.in',
        formRenderedAtMs: BASE_NOW - 5_000,
      },
      {},
      '198.51.100.50'
    ),
    opts
  );
  assert.equal(ipBlocked.status, 429);
  assert.ok(Number(ipBlocked.headers?.['Retry-After']) > 0);

  // Per-email rate limit across rotating IPs (3 allowed, 4th blocked with 429)
  for (let i = 0; i < CONTACT_EMAIL_RATE_LIMIT_MAX; i++) {
    const okRes = await handleContactDemoRequest(
      makePostReq(
        {
          organizationName: 'Target Firm',
          workEmail: 'repeat@targetfirm.in',
          formRenderedAtMs: BASE_NOW - 5_000,
        },
        {},
        `198.51.100.${100 + i}`
      ),
      opts
    );
    assert.equal(okRes.status, 200);
  }
  const emailBlocked = await handleContactDemoRequest(
    makePostReq(
      {
        organizationName: 'Target Firm',
        workEmail: 'repeat@targetfirm.in',
        formRenderedAtMs: BASE_NOW - 5_000,
      },
      {},
      '198.51.100.200'
    ),
    opts
  );
  assert.equal(emailBlocked.status, 429);
});

test('6. Vercel serverless handler routes POST /api/contact/demo cleanly', async () => {
  const handler = createVercelApiHandler(defaultApiSecurityConfig, {
    env: makeResendEnv(),
    rateLimiter: createInMemoryContactRateLimiter(() => BASE_NOW),
    nowFn: () => BASE_NOW,
    fetchFn: (async () =>
      new Response(JSON.stringify({ id: 'vercel-route-msg-1' }), { status: 200 })) as typeof fetch,
  });

  let statusCode = 0;
  const outHeaders: Record<string, string> = {};
  let outBody: Record<string, unknown> = {};

  const req = makePostReq({
    organizationName: 'Vercel Route Firm LLP',
    workEmail: 'partner@vercelfirm.in',
    sourcePageUrl: 'https://www.casaarthiai.in/contact',
    formRenderedAtMs: BASE_NOW - 5_000,
  });
  const res = {
    setHeader(k: string, v: string) {
      outHeaders[k.toLowerCase()] = String(v);
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      outBody = payload;
      return res;
    },
  };

  await handler(req, res);
  assert.equal(statusCode, 200);
  assert.equal(outHeaders['cache-control'], 'no-store');
  assert.equal(outBody.delivered, true);
  assert.equal(outBody.recipient, DEMO_RECIPIENT_EMAIL);
  assert.equal(outBody.messageId, 'vercel-route-msg-1');
});
