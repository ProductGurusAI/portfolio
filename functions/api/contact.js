// Cloudflare Pages Function: /api/contact
// GET  returns the public Turnstile site key, so the page never hard-codes it.
// POST { token } verifies a Turnstile token server-side and only then returns the real address.
// The address and the keys live in Cloudflare (Pages > Settings > Variables and secrets), never in this repo:
//   CONTACT_EMAIL     the address to reveal
//   TURNSTILE_SITEKEY public site key of the Turnstile widget
//   TURNSTILE_SECRET  secret key of the same widget (add it as a Secret)

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

export async function onRequestGet({ env }) {
  if (!env.TURNSTILE_SITEKEY) return reply({ ok: false, error: 'not_configured' }, 503);
  return reply({ ok: true, sitekey: env.TURNSTILE_SITEKEY });
}

export async function onRequestPost({ request, env }) {
  if (!env.TURNSTILE_SECRET || !env.CONTACT_EMAIL) return reply({ ok: false, error: 'not_configured' }, 503);
  let token = '';
  try { token = String((await request.json()).token || ''); } catch (e) { /* bad body */ }
  if (!token || token.length > 2048) return reply({ ok: false, error: 'missing_token' }, 400);

  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);

  let outcome;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    outcome = await r.json();
  } catch (e) {
    return reply({ ok: false, error: 'verify_unavailable' }, 502);
  }
  if (!outcome || !outcome.success) return reply({ ok: false, error: 'failed_check' }, 403);
  if (outcome.action && outcome.action !== 'reveal-email') return reply({ ok: false, error: 'wrong_action' }, 403);
  return reply({ ok: true, email: env.CONTACT_EMAIL });
}

export async function onRequest() {
  return reply({ ok: false, error: 'method_not_allowed' }, 405);
}
