/**
 * zabriskie.fyi Worker.
 * Static files are served by Cloudflare straight from ./site; this script only runs for paths
 * that are not files. It handles the contact form and lets everything else fall through to the 404 page.
 *
 * Settings in the Cloudflare dashboard (Workers & Pages > zabriskie-fyi > Settings), never in the repo:
 *   TURNSTILE_SECRET_KEY  secret key of the Turnstile widget "zabriskie.fyi contact form"
 *   CONTACT_TO            inbox that receives the messages; must be a verified destination
 *                         address in Cloudflare Email Service (Email Routing > Destination addresses)
 * CONTACT_FROM is in wrangler.jsonc: an address on send.zabriskie.fyi, onboarded in Email Sending.
 */

const LIMITS = { name: 120, email: 200, message: 6000 };
const TOPICS = ['Question', 'Correction', 'Measurement', 'Other'];
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

/** Collapse whitespace and drop control characters so nothing can break out of a header. */
const oneLine = (value, max) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const isEmail = (value) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(value);

async function handleContact(request, env) {
  const url = new URL(request.url);
  // Only accept posts made from the site itself.
  const origin = request.headers.get('origin');
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch { /* not a URL */ }
    if (host !== url.host) return json({ ok: false, error: 'origin' }, 403);
  }

  // A key pasted into the dashboard can pick up a space or a line break. Cloudflare would refuse it for that alone.
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  const to = env.CONTACT_TO?.trim();
  if (!secret || !to) {
    console.error('contact: TURNSTILE_SECRET_KEY or CONTACT_TO is not set');
    return json({ ok: false, error: 'not_configured' }, 503);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: 'invalid' }, 400);
  }

  // Honeypot: real visitors never see or fill this field. Pretend it worked.
  if (oneLine(form.get('website'), 200) !== '') return json({ ok: true });

  const name = oneLine(form.get('name'), LIMITS.name);
  const email = oneLine(form.get('email'), LIMITS.email);
  const topicIn = oneLine(form.get('topic'), 40);
  const topic = TOPICS.includes(topicIn) ? topicIn : 'Other';
  const message = String(form.get('message') ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, LIMITS.message);
  const token = String(form.get('cf-turnstile-response') ?? '');

  if (!name || !isEmail(email) || message.length < 2) {
    return json({ ok: false, error: 'invalid' }, 400);
  }
  if (!token || token.length > 2048) {
    return json({ ok: false, error: 'captcha' }, 400);
  }

  const check = new FormData();
  check.append('secret', secret);
  check.append('response', token);
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) check.append('remoteip', ip);
  check.append('idempotency_key', crypto.randomUUID());

  let verified = false;
  let keyRefused = false;
  try {
    const result = await fetch(SITEVERIFY, { method: 'POST', body: check });
    const outcome = await result.json();
    const codes = outcome['error-codes'] ?? [];
    keyRefused = codes.includes('invalid-input-secret') || codes.includes('missing-input-secret');
    // The token must come from this site's widget and from the contact form.
    const rightPlace = (!outcome.hostname || outcome.hostname === url.hostname) && (!outcome.action || outcome.action === 'contact');
    verified = outcome.success === true && rightPlace;
    if (keyRefused) {
      // The stored key is wrong, so nobody can pass. Its length tells the usual slip apart:
      // the widget's site key (24 characters) pasted in place of its longer secret key.
      console.error(
        `contact: Cloudflare does not accept TURNSTILE_SECRET_KEY (the stored value has ${secret.length} characters). ` +
          'Paste the secret key of the Turnstile widget again, not its site key.',
      );
    } else if (!verified) {
      console.warn('contact: turnstile rejected', codes, outcome.hostname, outcome.action);
    }
  } catch (error) {
    console.error('contact: turnstile request failed', error);
  }
  // A wrong key is the site's fault, not the visitor's: answer as for a form that is not switched on.
  if (keyRefused) return json({ ok: false, error: 'not_configured' }, 503);
  if (!verified) return json({ ok: false, error: 'captcha' }, 400);

  try {
    await env.EMAIL.send({
      from: { email: env.CONTACT_FROM || 'website@send.zabriskie.fyi', name: 'zabriskie.fyi' },
      to,
      replyTo: { email, name },
      subject: `zabriskie.fyi: ${topic.toLowerCase()} from ${name}`,
      text: `${message}\n\n--\n${name} <${email}>\nTopic: ${topic}\nSent from the contact form on zabriskie.fyi`,
    });
  } catch (error) {
    console.error('contact: send failed', error?.code ?? 'unknown', error?.message);
    return json({ ok: false, error: 'send' }, 502);
  }

  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/contact') {
      if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, { allow: 'POST' });
      return handleContact(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
