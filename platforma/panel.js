// Панель викладача: перевірка робіт, публікація балів, матеріали й учні.
'use strict';
const NAMES = { lectura: 'Читання', auditiva: 'Аудіювання', escrita: 'Письмо', oral: 'Говоріння' };
const CRITERIA = {
  escrita: ['Adecuación al género', 'Coherencia', 'Corrección', 'Alcance'],
  oral: ['Coherencia', 'Fluidez', 'Corrección', 'Alcance']
};
const STATUS = { in_progress: 'проходить', submitted: 'чекає перевірки', published: 'результат видно учневі' };
const pts = n => n === null || n === undefined ? '–' : String(n).replace('.', ',');
const oops = e => isCode(e, 'not_teacher') ? 'Цей акаунт не має доступу викладача.'
  : isCode(e, 'test_incomplete') ? 'Спершу додайте всі ключі й аудіо.'
  : isCode(e, 'not_graded') ? 'Результат уже опубліковано, тому всі критерії мають бути заповнені.'
  : isCode(e, 'access_code') ? 'Код має містити щонайменше 6 символів.'
  : isCode(e, 'empty_title') ? 'Потрібна назва.'
  : isCode(e, 'locked') ? 'Хтось щойно почав це завдання, тому кількість питань уже не змінити. Оновіть сторінку.'
  : isCode(e, 'already_started') ? 'Учень уже почав цей тест, тому забрати його не можна.'
  : isCode(e, 'not confirmed') ? 'Спершу підтвердьте пошту за посиланням із листа.'
  : isCode(e, 'Invalid login') ? 'Пошта або пароль не збігаються.'
  : 'Не вийшло. Перевірте інтернет і спробуйте ще раз.';
// Публікує й просить сервер надіслати учням лист. Повертає, що показати викладачеві.
async function publish(ids) {
  await rpc('t_publish', { p_attempts: ids, p_on: true });
  try {
    const { data, error } = await sb.functions.invoke('notify-result', { body: { attempts: ids } });
    if (error) throw error;
    if (data.off) return 'Результат опубліковано. Лист не надіслано: пошту ще не підключено.';
    return data.failed ? 'Результат опубліковано, але листів не надіслано: ' + data.failed + '.' : data.sent ? 'Результат опубліковано, учневі надіслано лист.' : 'Результат опубліковано.';
  } catch (e) { return 'Результат опубліковано, але лист надіслати не вдалося.'; }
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
  const idle = () => box.replaceChildren(h('button.linkbtn', { type: 'button', onclick: () => box.replaceChildren(h('span', question), act('Так', fn), h('button.linkbtn', { type: 'button', onclick: idle }, 'Ні')) }, label));
  idle();
  return box;
}
const guard = fn => () => { if (unsaved && !confirmLeave()) return; unsaved = false; fn(); };
const confirmLeave = () => { const n = document.querySelector('.unsaved'); if (!n || n.dataset.warned) return true; n.dataset.warned = '1'; n.textContent = 'Зміни не збережено. Натисніть ще раз, щоб вийти без збереження.'; n.scrollIntoView({ block: 'center' }); return false; };

function nav(on) {
  return h('nav.tabs', { 'aria-label': 'Розділи' },
    h('button', { type: 'button', 'aria-pressed': on === 'list', onclick: guard(list) }, 'Роботи'),
    h('button', { type: 'button', 'aria-pressed': on === 'tests', onclick: guard(tests) }, 'Матеріали'),
    h('button', { type: 'button', 'aria-pressed': on === 'students', onclick: guard(students) }, 'Групи й учні'));
}

function login(msg) {
  show(h('section.auth', h('h1', 'Панель викладача'), msg && h('p.notice', msg),
    form([field('Пошта', { name: 'email', type: 'email', required: true, autocomplete: 'email' }), field('Пароль', { name: 'pass', type: 'password', required: true, autocomplete: 'current-password' })], 'Увійти', async f => {
      const { error } = await sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('pass') });
      if (error) throw error;
      list();
    }, oops), h('a.linkbtn', { href: './#haslo' }, 'Не пам’ятаю пароля')));
}

let team = ''; // вибрана група в списку робіт
async function list(msg) {
  let rows, groups;
  try { [rows, groups] = await Promise.all([rpc('t_attempts'), rpc('t_groups')]); }
  catch (e) { return isCode(e, 'not_teacher') ? location.replace('./') : login(oops(e)); }
  const g = groups.find(x => x.id === team);
  rows = rows.filter(a => a.started && (!g || g.members.includes(a.user)));
  document.getElementById('logout').hidden = false;
  const ready = rows.filter(a => a.status === 'submitted' && a.graded);
  show(nav('list'), h('div.part-head', h('h1', 'Роботи'),
    ready.length > 0 && act('Опублікувати всі перевірені (' + ready.length + ')', async () => { await list(await publish(ready.map(a => a.id))); })),
    typeof msg === 'string' && h('p.notice', { role: 'status' }, msg),
    groups.length > 0 && h('label.give', 'Група', h('select', { onchange: ev => { team = ev.target.value; list(); } }, h('option', { value: '' }, 'усі'), groups.map(x => h('option', { value: x.id, selected: x.id === team }, x.name)))),
    h('p.soft', 'Учень не бачить балів, доки ви не опублікуєте результат. Завдання без письма й говоріння перевіряються самі, їх результат видно одразу.'),
    rows.length ? h('div.scroll', h('table.grid', h('thead', h('tr', ['Учень', 'Тест', 'Стан', ...SECTIONS.map(s => NAMES[s]), 'Разом', ''].map(x => h('th', x)))),
      h('tbody', rows.map(a => h('tr', h('td', h('b', a.name || a.email), h('small', a.email)), h('td', a.test),
        h('td', h('span.state.' + a.status, a.status === 'in_progress' ? 'проходить, ' + a.done + ' з ' + a.parts.length : a.status === 'submitted' && a.graded ? 'перевірено, не опубліковано' : STATUS[a.status])),
        SECTIONS.map(s => h('td', pts(a.scores[s].points))), h('td', h('b', pts(a.scores.total)), a.scores.total !== null && a.scores.max !== 100 && ' / ' + a.scores.max),
        h('td', h('button.btn.small' + (a.status === 'submitted' && !a.graded ? '' : '.ghost'), { onclick: () => work(a.id) }, a.status === 'submitted' && !a.graded ? 'Перевірити' : 'Відкрити')))))))
      : h('p.notice', 'Робіт ще немає. Вони з’являться, щойно учень почне завдання. Дати його можна в розділі «Групи й учні».'));
}

async function work(id) {
  let d;
  try { d = await rpc('t_attempt', { p_attempt: id }); } catch (e) { return show(nav('list'), h('p.notice', oops(e))); }
  const g = d.grade || { escrita: {}, oral: {}, escrita_comment: '', oral_comment: '' };
  const S = d.sections, live = d.scores;
  const grade = { escrita: { ...g.escrita }, oral: { ...g.oral } };
  const note = h('p.unsaved', { role: 'status' });
  const touch = () => { unsaved = true; note.textContent = 'Є незбережені зміни'; delete note.dataset.warned; };
  const comments = {};

  const reset = s => S[s] && danger('Дати пройти ще раз', 'Відповіді цієї частини зітруться. Точно?', async () => { await rpc('t_reset_section', { p_attempt: id, p_section: s }); unsaved = false; await work(id); });
  const auto = s => {
    const ans = S[s] ? S[s].answers : {}, key = d.keys[s] || {};
    return h('section.card', h('div.part-head', h('h2', NAMES[s]), h('p', h('b', pts(live[s].points)), ' / 25')), h('p', 'Правильно ' + live[s].correct + ' з ' + live[s].total + ', перевірено автоматично'),
      h('ol.marks', allQuestions(d.content.sections[s]).sort((a, b) => a.n - b.n).map(q => { const ok = ans[q.n] && ans[q.n] === key[q.n]; return h('li' + (ok ? '.ok' : '.no'), h('b', String(q.n)), h('span', ans[q.n] || 'немає'), h('span', ok ? 'так' : 'ключ ' + (key[q.n] || '?'))); })), reset(s));
  };
  const manual = (s, body) => {
    const sum = h('b');
    const upd = () => { const v = [1, 2, 3, 4].map(i => grade[s]['c' + i]); sum.textContent = v.every(x => x !== undefined) ? pts(+(v.reduce((a, b) => a + b, 0) / 12 * 25).toFixed(2)) : '–'; };
    upd();
    comments[s] = h('textarea', { rows: 4, maxlength: 5000, value: g[s + '_comment'], oninput: touch });
    return h('section.card', h('div.part-head', h('h2', NAMES[s]), h('p', sum, ' / 25')), body,
      h('div.criteria', CRITERIA[s].map((c, i) => h('fieldset.q.row', h('legend', c), h('div', [0, 1, 2, 3].map(v => h('label.pick', h('input', { type: 'radio', name: s + i, checked: grade[s]['c' + (i + 1)] === v, onchange: () => { grade[s]['c' + (i + 1)] = v; upd(); touch(); } }), h('b', String(v)))))))),
      h('p.soft', '2 відповідає рівню B2.'), h('label.write', 'Коментар для учня', comments[s]), reset(s));
  };
  const letter = S.escrita && S.escrita.answers.text;
  const rec = S.oral && S.oral.answers.recording, slot = h('div');
  if (rec) {
    slot.append('Завантажую запис…');
    sb.storage.from('recordings').download(rec).then(({ data, error }) => {
      if (error) return slot.replaceChildren('Запис не завантажився. Оновіть сторінку.');
      const a = h('audio', { controls: true, src: URL.createObjectURL(data) });
      // Chrome не пише тривалість у webm: стрибок у кінець змушує плеєр її порахувати.
      a.onloadedmetadata = () => { if (a.duration === Infinity) { a.currentTime = 1e7; a.ontimeupdate = () => { a.ontimeupdate = null; a.currentTime = 0; }; } };
      slot.replaceChildren(a, h('p.soft', 'Тривалість: ' + clock(S.oral.answers.seconds || 0)));
    });
  }
  const has = s => !!d.content.sections[s], byHand = ['escrita', 'oral'].filter(has), said = s => comments[s] ? comments[s].value : '';
  const save = async () => { await rpc('t_save_grade', { p_attempt: id, p_escrita: grade.escrita, p_oral: grade.oral, p_escrita_comment: said('escrita'), p_oral_comment: said('oral') }); unsaved = false; note.textContent = 'Збережено'; };
  const full = () => byHand.every(s => Object.keys(grade[s]).length === 4);
  show(nav('list'), h('button.linkbtn', { onclick: guard(list) }, 'До списку робіт'), h('h1', d.name || d.email), h('p.soft', d.email + ', ' + STATUS[d.status]),
    d.status === 'in_progress' && h('div.notice', h('p', 'Учень ще не закінчив. Якщо він уже не продовжуватиме, закрийте роботу, і її можна буде оцінити.'), danger('Закрити роботу', 'Непройдені частини отримають 0 за автоматичні питання. Закрити?', async () => { if (unsaved) await save(); await rpc('t_close_attempt', { p_attempt: id }); await work(id); })),
    has('escrita') && manual('escrita', letter ? [h('p.soft', 'Слів: ' + words(letter) + ', потрібно ' + d.content.sections.escrita.words.join('–')), h('p.pre', { lang: 'es' }, letter)] : h('p.notice', 'Тексту немає.')),
    has('oral') && manual('oral', [rec ? slot : h('p.notice', 'Запису немає.'), !d.content.kind && h('p.soft', 'Тут лише монолог. Розмову на 3 хвилини проведіть наживо й урахуйте в оцінці.')]),
    has('lectura') && auto('lectura'), has('auditiva') && auto('auditiva'),
    h('div.savebar', note, byHand.length > 0 && act('Зберегти оцінку', save, '.ghost'),
      d.status === 'submitted' && act(byHand.length ? 'Зберегти й показати учневі' : 'Показати учневі', async () => {
        if (!full()) { note.textContent = 'Поставте всі критерії за письмо й говоріння.'; return; }
        await save(); await list(await publish([id]));
      }),
      d.status === 'published' && act('Сховати результат від учня', async () => { if (unsaved) await save(); await rpc('t_publish', { p_attempts: [id], p_on: false }); await work(id); }, '.ghost')));
  window.scrollTo(0, 0);
}

// ---------- матеріали ----------
// Три види: повний тест DELE (kind немає), завдання з конструктора (task), матеріал без питань (material).
const KINDS = { full: 'Повний тест DELE B2', task: 'Завдання', material: 'Матеріал' };
const kindOf = c => c.kind || 'full';
const partsOf = c => SECTIONS.filter(s => c.sections && c.sections[s]);
const gapNumbers = p => (p.join(' ').match(/\[\[\d+\]\]/g) || []).sort().join();
// Усі тексти блоку як пари «об'єкт, ключ»: так ми рахуємо порожні й очищаємо їх для нового тесту.
// opt позначає блок конструктора, де заголовок необов'язковий.
function textSlots(b) {
  const at = (o, ...keys) => keys.filter(k => typeof o[k] === 'string').map(k => [o, k]);
  const options = o => o.map(x => [x, 1]);
  const title = b.opt ? [] : at(b, 'title');
  switch (b.t) {
    case 'text': return title;
    case 'list': return [...title, ...b.items.map(x => [x, 1])];
    case 'choice': return b.items.flatMap(q => [...at(q, 'h', 'q'), ...options(q.o)]);
    case 'grid': return [...at(b, 'example'), ...b.items.flatMap(q => at(q, 'q')), ...(named(b) ? options(b.o) : [])];
    case 'gaps': return [...title, ...(b.items || []).flatMap(q => options(q.o))];
    default: return [];
  }
}
// У завданні з фрагментами варіанти лише літери, підписів немає.
const named = b => b.opt || b.o.length < 5;
const isEmpty = b => (b.t === 'bullets' ? !b.items.join('').trim() : b.p && !b.p.join('').replace(/\[\[\d+\]\]/g, '').trim());
// Чого бракує в частині: порожні тексти, відповіді, аудіо.
function lacks(m, s) {
  const sec = m.content.sections[s], blocks = sec.tasks.flatMap(t => t.blocks), out = [];
  const names = sec.tasks.filter(t => !t.title.trim()).length;
  const texts = blocks.flatMap(textSlots).filter(([o, k]) => !o[k].trim()).length + blocks.filter(isEmpty).length + names;
  const keys = sec.total ? allQuestions(sec).filter(q => !m.keys[s][q.n]).length : 0;
  const audio = sec.tasks.filter(t => t.track && m.noAudio.has(t.track)).length;
  if (!blocks.length) out.push('вмісту');
  if (texts) out.push('порожніх полів: ' + texts);
  if (keys) out.push('відповідей: ' + keys);
  if (audio) out.push('аудіо: ' + audio);
  return out;
}
const allLacks = m => {
  if (m.kind === 'material') {
    const n = m.content.blocks.filter(b => b.t === 'text' ? isEmpty(b) : b.t === 'link' ? !isLink(b.url) : !b.path).length;
    return !m.content.blocks.length ? 'вмісту' : n ? 'незаповнених блоків: ' + n : '';
  }
  return partsOf(m.content).length ? partsOf(m.content).map(s => [s, lacks(m, s)]).filter(([, l]) => l.length).map(([s, l]) => NAMES[s] + ' (' + l.join(', ') + ')').join('; ') : 'вмісту';
};
const material = t => ({ id: t.id, title: t.title, code: t.access_code, open: t.is_open, kind: kindOf(t.content), content: structuredClone(t.content),
  keys: { lectura: { ...t.keys.lectura }, auditiva: { ...t.keys.auditiva } }, noAudio: new Set(t.missing.audio) });
const blankContent = c => {
  c = structuredClone(c);
  SECTIONS.flatMap(s => c.sections[s].tasks).forEach(t => t.blocks.forEach(b => {
    textSlots(b).forEach(([o, k]) => { if (!(b.t === 'list' && k === 'title')) o[k] = ''; });
    if (b.t === 'text') b.p = [''];
    if (b.t === 'bullets') b.items = [''];
    if (b.t === 'gaps') b.p = b.p.map(p => (p.match(/\[\[\d+\]\]/g) || []).join(' … ')).filter(Boolean);
  }));
  // Назва усного завдання це його тема, в інших частинах це номер.
  c.sections.oral.tasks.forEach(t => { t.title = ''; });
  return c;
};
const STATE = (a, kind) => !a ? 'не дано' : kind === 'material' ? 'дано' : a.status !== 'in_progress' ? (a.status === 'published' ? 'результат видно учневі' : 'чекає перевірки') : a.started ? 'проходить' : 'дано, ще не почато';

// Заготовки конструктора
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const newQuestion = () => ({ n: 0, q: '', o: ['a', 'b', 'c'].map(x => [x, '']) });
const BLOCKS = {
  text: ['Текст', () => ({ t: 'text', opt: true, title: '', p: [''] })],
  choice: ['Питання з варіантами', () => ({ t: 'choice', items: [newQuestion()] })],
  grid: ['Відповідності', () => ({ t: 'grid', opt: true, o: [['A', ''], ['B', '']], items: [{ n: 0, q: '' }] })],
  gaps: ['Текст із пропусками', () => ({ t: 'gaps', opt: true, title: '', p: [''], items: [] })],
  bullets: ['Список пунктів', () => ({ t: 'bullets', items: [''] })]
};
const newTask = s => ({ title: s === 'oral' ? '' : 'Tarea', intro: '', ...(s === 'auditiva' ? { track: uid() } : {}), blocks: s === 'escrita' ? [BLOCKS.text[1](), { t: 'letter' }] : s === 'oral' ? [BLOCKS.text[1]()] : [] });
const newSection = s => ({ minutes: { lectura: 20, auditiva: 20, escrita: 30, oral: 10 }[s], ...(s === 'escrita' ? { words: [100, 120] } : s === 'oral' ? { prep: 180, record: 150 } : { total: 0 }), tasks: [newTask(s)] });

async function tests() {
  let rows, people;
  try { [rows, people] = await Promise.all([rpc('t_tests'), rpc('t_students')]); } catch (e) { return show(nav('tests'), h('p.notice', oops(e))); }
  const visible = rows.filter(t => !t.is_hidden), hidden = rows.filter(t => t.is_hidden), sample = rows.find(t => kindOf(t.content) === 'full');
  const slot = h('div');
  const make = { full: () => blankContent(sample.content), task: () => ({ kind: 'task', tracks: [], sections: {} }), material: () => ({ kind: 'material', blocks: [] }) };
  const about = { task: 'Складаєте самі: читання, аудіювання, письмо чи говоріння, скільки треба питань.', material: 'Текст, посилання, PDF, зображення чи презентація. Без питань і балів.', full: 'Порожній тест із чотирьох частин із будовою DELE B2. Інструкції вже стоять, у них варто поправити тему.' };
  const adding = () => slot.replaceChildren(h('section.card', h('h2', 'Що додати?'),
    form([h('div.kinds', ['task', 'material', sample && 'full'].filter(Boolean).map((k, i) => h('label.kind', h('input', { type: 'radio', name: 'kind', value: k, checked: i === 0 }), h('span', h('b', KINDS[k]), h('small', about[k]))))),
      field('Назва, яку побачить учень', { name: 'title', type: 'text', required: true, maxlength: 120, autocomplete: 'off' })], 'Створити', async f => {
      await edit(await rpc('t_create_test', { p_title: f.get('title'), p_content: make[f.get('kind')]() }));
    }, oops), h('button.linkbtn', { type: 'button', onclick: () => slot.replaceChildren() }, 'Скасувати')));
  show(nav('tests'), h('div.part-head', h('h1', 'Матеріали'), h('button.btn.small', { type: 'button', onclick: adding }, 'Додати')), slot,
    visible.map(t => {
      const lack = allLacks(material(t)), n = people.filter(p => p.attempts.some(a => a.test === t.id)).length;
      return h('section.card', h('p.soft', KINDS[kindOf(t.content)]), h('div.part-head', h('h2', t.title), h('span.state' + (lack ? '' : '.published'), lack ? 'не повний' : 'готовий')),
        lack && h('p.soft', 'Бракує: ' + lack), h('p', n ? 'Дано людям: ' + n : 'Ще нікому не дано', t.is_open && ', відкрито за кодом'),
        h('div.cta', h('button.btn.small', { onclick: () => edit(t.id) }, 'Редагувати'), h('button.btn.small.ghost', { onclick: () => edit(t.id, 'who') }, 'Дати учням')),
        danger('Прибрати зі списку', 'Зникне зі списку разом із роботами. Повернути можна будь-коли.', async () => { await rpc('t_hide_test', { p_test: t.id, p_on: true }); await tests(); }));
    }),
    !visible.length && h('p.notice', 'Тут порожньо. Натисніть «Додати».'),
    hidden.length > 0 && h('details', h('summary', 'Прибрані (' + hidden.length + ')'), h('ul.files', hidden.map(t => h('li', h('b', t.title), act('Повернути', async () => { await rpc('t_hide_test', { p_test: t.id, p_on: false }); await tests(); }, '.ghost'))))));
}

// Один матеріал: його вміст таким, як його бачить учень, і кому його дано.
async function edit(id, part) {
  let row, people, groups;
  try { const [rows, ppl, gr] = await Promise.all([rpc('t_tests'), rpc('t_students'), rpc('t_groups')]); row = rows.find(t => t.id === id); people = ppl; groups = gr; }
  catch (e) { return show(nav('tests'), h('p.notice', oops(e))); }
  const m = material(row), gaps = new Map();
  const started = people.filter(p => p.attempts.some(a => a.test === id && a.started)).length;
  const free = m.kind === 'task' && !started; // будову можна міняти, поки ніхто не почав
  const note = h('p.unsaved', { role: 'status' });
  const tabs = h('div.tabs', { role: 'group', 'aria-label': 'Розділи' }), stage = h('div.pane');
  const warn = h('p.notice');
  let heads = {}, marks = {}, now = part === 'who' ? 'who' : null;
  const refresh = () => {
    partsOf(m.content).forEach(s => {
      const l = lacks(m, s);
      if (marks[s]) marks[s].textContent = l.length ? 'бракує' : 'готово';
      if (heads[s]) heads[s].textContent = l.length ? 'Бракує: ' + l.join(', ') : 'Усе заповнено.';
    });
    if (marks.body) marks.body.textContent = allLacks(m) ? 'бракує' : 'готово';
    if (marks.who) marks.who.textContent = String(people.filter(p => p.attempts.some(a => a.test === id)).length);
    warn.textContent = allLacks(m) && 'Ще не все заповнено, і учень побачить це таким, як є зараз. Бракує: ' + allLacks(m) + '.';
    warn.hidden = !allLacks(m);
  };
  const touch = () => { unsaved = true; note.textContent = 'Є незбережені зміни'; delete note.dataset.warned; refresh(); };

  // ----- зміни будови -----
  // Номери питань ідуть підряд, ключі й позначки пропусків переїжджають разом із ними.
  const renumber = s => {
    const sec = m.content.sections[s];
    if (s !== 'oral') sec.tasks.forEach((t, i) => { t.title = sec.tasks.length > 1 ? 'Tarea ' + (i + 1) : 'Tarea'; });
    if (sec.total === undefined) return;
    const keys = {}; let n = 0;
    sec.tasks.flatMap(t => t.blocks).filter(b => b.items && ['choice', 'grid', 'gaps'].includes(b.t)).forEach(b => {
      if (b.t === 'gaps') { const text = b.p.join('\n'), at = q => (text.indexOf('[[' + q.n + ']]') + 1) || 1e9; b.items.sort((x, y) => at(x) - at(y)); }
      const moved = {};
      b.items.forEach(q => { const old = q.n; q.n = ++n; if (old) moved[old] = n; if (old && m.keys[s][old]) keys[n] = m.keys[s][old]; });
      if (b.t === 'gaps') b.p = b.p.map(p => p.replace(/\[\[(\d+)\]\]/g, (x, k) => moved[k] ? '[[' + moved[k] + ']]' : ''));
    });
    m.keys[s] = keys; sec.total = n;
  };
  const change = (s, fn) => { fn(); if (m.content.sections && m.content.sections[s]) renumber(s); touch(); const y = scrollY; build(); scrollTo(0, y); };
  const add = (label, fn) => h('button.btn.small.ghost', { type: 'button', onclick: fn }, '+ ' + label);
  const drop = (label, fn) => h('button.linkbtn', { type: 'button', onclick: fn }, label);
  const cross = (label, fn) => h('button.cross', { type: 'button', 'aria-label': label, title: label, onclick: fn }, '×');
  const cut = (list, x) => list.splice(list.indexOf(x), 1);

  // ----- поля -----
  const line = (o, k, label) => h('input.edit', { type: 'text', 'aria-label': label, placeholder: label, lang: 'es', value: o[k] || '', oninput: ev => { o[k] = ev.target.value; touch(); } });
  const area = (value, label, put, hint) => h('label.write', label, hint && h('span.soft', hint), h('textarea.edit', { lang: 'es', rows: Math.min(18, Math.max(3, Math.ceil(value.length / 75) + (value.match(/\n/g) || []).length)), value, oninput: ev => { put(ev.target.value); touch(); } }));
  const number = (o, k, label, min, max, each = 1) => h('label.write', label, h('input', { type: 'number', min, max, value: o[k] / each, oninput: ev => { o[k] = Math.round(+ev.target.value * each); touch(); } }));
  const paragraphs = b => v => { b.p = v.split(/\n\s*\n/).map(x => x.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean); if (!b.p.length) b.p = ['']; };
  const right = (s, n, v) => h('label.right', h('input', { type: 'radio', name: s + n, checked: m.keys[s][n] === v, onchange: () => { m.keys[s][n] = v; touch(); } }), h('b', v));
  // Прибраний варіант зсуває літери, тому правильну відповідь переносимо за ним.
  const dropOption = (s, o, i, ns) => change(s, () => {
    const letters = o.map(x => x[0]); o.splice(i, 1); o.forEach((x, j) => { x[0] = letters[j]; });
    ns.forEach(n => { const at = letters.indexOf(m.keys[s][n]); if (at === i) delete m.keys[s][n]; else if (at > i) m.keys[s][n] = letters[at - 1]; });
  });
  const optionRows = (s, q) => [q.o.map((o, i) => h('div.option', right(s, q.n, o[0]), line(o, 1, 'Варіант ' + o[0]), free && q.o.length > 2 && cross('Прибрати варіант ' + o[0], () => dropOption(s, q.o, i, [q.n])))),
    free && q.o.length < 6 && h('div', drop('+ варіант', () => change(s, () => q.o.push([LETTERS[q.o.length], '']))))];

  const block = (s, t, b) => {
    const gone = free && b.t !== 'letter' && h('div.blockhead', h('b', BLOCKS[b.t] ? BLOCKS[b.t][0] : ''), drop('Прибрати', () => change(s, () => cut(t.blocks, b))));
    const dropQ = q => free && b.items.length > 1 && cross('Прибрати питання ' + q.n, () => change(s, () => cut(b.items, q)));
    switch (b.t) {
      case 'text': return h('div.editbox', gone, typeof b.title === 'string' && line(b, 'title', b.opt ? 'Заголовок, якщо потрібен' : 'Заголовок тексту'), area(b.p.join('\n\n'), 'Текст', paragraphs(b), 'Абзаци розділяйте порожнім рядком.'));
      case 'list': return h('div.editbox', h('b', b.title), b.items.map(x => h('div.option', h('b', x[0]), line(x, 1, 'Фрагмент ' + x[0]))));
      case 'bullets': return h('div.editbox', gone, area(b.items.join('\n'), 'Пункти', v => { b.items = v.split('\n').map(x => x.trim()).filter(Boolean); if (!b.items.length) b.items = ['']; }, 'Кожен пункт з нового рядка.'));
      case 'choice': return h('div.group-box', gone, b.items.map(q => h('div.editbox', typeof q.h === 'string' && line(q, 'h', 'Підзаголовок'), h('div.option', h('b', q.n + '.'), line(q, 'q', 'Питання ' + q.n), dropQ(q)), optionRows(s, q))),
        free && h('div', add('питання', () => change(s, () => b.items.push(newQuestion())))));
      case 'grid': return h('div.editbox', gone, named(b) && [h('b', 'Варіанти'), b.o.map((o, i) => h('div.option', h('b', o[0]), line(o, 1, 'Підпис ' + o[0]), free && b.o.length > 2 && cross('Прибрати варіант ' + o[0], () => dropOption(s, b.o, i, b.items.map(q => q.n)))))],
        free && b.o.length < 8 && h('div', drop('+ варіант', () => change(s, () => b.o.push([LETTERS[b.o.length].toUpperCase(), ''])))),
        b.items.map(q => h('div.gridq', h('div.option', h('b', q.n + '.'), line(q, 'q', 'Питання ' + q.n), dropQ(q)), h('div.letters', b.o.map(([v]) => right(s, q.n, v))))),
        free && h('div', add('питання', () => change(s, () => b.items.push({ n: 0, q: '' })))));
      case 'gaps': {
        gaps.set(b, b.items ? b.items.map(q => '[[' + q.n + ']]').sort().join() : gapNumbers(b.p));
        const text = area(b.p.join('\n\n'), 'Текст із пропусками', paragraphs(b), free ? 'Поставте курсор туди, де має бути пропуск, і натисніть «+ пропуск».' : 'Позначки на кшталт [[11]] показують, де пропуск. Їх можна пересувати, але не видаляти.');
        const ta = text.lastChild;
        return [h('div.editbox', gone, line(b, 'title', b.opt ? 'Заголовок, якщо потрібен' : 'Заголовок тексту'), text,
          free && h('div', add('пропуск', () => change(s, () => {
            const at = ta.selectionStart, v = ta.value;
            paragraphs(b)(v.slice(0, at) + (at && !/\s$/.test(v.slice(0, at)) ? ' ' : '') + '[[9999]]' + (/^[\s.,;:!?]|^$/.test(v.slice(at)) ? '' : ' ') + v.slice(at));
            b.items.push({ n: 9999, q: '', o: newQuestion().o });
          })))),
          allQuestions({ tasks: [{ blocks: [b] }] }).length > 0 && h('div.editbox', allQuestions({ tasks: [{ blocks: [b] }] }).map(q => h('div.gridq', h('div.blockhead', h('b', 'Пропуск ' + q.n), free && drop('Прибрати', () => change(s, () => { cut(b.items, b.items.find(x => x.n === q.n)); }))), b.items ? optionRows(s, q) : h('div.letters', q.o.map(([v]) => right(s, q.n, v))))))];
      }
      default: return h('p.soft', 'Тут учень пише свій текст.');
    }
  };
  // Поле для файлу: кнопка або перетягування.
  const dropzone = ({ name, accept, has, state, put, extra, hint }) => {
    const box = h('div.drop');
    const draw = msg => box.replaceChildren(...[h('div', h('b', name), ' ', h('span.state' + (has() ? '.published' : ''), msg || state())),
      h('label.btn.small' + (has() ? '.ghost' : ''), has() ? 'Замінити файл' : 'Вибрати файл', h('input.sr', { type: 'file', accept, onchange: ev => send(ev.target.files[0]) })),
      has() && extra && extra(), h('span.soft', hint)].filter(Boolean));
    const send = async f => {
      if (!f) return;
      if (f.size > 50 * 1024 * 1024) return draw('файл понад 50 МБ');
      draw('завантажую…');
      const bad = await put(f);
      draw(bad); if (!bad) refresh();
    };
    box.ondragover = ev => { ev.preventDefault(); box.classList.add('over'); };
    box.ondragleave = () => box.classList.remove('over');
    box.ondrop = ev => { ev.preventDefault(); box.classList.remove('over'); send(ev.dataTransfer.files[0]); };
    draw();
    return box;
  };
  const audio = track => {
    const listen = h('div');
    return [dropzone({ name: 'Аудіо', accept: 'audio/*', hint: 'Або перетягніть файл сюди. До 50 МБ.', has: () => !m.noAudio.has(track), state: () => m.noAudio.has(track) ? 'немає' : 'додано',
      put: async f => {
        if (!f.type.startsWith('audio/')) return 'це не аудіофайл';
        const { error } = await sb.storage.from('audio').upload(id + '/' + track, f, { upsert: true, contentType: f.type });
        if (error) return 'не завантажилось';
        m.noAudio.delete(track); listen.replaceChildren();
      },
      extra: () => h('button.linkbtn', { type: 'button', onclick: async () => {
        const { data, error } = await sb.storage.from('audio').download(id + '/' + track);
        listen.replaceChildren(error ? 'Не завантажилось.' : h('audio', { controls: true, autoplay: true, src: URL.createObjectURL(data) }));
      } }, 'Прослухати') }), listen];
  };
  const section = s => {
    const sec = m.content.sections[s];
    heads[s] = h('p.soft');
    const kinds = sec.total === undefined ? ['text', 'bullets'] : ['text', 'choice', 'gaps', 'grid'];
    return [heads[s], h('div.numbers', number(sec, 'minutes', 'Час на частину, хвилин', 1, 180),
      m.kind === 'task' && s === 'escrita' && [number(sec.words, 0, 'Слів від', 1, 1000), number(sec.words, 1, 'Слів до', 1, 1000)],
      m.kind === 'task' && s === 'oral' && [number(sec, 'prep', 'Підготовка, хвилин', 0, 30, 60), number(sec, 'record', 'Запис, хвилин', 1, 10, 60)]),
      sec.tasks.some(t => t.track) && h('label.give', 'Скільки разів учень може ввімкнути кожен запис', h('select', { onchange: ev => { sec.plays = +ev.target.value; touch(); } }, h('option', { value: 2, selected: sec.plays !== 1 }, '2 рази'), h('option', { value: 1, selected: sec.plays === 1 }, '1 раз, повтор уже є в записі'))),
      sec.total > 0 && h('p.soft', 'Кружечок ліворуч від літери позначає правильну відповідь. Учень її не бачить.'),
      sec.tasks.map(t => h('section.card', s === 'oral' ? line(t, 'title', 'Тема завдання') : h('div.blockhead', h('h2', t.title), free && sec.tasks.length > 1 && drop('Прибрати завдання', () => change(s, () => cut(sec.tasks, t)))),
        t.track && audio(t.track),
        free && s !== 'oral' && h('div', t.track ? drop('Прибрати аудіо', () => change(s, () => { m.noAudio.delete(t.track); delete t.track; })) : drop('+ аудіо', () => change(s, () => { t.track = uid(); m.noAudio.add(t.track); }))),
        h('details', { open: true }, h('summary', 'Інструкція для учня'), area(t.intro, 'Інструкція', v => { t.intro = v; }), t.blocks.filter(b => typeof b.example === 'string').map(b => area(b.example, 'Приклад', v => { b.example = v; }))),
        t.blocks.map(b => block(s, t, b)),
        free && h('div.adders', h('span', 'Додати:'), kinds.map(k => add(BLOCKS[k][0].toLowerCase(), () => change(s, () => { const at = t.blocks.findIndex(b => b.t === 'letter'); t.blocks.splice(at < 0 ? t.blocks.length : at, 0, BLOCKS[k][1]()); })))))),
      free && h('div.adders', sec.total !== undefined && add('ще одне завдання', () => change(s, () => { const t = newTask(s); if (t.track) m.noAudio.add(t.track); sec.tasks.push(t); })),
        danger('Прибрати частину «' + NAMES[s] + '»', 'Усе в цій частині зітреться. Точно?', async () => change(s, () => { delete m.content.sections[s]; if (m.keys[s]) m.keys[s] = {}; now = null; })))];
  };
  // Матеріал без питань
  const body = () => {
    const list = m.content.blocks, names = { text: 'Текст', link: 'Посилання', file: 'Файл' };
    const make = { text: () => ({ t: 'text', opt: true, title: '', p: [''] }), link: () => ({ t: 'link', title: '', url: '' }), file: () => ({ t: 'file', name: '', path: '' }) };
    return h('section.card', !list.length && h('p', 'Додайте перший блок. Їх можна поєднувати як завгодно.'),
      list.map((b, i) => h('div.editbox', h('div.blockhead', h('b', names[b.t]), h('span.act', i > 0 && drop('Вище', () => change(null, () => list.splice(i - 1, 0, ...list.splice(i, 1)))), drop('Прибрати', () => change(null, () => cut(list, b))))),
        b.t === 'text' ? [line(b, 'title', 'Заголовок, якщо потрібен'), area(b.p.join('\n\n'), 'Текст', paragraphs(b), 'Абзаци розділяйте порожнім рядком.')]
          : b.t === 'link' ? [line(b, 'title', 'Назва посилання'), line(b, 'url', 'Адреса, починається з https://')]
          : dropzone({ name: 'Файл', accept: '.pdf,.doc,.docx,.ppt,.pptx,image/*,audio/*,video/mp4', hint: 'PDF, Word, PowerPoint, зображення, аудіо чи MP4. До 50 МБ.', has: () => !!b.path, state: () => b.name || 'немає',
            put: async f => {
              const path = id + '/' + uid();
              const { error } = await sb.storage.from('files').upload(path, f, { contentType: f.type });
              if (error) return isCode(error, 'mime') ? 'такий вид файлу не підходить' : 'не завантажилось';
              b.path = path; b.name = f.name; touch();
            } }))),
      h('div.adders', h('span', 'Додати:'), ['text', 'link', 'file'].map(k => add(names[k].toLowerCase(), () => change(null, () => list.push(make[k]()))))));
  };

  // ----- кому дати -----
  const who = () => {
    const list = h('ul.files'), teams = h('ul.files'), err = h('p.err', { role: 'alert' });
    const give = async fn => {
      err.textContent = '';
      try { await fn(); } catch (e) { err.textContent = oops(e); }
      try { [people, groups] = await Promise.all([rpc('t_students'), rpc('t_groups')]); } catch (e) { err.textContent = oops(e); }
      draw(); refresh();
    };
    const one = (ids, on) => give(() => rpc('t_assign', { p_test: id, p_users: ids, p_on: on }));
    const all = h('span');
    const draw = () => {
      const rest = people.filter(p => !p.is_teacher && !p.attempts.some(a => a.test === id));
      all.replaceChildren(...(rest.length > 1 ? [act('Дати всім учням (' + rest.length + ')', () => one(rest.map(p => p.id), true), '.ghost')] : []));
      teams.hidden = !groups.length;
      teams.replaceChildren(...groups.map(g => h('li', h('label.person', h('input', { type: 'checkbox', checked: g.tests.includes(id), onchange: ev => { ev.target.disabled = true; give(() => rpc('t_group_test', { p_group: g.id, p_test: id, p_on: ev.target.checked })); } }),
        h('span', h('b', g.name), h('small', 'група, учнів: ' + g.members.length))), h('span.state' + (g.tests.includes(id) ? '.published' : ''), g.tests.includes(id) ? 'дано групі' : 'не дано'))));
      list.replaceChildren(...people.map(p => {
        const a = p.attempts.find(x => x.test === id);
        return h('li', h('label.person', h('input', { type: 'checkbox', checked: !!a, disabled: !!a && (a.started || a.status !== 'in_progress'), onchange: ev => { ev.target.disabled = true; one([p.id], ev.target.checked); } }),
          h('span', h('b', p.name || p.email), h('small', p.email + (p.is_teacher ? ', викладач' : '')))), h('span.state' + (a ? '.published' : ''), STATE(a, m.kind)));
      }));
    };
    draw();
    return [warn, h('section.card', h('div.part-head', h('h2', 'Кому дати'), all),
      h('p', 'Поставте позначку біля групи чи учня, і матеріал одразу з’явиться в кабінеті. Код не потрібен.'), err, teams, list,
      h('p.soft', 'Немає потрібної людини? Надішліть їй адресу ' + new URL('./', location.href).href + '. Вона з’явиться тут, коли зареєструється й підтвердить пошту.')),
      h('details', h('summary', 'Відкрити для всіх, хто знає код'), h('section.card', h('p', 'Тоді це бачать усі зареєстровані, а відкрити можна лише з кодом.'),
        h('label.write', 'Код доступу', h('input', { type: 'text', value: m.code, minlength: 6, autocomplete: 'off', oninput: ev => { m.code = ev.target.value; touch(); } })),
        act(m.open ? 'Закрити вхід за кодом' : 'Відкрити за кодом', async () => { if (unsaved && !await save()) return; await rpc('t_set_open', { p_test: id, p_open: !m.open }); await edit(id, 'who'); }, '.ghost')))];
  };

  const save = async () => {
    const lost = [...gaps].find(([b, was]) => gapNumbers(b.p) !== was);
    if (lost) { note.textContent = 'У тексті «' + (lost[0].title || 'без назви') + '» мають бути всі позначки пропусків, кожна один раз: ' + lost[1].replace(/,/g, ' '); return false; }
    const secs = partsOf(m.content).map(s => m.content.sections[s]);
    if (secs.some(x => !(x.minutes >= 1 && x.minutes <= 180))) { note.textContent = 'Час на частину має бути від 1 до 180 хвилин.'; return false; }
    if (secs.some(x => x.record !== undefined && !(x.record >= 60 && x.prep >= 0 && x.minutes * 60 >= x.prep + x.record))) { note.textContent = 'Говоріння: підготовка й запис мають уміститися в час на частину.'; return false; }
    if (secs.some(x => x.words && !(x.words[0] >= 1 && x.words[1] >= x.words[0]))) { note.textContent = 'Письмо: перевірте кількість слів.'; return false; }
    if (m.kind === 'task') {
      secs.forEach(x => { const tr = x.tasks.filter(t => t.track).map(t => t.track); if (tr.length) x.tracks = tr; else delete x.tracks; });
      m.content.tracks = secs.flatMap(x => x.tracks || []);
    }
    await rpc('t_save_material', { p_test: id, p_title: m.title, p_code: m.code, p_content: m.content, p_keys: m.keys });
    unsaved = false; note.textContent = 'Збережено'; return true;
  };
  function build() {
    gaps.clear(); heads = {}; marks = {};
    const parts = partsOf(m.content), items = [...(m.kind === 'material' ? [['body', 'Вміст']] : parts.map(s => [s, NAMES[s]])), ['who', 'Кому дати']];
    if (!items.some(([k]) => k === now)) now = items[0][0] === 'who' ? (m.kind === 'task' ? 'new' : 'who') : items[0][0];
    const rest = free ? SECTIONS.filter(s => !parts.includes(s)) : [];
    // Усі частини будуємо одразу: перевірка пропусків має бачити й сховані.
    const panes = Object.fromEntries(items.map(([k]) => [k, h('div.pane', k === 'who' ? who() : k === 'body' ? body() : section(k))]));
    if (rest.length) panes.new = h('div.pane', h('section.card', h('h2', parts.length ? 'Додати частину' : 'З чого почнемо?'), h('p', 'Кожна частина має свій час. Можна зробити лише одну.'),
      h('div.cta', rest.map(s => h('button.btn.small.ghost', { type: 'button', onclick: () => change(s, () => { m.content.sections[s] = newSection(s); m.content.sections[s].tasks.forEach(t => { if (t.track) m.noAudio.add(t.track); }); now = s; }) }, NAMES[s])))));
    const pick = k => { now = k; Object.entries(panes).forEach(([x, p]) => { p.hidden = x !== k; }); [...tabs.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k)); };
    const tab = (k, name) => { const b = h('button', { type: 'button', onclick: () => pick(k) }, name); b.dataset.k = k; if (k !== 'new') b.append(marks[k] = h('small')); return b; };
    tabs.replaceChildren(...items.slice(0, -1).map(x => tab(...x)), ...(rest.length ? [tab('new', '+ Частина')] : []), tab('who', 'Кому дати'));
    stage.replaceChildren(...Object.values(panes));
    refresh(); pick(now);
  }
  show(nav('tests'), h('button.linkbtn', { onclick: guard(tests) }, 'До всіх матеріалів'),
    h('label.write.title', 'Назва', h('input', { type: 'text', maxlength: 120, value: m.title, oninput: ev => { m.title = ev.target.value; touch(); } })), h('p.soft', KINDS[m.kind]),
    started > 0 && h('p.notice', 'Це вже почали: ' + started + '. Тексти й відповіді можна виправляти, бали перерахуються самі. ' + (m.kind === 'task' ? 'Додавати й прибирати питання вже не можна.' : '')),
    tabs, stage, h('div.savebar', note, act('Зберегти', save)));
  build(); window.scrollTo(0, 0);
}

// ---------- групи й учні ----------
async function students() {
  let people, rows, groups;
  try { [people, rows, groups] = await Promise.all([rpc('t_students'), rpc('t_tests'), rpc('t_groups')]); } catch (e) { return show(nav('students'), h('p.notice', oops(e))); }
  const live = rows.filter(t => !t.is_hidden), err = h('p.err', { role: 'alert' }), y = scrollY;
  const run = async (name, args) => { err.textContent = ''; try { await rpc(name, args); await students(); scrollTo(0, y); } catch (e) { err.textContent = oops(e); err.scrollIntoView({ block: 'center' }); } };
  const choose = (label, list, fn) => list.length > 0 && h('label.give', label, h('select', { onchange: ev => { if (ev.target.value) { ev.target.disabled = true; fn(ev.target.value); } } }, h('option', { value: '' }, 'Виберіть…'), list.map(([v, l]) => h('option', { value: v }, l))));
  const who = p => p.name || p.email, slot = h('div');
  const adding = () => slot.replaceChildren(h('section.card', h('h2', 'Нова група'), form([field('Назва групи', { name: 'name', type: 'text', required: true, maxlength: 80, autocomplete: 'off', placeholder: 'Наприклад: п’ятниця 18:00' })], 'Створити', async f => { await rpc('t_save_group', { p_id: null, p_name: f.get('name') }); await students(); }, oops), h('button.linkbtn', { type: 'button', onclick: () => slot.replaceChildren() }, 'Скасувати')));
  show(nav('students'), h('div.part-head', h('h1', 'Групи й учні'), h('button.btn.small', { type: 'button', onclick: adding }, 'Додати групу')), slot, err,
    groups.map(g => h('section.card.student', h('div.blockhead', h('h2', g.name), h('span.soft', 'учнів: ' + g.members.length)),
      h('ul.chips', people.filter(p => g.members.includes(p.id)).map(p => h('li', who(p), h('button.cross', { type: 'button', 'aria-label': 'Прибрати з групи: ' + who(p), title: 'Прибрати з групи', onclick: () => run('t_group_member', { p_group: g.id, p_user: p.id, p_on: false }) }, '×')))),
      h('ul.files', live.filter(t => g.tests.includes(t.id)).map(t => h('li', h('span', t.title), h('button.linkbtn', { type: 'button', onclick: () => run('t_group_test', { p_group: g.id, p_test: t.id, p_on: false }) }, 'Забрати')))),
      h('div.gives', choose('Додати учня', people.filter(p => !p.is_teacher && !g.members.includes(p.id)).map(p => [p.id, who(p)]), v => run('t_group_member', { p_group: g.id, p_user: v, p_on: true })),
        choose('Дати всій групі', live.filter(t => !g.tests.includes(t.id)).map(t => [t.id, t.title]), v => run('t_group_test', { p_group: g.id, p_test: v, p_on: true }))),
      h('details', h('summary', 'Змінити групу'), h('div.gives', form([field('Назва групи', { name: 'name', type: 'text', required: true, maxlength: 80, value: g.name, autocomplete: 'off' })], 'Перейменувати', async f => { await rpc('t_save_group', { p_id: g.id, p_name: f.get('name') }); await students(); }, oops),
        danger('Видалити групу', 'Учні й дані їм матеріали лишаться. Видалити?', async () => { await rpc('t_delete_group', { p_id: g.id }); await students(); }))))),
    groups.length > 0 && h('p.soft', 'Хто приєднається до групи пізніше, одразу отримає все, що їй дано.'),
    h('h2', 'Усі учні'), h('p.soft', 'Тут усі, хто зареєструвався й підтвердив пошту. Адреса для нових учнів: ' + new URL('./', location.href).href),
    people.map(p => h('section.card.student', h('div', h('b', who(p)), h('small.soft', [p.email, p.is_teacher && 'викладач', ...groups.filter(g => g.members.includes(p.id)).map(g => 'група «' + g.name + '»')].filter(Boolean).join(', '))),
      h('ul.files', p.attempts.map(a => [a, live.find(t => t.id === a.test)]).filter(([, t]) => t).map(([a, t]) => h('li', h('span', t.title), h('span.act', h('span.state' + (a.status === 'published' ? '.published' : ''), STATE(a, kindOf(t.content))),
        a.started ? h('button.linkbtn', { type: 'button', onclick: () => work(a.id) }, 'Відкрити роботу') : h('button.linkbtn', { type: 'button', onclick: () => run('t_assign', { p_test: t.id, p_users: [p.id], p_on: false }) }, 'Забрати'))))),
      h('div.gives', choose('Дати', live.filter(t => !p.attempts.some(a => a.test === t.id)).map(t => [t.id, t.title]), v => run('t_assign', { p_test: v, p_users: [p.id], p_on: true })),
        !p.is_teacher && choose('Додати в групу', groups.filter(g => !g.members.includes(p.id)).map(g => [g.id, g.name]), v => run('t_group_member', { p_group: v, p_user: p.id, p_on: true }))))),
    !people.length && h('p.notice', 'Ще ніхто не зареєструвався.'));
}

(async () => {
  if (!sb) return show(h('p.notice', 'Supabase ще не підключено: заповніть config.js.'));
  const out = document.getElementById('logout');
  out.textContent = 'Вийти';
  out.onclick = guard(async () => { await sb.auth.signOut(); out.hidden = true; login(); });
  const { data } = await sb.auth.getSession();
  data.session ? list() : login();
})();
