// Форма запису на курс: зберігає заявку в public.leads і шле її листом школі.
// Відкрита для всіх (verify_jwt = false), тому поля перевіряються й обрізаються тут.
// Адреси лежать у settings.ts (зразок: settings.example.ts, сам файл у git не йде), секрет один: BREVO_API_KEY.
// Без BREVO_API_KEY заявка лише зберігається в таблиці.
import { FROM, TO } from './settings.ts';

const ORIGINS = ['https://dogadamos.com', 'https://www.dogadamos.com'];
const HOURLY_LIMIT = 40;
// Форма на сайті вимкнена, тому заявки не приймаємо: інакше боти можуть слати їх сюди напряму. Повертаючи форму, поставити true і викласти функцію.
const OPEN = false;
const REST = `${Deno.env.get('SUPABASE_URL')}/rest/v1`;
const DB = `${REST}/leads`;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const clean = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';

const db = (query: string, init: RequestInit = {}) =>
  fetch(DB + query, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...init.headers },
  });

const rpc = async (name: string, args: unknown) => {
  const r = await fetch(`${REST}/rpc/${name}`, {
    method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${name} ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
};
// Код рекомендації: 6 знаків, як у supabase/referrals.sql
const refCode = (v: unknown) => { const s = clean(v, 12).toUpperCase(); return /^[A-HJKMNP-Z2-9]{6}$/.test(s) ? s : ''; };

type Ref = { code: string; off: number | null; owner: string | null };
type Lead = Record<'name' | 'email' | 'phone' | 'plan' | 'exam' | 'level' | 'score' | 'source', string> &
  { utm: Record<string, string> };

async function mail(lead: Lead, ref: Ref | null) {
  const key = Deno.env.get('BREVO_API_KEY');
  if (!key) return false;
  const utm = Object.entries(lead.utm).map(([k, v]) => `${k}=${v}`).join(', ');
  const rows = [
    ['Imię', lead.name], ['E-mail', lead.email], ['Telefon', lead.phone || 'nie podano'], ['Pakiet', lead.plan],
    ['Egzamin', lead.exam], ['Test poziomu', lead.score ? `${lead.score} (${lead.level})` : lead.level],
    ['Przycisk na stronie', lead.source], ['Reklama', utm || 'brak'],
    ...(ref?.off ? [['Z polecenia', `${ref.owner ?? 'nieznana osoba'}, zniżka ${ref.off} zł`]] : []),
  ];
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: 'Dogadamos', email: FROM },
      to: [{ email: TO }],
      replyTo: { email: lead.email, name: lead.name },
      subject: `Zgłoszenie na kurs: ${lead.name}`,
      textContent: rows.map(([k, v]) => `${k}: ${v}`).join('\n') +
        '\n\nOdpowiedz na tę wiadomość, a odpowiedź trafi do tej osoby.',
    }),
  });
  if (!r.ok) throw new Error(`brevo ${r.status} ${(await r.text()).slice(0, 200)}`);
  return true;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin') ?? '';
  const headers = {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'content-type',
    'Vary': 'Origin',
    'Content-Type': 'application/json',
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  // Чи справжній код у посиланні: сторінка обіцяє знижку лише тоді.
  if (req.method === 'GET') {
    const code = refCode(new URL(req.url).searchParams.get('r'));
    try { return reply({ ok: !!code && await rpc('ref_ok', { p_code: code }) === true }); }
    catch (e) { console.error('lead: ref', String(e)); return reply({ ok: false }, 500); }
  }
  if (req.method !== 'POST') return reply({ ok: false, error: 'method' }, 405);
  if (!OPEN) return reply({ ok: false, error: 'closed' }, 503);

  let d: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 8000) return reply({ ok: false, error: 'too_large' }, 413);
    d = JSON.parse(raw);
    if (!d || typeof d !== 'object') throw new Error('shape');
  } catch (_) {
    return reply({ ok: false, error: 'bad_request' }, 400);
  }

  const utm: Record<string, string> = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
    const v = clean((d.utm as Record<string, unknown> | undefined)?.[k], 120);
    if (v) utm[k] = v;
  }
  const lead: Lead = {
    name: clean(d.name, 80), email: clean(d.email, 160).toLowerCase(), phone: clean(d.phone, 24),
    plan: clean(d.plan, 40), exam: clean(d.exam, 40), level: clean(d.level, 20), score: clean(d.score, 10),
    source: clean(d.source, 40), utm,
  };
  if (!lead.name || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(lead.email)) {
    return reply({ ok: false, error: 'invalid' }, 400);
  }

  try {
    const since = new Date(Date.now() - 36e5).toISOString();
    const recent = await db(`?select=id&created_at=gte.${since}&limit=${HOURLY_LIMIT}`);
    if (!recent.ok) throw new Error(`count ${recent.status}`);
    if ((await recent.json()).length >= HOURLY_LIMIT) return reply({ ok: false, error: 'busy' }, 429);
    const saved = await db('?select=id', {
      method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(lead),
    });
    if (!saved.ok) throw new Error(`insert ${saved.status}`);
    const [{ id }] = await saved.json();
    // Рекомендація не має зірвати заявку: якщо тут збій, заявка все одно прийнята.
    let ref: Ref | null = null;
    try { ref = await rpc('ref_lead', { p_lead: id, p_code: refCode(d.ref) }); } catch (e) { console.error('lead: ref failed', id, String(e)); }
    // Заявку вже збережено: якщо лист не піде, людина все одно бачить успіх, а рядок лишається з mailed = false
    try {
      if (await mail(lead, ref)) await db(`?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ mailed: true }) });
      else console.warn('lead: mail is not configured', id);
    } catch (e) {
      console.error('lead: mail failed', id, String(e));
    }
    return reply({ ok: true, ref: ref && { code: ref.code, off: ref.off } });
  } catch (e) {
    console.error('lead', String(e));
    return reply({ ok: false, error: 'server' }, 500);
  }
});
