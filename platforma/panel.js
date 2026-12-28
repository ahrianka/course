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
const oops = e => isCode(e, 'not_teacher_user') ? T('Ця людина вже не викладач. Оновіть сторінку.')
  : isCode(e, 'not_admin') ? T('Це може зробити лише адміністратор.')
  : isCode(e, 'not_yours') ? T('Це стосується учнів не з вашої групи, тому змінити може лише адміністратор.')
  : isCode(e, 'not_teacher') ? T('Цей акаунт не має доступу викладача.')
  : isCode(e, 'test_incomplete') ? T('Спершу додайте всі ключі й аудіо.')
  : isCode(e, 'not_graded') ? T('Результат уже опубліковано, тому всі критерії мають бути заповнені.')
  : isCode(e, 'access_code') ? T('Код має містити щонайменше 6 символів.')
  : isCode(e, 'empty_title') ? T('Потрібна назва.')
  : isCode(e, 'locked') ? T('Хтось щойно почав це завдання, тому кількість питань уже не змінити. Оновіть сторінку.')
  : isCode(e, 'already_started') ? T('Учень уже почав цей тест, тому забрати його не можна.')
  : isCode(e, 'not confirmed') ? T('Спершу підтвердьте пошту за посиланням із листа.')
  : isCode(e, 'Invalid login') ? T('Пошта або пароль не збігаються.')
  : T('Не вийшло. Перевірте інтернет і спробуйте ще раз.');
// Публікує й просить сервер надіслати учням лист. Повертає, що показати викладачеві.
async function publish(ids) {
  await rpc('t_publish', { p_attempts: ids, p_on: true });
  try {
    const { data, error } = await sb.functions.invoke('notify-result', { body: { attempts: ids } });
    if (error) throw error;
    if (data.off) return T('Результат опубліковано. Лист не надіслано: пошту ще не підключено.');
    return data.failed ? T('Результат опубліковано, але листів не надіслано: ') + data.failed + '.' : data.sent ? T('Результат опубліковано, учневі надіслано лист.') : T('Результат опубліковано.');
  } catch (e) { return T('Результат опубліковано, але лист надіслати не вдалося.'); }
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
function nav(on) {
  const bar = document.getElementById('nav');
  bar.hidden = !on; section = on || '';
  bar.replaceChildren(...[['list', T('Роботи'), list], ['tests', T('Матеріали'), tests], ['students', T('Групи й учні'), students]].map(([k, name, go]) =>
    h('button', { type: 'button', 'aria-current': on === k ? 'page' : 'false', onclick: guard(go) }, name)));
  return null;
}
const back = (label, fn) => h('button.back', { type: 'button', onclick: guard(fn) }, label);

function login(msg) {
  nav();
  show(h('section.auth', h('h1', T('Панель викладача')), msg && h('p.notice', msg),
    form([field(T('Пошта'), { name: 'email', type: 'email', required: true, autocomplete: 'email' }), field(T('Пароль'), { name: 'pass', type: 'password', required: true, autocomplete: 'current-password' })], T('Увійти'), async f => {
      const { error } = await sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('pass') });
      if (error) throw error;
      list();
    }, oops), h('a.linkbtn', { href: './#haslo' }, T('Не пам’ятаю пароля'))));
}

const day = d => d ? new Date(d).toLocaleString(LANG, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
let team = ''; // вибрана група в списку робіт
async function list(msg) {
  let rows, groups;
  try { [me, rows, groups] = await Promise.all([rpc('t_me'), rpc('t_attempts'), rpc('t_groups')]); }
  catch (e) { return isCode(e, 'not_teacher') ? location.replace('./') : login(oops(e)); }
  const g = groups.find(x => x.id === team);
  rows = rows.filter(a => a.started && (!g || g.members.includes(a.user)));
  document.getElementById('logout').hidden = false;
  const ready = rows.filter(a => a.status === 'submitted' && a.graded);
  show(nav('list'), h('div.part-head', h('h1', T('Роботи')),
    ready.length > 1 && act(T('Опублікувати всі перевірені (') + ready.length + ')', async () => { await list(await publish(ready.map(a => a.id))); })),
    typeof msg === 'string' && h('p.notice', { role: 'status' }, msg),
    groups.length > 0 && rows.length + team.length > 0 && h('label.give', T('Група'), h('select', { onchange: ev => { team = ev.target.value; list(); } }, h('option', { value: '' }, T('усі')), groups.map(x => h('option', { value: x.id, selected: x.id === team }, x.name)))),
    [[T('Треба перевірити'), a => a.status === 'submitted' && !a.graded, T('Перевірити')], [T('Перевірено, учень ще не бачить'), a => a.status === 'submitted' && a.graded, T('Відкрити'), T('Відкрийте роботу й покажіть результат учневі.')],
      [T('Проходять зараз'), a => a.status === 'in_progress', T('Відкрити')], [T('Результат видно учневі'), a => a.status === 'published', T('Відкрити')]].map(([name, is, label, hint]) => {
      const some = rows.filter(is);
      return some.length > 0 && h('section.rows', h('h2', name, h('span.n', String(some.length))), hint && h('p.soft', hint), some.map(a => h('article.item',
        h('div.whom', h('b', a.name || a.email), h('small', a.email)),
        h('div.what', h('span', a.test), h('small', a.status === 'in_progress' ? T('пройдено частин: ') + a.done + T(' з ') + a.parts.length : T('здано ') + day(a.submitted_at))),
        h('dl.points', SECTIONS.filter(x => a.parts.includes(x)).map(x => h('div', h('dt', NAMES[x]), h('dd', pts(a.scores[x].points)))),
          a.scores.total !== null && h('div', h('dt', T('Разом')), h('dd', h('b', pts(a.scores.total)), a.scores.max !== 100 && ' / ' + a.scores.max))),
        h('button.btn.small' + (label === T('Перевірити') ? '' : '.ghost'), { onclick: () => work(a.id) }, label))));
    }),
    !rows.length && h('div.empty', h('h2', team ? T('У цій групі робіт ще немає') : T('Робіт ще немає')), h('p', T('Вони з’являться, щойно учень почне завдання.')), h('button.btn.small', { type: 'button', onclick: guard(students) }, T('Дати завдання учням'))),
    rows.length > 0 && h('p.soft', T('Бали за письмо й говоріння учень бачить після публікації. Завдання без них перевіряються самі, результат видно одразу.')));
}

async function work(id) {
  let d;
  try { d = await rpc('t_attempt', { p_attempt: id }); } catch (e) { return show(nav('list'), h('p.notice', oops(e))); }
  const g = d.grade || { escrita: {}, oral: {}, escrita_comment: '', oral_comment: '' };
  const S = d.sections, live = d.scores;
  const grade = { escrita: { ...g.escrita }, oral: { ...g.oral } };
  const note = h('p.unsaved', { role: 'status' });
  const touch = () => { unsaved = true; note.textContent = T('Є незбережені зміни'); delete note.dataset.warned; };
  const comments = {};

  const reset = s => S[s] && danger(T('Дати пройти ще раз'), T('Відповіді цієї частини зітруться. Точно?'), async () => { await rpc('t_reset_section', { p_attempt: id, p_section: s }); unsaved = false; await work(id); });
  const auto = s => {
    const ans = S[s] ? S[s].answers : {}, key = d.keys[s] || {};
    return h('section.card', h('div.part-head', h('h2', NAMES[s]), h('p', h('b', pts(live[s].points)), ' / 25')), h('p', T('Правильно ') + live[s].correct + T(' з ') + live[s].total + T(', перевірено автоматично')),
      h('ol.marks', allQuestions(d.content.sections[s]).sort((a, b) => a.n - b.n).map(q => { const ok = ans[q.n] && ans[q.n] === key[q.n]; return h('li' + (ok ? '.ok' : '.no'), h('b', String(q.n)), h('span', ans[q.n] || T('немає')), h('span', ok ? T('так') : T('ключ ') + (key[q.n] || '?'))); })), reset(s));
  };
  const manual = (s, body) => {
    const sum = h('b');
    const upd = () => { const v = [1, 2, 3, 4].map(i => grade[s]['c' + i]); sum.textContent = v.every(x => x !== undefined) ? pts(+(v.reduce((a, b) => a + b, 0) / 12 * 25).toFixed(2)) : '–'; };
    upd();
    comments[s] = h('textarea', { rows: 4, maxlength: 5000, value: g[s + '_comment'], oninput: touch });
    return h('section.card', h('div.part-head', h('h2', NAMES[s]), h('p', sum, ' / 25')), h('div.grading', h('div.answer', body), h('div.marksheet', h('div.criteria', CRITERIA[s].map((c, i) => h('fieldset.q.row', h('legend', c), h('div', [0, 1, 2, 3].map(v => h('label.pick', h('input', { type: 'radio', name: s + i, checked: grade[s]['c' + (i + 1)] === v, onchange: () => { grade[s]['c' + (i + 1)] = v; upd(); touch(); } }), h('b', String(v)))))))),
      h('p.soft', T('2 відповідає рівню B2.')), h('label.write', T('Коментар для учня'), comments[s]))), reset(s));
  };
  const letter = S.escrita && S.escrita.answers.text, letters = S.escrita && S.escrita.answers.texts;
  const spoken = S.oral ? S.oral.answers.recordings || (S.oral.answers.recording ? [{ path: S.oral.answers.recording, seconds: S.oral.answers.seconds }] : []) : [];
  const listen = ({ path, seconds, title }) => {
    const slot = h('div');
    slot.append(T('Завантажую запис…'));
    sb.storage.from('recordings').download(path).then(({ data, error }) => {
      if (error) return slot.replaceChildren(T('Запис не завантажився. Оновіть сторінку.'));
      const a = h('audio', { controls: true, src: URL.createObjectURL(data) });
      // Chrome не пише тривалість у webm: стрибок у кінець змушує плеєр її порахувати.
      a.onloadedmetadata = () => { if (a.duration === Infinity) { a.currentTime = 1e7; a.ontimeupdate = () => { a.ontimeupdate = null; a.currentTime = 0; }; } };
      slot.replaceChildren(a, h('p.soft', T('Тривалість: ') + clock(seconds || 0)));
    });
    return [title && h('h3', title), slot];
  };
  const has = s => !!d.content.sections[s], byHand = ['escrita', 'oral'].filter(has), said = s => comments[s] ? comments[s].value : '';
  const save = async () => { await rpc('t_save_grade', { p_attempt: id, p_escrita: grade.escrita, p_oral: grade.oral, p_escrita_comment: said('escrita'), p_oral_comment: said('oral') }); unsaved = false; note.textContent = T('Збережено'); };
  const full = () => byHand.every(s => Object.keys(grade[s]).length === 4);
  show(nav('list'), back(T('Усі роботи'), list), h('div.part-head', h('div', h('h1', d.name || d.email), h('p.soft', d.email)), h('span.state.' + d.status, STATUS[d.status])),
    h('dl.points.big', SECTIONS.filter(x => d.content.sections[x]).map(x => h('div', h('dt', NAMES[x]), h('dd', pts(live[x].points), h('small', ' / 25')))), live.total !== null && h('div', h('dt', T('Разом')), h('dd', pts(live.total), h('small', ' / ' + live.max)))),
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
  keys: { lectura: { ...t.keys.lectura }, auditiva: { ...t.keys.auditiva } }, noAudio: new Set(t.missing.audio) });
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
  oral: { ...EMPTY, min: 10, prep: 180, record: 150, make: () => ({ intro: '', blocks: [text()] }) }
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

async function tests() {
  let rows, people;
  try { [rows, people] = await Promise.all([rpc('t_tests'), rpc('t_students')]); } catch (e) { return show(nav('tests'), h('p.notice', oops(e))); }
  const visible = rows.filter(t => !t.is_hidden), hidden = rows.filter(t => t.is_hidden);
  const slot = h('div');
  const make = { exam: fullExam, task: () => ({ kind: 'task', tracks: [], sections: {} }), material: () => ({ kind: 'material', blocks: [] }) };
  const about = { task: T('Одне чи кілька завдань на вибір: будь-яка Tarea з DELE B2 або своє.'), material: T('Текст, посилання, PDF, зображення чи презентація. Без питань і балів.'), exam: T('Усі 14 завдань справжнього екзамену з інструкціями й часом. Лишається вписати тексти, питання й додати аудіо.') };
  const adding = () => slot.replaceChildren(h('section.card', h('h2', T('Що додати?')),
    form([h('div.kinds', ['task', 'exam', 'material'].map((k, i) => h('label.kind', h('input', { type: 'radio', name: 'kind', value: k, checked: i === 0 }), h('span', h('b', k === 'exam' ? KINDS.full : KINDS[k]), h('small', about[k]))))),
      field(T('Назва, яку побачить учень'), { name: 'title', type: 'text', required: true, maxlength: 120, autocomplete: 'off' })], T('Створити'), async f => {
      await edit(await rpc('t_create_test', { p_title: f.get('title'), p_content: make[f.get('kind')]() }));
    }, oops), h('button.linkbtn', { type: 'button', onclick: () => slot.replaceChildren() }, T('Скасувати'))));
  show(nav('tests'), h('div.part-head', h('h1', T('Матеріали')), h('button.btn.small', { type: 'button', onclick: adding }, T('Додати'))), slot,
    visible.length > 0 && h('section.rows', visible.map(t => {
      const lack = allLacks(material(t)), n = people.filter(p => p.attempts.some(a => a.test === t.id)).length;
      return h('article.item.stuff', h('div.whom', h('button.name', { type: 'button', onclick: () => edit(t.id) }, t.title), h('small', KINDS[kindOf(t.content)])),
        h('div.what', h('span', h('span.state' + (lack ? '' : '.published'), lack ? T('не готово') : T('готово'))), lack && h('small', T('Бракує: ') + lack)),
        h('div.what', h('span', n ? T('Дано людям: ') + n : T('Нікому не дано')), t.is_open && h('small', T('відкрито за кодом'))),
        h('div.does', h('button.btn.small.ghost', { type: 'button', onclick: () => edit(t.id) }, T('Редагувати')), h('button.btn.small.ghost', { type: 'button', onclick: () => edit(t.id, 'who') }, T('Дати учням')),
          danger(T('Прибрати'), T('Зникне зі списку разом із роботами. Повернути можна будь-коли.'), async () => { await rpc('t_hide_test', { p_test: t.id, p_on: true }); await tests(); })));
    })),
    !visible.length && h('div.empty', h('h2', T('Матеріалів ще немає')), h('p', T('Натисніть «Додати» й виберіть: завдання, повний тест чи файл для учнів.'))),
    hidden.length > 0 && h('details', h('summary', T('Прибрані (') + hidden.length + ')'), h('ul.files', hidden.map(t => h('li', h('b', t.title), act(T('Повернути'), async () => { await rpc('t_hide_test', { p_test: t.id, p_on: false }); await tests(); }, '.ghost'))))));
}

// Один матеріал: його вміст таким, як його бачить учень, і кому його дано.
async function edit(id, part) {
  let row, people, groups;
  try { const [rows, ppl, gr] = await Promise.all([rpc('t_tests'), rpc('t_students'), rpc('t_groups')]); row = rows.find(t => t.id === id); people = ppl; groups = gr; }
  catch (e) { return show(nav('tests'), h('p.notice', oops(e))); }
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
    if (marks.who) marks.who.textContent = String(people.filter(p => p.attempts.some(a => a.test === id)).length);
    warn.textContent = allLacks(m) && T('Ще не все заповнено, і учень побачить це таким, як є зараз. Бракує: ') + allLacks(m) + '.';
    warn.hidden = !allLacks(m);
  };
  const touch = () => { unsaved = true; note.textContent = T('Є незбережені зміни'); delete note.dataset.warned; refresh(); };

  // ----- зміни будови -----
  const renumber = s => { const keys = renumberSection(m.content, s, m.keys[s]); if (m.keys[s]) m.keys[s] = keys; };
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
        return h('div.editbox', gone || h('b', b.title), gone && line(b, 'title', T('Заголовок, якщо потрібен')), b.items.map((x, i) => h('div.option', h('b', x[0]), line(x, 1, T('Варіант ') + x[0]), free && b.items.length > 2 && cross(T('Прибрати варіант ') + x[0], () => dropOption(s, b.items, i, linked())))),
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
        free && h('div', add(T('питання'), () => change(s, () => b.items.push(newQuestion())))));
      case 'grid': return h('div.editbox', gone, named(b) && [h('b', T('Варіанти')), b.o.map((o, i) => h('div.option', h('b', o[0]), line(o, 1, T('Підпис ') + o[0]), free && b.o.length > 2 && cross(T('Прибрати варіант ') + o[0], () => dropOption(s, b.o, i, b.items.map(q => q.n)))))],
        free && !b.from && b.o.length < 10 && h('div', drop(T('+ варіант'), () => change(s, () => b.o.push([LETTERS[b.o.length].toUpperCase(), ''])))),
        b.items.map(q => h('div.gridq', h('div.option', h('b', q.n + '.'), line(q, 'q', T('Питання ') + q.n), dropQ(q)), h('div.letters', b.o.map(([v]) => right(s, q.n, v))))),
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
      if (f.size > 50 * 1024 * 1024) return draw(T('файл понад 50 МБ'));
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
        const { error } = await sb.storage.from('files').upload(path, f, { contentType: f.type });
        if (error) return T('не завантажилось');
        b.path = path; b.name = 'imagen.' + kind; touch(); draw();
      } })];
  };
  const audio = track => {
    const listen = h('div');
    return [dropzone({ name: T('Аудіо'), accept: 'audio/*', hint: T('Або перетягніть файл сюди. До 50 МБ.'), has: () => !m.noAudio.has(track), state: () => m.noAudio.has(track) ? T('немає') : T('додано'),
      put: async f => {
        if (!f.type.startsWith('audio/')) return T('це не аудіофайл');
        const { error } = await sb.storage.from('audio').upload(id + '/' + track, f, { upsert: true, contentType: f.type });
        if (error) return T('не завантажилось');
        m.noAudio.delete(track); listen.replaceChildren();
      },
      extra: () => h('button.linkbtn', { type: 'button', onclick: async () => {
        const { data, error } = await sb.storage.from('audio').download(id + '/' + track);
        listen.replaceChildren(error ? T('Не завантажилось.') : h('audio', { controls: true, autoplay: true, src: URL.createObjectURL(data) }));
      } }, T('Прослухати')) }), listen];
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
              const { error } = await sb.storage.from('files').upload(path, f, { contentType: f.type });
              if (error) return isCode(error, 'mime') ? T('такий вид файлу не підходить') : T('не завантажилось');
              b.path = path; b.name = f.name; touch();
            } }))),
      h('div.adders', h('span', T('Додати:')), ['text', 'link', 'file'].map(k => add(names[k].toLowerCase(), () => change(null, () => list.push(make[k]()))))));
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
      all.replaceChildren(...(rest.length > 1 ? [act(T('Дати всім учням (') + rest.length + ')', () => one(rest.map(p => p.id), true), '.ghost')] : []));
      teams.hidden = !groups.length;
      teams.replaceChildren(...groups.map(g => h('li', h('label.person', h('input', { type: 'checkbox', checked: g.tests.includes(id), onchange: ev => { ev.target.disabled = true; give(() => rpc('t_group_test', { p_group: g.id, p_test: id, p_on: ev.target.checked })); } }),
        h('span', h('b', g.name), h('small', T('група, учнів: ') + g.members.length))), h('span.state' + (g.tests.includes(id) ? '.published' : '.none'), g.tests.includes(id) ? T('дано групі') : T('не дано')))));
      list.replaceChildren(...people.map(p => {
        const a = p.attempts.find(x => x.test === id);
        return h('li', h('label.person', h('input', { type: 'checkbox', checked: !!a, disabled: !!a && (a.started || a.status !== 'in_progress'), onchange: ev => { ev.target.disabled = true; one([p.id], ev.target.checked); } }),
          h('span', h('b', p.name || p.email), h('small', p.email + (p.is_teacher ? T(', викладач') : p.access ? '' : T(', доступ закрито'))))), h('span.state' + (a ? '.published' : '.none'), STATE(a, m.kind)));
      }));
    };
    draw();
    return [warn, h('section.card', h('div.part-head', h('h2', T('Кому дати')), all),
      h('p', T('Поставте позначку біля групи чи учня, і матеріал одразу з’явиться в кабінеті. Код не потрібен.')), err, teams, list,
      h('p.soft', me.is_admin ? T('Немає потрібної людини? Надішліть їй адресу ') + new URL('./', location.href).href + T('. Вона з’явиться тут, коли зареєструється й підтвердить пошту.') : T('Тут лише учні ваших груп. Додати людину в групу може адміністратор.'))),
      me.is_admin && h('details', h('summary', T('Відкрити для всіх, хто знає код')), h('section.card', h('p', T('Тоді це бачать усі зареєстровані, а відкрити можна лише з кодом.')),
        h('label.write', T('Код доступу'), h('input', { type: 'text', value: m.code, minlength: 6, autocomplete: 'off', oninput: ev => { m.code = ev.target.value; touch(); } })),
        act(m.open ? T('Закрити вхід за кодом') : T('Відкрити за кодом'), async () => { if (unsaved && !await save()) return; await rpc('t_set_open', { p_test: id, p_open: !m.open }); await edit(id, 'who'); }, '.ghost')))];
  };

  const save = async () => {
    const lost = [...gaps].find(([b, ns]) => ns.some(n => !b.p.join().includes('[[' + n + ']]')));
    if (lost) { note.textContent = T('У тексті «') + (lost[0].title || T('без назви')) + T('» не всі пропуски на місці. Поставте їх кнопками під текстом.'); return false; }
    const secs = partsOf(m.content).map(s => m.content.sections[s]);
    if (secs.some(x => !(x.minutes >= 1 && x.minutes <= 180))) { note.textContent = T('Час на частину має бути від 1 до 180 хвилин.'); return false; }
    if (secs.some(x => { if (x.prep === undefined) return false; const r = x.tasks.map(t => t.record || x.record); return !(r.every(v => v >= 60) && x.prep >= 0 && x.minutes * 60 >= x.prep + r.reduce((a, b) => a + b, 0)); })) { note.textContent = T('Говоріння: підготовка й запис мають уміститися в час на частину.'); return false; }
    if (secs.some(x => x.words && !(x.words[0] >= 1 && x.words[1] >= x.words[0]))) { note.textContent = T('Письмо: перевірте кількість слів.'); return false; }
    if (m.kind === 'task') listTracks(m.content);
    await rpc('t_save_material', { p_test: id, p_title: m.title, p_code: m.code, p_content: m.content, p_keys: m.keys });
    unsaved = false; note.textContent = T('Збережено'); return true;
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
    h('label.write.title', KINDS[m.kind], h('input', { type: 'text', maxlength: 120, value: m.title, oninput: ev => { m.title = ev.target.value; touch(); } })), 
    started > 0 && h('p.notice', T('Це вже почали: ') + started + T('. Тексти й відповіді можна виправляти, бали перерахуються самі. ') + (m.kind === 'task' ? T('Додавати й прибирати питання вже не можна.') : '')),
    h('div.editor', tabs, stage), h('div.savebar', note, act(T('Зберегти'), save)));
  build(); window.scrollTo(0, 0);
}

// ---------- групи й учні ----------
const opened = new Set(); // чиї рядки розгорнуто, щоб після дії вони не згорталися
async function students() {
  let people, rows, groups;
  try { [people, rows, groups] = await Promise.all([rpc('t_students'), rpc('t_tests'), rpc('t_groups')]); } catch (e) { return show(nav('students'), h('p.notice', oops(e))); }
  const live = rows.filter(t => !t.is_hidden), err = h('p.err', { role: 'alert' }), y = scrollY;
  const run = async (name, args) => { err.textContent = ''; try { await rpc(name, args); await students(); scrollTo(0, y); } catch (e) { err.textContent = oops(e); err.scrollIntoView({ block: 'center' }); } };
  const choose = (label, list, fn) => list.length > 0 && h('label.give', h('select', { 'aria-label': label, onchange: ev => { if (ev.target.value) { ev.target.disabled = true; fn(ev.target.value); } } }, h('option', { value: '' }, '+ ' + label), list.map(([v, l]) => h('option', { value: v }, l))));
  const who = p => p.name || p.email, slot = h('div'), admin = me.is_admin, teachers = people.filter(p => p.is_teacher), shut = people.filter(p => !p.is_teacher && !p.access);
  const adding = () => slot.replaceChildren(h('section.card', h('h2', T('Нова група')), form([field(T('Назва групи'), { name: 'name', type: 'text', required: true, maxlength: 80, autocomplete: 'off', placeholder: T('Наприклад: п’ятниця 18:00') })], T('Створити'), async f => { const g = await rpc('t_save_group', { p_id: null, p_name: f.get('name') }); if (teachers.length === 1) await rpc('t_group_teacher', { p_group: g, p_teacher: teachers[0].id }); await students(); }, oops), h('button.linkbtn', { type: 'button', onclick: () => slot.replaceChildren() }, T('Скасувати'))));
  const rowOf = p => {
    const mine = p.attempts.map(a => [a, live.find(t => t.id === a.test)]).filter(([, t]) => t), wait = mine.filter(([a]) => a.status === 'submitted').length;
    const box = h('details.person-row', { open: opened.has(p.id), ontoggle: ev => { ev.target.open ? opened.add(p.id) : opened.delete(p.id); } },
      h('summary', h('span.whom', h('b', who(p)), h('small', p.email)),
        h('span.tags', p.is_admin ? h('span.state.none', T('адміністратор')) : p.is_teacher && h('span.state.none', T('викладач')), !p.is_teacher && !p.access && h('span.state', T('доступ закрито')), groups.filter(g => g.members.includes(p.id)).map(g => h('span.state.none', g.name)), wait > 0 && h('span.state', T('чекає перевірки: ') + wait)),
        h('span.soft', mine.length ? T('завдань: ') + mine.length : T('нічого не дано'))),
      h('ul.files', mine.map(([a, t]) => h('li', h('span', t.title), h('span.act', h('span.state' + (a.status === 'published' ? '.published' : a.started ? '' : '.none'), STATE(a, kindOf(t.content))),
        a.started ? h('button.linkbtn', { type: 'button', onclick: () => work(a.id) }, T('Відкрити роботу')) : h('button.linkbtn', { type: 'button', onclick: () => run('t_assign', { p_test: t.id, p_users: [p.id], p_on: false }) }, T('Забрати')))))),
      h('div.gives', choose(T('Дати завдання'), live.filter(t => !p.attempts.some(a => a.test === t.id)).map(t => [t.id, t.title]), v => run('t_assign', { p_test: v, p_users: [p.id], p_on: true })),
        admin && !p.is_teacher && choose(T('Додати в групу'), groups.filter(g => !g.members.includes(p.id)).map(g => [g.id, g.name]), v => run('t_group_member', { p_group: v, p_user: p.id, p_on: true }))),
      admin && !p.is_admin && h('div.rights', p.is_teacher ? danger(T('Забрати права викладача'), T('Людина більше не бачитиме панелі, а її групи лишаться без викладача. Забрати?'), () => run('t_set_teacher', { p_user: p.id, p_on: false }))
        : [p.access ? danger(T('Закрити доступ'), T('Учень не зможе відкривати завдання й матеріали. Роботи й бали збережуться. Закрити?'), () => run('t_set_access', { p_users: [p.id], p_on: false })) : h('button.btn.small', { type: 'button', onclick: () => run('t_set_access', { p_users: [p.id], p_on: true }) }, T('Відкрити доступ')),
          danger(T('Зробити викладачем'), T('Людина зможе створювати завдання й перевіряти роботи своїх груп. Дати права?'), () => run('t_set_teacher', { p_user: p.id, p_on: true }))]));
    box.dataset.find = (who(p) + ' ' + p.email).toLowerCase();
    return box;
  };
  const everyone = h('div', people.map(rowOf));
  show(nav('students'), h('div.part-head', h('h1', T('Групи й учні')), admin && h('button.btn.small', { type: 'button', onclick: adding }, T('Додати групу'))), slot, err,
    admin && shut.length > 0 && h('section.rows', h('div.part-head', h('h2', T('Чекають доступу'), h('span.n', String(shut.length))), shut.length > 1 && danger(T('Відкрити всім'), T('Відкрити доступ усім у цьому списку?'), () => run('t_set_access', { p_users: shut.map(p => p.id), p_on: true }))),
      h('p.soft', T('Поки доступ закритий, людина бачить лише повідомлення, що кабінет ще не відкрито.')), shut.map(p => h('article.item', h('div.whom', h('b', who(p)), h('small', p.email)), h('button.btn.small', { type: 'button', onclick: () => run('t_set_access', { p_users: [p.id], p_on: true }) }, T('Відкрити доступ'))))),
    !admin && !groups.length && h('div.empty', h('h2', T('У вас ще немає групи')), h('p', T('Групу й учнів вам призначає адміністратор. Завдання можна створювати вже зараз.'))),
    groups.length > 0 && h('div.teams', groups.map(g => h('section.card.student', h('div.blockhead', h('h2', g.name), h('span.soft', T('учнів: ') + g.members.length)),
      admin && h('label.give', T('Викладач'), h('select', { onchange: ev => { ev.target.disabled = true; run('t_group_teacher', { p_group: g.id, p_teacher: ev.target.value || null }); } }, h('option', { value: '' }, T('не призначено')), teachers.map(p => h('option', { value: p.id, selected: p.id === g.teacher }, who(p))))),
      h('h3', T('Учні')), h('ul.chips', people.filter(p => g.members.includes(p.id)).map(p => h('li' + (admin ? '' : '.plain'), who(p), admin && h('button.cross', { type: 'button', 'aria-label': T('Прибрати з групи: ') + who(p), title: T('Прибрати з групи'), onclick: () => run('t_group_member', { p_group: g.id, p_user: p.id, p_on: false }) }, '×')))),
      admin && h('div.gives', choose(T('Додати учня'), people.filter(p => !p.is_teacher && !g.members.includes(p.id)).map(p => [p.id, who(p)]), v => run('t_group_member', { p_group: g.id, p_user: v, p_on: true }))),
      h('h3', T('Що дано групі')), h('ul.files', live.filter(t => g.tests.includes(t.id)).map(t => h('li', h('span', t.title), h('button.linkbtn', { type: 'button', onclick: () => run('t_group_test', { p_group: g.id, p_test: t.id, p_on: false }) }, T('Забрати'))))),
      h('div.gives', choose(T('Дати всій групі'), live.filter(t => !g.tests.includes(t.id)).map(t => [t.id, t.title]), v => run('t_group_test', { p_group: g.id, p_test: v, p_on: true }))),
      admin && h('details', h('summary', T('Змінити групу')), h('div.gives', form([field(T('Назва групи'), { name: 'name', type: 'text', required: true, maxlength: 80, value: g.name, autocomplete: 'off' })], T('Перейменувати'), async f => { await rpc('t_save_group', { p_id: g.id, p_name: f.get('name') }); await students(); }, oops),
        danger(T('Видалити групу'), T('Учні й дані їм матеріали лишаться. Видалити?'), async () => { await rpc('t_delete_group', { p_id: g.id }); await students(); })))))),
    groups.length > 0 && h('p.soft', T('Хто приєднається до групи пізніше, одразу отримає все, що їй дано.')),
    people.length > 0 && h('section.rows', h('div.part-head', h('h2', admin ? T('Усі люди') : T('Мої учні'), h('span.n', String(people.length))),
      people.length > 7 && h('input.edit.find', { type: 'search', placeholder: T('Знайти за ім’ям чи поштою'), 'aria-label': T('Знайти учня'), oninput: ev => { const v = ev.target.value.trim().toLowerCase(); [...everyone.children].forEach(x => { x.hidden = !x.dataset.find.includes(v); }); } })), everyone),
    admin && h('p.soft', T('Немає потрібної людини? Надішліть їй адресу '), h('b', new URL('./', location.href).href), T('. Вона з’явиться тут, коли зареєструється й підтвердить пошту.')),
    !people.length && h('p.notice', T('Ще ніхто не зареєструвався.')));
}

(async () => {
  if (!sb) return show(h('p.notice', T('Supabase ще не підключено: заповніть config.js.')));
  const out = document.getElementById('logout');
  out.textContent = T('Вийти');
  out.onclick = guard(async () => { await sb.auth.signOut(); me = null; team = ''; out.hidden = true; login(); });
  const { data } = await sb.auth.getSession();
  if (!data.session) return login();
  const go = { tests, students }[cameBack];
  if (!go) return list();
  try { me = await rpc('t_me'); } catch (e) { return list(); }
  out.hidden = false; go();
})();
