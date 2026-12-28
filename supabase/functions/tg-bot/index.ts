// Telegram-бот для адміністраторів: щоденний звіт, учні по групах, оплати, заявки.
// verify_jwt = false: Telegram підписує запити секретом webhook, база (pg_cron) ключем із Vault. Решту відхиляємо.
// Що кому можна, вирішує база: кожна функція tg_* перевіряє, що чат підключив чинний адміністратор.
// Секрет один: TELEGRAM_BOT_TOKEN. Після його зміни виконати в базі: select private.tg_call('setup');
const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PANEL = 'https://dogadamos.com/platforma/panel.html';

type Pay = { id: string; name: string; title: string; amount: number; due: string; paid: string | null; late: boolean; group: string | null };
type Report = {
  date: string; students: number; groups: number; works: number; unplanned: number;
  leads: { name: string; plan: string | null }[]; shut: string[]; paid: Pay[]; late: Pay[]; soon: Pay[];
};
type Button = { text: string; callback_data?: string; url?: string };

// Секрет webhook виводимо з токена, щоб не зберігати ще один.
async function hookSecret() {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('webhook:' + TOKEN));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function rpc(name: string, args: unknown = {}) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${name} ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function tg(method: string, args: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(`telegram ${method} ${d.error_code} ${d.description}`);
  return d.result;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
const day = (d: string) => new Date(d).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', timeZone: 'Europe/Warsaw' });
const zl = (n: number) => Number(n).toLocaleString('uk-UA', { maximumFractionDigits: 2 }) + ' zł';
const sum = (list: Pay[]) => zl(list.reduce((n, y) => n + Number(y.amount), 0));
const line = (y: Pay) => `• ${esc(y.name)}: ${esc(y.title)}, ${zl(y.amount)}, ${y.paid ? 'оплачено' : 'до'} ${day(y.paid ?? y.due)}`;
// У звіті довгий перелік обрізаємо, повний є за командою.
const some = (list: string[], more: string, max = 15) => list.length > max ? [...list.slice(0, max), `і ще ${list.length - max}, ${more}`] : list;

// Telegram приймає до 4096 символів, тому довгий текст ділимо по рядках. Кнопки йдуть під останньою частиною.
async function send(chat: number, lines: string[], buttons: Button[][] = []) {
  const parts = [''];
  for (const l of lines) {
    if (parts[parts.length - 1].length + l.length > 3800) parts.push('');
    parts[parts.length - 1] += l + '\n';
  }
  for (const [i, text] of parts.entries()) {
    await tg('sendMessage', {
      chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      ...(i === parts.length - 1 && buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
    });
  }
}

function report(r: Report): string[] {
  const block = (title: string, list: string[], more: string) => list.length ? ['', `<b>${title}</b>`, ...some(list, more)] : [];
  const out = [`<b>Dogadamos, ${day(r.date)}</b>`, `Учнів з доступом: ${r.students}, груп: ${r.groups}`,
    ...block(`Нові заявки за добу: ${r.leads.length}`, r.leads.map((l) => `• ${esc(l.name)}${l.plan ? `, ${esc(l.plan)}` : ''}`), 'дивись /zayavky'),
    ...block(`Оплатили за добу: ${sum(r.paid)}`, r.paid.map(line), 'дивись панель'),
    ...block(`Прострочено: ${sum(r.late)}`, r.late.map(line), 'дивись /oplaty'),
    ...block(`Оплатити протягом тижня: ${sum(r.soon)}`, r.soon.map(line), 'дивись /oplaty'),
    ...block(`Чекають доступу: ${r.shut.length}`, r.shut.map((n) => `• ${esc(n)}`), 'дивись панель')];
  const rest = [r.works > 0 && `Робіт чекає перевірки: ${r.works}`, r.unplanned > 0 && `Учнів у групах без графіка оплат: ${r.unplanned}`].filter(Boolean) as string[];
  if (rest.length) out.push('', ...rest);
  if (out.length === 2) out.push('', 'Нового за добу немає, боргів теж.');
  return out;
}

async function groups(chat: number) {
  const list: { id: string | null; name: string | null; students: number }[] = await rpc('tg_groups', { p_chat: chat });
  if (!list.length) return send(chat, ['Учнів і груп ще немає.']);
  // Telegram дозволяє до 100 кнопок під повідомленням.
  for (let i = 0; i < list.length; i += 90) {
    await send(chat, [i ? 'Ще групи:' : 'Вибери групу:'], list.slice(i, i + 90).map((g) => [{ text: `${g.name ?? 'Без групи'} (${g.students})`, callback_data: `g:${g.id ?? ''}` }]));
  }
}

async function group(chat: number, id: string) {
  const g: { name: string | null; teacher: string | null; students: { name: string; access: boolean; payments: Pay[] }[] } =
    await rpc('tg_group', { p_chat: chat, p_group: id || null });
  if (id && !g.name) return send(chat, ['Цієї групи вже немає. Онови список: /uchni']);
  const owes = (list: Pay[]) => {
    if (!list.length) return 'графіка оплат немає';
    const left = list.filter((y) => !y.paid);
    if (!left.length) return `✅ оплачено все, ${sum(list)}`;
    const next = left[0], paid = list.length - left.length;
    return `${next.late ? '🔴 прострочено' : '🟡 чекаємо'} ${zl(next.amount)} до ${day(next.due)}${paid ? `, сплачено частин: ${paid} з ${list.length}` : ''}`;
  };
  await send(chat, [`<b>${esc(g.name ?? 'Без групи')}</b>`, `Викладач: ${esc(g.teacher ?? 'не призначено')}`, `Учнів: ${g.students.length}`, '',
    ...g.students.map((s, i) => `${i + 1}. ${esc(s.name)}: ${owes(s.payments)}${s.access ? '' : ', доступ закрито'}`)]);
}

async function unpaid(chat: number) {
  const list: Pay[] = await rpc('tg_unpaid', { p_chat: chat });
  if (!list.length) return send(chat, ['Неоплачених частин немає.']);
  const late = list.filter((y) => y.late), next = list.filter((y) => !y.late);
  await send(chat, [...(late.length ? [`<b>Прострочено: ${sum(late)}</b>`, ...late.map(line), ''] : []), ...(next.length ? [`<b>Ще попереду: ${sum(next)}</b>`, ...next.map(line)] : []),
    '', list.length > 30 ? 'Щоб відмітити оплату, натисни учня. Тут перші 30, решта в панелі.' : 'Щоб відмітити оплату, натисни учня:'],
  list.slice(0, 30).map((y) => [{ text: `${y.name}, ${zl(y.amount)}, ${day(y.due)}`, callback_data: `ask:${y.id}` }]));
}

async function leads(chat: number) {
  const list: { name: string; plan: string | null; at: string }[] = await rpc('tg_leads', { p_chat: chat });
  await send(chat, list.length ? ['<b>Останні заявки</b>', ...list.map((l) => `• ${day(l.at)}: ${esc(l.name)}${l.plan ? `, ${esc(l.plan)}` : ''}`), '', 'Контакти є в листі на пошті школи.'] : ['Заявок ще немає.']);
}

const HELP = ['Щоранку о 9:00 надсилаю звіт. Команди:', '/zvit – звіт зараз', '/uchni – учні по групах', '/oplaty – хто ще не оплатив, відмітити оплату', '/zayavky – останні заявки', '/stop – відключити цей чат', '',
  `<a href="${PANEL}">Панель</a>`];
const COMMANDS = [['zvit', 'Звіт зараз'], ['uchni', 'Учні по групах'], ['oplaty', 'Хто не оплатив'], ['zayavky', 'Останні заявки'], ['stop', 'Відключити цей чат']]
  .map(([command, description]) => ({ command, description }));

// deno-lint-ignore no-explicit-any
async function message(m: any) {
  const chat: number = m.chat.id, [cmd, arg] = String(m.text ?? '').trim().split(/\s+/);
  if (cmd === '/start' && arg) {
    const ok = await rpc('tg_link', { p_chat: chat, p_code: arg.slice(0, 64) });
    return send(chat, ok ? ['Чат підключено.', '', ...HELP] : ['Посилання вже не діє. Візьми нове в панелі: Оплати → Підключити Telegram.']);
  }
  if (cmd === '/stop') { await rpc('tg_unlink', { p_chat: chat }); return send(chat, ['Чат відключено, звітів більше не буде.']); }
  if (cmd === '/zvit') return send(chat, report(await rpc('tg_report', { p_chat: chat })));
  if (cmd === '/uchni') return groups(chat);
  if (cmd === '/oplaty') return unpaid(chat);
  if (cmd === '/zayavky') return leads(chat);
  await rpc('tg_groups', { p_chat: chat }); // чужому чату команд не показуємо
  return send(chat, HELP);
}

// deno-lint-ignore no-explicit-any
async function pressed(q: any) {
  const chat: number = q.message.chat.id, data = String(q.data ?? ''), at = data.indexOf(':'), what = data.slice(0, at), id = data.slice(at + 1);
  const edit = (text: string, buttons: Button[][]) => tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: buttons } })
    .catch((e) => { if (!String(e).includes('not modified')) throw e; });
  if (what === 'g') return group(chat, id);
  if (what === 'no') return edit('Скасовано.', []);
  const y: Pay | null = what === 'ask' ? await rpc('tg_payment', { p_chat: chat, p_id: id }) : await rpc('tg_pay', { p_chat: chat, p_id: id, p_on: what === 'yes' });
  if (!y) return send(chat, ['Цієї оплати вже немає. Онови список: /oplaty']);
  const who = `<b>${esc(y.name)}</b>${y.group ? ` (${esc(y.group)})` : ''}\n${esc(y.title)}, ${zl(y.amount)}`;
  if (what === 'ask') return y.paid ? send(chat, [`${who}\nВже оплачено ${day(y.paid)}.`]) : send(chat, [`${who}\nТермін: ${day(y.due)}. Гроші надійшли?`], [[{ text: '✅ Так, оплачено', callback_data: `yes:${id}` }, { text: 'Скасувати', callback_data: 'no:' }]]);
  return edit(y.paid ? `${who}\n✅ Оплачено ${day(y.paid)}` : `${who}\nОплату знято. Термін: ${day(y.due)}`,
    [[y.paid ? { text: 'Це помилка, зняти оплату', callback_data: `undo:${id}` } : { text: '✅ Оплачено', callback_data: `yes:${id}` }]]);
}

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return reply({ error: 'method' }, 405);
  if (!TOKEN) return reply({ error: 'no_token' }, 503);

  const key = req.headers.get('x-bot-key');
  if (key) {
    try {
      if (!await rpc('tg_is_key', { p_key: key })) return reply({ error: 'forbidden' }, 403);
      const { do: what } = await req.json();
      if (what === 'setup') {
        const bot = await tg('getMe', {});
        await tg('setWebhook', { url: `${URL_}/functions/v1/tg-bot`, secret_token: await hookSecret(), allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
        await tg('setMyCommands', { commands: COMMANDS });
        await rpc('tg_set_bot', { p_username: bot.username });
        return reply({ ok: true, bot: bot.username });
      }
      if (what !== 'daily') return reply({ error: 'bad_request' }, 400);
      const d: { report: Report; chats: number[] } = await rpc('tg_daily');
      let sent = 0;
      for (const chat of d.chats) {
        try { await send(chat, report(d.report)); sent++; } catch (e) { console.error('tg-bot daily', String(e)); }
      }
      return reply({ sent, failed: d.chats.length - sent });
    } catch (e) {
      console.error('tg-bot', String(e));
      return reply({ error: 'server' }, 500);
    }
  }

  if (req.headers.get('x-telegram-bot-api-secret-token') !== await hookSecret()) return reply({ error: 'forbidden' }, 403);
  const u = await req.json().catch(() => ({}));
  const chat = (u.message ?? u.callback_query?.message)?.chat;
  // Лише особисті чати: у групі список учнів побачили б сторонні.
  if (chat?.type !== 'private') return reply({ ok: true });
  try {
    if (u.callback_query) await pressed(u.callback_query); else await message(u.message);
  } catch (e) {
    const closed = String(e).includes('no_access');
    if (!closed) console.error('tg-bot', String(e));
    await send(chat.id, [closed ? 'Цей бот лише для адміністраторів Dogadamos. Підключити його можна в панелі: Оплати → Підключити Telegram.' : 'Не вийшло. Спробуй ще раз за хвилину.']).catch((x) => console.error('tg-bot', String(x)));
  }
  if (u.callback_query) await tg('answerCallbackQuery', { callback_query_id: u.callback_query.id }).catch(() => {});
  // Завжди 200: інакше Telegram повторюватиме те саме повідомлення.
  return reply({ ok: true });
});
