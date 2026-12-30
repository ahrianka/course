// Мапа контенту й реклами: календар, мапа за цілями, реклама в часі, список готового.
// Плани лежать у базі (supabase/content.sql), сюди їх не вписувати: репозиторій публічний.
'use strict';
const LEVELS = { a: 'A0–A2', b2: 'DELE B2', all: T('Для всіх') };
const GOALS = { see: [T('Побачили'), T('Людина вперше бачить нас і зупиняється на користі.')], trust: [T('Повірили'), T('Розуміє, як пояснює Аня і що дає курс.')], act: [T('Записались'), T('Бачить дату, ціну й наступний крок.')] };
const PLACES = { ig: 'Instagram', tt: 'TikTok', fb: 'Facebook' }, SHORT = { ig: 'IG', tt: 'TT', fb: 'FB' };
const STAGES = ['todo', 'doing', 'ready', 'done'];
const stageName = (s, kind) => s === 'todo' ? kind === 'have' ? T('Треба виправити') : T('Заплановано') : s === 'doing' ? kind === 'ad' ? T('Йде') : T('Готуємо') : s === 'ready' ? T('Готово') : kind === 'ad' ? T('Завершено') : kind === 'task' ? T('Зроблено') : T('Опубліковано');
const FORMATS = { post: ['Рилс', 'Карусель', 'Картинка', 'Сторіс'], ad: ['Перегляди відео', 'Запис', 'Повторний показ'], task: ['Зйомка', 'Рішення', 'Реклама', 'Підсумок'], have: ['Рилс', 'Карусель', 'Картинка', 'Сторіс'] };
const KIND_NAMES = { post: T('Допис'), task: T('Справа'), ad: T('Реклама'), have: T('Уже зроблене') };
// Справа з ціллю «Записались» стосується реклами, решта справ контенту.
const boardOf = x => x.kind === 'have' ? 'have' : x.kind === 'ad' || x.kind === 'task' && x.goal === 'act' ? 'ads' : 'posts';
const plusDays = (d, n) => { const x = new Date(d + 'T12:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysOf = x => x.until ? Math.round((Date.parse(x.until) - Date.parse(x.day)) / 864e5) + 1 : 1;
const costOf = x => (+x.body.daily || 0) * daysOf(x);
// Допис може виходити на кожній платформі іншого дня: дата платформи в body[ig|tt|fb], без неї діє спільна x.day.
const whenOn = (x, p) => x.day && (x.body[p] || x.day);
const datesOf = x => x.day ? [...new Set(x.places.length ? x.places.map(p => whenOn(x, p)) : [x.day])].sort() : [];
const dayName = d => new Date(d + 'T12:00').toLocaleDateString(LANG, { weekday: 'long', day: 'numeric', month: 'long' });
const dayShort = d => new Date(d + 'T12:00').toLocaleDateString(LANG, { day: 'numeric', month: 'short' });
const spanOf = x => !x.day ? T('без дати') : datesOf(x).length > 1 ? datesOf(x).map(dayShort).join(', ') : x.until && x.until !== x.day ? dayShort(x.day) + ' – ' + dayShort(x.until) : dayName(x.day);

// У сценарії рядок із «— » це слова Ані, решта пояснює, що вона показує.
const spoken = text => h('div.script', text.split('\n').filter(l => l.trim()).map(l => l.startsWith('— ') ? h('p.say', { lang: 'pl' }, l.slice(2)) : h('p.act', l)));

async function contentMap() {
  trail.step('content');
  const late = enter('content');
  let data;
  try { [me, data] = await Promise.all([rpc('t_me'), rpc('t_content')]); } catch (e) {
    if (late()) return;
    return show(nav('content'), h('h1', T('Контент')), h('p.notice', isCode(e, 'Could not find the function') ? T('Мапу ще не ввімкнено в базі. Адміністратор має один раз запустити файл mapa-kontentu.sql у Supabase, SQL Editor.') : oops(e)));
  }
  if (late()) return;
  const { today } = data; let { rows } = data;
  const st = kept.content = kept.content || { tab: 'posts', view: 'days', level: '', place: '' };
  if (!st.month) { const next = rows.filter(x => x.day && (x.until || x.day) >= today).map(x => x.day).sort()[0]; st.month = (next && next > today ? next : today).slice(0, 7); }
  const inTime = list => [...list].sort((a, b) => (a.day || '9').localeCompare(b.day || '9'));
  const fits = x => (!st.level || x.level === st.level || x.level === 'all') && (!st.place || x.places.includes(st.place) || x.kind === 'task');
  const of = tab => rows.filter(x => boardOf(x) === tab);
  const body = h('div.board'), tabs = h('div.tabs.states', { role: 'group', 'aria-label': T('Розділи') });

  // Зберігає лише змінені поля й перемальовує дошку на місці.
  const save = async (x, patch) => { const id = await rpc('t_save_content', { p_id: x.id || null, p: patch }); ({ rows } = await rpc('t_content')); draw(); return rows.find(y => y.id === id); };
  const label = x => [x.day && spanOf(x), LEVELS[x.level], T(x.format), x.title, stageName(x.status, x.kind)].filter(Boolean).join(', ');
  const chip = (x, dated, at) => h('button.piece.' + x.kind + '.lv-' + x.level + '.st-' + x.status, { type: 'button', 'aria-label': label(x), onclick: () => openItem(x) },
    at && at.length > 0 && h('span.spots', at.map(p => h('i.on-' + p, SHORT[p]))), h('small', dated && x.day && datesOf(x).length < 2 ? dayShort(x.day) + ' · ' : '', T(x.format)), h('b', x.title), h('span.tail', !at && x.places.map(p => h('i', SHORT[p] + (dated && datesOf(x).length > 1 ? ' ' + dayShort(whenOn(x, p)) : ''))), x.status !== 'todo' && h('em', stageName(x.status, x.kind))));

  function days() {
    const first = st.month + '-01', back7 = (new Date(first + 'T12:00Z').getUTCDay() + 6) % 7, from = plusDays(first, -back7);
    const move = n => { const d = new Date(first + 'T12:00Z'); d.setUTCMonth(d.getUTCMonth() + n); st.month = d.toISOString().slice(0, 7); draw(); };
    const last = new Date(Date.UTC(+st.month.slice(0, 4), +st.month.slice(5), 0)).getUTCDate(), size = Math.ceil((back7 + last) / 7) * 7;
    const mine = of('posts').filter(fits), order = Object.keys(PLACES);
    // Того самого дня на різних платформах виходить різне: картка стоїть під кожною своєю датою з назвами платформ цього дня.
    const onDay = d => mine.map(x => [x, order.filter(p => x.places.includes(p) && (!st.place || st.place === p) && whenOn(x, p) === d)]).filter(([x, at]) => at.length || (x.kind === 'task' || !x.places.length) && x.day === d)
      .sort((a, b) => b[1].length - a[1].length || order.indexOf(a[1][0]) - order.indexOf(b[1][0]));
    const cells = Array.from({ length: size }, (_, i) => { const d = plusDays(from, i), here = onDay(d), out = d.slice(0, 7) !== st.month;
      return h('div.day' + (out ? '.out' : '') + (d === today ? '.now' : '') + (here.length ? '' : '.bare'), h('div.date', h('span', String(+d.slice(8))), h('span.full', dayName(d)), !out && h('button.cross', { type: 'button', 'aria-label': T('Додати на ') + dayShort(d), onclick: () => editItem({ kind: 'post', day: d }) }, '+')), here.map(([x, at]) => chip(x, false, at))); });
    const name = new Date(first + 'T12:00').toLocaleDateString(LANG, { month: 'long', year: 'numeric' }), free = mine.filter(x => !x.day);
    return [h('div.month-bar', h('button.btn.small.ghost', { type: 'button', 'aria-label': T('Попередній місяць'), onclick: () => move(-1) }, '←'), h('h2', name), h('button.btn.small.ghost', { type: 'button', 'aria-label': T('Наступний місяць'), onclick: () => move(1) }, '→')),
      h('div.calendar', Array.from({ length: 7 }, (_, i) => h('div.weekday', new Date(Date.UTC(2027, 0, 4 + i, 12)).toLocaleDateString(LANG, { weekday: 'short' }))), cells),
      !mine.some(x => datesOf(x).some(d => d.slice(0, 7) === st.month)) && h('p.nil', T('На цей місяць поки нічого немає.')),
      free.length > 0 && h('section.card', h('h2', T('Без дати')), h('div.pieces', free.map(x => chip(x))))];
  }
  function goals() {
    const mine = inTime(of('posts').filter(x => x.kind === 'post' && fits(x))), cols = Object.keys(LEVELS).filter(l => l !== 'all' && (!st.level || st.level === l));
    return h('div.goals', Object.entries(GOALS).map(([g, [name, about]]) => h('section.goal', h('header', h('h2', name), h('p.soft', about)),
      h('div.branches' + (cols.length < 2 ? '.single' : ''), cols.map(l => { const some = mine.filter(x => x.goal === g && x.level === l);
        return h('div.branch', h('h3', LEVELS[l], h('span.n', String(some.length))), some.length ? h('div.pieces', some.map(x => chip(x, true))) : h('p.soft', T('Тут поки порожньо.'))); }),
        (some => some.length > 0 && h('div.branch.both', h('h3', LEVELS.all, h('span.n', String(some.length))), h('div.pieces', some.map(x => chip(x, true)))))(mine.filter(x => x.goal === g && x.level === 'all'))))));
  }
  // Сценарії для зйомки одним списком. Рилс належить до останньої зйомки перед його першим виходом.
  function scripts() {
    const mine = inTime(of('posts').filter(x => x.body.script && fits(x))), shoots = inTime(rows.filter(x => x.kind === 'task' && x.format === 'Зйомка' && x.day));
    if (!mine.length) return h('p.nil', T('Тут поки порожньо.'));
    const shootOf = x => shoots.filter(s => x.day && s.day <= x.day).pop(), groups = [...shoots, undefined].map(s => [s, mine.filter(x => shootOf(x) === s)]).filter(([, some]) => some.length);
    return groups.map(([s, some]) => h('section.shoot', h('header', h('h2', s ? s.title : T('Без зйомки')), s && h('p.soft', dayName(s.day)), s && h('p.pre', s.body.about)),
      some.map((x, i) => h('article.scene.lv-' + x.level, h('div.part-head', h('h3', i + 1 + '. ' + x.title), h('button.btn.small.ghost', { type: 'button', onclick: () => openItem(x) }, T('Відкрити'))),
        h('p.soft', T('Вихід: ') + spanOf(x)), spoken(x.body.script), x.body.edit && h('details', h('summary', T('Що додаємо в монтажі')), h('p.pre', x.body.edit))))));
  }
  function ads() {
    const mine = inTime(of('ads').filter(fits)).filter(x => x.day), paid = mine.filter(x => x.kind === 'ad');
    if (!mine.length) return h('p.nil', T('Тут поки порожньо.'));
    const start = mine[0].day.slice(0, 7) + '-01', end = mine.map(x => x.until || x.day).sort().pop(), total = Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;
    const at = d => (Date.parse(d) - Date.parse(start)) / 864e5 / total * 100, sum = list => money(list.reduce((n, x) => n + costOf(x), 0));
    const line = x => h('button.lane.' + x.kind + '.lv-' + x.level, { type: 'button', 'aria-label': label(x), onclick: () => openItem(x) },
      h('span.whom', h('b', x.title), h('small', x.kind === 'ad' ? [LEVELS[x.level], ' · ', T(x.format), ' · ', T('щодня '), money(x.body.daily || 0), ' · ', T('разом '), money(costOf(x))] : T(x.format))),
      h('span.track', at(today) > 0 && at(today) < 100 && h('u', { style: `left:${at(today)}%` }), h('i', { style: x.kind === 'ad' ? `left:${at(x.day)}%;width:${daysOf(x) / total * 100}%` : `left:${at(x.day)}%` })),
      h('span.when', h('span', x.kind === 'ad' ? dayShort(x.day) + ' – ' + dayShort(x.until || x.day) : dayShort(x.day)), h('small', stageName(x.status, x.kind))));
    return [h('dl.points.big', h('div', h('dt', T('Бюджет разом')), h('dd', sum(paid))), ...['b2', 'a', 'all'].map(l => [l, paid.filter(x => x.level === l)]).filter(([, some]) => some.length).map(([l, some]) => h('div', h('dt', LEVELS[l]), h('dd', sum(some))))),
      h('section.rows.lanes', mine.map(line)),
      h('p.soft', T('Червона риска це сьогодні. Кружечки це справи й рішення. Реклама сама тут не запускається: її вмикають у Meta.'))];
  }
  const ready = () => listing('content-have', of('have'), { hint: T('Знайти за назвою'), find: x => x.title + ' ' + (x.body.file || ''), few: 0,
    row: x => h('article.item.made', h('div.whom', h('button.name', { type: 'button', onclick: () => openItem(x) }, x.title), h('small', x.body.why)), h('span.soft', T(x.format)), h('span', h('span.state' + (x.status === 'done' ? '.published' : x.status === 'todo' ? '.gone' : '.none'), stageName(x.status, 'have')))),
    filters: [{ key: 'goal', label: T('Ціль'), list: Object.entries(GOALS).map(([k, v]) => [k, v[0]]), is: (x, v) => x.goal === v }, { key: 'status', label: T('Стан'), list: STAGES.map(s => [s, stageName(s, 'have')]), is: (x, v) => x.status === v }] });

  function draw() {
    tabs.replaceChildren(...[['posts', T('План дописів')], ['ads', T('План реклами')], ['have', T('Те, що є')]].map(([k, name]) => h('button', { type: 'button', 'aria-pressed': k === st.tab, onclick: () => { st.tab = k; draw(); } }, name, h('small', String(of(k).length)))));
    const choice = (key, name, list) => h('label.give', name, h('select', { onchange: ev => { st[key] = ev.target.value; draw(); } }, h('option', { value: '' }, T('усі')), list.map(([v, l]) => h('option', { value: v, selected: st[key] === v }, l))));
    const view = h('div.tabs', { role: 'group', 'aria-label': T('Вигляд') }, [['days', T('Календар')], ['goals', T('Мапа за цілями')], ['scripts', T('Сценарії')]].map(([k, name]) => h('button', { type: 'button', 'aria-pressed': k === st.view, onclick: () => { st.view = k; draw(); } }, name)));
    const parts = st.tab === 'have' ? [h('p.soft', T('Це вже зроблено. Файли лежать у проєкті, у папках rolyky і social-media.')), ready()]
      : [h('div.toolbar', st.tab === 'posts' && view, choice('level', T('Рівень'), Object.entries(LEVELS).filter(([k]) => k !== 'all')), st.tab === 'posts' && choice('place', T('Де'), Object.entries(PLACES)),
          st.tab === 'posts' && h('span.legend', h('span.lv-a', LEVELS.a), h('span.lv-b2', LEVELS.b2), h('span.lv-all', LEVELS.all))), st.tab === 'ads' ? ads() : st.view === 'goals' ? goals() : st.view === 'scripts' ? scripts() : days()];
    body.replaceChildren(...parts.flat(9).filter(Boolean));
  }

  // ---------- вікно однієї теми ----------
  function sheet(...kids) {
    const box = h('dialog.sheet', kids); let dirty = false;
    box.touch = () => { dirty = true; }; box.warn = null;
    const leave = () => { if (dirty && box.warn && !box.warn.textContent) { box.warn.textContent = T('Зміни не збережено. Закрийте ще раз, щоб вийти без збереження.'); return; } box.close(); };
    box.oncancel = ev => { ev.preventDefault(); leave(); }; box.leave = leave;
    // Chrome не завжди дає скасувати cancel, тому Esc ловимо самі, інакше зникла б незбережена правка.
    box.onkeydown = ev => { if (ev.key === 'Escape') { ev.preventDefault(); leave(); } };
    box.onclick = ev => { if (ev.target === box) leave(); };
    box.onclose = () => box.remove();
    document.querySelectorAll('dialog.sheet').forEach(d => d.close());
    app.append(box); box.showModal(); box.scrollTop = 0;
    return box;
  }
  const closer = box => h('button.cross', { type: 'button', 'aria-label': T('Закрити'), onclick: () => box().leave() }, '×');
  function openItem(x) {
    let box; const b = x.body, group = inTime(of(boardOf(x)).filter(fits)), spot = group.findIndex(y => y.id === x.id), go = n => group[spot + n] && openItem(group[spot + n]);
    const part = (name, text, cls) => text && h('div' + (cls || ''), h('h3', name), h('p.pre', text));
    const stages = h('div.tabs', { role: 'group', 'aria-label': T('Стан') }), err = h('span.err', { role: 'alert' });
    const drawStages = () => stages.replaceChildren(...STAGES.map(s => h('button', { type: 'button', 'aria-pressed': s === x.status, onclick: async () => {
      if (s === x.status) return; err.textContent = '';
      try { x = await save(x, { status: s }) || x; drawStages(); } catch (e) { err.textContent = oops(e); }
    } }, stageName(s, x.kind))));
    drawStages();
    const copy = h('button.btn.small.ghost', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(b.caption); copy.textContent = T('Скопійовано'); setTimeout(() => { copy.textContent = T('Скопіювати'); }, 2000); } catch (e) { err.textContent = T('Не вийшло скопіювати, виділіть текст вручну.'); } } }, T('Скопіювати'));
    box = sheet(h('div.sheet-top', h('p.soft', [spanOf(x), LEVELS[x.level], T(x.format)].filter(Boolean).join(' · ')), closer(() => box)), h('h2', x.title),
      b.hook && h('p.hook', { lang: 'pl' }, b.hook), b.gate && h('p.notice', h('b', T('Умова: ')), b.gate),
      x.kind === 'ad' && h('dl.points', h('div', h('dt', T('На день')), h('dd', money(b.daily || 0))), h('div', h('dt', T('Днів')), h('dd', String(daysOf(x)))), h('div', h('dt', T('Разом')), h('dd', money(costOf(x))))),
      h('div.brief', part(T('Про що'), b.about, '.wide'), part(T('Навіщо'), b.why), part(T('Чому саме тоді'), b.timing), part(T('Кому показуємо'), b.audience), part(T('Коли зупинити'), b.stop), part(T('Файл'), b.file), part(T('Перевірити'), b.note), part(T('Хто робить'), b.who),
        x.places.length > 0 && part(T('Де'), x.places.map(p => PLACES[p] + (datesOf(x).length > 1 ? ': ' + dayName(whenOn(x, p)) : '')).join(datesOf(x).length > 1 ? '\n' : ', ')), x.kind !== 'task' && part(T('Ціль'), GOALS[x.goal][0])),
      b.script && h('section.scene', h('h3', T('Що каже й показує Аня')), spoken(b.script)), b.edit && h('section.scene', h('h3', T('Що додаємо в монтажі')), h('p.pre', b.edit)),
      b.caption && h('div.caption', h('div.part-head', h('h3', T('Підпис польською')), copy), h('p.pre', { lang: 'pl' }, b.caption)),
      h('div.stage', h('h3', T('Стан')), stages, err),
      h('div.sheet-end', h('button.btn.small', { type: 'button', onclick: () => editItem(x) }, T('Змінити')), danger(T('Видалити'), T('Видалити назавжди?'), async () => { await rpc('t_delete_content', { p_id: x.id }); ({ rows } = await rpc('t_content')); box.close(); draw(); toast(T('Видалено')); }),
        h('span.steps', h('button.btn.small.ghost', { type: 'button', disabled: spot < 1, 'aria-label': T('Попередня тема'), onclick: () => go(-1) }, '←'), h('button.btn.small.ghost', { type: 'button', disabled: spot < 0 || spot > group.length - 2, 'aria-label': T('Наступна тема'), onclick: () => go(1) }, '→'))));
  }
  function editItem(x) {
    let box; const b = x.body || {}, fresh = !x.id, warn = h('p.unsaved', { role: 'alert' });
    const line = (name, key, value, more) => h('label.write', name, h('input', { name: key, value: value || '', ...more }));
    const area = (name, key, n) => h('label.write.wide', name, h('textarea.edit', { name: key, rows: n || 3 }, b[key] || ''));
    const pick = (name, key, list, on) => h('label.write', name, h('select', { name: key }, list.map(([v, l]) => h('option', { value: v, selected: v === on }, l))));
    const kind = x.kind || 'post', formats = [...new Set([x.format, ...FORMATS[kind]].filter(Boolean))];
    const texts = { post: ['hook', 'about', 'why', 'timing', 'script', 'edit', 'caption', 'gate', 'file', 'note', 'who'], task: ['about', 'why', 'timing', 'who'], ad: ['about', 'why', 'timing', 'audience', 'stop', 'gate', 'who'], have: ['why', 'file', 'note'] }[kind];
    const names = { hook: T('Перша фраза на екрані'), about: T('Про що'), why: T('Навіщо'), timing: T('Чому саме тоді'), script: T('Що каже й показує Аня'), edit: T('Що додаємо в монтажі'), caption: T('Підпис польською'), gate: T('Умова'), who: T('Хто робить'), audience: T('Кому показуємо'), stop: T('Коли зупинити'), file: T('Файл'), note: T('Перевірити') };
    const f = h('form.edit-form', { oninput: () => { box.touch(); warn.textContent = ''; }, onsubmit: async ev => {
      ev.preventDefault(); const d = new FormData(f), patch = {}, was = { title: x.title || '', day: x.day || '', until: x.until || '', level: x.level, goal: x.goal, format: x.format };
      const put = k => { if (d.has(k) && (fresh || d.get(k).trim() !== (was[k] || ''))) patch[k] = d.get(k).trim(); };
      ['title', 'day', 'until', 'level', 'goal', 'format'].forEach(put);
      const places = d.getAll('places'), inner = {};
      if (kind === 'post') {
        const on = Object.fromEntries(Object.keys(PLACES).map(p => [p, places.includes(p) ? d.get('on_' + p) : ''])), days = places.map(p => on[p]);
        if (days.some(Boolean) && !days.every(Boolean)) { warn.textContent = T('Вкажіть дату для кожної вибраної платформи.'); return; }
        const first = [...days].sort()[0] || (places.length ? '' : was.day);
        if (fresh || first !== was.day) patch.day = first;
        for (const p of Object.keys(PLACES)) { const v = on[p] && on[p] !== first ? on[p] : ''; if (v !== (b[p] || '')) inner[p] = v; }
      }
      if (fresh) patch.kind = kind;
      if (patch.until && d.get('day') === '') { warn.textContent = T('Вкажіть перший день.'); return; }
      if (kind !== 'task' && (fresh || [...places].sort().join() !== [...x.places].sort().join())) patch.places = places;
      texts.forEach(k => { const v = d.get(k).trim(); if (v !== (b[k] || '')) inner[k] = v; });
      if (kind === 'ad' && +d.get('daily') !== +(b.daily || 0)) inner.daily = +d.get('daily') || 0;
      if (Object.keys(inner).length) patch.body = inner;
      if (!Object.keys(patch).length) return openItem(x);
      go.disabled = true;
      try { const y = await save(x, patch); toast(T('Збережено')); if (y) openItem(y); else box.close(); } catch (e) { warn.textContent = oops(e); }
      go.disabled = false;
    } });
    const go = h('button.btn.small', { type: 'submit' }, T('Зберегти'));
    f.append(...[line(T('Тема'), 'title', x.title, { required: true, maxlength: 160 }), pick(T('Формат'), 'format', formats.map(v => [v, T(v)]), x.format),
      ['task', 'ad'].includes(kind) && line(kind === 'ad' ? T('Перший день') : T('Дата'), 'day', x.day, { type: 'date', required: kind === 'ad' }), kind === 'ad' && line(T('Останній день'), 'until', x.until, { type: 'date', required: true }), kind === 'ad' && line(T('На день, zł'), 'daily', String(b.daily || ''), { type: 'number', min: 0, step: '1' }),
      pick(T('Рівень'), 'level', Object.entries(LEVELS), x.level || 'all'), kind === 'task' ? pick(T('Де показувати'), 'goal', [['see', T('План дописів')], ['act', T('План реклами')]], x.goal === 'act' ? 'act' : x.goal || 'see') : pick(T('Ціль'), 'goal', Object.entries(GOALS).map(([k, v]) => [k, v[0]]), x.goal || 'see'),
      kind === 'post' && h('fieldset.where.wide', h('legend', T('Де й коли')), Object.entries(PLACES).map(([k, name]) => h('span.slot', h('label.right', h('input', { type: 'checkbox', name: 'places', value: k, checked: (x.places || Object.keys(PLACES)).includes(k) }), name), h('input', { type: 'date', name: 'on_' + k, value: x.day ? b[k] || x.day : '', 'aria-label': name + ', ' + T('Дата') })))),
      ['ad', 'have'].includes(kind) && h('fieldset.where', h('legend', T('Де')), Object.entries(PLACES).map(([k, name]) => h('label.right', h('input', { type: 'checkbox', name: 'places', value: k, checked: (x.places || Object.keys(PLACES)).includes(k) }), name))),
      ...texts.map(k => ['hook', 'who', 'file'].includes(k) ? h('label.write.wide', names[k], h('input', { name: k, value: b[k] || '' })) : area(names[k], k, ['script', 'caption'].includes(k) ? 10 : 3)),
      h('div.sheet-end.wide', go, h('button.linkbtn', { type: 'button', onclick: () => fresh ? box.close() : openItem(x) }, T('Скасувати')), warn)].filter(Boolean));
    box = sheet(h('div.sheet-top', h('h2', fresh ? T('Нова тема') : T('Змінити тему')), closer(() => box)),
      fresh && h('div.tabs', { role: 'group', 'aria-label': T('Що додаємо') }, Object.entries(KIND_NAMES).map(([k, name]) => h('button', { type: 'button', 'aria-pressed': k === kind, onclick: () => editItem({ kind: k, day: k === 'have' ? null : x.day, goal: k === 'ad' ? 'act' : 'see' }) }, name))), f);
    box.warn = warn;
  }
  show(nav('content'), h('div.part-head', h('h1', T('Контент')), h('button.btn.small', { type: 'button', onclick: () => editItem({ kind: st.tab === 'ads' ? 'ad' : st.tab === 'have' ? 'have' : 'post', goal: st.tab === 'ads' ? 'act' : 'see' }) }, T('Додати тему'))), tabs, body);
  draw();
}
