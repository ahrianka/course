// Листи учневі: роботу перевірено або доступ відкрито. Викликає панель після публікації результату чи відкриття доступу.
// Права перевіряє база: t_to_notify приймає лише викладача, t_to_welcome лише адміністратора, тому токен передаємо як є.
// Секрет: BREVO_API_KEY. За потреби MAIL_FROM (типово noreply@dogadamos.com) і SITE_URL.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const FONT = "font-family:Poppins,'Segoe UI',Helvetica,Arial,sans-serif";
const GRADED = (title: string) => ({ subject: 'Twoja praca jest sprawdzona', hint: 'Wynik i komentarze czekają na platformie.',
  text: `Lektorka sprawdziła „${esc(title)}”. Punkty i komentarze zobaczysz po zalogowaniu.`, button: 'Zobacz wynik' });
const OPENED = { subject: 'Dostęp do zadań jest otwarty', hint: 'Możesz już korzystać z platformy.',
  text: 'Twój dostęp do platformy jest już otwarty. Zaloguj się, żeby zobaczyć swoje zadania.', button: 'Przejdź do zadań' };
function letter(name: string, m: typeof OPENED, url: string) {
  const first = name.trim().split(/\s+/)[0];
  return `<!DOCTYPE html><html lang="pl"><body style="margin:0">
<div style="display:none;max-height:0;overflow:hidden">${m.hint}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFF7EE">
  <tr><td align="center" style="padding:32px 14px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border:1px solid #EADFD6;border-radius:20px;overflow:hidden">
      <tr><td style="background:#F6F4EE;padding:22px 32px"><img src="${esc(new URL('logo-mail.png', url).href)}" alt="Dogadamos, szkoła hiszpańskiego" width="190" height="61" style="display:block;border:0;font-family:Helvetica,Arial,sans-serif;font-size:20px;font-weight:700;color:#171A3D"></td></tr>
      <tr><td style="padding:32px 32px 8px;${FONT};color:#221C1A">
        <p style="margin:0 0 10px;font-family:Kalam,'Segoe Print','Bradley Hand',cursive;font-size:22px;line-height:1.3;color:#2A3C9E" lang="es">¡Hola${first ? ', ' + esc(first) : ''}!</p>
        <h1 style="margin:0 0 14px;font-size:27px;line-height:1.2;font-weight:700;color:#221C1A">${m.subject}</h1>
        <p style="margin:0;font-size:16px;line-height:1.6;color:#221C1A">${m.text}</p>
      </td></tr>
      <tr><td style="padding:22px 32px 26px">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#C8102E;border-radius:999px">
          <a href="${esc(url)}" style="display:inline-block;padding:15px 32px;${FONT};font-size:16px;line-height:1.2;font-weight:600;color:#ffffff;text-decoration:none">${m.button}</a>
        </td></tr></table>
      </td></tr>
      <tr><td style="padding:18px 32px 26px;border-top:1px solid #EADFD6;${FONT};font-size:13px;line-height:1.6;color:#6B625E">
        <p style="margin:0">Jeśli przycisk nie działa, skopiuj ten link i wklej go w przeglądarce:<br><a href="${esc(url)}" style="color:#C8102E;word-break:break-all">${esc(url)}</a></p>
      </td></tr>
    </table>
  </td></tr>
</table></body></html>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const rpc = async (name: string, args: unknown) => {
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: req.headers.get('apikey') ?? '',
        Authorization: req.headers.get('Authorization') ?? '',
      },
      body: JSON.stringify(args),
    });
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.status === 204 ? null : await r.json();
  };

  let list: { id: string; email: string; name: string; title?: string }[], opened = false;
  try {
    const { attempts, access } = await req.json(), ids = attempts ?? access;
    if (!Array.isArray(ids) || ids.length > 100) return reply({ error: 'bad_request' }, 400);
    opened = !attempts;
    list = opened ? await rpc('t_to_welcome', { p_users: ids }) : await rpc('t_to_notify', { p_attempts: ids });
  } catch (_) {
    return reply({ error: 'forbidden' }, 403);
  }

  const key = Deno.env.get('BREVO_API_KEY'), from = Deno.env.get('MAIL_FROM') ?? 'noreply@dogadamos.com';
  if (!key) return reply({ off: true });
  const url = Deno.env.get('SITE_URL') ?? 'https://dogadamos.com/platforma/';
  let sent = 0, failed = 0;
  for (const x of list) {
    const m = opened ? OPENED : GRADED(x.title ?? '');
    try {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: 'Dogadamos', email: from },
          to: [{ email: x.email }],
          subject: m.subject,
          htmlContent: letter(x.name, m, url),
        }),
      });
      if (!r.ok) throw new Error(`brevo ${r.status}`);
      sent++;
      await (opened ? rpc('t_welcomed', { p_user: x.id }) : rpc('t_notified', { p_attempt: x.id }));
    } catch (e) {
      failed++;
      console.error('notify-result', x.id, String(e));
    }
  }
  return reply({ sent, failed });
});
