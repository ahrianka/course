// Вигляд учня для викладача: ті самі екрани, що бачить учень, але відповіді живуть лише в цій вкладці.
'use strict';
let rehearsing = false;

// Смуга вгорі, видима й під час завдання, коли шапки немає.
function viewingBand(picked) {
  if (document.querySelector('.viewing')) return;
  const back = h('a.btn.small', { href: 'panel.html' }, T('Wróć do panelu'));
  const band = h('div.viewing', { role: 'region', 'aria-label': T('Widok ucznia') }, h('div.wrap',
    h('p', h('b', T('Widok ucznia')), h('span', picked ? T('Tak to widzi uczeń. Nic się nie zapisuje.') : T('Wybierz materiał, żeby zobaczyć go tak jak uczeń.'))),
    h('div.cta', picked && h('a.btn.small.ghost', { href: './?uczen' }, T('Inny materiał')), back)));
  document.body.prepend(band);
  document.body.classList.add('viewer');
  // Висота залежить від мови й ширини екрана, а під смугою стоять шапка й годинник.
  new ResizeObserver(() => document.body.style.setProperty('--band', band.offsetHeight + 'px')).observe(band);
}

// Без вибраного матеріалу питаємо, що показати; з ним відкриваємо кабінет, де дано лише його.
async function studentView(id) {
  viewingBand(!!id);
  try {
    if (id) {
      const [t] = await rpc('t_tests', { p_ids: [id] });
      if (!t) return location.replace('./?uczen');
      rehearse(t);
      return home();
    }
    const all = (await rpc('t_library')).filter(t => !t.is_hidden), KIND = { full: T('Pełny test DELE B2'), task: T('Zadanie'), material: T('Materiał') };
    const list = h('section.rows'), more = h('p.soft', { role: 'status' });
    const draw = q => {
      const found = all.filter(t => t.title.toLowerCase().includes(q.trim().toLowerCase()));
      list.hidden = !found.length;
      list.replaceChildren(...found.slice(0, 30).map(t => h('article.item', h('div.whom', h('b', t.title), h('small', KIND[t.kind])), h('a.btn.small.ghost', { href: './?uczen=' + encodeURIComponent(t.id) }, T('Zobacz')))));
      more.textContent = !found.length ? T('Nic nie znaleziono.') : found.length > 30 ? T('Pokazujemy 30 pierwszych. Wpisz nazwę, żeby znaleźć inne.') : '';
    };
    show(h('h1', T('Co chcesz zobaczyć?')), all.length > 8 && h('input.seek', { type: 'search', placeholder: T('Szukaj po nazwie'), 'aria-label': T('Szukaj po nazwie'), oninput: ev => draw(ev.target.value) }), list, more);
    draw('');
  } catch (e) { show(h('p.notice', oops(e)), h('button.btn', { onclick: () => location.reload() }, T('Spróbuj ponownie'))); }
}

// Відповідає замість сервера на все, що питає кабінет. Повторює правила бази: час, кількість прослуховувань, закриття частин.
function rehearse(t) {
  rehearsing = true;
  const sections = t.content.sections || {}, kept = {}, plays = {}, now = () => new Date().toISOString();
  const attempt = { id: 'podglad', status: 'in_progress', sections: {} };
  const parts = Object.fromEntries(Object.entries(sections).map(([s, c]) => [s, { ...c, tasks: c.tasks.length }]));
  const active = s => { if (!attempt.sections[s] || attempt.sections[s].finished) throw new Error('section_closed'); };
  const answer = {
    my_home: () => ({ now: now(), is_teacher: false, access: true, name: '', tests: [{ id: t.id, title: t.title, kind: t.content.kind, parts, minutes: Object.fromEntries(Object.entries(sections).map(([s, c]) => [s, c.minutes])), attempt }] }),
    open_material: () => ({ title: t.title, blocks: t.content.blocks || [] }),
    start_section: ({ p_section: s }) => {
      attempt.sections[s] = attempt.sections[s] || { deadline: new Date(Date.now() + sections[s].minutes * 60000).toISOString(), finished: false };
      active(s);
      return { test: t.id, content: sections[s], answers: kept[s] || {}, plays: plays[s] || {}, deadline: attempt.sections[s].deadline, now: now() };
    },
    save_answers: ({ p_section: s, p_answers }) => { active(s); kept[s] = p_answers; return null; },
    finish_section: ({ p_section: s }) => {
      if (attempt.sections[s]) attempt.sections[s].finished = true;
      if (Object.keys(sections).every(x => attempt.sections[x] && attempt.sections[x].finished)) attempt.status = 'submitted';
      return null;
    },
    register_play: ({ p_section: s, p_track }) => {
      const p = plays[s] = plays[s] || {};
      if ((p[p_track] || 0) >= (sections[s].plays || 2)) return false;
      p[p_track] = (p[p_track] || 0) + 1;
      return true;
    }
  };
  // Невідомий запит краще відхилити, ніж записати щось справжнє.
  rpc = async (name, args) => { if (!answer[name]) throw new Error('preview'); return structuredClone(answer[name](args || {})); };
}
