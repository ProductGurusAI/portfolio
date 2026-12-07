// Cloudflare Pages Function: /api/shiftflow-draft
// POST { prompt } from the ShiftFlow PRO demo (/demos/shiftflow). Returns { text } with Gemini's JSON draft.
// One free draft per visitor per 7 days, keyed by a one-way hash of the IP address (the IP itself is never stored).
// Set up in Cloudflare (Pages > Settings), never in this repo:
//   GEMINI_API_KEY  Google AI Studio key (add it as a Secret)
//   SF_LIMITS       KV namespace binding that holds the hashed IPs (entries expire after 7 days)
//   RL_SALT         optional secret mixed into the hash
//   DAILY_CAP       optional, total free drafts allowed per day for everyone (default 150)

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

const WEEK = 7 * 24 * 60 * 60;
const MODEL = 'gemini-3.5-flash';
const MAX_PROMPT = 24000;
const PROMPT_START = '## CONTEXT: CAFÉ WORK SCHEDULE OPTIMIZATION PROMPT (ShiftFlow PRO demo)';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CODES = 'PR, OL, CLD, BAR, MID, E, BS, CB, STAT, or OFF';

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    schedule: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          employeeId: { type: 'STRING', description: 'The employee number.' },
          employeeName: { type: 'STRING' },
          shifts: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                day: { type: 'STRING', enum: DAYS },
                shiftCode: { type: 'STRING', description: 'One of ' + CODES + '.' }
              },
              required: ['day', 'shiftCode']
            }
          }
        },
        required: ['employeeId', 'shifts']
      }
    },
    reasoning: { type: 'STRING', description: 'A short explanation of the main scheduling decisions.' }
  },
  required: ['schedule', 'reasoning']
};

async function hashIp(ip, salt) {
  const data = new TextEncoder().encode(salt + '|' + ip);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost({ request, env }) {
  if (!env.GEMINI_API_KEY || !env.SF_LIMITS) return reply({ error: 'The free AI draft is not switched on yet. Choose your own provider and key instead.' }, 503);

  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ error: 'Requests are only accepted from this site.' }, 403);

  let prompt = '';
  try { prompt = String((await request.json()).prompt || ''); } catch (e) { /* bad body */ }
  if (!prompt.startsWith(PROMPT_START) || prompt.length > MAX_PROMPT) {
    return reply({ error: 'That prompt does not look like a ShiftFlow roster, or it is too long.' }, 400);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = 'ip:' + await hashIp(ip, env.RL_SALT || 'shiftflow');
  const used = await env.SF_LIMITS.get(key);
  if (used) return reply({ error: 'weekly_limit', nextAt: Number(used) + WEEK * 1000 }, 429);

  const day = new Date().toISOString().slice(0, 10);
  const dayKey = 'day:' + day;
  const cap = Number(env.DAILY_CAP || 150);
  const today = Number(await env.SF_LIMITS.get(dayKey) || 0);
  if (today >= cap) return reply({ error: "Today's free AI drafts have all been used. Try again tomorrow, or use your own API key now." }, 503);

  // Claim the slot before calling Gemini, so parallel requests cannot share one IP's allowance.
  const now = Date.now();
  await env.SF_LIMITS.put(key, String(now), { expirationTtl: WEEK });
  await env.SF_LIMITS.put(dayKey, String(today + 1), { expirationTtl: 2 * 24 * 60 * 60 });

  let text = '';
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.4, maxOutputTokens: 8192 }
      })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('upstream ' + r.status);
    text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    JSON.parse(text);
  } catch (e) {
    // The draft failed, so give the visitor their allowance back.
    await env.SF_LIMITS.delete(key);
    return reply({ error: 'The AI did not return a usable draft. Your free draft was not used, so you can try again.' }, 502);
  }
  return reply({ text });
}

export async function onRequest() {
  return reply({ error: 'Use POST.' }, 405);
}
