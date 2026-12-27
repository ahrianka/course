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
  : isCode(e, 'empty_title') ? 'Дайте тесту назву.'
  : isCode(e, 'already_started') ? 'Учень уже почав цей тест, тому забрати його не можна.'
  : isCode(e, 'not confirmed') ? 'Спершу підтвердьте пошту за посиланням із листа.'
  : isCode(e, 'Invalid login') ? 'Пошта або пароль не збігаються.'
  : 'Не вийшло. Перевірте інтернет і спробуйте ще раз.';
const graded = a => a.scores.escrita.points !== null && a.scores.oral.points !== null;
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
    h('button', { type: 'button', 'aria-pressed': on === 'students', onclick: guard(students) }, 'Учні'));
}

function login(msg) {
  show(h('section.auth', h('h1', 'Панель викладача'), msg && h('p.notice', msg),
    form([field('Пошта', { name: 'email', type: 'email', required: true, autocomplete: 'email' }), field('Пароль', { name: 'pass', type: 'password', required: true, autocomplete: 'current-password' })], 'Увійти', async f => {
      const { error } = await sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('pass') });
      if (error) throw error;
      list();
    }, oops), h('a.linkbtn', { href: './#haslo' }, 'Не пам’ятаю пароля')));
}

async function list() {
  let rows;
  try { rows = (await rpc('t_attempts')).filter(a => a.started); } catch (e) { return login(oops(e)); }
  document.getElementById('logout').hidden = false;
  const ready = rows.filter(a => a.status === 'submitted' && graded(a));
  show(nav('list'), h('div.part-head', h('h1', 'Роботи'),
    ready.length > 0 && act('Опублікувати всі перевірені (' + ready.length + ')', async () => { await rpc('t_publish', { p_attempts: ready.map(a => a.id), p_on: true }); await list(); })),
    h('p.soft', 'Учень не бачить жодних балів, доки ви не опублікуєте результат.'),
    rows.length ? h('div.scroll', h('table.grid', h('thead', h('tr', ['Учень', 'Тест', 'Стан', ...SECTIONS.map(s => NAMES[s]), 'Разом', ''].map(x => h('th', x)))),
      h('tbody', rows.map(a => h('tr', h('td', h('b', a.name || a.email), h('small', a.email)), h('td', a.test),
        h('td', h('span.state.' + a.status, a.status === 'in_progress' ? 'проходить, ' + a.done + ' з 4' : a.status === 'submitted' && graded(a) ? 'перевірено, не опубліковано' : STATUS[a.status])),
        SECTIONS.map(s => h('td', pts(a.scores[s].points))), h('td', h('b', pts(a.scores.total))),
        h('td', h('button.btn.small' + (a.status === 'submitted' && !graded(a) ? '' : '.ghost'), { onclick: () => work(a.id) }, a.status === 'submitted' && !graded(a) ? 'Перевірити' : 'Відкрити')))))))
      : h('p.notice', 'Робіт ще немає. Вони з’являться, щойно учень почне тест. Дати тест можна в розділі «Учні».'));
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
  const save = async () => { await rpc('t_save_grade', { p_attempt: id, p_escrita: grade.escrita, p_oral: grade.oral, p_escrita_comment: comments.escrita.value, p_oral_comment: comments.oral.value }); unsaved = false; note.textContent = 'Збережено'; };
  const full = () => ['escrita', 'oral'].every(s => Object.keys(grade[s]).length === 4);
  show(nav('list'), h('button.linkbtn', { onclick: guard(list) }, 'До списку робіт'), h('h1', d.name || d.email), h('p.soft', d.email + ', ' + STATUS[d.status]),
    d.status === 'in_progress' && h('div.notice', h('p', 'Учень ще не закінчив. Якщо він уже не продовжуватиме, закрийте роботу, і її можна буде оцінити.'), danger('Закрити роботу', 'Непройдені частини отримають 0 за автоматичні питання. Закрити?', async () => { if (unsaved) await save(); await rpc('t_close_attempt', { p_attempt: id }); await work(id); })),
    manual('escrita', letter ? [h('p.soft', 'Слів: ' + words(letter) + ', потрібно 100–120'), h('p.pre', { lang: 'es' }, letter)] : h('p.notice', 'Листа немає.')),
    manual('oral', [rec ? slot : h('p.notice', 'Запису немає.'), h('p.soft', 'Тут лише монолог. Розмову на 3 хвилини проведіть наживо й урахуйте в оцінці.')]),
    auto('lectura'), auto('auditiva'),
    h('div.savebar', note, act('Зберегти оцінку', save, '.ghost'),
      d.status === 'submitted' && act('Зберегти й показати учневі', async () => {
        if (!full()) { note.textContent = 'Поставте всі критерії за письмо й говоріння.'; return; }
        await save(); await rpc('t_publish', { p_attempts: [id], p_on: true }); await list();
      }),
      d.status === 'published' && act('Сховати результат від учня', async () => { if (unsaved) await save(); await rpc('t_publish', { p_attempts: [id], p_on: false }); await work(id); }, '.ghost')));
  window.scrollTo(0, 0);
}

// ---------- матеріали ----------
const gapNumbers = p => (p.join(' ').match(/\[\[\d+\]\]/g) || []).sort().join();
// Усі тексти блоку як пари «об'єкт, ключ»: так ми рахуємо порожні й очищаємо їх для нового тесту.
function textSlots(b) {
  const at = (o, ...keys) => keys.filter(k => typeof o[k] === 'string').map(k => [o, k]);
  const options = o => o.map(x => [x, 1]);
  switch (b.t) {
    case 'text': return at(b, 'title');
    case 'list': return [...at(b, 'title'), ...b.items.map(x => [x, 1])];
    case 'choice': return b.items.flatMap(q => [...at(q, 'h', 'q'), ...options(q.o)]);
    case 'grid': return [...at(b, 'example'), ...b.items.flatMap(q => at(q, 'q')), ...(b.o.length < 5 ? options(b.o) : [])];
    case 'gaps': return [...at(b, 'title'), ...(b.items || []).flatMap(q => options(q.o))];
    default: return [];
  }
}
const isEmpty = b => (b.t === 'bullets' ? !b.items.join('').trim() : b.p && !b.p.join('').replace(/\[\[\d+\]\]/g, '').trim());
// Чого бракує в частині: порожні тексти, відповіді, аудіо.
function lacks(m, s) {
  const sec = m.content.sections[s], blocks = sec.tasks.flatMap(t => t.blocks), out = [];
  const names = sec.tasks.filter(t => !t.title.trim()).length;
  const texts = blocks.flatMap(textSlots).filter(([o, k]) => !o[k].trim()).length + blocks.filter(isEmpty).length + names;
  const keys = sec.total ? allQuestions(sec).filter(q => !m.keys[s][q.n]).length : 0;
  const audio = sec.tasks.filter(t => t.track && m.noAudio.has(t.track)).length;
  if (texts) out.push('порожніх полів: ' + texts);
  if (keys) out.push('відповідей: ' + keys);
  if (audio) out.push('аудіо: ' + audio);
  return out;
}
const allLacks = m => SECTIONS.map(s => [s, lacks(m, s)]).filter(([, l]) => l.length).map(([s, l]) => NAMES[s] + ' (' + l.join(', ') + ')').join('; ');
const material = t => ({ id: t.id, title: t.title, code: t.access_code, open: t.is_open, content: structuredClone(t.content),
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
const STATE = a => !a ? 'не дано' : a.status !== 'in_progress' ? (a.status === 'published' ? 'результат опубліковано' : 'чекає перевірки') : a.started ? 'проходить' : 'дано, ще не почато';

async function tests() {
  let rows, people;
  try { [rows, people] = await Promise.all([rpc('t_tests'), rpc('t_students')]); } catch (e) { return show(nav('tests'), h('p.notice', oops(e))); }
  const visible = rows.filter(t => !t.is_hidden), hidden = rows.filter(t => t.is_hidden);
  const slot = h('div');
  const adding = () => slot.replaceChildren(h('section.card', h('h2', 'Новий тест'),
    h('p', 'З’явиться порожній тест із будовою DELE B2: ті самі завдання й кількість питань. Вам лишиться вставити тексти, позначити відповіді й додати аудіо. Інструкції вже стоять, у них варто поправити тему.'),
    form([field('Назва, яку побачить учень', { name: 'title', type: 'text', required: true, maxlength: 120, autocomplete: 'off' })], 'Створити', async f => {
      const id = await rpc('t_create_test', { p_title: f.get('title'), p_content: blankContent(rows[0].content) });
      await edit(id, 'lectura');
    }, oops), h('button.linkbtn', { type: 'button', onclick: () => slot.replaceChildren() }, 'Скасувати')));
  show(nav('tests'), h('div.part-head', h('h1', 'Матеріали'), rows.length > 0 && h('button.btn.small', { type: 'button', onclick: adding }, 'Додати тест')), slot,
    visible.map(t => {
      const lack = allLacks(material(t)), n = people.filter(p => p.attempts.some(a => a.test === t.id)).length;
      return h('section.card', h('div.part-head', h('h2', t.title), h('span.state' + (lack ? '' : '.published'), lack ? 'не повний' : 'готовий')),
        lack && h('p.soft', 'Бракує: ' + lack), h('p', n ? 'Дано людям: ' + n : 'Ще нікому не дано', t.is_open && ', відкрито за кодом'),
        h('div.cta', h('button.btn.small', { onclick: () => edit(t.id, 'lectura') }, 'Редагувати'), h('button.btn.small.ghost', { onclick: () => edit(t.id, 'who') }, 'Дати учням')),
        danger('Прибрати зі списку', 'Тест зникне зі списку, його роботи теж. Повернути можна будь-коли.', async () => { await rpc('t_hide_test', { p_test: t.id, p_on: true }); await tests(); }));
    }),
    !visible.length && h('p.notice', 'Тут порожньо. Додайте перший тест.'),
    hidden.length > 0 && h('details', h('summary', 'Прибрані (' + hidden.length + ')'), h('ul.files', hidden.map(t => h('li', h('b', t.title), act('Повернути', async () => { await rpc('t_hide_test', { p_test: t.id, p_on: false }); await tests(); }, '.ghost'))))));
}

// Один тест: чотири частини такими, як їх бачить учень, і список учнів.
async function edit(id, part) {
  let row, people;
  try { const [rows, ppl] = await Promise.all([rpc('t_tests'), rpc('t_students')]); row = rows.find(t => t.id === id); people = ppl; }
  catch (e) { return show(nav('tests'), h('p.notice', oops(e))); }
  const m = material(row), gaps = new Map();
  const note = h('p.unsaved', { role: 'status' });
  const tabs = h('div.tabs', { role: 'group', 'aria-label': 'Частини тесту' });
  const refresh = () => [...SECTIONS, 'who'].forEach((s, i) => {
    const l = s === 'who' ? [] : lacks(m, s), n = people.filter(p => p.attempts.some(a => a.test === id)).length;
    tabs.children[i].lastChild.textContent = s === 'who' ? String(n) : l.length ? 'бракує' : 'готово';
    if (s !== 'who') heads[s].textContent = l.length ? 'Бракує: ' + l.join(', ') : 'Усе заповнено.';
    warn.textContent = allLacks(m) && 'Тест ще не повний. Учень побачить його таким, як він є зараз. Бракує: ' + allLacks(m) + '.';
    warn.hidden = !allLacks(m);
  });
  const touch = () => { unsaved = true; note.textContent = 'Є незбережені зміни'; delete note.dataset.warned; refresh(); };
  const heads = Object.fromEntries(SECTIONS.map(s => [s, h('p.soft')])), warn = h('p.notice');

  const line = (o, k, label) => h('input.edit', { type: 'text', 'aria-label': label, placeholder: label, lang: 'es', value: o[k] || '', oninput: ev => { o[k] = ev.target.value; touch(); } });
  const area = (value, label, put, hint) => h('label.write', label, hint && h('span.soft', hint), h('textarea.edit', { lang: 'es', rows: Math.min(18, Math.max(3, Math.ceil(value.length / 75) + (value.match(/\n/g) || []).length)), value, oninput: ev => { put(ev.target.value); touch(); } }));
  const paragraphs = b => v => { b.p = v.split(/\n\s*\n/).map(x => x.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean); if (!b.p.length) b.p = ['']; };
  const right = (s, n, v, label) => h('label.right', h('input', { type: 'radio', name: s + n, checked: m.keys[s][n] === v, onchange: () => { m.keys[s][n] = v; touch(); } }), h('b', v), label && h('span', label));
  const optionRows = (s, q) => q.o.map(o => h('div.option', right(s, q.n, o[0]), line(o, 1, 'Варіант ' + o[0])));

  const block = (s, b) => {
    switch (b.t) {
      case 'text': return h('div.editbox', typeof b.title === 'string' && line(b, 'title', 'Заголовок тексту'), area(b.p.join('\n\n'), 'Текст', paragraphs(b), 'Абзаци розділяйте порожнім рядком.'));
      case 'list': return h('div.editbox', h('b', b.title), b.items.map(x => h('div.option', h('b', x[0]), line(x, 1, 'Фрагмент ' + x[0]))));
      case 'bullets': return h('div.editbox', area(b.items.join('\n'), 'Пункти', v => { b.items = v.split('\n').map(x => x.trim()).filter(Boolean); if (!b.items.length) b.items = ['']; }, 'Кожен пункт з нового рядка.'));
      case 'choice': return b.items.map(q => h('div.editbox', typeof q.h === 'string' && line(q, 'h', 'Підзаголовок'), h('div.option', h('b', q.n + '.'), line(q, 'q', 'Питання ' + q.n)), optionRows(s, q)));
      case 'grid': {
        // У завданні з фрагментами варіанти лише літери, підписів немає.
        return h('div.editbox', b.o.length < 5 && [h('b', 'Варіанти'), b.o.map(o => h('div.option', h('b', o[0]), line(o, 1, 'Підпис ' + o[0])))],
          b.items.map(q => h('div.gridq', h('div.option', h('b', q.n + '.'), line(q, 'q', 'Питання ' + q.n)), h('div.letters', b.o.map(([v]) => right(s, q.n, v))))));
      }
      case 'gaps': {
        gaps.set(b, gapNumbers(b.p));
        return [h('div.editbox', line(b, 'title', 'Заголовок тексту'), area(b.p.join('\n\n'), 'Текст із пропусками', paragraphs(b), 'Позначки на кшталт [[11]] показують, де пропуск. Їх можна пересувати, але не видаляти.')),
          h('div.editbox', allQuestions({ tasks: [{ blocks: [b] }] }).map(q => h('div.gridq', h('b', 'Пропуск ' + q.n), b.items ? optionRows(s, q) : h('div.letters', q.o.map(([v]) => right(s, q.n, v))))))];
      }
      default: return h('p.soft', 'Тут учень пише свій лист.');
    }
  };
  const audio = track => {
    const box = h('div.drop'), listen = h('div');
    const draw = msg => {
      const has = !m.noAudio.has(track);
      box.replaceChildren(h('div', h('b', 'Аудіо'), ' ', h('span.state' + (has ? '.published' : ''), msg || (has ? 'додано' : 'немає'))),
        h('label.btn.small' + (has ? '.ghost' : ''), has ? 'Замінити файл' : 'Вибрати файл', h('input.sr', { type: 'file', accept: 'audio/*', onchange: ev => put(ev.target.files[0]) })),
        has && h('button.linkbtn', { type: 'button', onclick: async () => {
          const { data, error } = await sb.storage.from('audio').download(id + '/' + track);
          listen.replaceChildren(error ? 'Не завантажилось.' : h('audio', { controls: true, autoplay: true, src: URL.createObjectURL(data) }));
        } }, 'Прослухати'), h('span.soft', 'Або перетягніть файл сюди. До 50 МБ.'), listen);
    };
    const put = async f => {
      if (!f) return;
      if (!f.type.startsWith('audio/')) return draw('це не аудіофайл');
      if (f.size > 50 * 1024 * 1024) return draw('файл понад 50 МБ');
      draw('завантажую…'); listen.replaceChildren();
      const { error } = await sb.storage.from('audio').upload(id + '/' + track, f, { upsert: true, contentType: f.type });
      if (error) return draw('не завантажилось');
      m.noAudio.delete(track); draw(); refresh();
    };
    box.ondragover = ev => { ev.preventDefault(); box.classList.add('over'); };
    box.ondragleave = () => box.classList.remove('over');
    box.ondrop = ev => { ev.preventDefault(); box.classList.remove('over'); put(ev.dataTransfer.files[0]); };
    draw();
    return box;
  };
  const section = s => {
    const sec = m.content.sections[s];
    return h('div.pane', heads[s],
      h('label.write', 'Час на частину, хвилин', h('input', { type: 'number', min: 1, max: 180, value: sec.minutes, oninput: ev => { sec.minutes = +ev.target.value; touch(); } })),
      sec.total && h('p.soft', 'Кружечок ліворуч від літери позначає правильну відповідь. Учень її не бачить.'),
      sec.tasks.map(t => h('section.card', s === 'oral' ? line(t, 'title', 'Тема завдання') : h('h2', t.title), t.track && audio(t.track),
        h('details', { open: true }, h('summary', 'Інструкція для учня'), area(t.intro, 'Інструкція', v => { t.intro = v; }), t.blocks.filter(b => typeof b.example === 'string').map(b => area(b.example, 'Приклад', v => { b.example = v; }))),
        t.blocks.map(b => block(s, b)))));
  };

  const who = () => {
    const list = h('ul.files'), err = h('p.err', { role: 'alert' });
    const give = async (ids, on) => {
      err.textContent = '';
      try { await rpc('t_assign', { p_test: id, p_users: ids, p_on: on }); } catch (e) { err.textContent = oops(e); }
      try { people = await rpc('t_students'); } catch (e) { err.textContent = oops(e); }
      draw(); refresh();
    };
    const all = h('span');
    const draw = () => {
      const free = people.filter(p => !p.is_teacher && !p.attempts.some(a => a.test === id));
      all.replaceChildren(...(free.length > 1 ? [act('Дати всім учням (' + free.length + ')', () => give(free.map(p => p.id), true), '.ghost')] : []));
      list.replaceChildren(...people.map(p => {
        const a = p.attempts.find(x => x.test === id);
        return h('li', h('label.person', h('input', { type: 'checkbox', checked: !!a, disabled: !!a && (a.started || a.status !== 'in_progress'), onchange: ev => { ev.target.disabled = true; give([p.id], ev.target.checked); } }),
          h('span', h('b', p.name || p.email), h('small', p.email + (p.is_teacher ? ', викладач' : '')))), h('span.state' + (a ? '.published' : ''), STATE(a)));
      }));
    };
    draw();
    return h('div.pane', warn, h('section.card', h('div.part-head', h('h2', 'Кому дати тест'), all),
      h('p', 'Поставте позначку біля учня, і тест одразу з’явиться в його кабінеті. Код не потрібен.'), err, list,
      h('p.soft', 'Немає потрібної людини? Надішліть їй адресу ' + new URL('./', location.href).href + '. Вона з’явиться тут, коли зареєструється й підтвердить пошту.')),
      h('details', h('summary', 'Відкрити для всіх, хто знає код'), h('section.card', h('p', 'Тоді тест бачать усі зареєстровані, а почати його можна лише з кодом.'),
        h('label.write', 'Код доступу', h('input', { type: 'text', value: m.code, minlength: 6, autocomplete: 'off', oninput: ev => { m.code = ev.target.value; touch(); } })),
        act(m.open ? 'Закрити вхід за кодом' : 'Відкрити за кодом', async () => { if (unsaved && !await save()) return; await rpc('t_set_open', { p_test: id, p_open: !m.open }); await edit(id, 'who'); }, '.ghost'))));
  };

  const save = async () => {
    const lost = [...gaps].find(([b, was]) => gapNumbers(b.p) !== was);
    if (lost) { note.textContent = 'У тексті «' + (lost[0].title || 'без назви') + '» мають бути всі позначки пропусків, кожна один раз: ' + lost[1].replace(/,/g, ' '); return false; }
    if (SECTIONS.some(s => !(m.content.sections[s].minutes >= 1 && m.content.sections[s].minutes <= 180))) { note.textContent = 'Час на частину має бути від 1 до 180 хвилин.'; return false; }
    await rpc('t_save_material', { p_test: id, p_title: m.title, p_code: m.code, p_content: m.content, p_keys: m.keys });
    unsaved = false; note.textContent = 'Збережено'; return true;
  };
  const panes = [...SECTIONS.map(section), who()];
  const pick = i => { panes.forEach((p, j) => { p.hidden = i !== j; }); [...tabs.children].forEach((b, j) => b.setAttribute('aria-pressed', i === j)); };
  tabs.append(...[...SECTIONS.map(s => NAMES[s]), 'Кому дати'].map((x, i) => h('button', { type: 'button', onclick: () => pick(i) }, x, h('small'))));
  const started = people.filter(p => p.attempts.some(a => a.test === id && a.started)).length;
  show(nav('tests'), h('button.linkbtn', { onclick: guard(tests) }, 'До всіх матеріалів'),
    h('label.write.title', 'Назва тесту', h('input', { type: 'text', maxlength: 120, value: m.title, oninput: ev => { m.title = ev.target.value; touch(); } })),
    started > 0 && h('p.notice', 'Цей тест уже почали: ' + started + '. Якщо виправити відповідь, бали всіх робіт перерахуються самі, зокрема вже опублікованих.'),
    tabs, panes, h('div.savebar', note, act('Зберегти', save)));
  refresh(); pick(part === 'who' ? 4 : SECTIONS.indexOf(part)); window.scrollTo(0, 0);
}

// ---------- учні ----------
async function students() {
  let people, rows;
  try { [people, rows] = await Promise.all([rpc('t_students'), rpc('t_tests')]); } catch (e) { return show(nav('students'), h('p.notice', oops(e))); }
  const live = rows.filter(t => !t.is_hidden), err = h('p.err', { role: 'alert' });
  const give = async (p, test, on) => { err.textContent = ''; try { await rpc('t_assign', { p_test: test, p_users: [p.id], p_on: on }); await students(); } catch (e) { err.textContent = oops(e); } };
  show(nav('students'), h('h1', 'Учні'), h('p.soft', 'Тут усі, хто зареєструвався й підтвердив пошту. Адреса для нових учнів: ' + new URL('./', location.href).href), err,
    people.map(p => {
      const free = live.filter(t => !p.attempts.some(a => a.test === t.id));
      return h('section.card.student', h('div', h('b', p.name || p.email), h('small.soft', p.email + (p.is_teacher ? ', викладач' : ''))),
        h('ul.files', p.attempts.map(a => [a, live.find(t => t.id === a.test)]).filter(([, t]) => t).map(([a, t]) => h('li', h('span', t.title), h('span.act', h('span.state' + (a.status === 'published' ? '.published' : ''), STATE(a)),
          a.started ? h('button.linkbtn', { type: 'button', onclick: () => work(a.id) }, 'Відкрити роботу') : h('button.linkbtn', { type: 'button', onclick: () => give(p, t.id, false) }, 'Забрати'))))),
        free.length > 0 ? h('label.give', 'Дати тест', h('select', { onchange: ev => { if (ev.target.value) { ev.target.disabled = true; give(p, ev.target.value, true); } } }, h('option', { value: '' }, 'Виберіть…'), free.map(t => h('option', { value: t.id }, t.title)))) : null);
    }), !people.length && h('p.notice', 'Ще ніхто не зареєструвався.'));
}

(async () => {
  if (!sb) return show(h('p.notice', 'Supabase ще не підключено: заповніть config.js.'));
  const out = document.getElementById('logout');
  out.textContent = 'Вийти';
  out.onclick = guard(async () => { await sb.auth.signOut(); out.hidden = true; login(); });
  const { data } = await sb.auth.getSession();
  data.session ? list() : login();
})();
