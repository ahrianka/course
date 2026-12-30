// Спільне для кабінету учня і панелі викладача: клієнт Supabase, побудова DOM, форма входу.
'use strict';
const cfg = window.PLATFORM;
// Лист повертає людину з даними в адресі. Читаємо їх до створення клієнта, бо він адресу очищає.
const arrived = new URLSearchParams(location.hash.slice(1));
const sb = cfg.url ? supabase.createClient(cfg.url, cfg.key) : null;
const app = document.getElementById('app');
// Мова інтерфейсу. Тексти в коді написані мовою сторінки, інші мови лежать у lang/. Завдання завжди іспанською.
const LANGS = { uk: ['UA', 'Українська'], pl: ['PL', 'Polski'], es: ['ES', 'Español'] };
const HOME_LANG = document.documentElement.lang;
let LANG = HOME_LANG;
// Поки мову не вибрано, профіль відкривається мовою тієї сторінки, з якої прийшли.
{ const x = new URLSearchParams(location.search).get('mowa'); if (LANGS[x]) LANG = x; }
try { const x = localStorage.getItem('lang'); if (LANGS[x]) LANG = x; } catch (e) { /* сховище заборонене */ }
const T = s => LANG === HOME_LANG ? s : window.TEXTS[LANG][s] || s;
// Сторінка може заборонити зміну мови (незбережене) і запам'ятати, куди повернутися після перезавантаження.
const onLang = { ask: () => true, where: () => '' };
const cameBack = (() => { try { const x = sessionStorage.getItem('where') || ''; sessionStorage.removeItem('where'); return x; } catch (e) { return ''; } })();
document.documentElement.lang = LANG;
document.title = T(document.title);
document.querySelectorAll('[data-t]').forEach(n => { n.textContent = T(n.textContent); });
document.querySelectorAll('[data-l]').forEach(n => n.setAttribute('aria-label', T(n.getAttribute('aria-label'))));
const SECTIONS = ['lectura', 'auditiva', 'escrita', 'oral'];

// h('p.note', {onclick}, 'текст', вузол). Текст завжди йде як текст, не як HTML.
function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const n = document.createElement(tag || 'div');
  if (cls.length) n.className = cls.join(' ');
  if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('aria-')) { n.setAttribute(k, v); continue; }
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) n[k] = v;
    else if (k === 'value' || k === 'checked' || k === 'disabled') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false));
  return n;
}
function show(...kids) { app.replaceChildren(...kids.flat(9).filter(Boolean)); }

// Що видно в шапці лише після входу.
function signedIn(on) { document.body.classList.toggle('in', on); for (const id of ['logout', 'me']) document.getElementById(id).hidden = !on; }

// Коротке повідомлення внизу екрана. undo: [назва, дія], якщо зроблене можна одразу скасувати.
function toast(msg, undo) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const n = h('div.toast', { role: 'status' }, msg, undo && h('button', { type: 'button', onclick: () => { n.remove(); undo[1](); } }, undo[0]));
  document.body.append(n); setTimeout(() => n.remove(), undo ? 9000 : 4500);
}

// Кожен екран лишає крок в історії браузера, тому «Назад» веде на попередній екран, а не з платформи.
// routes: { назва: функція екрана }, passing: екрани, яких в історії не лишаємо (форми, підтвердження), can: чи можна піти.
const trail = {
  routes: {}, passing: [], can: () => true, now: null, turning: false, returning: false, queue: [],
  key: (name, args) => name + ':' + (args && args[0] || ''),
  put(way, state) { this.now = state; try { history[way](state, ''); } catch (e) { /* браузер обмежив історію: екран усе одно відкриється */ } },
  start(root) {
    this.root = root; history.scrollRestoration = 'manual';
    const s = history.state;
    this.put('replaceState', s && this.routes[s.name] ? s : { i: 0, name: root, args: [] });
    addEventListener('popstate', ev => this.pop(ev.state && this.routes[ev.state.name] ? ev.state : { i: this.now.i - 1, name: root, args: [] }));
  },
  step(name, ...args) {
    if (this.turning) return;
    if (this.returning) { this.queue.push(() => this.step(name, ...args)); return; }
    const was = this.now, key = this.key(name, args);
    if (key === this.key(was.name, was.args)) return this.put('replaceState', { ...was, args });
    // Повернення на попередній екран кнопкою на сторінці не має подвоювати його в історії.
    if (was.prev === key) return this.back(-1);
    if (this.passing.includes(this.key(was.name, was.args)) || this.passing.includes(was.name) && was.name !== name) return this.put('replaceState', { ...was, name, args });
    this.put('replaceState', { ...was, y: scrollY });
    this.put('pushState', { i: was.i + 1, name, args, prev: this.key(was.name, was.args) });
  },
  // Тихий крок історією: екран уже намальовано. Якщо браузер промовчить, далі працюємо як завжди.
  back(n) { this.returning = true; clearTimeout(this.wait); this.wait = setTimeout(() => { this.returning = false; this.queue.splice(0).forEach(f => f()); }, 700); history.go(n); },
  pop(s) {
    if (this.returning) { clearTimeout(this.wait); this.returning = false; this.now = s; this.queue.splice(0).forEach(f => f()); return; }
    if (!this.can()) { if (s.i !== this.now.i) this.back(this.now.i - s.i); return; }
    this.now = s; this.turning = true;
    let shown; try { shown = this.routes[s.name](...s.args); } finally { this.turning = false; }
    Promise.resolve(shown).then(() => { if (this.now === s) scrollTo(0, s.y || 0); });
  }
};
// Мова, якою людина увійшла, лишається й далі: інакше панель і кабінет відкрилися б різними мовами.
// Нова реєстрація закрита з 30.12.2026, доки немає політики приватності. Щоб відкрити: true тут і «Allow new users to sign up» у Supabase.
// Вхід, запрошення з Supabase і відновлення пароля працюють незалежно від цього.
const SIGNUP_OPEN = false;
const keepLang = () => { try { if (!localStorage.getItem('lang')) localStorage.setItem('lang', LANG); } catch (e) { /* сховище заборонене */ } };

async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
}
// Пам'ять читань: { назва: скільки мс відповідь ще свіжа }. Будь-який запит не з цього списку щось змінює, тому стирає її.
function remembering(reads) {
  const held = new Map(), ask = rpc;
  rpc = async (name, args) => {
    if (!(name in reads)) { held.clear(); try { return await ask(name, args); } finally { held.clear(); } }
    if (!reads[name]) return ask(name, args);
    const key = name + JSON.stringify(args || {}), had = held.get(key);
    if (had && Date.now() - had.at < reads[name]) return structuredClone(await had.data);
    const mine = { at: Date.now(), data: ask(name, args) };
    held.set(key, mine);
    // Копія, бо сторінки сортують і доповнюють отримане.
    try { return structuredClone(await mine.data); } catch (e) { if (held.get(key) === mine) held.delete(key); throw e; }
  };
  return () => held.clear();
}
const isCode = (e, code) => String(e && e.message || '').includes(code);
// Відмову бази повторювати марно, обрив зв'язку варто.
const isRefusal = e => ['section_closed', 'section_not_started', 'attempt_not_found', 'not_signed_in', 'bad_answers'].some(c => isCode(e, c));
const words = s => (String(s || '').trim().match(/\S+/g) || []).length;
const clock = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function field(label, props) { return h('label', label, h('input', props)); }

// Форма, яка блокує кнопку на час запиту й показує помилку поруч.
function form(fields, submitText, onSubmit, explain) {
  const err = h('p.err', { role: 'alert' });
  const btn = h('button.btn', { type: 'submit' }, submitText);
  return h('form.lead-form', {
    onsubmit: async ev => {
      ev.preventDefault();
      err.textContent = ''; btn.disabled = true;
      try { await onSubmit(new FormData(ev.target)); }
      catch (e) { err.textContent = explain(e); }
      btn.disabled = false;
    }
  }, fields, err, btn);
}

const allQuestions = section => section.tasks.flatMap(t => t.blocks.flatMap(b => {
  if (b.t === 'gaps') return b.items ? b.items.map(i => ({ n: i.n, o: i.o || b.o })) : b.p.join(' ').match(/\[\[\d+\]\]/g).map(m => ({ n: +m.slice(2, -2), o: b.o }));
  return (b.items || []).filter(i => i && i.n).map(i => ({ n: i.n, o: i.o || b.o }));
}));

const isLink = u => /^https?:\/\/[^\s]+\.[^\s]+/i.test(u || '');
// Файл матеріалу: зображення показуємо одразу, решту віддаємо кнопкою.
function attachment(b, label, wait, fail) {
  const box = h('div.attach'), info = h('span.soft', { role: 'status' });
  const load = async () => {
    const { data, error } = await sb.storage.from('files').download(b.path);
    if (error) throw error;
    return URL.createObjectURL(data);
  };
  if (/\.(jpe?g|png|webp|gif)$/i.test(b.name)) { info.textContent = wait; load().then(src => box.replaceChildren(h('img', { src, alt: b.name })), () => { info.textContent = fail; }); }
  else box.append(h('b', b.name), h('button.btn.small.ghost', { type: 'button', onclick: async ev => {
    const btn = ev.target; btn.disabled = true; info.textContent = wait;
    try { const href = await load(); h('a', { href, download: b.name }).click(); info.textContent = ''; } catch (e) { info.textContent = fail; }
    btn.disabled = false;
  } }, label));
  box.append(info);
  return box;
}

document.querySelector('.top-side').prepend(h('select.lang', { 'aria-label': 'Мова / Język / Idioma', onchange: ev => {
  if (!onLang.ask()) { ev.target.value = LANG; return; }
  try { localStorage.setItem('lang', ev.target.value); sessionStorage.setItem('where', onLang.where()); } catch (e) { /* сховище заборонене */ }
  location.reload();
} }, Object.entries(LANGS).map(([k, [short, name]]) => h('option', { value: k, title: name, selected: k === LANG }, short))));

// Плеєр запису голосу. Тихий запис підсилюємо під час відтворення, сам файл лишається незмінним.
async function playback(blob, url) {
  const a = h('audio', { controls: true, src: url });
  // Chrome не пише тривалість у webm: стрибок у кінець змушує плеєр її порахувати.
  a.onloadedmetadata = () => { if (a.duration === Infinity) { a.currentTime = 1e7; a.ontimeupdate = () => { a.ontimeupdate = null; a.currentTime = 0; }; } };
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext, x = (await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(await blob.arrayBuffer())).getChannelData(0), loud = [];
    for (let i = 0; i + 1600 <= x.length; i += 1600) { let s = 0; for (let k = i; k < i + 1600; k++) s += x[k] * x[k]; loud.push(Math.sqrt(s / 1600)); }
    const level = loud.sort((p, q) => q - p)[Math.floor(loud.length / 10)] || 0, gain = Math.min(8, .16 / level);
    if (level > .002 && gain > 1.3) a.addEventListener('play', () => {
      const ctx = new Ctx(), g = ctx.createGain(), limit = ctx.createDynamicsCompressor();
      g.gain.value = gain; limit.threshold.value = -6; limit.ratio.value = 20; limit.attack.value = .003;
      ctx.createMediaElementSource(a).connect(g).connect(limit).connect(ctx.destination); ctx.resume();
      a.addEventListener('play', () => ctx.resume());
    }, { once: true });
  } catch (e) { /* не розкодувалось: лишається звичайний плеєр */ }
  return a;
}
