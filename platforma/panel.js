// Панель викладача: перевірка робіт, публікація балів, ключі й аудіо тесту.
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
const confirmLeave = () => { const n = document.querySelector('.unsaved'); if (!n || n.dataset.warned) return true; n.dataset.warned = '1'; n.textContent = 'Оцінку не збережено. Натисніть ще раз, щоб вийти без збереження.'; n.scrollIntoView({ block: 'center' }); return false; };

function nav(on) {
  return h('nav.tabs', { 'aria-label': 'Розділи' },
    h('button', { type: 'button', 'aria-pressed': on === 'list', onclick: guard(list) }, 'Роботи'),
    h('button', { type: 'button', 'aria-pressed': on === 'tests', onclick: guard(tests) }, 'Тест, ключі й аудіо'));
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
  try { rows = await rpc('t_attempts'); } catch (e) { return login(oops(e)); }
  document.getElementById('logout').hidden = false;
  const ready = rows.filter(a => a.status === 'submitted' && graded(a));
  show(nav('list'), h('div.part-head', h('h1', 'Роботи'),
    ready.length > 0 && act('Опублікувати всі перевірені (' + ready.length + ')', async () => { await rpc('t_publish', { p_attempts: ready.map(a => a.id), p_on: true }); await list(); })),
    h('p.soft', 'Учень не бачить жодних балів, доки ви не опублікуєте результат.'),
    rows.length ? h('div.scroll', h('table.grid', h('thead', h('tr', ['Учень', 'Стан', ...SECTIONS.map(s => NAMES[s]), 'Разом', ''].map(x => h('th', x)))),
      h('tbody', rows.map(a => h('tr', h('td', h('b', a.name || a.email), h('small', a.email)),
        h('td', h('span.state.' + a.status, a.status === 'in_progress' ? 'проходить, ' + a.done + ' з 4' : a.status === 'submitted' && graded(a) ? 'перевірено, не опубліковано' : STATUS[a.status])),
        SECTIONS.map(s => h('td', pts(a.scores[s].points))), h('td', h('b', pts(a.scores.total))),
        h('td', h('button.btn.small' + (a.status === 'submitted' && !graded(a) ? '' : '.ghost'), { onclick: () => work(a.id) }, a.status === 'submitted' && !graded(a) ? 'Перевірити' : 'Відкрити')))))))
      : h('p.notice', 'Робіт ще немає. Вони з’являться, щойно хтось відкриє тест.'));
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

async function tests() {
  let rows;
  try { rows = await rpc('t_tests'); } catch (e) { return show(nav('tests'), h('p.notice', oops(e))); }
  show(nav('tests'), h('h1', 'Тест, ключі й аудіо'), rows.map(t => {
    const lack = Object.values(t.missing.keys).reduce((a, b) => a + b, 0), ok = !lack && !t.missing.audio.length;
    const keys = { lectura: { ...t.keys.lectura }, auditiva: { ...t.keys.auditiva } };
    const code = h('input', { type: 'text', value: t.access_code, minlength: 6, autocomplete: 'off' }), saved = h('p.soft', { role: 'status' });
    const tracks = ['auditiva', 'escrita'].map(s => t.content.sections[s]).flatMap(s => s.tasks.filter(x => x.track).map(x => [x.track, x.title, s.words ? 'Письмо: новина про автобуси' : 'Аудіювання, ' + x.title]));
    return h('section.card', h('h2', t.title),
      h('p', h('span.state' + (t.is_open ? '.published' : ''), t.is_open ? 'Тест відкрито' : 'Тест закрито'), !ok && ' Бракує ключів: ' + lack + ', аудіо: ' + t.missing.audio.length),
      act(t.is_open ? 'Закрити тест для нових учнів' : 'Відкрити тест', async () => { await rpc('t_set_open', { p_test: t.id, p_open: !t.is_open }); await tests(); }, t.is_open ? '.ghost' : ''),
      h('h3', 'Аудіо'), h('ul.files', tracks.map(([k, , label]) => {
        const st = h('span.state' + (t.missing.audio.includes(k) ? '' : '.published'), t.missing.audio.includes(k) ? 'немає' : 'є');
        return h('li', h('label', h('b', label), h('input', { type: 'file', accept: 'audio/*', onchange: async ev => {
          const f = ev.target.files[0]; if (!f) return;
          st.textContent = 'завантажую…';
          const { error } = await sb.storage.from('audio').upload(t.id + '/' + k, f, { upsert: true, contentType: f.type || 'audio/mpeg' });
          if (error) { st.textContent = f.size > 50 * 1024 * 1024 ? 'файл понад 50 МБ' : 'не завантажилось'; return; }
          await tests();
        } })), st);
      })),
      h('h3', 'Ключі'), ['lectura', 'auditiva'].map(s => h('div', h('p', NAMES[s]), h('div.keys', allQuestions(t.content.sections[s]).sort((a, b) => a.n - b.n).map(q => h('label', String(q.n), h('select', { onchange: ev => { if (ev.target.value) keys[s][q.n] = ev.target.value; else delete keys[s][q.n]; saved.textContent = 'Є незбережені зміни'; } }, h('option', { value: '' }, '–'), q.o.map(([v]) => h('option', { value: v, selected: keys[s][q.n] === v }, v)))))))),
      h('p.soft', 'Якщо виправити ключ пізніше, бали всіх робіт перерахуються самі, зокрема вже опублікованих.'),
      h('label.write', 'Код доступу для учнів', code), saved,
      act('Зберегти ключі й код', async () => { await rpc('t_save_test', { p_test: t.id, p_code: code.value, p_keys: keys }); await tests(); }));
  }));
}

(async () => {
  if (!sb) return show(h('p.notice', 'Supabase ще не підключено: заповніть config.js.'));
  const out = document.getElementById('logout');
  out.textContent = 'Вийти';
  out.onclick = guard(async () => { await sb.auth.signOut(); out.hidden = true; login(); });
  const { data } = await sb.auth.getSession();
  data.session ? list() : login();
})();
