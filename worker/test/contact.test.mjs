// Tests for worker/index.js. Nothing here touches the network or Cloudflare:
// the Turnstile check (global fetch) and the bindings (ASSETS, EMAIL) are stand-ins.
// Run from the repository root with: node --test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';

const SITE = 'https://zabriskie.fyi';
const ENDPOINT = `${SITE}/api/contact`;
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SECRET = 'test-secret-key-not-a-real-one';
const INBOX = 'inbox@example.org';
const MAX_BODY = 64 * 1024;

const GOOD = {
  name: 'Jane Doe',
  email: 'jane@example.org',
  topic: 'Measurement',
  message: 'Door depth is 61 mm.\r\nSecond line.',
  website: '',
  'cf-turnstile-response': 'token-from-the-widget',
};
const PASS = { success: true, hostname: 'zabriskie.fyi', action: 'contact', challenge_ts: '2026-12-11T12:00:00Z', 'error-codes': [] };

let verifyCalls;
let logs;
const realFetch = globalThis.fetch;
const realConsole = { log: console.log, warn: console.warn, error: console.error };

/** Make the Turnstile check answer with `reply`: an object (sent as JSON), a Response, or a function that returns either or throws. */
function turnstileAnswers(reply) {
  globalThis.fetch = async (input, init) => {
    verifyCalls.push({ url: String(input), init });
    const value = typeof reply === 'function' ? await reply(input, init) : reply;
    return value instanceof Response ? value : new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
  };
}

function makeEnv(overrides = {}) {
  const env = {
    sent: [],
    assetRequests: [],
    TURNSTILE_SECRET_KEY: SECRET,
    CONTACT_TO: INBOX,
    CONTACT_FROM: 'website@send.zabriskie.fyi',
    ASSETS: { fetch: async (request) => { env.assetRequests.push(request); return new Response('from assets', { status: 200 }); } },
    EMAIL: { send: async (message) => { env.sent.push(message); return { messageId: '<test@send.zabriskie.fyi>' }; } },
    ...overrides,
  };
  return env;
}

function formOf(fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return form;
}

function post(fields = GOOD, { headers = {}, body } = {}) {
  return new Request(ENDPOINT, {
    method: 'POST',
    headers: { origin: SITE, 'cf-connecting-ip': '203.0.113.7', ...headers },
    body: body ?? formOf(fields),
  });
}

async function answer(request, env = makeEnv()) {
  const response = await worker.fetch(request, env);
  const text = await response.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { response, status: response.status, body, text, env };
}

/** Every answer of the endpoint is JSON that no cache keeps and no browser re-interprets. */
function assertApiHeaders(response) {
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
}

const logText = () => logs.map((entry) => entry.map((part) => (part instanceof Error ? `${part.name}: ${part.message}` : typeof part === 'string' ? part : JSON.stringify(part))).join(' ')).join('\n');

beforeEach(() => {
  verifyCalls = [];
  logs = [];
  for (const level of ['log', 'warn', 'error']) console[level] = (...args) => { logs.push(args); };
  globalThis.fetch = async () => { throw new Error('unexpected network call in a test'); };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(console, realConsole);
});

/* ---------- Routing ---------- */

test('a path that is not the endpoint goes to the static files untouched', async () => {
  for (const path of ['/', '/contact/', '/nope', '/api', '/api/', '/api/contact/', '/api/contact.json', '/API/CONTACT', '/api/contact/extra']) {
    const env = makeEnv();
    const request = new Request(SITE + path);
    const response = await worker.fetch(request, env);
    assert.equal(await response.text(), 'from assets', path);
    assert.equal(env.assetRequests.length, 1, path);
    assert.equal(env.assetRequests[0], request, path);
    assert.equal(env.sent.length, 0, path);
  }
});

test('a POST to another path is not treated as the form', async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request(`${SITE}/contact/`, { method: 'POST', body: formOf(GOOD), headers: { origin: SITE } }), env);
  assert.equal(await response.text(), 'from assets');
  assert.equal(env.sent.length, 0);
  assert.equal(verifyCalls.length, 0);
});

test('every method but POST gets 405 with Allow: POST', async () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'DELETE']) {
    const { response, status, body, env } = await answer(new Request(ENDPOINT, { method, headers: { origin: SITE } }));
    assert.equal(status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assertApiHeaders(response);
    if (method !== 'HEAD') assert.deepEqual(body, { ok: false, error: 'method' }, method);
    assert.equal(env.assetRequests.length, 0, method);
    assert.equal(env.sent.length, 0, method);
  }
  assert.equal(verifyCalls.length, 0);
});

test('a preflight from another site gets no permission to post', async () => {
  const { response, status } = await answer(new Request(ENDPOINT, {
    method: 'OPTIONS',
    headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  }));
  assert.equal(status, 405);
  for (const name of ['access-control-allow-origin', 'access-control-allow-methods', 'access-control-allow-headers', 'access-control-allow-credentials']) {
    assert.equal(response.headers.get(name), null, name);
  }
});

/* ---------- Origin ---------- */

test('a post from another origin is refused before anything else happens', async () => {
  for (const origin of ['https://evil.example', 'https://www.zabriskie.fyi', 'https://zabriskie.fyi.evil.example', 'https://zabriskie.fyi:8443', 'https://zabriskie-fyi.example.workers.dev', 'null', 'not a url']) {
    const { response, status, body, env } = await answer(post(GOOD, { headers: { origin } }));
    assert.equal(status, 403, origin);
    assert.deepEqual(body, { ok: false, error: 'origin' }, origin);
    assertApiHeaders(response);
    assert.equal(env.sent.length, 0, origin);
  }
  assert.equal(verifyCalls.length, 0);
});

test('the origin is compared with the host the request came to, so the workers.dev preview accepts its own posts', async () => {
  turnstileAnswers({ ...PASS, hostname: 'zabriskie-fyi.example.workers.dev' });
  const host = 'https://zabriskie-fyi.example.workers.dev';
  const request = new Request(`${host}/api/contact`, { method: 'POST', headers: { origin: host }, body: formOf(GOOD) });
  const { status, env } = await answer(request);
  assert.equal(status, 200);
  assert.equal(env.sent.length, 1);
});

test('a post without an Origin header (not a browser) is not refused for that: the Turnstile check decides', async () => {
  turnstileAnswers({ success: false, 'error-codes': ['invalid-input-response'] });
  const request = new Request(ENDPOINT, { method: 'POST', body: formOf(GOOD) });
  const { status, body, env } = await answer(request);
  assert.equal(status, 400);
  assert.deepEqual(body, { ok: false, error: 'captcha' });
  assert.equal(verifyCalls.length, 1);
  assert.equal(env.sent.length, 0);
});

/* ---------- Settings ---------- */

test('without the secrets the form answers 503 not_configured and reads nothing', async () => {
  const cases = [
    { TURNSTILE_SECRET_KEY: undefined },
    { CONTACT_TO: undefined },
    { TURNSTILE_SECRET_KEY: '' },
    { CONTACT_TO: '   ' },
    { TURNSTILE_SECRET_KEY: ' \n' },
    { TURNSTILE_SECRET_KEY: undefined, CONTACT_TO: undefined },
  ];
  for (const missing of cases) {
    const request = post();
    const { response, status, body, env } = await answer(request, makeEnv(missing));
    assert.equal(status, 503);
    assert.deepEqual(body, { ok: false, error: 'not_configured' });
    assertApiHeaders(response);
    assert.equal(request.bodyUsed, false);
    assert.equal(env.sent.length, 0);
  }
  assert.equal(verifyCalls.length, 0);
  assert.ok(!logText().includes(INBOX));
  // The log names what is missing, so a first try that still fails can be read at a glance.
  assert.deepEqual(logText().split('\n'), [
    'contact: not set: TURNSTILE_SECRET_KEY',
    'contact: not set: CONTACT_TO',
    'contact: not set: TURNSTILE_SECRET_KEY',
    'contact: not set: CONTACT_TO',
    'contact: not set: TURNSTILE_SECRET_KEY',
    'contact: not set: TURNSTILE_SECRET_KEY and CONTACT_TO',
  ]);
});

test('a secret pasted with a line break and an inbox pasted with spaces are used without them', async () => {
  turnstileAnswers(PASS);
  const { status, env } = await answer(post(), makeEnv({ TURNSTILE_SECRET_KEY: `${SECRET}\n`, CONTACT_TO: `  ${INBOX} ` }));
  assert.equal(status, 200);
  assert.equal(verifyCalls[0].init.body.get('secret'), SECRET);
  assert.equal(env.sent[0].to, INBOX);
});

/* ---------- Reading the form ---------- */

test('a body that is not a form is refused', async () => {
  const bodies = [
    { body: JSON.stringify(GOOD), headers: { 'content-type': 'application/json' } },
    { body: 'name=Jane', headers: { 'content-type': 'text/plain' } },
    { body: 'not multipart at all', headers: { 'content-type': 'multipart/form-data; boundary=x' } },
  ];
  for (const { body, headers } of bodies) {
    const { response, status, body: reply, env } = await answer(post(GOOD, { body, headers }));
    assert.equal(status, 400, headers['content-type']);
    assert.deepEqual(reply, { ok: false, error: 'invalid' });
    assertApiHeaders(response);
    assert.equal(env.sent.length, 0);
  }
  assert.equal(verifyCalls.length, 0);
});

test('a post without a body is refused', async () => {
  const { status, body } = await answer(new Request(ENDPOINT, { method: 'POST', headers: { origin: SITE } }));
  assert.equal(status, 400);
  assert.deepEqual(body, { ok: false, error: 'invalid' });
});

test('a body announced as larger than the limit is refused without being read', async () => {
  let pulled = 0;
  const stream = new ReadableStream({ pull(controller) { pulled += 1; controller.enqueue(new Uint8Array(1024)); } });
  // A stand-in with the three things the Worker uses, because a real Request sets its own Content-Length.
  const request = {
    url: ENDPOINT,
    method: 'POST',
    headers: new Headers({ origin: SITE, 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(MAX_BODY + 1) }),
    body: stream,
  };
  const { response, status, body, env } = await answer(request);
  assert.equal(status, 413);
  assert.deepEqual(body, { ok: false, error: 'too_large' });
  assertApiHeaders(response);
  assert.equal(stream.locked, false);
  assert.ok(pulled <= 1, `nothing should be read, ${pulled} chunks were asked for`);
  assert.equal(env.sent.length, 0);
  assert.equal(verifyCalls.length, 0);
});

test('a body with no length, or an untrue one, is cut off once it passes the limit', async () => {
  for (const declared of [null, '100']) {
    let sent = 0;
    let cancelled = false;
    const stream = new ReadableStream({
      pull(controller) { sent += 16384; controller.enqueue(new Uint8Array(16384).fill(97)); },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const headers = new Headers({ origin: SITE, 'content-type': 'application/x-www-form-urlencoded' });
    if (declared) headers.set('content-length', declared);
    const { status, body, env } = await answer({ url: ENDPOINT, method: 'POST', headers, body: stream });
    assert.equal(status, 413);
    assert.deepEqual(body, { ok: false, error: 'too_large' });
    assert.equal(cancelled, true);
    assert.ok(sent <= MAX_BODY + 16384, `read ${sent} bytes of an endless body`);
    assert.equal(env.sent.length, 0);
  }
  assert.equal(verifyCalls.length, 0);
});

test('a real Request with a 1 MB body is refused too', async () => {
  const { status, body, env } = await answer(post({ ...GOOD, message: 'x'.repeat(1024 * 1024) }));
  assert.equal(status, 413);
  assert.deepEqual(body, { ok: false, error: 'too_large' });
  assert.equal(env.sent.length, 0);
  assert.equal(verifyCalls.length, 0);
});

test('the largest form a browser can send fits under the limit in both encodings', async () => {
  turnstileAnswers(PASS);
  const wide = String.fromCharCode(0x65e5); // three bytes in UTF-8, nine when percent-encoded
  const largest = {
    name: wide.repeat(120),
    email: `${'a'.repeat(180)}@example.org`,
    topic: 'Measurement',
    message: wide.repeat(6000),
    website: '',
    'cf-turnstile-response': 't'.repeat(2048),
  };
  const multipart = await new Response(formOf(largest)).arrayBuffer();
  const urlencoded = new URLSearchParams(largest).toString();
  assert.ok(multipart.byteLength < MAX_BODY, `multipart: ${multipart.byteLength} bytes`);
  assert.ok(urlencoded.length < MAX_BODY, `urlencoded: ${urlencoded.length} bytes`);

  const first = await answer(post(largest));
  assert.equal(first.status, 200);
  assert.equal(first.env.sent[0].text.startsWith(wide.repeat(6000)), true);

  const second = await answer(post(largest, { body: new URLSearchParams(largest) }));
  assert.equal(second.status, 200);
  assert.equal(second.env.sent[0].replyTo.name, wide.repeat(120));
});

test('a form sent urlencoded is handled like a multipart one', async () => {
  turnstileAnswers(PASS);
  const { status, env } = await answer(post(GOOD, { body: new URLSearchParams(GOOD) }));
  assert.equal(status, 200);
  assert.equal(env.sent[0].subject, 'zabriskie.fyi: measurement from Jane Doe');
  assert.equal(env.sent[0].text.startsWith('Door depth is 61 mm.\nSecond line.\n\n--\n'), true);
});

/* ---------- Honeypot and fields ---------- */

test('a filled honeypot gets a friendly answer and nothing is checked or sent', async () => {
  for (const website of ['https://spam.example', 'x', new File(['x'], 'x.txt')]) {
    const { status, body, env } = await answer(post({ ...GOOD, website }));
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true });
    assert.equal(env.sent.length, 0);
  }
  assert.equal(verifyCalls.length, 0);
});

test('missing or invalid fields are refused before the Turnstile check', async () => {
  const cases = {
    'no name': { name: '' },
    'name of spaces and control characters': { name: ' \t\r\n ' },
    'no email': { email: '' },
    'email without @': { email: 'jane.example.org' },
    'email without a dot in the domain': { email: 'jane@localhost' },
    'email with a one-letter ending': { email: 'jane@example.o' },
    'two addresses': { email: 'jane@example.org,other@example.org' },
    'address with a display name': { email: 'Jane <jane@example.org>' },
    'address with a space': { email: 'jane doe@example.org' },
    'address with two @': { email: 'jane@doe@example.org' },
    'address with a quote': { email: '"jane"@example.org' },
    'address with a semicolon': { email: 'jane@example.org;other@example.org' },
    'address that hides a header': { email: 'jane@example.org\r\nBcc: other@example.org' },
    'no message': { message: '' },
    'message of one character': { message: ' x ' },
    'message of line breaks': { message: '\r\n\r\n' },
  };
  for (const [label, change] of Object.entries(cases)) {
    const { response, status, body, env } = await answer(post({ ...GOOD, ...change }));
    assert.equal(status, 400, label);
    assert.deepEqual(body, { ok: false, error: 'invalid' }, label);
    assertApiHeaders(response);
    assert.equal(env.sent.length, 0, label);
  }
  const missing = { ...GOOD };
  delete missing.name;
  assert.equal((await answer(post(missing))).status, 400);
  assert.equal(verifyCalls.length, 0);
});

test('a missing or overlong Turnstile answer is refused without asking Cloudflare', async () => {
  for (const token of ['', 'x'.repeat(2049)]) {
    const { status, body, env } = await answer(post({ ...GOOD, 'cf-turnstile-response': token }));
    assert.equal(status, 400);
    assert.deepEqual(body, { ok: false, error: 'captcha' });
    assert.equal(env.sent.length, 0);
  }
  const without = { ...GOOD };
  delete without['cf-turnstile-response'];
  assert.deepEqual((await answer(post(without))).body, { ok: false, error: 'captcha' });
  assert.equal(verifyCalls.length, 0);
});

test('line breaks, control characters and direction marks cannot reach the subject or the Reply-To', async () => {
  turnstileAnswers(PASS);
  const nel = String.fromCharCode(0x85);
  const lineSeparator = String.fromCharCode(0x2028);
  const reverse = String.fromCharCode(0x202e);
  const isolate = String.fromCharCode(0x2066);
  const nul = String.fromCharCode(0);
  const name = `  Jane\r\nBcc: victim@example.org\tDoe${nul}${nel}${lineSeparator}${reverse}${isolate}  x `;
  const { status, env } = await answer(post({ ...GOOD, name }));
  assert.equal(status, 200);
  const mail = env.sent[0];
  assert.equal(mail.replyTo.name, 'Jane Bcc: victim@example.org Doe x');
  assert.equal(mail.subject, 'zabriskie.fyi: measurement from Jane Bcc: victim@example.org Doe x');
  for (const value of [mail.subject, mail.replyTo.name, mail.replyTo.email, mail.to, mail.from.email, mail.from.name]) {
    assert.doesNotMatch(value, /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/);
  }
  assert.deepEqual(Object.keys(mail).sort(), ['from', 'replyTo', 'subject', 'text', 'to']);
});

test('fields are cut to their limits, an unknown topic becomes Other, and the message keeps its lines', async () => {
  turnstileAnswers(PASS);
  const bell = String.fromCharCode(7);
  const { status, env } = await answer(post({
    ...GOOD,
    name: 'N'.repeat(500),
    topic: 'Buy pills\r\nSubject: other',
    message: `  first\r\nsecond\rthird\n\tindented${bell}\n${'m'.repeat(7000)}  `,
  }));
  assert.equal(status, 200);
  const mail = env.sent[0];
  assert.equal(mail.replyTo.name, 'N'.repeat(120));
  assert.equal(mail.subject, `zabriskie.fyi: other from ${'N'.repeat(120)}`);
  const [message, signature] = mail.text.split('\n\n--\n');
  assert.equal(message.length, 6000);
  assert.equal(message.startsWith('first\nsecond\nthird\n\tindented\nmmm'), true);
  assert.equal(signature, `${'N'.repeat(120)} <jane@example.org>\nTopic: Other\nSent from the contact form on zabriskie.fyi`);
});

/* ---------- Turnstile ---------- */

test('the Turnstile check is asked once, with the secret, the answer, the visitor address, a fresh key and a time limit', async () => {
  turnstileAnswers(PASS);
  await answer(post());
  await answer(post());
  assert.equal(verifyCalls.length, 2);
  const { url, init } = verifyCalls[0];
  assert.equal(url, SITEVERIFY);
  assert.equal(init.method, 'POST');
  assert.ok(init.body instanceof FormData);
  assert.deepEqual([...init.body.keys()].sort(), ['idempotency_key', 'remoteip', 'response', 'secret']);
  assert.equal(init.body.get('secret'), SECRET);
  assert.equal(init.body.get('response'), 'token-from-the-widget');
  assert.equal(init.body.get('remoteip'), '203.0.113.7');
  assert.match(init.body.get('idempotency_key'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(init.body.get('idempotency_key'), verifyCalls[1].init.body.get('idempotency_key'));
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.signal.aborted, false);
});

test('without a visitor address none is passed on', async () => {
  turnstileAnswers(PASS);
  await answer(new Request(ENDPOINT, { method: 'POST', headers: { origin: SITE }, body: formOf(GOOD) }));
  assert.equal(verifyCalls[0].init.body.has('remoteip'), false);
});

test('an answer Cloudflare rejects, or has seen before, sends nothing', async () => {
  for (const code of ['invalid-input-response', 'timeout-or-duplicate', 'missing-input-response', 'bad-request']) {
    turnstileAnswers({ success: false, 'error-codes': [code] });
    const { response, status, body, env } = await answer(post());
    assert.equal(status, 400, code);
    assert.deepEqual(body, { ok: false, error: 'captcha' }, code);
    assertApiHeaders(response);
    assert.equal(env.sent.length, 0, code);
  }
});

test('success must be exactly true', async () => {
  for (const success of ['true', 1, null, undefined]) {
    turnstileAnswers({ ...PASS, success });
    const { status, env } = await answer(post());
    assert.equal(status, 400, String(success));
    assert.equal(env.sent.length, 0);
  }
});

test('an answer made for another hostname is refused', async () => {
  for (const hostname of ['evil.example', 'www.zabriskie.fyi', 'zabriskie-fyi.example.workers.dev', 'example.com']) {
    turnstileAnswers({ ...PASS, hostname });
    const { status, body, env } = await answer(post());
    assert.equal(status, 400, hostname);
    assert.deepEqual(body, { ok: false, error: 'captcha' }, hostname);
    assert.equal(env.sent.length, 0, hostname);
  }
});

test('an answer made for another action is refused', async () => {
  for (const action of ['login', 'Contact', 'contact ']) {
    turnstileAnswers({ ...PASS, action });
    const { status, body, env } = await answer(post());
    assert.equal(status, 400, action);
    assert.deepEqual(body, { ok: false, error: 'captcha' }, action);
    assert.equal(env.sent.length, 0, action);
  }
});

test('a secret key Cloudflare does not accept answers 503 not_configured and the log does not show the key', async () => {
  for (const code of ['invalid-input-secret', 'missing-input-secret']) {
    turnstileAnswers({ success: false, 'error-codes': [code] });
    const { status, body, env } = await answer(post());
    assert.equal(status, 503, code);
    assert.deepEqual(body, { ok: false, error: 'not_configured' }, code);
    assert.equal(env.sent.length, 0, code);
  }
  assert.match(logText(), /TURNSTILE_SECRET_KEY/);
  assert.ok(!logText().includes(SECRET));
});

test('when the Turnstile check gives no verdict the answer is 503 unavailable, not a failed check', async () => {
  const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  const cases = {
    'network error': () => { throw new TypeError('fetch failed'); },
    'no reply in time': () => { throw timeout; },
    'a page instead of JSON': () => new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }),
    'an empty reply': () => new Response('', { status: 200 }),
    'JSON null': () => new Response('null', { status: 200 }),
    'internal-error': () => ({ success: false, 'error-codes': ['internal-error'] }),
    'a 500 with JSON': () => new Response(JSON.stringify({ success: false, 'error-codes': [] }), { status: 500 }),
  };
  for (const [label, reply] of Object.entries(cases)) {
    turnstileAnswers(reply);
    const { response, status, body, env } = await answer(post());
    assert.equal(status, 503, label);
    assert.deepEqual(body, { ok: false, error: 'unavailable' }, label);
    assertApiHeaders(response);
    assert.equal(env.sent.length, 0, label);
  }
});

/* ---------- Sending ---------- */

test('a good message is sent once, with exactly these fields', async () => {
  turnstileAnswers(PASS);
  const { response, status, body, env } = await answer(post());
  assert.equal(status, 200);
  assert.deepEqual(body, { ok: true });
  assertApiHeaders(response);
  assert.equal(verifyCalls.length, 1);
  assert.equal(env.sent.length, 1);
  assert.deepEqual(env.sent[0], {
    from: { email: 'website@send.zabriskie.fyi', name: 'zabriskie.fyi' },
    to: INBOX,
    replyTo: { email: 'jane@example.org', name: 'Jane Doe' },
    subject: 'zabriskie.fyi: measurement from Jane Doe',
    text: 'Door depth is 61 mm.\nSecond line.\n\n--\nJane Doe <jane@example.org>\nTopic: Measurement\nSent from the contact form on zabriskie.fyi',
  });
  assert.equal(env.assetRequests.length, 0);
  assert.equal(logs.length, 0, 'a message that went through leaves nothing in the log');
});

test('the sender falls back to the address on send.zabriskie.fyi when CONTACT_FROM is not set', async () => {
  turnstileAnswers(PASS);
  const { env } = await answer(post(), makeEnv({ CONTACT_FROM: undefined }));
  assert.deepEqual(env.sent[0].from, { email: 'website@send.zabriskie.fyi', name: 'zabriskie.fyi' });
  const other = await answer(post(), makeEnv({ CONTACT_FROM: 'notes@send.zabriskie.fyi' }));
  assert.deepEqual(other.env.sent[0].from, { email: 'notes@send.zabriskie.fyi', name: 'zabriskie.fyi' });
});

test('Turnstile answers without hostname or action (as its test keys may give) still pass', async () => {
  turnstileAnswers({ success: true, 'error-codes': [] });
  const { status, env } = await answer(post());
  assert.equal(status, 200);
  assert.equal(env.sent.length, 1);
});

test('when Cloudflare refuses to send (an inbox that is not verified) the answer is 502 send and says nothing more', async () => {
  turnstileAnswers(PASS);
  const refusal = Object.assign(new Error(`Recipient ${INBOX} is not a verified destination address`), { code: 'E_RECIPIENT_PLAN_RESTRICTED' });
  let attempts = 0;
  const { response, status, text } = await answer(post(), makeEnv({ EMAIL: { send: async () => { attempts += 1; throw refusal; } } }));
  assert.equal(status, 502);
  assert.equal(text, '{"ok":false,"error":"send"}');
  assertApiHeaders(response);
  assert.equal(attempts, 1, 'only a message refused as invalid is tried again');
  assert.match(logText(), /E_RECIPIENT_PLAN_RESTRICTED/);
  assert.match(logText(), /\[address\] is not a verified destination address/);
});

test('a message Cloudflare refuses as invalid is sent again without the Reply-To header and the name in the subject', async () => {
  turnstileAnswers(PASS);
  const attempts = [];
  const EMAIL = {
    send: async (message) => {
      attempts.push(message);
      if (attempts.length === 1) throw Object.assign(new Error('Invalid email address: jane@example.org'), { code: 'E_VALIDATION_ERROR' });
      return { messageId: '<second@send.zabriskie.fyi>' };
    },
  };
  const { status, body } = await answer(post(), makeEnv({ EMAIL }));
  assert.equal(status, 200);
  assert.deepEqual(body, { ok: true });
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0].replyTo, { email: 'jane@example.org', name: 'Jane Doe' });
  assert.deepEqual(attempts[1], {
    from: { email: 'website@send.zabriskie.fyi', name: 'zabriskie.fyi' },
    to: INBOX,
    subject: 'zabriskie.fyi: measurement',
    text: 'Door depth is 61 mm.\nSecond line.\n\n--\nJane Doe <jane@example.org>\nTopic: Measurement\nSent from the contact form on zabriskie.fyi',
  });
  assert.equal('replyTo' in attempts[1], false);
});

test('when the second try fails as well the answer is 502 send', async () => {
  turnstileAnswers(PASS);
  let attempts = 0;
  const EMAIL = { send: async () => { attempts += 1; throw Object.assign(new Error('Validation error in the payload'), { code: 'E_VALIDATION_ERROR' }); } };
  const { status, body } = await answer(post(), makeEnv({ EMAIL }));
  assert.equal(status, 502);
  assert.deepEqual(body, { ok: false, error: 'send' });
  assert.equal(attempts, 2);
});

test('a send that throws at once, or a missing EMAIL binding, is an answer and not a crash', async () => {
  turnstileAnswers(PASS);
  const thrown = await answer(post(), makeEnv({ EMAIL: { send: () => { throw new TypeError('Incorrect type for the argument'); } } }));
  assert.equal(thrown.status, 502);
  assert.deepEqual(thrown.body, { ok: false, error: 'send' });
  const missing = await answer(post(), makeEnv({ EMAIL: undefined }));
  assert.equal(missing.status, 502);
  assert.deepEqual(missing.body, { ok: false, error: 'send' });
  assert.match(logText(), /contact: send failed unknown/);
});

/* ---------- What the log may hold ---------- */

test('nothing a visitor typed, and no address, ends up in the log on any path', async () => {
  const visitor = {
    ...GOOD,
    name: 'Zebedee Quillfeather',
    email: 'zebedee.quillfeather@example.net',
    message: 'The spare wheel fits with 4 mm to spare: wombat-marmalade.',
  };
  const typed = ['Zebedee', 'Quillfeather', 'zebedee.quillfeather@example.net', 'wombat-marmalade', INBOX, 'token-from-the-widget', SECRET];
  const failing = (code, message) => ({ send: async () => { throw Object.assign(new Error(message), { code }); } });
  const runs = [
    [PASS, {}],
    [{ success: false, 'error-codes': ['invalid-input-response'] }, {}],
    [{ ...PASS, hostname: 'evil.example' }, {}],
    [{ success: false, 'error-codes': ['invalid-input-secret'] }, {}],
    [() => { throw new TypeError('fetch failed'); }, {}],
    [PASS, { EMAIL: failing('E_RECIPIENT_PLAN_RESTRICTED', `email to ${INBOX} not allowed`) }],
    [PASS, { EMAIL: failing('E_VALIDATION_ERROR', 'Invalid reply-to "Zebedee Quillfeather" <zebedee.quillfeather@example.net>') }],
    [PASS, { EMAIL: failing('E_RECIPIENT_SUPPRESSED', `<${INBOX}> is on the suppression list`) }],
    [PASS, { EMAIL: undefined }],
  ];
  for (const [reply, overrides] of runs) {
    turnstileAnswers(reply);
    await answer(post(visitor), makeEnv(overrides));
  }
  await answer(post({ ...visitor, email: 'not-an-address' }));
  await answer(post({ ...visitor, website: 'https://spam.example' }));
  await answer(post(visitor, { headers: { origin: 'https://evil.example' } }));
  const text = logText();
  assert.ok(logs.length >= 7, 'the failing paths do write to the log');
  for (const word of typed) assert.ok(!text.includes(word), `the log holds "${word}":\n${text}`);
  assert.doesNotMatch(text, /@example\./);
});
