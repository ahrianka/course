// Панель викладача: перевірка робіт, публікація балів, матеріали й учні.
'use strict';
const NAMES = { lectura: T('Читання'), auditiva: T('Аудіювання'), escrita: T('Письмо'), oral: T('Говоріння') };
const CRITERIA = {
  escrita: ['Adecuación al género', 'Coherencia', 'Corrección', 'Alcance'],
  oral: ['Coherencia', 'Fluidez', 'Corrección', 'Alcance']
};
const STATUS = { in_progress: T('проходить'), submitted: T('чекає перевірки'), published: T('результат видно учневі') };
const pts = n => n === null || n === undefined ? '–' : String(n).replace('.', ',');
let me = null; // { id, is_admin }: хто відкрив панель
const oops = e => e && e.say ? e.say
  : isCode(e, 'not_teacher_user') ? T('Ця людина вже не викладач. Оновіть сторінку.')
  : isCode(e, 'not_admin') ? T('Це може зробити лише адміністратор.')
  : isCode(e, 'not_yours') ? T('Це стосується учнів не з вашої групи, тому змінити може лише адміністратор.')
  : isCode(e, 'undo_late') ? T('Учень уже почав цю частину знову. Стара відповідь лишається в попередніх спробах.')
  : isCode(e, 'not_teacher') ? T('Цей акаунт не має доступу викладача.')
  : isCode(e, 'test_incomplete') ? T('Спершу додайте всі ключі й аудіо.')
  : isCode(e, 'not_graded') ? T('Результат уже опубліковано, тому всі критерії мають бути заповнені.')
  : isCode(e, 'access_code') ? T('Код має містити щонайменше 6 символів.')
  : isCode(e, 'empty_title') ? T('Потрібна назва.')
  : isCode(e, 'bad_payment') || isCode(e, 'payments_') ? T('Перевірте учнів, суми й дати.')
  : isCode(e, 'ref_not_paid') ? T('Друг ще не оплатив жодної частини.')
  : isCode(e, 'ref_no_payment') ? T('Немає неоплаченої частини, від якої можна відняти знижку. Спершу додайте графік оплат.')
  : isCode(e, 'ref_paid') ? T('Цю частину вже оплачено. Спершу зніміть оплату.')
  : isCode(e, 'ref_used') ? T('Знижку вже враховано. Спершу поверніть суму.')
  : isCode(e, 'ref_refused') ? T('Не додано: цього друга вже хтось привів, він уже платив або сам привів цю людину.')
  : isCode(e, 'bad_referral') || isCode(e, 'ref_gone') ? T('Виберіть двох різних учнів або оновіть сторінку.')
  : isCode(e, 'bad_content') ? T('Перевірте назву й дати: останній день не може бути раніше за перший.')
  : isCode(e, 'content_gone') ? T('Цю тему вже хтось видалив. Оновіть сторінку.')
  : isCode(e, 'locked') ? T('Хтось щойно почав це завдання, тому кількість питань уже не змінити. Оновіть сторінку.')
  : isCode(e, 'already_started') ? T('Учень уже почав цей тест, тому забрати його не можна.')
  : isCode(e, 'not confirmed') ? T('Спершу підтвердьте пошту за посиланням із листа.')
  : isCode(e, 'Invalid login') ? T('Пошта або пароль не збігаються.')
  : T('Не вийшло. Перевірте інтернет і спробуйте ще раз.');
// Сервер приймає до 100 людей за раз, тому довгий список надсилаємо частинами.
async function letters(what, ids) {
  const all = { sent: 0, failed: 0, off: false };
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.functions.invoke('notify-result', { body: { [what]: ids.slice(i, i + 100) } });
    if (error) throw error;
    all.sent += data.sent || 0; all.failed += data.failed || 0; all.off = all.off || !!data.off;
  }
  return all;
}
// Публікує й просить сервер надіслати учням лист. Повертає, що показати викладачеві.
async function publish(ids) {
  await rpc('t_publish', { p_attempts: ids, p_on: true });
  try {
    const data = await letters('attempts', ids);
    if (data.off) return T('Результат опубліковано. Лист не надіслано: пошту ще не підключено.');
    return data.failed ? T('Результат опубліковано, але листів не надіслано: ') + data.failed + '.' : data.sent ? T('Результат опубліковано, учневі надіслано лист.') : T('Результат опубліковано.');
  } catch (e) { return T('Результат опубліковано, але лист надіслати не вдалося.'); }
}
// Лист про відкритий доступ. Кому вже надсилали, тому вдруге не йде. Повертає, що дописати в повідомленні.
async function welcome(ids) {
  try {
    const data = await letters('access', ids);
    return data.sent ? T('. Листів надіслано: ') + data.sent : data.failed ? T('. Лист надіслати не вдалося, напишіть людині самі.') : '';
  } catch (e) { return e.context && e.context.status === 400 ? '' : T('. Лист надіслати не вдалося, напишіть людині самі.'); }
}
let unsaved = false;
window.onbeforeunload = () => unsaved ? '' : undefined;

// Дія кнопки: блокує її на час запиту, помилку показує поруч.
function act(label, fn, cls) {
  const err = h('span.err', { role: 'alert' });
  const b = h('button.btn.small' + (cls || ''), { type: 'button', onclick: async () => {
    b.disabled = true; err.textContent = '';
    try { await fn(); } catch (e) { err.textContent = oops(e); }
    b.disabled = false;
  } }, label);
  return h('span.act', b, err);
}
// Дія, яку не скасувати: друге натискання підтверджує.
function danger(label, question, fn) {
  const box = h('span.act');
  const idle = () => box.replaceChildren(h('button.linkbtn', { type: 'button', onclick: () => box.replaceChildren(h('span', question), act(T('Так'), fn), h('button.linkbtn', { type: 'button', onclick: idle }, T('Ні'))) }, label));
  idle();
  return box;
}
const guard = fn => () => { if (unsaved && !confirmLeave()) return; unsaved = false; fn(); };
const confirmLeave = () => { const n = document.querySelector('.unsaved'); if (!n || n.dataset.warned) return true; n.dataset.warned = '1'; n.textContent = T('Зміни не збережено. Натисніть ще раз, щоб вийти без збереження.'); n.scrollIntoView({ block: 'center' }); return false; };

// Розділи стоять у шапці. Повертає порожнє, бо на самій сторінці малювати нічого.
let section = '';
onLang.where = () => section;
onLang.ask = () => { if (unsaved && !confirmLeave()) return false; unsaved = false; return true; };
// Списки живуть хвилину, роботи 15 секунд: учні здають їх без нас. Власна зміна стирає все одразу.
const FRESH = 60000, forget = remembering({ t_me: FRESH, t_groups: FRESH, t_students: FRESH, t_library: FRESH, t_payments: FRESH, t_referrals: FRESH, t_works: 15000, t_content: 15000, t_ideas: 15000, t_tg_state: 15000, t_results: 15000, t_stats: 15000,
  t_storage: 0, t_unused: 0, t_tests: 0, t_attempt: 0, t_person: 0, t_given: 0, t_to_notify: 0 });
// Дані розділу просимо ще до натискання, коли на нього навели мишу: тоді він відкривається одразу.
const AHEAD = { list: () => [['t_me'], ['t_groups'], ['t_works', worksAsk()]], tests: () => [['t_me'], ['t_library']], groups: () => [['t_me'], ['t_students'], ['t_groups']],
  people: () => [['t_me'], ['t_students'], ['t_groups'], ['t_library']], pays: () => [['t_me'], ['t_students'], ['t_groups'], ['t_payments'], ['t_referrals'], ['t_tg_state']], content: () => [['t_me'], ['t_content']] };
// Миша, яка лише пролітає над меню, нічого не просить.
let aim;
const ahead = k => { clearTimeout(aim); aim = setTimeout(() => AHEAD[k]().forEach(([name, args]) => rpc(name, args).catch(() => {})), 80); };
const bar = document.getElementById('nav');
const mark = on => { for (const b of bar.children) b.setAttribute('aria-current', b.dataset.k === on ? 'page' : 'false'); };
// Кожен перехід має номер. Якщо, поки йшли дані, людина натиснула інше, стару сторінку не малюємо.
let trip = 0, slow;
const settle = () => { clearTimeout(slow); document.body.classList.remove('busy'); };
function enter(on) {
  const mine = ++trip;
  settle(); mark(on); slow = setTimeout(() => document.body.classList.add('busy'), 150);
  return () => mine !== trip;
}
function nav(on) {
  trip++; settle();
  const tabs = [['list', T('Роботи'), list], ['tests', T('Матеріали'), tests], ['groups', T('Групи'), groups], ['people', me && me.is_admin ? T('Люди') : T('Учні'), people], ...(me && me.is_admin ? [['pays', T('Оплати'), pays]] : []), ['content', T('Контент'), contentMap]];
  bar.hidden = !on; section = on || '';
  const names = tabs.map(x => x[1]).join('|');
  if (bar.dataset.names !== names) { bar.dataset.names = names; bar.replaceChildren(...tabs.map(([k, name, go]) => h('button', { type: 'button', 'data-k': k, onpointerenter: () => ahead(k), onpointerleave: () => clearTimeout(aim), onclick: guard(async () => { const at = trip; await go(); if (trip <= at + 2) window.scrollTo(0, 0); }) }, name))); }
  mark(on);
  return null;
}
const back = (label, fn) => h('button.back', { type: 'button', onclick: guard(fn) }, label);

const brand = document.querySelector('.brand');
function login(msg) {
  nav(); brand.href = '../';
  show(h('section.auth', h('h1', T('Панель викладача')), msg && h('p.notice', msg),
    form([field(T('Пошта'), { name: 'email', type: 'email', required: true, autocomplete: 'email' }), field(T('Пароль'), { name: 'pass', type: 'password', required: true, autocomplete: 'current-password' })], T('Увійти'), async f => {
      const { error } = await sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('pass') });
      if (error) throw error;
      keepLang(); list();
    }, oops), h('a.linkbtn', { href: './#haslo' }, T('Не пам’ятаю пароля'))));
}

// Довгий список: пошук, фільтри, вкладки й частини по 30 рядків. Вибране пам'ятаємо, щоб повернутися на те саме місце.
// o: { find(x) текст для пошуку, row(x), tabs: [[ключ, назва, умова]], filters: [{ key, label, list: [[значення, назва]], is(x, v) }], hint, onDraw }
const PAGE = 30, kept = {};
function listing(key, items, o) {
  const st = kept[key] = kept[key] || { q: '', n: PAGE, f: {} }, filters = (o.filters || []).filter(f => f.list.length > 1);
  filters.forEach(f => { if (!f.list.some(([v]) => v === st.f[f.key])) delete st.f[f.key]; });
  if (o.tabs && !o.tabs.some(([k]) => k === st.tab)) st.tab = (o.tabs.find(([,, is]) => items.some(is)) || o.tabs[0])[0];
  const texts = new Map(items.map(x => [x, o.find(x).toLowerCase()]));
  const body = h('div.list'), tabs = h('div.tabs.states', { role: 'group', 'aria-label': T('Розділи') });
  const again = () => { st.n = PAGE; draw(); };
  // Сортування: { key, label, by(x), desc } на стовпець; порожні значення завжди в кінці.
  const sorts = o.sorts || [], order = () => sorts.find(s => s.key === st.sort) || sorts[0];
  const sortBy = (key, desc) => { st.sort = key; st.desc = desc; again(); };
  const down = () => st.desc === undefined ? !!order().desc : st.desc;
  const inTurn = some => { if (!sorts.length) return some; const { by } = order(), way = down() ? -1 : 1;
    return some.map(x => [x, by(x)]).sort(([, a], [, b]) => !a || !b ? !a - !b : way * (typeof a === 'string' ? a.localeCompare(b, LANG, { numeric: true, sensitivity: 'base' }) : a - b)).map(([x]) => x); };
  const pickSort = sorts.length > 0 && h('select', { onchange: ev => { const [k, d] = ev.target.value.split(' '); sortBy(k, d === 'desc'); } });
  const head = () => { const now = order();
    pickSort.replaceChildren(...sorts.flatMap(s => [!!s.desc, !s.desc].map(d => h('option', { value: s.key + (d ? ' desc' : ' asc'), selected: s === now && d === down() }, s.label + ': ' + (s.count ? d ? T('спершу більше') : T('спершу менше') : s.desc ? d ? T('спершу нові') : T('спершу давні') : d ? T('Я–А') : T('А–Я'))))));
    return h('div.item.head' + o.cols, o.head.map(k => { const s = sorts.find(x => x.key === k); if (!s) return h('span', k); const on = s === now;
      return h('button' + (on ? down() ? '.down' : '.up' : ''), { type: 'button', 'aria-label': s.label + ', ' + T('сортувати'), 'aria-pressed': on, onclick: () => sortBy(k, on ? !down() : !!s.desc) }, s.label); })); };
  const search = h('input.edit.find', { type: 'search', placeholder: o.hint, 'aria-label': o.hint, value: st.q, oninput: ev => { st.q = ev.target.value; again(); } });
  function draw() {
    const q = st.q.trim().toLowerCase().split(/\s+/);
    const match = items.filter(x => q.every(w => texts.get(x).includes(w)) && filters.every(f => !st.f[f.key] || f.is(x, st.f[f.key])));
    if (o.tabs) tabs.replaceChildren(...o.tabs.map(([k, name, is]) => h('button', { type: 'button', 'aria-pressed': k === st.tab, onclick: () => { st.tab = k; again(); } }, name, h('small', String(match.filter(is).length)))));
    const some = inTurn(o.tabs ? match.filter(o.tabs.find(([k]) => k === st.tab)[2]) : match);
    body.replaceChildren(...(sorts.length && some.length ? [head()] : []), ...(some.length ? some.slice(0, st.n).map(x => o.row(x)) : [h('p.nil', st.q || Object.values(st.f).some(Boolean) ? T('Нічого не знайдено. Змініть пошук або фільтр.') : T('Тут поки порожньо.'))]),
      ...(some.length > st.n ? [h('button.btn.small.ghost.more', { type: 'button', onclick: () => { st.n += PAGE; draw(); } }, T('Показати ще (') + (some.length - st.n) + ')')] : []));
    if (o.onDraw) o.onDraw(some, some.slice(0, st.n));
  }
  const box = h('div.listing', o.tabs && tabs, (items.length > (o.few || 7) || filters.length > 0) && h('div.toolbar', items.length > (o.few || 7) && search,
    filters.map(f => h('label.give', f.label, h('select', { onchange: ev => { st.f[f.key] = ev.target.value; again(); } }, h('option', { value: '' }, T('усі')), f.list.map(([v, l]) => h('option', { value: v, selected: st.f[f.key] === v }, l))))), pickSort && h('label.give.sorting', T('Сортувати'), pickSort)), o.above, h('section.rows', body));
  draw(); box.redraw = draw;
  return box;
}
// Вибір із довгого списку з явним збереженням: показує, що є, що додасться і що прибереться.
// o: { items: [{ id, label, sub, tag, fixed }], was: Set, now: Set, change(), hint, none, edit }
function picker(o) {
  const by = new Map(o.items.map(x => [x.id, x])), box = h('div.picker'), chosen = h('ul.files'), found = h('ul.files.found'), rest = h('p.soft');
  let all = false, q = '';
  const text = x => h('span.whom', h('b', x.label), x.sub && h('small', x.sub));
  const put = (id, on) => { on ? o.now.add(id) : o.now.delete(id); draw(); o.change(); };
  const draw = () => {
    const ids = [...new Set([...o.was, ...o.now])].filter(id => by.has(id)), fresh = id => o.now.has(id) !== o.was.has(id);
    ids.sort((a, b) => fresh(b) - fresh(a));
    const shown = all ? ids : ids.slice(0, Math.max(10, ids.filter(fresh).length));
    chosen.replaceChildren(...shown.map(id => { const x = by.get(id), on = o.now.has(id), was = o.was.has(id);
      return h('li' + (on ? was ? '' : '.plus' : '.minus'), text(x), h('span.act', !on ? h('span.state.gone', T('прибереться')) : !was ? h('span.state.published', T('додасться')) : x.tag,
        o.edit && !(x.fixed && was) && h('button.linkbtn', { type: 'button', onclick: () => put(id, !on) }, !on ? T('Повернути') : was ? T('Прибрати') : T('Скасувати')))); }),
      ...(ids.length > shown.length ? [h('li', h('button.linkbtn', { type: 'button', onclick: () => { all = true; draw(); } }, T('Показати всіх (') + ids.length + ')'))] : []),
      ...(!ids.length ? [h('li', h('span.soft', o.none))] : []));
    const words = q.trim().toLowerCase().split(/\s+/), free = o.items.filter(x => !o.now.has(x.id) && !o.was.has(x.id)), hit = free.filter(x => words.every(w => (x.label + ' ' + (x.sub || '')).toLowerCase().includes(w)));
    found.replaceChildren(...hit.slice(0, 6).map(x => h('li', text(x), h('button.btn.small.ghost', { type: 'button', 'aria-label': T('Додати') + ': ' + x.label, onclick: () => put(x.id, true) }, T('Додати')))));
    rest.textContent = !free.length ? T('Більше немає що додати.') : !hit.length ? T('Нічого не знайдено.') : hit.length > 6 ? T('Ще ') + (hit.length - 6) + T('. Уточніть пошук, щоб побачити їх.') : '';
    rest.hidden = !rest.textContent;
  };
  box.append(chosen);
  if (o.edit) box.append(h('div.finder', h('label.write', T('Додати'), h('input.edit', { type: 'search', placeholder: o.hint, 'aria-label': o.hint, oninput: ev => { q = ev.target.value; draw(); } })), found, rest));
  draw();
  return box;
}
// ---------- місце для файлів ----------
const MOST = 50 * 1024 * 1024, DASHBOARD = 'https://supabase.com/dashboard/project/' + new URL(cfg.url || location.href).hostname.split('.')[0];
const size = b => { const [n, unit] = b < 1e6 ? [b / 1e3, T('КБ')] : b < 1e9 ? [b / 1e6, T('МБ')] : [b / 1e9, T('ГБ')]; return n.toLocaleString(LANG, { maximumFractionDigits: n < 10 ? 1 : 0 }) + ' ' + unit; };
const share = x => Math.round(x.used / x.limit * 100);
// Матеріали займають до 90% місця, решта лишається для записів учнів. База перевіряє те саме.
const freeSpace = async () => { const x = await rpc('t_me'); return Math.max(0, x.limit * 0.9 - x.used); };
const noRoom = (need, free) => T('Не вистачає місця: треба ') + size(need) + T(', вільно ') + size(free) + '. ' + (me && me.is_admin ? T('Звільніть місце в розділі «Матеріали», «Сховище».') : T('Зверніться до адміністратора.'));
// Єдиний шлях для файлів викладача. Повертає порожнє, коли файл збережено, інакше причину.
async function store(bucket, path, f, replace) {
  if (!f.size) return T('файл порожній');
  if (f.size > MOST) return T('файл понад 50 МБ: ') + size(f.size);
  try { const free = await freeSpace(); if (f.size > free) return noRoom(f.size, free); } catch (e) { return oops(e); }
  const { error } = await sb.storage.from(bucket).upload(path, f, { upsert: !!replace, contentType: f.type });
  forget();
  if (!error) return '';
  return isCode(error, 'mime') ? T('такий вид файлу не підходить') : isCode(error, 'row-level') ? T('Не вистачає місця для файлів. Зверніться до адміністратора.')
    : isCode(error, 'maximum allowed size') ? T('файл понад 50 МБ: ') + size(f.size) : T('не завантажилось');
}
// Попередження до того, як місце скінчиться. Поки його досить, нічого не показуємо.
function roomNotice() {
  const p = share(me);
  if (p < 80 || !me.is_admin && p < 90) return null;
  return h('p.notice', p < 90 ? T('Місце для файлів закінчується, зайнято ') + p + '%. ' : T('Місця для нових матеріалів немає. Записи учнів і далі зберігаються. '),
    me.is_admin ? h('button.linkbtn', { type: 'button', onclick: guard(storage) }, T('Відкрити «Сховище»')) : T('Зверніться до адміністратора.'));
}
const meter = (part, whole) => { const p = part / whole * 100; return h('div.meter' + (p >= 90 ? '.full' : p >= 80 ? '.tight' : ''), { role: 'img', 'aria-label': Math.round(p) + '%' }, h('i', { style: `width:${Math.min(100, Math.max(p, part ? 1 : 0))}%` })); };
async function storage() {
  trail.step('storage');
  const late = enter('tests');
  let d;
  try { d = await rpc('t_storage'); } catch (e) { return late() ? null : show(nav('tests'), h('p.notice', oops(e))); }
  if (late()) return;
  const row = (label, n) => h('div', h('dt', label), h('dd', size(n || 0)));
  const clean = async () => {
    let left = await rpc('t_unused'), gone = 0;
    for (const b of ['audio', 'files', 'recordings']) { const names = left.filter(x => x.bucket === b).map(x => x.name);
      for (let i = 0; i < names.length; i += 100) { const { data, error } = await sb.storage.from(b).remove(names.slice(i, i + 100)); if (error) throw error; gone += data.length; } }
    forget(); await storage(); toast(T('Видалено файлів: ') + gone);
  };
  const plan = h('select', [['free', T('Безкоштовний, 1 ГБ')], ['pro', T('Pro, 100 ГБ')]].map(([v, l]) => h('option', { value: v, selected: v === d.plan }, l)));
  show(nav('tests'), back(T('Усі матеріали'), tests), h('h1', T('Сховище')),
    h('section.card.space', h('div.part-head', h('h2', T('Зайняте місце')), h('p', h('b', size(d.used)), T(' з '), size(d.limit))), meter(d.used, d.limit),
      h('dl.points', row(T('Аудіо завдань'), d.buckets.audio), row(T('Файли матеріалів'), d.buckets.files), row(T('Записи учнів'), d.buckets.recordings), row(T('Вільно для матеріалів'), Math.max(0, d.limit * 0.9 - d.used))),
      h('p.soft', T('Один файл може мати до 50 МБ. Останні 10% місця лишаються для записів учнів: матеріали туди не завантажити, а відповідь на іспиті платформа не відхилить через брак місця.'))),
    h('div.halves',
      h('section.card.space', h('h2', T('Невикористані файли')), d.unused.count ? [h('p', T('Файлів: ') + d.unused.count + ', ' + size(d.unused.size) + '.'), h('p.soft', T('Це замінені й прибрані з матеріалів файли та записи стертих спроб.')), danger(T('Видалити їх'), T('Файли зникнуть назавжди. Видалити?'), clean)] : h('p.soft', T('Таких файлів немає. Замінені файли з’являться тут за добу.'))),
      h('section.card.space', h('h2', T('Завантаження цього місяця')), h('p', T('Приблизно '), h('b', size(d.traffic)), T(' з '), size(d.traffic_limit)), meter(d.traffic, d.traffic_limit),
        h('p.soft', T('Рахуємо аудіо, яке вмикали учні, і їхні записи. Точне число є '), h('a', { href: DASHBOARD, target: '_blank', rel: 'noopener' }, T('в Supabase')), '.'))),
    d.big.length > 0 && h('section.card.space', h('h2', T('Найбільші матеріали')), h('ul.files', d.big.map(t => h('li', h('span.whom', t.is_hidden ? h('b', t.title) : h('button.name', { type: 'button', onclick: () => edit(t.id) }, t.title), t.is_hidden && h('small', T('прибраний'))), h('b', size(t.size)))))),
    h('section.card.space', h('h2', T('Тариф Supabase')), h('p.soft', T('Коли зміните тариф у Supabase, виберіть його й тут, щоб платформа рахувала за новими межами.')), h('div.give', plan, act(T('Зберегти'), async () => { await rpc('t_set_plan', { p_name: plan.value }); await storage(); toast(T('Збережено')); }, '.ghost'))));
}
// Список і кнопка: сам вибір у списку ще нічого не змінює.
function chooser(label, button, list, fn) {
  if (!list.length) return null;
  const sel = h('select', h('option', { value: '' }, T('виберіть')), list.map(([v, l]) => h('option', { value: v }, l))), go = act(button, () => fn(sel.value, sel.selectedOptions[0].textContent), '.ghost');
  const b = go.querySelector('button'); b.disabled = true; sel.onchange = () => { b.disabled = !sel.value; };
  return h('div.give', h('label.give', label, sel), go);
}
const nameOf = p => p.name || p.email;
const changes = (was, now) => { const plus = [...now].filter(x => !was.has(x)), minus = [...was].filter(x => !now.has(x)); return { plus, minus, any: plus.length + minus.length > 0 }; };
const signed = c => [c.plus.length && '+' + c.plus.length, c.minus.length && '−' + c.minus.length].filter(Boolean).join(', ');

const day = d => d ? new Date(d).toLocaleString(LANG, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
const worksState = () => kept.list = kept.list || { tab: null, q: '', group: '', teacher: '', n: PAGE };
const worksAsk = () => { const st = worksState(); return { p_tab: st.tab, p_group: st.group || null, p_teacher: st.teacher || null, p_find: st.q, p_limit: st.n }; };
async function list(msg) {
  trail.step('list');
  let teams, crew = [], d;
  const st = worksState();
  const load = () => rpc('t_works', worksAsk()), late = enter('list');
  try {
    // Фільтр за групою спершу звіряємо зі списком груп, без нього просимо все одразу.
    const first = st.group || st.teacher ? null : load().catch(() => null);
    [me, teams] = await Promise.all([rpc('t_me'), rpc('t_groups')]);
    if (!teams.some(g => g.id === st.group)) st.group = '';
    if (me.is_admin && teams.length > 1) crew = (await rpc('t_students')).filter(p => p.is_teacher);
    if (!crew.some(p => p.id === st.teacher)) st.teacher = '';
    d = first && await first || await load();
    // Після публікації вкладка могла спорожніти: показуємо ту, де ще є робота.
    if (typeof msg === 'string' && st.tab && !d.rows.length) { st.tab = null; d = await load(); }
    if (late()) return;
  } catch (e) { return late() ? null : isCode(e, 'not_teacher') ? location.replace('./') : login(oops(e)); }
  signedIn(true); brand.href = './panel.html';
  if (typeof msg === 'string') window.scrollTo(0, 0); // повідомлення стоїть угорі
  const row = a => h('article.item',
    h('div.whom', h('b', nameOf(a)), h('small', a.email), a.groups.length > 0 && h('small', a.groups.join(', '))),
    h('div.what', h('span', a.test), h('small', d.tab === 'now' ? T('пройдено частин: ') + a.done + T(' з ') + a.parts.length : T('здано ') + day(a.submitted_at))),
    h('dl.points', SECTIONS.filter(x => a.parts.includes(x)).map(x => h('div', h('dt', NAMES[x]), h('dd', pts(a.scores[x].points)))),
      a.scores.total !== null && h('div', h('dt', T('Разом')), h('dd', h('b', pts(a.scores.total)), a.scores.max !== 100 && ' / ' + a.scores.max))),
    h('button.btn.small' + (d.tab === 'todo' ? '' : '.ghost'), { onclick: () => work(a.id) }, d.tab === 'todo' ? T('Перевірити') : T('Відкрити')));
  const body = h('div.list'), tabs = h('div.tabs.states', { role: 'group', 'aria-label': T('Розділи') }), all = h('span'), err = h('p.err', { role: 'alert' });
  const draw = () => {
    tabs.replaceChildren(...[['todo', T('Треба перевірити')], ['ready', T('Перевірено, учень ще не бачить')], ['now', T('Проходять зараз')], ['done', T('Результат видно учневі')]].map(([k, name]) =>
      h('button', { type: 'button', 'aria-pressed': k === d.tab, onclick: () => { st.tab = k; st.n = PAGE; again(); } }, name, h('small', String(d.counts[k] || 0)))));
    all.replaceChildren(...(d.ready.length > 1 ? [danger(T('Опублікувати всі в списку (') + d.ready.length + ')', T('Учні одразу побачать бали й отримають листи. Опублікувати?'), async () => { await list(await publish(d.ready)); })] : []));
    const more = (d.counts[d.tab] || 0) - d.rows.length;
    body.replaceChildren(...(d.rows.length ? d.rows.map(row) : [h('p.nil', st.q || st.group || st.teacher ? T('Нічого не знайдено. Змініть пошук або фільтр.') : T('Тут поки порожньо.'))]),
      ...(more > 0 ? [h('button.btn.small.ghost.more', { type: 'button', onclick: () => { st.n += PAGE; again(); } }, T('Показати ще (') + more + ')')] : []));
  };
  // Відповіді можуть прийти не за порядком: показуємо лише останню.
  let turn = 0, timer;
  const again = async () => { const my = ++turn; err.textContent = ''; try { const x = await load(); if (my === turn) { d = x; draw(); } } catch (e) { if (my === turn) err.textContent = oops(e); } };
  const filter = (key, label, items) => items.length > 1 && h('label.give', label, h('select', { onchange: ev => { st[key] = ev.target.value; st.n = PAGE; again(); } }, h('option', { value: '' }, T('усі')), items.map(([v, l]) => h('option', { value: v, selected: st[key] === v }, l))));
  draw();
  show(nav('list'), h('div.part-head', h('h1', T('Роботи')), h('span.act', all, d.any && h('button.btn.small.ghost', { type: 'button', onclick: guard(results) }, T('Де помиляються')))), typeof msg === 'string' && h('p.notice', { role: 'status' }, msg), roomNotice(),
    d.any ? h('div.listing', tabs, h('div.toolbar', h('input.edit.find', { type: 'search', placeholder: T('Знайти учня чи завдання'), 'aria-label': T('Знайти учня чи завдання'), value: st.q, oninput: ev => { st.q = ev.target.value; st.n = PAGE; clearTimeout(timer); timer = setTimeout(again, 250); } }),
      filter('group', T('Група'), inOrder(teams).map(g => [g.id, g.name])), filter('teacher', T('Викладач'), crew.map(p => [p.id, nameOf(p)]))), err, h('section.rows', body),
      h('p.soft', T('Бали за письмо й говоріння учень бачить після публікації. Завдання без них перевіряються самі, результат видно одразу.')))
      : h('div.empty', h('h2', T('Робіт ще немає')), h('p', T('Вони з’являться, щойно учень почне завдання.')), h('button.btn.small', { type: 'button', onclick: guard(groups) }, T('Дати завдання учням'))));
}

async function work(id) {
  trail.step('work', id);
  const late = enter('list');
  let d;
  try { d = await rpc('t_attempt', { p_attempt: id }); } catch (e) { return late() ? null : show(nav('list'), h('p.notice', oops(e))); }
  if (late()) return;
  const g = d.grade || { escrita: {}, oral: {}, escrita_comment: '', oral_comment: '' };
  const S = d.sections, live = d.scores;
  const grade = { escrita: { ...g.escrita }, oral: { ...g.oral } };
  const note = h('p.unsaved', { role: 'status' });
  const touch = () => { unsaved = true; note.textContent = T('Є незбережені зміни'); delete note.dataset.warned; };
  const comments = {};

  const reset = s => S[s] && danger(T('Дати пройти ще раз: ') + NAMES[s], (d.name || d.email) + ', ' + NAMES[s] + '. ' + T('Учень проходитиме цю частину знову, листа не буде. ') + (d.past ? T('Стара відповідь з оцінкою й коментарем лишиться в попередніх спробах. Відкрити?') : T('Стару відповідь і оцінку можна повернути, доки учень не почав. Відкрити?')), async () => { if (unsaved) await save(); await rpc('t_reset_section', { p_attempt: id, p_section: s }); unsaved = false; await work(id); toast((d.name || d.email) + ': ' + T('частину відкрито ще раз. Скажіть про це учневі.'), d.undo && [T('Скасувати'), () => restore(s).catch(e => toast(oops(e)))]); });
  const restore = async s => { if (unsaved) await save(); await rpc('t_undo_reset', { p_attempt: id, p_section: s }); await work(id); toast(T('Стару відповідь повернуто')); };
  const auto = s => {
    const ans = S[s] ? S[s].answers : {}, key = d.keys[s] || {};
    return h('section.card', h('div.part-head', h('h2', NAMES[s]), h('p', h('b', pts(live[s].points)), ' / 25')), h('p', T('Правильно ') + live[s].correct + T(' з ') + live[s].total + T(', перевірено автоматично')),
      h('ol.marks', allQuestions(d.content.sections[s]).sort((a, b) => a.n - b.n).map(q => { const ok = ans[q.n] && ans[q.n] === key[q.n]; return h('li' + (ok ? '.ok' : '.no'), h('b', String(q.n)), h('span', ans[q.n] || T('немає')), h('span', ok ? T('так') : T('ключ ') + (key[q.n] || '?'))); })), reset(s), earlier(s));
  };
  const manual = (s, body) => {
    const sum = h('b');
    const upd = () => { const v = [1, 2, 3, 4].map(i => grade[s]['c' + i]); sum.textContent = v.every(x => x !== undefined) ? pts(+(v.reduce((a, b) => a + b, 0) / 12 * 25).toFixed(2)) : '–'; };
    upd();
    comments[s] = h('textarea', { rows: 4, maxlength: 5000, value: g[s + '_comment'], oninput: touch });
    return h('section.card', h('div.part-head', h('h2', NAMES[s]), h('p', sum, ' / 25')), h('div.grading', h('div.answer', body), h('div.marksheet', h('div.criteria', CRITERIA[s].map((c, i) => h('fieldset.q.row', h('legend', c), h('div', [0, 1, 2, 3].map(v => h('label.pick', h('input', { type: 'radio', name: s + i, checked: grade[s]['c' + (i + 1)] === v, onchange: () => { grade[s]['c' + (i + 1)] = v; upd(); touch(); } }), h('b', String(v)))))))),
      h('p.soft', T('2 відповідає рівню B2, 3 вище за нього, 0 і 1 нижче.')), h('label.write', T('Коментар для учня'), comments[s]))), reset(s), earlier(s));
  };
  const letter = S.escrita && S.escrita.answers.text, letters = S.escrita && S.escrita.answers.texts;
  const voices = a => a.recordings || (a.recording ? [{ path: a.recording, seconds: a.seconds }] : []), spoken = S.oral ? voices(S.oral.answers) : [];
  const listen = ({ path, seconds, title }) => {
    const slot = h('div');
    slot.append(T('Завантажую запис…'));
    sb.storage.from('recordings').download(path).then(async ({ data, error }) => {
      if (error) return slot.replaceChildren(T('Запис не завантажився. Оновіть сторінку.'));
      const a = await playback(data, URL.createObjectURL(data));
      slot.replaceChildren(a, h('p.soft', T('Тривалість: ') + clock(seconds || 0)));
    });
    return [title && h('h3', title), slot];
  };
  // Попередні спроби: вміст малюємо, коли їх відкрили, щоб не завантажувати записи даремно.
  const earlier = s => { const all = (d.past || []).filter(x => x.section === s); return all.length > 0 && h('div.tries', h('h3', T('Попередні спроби')), all.map((x, i) => {
    const a = x.answers || {}, k = x.keys || {}, score = x.score || {}, body = h('div');
    const fill = () => body.append(...[
      s === 'oral' ? (voices(a).length ? voices(a).map(listen) : h('p.soft', T('Запису немає.'))) : s === 'escrita' ? (a.text ? h('p.pre', { lang: 'es' }, a.text) : h('p.soft', T('Тексту немає.')))
        : h('ol.marks', Object.keys(k).sort((p, q) => p - q).map(n => { const ok = a[n] === k[n]; return h('li' + (ok ? '.ok' : '.no'), h('b', n), h('span', a[n] || T('немає')), h('span', ok ? T('так') : T('ключ ') + k[n])); })),
      score.rubric && Object.keys(score.rubric).length > 0 && h('ul.rubric', CRITERIA[s].map((c, j) => h('li', h('span', c), h('b', (score.rubric['c' + (j + 1)] ?? '–') + ' / 3')))),
      x.comment && h('blockquote.hand', x.comment), h('p.soft', x.shown ? T('Учень бачить цю спробу у своїх завданнях.') : T('Учень цієї спроби не бачить: її результат не показували.'))].flat(3).filter(Boolean));
    return h('details', { ontoggle: ev => { if (ev.target.open && !body.firstChild) fill(); } }, h('summary', T('Спроба ') + (i + 1) + (x.finished_at ? ', ' + day(x.finished_at) : ''), ' ', h('b', pts(score.points)), ' / 25'), body);
  })); };
  const has = s => !!d.content.sections[s], byHand = ['escrita', 'oral'].filter(has), said = s => comments[s] ? comments[s].value : '';
  const sums = h('dl.points.big'), drawSums = x => sums.replaceChildren(...[SECTIONS.filter(s => d.content.sections[s]).map(s => h('div', h('dt', NAMES[s]), h('dd', pts(x[s].points), h('small', ' / 25')))), x.total !== null && h('div', h('dt', T('Разом')), h('dd', pts(x.total), h('small', ' / ' + x.max)))].flat().filter(Boolean));
  drawSums(live);
  const save = async () => { const fresh = await rpc('t_save_grade', { p_attempt: id, p_escrita: grade.escrita, p_oral: grade.oral, p_escrita_comment: said('escrita'), p_oral_comment: said('oral') }); unsaved = false; drawSums(fresh); note.textContent = d.status === 'published' ? T('Збережено. Учень уже бачить нову оцінку, нового листа не буде.') : T('Збережено. Учень побачить оцінку, коли ви її покажете.'); };
  const full = () => byHand.every(s => Object.keys(grade[s]).length === 4);
  show(nav('list'), back(T('Усі роботи'), list), h('div.part-head', h('div', h('h1', d.name || d.email), h('p.soft', d.email)), h('span.state.' + d.status, STATUS[d.status])),
    sums,
    (d.undo || []).map(s => h('div.notice', h('p', h('b', NAMES[s] + ': '), T('частину відкрито ще раз. Доки учень не почав, стару відповідь можна зробити чинною.')), act(T('Повернути стару відповідь'), () => restore(s), '.ghost'))),
    d.status === 'in_progress' && h('div.notice', h('p', T('Учень ще не закінчив. Якщо він уже не продовжуватиме, закрийте роботу, і її можна буде оцінити.')), danger(T('Закрити роботу'), T('Непройдені частини отримають 0 за автоматичні питання. Закрити?'), async () => { if (unsaved) await save(); await rpc('t_close_attempt', { p_attempt: id }); await work(id); })),
    has('escrita') && manual('escrita', letter ? [h('p.soft', T('Слів: ') + (letters ? Object.values(letters).map(words).join(T(' і ')) : words(letter)) + T(', потрібно ') + d.content.sections.escrita.words.join('–')), h('p.pre', { lang: 'es' }, letter)] : h('p.notice', T('Тексту немає.'))),
    has('oral') && manual('oral', [spoken.length ? spoken.map(listen) : h('p.notice', T('Запису немає.')), !d.content.kind && h('p.soft', T('Тут лише монолог. Розмову на 3 хвилини проведіть наживо й урахуйте в оцінці.'))]),
    has('lectura') && auto('lectura'), has('auditiva') && auto('auditiva'),
    h('div.savebar', note, byHand.length > 0 && act(T('Зберегти оцінку'), save, '.ghost'),
      d.status === 'submitted' && act(byHand.length ? T('Зберегти й показати учневі') : T('Показати учневі'), async () => {
        if (!full()) { note.textContent = T('Поставте всі критерії за письмо й говоріння.'); return; }
        await save(); await list(await publish([id]));
      }),
      d.status === 'published' && act(T('Сховати результат від учня'), async () => { if (unsaved) await save(); await rpc('t_publish', { p_attempts: [id], p_on: false }); await work(id); }, '.ghost')));
  window.scrollTo(0, 0);
}

// ---------- матеріали ----------
// Три види: повний тест DELE (kind немає), завдання з конструктора (task), матеріал без питань (material).
const KINDS = { full: T('Повний тест DELE B2'), task: T('Завдання'), material: T('Матеріал') };
const kindOf = c => c.kind || 'full';
const partsOf = c => SECTIONS.filter(s => c.sections && c.sections[s]);
// Усі тексти блоку як пари «об'єкт, ключ»: так ми рахуємо порожні й очищаємо їх для нового тесту.
// opt позначає блок конструктора, де заголовок необов'язковий.
function textSlots(b) {
  const at = (o, ...keys) => keys.filter(k => typeof o[k] === 'string').map(k => [o, k]);
  const options = o => o.map(x => [x, 1]);
  const title = b.opt ? [] : at(b, 'title');
  switch (b.t) {
    case 'text': return title;
    case 'list': return [...title, ...options(b.items)];
    case 'choice': return b.items.flatMap(q => [...at(q, 'h', 'q'), ...options(q.o)]);
    case 'bars': return b.items.flatMap(x => at(x, 'l', 'v'));
    case 'grid': return [...(b.opt ? [] : at(b, 'example')), ...b.items.flatMap(q => at(q, 'q')), ...(named(b) ? options(b.o) : [])];
    case 'gaps': return [...title, ...(b.items || []).flatMap(q => options(q.o || []))];
    default: return [];
  }
}
// У завданні з фрагментами варіанти лише літери, підписів немає.
const named = b => !b.from && (b.opt || b.o.length < 5);
const isEmpty = b => (b.t === 'image' ? !b.path : b.t === 'bullets' ? !b.items.join('').trim() : b.p && !b.p.join('').replace(/\[\[\d+\]\]/g, '').trim());
// Блоки завдання разом із тими, що лежать у варіантах на вибір.
const allBlocks = t => t.blocks.flatMap(b => b.t === 'options' ? b.items.flatMap(o => o.blocks) : [b]);
// Чого бракує в частині: порожні тексти, відповіді, аудіо.
function lacks(m, s, part) {
  const sec = part ? { ...m.content.sections[s], tasks: [part] } : m.content.sections[s], blocks = sec.tasks.flatMap(allBlocks), out = [];
  const names = sec.tasks.filter(t => !t.title.trim()).length;
  const texts = blocks.flatMap(textSlots).filter(([o, k]) => !o[k].trim()).length + blocks.filter(isEmpty).length + names;
  const keys = sec.total ? allQuestions(sec).filter(q => !m.keys[s][q.n]).length : 0;
  const audio = sec.tasks.filter(t => t.track && m.noAudio.has(t.track)).length;
  const lost = blocks.filter(b => b.t === 'gaps').flatMap(b => (b.items || []).filter(q => !b.p.join().includes('[[' + q.n + ']]'))).length;
  if (!blocks.length) out.push(T('вмісту'));
  if (lost) out.push(T('пропусків у тексті: ') + lost);
  if (texts) out.push(T('порожніх полів: ') + texts);
  if (keys) out.push(T('відповідей: ') + keys);
  if (audio) out.push(T('аудіо: ') + audio);
  return out;
}
const allLacks = m => {
  if (m.kind === 'material') {
    const n = m.content.blocks.filter(b => b.t === 'text' ? isEmpty(b) : b.t === 'link' ? !isLink(b.url) : !b.path).length;
    return !m.content.blocks.length ? T('вмісту') : n ? T('незаповнених блоків: ') + n : '';
  }
  return partsOf(m.content).length ? partsOf(m.content).map(s => [s, lacks(m, s)]).filter(([, l]) => l.length).map(([s, l]) => NAMES[s] + ' (' + l.join(', ') + ')').join('; ') : T('вмісту');
};
const material = t => ({ id: t.id, title: t.title, code: t.access_code, open: t.is_open, kind: kindOf(t.content), content: structuredClone(t.content),
  keys: { lectura: { ...t.keys.lectura }, auditiva: { ...t.keys.auditiva } }, noAudio: new Set(t.missing.audio), texts: { ...t.texts } });
const STATE = (a, kind) => !a ? T('не дано') : kind === 'material' ? T('дано') : a.status !== 'in_progress' ? (a.status === 'published' ? T('результат видно учневі') : T('чекає перевірки')) : a.started ? T('проходить') : T('дано, ще не почато');

// Заготовки конструктора
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
const newQuestion = () => ({ n: 0, q: '', o: ['a', 'b', 'c'].map(x => [x, '']) });
const questions = n => Array.from({ length: n }, newQuestion);
const rows = (n, name) => Array.from({ length: n }, (_, i) => ({ n: 0, q: name ? name + ' ' + (i + 1) : '' }));
const lettered = n => LETTERS.slice(0, n).map(x => [x.toUpperCase(), '']);
const text = (title = '', p = '') => ({ t: 'text', opt: true, title, p: [p] });
const bullets = (...items) => ({ t: 'bullets', items: items.length ? items : [''] });
const bars = () => ({ t: 'bars', opt: true, title: '', items: [{ l: '', v: '' }, { l: '', v: '' }, { l: '', v: '' }] });
const image = () => ({ t: 'image', name: '', path: '' });
const newOption = (letter, blocks = [text()]) => ({ title: 'Opción ' + letter.toUpperCase(), blocks });
const choose = (...lists) => ({ t: 'options', items: lists.map((x, i) => newOption(LETTERS[i], x)) });
// Список із літерами й питання до нього: літери беруться зі списку, на який вказує from.
const fragments = (n, extra) => { const id = uid(); return [{ t: 'list', opt: true, id, title: 'Fragmentos', items: lettered(n) }, { t: 'gaps', opt: true, from: id, title: '', p: [''], items: [], o: [], ...extra }]; };
const voices = (n, people) => { const id = uid(); return [{ t: 'list', opt: true, id, title: 'Enunciados', items: lettered(n) }, { t: 'grid', opt: true, from: id, example: '', o: [], items: rows(people, 'Persona') }]; };
const BLOCKS = {
  text: [T('Текст'), () => text()],
  choice: [T('Питання з варіантами'), () => ({ t: 'choice', items: questions(1) })],
  grid: [T('Відповідності'), () => ({ t: 'grid', opt: true, example: '', o: lettered(2), items: rows(1) })],
  gaps: [T('Текст із пропусками'), () => ({ t: 'gaps', opt: true, title: '', p: [''], items: [] })],
  frag: [T('Текст і фрагменти'), () => fragments(4)],
  voices: [T('Особи й висловлювання'), () => voices(5, 3)],
  bullets: [T('Список пунктів'), () => bullets()],
  image: [T('Зображення'), image],
  bars: [T('Дані опитування'), bars],
  options: [T('Варіанти на вибір'), () => choose([text()], [text()])]
};
const PLAIN = ['text', 'bullets', 'image', 'bars'];
// Завдання DELE B2 за специфікацією Instituto Cervantes: вид, кількість питань, час. Тексти інструкцій наші.
// min це хвилини, які завдання додає до часу частини; prep, record це секунди говоріння.
const TAREAS = {
  lectura: [
    { name: 'Tarea 1', about: T('Текст і 6 питань a / b / c'), min: 15, make: () => ({ intro: 'Lea el texto y conteste a las preguntas. Seleccione la respuesta correcta (a / b / c).', blocks: [text(), { t: 'choice', items: questions(6) }] }) },
    { name: 'Tarea 2', about: T('4 тексти різних людей і 10 питань, хто це каже'), min: 20, make: () => ({ intro: 'Lea los cuatro textos y relacione cada pregunta con la persona que corresponde (A / B / C / D).', blocks: [...['A', 'B', 'C', 'D'].map(x => text('Texto ' + x)), { t: 'grid', opt: true, example: '', o: ['A', 'B', 'C', 'D'].map(x => [x, 'Texto ' + x]), items: rows(10) }] }) },
    { name: 'Tarea 3', about: T('Текст із 6 пропусками і 8 фрагментів, 2 зайві'), min: 15, make: () => ({ intro: 'Lea el texto, del que se han extraído seis fragmentos. Decida en qué lugar hay que colocar cada uno. Hay dos fragmentos que no tiene que elegir.', blocks: fragments(8) }) },
    { name: 'Tarea 4', about: T('Граматика: текст із 14 пропусками a / b / c'), min: 20, make: () => ({ intro: 'Lea el texto y complete los huecos con la opción correcta (a / b / c).', blocks: [BLOCKS.gaps[1]()] }) }],
  auditiva: [
    { name: 'Tarea 1', about: T('6 коротких розмов і 6 питань a / b / c'), min: 8, make: () => ({ track: uid(), intro: 'Va a escuchar seis conversaciones breves. Cada una se repite dos veces. Seleccione la respuesta correcta (a / b / c).', blocks: [{ t: 'choice', items: questions(6).map((q, i) => ({ ...q, h: 'Conversación ' + (i + 1) })) }] }) },
    { name: 'Tarea 2', about: T('Розмова двох людей: хто це каже, він, вона чи ніхто'), min: 7, make: () => ({ track: uid(), intro: 'Va a escuchar una conversación entre dos personas dos veces. Indique si los enunciados se refieren al hombre (A), a la mujer (B) o a ninguno de los dos (C).', blocks: [{ t: 'grid', opt: true, example: '', o: [['A', 'Hombre'], ['B', 'Mujer'], ['C', 'Ninguno de los dos']], items: rows(6) }] }) },
    { name: 'Tarea 3', about: T('Інтерв’ю і 6 питань a / b / c'), min: 9, make: () => ({ track: uid(), intro: 'Va a escuchar una entrevista dos veces. Conteste a las preguntas. Seleccione la respuesta correcta (a / b / c).', blocks: [{ t: 'choice', items: questions(6) }] }) },
    { name: 'Tarea 4', about: T('6 людей і 10 висловлювань: підібрати одне до кожного'), min: 7, make: () => ({ track: uid(), intro: 'Va a escuchar a seis personas dos veces. Seleccione el enunciado que corresponde a cada persona. Hay diez enunciados, incluido el ejemplo. Seleccione solamente seis.', blocks: voices(10, 6) }) },
    { name: 'Tarea 5', about: T('Монолог або лекція і 6 питань a / b / c'), min: 9, make: () => ({ track: uid(), intro: 'Va a escuchar a una persona que habla sobre un tema dos veces. Conteste a las preguntas. Seleccione la respuesta correcta (a / b / c).', blocks: [{ t: 'choice', items: questions(6) }] }) }],
  escrita: [
    { name: 'Tarea 1', about: T('Лист за почутим записом, 150–180 слів'), min: 40, make: () => ({ track: uid(), intro: 'Va a escuchar una noticia dos veces. Tome notas y después escriba una carta o un correo electrónico.', blocks: [text(), bullets('saludar y presentarse;', 'explicar el motivo de su escrito;', 'resumir la información que ha escuchado;', 'expresar su opinión y proponer una solución.'), { t: 'letter' }] }) },
    { name: 'Tarea 2', about: T('Стаття на вибір: за даними опитування або за текстом, 150–180 слів'), min: 40, make: () => ({ intro: 'Elija solo una de las dos opciones y escriba el texto.', blocks: [
      choose([text(), bars(), bullets('presentar el tema;', 'comentar los datos más importantes y compararlos;', 'expresar su opinión sobre los datos;', 'elaborar una conclusión.')],
        [text(), bullets('presentar el tema;', 'resumir la información principal del texto;', 'expresar su opinión con argumentos;', 'elaborar una conclusión.')]), { t: 'letter' }] }) }],
  oral: [
    { name: 'Tarea 1', about: T('Проблема і пропозиції: за і проти'), min: 16, prep: 600, record: 240, make: () => ({ intro: 'Elija una de las dos opciones. Hable de las ventajas y los inconvenientes de las propuestas, al menos de cuatro, y después conteste a las preguntas.', blocks: [choose(...[0, 1].map(() => [text('Situación'), bullets(), text('Preguntas para la conversación'), bullets()]))] }) },
    { name: 'Tarea 2', about: T('Опис ситуації за фотографією'), min: 15, prep: 600, record: 180, make: () => ({ intro: 'Elija una de las dos fotografías. Imagine la situación, descríbala y después conteste a las preguntas.', blocks: [choose(...[0, 1].map(() => [text(), image(), bullets('¿Dónde están estas personas y qué relación hay entre ellas?', '¿Qué cree que está pasando?', '¿Cómo cree que se sienten?', '¿Cómo cree que va a terminar la situación?')]))] }) },
    { name: 'Tarea 3', about: T('Думка про дані опитування, без підготовки'), min: 5, prep: 0, record: 180, cold: true, make: () => ({ intro: 'Elija una de las dos encuestas. Compare los datos con su opinión y conteste a las preguntas. Esta tarea no se prepara.', blocks: [choose(...[0, 1].map(() => [text(), bars(), bullets('¿Qué dato le sorprende más? ¿Por qué?', '¿Coinciden los datos con su experiencia?', '¿Cree que en su país el resultado sería parecido?')]))] }) }]
};
const EMPTY = { name: T('Порожнє завдання'), about: T('Складете самі з тексту, питань, фото') };
const BLANK = {
  lectura: { ...EMPTY, min: 20, make: () => ({ intro: '', blocks: [] }) },
  auditiva: { ...EMPTY, min: 20, make: () => ({ track: uid(), intro: '', blocks: [] }) },
  escrita: { ...EMPTY, min: 30, make: () => ({ intro: '', blocks: [text(), { t: 'letter' }] }) },
  oral: { ...EMPTY, min: 10, prep: 300, record: 180, make: () => ({ intro: '', blocks: [text()] }) }
};
// Додає завдання в частину, за потреби створює її. Повертає нові аудіодоріжки.
function addTask(content, s, kind) {
  const sec = content.sections[s] = content.sections[s] || { minutes: 0, ...(s === 'escrita' ? { words: [150, 180] } : s === 'oral' ? { prep: 0 } : { total: 0 }), tasks: [] };
  const t = { title: s === 'oral' && kind.name !== EMPTY.name ? kind.name : s === 'oral' ? '' : 'Tarea', min: kind.min, ...kind.make() };
  if (s === 'oral') {
    // Давня частина мала один запис на всіх: тепер у кожного завдання свій.
    if (sec.record !== undefined) { sec.tasks.forEach(x => { x.record = sec.record; }); delete sec.record; }
    Object.assign(t, { prep: kind.prep, record: kind.record }, kind.cold && { cold: true });
    sec.prep += kind.prep;
  }
  sec.minutes = Math.min(180, sec.minutes + kind.min);
  sec.tasks.push(t);
  return t.track ? [t.track] : [];
}
const listTracks = c => {
  const secs = partsOf(c).map(s => c.sections[s]);
  secs.forEach(x => { const tr = x.tasks.filter(t => t.track).map(t => t.track); if (tr.length) x.tracks = tr; else delete x.tracks; });
  c.tracks = secs.flatMap(x => x.tracks || []);
  return c;
};
// Номери питань ідуть підряд, ключі й позначки пропусків переїжджають разом із ними.
function renumberSection(content, s, old = {}) {
  const sec = content.sections[s];
  if (s !== 'oral') sec.tasks.forEach((t, i) => { t.title = sec.tasks.length > 1 ? 'Tarea ' + (i + 1) : 'Tarea'; });
  if (sec.total === undefined) return {};
  // Літери фрагментів і висловлювань спільні для списку й питань до нього.
  sec.tasks.forEach(t => t.blocks.filter(b => b.from).forEach(b => { b.o = t.blocks.find(x => x.id === b.from).items.map(([k]) => [k, b.t === 'gaps' ? k : '']); }));
  const keys = {}; let n = 0;
  sec.tasks.flatMap(t => t.blocks).filter(b => b.items && ['choice', 'grid', 'gaps'].includes(b.t)).forEach(b => {
    if (b.t === 'gaps') { const text = b.p.join('\n'), at = q => (text.indexOf('[[' + q.n + ']]') + 1) || 1e9; b.items.sort((x, y) => at(x) - at(y)); }
    const moved = {};
    b.items.forEach(q => { const was = q.n; q.n = ++n; if (was) moved[was] = n; if (was && old[was]) keys[n] = old[was]; });
    if (b.t === 'gaps') b.p = b.p.map(p => p.replace(/\[\[(\d+)\]\]/g, (x, k) => moved[k] ? '[[' + moved[k] + ']]' : ''));
  });
  sec.total = n;
  return keys;
}
const fullExam = () => {
  const c = { kind: 'task', tracks: [], sections: {} };
  SECTIONS.forEach(s => { TAREAS[s].forEach(k => addTask(c, s, k)); renumberSection(c, s); });
  return listTracks(c);
};

const lacking = new Map(); // що відомо про готовність матеріалів з минулого разу
async function tests() {
  trail.step('tests');
  const late = enter('tests');
  let rows;
  try { [me, rows] = await Promise.all([rpc('t_me'), rpc('t_library')]); } catch (e) { return late() ? null : show(nav('tests'), h('p.notice', oops(e))); }
  if (late()) return;
  const cells = new Map(), seenNow = new Set();
  const stamps = new Map(rows.map(t => [t.id, t.stamp])), known = t => lacking.has(t.id) && lacking.get(t.id).stamp === stamps.get(t.id);
  const fill = t => { const c = cells.get(t.id), lack = known(t) ? lacking.get(t.id).lack : undefined; if (c && lack !== undefined) c.replaceChildren(h('span', h('span.state' + (lack ? '' : '.published'), lack ? T('не готово') : T('готово'))), ...(lack ? [h('small', T('Бракує: ') + lack)] : [])); };
  // Чи все заповнено, видно лише з повного вмісту: беремо його для рядків на екрані.
  const check = async some => {
    some.forEach(fill);
    const ids = some.filter(t => !known(t) && !seenNow.has(t.id)).map(t => t.id); if (!ids.length) return;
    ids.forEach(x => seenNow.add(x));
    try { (await rpc('t_tests', { p_ids: ids })).forEach(t => { lacking.set(t.id, { stamp: stamps.get(t.id), lack: allLacks(material(t)) }); fill(t); }); } catch (e) { /* список працює й без цієї позначки */ }
  };
  const row = t => { const cell = h('div.what', h('small', T('Завантажую…'))); cells.set(t.id, cell); return h('article.item.stuff', h('div.whom', t.is_hidden ? h('b', t.title) : h('button.name', { type: 'button', onclick: () => edit(t.id) }, t.title), h('small', KINDS[t.kind] + (t.author ? ', ' + t.author : ''))), cell,
    h('div.what', h('span', t.given ? T('Дано людям: ') + t.given : T('Нікому не дано')), t.is_open && h('small', T('відкрито за кодом'))),
    t.is_hidden ? h('div.does', act(T('Повернути'), async () => { await rpc('t_hide_test', { p_test: t.id, p_on: false }); await tests(); toast(T('Повернуто: ') + t.title); }, '.ghost'))
      : h('div.does', h('button.btn.small.ghost', { type: 'button', onclick: () => edit(t.id) }, T('Редагувати')), h('button.btn.small.ghost', { type: 'button', onclick: () => edit(t.id, 'who') }, T('Дати учням')),
        danger(T('Копія'), T('Створити копію з тими самими текстами й відповідями?'), () => copy(t.id)),
        danger(T('Прибрати'), T('Зникне зі списку разом із роботами. Повернути можна будь-коли.'), async () => { await rpc('t_hide_test', { p_test: t.id, p_on: true }); await tests(); toast(T('Прибрано: ') + t.title); }))); };
  const is = (...k) => t => !t.is_hidden && k.includes(t.kind);
  show(nav('tests'), h('div.part-head', h('h1', T('Матеріали')), h('button.btn.small', { type: 'button', onclick: create }, T('Додати матеріал'))),
    roomNotice(), me.is_admin && h('p.soft.room', T('Файли займають ') + size(me.used) + T(' з ') + size(me.limit) + '. ', h('button.linkbtn', { type: 'button', onclick: storage }, T('Сховище'))),
    rows.length > 0 && listing('tests', rows, { row, hint: T('Знайти за назвою чи автором'), find: t => t.title + ' ' + (t.author || ''), onDraw: (some, seen) => check(seen),
      tabs: [['all', T('Усі'), is('full', 'task', 'material')], ['task', T('Завдання й тести'), is('full', 'task')], ['material', T('Файли й тексти'), is('material')], ['gone', T('Прибрані'), t => t.is_hidden]],
      filters: [{ key: 'who', label: T('Автор'), list: [...new Set(rows.map(t => t.author).filter(Boolean))].sort().map(x => [x, x]), is: (t, v) => t.author === v }] }),
    !rows.length && h('div.empty', h('h2', T('Матеріалів ще немає')), h('p', T('Натисніть «Додати матеріал» і виберіть завдання DELE B2, повний тест або свої файли.'))));
}
// Копія має власні файли: інакше заміна запису в копії змінила б оригінал.
async function copy(from) {
  const [t] = await rpc('t_tests', { p_ids: [from] });
  const content = structuredClone(t.content), title = (t.title + T(' (копія)')).slice(0, 120), id = await rpc('t_create_test', { p_title: title, p_content: content });
  const move = async (bucket, src, to) => { const x = await sb.storage.from(bucket).download(src); if (x.error) throw x.error; const bad = await store(bucket, to, x.data); if (bad) throw Object.assign(new Error('store'), { say: bad }); };
  const files = (content.blocks || partsOf(content).flatMap(s => content.sections[s].tasks.flatMap(allBlocks))).filter(b => b.path), absent = new Set(t.missing.audio);
  try {
    for (const track of content.tracks || []) if (!absent.has(track)) await move('audio', t.id + '/' + track, id + '/' + track);
    for (const b of files) { const to = id + '/' + uid(); await move('files', b.path, to); b.path = to; }
    await rpc('t_save_material', { p_test: id, p_title: title, p_code: null, p_content: content, p_keys: t.keys, p_texts: t.texts || {} });
  } catch (e) { await rpc('t_hide_test', { p_test: id, p_on: true }); throw e; }
  await edit(id); toast(T('Копію створено. Змініть назву й вміст.'));
}

// ---------- новий матеріал ----------
const TITLES = { lectura: 'Comprensión de lectura', auditiva: 'Comprensión auditiva', escrita: 'Expresión escrita', oral: 'Expresión oral' };
const TYPES = '.pdf,.doc,.docx,.ppt,.pptx,image/*,audio/*,video/mp4';
// Спершу вибираємо, що додати, і лише кнопка «Створити» щось записує.
function create() {
  trail.step('create');
  let pick = null, own = false; const files = [], err = h('p.err', { role: 'alert' });
  const title = h('input.edit', { type: 'text', maxlength: 120, autocomplete: 'off', 'aria-label': T('Назва, яку побачить учень'), placeholder: T('Назва, яку побачить учень'), oninput: () => { own = true; unsaved = true; ready(); } });
  const note = h('span.unsaved'), go = act(T('Створити'), make), button = go.querySelector('button'), chosen = h('ul.files');
  const options = [];
  // Текст і посилання вписують одразу тут, а не після створення.
  const url = h('input.edit', { type: 'url', placeholder: 'https://', maxlength: 500, oninput: () => { unsaved = true; } }), words0 = h('textarea.edit', { rows: 5, maxlength: 20000, oninput: () => { unsaved = true; } });
  const inside = h('div.inside', { hidden: true }, h('label.write', T('Посилання, якщо потрібне'), url), h('label.write', T('Текст, якщо потрібний'), words0));
  const typed = () => { const link = url.value.trim(), body = words0.value.trim();
    return [...(body ? [{ ...text(), p: body.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean) }] : []), ...(link ? [{ t: 'link', title: '', url: link }] : [])]; };
  const option = (cls, name, about, x) => { const b = h('button.model' + cls, { type: 'button', 'aria-pressed': 'false', onclick: () => choose(x, b) }, h('b', name), h('small', about)); options.push(b); return b; };
  function ready() { button.disabled = !pick || !title.value.trim() || pick.files && !files.length; note.textContent = pick ? '' : T('Виберіть, що додати.'); }
  function choose(x, b) {
    pick = x; inside.hidden = !x.text; unsaved = true; options.forEach(o => o.setAttribute('aria-pressed', o === b));
    if (!own) title.value = x.title || files.length && files[0].name.replace(/\.[^.]+$/, '') || '';
    // Файли живуть разом із текстом чи посиланням, але не з завданням DELE: про це кажемо, а не губимо їх мовчки.
    err.textContent = '';
    if (!x.files && !x.text && files.length) { err.textContent = T('Файли не додаються до завдання DELE, тому їх прибрано: ') + files.map(f => f.name).join(', ') + T('. Створіть для них окремий матеріал.'); files.length = 0; drawFiles(); }
    ready();
  }
  const drawFiles = () => { chosen.replaceChildren(...files.map(f => h('li', h('span.whom', h('b', f.name), h('small', size(f.size))), h('button.linkbtn', { type: 'button', onclick: () => { files.splice(files.indexOf(f), 1); drawFiles(); ready(); } }, T('Прибрати')))),
    ...(files.some(f => /^audio/.test(f.type)) ? [h('li.soft', T('Аудіо тут лише для прослуховування. Щоб додати до нього питання, виберіть нижче завдання в розділі «Аудіювання».'))] : [])); };
  const take = list => {
    const big = [...list].filter(f => f.size > MOST); err.textContent = big.length ? T('Понад 50 МБ, тому не додано: ') + big.map(f => f.name + ' (' + size(f.size) + ')').join(', ') : '';
    files.push(...[...list].filter(f => !big.includes(f))); if (!files.length) return;
    drawFiles();
    if (pick && pick.text) { if (!own) title.value = files[0].name.replace(/\.[^.]+$/, ''); unsaved = true; ready(); } else { const said = err.textContent; choose({ files: true, title: files[0].name.replace(/\.[^.]+$/, '') }); err.textContent = said; }
  };
  async function make() {
    err.textContent = '';
    const name = title.value.trim();
    if (pick.text && url.value.trim() && !isLink(url.value.trim())) { err.textContent = T('Адреса має починатися з https://'); url.focus(); return; }
    if (!pick.files && !pick.text && !files.length) { const c = pick.content(); const id = await rpc('t_create_test', { p_title: name, p_content: c }); unsaved = false; await edit(id); return toast(T('Створено. Заповніть і натисніть «Зберегти».')); }
    const need = files.reduce((n, f) => n + f.size, 0), free = await freeSpace();
    if (need > free) { err.textContent = noRoom(need, free); return; }
    const id = await rpc('t_create_test', { p_title: name, p_content: { kind: 'material', blocks: [] } }), blocks = pick.text ? typed() : [], bad = [];
    for (const [i, f] of files.entries()) {
      note.textContent = T('Завантажую ') + (i + 1) + T(' з ') + files.length + '…';
      const path = id + '/' + uid(), why = await store('files', path, f);
      why ? bad.push(f.name + ' (' + why + ')') : blocks.push({ t: 'file', name: f.name, path });
    }
    const bare = !blocks.length; if (bare) blocks.push(text());
    await rpc('t_save_material', { p_test: id, p_title: name, p_code: null, p_content: { kind: 'material', blocks }, p_keys: { lectura: {}, auditiva: {} } });
    unsaved = false; await edit(id, bad.length || bare ? undefined : 'who');
    toast(bad.length ? T('Не завантажилось: ') + bad.join(', ') : bare ? T('Створено. Заповніть і натисніть «Зберегти».') : T('Створено. Тепер виберіть, кому це дати.'));
  }
  const task = (s, k) => ({ title: k.name === EMPTY.name ? TITLES[s] : TITLES[s] + ', ' + k.name, content: () => { const c = { kind: 'task', tracks: [], sections: {} }; addTask(c, s, k); renumberSection(c, s); return listTracks(c); } });
  const drop = h('label.drop', h('span', h('b', T('Перетягніть файли сюди або натисніть, щоб вибрати')), h('small', T('Можна кілька одразу: PDF, Word, PowerPoint, зображення, аудіо чи MP4. До 50 МБ кожен.'))), h('input.sr', { type: 'file', multiple: true, accept: TYPES, onchange: ev => { take(ev.target.files); ev.target.value = ''; } }));
  drop.ondragover = ev => { ev.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = ev => { ev.preventDefault(); drop.classList.remove('over'); take(ev.dataTransfer.files); };
  show(nav('tests'), back(T('Усі матеріали'), tests), h('h1', T('Новий матеріал')),
    h('section.card', h('h2', T('Файли й тексти')), drop, chosen,
      h('div.models', option('', T('Текст або посилання'), T('Стаття, правило, відео з YouTube. Без питань і балів. Можна разом із файлами.'), { text: true, title: '' })), inside),
    h('section.card', h('h2', T('Завдання DELE B2')), h('p.soft', T('Інструкція іспанською, кількість питань і час уже стоять. Інші завдання можна додати пізніше.')),
      h('div.columns', SECTIONS.map(s => h('div.column', h('h3', NAMES[s]), [...TAREAS[s], BLANK[s]].map(k => option('', k.name, k.about, task(s, k))))))),
    h('section.card', h('h2', KINDS.full), h('div.models', option('', T('Усі 14 завдань'), T('Чотири частини з інструкціями й часом, як на екзамені. Лишається вписати тексти, питання й додати аудіо.'), { title: 'Examen DELE B2', content: fullExam }))),
    err, h('div.savebar', title, note, go));
  ready(); window.scrollTo(0, 0);
}

// Питання, вставлені текстом: «1. Питання», далі «a) варіант». Правильний позначено зірочкою або рядком «1a 2c».
function parseQuestions(raw) {
  const out = []; let q = null;
  const key = /^[^\d]*((?:\d+\s*[-–.:)]?\s*[a-f](?![a-zà-ÿ])[\s,;.]*)+)$/i;
  raw.replace(/\u00a0/g, ' ').split('\n').flatMap(l => /^\s*\*?\s*\(?a[.)]/i.test(l) ? l.split(/\s+(?=\*?\s*\(?[b-f][.)]\s)/i) : [l]).map(l => l.trim()).filter(Boolean).forEach(l => {
    const k = l.match(key);
    if (k && out.length) { for (const [, n, v] of k[1].matchAll(/(\d+)\s*[-–.:)]?\s*([a-f])/gi)) { const x = out.find(y => y.n === +n); if (x) x.key = v.toLowerCase(); } return; }
    const o = l.match(/^(\*?)\s*\(?([a-f])[.)]\s*(.*?)\s*(\*?)$/i);
    if (o && q) { const v = LETTERS[q.o.length]; q.o.push([v, o[3]]); if (o[1] || o[4]) q.key = v; return; }
    const n = l.match(/^(\d+)\s*[.)]\s*(.+)$/);
    if (n) { out.push(q = { n: +n[1], q: n[2], o: [] }); return; }
    if (q && q.o.length) q.o[q.o.length - 1][1] += ' ' + l; else if (q) q.q += ' ' + l;
  });
  return out.filter(x => x.o.length > 1 && x.o.length < 7);
}

// Один матеріал: його вміст таким, як його бачить учень, і кому його дано.
async function edit(id, part) {
  trail.step('edit', id, part);
  const late = enter('tests');
  let row, people, groups, had;
  const audience = () => Promise.all([rpc('t_students'), rpc('t_groups'), rpc('t_given', { p_test: id })]).then(([p, g, a]) => { people = p; groups = inOrder(g); had = new Map(a.map(x => [x.user, x])); });
  try { [[row]] = await Promise.all([rpc('t_tests', { p_ids: [id] }), audience()]); }
  catch (e) { return late() ? null : show(nav('tests'), h('p.notice', oops(e))); }
  if (late()) return;
  const m = material(row), gaps = new Map();
  const started = row.started; // рахуємо всіх, а не лише учнів своїх груп
  const free = m.kind === 'task' && !started; // будову можна міняти, поки ніхто не почав
  const note = h('p.unsaved', { role: 'status' });
  const tabs = h('div.tabs.parts', { role: 'group', 'aria-label': T('Розділи') }), stage = h('div.pane');
  const warn = h('p.notice');
  const at = {}; // яке завдання відкрите в кожній частині
  let heads = {}, marks = {}, now = part === 'who' ? 'who' : null;
  const refresh = () => {
    partsOf(m.content).forEach(s => {
      const l = lacks(m, s);
      if (marks[s]) marks[s].textContent = l.length ? T('бракує') : T('готово');
      m.content.sections[s].tasks.forEach((t, i) => { const b = marks[s + i]; if (b) { const x = lacks(m, s, t); b.classList.toggle('lack', x.length > 0); b.title = x.length ? T('Бракує: ') + x.join(', ') : ''; } });
      if (heads[s]) heads[s].textContent = l.length ? T('Бракує: ') + l.join(', ') : T('Усе заповнено.');
    });
    if (marks.body) marks.body.textContent = allLacks(m) ? T('бракує') : T('готово');
    if (marks.who) marks.who.textContent = String(wanted.men.size);
    warn.textContent = allLacks(m) && T('Ще не все заповнено, і учень побачить це таким, як є зараз. Бракує: ') + allLacks(m) + '.';
    warn.hidden = !allLacks(m);
  };
  const touch = () => { unsaved = true; const [g, p] = moved(); note.textContent = T('Є незбережені зміни') + (g.any ? T(', групи: ') + signed(g) : '') + (p.any ? T(', люди: ') + signed(p) : ''); delete note.dataset.warned; refresh(); };

  // ----- зміни будови -----
  const renumber = s => { const keys = renumberSection(m.content, s, m.keys[s]); if (m.keys[s]) m.keys[s] = keys; };
  const change = (s, fn) => { fn(); if (m.content.sections && m.content.sections[s]) renumber(s); touch(); const y = scrollY; build(); scrollTo(0, y); };
  const add = (label, fn) => h('button.btn.small.ghost', { type: 'button', onclick: fn }, '+ ' + label);
  const drop = (label, fn) => h('button.linkbtn', { type: 'button', onclick: fn }, label);
  const cross = (label, fn) => h('button.cross', { type: 'button', 'aria-label': label, title: label, onclick: fn }, '×');
  const cut = (list, x) => list.splice(list.indexOf(x), 1);

  // ----- поля -----
  // many отримує рядки, коли вставили одразу кілька: кожен стає окремим пунктом.
  const line = (o, k, label, many) => h('input.edit', { type: 'text', 'aria-label': label, placeholder: label, lang: 'es', value: o[k] || '', oninput: ev => { o[k] = ev.target.value; touch(); },
    onpaste: many && (ev => { const x = ev.clipboardData.getData('text/plain').split('\n').map(v => v.trim()).filter(Boolean); if (x.length > 1) { ev.preventDefault(); many(x); } }) });
  // Розкладає вставлені рядки по пунктах, починаючи з i. Номери й літери на початку рядка прибираємо.
  const spread = (s, list, k, i, fresh, most) => rows => change(s, () => rows.map(x => x.replace(/^(\d+|[a-jA-J])\s*[.)]\s*/, '')).forEach((x, j) => {
    if (!list[i + j]) { if (!free || list.length >= most) return; list.push(fresh()); }
    list[i + j][k] = x;
  }));
  // Питання цілим блоком із документа.
  const importer = (s, b) => {
    const err = h('p.err', { role: 'alert' }), seen = h('span.soft');
    const area = h('textarea.edit', { rows: 9, lang: 'es', 'aria-label': T('Питання текстом'), placeholder: '1. ¿Qué dice el texto?\na) ...\n*b) ...\nc) ...' });
    area.oninput = () => { const x = parseQuestions(area.value); err.textContent = ''; seen.textContent = area.value.trim() ? T('Знайдено питань: ') + x.length + T(', з відповіддю: ') + x.filter(y => y.key).length : ''; };
    const insert = () => {
      const found = parseQuestions(area.value);
      if (!found.length) { err.textContent = T('Не бачу питань. Кожне має починатися з номера, а варіанти з літер a, b, c.'); return; }
      const blank = b.items.every(q => !q.q.trim() && q.o.every(o => !o[1].trim()));
      change(s, () => {
        if (blank) b.items.length = 0;
        found.forEach((y, i) => { const n = 9000 + i; b.items.push({ n, q: y.q, o: y.o }); if (y.o.some(o => o[0] === y.key)) m.keys[s][n] = y.key; });
      });
      toast(T('Вставлено питань: ') + found.length);
    };
    return h('details.import', h('summary', T('Вставити питання з документа')), h('p.soft', T('Скопіюйте питання з Word чи PDF. Правильний варіант позначте зірочкою або додайте в кінці рядок відповідей: 1b 2a 3c.')), area,
      h('div.act', h('button.btn.small.ghost', { type: 'button', onclick: insert }, T('Вставити')), seen), err);
  };
  const area = (value, label, put, hint) => h('label.write', label, hint && h('span.soft', hint), h('textarea.edit', { lang: 'es', rows: Math.min(18, Math.max(3, Math.ceil(value.length / 75) + (value.match(/\n/g) || []).length)), value, oninput: ev => { put(ev.target.value); touch(); } }));
  const number = (o, k, label, min, max, each = 1) => h('label.write', label, h('input', { type: 'number', min, max, value: o[k] / each, oninput: ev => { o[k] = Math.round(+ev.target.value * each); touch(); } }));
  const paragraphs = b => v => { b.p = v.split(/\n\s*\n/).map(x => x.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean); if (!b.p.length) b.p = ['']; };
  const right = (s, n, v) => h('label.right', h('input', { type: 'radio', name: s + n, checked: m.keys[s][n] === v, onchange: () => { m.keys[s][n] = v; touch(); } }), h('b', v));
  // Прибраний варіант зсуває літери, тому правильну відповідь переносимо за ним.
  const dropOption = (s, o, i, ns) => change(s, () => {
    const letters = o.map(x => x[0]); o.splice(i, 1); o.forEach((x, j) => { x[0] = letters[j]; });
    ns.forEach(n => { const at = letters.indexOf(m.keys[s][n]); if (at === i) delete m.keys[s][n]; else if (at > i) m.keys[s][n] = letters[at - 1]; });
  });
  const optionRows = (s, q) => [q.o.map((o, i) => h('div.option', right(s, q.n, o[0]), line(o, 1, T('Варіант ') + o[0]), free && q.o.length > 2 && cross(T('Прибрати варіант ') + o[0], () => dropOption(s, q.o, i, [q.n])))),
    free && q.o.length < 6 && h('div', drop(T('+ варіант'), () => change(s, () => q.o.push([LETTERS[q.o.length], '']))))];

  // ----- текст із пропусками -----
  // Пропуск у тексті це плашка з номером. У даних він лишається позначкою [[n]].
  const gapText = (s, t, b, qs) => {
    const chip = n => { const c = h('span.gapchip', { contenteditable: 'false', 'aria-label': T('Пропуск ') + n }); c.dataset.n = n; return c; };
    const box = h('div.edit.gaptext', { contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': T('Текст із пропусками'), lang: 'es', spellcheck: 'false' },
      b.p.join('\n\n').split(/(\[\[\d+\]\])/).map(x => { const k = x.match(/^\[\[(\d+)\]\]$/); return k ? chip(k[1]) : x; }));
    const lost = h('div.adders');
    let spot = null; // де востаннє стояв курсор
    const read = () => {
      const seen = new Set(); let out = '';
      const walk = n => n.childNodes.forEach(x => {
        if (x.nodeType === 3) out += x.data.replace(/\[\[\d+\]\]/g, '').replace(/\u00a0/g, ' ');
        else if (x.dataset && x.dataset.n) { if (seen.has(x.dataset.n)) x.remove(); else { seen.add(x.dataset.n); out += '[[' + x.dataset.n + ']]'; } }
        else if (x.nodeName === 'BR') out += '\n';
        else { if (/^(DIV|P)$/.test(x.nodeName) && out && !out.endsWith('\n')) out += '\n'; walk(x); }
      });
      walk(box);
      return out;
    };
    const missing = () => { const v = b.p.join(); return qs.filter(q => !v.includes('[[' + q.n + ']]')); };
    const draw = () => {
      const list = missing(); lost.hidden = !list.length;
      lost.replaceChildren(h('span', T('Ще не в тексті. Поставте курсор на місце й натисніть номер:')), ...list.map(q => h('button.gapchip', { type: 'button', 'aria-label': T('Поставити пропуск ') + q.n, onpointerdown: ev => ev.preventDefault(), onclick: () => { place(chip(q.n)); sync(); } }, String(q.n))));
    };
    const sync = () => { paragraphs(b)(read()); touch(); draw(); };
    const range = () => {
      if (spot && box.contains(spot.commonAncestorContainer)) return spot;
      const r = document.createRange(); r.selectNodeContents(box); r.collapse(false); return r;
    };
    // Ставить плашку замість виділення й розділяє її пробілами.
    const place = node => {
      const r = range(), prior = document.createRange(), next = document.createRange();
      r.deleteContents(); r.insertNode(node);
      prior.selectNodeContents(box); prior.setEndBefore(node); next.selectNodeContents(box); next.setStartAfter(node);
      if (/\S$/.test(prior.toString()) && !/[(«"¿¡]$/.test(prior.toString())) node.before(' ');
      if (/^[^\s.,;:!?)»"]/.test(next.toString())) node.after(' ');
      r.setStartAfter(node); r.collapse(true);
    };
    const here = () => {
      const x = getSelection();
      if (x.rangeCount && box.contains(x.anchorNode) && box.contains(x.focusNode)) spot = x.getRangeAt(0).cloneRange();
    };
    box.onkeyup = box.onmouseup = box.onfocus = box.onblur = here;
    box.oninput = () => { here(); sync(); };
    // Браузер сам не стирає плашку, біля якої стоїть курсор.
    const wipe = (ev, back) => {
      const x = getSelection(); if (!x.isCollapsed || !box.contains(x.anchorNode)) return;
      const n = x.anchorNode, at = x.anchorOffset;
      let near = n.nodeType === 3 ? (at === (back ? 0 : n.length) ? n[back ? 'previousSibling' : 'nextSibling'] : null) : n.childNodes[back ? at - 1 : at];
      while (near && near.nodeType === 3 && !near.length) near = near[back ? 'previousSibling' : 'nextSibling'];
      if (near && near.dataset && near.dataset.n) { ev.preventDefault(); near.remove(); here(); sync(); }
    };
    box.onkeydown = ev => { if (ev.key === 'Backspace' || ev.key === 'Delete') wipe(ev, ev.key === 'Backspace'); };
    box.onbeforeinput = ev => {
      if (ev.inputType === 'deleteContentBackward' || ev.inputType === 'deleteContentForward') wipe(ev, ev.inputType === 'deleteContentBackward');
      if (ev.defaultPrevented) return;
      if (ev.inputType.startsWith('format')) ev.preventDefault();
      if (ev.inputType === 'insertParagraph') { ev.preventDefault(); document.execCommand('insertLineBreak'); }
    };
    // Вставляємо лише текст, без оформлення з Word чи сайтів.
    box.onpaste = ev => { ev.preventDefault(); document.execCommand('insertText', false, ev.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\[\[\d+\]\]/g, '')); };
    box.ondrop = ev => ev.preventDefault();
    const put = () => {
      here();
      const r = range(), word = r.cloneContents().querySelector('.gapchip') ? (r.collapse(false), '') : r.toString().trim();
      // Пробіли по краях виділення лишаємо в тексті.
      if (word) { const v = r.toString(); if (r.startContainer.nodeType === 3 && r.endContainer.nodeType === 3) { r.setStart(r.startContainer, r.startOffset + v.length - v.trimStart().length); r.setEnd(r.endContainer, r.endOffset - (v.length - v.trimEnd().length)); } }
      change(s, () => {
        // Місце правильної відповіді випадкове, інакше вона завжди була б першою.
        const any = list => list[Math.floor(Math.random() * list.length)];
        const q = { n: 9999, q: '' }; let answer = '';
        if (b.from) {
          const list = t.blocks.find(x => x.id === b.from).items;
          let slot = word && any(list.filter(x => !x[1].trim()));
          if (word && !slot && list.length < 10) list.push(slot = [LETTERS[list.length].toUpperCase(), '']);
          if (slot) { slot[1] = word; answer = slot[0]; }
        } else { q.o = newQuestion().o; if (word) { const slot = any(q.o); slot[1] = word; answer = slot[0]; } }
        place(chip(9999)); paragraphs(b)(read()); b.items.push(q);
        if (answer) m.keys[s][9999] = answer;
      });
    };
    draw();
    return [h('div.write', T('Текст із пропусками'), h('span.soft', free ? (b.from ? T('Виділіть речення й натисніть «Зробити пропуск»: воно саме стане фрагментом. Без виділення пропуск стане там, де курсор.') : T('Виділіть слово й натисніть «Зробити пропуск»: воно саме стане правильним варіантом. Без виділення пропуск стане там, де курсор.')) : T('Кольорові номери показують, де пропуск. Щоб пересунути, зітріть номер і поставте його в іншому місці.'), T(' Абзаци розділяйте порожнім рядком.')), box), lost,
      free && h('div', h('button.btn.small.ghost', { type: 'button', onpointerdown: ev => ev.preventDefault(), onclick: put }, T('Зробити пропуск')))];
  };
  const make = k => [].concat(BLOCKS[k][1]());
  const adders = (kinds, put, s) => h('div.adders', h('span', T('Додати:')), kinds.map(k => add(BLOCKS[k][0].toLowerCase(), () => change(s, () => put(k)))));
  const block = (s, t, b) => {
    const gone = free && b.t !== 'letter' && !b.from && h('div.blockhead', h('b', b.t === 'list' ? T('Варіанти відповіді') : BLOCKS[b.t] ? BLOCKS[b.t][0] : ''), drop(T('Прибрати'), () => change(s, () => { t.blocks.filter(x => b.id && x.from === b.id).forEach(x => cut(t.blocks, x)); cut(t.blocks, b); })));
    const dropQ = q => free && b.items.length > 1 && cross(T('Прибрати питання ') + q.n, () => change(s, () => cut(b.items, q)));
    switch (b.t) {
      case 'text': return h('div.editbox', gone, typeof b.title === 'string' && line(b, 'title', b.opt ? T('Заголовок, якщо потрібен') : T('Заголовок тексту')), area(b.p.join('\n\n'), T('Текст'), paragraphs(b), T('Абзаци розділяйте порожнім рядком.')));
      case 'list': {
        const linked = () => t.blocks.filter(x => b.id && x.from === b.id).flatMap(x => x.items.map(q => q.n));
        return h('div.editbox', gone || h('b', b.title), gone && line(b, 'title', T('Заголовок, якщо потрібен')), b.items.map((x, i) => h('div.option', h('b', x[0]), line(x, 1, T('Варіант ') + x[0], spread(s, b.items, 1, i, () => [LETTERS[b.items.length].toUpperCase(), ''], 10)), free && b.items.length > 2 && cross(T('Прибрати варіант ') + x[0], () => dropOption(s, b.items, i, linked())))),
          free && b.items.length < 10 && h('div', drop(T('+ варіант'), () => change(s, () => b.items.push([LETTERS[b.items.length].toUpperCase(), ''])))));
      }
      case 'image': return h('div.editbox', gone, picture(b));
      case 'bars': return h('div.editbox', gone, line(b, 'title', T('Заголовок, якщо потрібен')), b.items.map(x => h('div.option.datum', line(x, 'l', T('Відповідь')), h('label', line(x, 'v', T('Скільки')), '%'), free && b.items.length > 1 && cross(T('Прибрати рядок'), () => change(s, () => cut(b.items, x))))),
        free && b.items.length < 12 && h('div', drop(T('+ рядок'), () => change(s, () => b.items.push({ l: '', v: '' })))));
      case 'options': return h('div.group-box', gone, h('p.soft', b.items.length > 1 ? T('Учень вибирає один із варіантів і робить лише його.') : T('Варіант лише один, тому учень бачить його без вибору.')),
        b.items.map(o => h('div.editbox', h('div.blockhead', line(o, 'title', T('Назва варіанта')), free && b.items.length > 1 && drop(T('Прибрати варіант'), () => change(s, () => cut(b.items, o)))), o.blocks.map(x => block(s, o, x)),
          free && adders(PLAIN, k => o.blocks.push(...make(k)), s))),
        free && b.items.length < 3 && h('div', add(T('варіант'), () => change(s, () => b.items.push(newOption(LETTERS[b.items.length]))))));
      case 'bullets': return h('div.editbox', gone, area(b.items.join('\n'), T('Пункти'), v => { b.items = v.split('\n').map(x => x.trim()).filter(Boolean); if (!b.items.length) b.items = ['']; }, T('Кожен пункт з нового рядка.')));
      case 'choice': return h('div.group-box', gone, b.items.map(q => h('div.editbox', typeof q.h === 'string' && line(q, 'h', T('Підзаголовок')), h('div.option', h('b', q.n + '.'), line(q, 'q', T('Питання ') + q.n), dropQ(q)), optionRows(s, q))),
        free && h('div', add(T('питання'), () => change(s, () => b.items.push(newQuestion())))), free && importer(s, b));
      case 'grid': return h('div.editbox', gone, named(b) && [h('b', T('Варіанти')), b.o.map((o, i) => h('div.option', h('b', o[0]), line(o, 1, T('Підпис ') + o[0]), free && b.o.length > 2 && cross(T('Прибрати варіант ') + o[0], () => dropOption(s, b.o, i, b.items.map(q => q.n)))))],
        free && !b.from && b.o.length < 10 && h('div', drop(T('+ варіант'), () => change(s, () => b.o.push([LETTERS[b.o.length].toUpperCase(), ''])))),
        b.items.map((q, i) => h('div.gridq', h('div.option', h('b', q.n + '.'), line(q, 'q', T('Питання ') + q.n, spread(s, b.items, 'q', i, () => ({ n: 0, q: '' }), 40)), dropQ(q)), h('div.letters', b.o.map(([v]) => right(s, q.n, v))))),
        free && h('div', add(T('питання'), () => change(s, () => b.items.push({ n: 0, q: '' })))));
      case 'gaps': {
        const qs = allQuestions({ tasks: [{ blocks: [b] }] });
        gaps.set(b, qs.map(q => q.n));
        return [h('div.editbox', gone, b.from && h('b', T('Текст')), line(b, 'title', b.opt ? T('Заголовок, якщо потрібен') : T('Заголовок тексту')), gapText(s, t, b, qs)),
          qs.length > 0 && h('div.editbox', qs.map(q => h('div.gridq', h('div.blockhead', h('b', T('Пропуск ') + q.n), free && drop(T('Прибрати'), () => change(s, () => { cut(b.items, b.items.find(x => x.n === q.n)); }))), b.items && !b.from ? optionRows(s, q) : h('div.letters', q.o.map(([v]) => right(s, q.n, v))))))];
      }
      default: return h('p.soft', T('Тут учень пише свій текст.'));
    }
  };
  // Поле для файлу: кнопка або перетягування.
  const dropzone = ({ name, accept, has, state, put, extra, hint }) => {
    const box = h('div.drop');
    const draw = msg => box.replaceChildren(...[h('div', h('b', name), ' ', h('span.state' + (has() ? '.published' : ''), msg || state())),
      h('label.btn.small' + (has() ? '.ghost' : ''), has() ? T('Замінити файл') : T('Вибрати файл'), h('input.sr', { type: 'file', accept, onchange: ev => send(ev.target.files[0]) })),
      has() && extra && extra(), h('span.soft', hint)].filter(Boolean));
    const send = async f => {
      if (!f) return;
      draw(T('завантажую…'));
      const bad = await put(f);
      draw(bad); if (!bad) refresh();
    };
    box.ondragover = ev => { ev.preventDefault(); box.classList.add('over'); };
    box.ondragleave = () => box.classList.remove('over');
    box.ondrop = ev => { ev.preventDefault(); box.classList.remove('over'); send(ev.dataTransfer.files[0]); };
    draw();
    return box;
  };
  const picture = b => {
    const slot = h('div');
    const draw = () => slot.replaceChildren(...(b.path ? [attachment(b, T('Завантажити'), T('Завантажую…'), T('Зображення не завантажилось.'))] : []));
    draw();
    return [slot, dropzone({ name: T('Зображення'), accept: 'image/png,image/jpeg,image/webp,image/gif', hint: T('JPG, PNG або WebP. Можна перетягнути сюди.'), has: () => !!b.path, state: () => b.path ? T('додано') : T('немає'),
      put: async f => {
        const kind = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[f.type];
        if (!kind) return T('підходить лише JPG, PNG або WebP');
        const path = id + '/' + uid();
        const bad = await store('files', path, f);
        if (bad) return bad;
        b.path = path; b.name = 'imagen.' + kind; touch(); draw();
      } })];
  };
  const audio = track => {
    const listen = h('div');
    return [dropzone({ name: T('Аудіо'), accept: 'audio/*', hint: T('Або перетягніть файл сюди. До 50 МБ.'), has: () => !m.noAudio.has(track), state: () => m.noAudio.has(track) ? T('немає') : T('додано'),
      put: async f => {
        if (!f.type.startsWith('audio/')) return T('це не аудіофайл');
        const bad = await store('audio', id + '/' + track, f, true);
        if (bad) return bad;
        m.noAudio.delete(track); listen.replaceChildren();
      },
      extra: () => h('button.linkbtn', { type: 'button', onclick: async () => {
        const { data, error } = await sb.storage.from('audio').download(id + '/' + track);
        listen.replaceChildren(error ? T('Не завантажилось.') : h('audio', { controls: true, autoplay: true, src: URL.createObjectURL(data) }));
      } }, T('Прослухати')) }), listen,
      h('label.write', T('Текст запису'), h('span.soft', T('Учень побачить його разом із результатом, не раніше.')),
        h('textarea.edit', { rows: 6, maxlength: 20000, lang: 'es', value: m.texts[track] || '', oninput: ev => { m.texts[track] = ev.target.value; touch(); } }))];
  };
  // Вибір завдання: зразки DELE B2 і порожнє.
  const models = s => h('div.models', [...TAREAS[s], BLANK[s]].map(x => h('button.model', { type: 'button', onclick: () => change(s, () => {
    addTask(m.content, s, x).forEach(k => m.noAudio.add(k)); now = s; at[s] = m.content.sections[s].tasks.length - 1;
  }) }, h('b', x.name), h('small', x.about))));
  const section = s => {
    const sec = m.content.sections[s];
    heads[s] = h('p.soft');
    const kinds = sec.total === undefined ? [...PLAIN, 'options'] : ['text', 'choice', 'gaps', 'frag', 'grid', 'voices', 'image'];
    return [h('section.card.setup', h('div.blockhead', h('h2', NAMES[s]), heads[s]), h('div.numbers', number(sec, 'minutes', T('Час на частину, хвилин'), 1, 180),
      m.kind === 'task' && s === 'escrita' && [number(sec.words, 0, T('Слів у тексті від'), 1, 1000), number(sec.words, 1, T('Слів до'), 1, 1000)],
      m.kind === 'task' && s === 'oral' && [number(sec, 'prep', T('Підготовка, хвилин'), 0, 30, 60), sec.record !== undefined && number(sec, 'record', T('Запис, хвилин'), 1, 10, 60)]),
      sec.tasks.some(t => t.track) && h('label.give', T('Скільки разів учень може ввімкнути кожен запис'), h('select', { onchange: ev => { sec.plays = +ev.target.value; touch(); } }, h('option', { value: 2, selected: sec.plays !== 1 }, T('2 рази')), h('option', { value: 1, selected: sec.plays === 1 }, T('1 раз, повтор уже є в записі')))),
      free && danger(T('Прибрати частину «') + NAMES[s] + T('»'), T('Усе в цій частині зітреться. Точно?'), async () => change(s, () => { delete m.content.sections[s]; if (m.keys[s]) m.keys[s] = {}; now = null; }))),
      sec.tasks.map((t, i) => h('section.card.tarea', { 'data-i': i }, h('div.blockhead', s === 'oral' ? line(t, 'title', T('Тема завдання')) : h('h2', t.title), free && sec.tasks.length > 1 && drop(T('Прибрати завдання'), () => change(s, () => { cut(sec.tasks, t); sec.minutes = Math.max(1, sec.minutes - (t.min || 0)); if (t.prep) sec.prep = Math.max(0, sec.prep - t.prep); }))),
        t.record !== undefined && h('div.numbers', number(t, 'record', T('Скільки говорить учень, хвилин'), 1, 10, 60), t.cold && h('p.soft', T('Без підготовки: учень побачить це завдання, коли запише попередні.'))),
        t.track && audio(t.track),
        free && s !== 'oral' && h('div', t.track ? drop(T('Прибрати аудіо'), () => change(s, () => { m.noAudio.delete(t.track); delete t.track; })) : drop(T('+ аудіо'), () => change(s, () => { t.track = uid(); m.noAudio.add(t.track); }))),
        h('details', { open: true }, h('summary', T('Інструкція для учня')), area(t.intro, T('Інструкція'), v => { t.intro = v; }), t.blocks.filter(b => typeof b.example === 'string').map(b => area(b.example, b.opt ? T('Приклад, якщо потрібен') : T('Приклад'), v => { b.example = v; }))),
        allQuestions({ tasks: [t] }).length > 0 && h('p.soft', T('Кружечок біля літери позначає правильну відповідь. Учень її не бачить.')),
        t.blocks.map(b => block(s, t, b)),
        free && adders(kinds.filter(k => k !== 'options' || !t.blocks.some(b => b.t === k)), k => { const end = t.blocks.findIndex(b => b.t === 'letter'); t.blocks.splice(end < 0 ? t.blocks.length : end, 0, ...make(k)); }, s))),
    ];
  };
  // Матеріал без питань
  const body = () => {
    const list = m.content.blocks, names = { text: T('Текст'), link: T('Посилання'), file: T('Файл') };
    const make = { text: () => ({ t: 'text', opt: true, title: '', p: [''] }), link: () => ({ t: 'link', title: '', url: '' }), file: () => ({ t: 'file', name: '', path: '' }) };
    return h('section.card', !list.length && h('p', T('Додайте перший блок. Їх можна поєднувати як завгодно.')),
      list.map((b, i) => h('div.editbox', h('div.blockhead', h('b', names[b.t]), h('span.act', i > 0 && drop(T('Вище'), () => change(null, () => list.splice(i - 1, 0, ...list.splice(i, 1)))), drop(T('Прибрати'), () => change(null, () => cut(list, b))))),
        b.t === 'text' ? [line(b, 'title', T('Заголовок, якщо потрібен')), area(b.p.join('\n\n'), T('Текст'), paragraphs(b), T('Абзаци розділяйте порожнім рядком.'))]
          : b.t === 'link' ? [line(b, 'title', T('Назва посилання')), line(b, 'url', T('Адреса, починається з https://'))]
          : dropzone({ name: T('Файл'), accept: '.pdf,.doc,.docx,.ppt,.pptx,image/*,audio/*,video/mp4', hint: T('PDF, Word, PowerPoint, зображення, аудіо чи MP4. До 50 МБ.'), has: () => !!b.path, state: () => b.name || T('немає'),
            put: async f => {
              const path = id + '/' + uid();
              const bad = await store('files', path, f);
              if (bad) return bad;
              b.path = path; b.name = f.name; touch();
            } }))),
      h('div.adders', h('span', T('Додати:')), ['text', 'link', 'file'].map(k => add(names[k].toLowerCase(), () => change(null, () => list.push(make[k]()))))));
  };

  // ----- кому дати -----
  // Позначене тут набуває сили разом із кнопкою «Зберегти».
  const given = {}, wanted = {};
  const reset = () => {
    given.teams = new Set(groups.filter(g => g.tests.includes(id)).map(g => g.id)); given.men = new Set(had.keys());
    wanted.teams = new Set(given.teams); wanted.men = new Set(given.men);
  };
  reset();
  const moved = () => [changes(given.teams, wanted.teams), changes(given.men, wanted.men)];
  const who = () => [warn,
    h('section.card', h('h2', T('Групи')), h('p.soft', T('Матеріал отримають усі учні групи й ті, хто приєднається до неї пізніше. Код не потрібен.')),
      groups.length ? picker({ items: groups.map(g => ({ id: g.id, label: g.name, sub: T('учнів: ') + g.members.length })), was: given.teams, now: wanted.teams, edit: true, change: touch, hint: T('Знайти групу'), none: T('Жодній групі ще не дано.') }) : h('p', T('Груп ще немає.'))),
    h('section.card', h('h2', T('Окремі люди')), picker({ was: given.men, now: wanted.men, edit: true, change: touch, hint: T('Знайти за ім’ям чи поштою'), none: T('Нікому ще не дано.'),
      items: people.map(p => { const a = had.get(p.id); return { id: p.id, label: nameOf(p), sub: p.email + (p.is_teacher ? T(', викладач') : p.access ? '' : T(', доступ закрито')), tag: a && h('span.state.none', STATE(a, m.kind)), fixed: !!a && (a.started || a.status !== 'in_progress') }; }) }),
      h('p.soft', me.is_admin && !SIGNUP_OPEN ? T('Нова реєстрація тимчасово закрита. Людину можна додати запрошенням із Supabase.') : me.is_admin ? T('Немає потрібної людини? Надішліть їй адресу ') + new URL('./', location.href).href + T('. Вона з’явиться тут, коли зареєструється й підтвердить пошту.') : T('Тут лише учні ваших груп. Додати людину в групу може адміністратор.'))),
    me.is_admin && h('details', h('summary', T('Відкрити для всіх, хто знає код')), h('section.card', h('p', T('Тоді це бачать усі зареєстровані, а відкрити можна лише з кодом.')),
      h('label.write', T('Код доступу'), h('input', { type: 'text', value: m.code, minlength: 6, autocomplete: 'off', oninput: ev => { m.code = ev.target.value; touch(); } })),
      act(m.open ? T('Закрити вхід за кодом') : T('Відкрити за кодом'), async () => { if (unsaved && !await save()) return; await rpc('t_set_open', { p_test: id, p_open: !m.open }); await edit(id, 'who'); }, '.ghost')))];

  const save = async () => {
    const lost = [...gaps].find(([b, ns]) => ns.some(n => !b.p.join().includes('[[' + n + ']]')));
    if (lost) { note.textContent = T('У тексті «') + (lost[0].title || T('без назви')) + T('» не всі пропуски на місці. Поставте їх кнопками під текстом.'); return false; }
    const secs = partsOf(m.content).map(s => m.content.sections[s]);
    if (secs.some(x => !(x.minutes >= 1 && x.minutes <= 180))) { note.textContent = T('Час на частину має бути від 1 до 180 хвилин.'); return false; }
    if (secs.some(x => { if (x.prep === undefined) return false; const r = x.tasks.map(t => t.record || x.record); return !(r.every(v => v >= 60) && x.prep >= 0 && x.minutes * 60 >= x.prep + r.reduce((a, b) => a + b, 0)); })) { note.textContent = T('Говоріння: підготовка й запис мають уміститися в час на частину.'); return false; }
    if (secs.some(x => x.words && !(x.words[0] >= 1 && x.words[1] >= x.words[0]))) { note.textContent = T('Письмо: перевірте кількість слів.'); return false; }
    if (m.kind === 'task') listTracks(m.content);
    await rpc('t_save_material', { p_test: id, p_title: m.title, p_code: m.code, p_content: m.content, p_keys: m.keys, p_texts: m.texts });
    const [g, p] = moved();
    if (g.any || p.any) {
      await rpc('t_give', { p_test: id, p_groups_on: g.plus, p_groups_off: g.minus, p_users_on: p.plus, p_users_off: p.minus });
      await audience(); reset(); build();
    }
    unsaved = false; note.textContent = ''; toast(T('Збережено')); return true;
  };
  function build() {
    gaps.clear(); heads = {}; marks = {};
    const parts = partsOf(m.content), items = [...(m.kind === 'material' ? [['body', T('Вміст')]] : parts.map(s => [s, NAMES[s]])), ['who', T('Кому дати')]];
    if (!items.some(([k]) => k === now)) now = items[0][0] === 'who' ? (m.kind === 'task' ? 'new' : 'who') : items[0][0];
    // Усі частини будуємо одразу: перевірка пропусків має бачити й сховані.
    const panes = Object.fromEntries(items.map(([k]) => [k, h('div.pane', k === 'who' ? who() : k === 'body' ? body() : section(k))]));
    if (free) panes.new = h('div.pane', h('h2', parts.length ? T('Яке завдання додати?') : T('З чого почнемо?')), h('p', T('Виберіть вид завдання з DELE B2. Інструкція іспанською, кількість питань і час уже стоять, їх можна змінити.')), SECTIONS.map(s => h('section.card', h('h3', NAMES[s]), models(s))));
    const pick = (k, i) => {
      now = k; const sec = m.content.sections && m.content.sections[k];
      if (sec) {
        at[k] = Math.min(i ?? at[k] ?? 0, sec.tasks.length - 1);
        panes[k].querySelectorAll(':scope > .tarea').forEach((c, j) => { c.hidden = j !== at[k]; });
      }
      Object.entries(panes).forEach(([x, p]) => { p.hidden = x !== k; });
      tabs.querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.k === k && (b.dataset.i === undefined ? !sec || sec.tasks.length < 2 : +b.dataset.i === at[k])); if (b.dataset.i !== undefined) b.hidden = b.dataset.k !== k; else b.classList.toggle('open', b.dataset.k === k); });
    };
    const go = (k, i) => { pick(k, i); const top = stage.getBoundingClientRect().top; if (top < 0) scrollBy(0, top - 90); };
    const tab = (k, name) => { const b = h('button', { type: 'button', onclick: () => go(k) }, name); b.dataset.k = k; if (k !== 'new') b.append(marks[k] = h('small')); return b; };
    const sub = (k, t, i) => { const b = h('button.sub', { type: 'button', onclick: () => go(k, i) }, t.title.trim() || T('Завдання ') + (i + 1)); b.dataset.k = k; b.dataset.i = i; marks[k + i] = b; return b; };
    tabs.replaceChildren(...items.slice(0, -1).flatMap(([k, name]) => { const sec = m.content.sections && m.content.sections[k]; return [tab(k, name), ...(sec && sec.tasks.length > 1 ? sec.tasks.map((t, i) => sub(k, t, i)) : [])]; }), ...(free ? [tab('new', T('+ Завдання'))] : []), tab('who', T('Кому дати')));
    stage.replaceChildren(...Object.values(panes));
    refresh(); pick(now);
  }
  show(nav('tests'), back(T('Усі матеріали'), tests),
    h('div.part-head', h('label.write.title', KINDS[m.kind], h('input', { type: 'text', maxlength: 120, value: m.title, oninput: ev => { m.title = ev.target.value; touch(); } })), h('a.btn.small.ghost', { href: './?uczen=' + encodeURIComponent(m.id), target: '_blank', onclick: ev => { if (unsaved) { ev.preventDefault(); toast(T('Спершу збережіть: учень бачить лише збережене.')); } } }, T('Очима учня'))),
    started > 0 && h('p.notice', T('Це вже почали: ') + started + T('. Тексти й відповіді можна виправляти, бали перерахуються самі. ') + (m.kind === 'task' ? T('Додавати й прибирати питання вже не можна.') : '')),
    h('div.editor', tabs, stage), h('div.savebar', note, act(T('Зберегти'), save)));
  build(); window.scrollTo(0, 0);
}

// ---------- групи ----------
const inOrder = teams => teams.sort((a, b) => a.name.localeCompare(b.name, LANG, { numeric: true }));
async function groups() {
  trail.step('groups');
  const late = enter('groups');
  let everyone, teams;
  try { [me, everyone, teams] = await Promise.all([rpc('t_me'), rpc('t_students'), rpc('t_groups')]); } catch (e) { return late() ? null : show(nav('groups'), h('p.notice', oops(e))); }
  if (late()) return;
  const by = new Map(everyone.map(p => [p.id, p])), admin = me.is_admin, teachers = everyone.filter(p => p.is_teacher);
  const waits = g => g.members.reduce((n, u) => n + (by.has(u) ? by.get(u).waiting : 0), 0);
  const lead = g => g.teacher && by.has(g.teacher) ? nameOf(by.get(g.teacher)) : '';
  const row = g => { const n = waits(g); return h('article.item.team', h('div.whom', h('button.name', { type: 'button', onclick: () => group(g.id) }, g.name), admin && h('small', lead(g) || T('викладача не призначено'))),
    h('span', T('учнів: ') + g.members.length), h('span', T('спільних завдань: ') + g.tests.length), h('span', n > 0 && h('span.state', T('чекає перевірки: ') + n)),
    h('button.btn.small.ghost', { type: 'button', onclick: () => group(g.id) }, T('Відкрити'))); };
  show(nav('groups'), h('div.part-head', h('h1', T('Групи')), admin && h('button.btn.small', { type: 'button', onclick: () => group(null) }, T('Створити групу'))),
    teams.length > 0 && listing('groups', inOrder(teams), { row, hint: T('Знайти групу чи викладача'), find: g => g.name + ' ' + lead(g),
      filters: admin ? [{ key: 'teacher', label: T('Викладач'), list: [...teachers.map(p => [p.id, nameOf(p)]), ['none', T('не призначено')]], is: (g, v) => v === 'none' ? !g.teacher : g.teacher === v }] : [] }),
    !teams.length && h('div.empty', h('h2', admin ? T('Груп ще немає') : T('У вас ще немає групи')), h('p', admin ? T('Створіть групу, виберіть викладача й додайте учнів. Що дано групі, те отримає кожен її учень.') : T('Групу й учнів вам призначає адміністратор. Завдання можна створювати вже зараз.'))));
}
// Одна група. Усі зміни лишаються чернеткою, доки не натиснуто «Зберегти».
async function group(id) {
  trail.step('group', id);
  const late = enter('groups');
  let everyone, teams, library;
  let solved;
  try { [everyone, teams, library, solved] = await Promise.all([rpc('t_students'), rpc('t_groups'), rpc('t_library').then(x => x.filter(t => !t.is_hidden)), id ? rpc('t_results').catch(() => []) : []]); } catch (e) { return late() ? null : show(nav('groups'), h('p.notice', oops(e))); }
  if (late()) return;
  const g = id ? teams.find(x => x.id === id) : { name: '', teacher: null, members: [], tests: [] };
  if (!g) return groups();
  const admin = me.is_admin, teachers = everyone.filter(p => p.is_teacher), known = new Set(library.map(t => t.id));
  const was = { name: g.name, teacher: g.teacher || '', members: new Set(g.members), tests: new Set(g.tests.filter(t => known.has(t))) };
  const now = { name: was.name, teacher: !id && teachers.length === 1 ? teachers[0].id : was.teacher, members: new Set(was.members), tests: new Set(was.tests) };
  const note = h('p.unsaved', { role: 'status' });
  const go = act(id ? T('Зберегти зміни') : T('Створити групу'), async () => {
    if (!now.name.trim()) { note.textContent = T('Впишіть назву групи.'); name.focus(); return; }
    // Прибрані з бібліотеки матеріали лишаються за групою: тут їх не видно.
    const v = await rpc('t_put_group', { p_id: id, p_name: now.name, p_teacher: now.teacher || null, p_members: [...now.members], p_tests: [...now.tests, ...g.tests.filter(t => !known.has(t))] });
    unsaved = false; await group(v); toast(id ? T('Зміни збережено') : T('Групу створено'));
  }), button = go.querySelector('button');
  const undo = h('button.linkbtn', { type: 'button', onclick: () => { unsaved = false; id ? group(id) : groups(); } }, T('Скасувати'));
  const change = () => {
    const a = changes(was.members, now.members), b = changes(was.tests, now.tests);
    const list = [now.name.trim() !== was.name && T('назва'), now.teacher !== was.teacher && T('викладач'), a.any && T('учні: ') + signed(a), b.any && T('завдання: ') + signed(b)].filter(Boolean);
    unsaved = list.length > 0; delete note.dataset.warned;
    note.textContent = !list.length ? '' : (id ? T('Не збережено: ') : T('У новій групі: ')) + list.join(', ');
    button.disabled = !list.length; undo.hidden = !!id && !list.length;
    idle.hidden = !now.members.size || now.tests.size > 0;
  };
  const idle = h('p.notice', T('Учням цієї групи ще немає над чим працювати. Додайте завдання.'));
  const elsewhere = new Map();
  teams.filter(x => x.id !== id).forEach(x => x.members.forEach(u => elsewhere.set(u, [...(elsewhere.get(u) || []), x.name])));
  const name = h('input', { type: 'text', maxlength: 80, value: now.name, autocomplete: 'off', placeholder: T('Наприклад: п’ятниця 18:00'), oninput: ev => { now.name = ev.target.value; change(); } });
  const students = everyone.filter(p => !p.is_teacher || was.members.has(p.id)).map(p => ({ id: p.id, label: nameOf(p), sub: [p.email, ...(admin && elsewhere.get(p.id) || [])].join(' · '), tag: !p.access && !p.is_teacher && h('span.state', T('доступ закрито')) }));
  show(nav('groups'), back(T('Усі групи'), groups), h('h1', g.name || T('Нова група')),
    id && solvedCard(T('Де помиляється група'), solved.filter(x => x.group === id)),
    admin && h('section.card.about', h('label.write', T('Назва групи'), name),
      h('label.write', T('Викладач'), h('select', { onchange: ev => { now.teacher = ev.target.value; change(); } }, h('option', { value: '' }, T('не призначено')), teachers.map(p => h('option', { value: p.id, selected: p.id === now.teacher }, nameOf(p)))))),
    h('div.halves.tasks-first', h('section.card', h('h2', T('Учні')), admin && h('p.soft', T('Новий учень групи отримає все, що їй дано. Коли прибрати учня, його роботи й бали збережуться.')),
      picker({ items: students, was: was.members, now: now.members, edit: admin, change, hint: T('Знайти за ім’ям чи поштою'), none: T('Учнів у групі ще немає.') })),
      h('section.card', h('h2', T('Завдання й матеріали')), h('p.soft', T('Це бачить кожен учень групи. Розпочате учнем у нього залишиться.')), idle,
        picker({ items: library.map(t => ({ id: t.id, label: t.title, sub: KINDS[t.kind] })), was: was.tests, now: now.tests, edit: true, change, hint: T('Знайти за назвою'), none: T('Групі ще нічого не дано.') }))),
    admin && id && h('div', danger(T('Видалити групу'), T('Учні й дані їм матеріали лишаться. Видалити?'), async () => { await rpc('t_delete_group', { p_id: id }); unsaved = false; await groups(); toast(T('Групу видалено')); })),
    h('div.savebar', note, undo, go));
  change(); window.scrollTo(0, 0); if (!id) name.focus();
}

// ---------- де помиляються ----------
const solvedCard = (title, rows) => rows.length > 0 && h('section.card', h('h2', title), h('div.solved', rows.map(x => h('div', h('span.whom', h('b', x.title), h('small', T('здали повністю: ') + x.done + T(' з ') + x.given)),
  h('button.btn.small.ghost', { type: 'button', onclick: guard(() => stats(x.test, x.group)) }, T('Переглянути помилки'))))));
async function results() {
  trail.step('results');
  const late = enter('list');
  let d;
  try { d = await rpc('t_results'); } catch (e) { return late() ? null : show(nav('list'), h('p.notice', oops(e))); }
  if (late()) return;
  const teams = new Map(), all = d.filter(x => !x.group);
  d.filter(x => x.group).forEach(x => teams.set(x.group, [...(teams.get(x.group) || []), x]));
  // Одна група, у якій усі: окремий підсумок показав би те саме.
  const same = teams.size === 1 && all.every(x => d.some(y => y.group && y.test === x.test && y.given === x.given));
  show(nav('list'), back(T('Усі роботи'), list), h('h1', T('Де помиляються')), h('p', T('Виберіть групу й завдання. Побачите, які питання були найважчими й хто в них помилився.')),
    inOrder([...teams.values()].map(rows => ({ name: rows[0].name, rows }))).map(g => solvedCard(g.name, g.rows)), !same && solvedCard(T('Усі учні разом'), all),
    !d.length && h('div.empty', h('h2', T('Ще нічого не здано')), h('p', T('Помилки з’являться тут, щойно учні закінчать першу частину.'))));
  window.scrollTo(0, 0);
}
// Питання так, як його бачив учень: текст і підписи варіантів. У завданнях із фрагментами підписи лежать у сусідньому списку.
function asked(task) {
  const list = b => task.blocks.find(x => x.t === 'list' && (b.from ? x.id === b.from : true)), out = [];
  task.blocks.forEach(b => {
    const labels = o => { const l = o.some(([v, x]) => !x || x === v) && list(b); return new Map(o.map(([v, x]) => [v, x && x !== v ? x : l ? (l.items.find(i => i[0] === v) || [])[1] || '' : ''])); };
    allQuestions({ tasks: [{ blocks: [b] }] }).forEach(q => {
      const item = (b.items || []).find(i => i && i.n === q.n) || {}, whole = b.t === 'gaps' ? b.p.join(' ') : '', at = whole.indexOf('[[' + q.n + ']]');
      const near = at < 0 ? '' : '…' + (whole.slice(0, at).replace(/\[\[\d+\]\]/g, '___').slice(-60).replace(/^\S*\s/, '') + '_____' + whole.slice(at + ('[[' + q.n + ']]').length).replace(/\[\[\d+\]\]/g, '___').slice(0, 50).replace(/\s\S*$/, '')) + '…';
      out.push({ n: q.n, text: [item.h, item.q].filter(Boolean).join('. ') || near, labels: labels(q.o) });
    });
  });
  return out;
}
async function stats(test, team) {
  trail.step('stats', test, team);
  const late = enter('list');
  let d;
  try { d = await rpc('t_stats', { p_test: test, p_group: team || null }); } catch (e) { return late() ? null : show(nav('list'), h('p.notice', oops(e))); }
  if (late()) return;
  if (!d) return results();
  const share = (part, whole) => h('span.meter.wrong', { 'aria-hidden': 'true' }, h('i', { style: 'width:' + part / whole * 100 + '%' }));
  const names = ps => h('p.names', ps.flatMap((p, i) => [i > 0 && ', ', h('button.linkbtn', { type: 'button', onclick: guard(() => work(p.id)) }, nameOf(p))]));
  // Рядок однаковий для питань і критеріїв: що це, скільки людей помилилося, а всередині подробиці.
  const line = (x, where) => h('details.miss', h('summary', h('span.whom', h('b', where ? NAMES[x.s] + ', ' + x.name.toLowerCase() : x.name), x.text && h('small', { lang: 'es' }, x.text)), share(x.bad.length, x.of), h('span.tally', h('b', x.bad.length + T(' з ') + x.of), h('small', x.s === 'escrita' || x.s === 'oral' ? T('нижче B2') : T('помилилися')))), h('div', x.more()));
  const known = [], parts = SECTIONS.filter(s => d.sections[s]).map(s => {
    if (s === 'escrita' || s === 'oral') {
      const who = d.people.filter(p => p.marks[s]);
      const rows = CRITERIA[s].map((c, i) => { const k = 'c' + (i + 1), bad = who.filter(p => p.marks[s][k] < 2);
        return { s, name: c, bad, of: who.length, text: '', more: () => [h('p', T('Середня оцінка: ') + pts(+(who.reduce((a, p) => a + p.marks[s][k], 0) / who.length).toFixed(1)) + T(' з ') + 3), bad.length > 0 && [h('p.soft', T('Нижче рівня B2:')), names(bad)]] }; });
      if (who.length) known.push(...rows);
      return h('section.card', h('h2', NAMES[s]), who.length ? [h('p.soft', T('Скільки учнів отримали 0 або 1 за критерій, тобто нижче рівня B2. Оцінено робіт: ') + who.length), rows.map(x => line(x))] : h('p.soft', T('Тут ще немає оцінених робіт.')));
    }
    const who = d.people.filter(p => p.answers[s]), keys = (d.keys || {})[s] || {}; let blind = 0;
    const tasks = d.sections[s].tasks.map((t, i) => {
      const qs = asked(t), rows = qs.filter(q => keys[q.n]).map(q => {
        const right = keys[q.n], said = v => who.filter(p => p.answers[s][q.n] === v), bad = who.filter(p => p.answers[s][q.n] !== right), none = who.filter(p => !p.answers[s][q.n]);
        const option = v => h('li' + (v === right ? '.ok' : ''), h('span', h('b', v), q.labels.get(v) && h('span', { lang: 'es' }, ' ' + q.labels.get(v)), v === right && h('small', T('правильна відповідь'))), h('b.tally', String(said(v).length)));
        return { s, name: T('Питання ') + q.n, text: q.text, bad, of: who.length, more: () => [h('p.soft', T('Скільки учнів вибрали кожен варіант:')), h('ul.votes', [...q.labels.keys()].map(option), none.length > 0 && h('li', h('span', T('без відповіді')), h('b.tally', String(none.length)))), bad.length > 0 && [h('p.soft', T('Помилилися:')), names(bad)]] };
      });
      blind += qs.length - rows.length;
      if (!rows.length) return null;
      if (who.length) known.push(...rows);
      const wrong = rows.reduce((a, x) => a + x.bad.length, 0), of = rows.length * who.length;
      return { rows, wrong, of, title: d.sections[s].tasks.length > 1 && !/^(tarea|завдання|zadanie)\s*\d/i.test(t.title) ? T('Завдання ') + (i + 1) + (t.title ? '. ' + t.title : '') : t.title || T('Завдання ') + (i + 1) };
    }).filter(Boolean);
    return h('section.card', h('h2', NAMES[s]), blind > 0 && h('div.notice', h('p', T('Питань без правильної відповіді в матеріалі: ') + blind + T('. Помилки в них не рахуються.')), h('button.btn.small.ghost', { type: 'button', onclick: guard(() => edit(d.id)) }, T('Додати відповіді'))),
      !who.length ? h('p.soft', T('Цю частину ще ніхто не здав.')) : tasks.map(t => h('div.task-miss', h('div.part-head', h('h3', t.title), h('p', h('b', Math.round(t.wrong / t.of * 100) + '%'), T(' помилок'))), t.rows.map(x => line(x)))));
  });
  // Половина групи й більше: таке варто пояснити всім, решту легше розібрати з учнем окремо.
  const hard = known.filter(x => x.bad.length * 2 >= x.of).sort((a, b) => b.bad.length / b.of - a.bad.length / a.of || b.bad.length - a.bad.length), TOP = 5, top = h('div');
  const drawTop = all => top.replaceChildren(...hard.slice(0, all ? hard.length : TOP).map(x => line(x, true)), ...(!all && hard.length > TOP ? [h('button.linkbtn', { type: 'button', onclick: () => drawTop(true) }, T('Показати всі (') + hard.length + ')')] : []));
  drawTop(false);
  const done = d.people.filter(p => p.status !== 'in_progress').length, rest = d.people.filter(p => p.status === 'in_progress');
  show(nav('list'), back(T('Вибрати інше завдання'), results), h('div', h('h1', T('Де помиляються')), h('p', h('b', d.group || T('Усі учні разом')), ' · ', d.title), h('p.soft', T('Здали повністю: ') + done + T(' з ') + d.people.length + (rest.length ? T('. Ще не закінчили: ') + rest.slice(0, 10).map(nameOf).join(', ') + (rest.length > 10 ? '…' : '') : ''))),
    known.length > 0 && h('section.card', h('h2', T('Розберіть на занятті')), hard.length ? [h('p.soft', T('Тут помилилася половина групи або більше. Натисніть, щоб побачити відповіді й імена.')), top] : h('p', T('Немає питань, у яких помилилася б половина групи. Окремі помилки дивіться нижче.'))),
    parts);
  window.scrollTo(0, 0);
}

// ---------- люди ----------
const shortDay = d => new Date(d).toLocaleDateString(LANG, { day: 'numeric', month: 'short', year: 'numeric' });
const seenOn = p => !p.seen ? '' : new Date(p.seen).toDateString() === new Date().toDateString() ? T('сьогодні, ') + new Date(p.seen).toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' }) : shortDay(p.seen);
const tagsOf = p => [p.is_admin ? h('span.state.none', T('адміністратор')) : p.is_teacher && h('span.state.none', T('викладач')), !p.is_teacher && !p.access && h('span.state', T('доступ закрито'))];
async function people() {
  trail.step('people');
  const late = enter('people');
  let everyone, teams, library;
  try { [me, everyone, teams, library] = await Promise.all([rpc('t_me'), rpc('t_students'), rpc('t_groups'), rpc('t_library').then(x => x.filter(t => !t.is_hidden))]); } catch (e) { return late() ? null : show(nav('people'), h('p.notice', oops(e))); }
  if (late()) return;
  inOrder(teams);
  const admin = me.is_admin, of = new Map(everyone.map(p => [p.id, []])), isStudent = p => !p.is_teacher;
  teams.forEach(g => g.members.forEach(u => of.has(u) && of.get(u).push(g)));
  const chosen = new Set(), bar = h('div.bulk'); let shown = [];
  const done = async msg => { const y = scrollY; await people(); scrollTo(0, y); toast(msg); };
  const give = async (test, title, ids) => { await rpc('t_assign', { p_test: test, p_users: ids, p_on: true }); await done(title + T(': дано, людей: ') + ids.length); };
  const join = async (gid, title, ids) => { const g = teams.find(x => x.id === gid); await rpc('t_put_group', { p_id: g.id, p_name: g.name, p_teacher: g.teacher, p_members: [...new Set([...g.members, ...ids])], p_tests: g.tests }); await done(title + T(': додано в групу, людей: ') + ids.length); };
  const allow = async (ids, on) => { await rpc('t_set_access', { p_users: ids, p_on: on }); const sent = on ? await welcome(ids) : ''; await done(on ? T('Доступ відкрито, людей: ') + ids.length + sent : T('Доступ закрито')); };
  const groupList = teams.map(g => [g.id, g.name]), testList = library.map(t => [t.id, t.title]);
  const drawBar = () => {
    const picked = everyone.filter(p => chosen.has(p.id)), ids = picked.map(p => p.id), students = picked.filter(isStudent), shut = students.filter(p => !p.access).map(p => p.id);
    bar.replaceChildren(...(ids.length ? [h('b', T('Вибрано: ') + ids.length), admin && shut.length > 0 && act(T('Відкрити доступ (') + shut.length + ')', () => allow(shut, true)),
      admin && students.length > 0 && chooser(T('Група'), T('Додати'), groupList, (v, l) => join(v, l, students.map(p => p.id))), chooser(T('Завдання'), T('Дати'), testList, (v, l) => give(v, l, ids)),
      h('button.linkbtn', { type: 'button', onclick: () => { chosen.clear(); all.redraw(); } }, T('Зняти вибір'))]
      : [shown.length > 1 && h('button.linkbtn', { type: 'button', onclick: () => { shown.forEach(p => chosen.add(p.id)); all.redraw(); } }, T('Вибрати всіх у списку (') + shown.length + ')')]).filter(Boolean));
  };
  const row = p => h('article.item.person',
    h('input', { type: 'checkbox', checked: chosen.has(p.id), 'aria-label': T('Вибрати') + ': ' + nameOf(p), onchange: ev => { ev.target.checked ? chosen.add(p.id) : chosen.delete(p.id); drawBar(); } }),
    h('div.whom', h('button.name', { type: 'button', onclick: () => person(p.id) }, nameOf(p)), h('small', p.email)), h('div.tags', tagsOf(p), of.get(p.id).map(g => h('span.state.none', g.name)), isStudent(p) && !of.get(p.id).length && h('span.state.none', T('без групи')), p.waiting > 0 && h('span.state', T('чекає перевірки: ') + p.waiting)),
    h('span.soft.given', p.given ? String(p.given) : ''), h('span.soft.joined', { title: day(p.joined) }, h('i', T('Реєстрація') + ': '), shortDay(p.joined)), h('span.soft.seen', { title: day(p.seen) }, seenOn(p)), h('button.btn.small.ghost', { type: 'button', onclick: () => person(p.id) }, T('Відкрити')));
  const all = everyone.length > 0 && listing('people', everyone, { row, above: bar, few: 1, cols: '.person', head: ['', 'name', 'group', 'given', 'joined', 'seen', ''],
    sorts: [{ key: 'joined', label: T('Реєстрація'), by: p => Date.parse(p.joined), desc: true }, { key: 'seen', label: T('Активність'), by: p => Date.parse(p.seen) || 0, desc: true }, { key: 'name', label: T('Ім’я'), by: nameOf }, { key: 'group', label: T('Група'), by: p => of.get(p.id).map(g => g.name).join(' ') }, { key: 'given', label: T('Завдань'), by: p => p.given + 1, count: true, desc: true }],
    hint: T('Знайти за ім’ям чи поштою'), find: p => nameOf(p) + ' ' + p.email, onDraw: some => { shown = some; drawBar(); },
    tabs: admin ? [['all', T('Усі'), () => true], ['shut', T('Чекають доступу'), p => isStudent(p) && !p.access], ['students', T('Учні'), isStudent], ['alone', T('Без групи'), p => isStudent(p) && !of.get(p.id).length], ['teachers', T('Викладачі'), p => p.is_teacher]] : null,
    filters: [{ key: 'group', label: T('Група'), list: groupList, is: (p, v) => of.get(p.id).some(g => g.id === v) }] });
  show(nav('people'), h('h1', admin ? T('Люди') : T('Учні')), all,
    admin && h('p.soft', SIGNUP_OPEN ? [T('Немає потрібної людини? Надішліть їй адресу '), h('b', new URL('./', location.href).href), T('. Вона з’явиться тут, коли зареєструється й підтвердить пошту.')] : T('Нова реєстрація тимчасово закрита. Людину можна додати запрошенням із Supabase.'), ' ', T('Поки доступ закритий, людина бачить лише повідомлення, що кабінет ще не відкрито.')),
    !everyone.length && h('div.empty', h('h2', admin ? T('Ще ніхто не зареєструвався.') : T('Учнів ще немає')), !admin && h('p', T('Групу й учнів вам призначає адміністратор. Завдання можна створювати вже зараз.'))));
}

// Сторінка однієї людини: групи й завдання зберігаються разом, як на сторінці групи.
async function person(id) {
  trail.step('person', id);
  const late = enter('people');
  let everyone, teams, library, mine;
  try { [me, everyone, teams, library, mine] = await Promise.all([rpc('t_me'), rpc('t_students'), rpc('t_groups'), rpc('t_library').then(x => x.filter(t => !t.is_hidden)), rpc('t_person', { p_user: id })]); } catch (e) { return late() ? null : show(nav('people'), h('p.notice', oops(e))); }
  if (late()) return;
  const p = everyone.find(x => x.id === id);
  if (!p) return people();
  const admin = me.is_admin, had = new Map(mine.map(a => [a.test, a]));
  const was = { groups: new Set(teams.filter(g => g.members.includes(id)).map(g => g.id)), tests: new Set(had.keys()) }, now = { groups: new Set(was.groups), tests: new Set(was.tests) };
  const inGroups = !p.is_teacher || was.groups.size > 0, leads = inOrder(teams).filter(g => g.teacher === id);
  const again = async msg => { unsaved = false; await person(id); toast(msg); };
  const note = h('p.unsaved', { role: 'status' });
  const go = act(T('Зберегти зміни'), async () => {
    const a = changes(was.groups, now.groups), b = changes(was.tests, now.tests);
    await rpc('t_put_person', { p_user: id, p_groups_on: a.plus, p_groups_off: a.minus, p_tests_on: b.plus, p_tests_off: b.minus });
    await again(T('Зміни збережено'));
  }), button = go.querySelector('button');
  const undo = h('button.linkbtn', { type: 'button', onclick: () => { unsaved = false; person(id); } }, T('Скасувати'));
  const change = () => {
    const a = changes(was.groups, now.groups), b = changes(was.tests, now.tests), list = [a.any && T('групи: ') + signed(a), b.any && T('завдання: ') + signed(b)].filter(Boolean);
    unsaved = list.length > 0; delete note.dataset.warned; note.textContent = unsaved ? T('Не збережено: ') + list.join(', ') : '';
    button.disabled = !unsaved; undo.hidden = !unsaved;
  };
  const allow = async on => { await rpc('t_set_access', { p_users: [id], p_on: on }); const sent = on ? await welcome([id]) : ''; await again(on ? T('Доступ відкрито') + sent : T('Доступ закрито')); };
  const teach = async on => { await rpc('t_set_teacher', { p_user: id, p_on: on }); await again(on ? T('Права викладача надано') : T('Права викладача забрано')); };
  const tests = library.map(t => { const a = had.get(t.id); return { id: t.id, label: t.title, sub: KINDS[t.kind], fixed: a && a.started,
    tag: a && [a.started && h('span.state' + (a.status === 'published' ? '.published' : a.status === 'in_progress' ? '.none' : ''), STATE(a, a.kind)), a.started && h('button.linkbtn', { type: 'button', onclick: guard(() => work(a.id)) }, T('Відкрити роботу'))] }; });
  show(nav('people'), back(admin ? T('Усі люди') : T('Усі учні'), people), h('div.who-head', h('div.tags', h('h1', nameOf(p)), tagsOf(p)), h('p.soft', [p.name && p.email, T('реєстрація ') + shortDay(p.joined), p.seen && T('остання активність ') + seenOn(p)].filter(Boolean).join(' · '))),
    admin && !p.is_teacher && !p.access && h('section.card.open', h('div', h('h2', T('Доступ ще закрито')), h('p.soft', T('Людина бачить лише повідомлення, що кабінет ще не відкрито.'))), act(T('Відкрити доступ'), () => allow(true))),
    h('div.halves',
      inGroups ? h('section.card', h('h2', T('Групи')), admin && h('p.soft', T('У новій групі людина одразу отримає все, що дано групі.')),
        picker({ items: teams.map(g => ({ id: g.id, label: g.name, sub: T('учнів: ') + g.members.length })), was: was.groups, now: now.groups, edit: admin, change, hint: T('Знайти групу'), none: T('Людина ще не в групі.') }))
        : h('section.card', h('h2', T('Веде групи')), leads.length ? h('ul.files', leads.map(g => h('li', h('span.whom', h('b', g.name), h('small', T('учнів: ') + g.members.length)), h('button.linkbtn', { type: 'button', onclick: guard(() => group(g.id)) }, T('Відкрити'))))) : h('p.soft', T('Поки жодної. Викладача призначають на сторінці групи.'))),
      h('section.card', h('h2', T('Завдання й матеріали')), h('p.soft', T('Розпочате забрати не можна: робота й бали зберігаються.')),
        picker({ items: tests, was: was.tests, now: now.tests, edit: true, change, hint: T('Знайти за назвою'), none: T('Ще нічого не дано.') }))),
    admin && !p.is_admin && h('div.rights', p.is_teacher ? danger(T('Забрати права викладача'), T('Людина більше не бачитиме панелі, а її групи лишаться без викладача. Забрати?'), () => teach(false))
      : [danger(T('Зробити викладачем'), T('Людина зможе створювати завдання й перевіряти роботи своїх груп. Дати права?'), () => teach(true)),
        p.access && danger(T('Закрити доступ'), T('Учень не зможе відкривати завдання й матеріали. Роботи й бали збережуться. Закрити?'), () => allow(false))]),
    h('div.savebar', note, undo, go));
  change(); window.scrollTo(0, 0);
}

// ---------- оплати ----------
const PLANS = [['Standard', 790], ['Plus', 990], ['Premium', 1890]];
const money = n => Number(n).toLocaleString(LANG, { maximumFractionDigits: 2 }) + ' zł';
// Дата без часу: опівдні, щоб часовий пояс не зсунув її на сусідній день.
const date = d => new Date(d + 'T12:00').toLocaleDateString(LANG, { day: 'numeric', month: 'long', year: 'numeric' });
async function pays() {
  trail.step('pays');
  const late = enter('pays');
  let everyone, teams, data, refs, bot;
  try { [me, everyone, teams, data, refs, bot] = await Promise.all([rpc('t_me'), rpc('t_students'), rpc('t_groups'), rpc('t_payments'), rpc('t_referrals'), rpc('t_tg_state')]); } catch (e) { return late() ? null : show(nav('pays'), h('p.notice', oops(e))); }
  if (late()) return;
  inOrder(teams);
  const by = new Map(everyone.map(p => [p.id, p])), group = new Map(teams.map(g => [g.id, g.name])), rows = data.rows, overdue = y => !y.paid && y.due < data.today;
  const who = y => by.has(y.user) ? nameOf(by.get(y.user)) : T('видалений учень'), total = list => money(list.reduce((n, y) => n + Number(y.amount), 0));
  const done = async (msg, undo) => { const y = scrollY; await pays(); scrollTo(0, y); toast(msg, undo); };
  const pay = async (y, on) => { await rpc('t_pay', { p_ids: [y.id], p_on: on }); await done(who(y) + ': ' + (on ? T('оплату відмічено') : T('оплату знято')), on && [T('Скасувати'), () => pay(y, false).catch(e => toast(oops(e)))]); };
  const row = y => h('article.item.team.pay', h('div.whom', h('b', who(y)), h('small', [y.title, group.get(y.group)].filter(Boolean).join(' · '))), h('span', h('b', money(y.amount)), +y.off > 0 && h('small.off', T('знижка ') + money(y.off))),
    h('span', y.paid ? h('span.state.published', T('оплачено ') + date(y.paid)) : h('span.state' + (overdue(y) ? '.gone' : '.none'), (overdue(y) ? T('прострочено, термін ') : T('до ')) + date(y.due))),
    y.paid ? danger(T('Зняти оплату'), T('Позначити як неоплачене?'), () => pay(y, false))
      : h('span.act', act(T('Відмітити оплату'), () => pay(y, true)), danger(T('Видалити'), T('Видалити цю частину?'), async () => { await rpc('t_delete_payment', { p_id: y.id }); await done(T('Частину видалено')); })));
  const has = new Set(rows.map(y => y.user)), bare = new Set(teams.flatMap(g => g.members).filter(u => by.has(u) && !by.get(u).is_teacher && !has.has(u)));
  const open = rows.filter(y => !y.paid), stat = (label, list) => h('div', h('dt', label), h('dd', total(list)));
  show(nav('pays'), h('div.part-head', h('h1', T('Оплати')), h('button.btn.small', { type: 'button', onclick: () => payPlan() }, T('Додати графік оплат'))),
    rows.length > 0 && h('dl.points.big', stat(T('Оплачено'), rows.filter(y => y.paid)), stat(T('Прострочено'), open.filter(overdue)), stat(T('Ще попереду'), open.filter(y => !overdue(y)))),
    bare.size > 0 && h('p.notice', T('Учнів у групах без графіка оплат: ') + bare.size + '. ', h('button.linkbtn', { type: 'button', onclick: () => payPlan(bare) }, T('Додати їм графік'))),
    refs.some(r => canGive(r, 'friend') || canGive(r, 'owner')) && h('p.notice', T('Є знижки за рекомендації, які час врахувати в оплаті. '), h('button.linkbtn', { type: 'button', onclick: () => document.getElementById('refs').scrollIntoView() }, T('Показати'))),
    rows.length > 0 && listing('pays', rows, { row, hint: T('Знайти учня чи пакет'), find: y => who(y) + ' ' + (by.has(y.user) ? by.get(y.user).email : '') + ' ' + y.title,
      tabs: [['late', T('Прострочено'), overdue], ['next', T('Ще попереду'), y => !y.paid && !overdue(y)], ['paid', T('Оплачено'), y => !!y.paid], ['all', T('Усі'), () => true]],
      filters: [{ key: 'group', label: T('Група'), list: teams.map(g => [g.id, g.name]), is: (y, v) => y.group === v }] }),
    !rows.length && h('div.empty', h('h2', T('Оплат ще немає')), h('p', T('Додайте учням графік: пакет, суму й терміни. Коли прийде переказ, відмітьте його тут або в Telegram.'))),
    referrals(refs, everyone.filter(p => !p.is_teacher), done), telegram(bot));
}
// Кому вже можна зменшити оплату: другові, щойно є графік, а тому, хто привів, після оплати друга.
const canGive = (r, who) => !r[who].given && !!r[who].next && (who === 'friend' || r.paid);
function referrals(refs, students, done) {
  const give = async (r, who, on) => { await rpc('t_ref_give', { p_id: r.id, p_who: who, p_on: on });
    await done(r[who].name + ': ' + (on ? T('суму зменшено на ') : T('суму повернуто, ')) + money(r[who].sum), on && [T('Скасувати'), () => give(r, who, false).catch(e => toast(oops(e)))]); };
  const side = (r, who) => { const x = r[who];
    return h('div.ref-side', h('div.whom', h('small', who === 'friend' ? T('Друг') : T('Хто привів')), h('b', x.name), x.email && x.email !== x.name && h('small', x.email)),
      x.given ? [h('span.state.published', T('враховано ') + money(x.sum) + ', ' + x.given.title), !x.given.paid && danger(T('Повернути суму'), T('Скасувати цю знижку?'), () => give(r, who, false))]
        : canGive(r, who) ? [act(T('Відняти ') + money(x.sum), () => give(r, who, true)), h('small.soft', x.next.title + ', ' + money(x.next.amount) + T(', до ') + date(x.next.due))]
        : h('span.state.none', !x.user ? T('ще немає акаунта') : who === 'owner' && !r.paid ? T('чекаємо оплати друга') : T('немає неоплаченої частини'))); };
  const row = r => h('article.ref', side(r, 'friend'), side(r, 'owner'), h('div.act', h('small.soft', shortDay(r.at)), !r.friend.given && !r.owner.given && danger(T('Видалити'), T('Видалити цю рекомендацію?'), async () => { await rpc('t_delete_referral', { p_id: r.id }); await done(T('Рекомендацію видалено')); })));
  const pick = label => h('select', { 'aria-label': label }, h('option', { value: '' }, T('виберіть')), [...students].sort((a, b) => nameOf(a).localeCompare(nameOf(b), LANG)).map(p => h('option', { value: p.id }, nameOf(p) + (p.name ? ', ' + p.email : ''))));
  const friend = pick(T('Друг')), owner = pick(T('Хто привів'));
  return h('section.card', { id: 'refs' }, h('h2', T('Рекомендації')), h('p.soft', T('Друг платить на 50 zł менше, а той, хто привів, на 100 zł менше після першої оплати друга. Кнопка зменшує найближчу неоплачену частину. Якщо фактуру на неї вже виставлено, спершу виправте фактуру.')),
    refs.length ? h('div.refs', refs.map(row)) : h('p.soft', T('Ще ніхто не прийшов за посиланням.')),
    students.length > 1 && h('details', h('summary', T('Додати вручну')), h('p.soft', T('Якщо друг записався без посилання або з іншої пошти.')),
      h('div.ref-add', h('label.write', T('Друг'), friend), h('label.write', T('Хто привів'), owner), act(T('Додати'), async () => {
        if (!friend.value || !owner.value) throw { say: T('Виберіть обох.') };
        await rpc('t_add_referral', { p_owner: owner.value, p_friend: friend.value }); await done(T('Рекомендацію додано')); }))));
}
function telegram(bot) {
  const box = h('div.act');
  const connect = act(bot.linked ? T('Підключити ще один чат') : T('Підключити Telegram'), async () => {
    const code = await rpc('t_tg_link');
    box.replaceChildren(h('a.btn.small', { href: `https://t.me/${bot.bot}?start=${code}`, target: '_blank', rel: 'noopener' }, T('Відкрити бота')), h('span.soft', T('У Telegram натисніть «Start». Посилання одноразове й діє 15 хвилин, нікому його не пересилайте.')));
  }, bot.linked ? '.ghost' : '');
  box.append(connect, bot.linked > 0 && danger(T('Відключити'), T('Бот перестане писати у ваші чати. Відключити?'), async () => { await rpc('t_tg_unlink'); await pays(); toast(T('Telegram відключено')); }) || '');
  return h('section.card', h('h2', 'Telegram'), h('p.soft', T('Щоранку о 9:00 бот надсилає звіт: заявки, оплати, борги. Там само можна переглянути учнів і відмітити оплату. Пошти й телефони він не показує.')),
    !bot.bot ? h('p.soft', T('Бота ще не налаштовано.')) : [bot.linked > 0 && h('p', h('span.state.published', T('Підключено чатів: ') + bot.linked)), box]);
}
// Новий графік: кому, який пакет, скільки частин. Записується лише кнопкою внизу.
async function payPlan(who) {
  trail.step('payPlan');
  const late = enter('pays');
  let everyone, teams, data;
  try { [everyone, teams, data] = await Promise.all([rpc('t_students'), rpc('t_groups'), rpc('t_payments')]); } catch (e) { return late() ? null : show(nav('pays'), h('p.notice', oops(e))); }
  if (late()) return;
  inOrder(teams);
  const now = new Set(who), plan = { group: '', name: PLANS[0][0], sum: PLANS[0][1], parts: [] }, has = new Set(data.rows.map(y => y.user));
  const students = everyone.filter(p => !p.is_teacher), people = h('div'), parts = h('div.pay-parts'), note = h('p.unsaved', { role: 'status' });
  const later = n => { const d = new Date(data.today + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  // Порівну, цілими злотими; остача йде в першу частину.
  const split = n => { const each = Math.floor(plan.sum / n); plan.parts = Array.from({ length: n }, (_, i) => ({ amount: i ? each : Math.round((plan.sum - each * (n - 1)) * 100) / 100, due: plan.parts[i] ? plan.parts[i].due : later(7 + i * 35) })); drawParts(); };
  const ready = () => now.size > 0 && plan.name.trim() && plan.parts.every(x => x.amount > 0 && x.due);
  const change = () => { unsaved = now.size > 0; delete note.dataset.warned; button.disabled = !ready();
    note.textContent = !now.size ? T('Виберіть учнів.') : T('Учнів: ') + now.size + T(', кожному ') + money(plan.parts.reduce((n, x) => n + (+x.amount || 0), 0)); };
  const go = act(T('Зберегти графік'), async () => {
    const n = plan.parts.length, list = plan.parts.map((x, i) => ({ title: plan.name.trim() + (n > 1 ? ` ${i + 1}/${n}` : ''), amount: x.amount, due: x.due }));
    // Група в кожного своя, тому записуємо по групах.
    const sets = new Map(); now.forEach(u => { const g = (teams.find(x => x.id === plan.group && x.members.includes(u)) || teams.find(x => x.members.includes(u)) || {}).id || ''; sets.set(g, [...(sets.get(g) || []), u]); });
    for (const [g, users] of sets) { await rpc('t_add_payments', { p_users: users, p_group: g || null, p_parts: list }); users.forEach(u => now.delete(u)); }
    // Відкриваємо вкладку, де видно щойно додане.
    kept.pays = { q: '', n: PAGE, f: {}, tab: plan.parts.some(x => x.due < data.today) ? 'late' : 'next' };
    unsaved = false; await pays(); app.querySelector('.listing').scrollIntoView({ block: 'start' }); toast(T('Графік збережено'));
  }), button = go.querySelector('button');
  const drawParts = () => { parts.replaceChildren(...plan.parts.map((x, i) => h('div.pay-part', h('b', T('Частина ') + (i + 1)),
    h('label.write', T('Сума, zł'), h('input', { type: 'number', min: '0.01', step: '0.01', value: x.amount, oninput: ev => { x.amount = +ev.target.value; change(); } })),
    h('label.write', T('Оплатити до'), h('input', { type: 'date', value: x.due, oninput: ev => { x.due = ev.target.value; change(); } }))))); change(); };
  const drawPeople = () => { const g = teams.find(x => x.id === plan.group);
    people.replaceChildren(...(g ? [h('button.linkbtn', { type: 'button', onclick: () => { g.members.filter(u => students.some(p => p.id === u) && !has.has(u)).forEach(u => now.add(u)); drawPeople(); change(); } }, T('Додати всіх із групи, у кого графіка немає'))] : []),
      picker({ items: students.filter(p => !g || g.members.includes(p.id) || now.has(p.id)).map(p => ({ id: p.id, label: nameOf(p), sub: p.email + (has.has(p.id) ? T(' · графік уже є') : '') })), was: new Set(), now, edit: true, change, hint: T('Знайти за ім’ям чи поштою'), none: T('Нікого не вибрано.') })); };
  const sum = h('input', { type: 'number', min: '1', step: '0.01', value: plan.sum, oninput: ev => { plan.sum = +ev.target.value; split(plan.parts.length); } });
  show(nav('pays'), back(T('Усі оплати'), pays), h('h1', T('Новий графік оплат')),
    h('div.halves', h('section.card', h('h2', T('Кому')), teams.length > 0 && h('label.write', T('Група'), h('select', { onchange: ev => { plan.group = ev.target.value; drawPeople(); } }, h('option', { value: '' }, T('усі')), teams.map(g => h('option', { value: g.id }, g.name)))), people),
      h('section.card', h('h2', T('Скільки й коли')),
        h('label.write', T('Пакет'), h('select', { onchange: ev => { [plan.name, plan.sum] = PLANS[ev.target.value]; sum.value = plan.sum; split(plan.parts.length); } }, PLANS.map(([n, v], i) => h('option', { value: i }, n + ', ' + money(v))))),
        h('label.write', T('Разом, zł'), sum),
        h('label.write', T('Частин'), h('select', { onchange: ev => split(+ev.target.value) }, [1, 2, 3].map(n => h('option', { value: n, selected: n === 2 }, String(n))))), parts)),
    h('div.savebar', note, h('button.linkbtn', { type: 'button', onclick: () => { unsaved = false; pays(); } }, T('Скасувати')), go));
  drawPeople(); split(2); window.scrollTo(0, 0);
}

trail.routes = { list: () => list(), work, tests, storage, create, edit, groups, group, people, person, pays, payPlan: () => payPlan(), results, stats, content: contentMap };
trail.passing = ['create', 'payPlan', 'group:'];
trail.can = () => { if (unsaved && !confirmLeave()) return false; unsaved = false; return true; };
(async () => {
  if (!sb) return show(h('p.notice', T('Supabase ще не підключено: заповніть config.js.')));
  const out = document.getElementById('logout');
  out.textContent = T('Вийти');
  out.onclick = guard(async () => { await sb.auth.signOut({ scope: 'local' }); me = null; forget(); lacking.clear(); Object.keys(kept).forEach(k => delete kept[k]); signedIn(false); login(); });
  brand.onclick = ev => { if (ev.ctrlKey || ev.metaKey || ev.shiftKey || out.hidden) return; ev.preventDefault(); guard(list)(); };
  const { data } = await sb.auth.getSession();
  // Після перезавантаження лишаємось на тій самій сторінці.
  trail.start('list');
  if (!data.session) { trail.put('replaceState', { i: trail.now.i, name: 'list', args: [] }); return login(); }
  const stay = trail.now.name !== 'list' && !trail.passing.includes(trail.key(trail.now.name, trail.now.args)) && !trail.passing.includes(trail.now.name);
  const go = { tests, groups, people, pays, content: contentMap }[cameBack];
  if (!go && !stay) return list();
  try { me = await rpc('t_me'); } catch (e) { return list(); }
  if (stay) { signedIn(true); brand.href = './panel.html'; return trail.routes[trail.now.name](...trail.now.args); }
  signedIn(true); go();
})();
