/* ============================================
   UI Script — DELE course landing page
   Lightweight vanilla JS: level test that is filled in first and then
   shown corrected in red pen,
   lead form, calendar to the exam, small UI touches.
   No build step, no dependencies.
   ============================================ */

(function () {
  'use strict';

  /* ---- Config ---- */

  /* Address that receives leads as JSON (POST), for example a Cloudflare Worker
     that forwards them to Telegram. Empty = preview mode: nothing is sent
     and the page says so. */
  var LEAD_ENDPOINT = '';
  var LEAD_SERVICE = 'Kurs DELE B1 i B2 online';
  var DATA_ADMIN = '[nazwa administratora danych]';

  /* Dates the page counts from */
  var EXAM_DATE = new Date(2027, 4, 22);
  var LATE_PRICE_FROM = new Date(2026, 11, 21);
  var LATE_PRICE = '1690 zł';

  /* ---- DOM References ---- */
  var body = document.getElementById('test-body');
  var progress = document.getElementById('test-progress');
  var intro = document.getElementById('test-intro');
  var skipBtn = document.getElementById('test-skip');
  var backBtn = document.getElementById('test-back');
  var dotsWrap = document.getElementById('test-dots');
  var dots = Array.prototype.slice.call(document.querySelectorAll('#test-dots li'));
  var stickyCta = document.getElementById('sticky-cta');
  var testCard = document.getElementById('test');
  var paper = document.getElementById('paper');

  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  /* Tracks which button brought the visitor to the form (sent with the lead) */
  var leadSource = 'page';

  function resolveSource(el) {
    if (!el || !el.closest) return 'page';
    if (el.closest('.sticky-cta')) return 'sticky';
    if (el.closest('.top')) return 'header';
    if (el.closest('.hero')) return 'hero';
    if (el.closest('.final')) return 'final';
    var section = el.closest('section[id]');
    return section ? section.id : 'page';
  }

  function getLocalTimestamp() {
    var d = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function getUtm() {
    var out = {};
    try {
      var params = new URLSearchParams(window.location.search);
      ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (key) {
        if (params.get(key)) out[key] = params.get(key);
      });
    } catch (e) { /* ignore */ }
    return out;
  }


  /* ============================================
     CALENDAR — weeks to the exam, price switch, milestones
     ============================================ */
  function daysTo(iso) {
    var p = iso.split('-');
    return Math.round((new Date(+p[0], p[1] - 1, +p[2]) - today) / 864e5);
  }

  function inDays(n) {
    return n === 0 ? 'dziś' : n === 1 ? 'jutro' : 'za ' + n + ' dni';
  }

  (function paintWeeks() {
    var weeks = Math.max(0, Math.ceil((EXAM_DATE - now) / 6048e5));
    var last = weeks % 10;
    var lastTwo = weeks % 100;
    var unit = weeks === 1 ? 'tydzień'
      : (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) ? 'tygodnie' : 'tygodni';
    var n = document.getElementById('weeks-n');
    var u = document.getElementById('weeks-u');
    if (n && u) { n.textContent = String(weeks); u.textContent = unit; }
  })();

  /* From 21 December the higher price applies */
  if (now >= LATE_PRICE_FROM) {
    document.querySelectorAll('[data-price]').forEach(function (el) { el.textContent = LATE_PRICE; });
    document.querySelectorAll('[data-early]').forEach(function (el) { el.hidden = true; });
  }

  /* Milestones: dim the past ones, highlight the next one */
  (function paintMilestones() {
    var found = false;
    document.querySelectorAll('#miles li').forEach(function (li) {
      var d = daysTo(li.getAttribute('data-d'));
      if (d < 0) { li.classList.add('past'); return; }
      if (found) return;
      found = true;
      li.classList.add('next');
      var em = document.createElement('em');
      em.textContent = inDays(d);
      li.appendChild(em);
    });
  })();

  /* Open lessons: time left (19:00 in Poland is 18:00 UTC in winter) */
  var lessons = Array.prototype.slice.call(document.querySelectorAll('#lesson-dates li'));

  function paintLessons() {
    var t = Date.now();
    var first = true;
    lessons.forEach(function (li) {
      var out = li.querySelector('.when');
      var left = Date.parse(li.getAttribute('data-at')) - t;
      if (left < -45 * 6e4) { li.classList.add('past'); out.textContent = 'już się odbyła'; return; }
      if (left <= 0) { out.textContent = 'trwa teraz'; first = false; return; }
      var d = Math.floor(left / 864e5);
      var h = Math.floor(left % 864e5 / 36e5);
      var m = Math.floor(left % 36e5 / 6e4);
      var days = d ? d + (d === 1 ? ' dzień' : ' dni') : '';
      out.textContent = first
        ? 'za ' + (days ? days + ' ' : '') + (h ? h + ' godz. ' : '') + m + ' min'
        : 'za ' + (days || h + ' godz.');
      first = false;
    });
  }

  if (lessons.length) {
    paintLessons();
    setInterval(paintLessons, 30000);
  }


  /* ============================================
     MOBILE MENU — the burger opens the section links under the header
     ============================================ */
  var menuToggle = document.getElementById('menu-toggle');
  var menu = document.getElementById('menu');

  function setMenu(open) {
    menu.classList.toggle('open', open);
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Zamknij menu' : 'Otwórz menu');
  }

  if (menuToggle && menu) {
    menuToggle.addEventListener('click', function () { setMenu(!menu.classList.contains('open')); });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('click', function (e) {
      if (menu.classList.contains('open') && !e.target.closest('#header')) setMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); menuToggle.focus(); }
    });
  }


  /* ============================================
     MOBILE STICKY CTA — hidden while the test or the hero buttons are on screen
     ============================================ */
  var heroCta = document.querySelector('.hero .cta');
  if (stickyCta && testCard && 'IntersectionObserver' in window) {
    var seen = new Set();
    var ctaObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) seen.add(entry.target); else seen.delete(entry.target);
      });
      stickyCta.classList.toggle('off', seen.size > 0);
    }, { threshold: 0.15 });
    ctaObserver.observe(testCard);
    if (heroCta) ctaObserver.observe(heroCta);
  }


  /* ============================================
     CORRECTED PAPER — pen marks appear one by one when the sheet scrolls into view
     ============================================ */
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (paper && !calm && 'IntersectionObserver' in window &&
      paper.getBoundingClientRect().top > window.innerHeight) {
    paper.classList.add('armed');
    var paperObserver = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      paper.classList.remove('armed');
      paper.classList.add('marked');
      paperObserver.disconnect();
    }, { threshold: 0.4 });
    paperObserver.observe(paper);
  }


  /* ============================================
     LEVEL TEST
     15 questions in order: A1 (1–3), A2 (4–7), B1 (8–11), B2 (12–15).
     "a" is the index of the correct option, counted from zero.
     ============================================ */
  var QUESTIONS = [
    { t: 'Yo ____ de Polonia.', o: ['soy', 'estoy', 'tengo', 'es'], a: 0 },
    { t: 'Mi hermana ____ 25 años.', o: ['es', 'está', 'tiene', 'hay'], a: 2 },
    { t: '¿Cómo ____ llamas?', o: ['se', 'te', 'me', 'le'], a: 1 },
    { t: 'Ayer ____ al cine con mis amigos.', o: ['voy', 'fui', 'iba', 'iré'], a: 1 },
    { t: 'Me ____ mucho los perros.', o: ['gusta', 'gustan', 'gusto', 'gustas'], a: 1 },
    { t: 'Gracias ____ tu ayuda.', o: ['para', 'por', 'de', 'a'], a: 1 },
    { t: '¿Has estado ____ vez en México?', o: ['ninguna', 'algún', 'alguna', 'nunca'], a: 2 },
    { t: 'De pequeño, ____ al parque todos los días.', o: ['fui', 'he ido', 'iría', 'iba'], a: 3 },
    { t: 'Espero que mañana ____ buen tiempo.', o: ['hace', 'hará', 'haga', 'hacía'], a: 2 },
    { t: 'Cuando ____ a casa esta noche, te llamaré.', o: ['llegue', 'llego', 'llegaré', 'llegaría'], a: 0 },
    { t: 'Te llamo para que ____ lo que ha pasado.', o: ['sabes', 'sepas', 'sabrás', 'supiste'], a: 1 },
    { t: 'Si ____ más dinero, viajaría por todo el mundo.', o: ['tengo', 'tendría', 'tenga', 'tuviera'], a: 3 },
    { t: 'Me pidió que le ____ la verdad.', o: ['digo', 'dijera', 'diría', 'decía'], a: 1 },
    { t: 'Dudo que ____ terminado el proyecto para el viernes.', o: ['han', 'habrán', 'hayan', 'habían'], a: 2 },
    { t: 'Si me lo ____ antes, habría ido contigo.', o: ['dijeras', 'hubieras dicho', 'habrías dicho', 'dices'], a: 1 }
  ];

  function scoreAnswers(answers) {
    var score = 0;
    for (var i = 0; i < QUESTIONS.length; i++) {
      if (answers[i] === QUESTIONS[i].a) score++;
    }
    return score;
  }

  function levelFor(score) {
    if (score >= 14) return 'B2';
    if (score >= 12) return 'B1+';
    if (score >= 8) return 'B1';
    if (score >= 4) return 'A2';
    return 'A1';
  }

  /* What each result says and which group it leads to.
     open: true = invitation to the open lesson, false = waiting list. */
  var LOW_LEVEL_TEXT = 'Do egzaminu B1 w maju potrzebujesz jeszcze sporo pracy, a zajęcia są w całości po hiszpańsku. ' +
    'Zostaw kontakt, a damy znać, jeśli otworzymy grupę na niższym poziomie.';
  var RESULTS = {
    'B2':  { title: 'Poziom B2', course: 'DELE B2', open: true, verdict: '¡Excelente! Tu grupo: DELE B2.',
             text: 'Grupa DELE B2 jest dla Ciebie. Możesz od razu zacząć przygotowania do egzaminu.' },
    'B1+': { title: 'Mocne B1, blisko B2', course: 'DELE B2', open: true, verdict: '¡Muy bien! Tu grupo: DELE B2.',
             text: 'Grupa DELE B2 jest w Twoim zasięgu. Mówienie sprawdzimy na lekcji otwartej.' },
    'B1':  { title: 'Poziom B1', course: 'DELE B1', open: true, verdict: '¡Bien! Tu grupo: DELE B1.',
             text: 'Grupa DELE B1 jest dla Ciebie. W maju zdajesz B1, a B2 zostaje na kolejną sesję.' },
    'A2':  { title: 'Poziom A2', course: 'lista oczekujących', open: false, verdict: 'Todavía falta un poco. ¡Ánimo!', text: LOW_LEVEL_TEXT },
    'A1':  { title: 'Poziom A1', course: 'lista oczekujących', open: false, verdict: 'Todavía falta un poco. ¡Ánimo!', text: LOW_LEVEL_TEXT }
  };

  var state = { view: 'quiz', i: 0, answers: [], score: null, level: null };
  var locked = false;

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    for (var key in (attrs || {})) node.setAttribute(key, attrs[key]);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* The card is short while the test is filled in and long once it is checked.
     On a phone bring its top back on screen when the step changes. */
  function keepCardInView() {
    var top = testCard.getBoundingClientRect().top;
    if (top >= 70 && top <= window.innerHeight * 0.6) return;
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    testCard.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  }

  function paintDots() {
    dots.forEach(function (dot, k) {
      var cls = state.answers[k] !== undefined ? 'done' : '';
      if (state.view === 'quiz' && k === state.i) cls += ' now';
      dot.className = cls.trim();
    });
  }

  /* Step 1 — filling in. One sentence at a time on ruled paper; the chosen word
     is written into the gap in blue pen. Nothing is marked right or wrong yet. */
  function renderQuiz(focus) {
    state.view = 'quiz';
    locked = false;
    intro.hidden = false;
    dotsWrap.hidden = false;
    var q = QUESTIONS[state.i];
    var chosen = state.answers[state.i];
    progress.textContent = 'Pytanie ' + (state.i + 1) + ' z ' + QUESTIONS.length;
    paintDots();

    var lines = el('div', { 'class': 'lines' });
    var sentence = el('p', { 'class': 'q', id: 'q-text', lang: 'es', tabindex: '-1' });
    var parts = q.t.split('____');
    var gap = el('span', { 'class': 'gap' });
    if (chosen !== undefined) { gap.textContent = q.o[chosen]; gap.classList.add('pen-in'); }
    sentence.append(el('span', { 'class': 'qn' }, (state.i + 1) + '.'), ' ' + parts[0], gap, parts[1]);
    lines.append(sentence);

    var group = el('div', { 'class': 'opts', role: 'group', 'aria-labelledby': 'q-text' });
    q.o.forEach(function (word, idx) {
      var btn = el('button', { type: 'button', 'class': 'opt', 'aria-pressed': String(chosen === idx) });
      btn.append(el('span', { 'class': 'bub', 'aria-hidden': 'true' }, 'ABCD'[idx]),
        el('span', { 'class': 'word', lang: 'es' }, word));
      btn.addEventListener('click', function () { choose(idx, gap, group, btn); });
      group.append(btn);
    });

    body.replaceChildren(lines, group);
    backBtn.hidden = state.i === 0;
    skipBtn.hidden = false;
    skipBtn.textContent = 'Zapisz się bez testu';
    if (focus) sentence.focus({ preventScroll: true });
  }

  function choose(idx, gap, group, btn) {
    if (locked) return;
    locked = true;
    state.answers[state.i] = idx;
    group.querySelectorAll('.opt').forEach(function (opt) { opt.setAttribute('aria-pressed', 'false'); });
    btn.setAttribute('aria-pressed', 'true');
    gap.textContent = QUESTIONS[state.i].o[idx];
    gap.classList.add('pen-in');
    paintDots();
    setTimeout(function () {
      if (state.i < QUESTIONS.length - 1) {
        state.i++;
        renderQuiz(true);
      } else {
        state.score = scoreAnswers(state.answers);
        state.level = levelFor(state.score);
        renderResult(false, true);
      }
    }, 420);
  }

  /* Step 2 — the checked sheet. All 15 sentences with the visitor's words in blue pen;
     a wrong word is crossed out in red with the right one written above, a right one gets a tick. */
  function penTick() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'tick');
    svg.setAttribute('viewBox', '0 0 20 16');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M2 9l5 5L18 2');
    svg.appendChild(path);
    return svg;
  }

  function checkedSheet(result) {
    var sheet = el('div', { 'class': 'checked', lang: 'es' });
    var lines = el('div', { 'class': 'lines' });
    QUESTIONS.forEach(function (q, i) {
      var line = el('p', { 'class': 'cl' });
      line.style.setProperty('--i', String(i));
      var parts = q.t.split('____');
      var chosen = state.answers[i];
      line.append(el('span', { 'class': 'qn' }, (i + 1) + '.'), ' ' + parts[0]);
      if (chosen === q.a) {
        line.append(el('span', { 'class': 'ans' }, q.o[chosen]), penTick());
      } else {
        var fix = el('span', { 'class': 'fix' });
        fix.append(el('del', {}, q.o[chosen]), el('ins', {}, q.o[q.a]));
        line.append(fix);
      }
      line.append(parts[1]);
      lines.append(line);
    });
    var verdict = el('p', { 'class': 'pen verdict test-verdict' });
    verdict.append(el('span', { 'class': 'grade' }, state.score + '/' + QUESTIONS.length), ' ' + result.verdict);
    sheet.append(lines, verdict);
    return sheet;
  }


  /* ============================================
     RESULT + LEAD FORM
     ============================================ */
  function field(id, label, type, autocomplete, required) {
    var wrap = el('label', { 'for': id }, label);
    var attrs = { id: id, name: id, type: type, autocomplete: autocomplete };
    if (required) attrs.required = '';
    if (type === 'tel') { attrs.inputmode = 'tel'; attrs.maxlength = '16'; }
    wrap.append(el('input', attrs));
    return wrap;
  }

  function renderResult(skipped, focus) {
    state.view = skipped ? 'form' : 'result';
    intro.hidden = true;
    dotsWrap.hidden = true;
    backBtn.hidden = true;
    progress.textContent = skipped ? 'Zapis bez testu' : 'Wynik';
    paintDots();

    var nodes = [];
    var open = true;
    if (!skipped) {
      var result = RESULTS[state.level];
      open = result.open;
      nodes.push(
        checkedSheet(result),
        el('h3', { 'class': 'level', id: 'result-title', tabindex: '-1' }, result.title),
        el('p', {}, result.text),
        el('p', { 'class': 'note' }, 'To krótki test orientacyjny. Sprawdza gramatykę i słownictwo, bez mówienia i pisania.')
      );
    }

    var form = el('form', { 'class': 'lead-form', id: 'lead-form', novalidate: '' });
    var consent = el('label', { 'class': 'consent', 'for': 'lead-consent' });
    consent.append(el('input', { id: 'lead-consent', name: 'lead-consent', type: 'checkbox' }),
      el('span', {}, 'Zgadzam się na kontakt w sprawie kursu i lekcji otwartej. Administratorem danych jest ' +
        DATA_ADMIN + '. Szczegóły w polityce prywatności.'));
    var trap = el('label', { 'class': 'hp', 'aria-hidden': 'true' }, 'Strona');
    trap.append(el('input', { id: 'lead-site', name: 'lead-site', type: 'text', tabindex: '-1', autocomplete: 'off' }));

    form.append(
      el('h3', { id: 'form-title', tabindex: '-1' }, open ? 'Zapisz się na bezpłatną lekcję otwartą' : 'Zostaw kontakt'),
      field('lead-name', 'Imię', 'text', 'given-name', true),
      field('lead-email', 'E-mail', 'email', 'email', true),
      field('lead-phone', 'Telefon lub WhatsApp (opcjonalnie)', 'tel', 'tel', false),
      trap, consent,
      el('p', { 'class': 'err', id: 'lead-error', role: 'alert' }),
      el('button', { type: 'submit', 'class': 'btn', id: 'lead-submit' }, open ? 'Zapisz mnie na lekcję otwartą' : 'Zapisz mnie na listę')
    );
    form.addEventListener('submit', onSubmit);
    nodes.push(form);

    body.replaceChildren.apply(body, nodes);
    skipBtn.hidden = false;
    skipBtn.textContent = skipped ? 'Wróć do testu' : 'Rozwiąż test jeszcze raz';

    /* Phone: digits, plus sign and spaces only */
    var phone = document.getElementById('lead-phone');
    phone.addEventListener('input', function () { this.value = this.value.replace(/[^\d+\s]/g, ''); });

    if (focus) (document.getElementById('result-title') || document.getElementById('form-title')).focus({ preventScroll: true });
    keepCardInView();
  }

  async function sendLead(payload) {
    var response = await fetch(LEAD_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    var result = await response.json().catch(function () { return {}; });
    if (!response.ok || result.ok === false) {
      throw new Error((result && result.error) || 'Lead sending failed');
    }
    return result;
  }

  async function onSubmit(e) {
    e.preventDefault();
    var name = document.getElementById('lead-name');
    var email = document.getElementById('lead-email');
    var phone = document.getElementById('lead-phone');
    var consent = document.getElementById('lead-consent');
    var error = document.getElementById('lead-error');
    var button = document.getElementById('lead-submit');
    var label = button.textContent;
    error.textContent = '';

    if (!name.value.trim()) { error.textContent = 'Wpisz imię.'; name.focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) {
      error.textContent = 'Wpisz poprawny adres e-mail, na przykład anna@example.com.';
      email.focus();
      return;
    }
    if (!consent.checked) {
      error.textContent = 'Zaznacz zgodę, żebyśmy mogli się z Tobą skontaktować.';
      consent.focus();
      return;
    }
    /* Honeypot filled in: a bot. Pretend it worked and send nothing. */
    if (document.getElementById('lead-site').value) { renderDone(email.value.trim(), false); return; }
    if (!LEAD_ENDPOINT) { renderDone(email.value.trim(), true); return; }

    var tested = state.view === 'result';
    var payload = {
      name: name.value.trim(),
      email: email.value.trim(),
      phone: phone.value.trim() || 'Nie podano',
      level: tested ? state.level : 'bez testu',
      score: tested ? state.score + '/' + QUESTIONS.length : null,
      course: tested ? RESULTS[state.level].course : 'bez testu',
      page: window.location.href,
      source: leadSource,
      utm: getUtm(),
      service: LEAD_SERVICE,
      timestamp: getLocalTimestamp()
    };

    /* Block the button to avoid duplicate leads */
    button.disabled = true;
    button.textContent = 'Wysyłanie...';
    try {
      await sendLead(payload);
      renderDone(payload.email, false);
    } catch (err) {
      button.disabled = false;
      button.textContent = label;
      error.textContent = 'Nie udało się wysłać zgłoszenia. Sprawdź połączenie z internetem i spróbuj ponownie.';
    }
  }

  function renderDone(email, preview) {
    state.view = 'done';
    intro.hidden = true;
    dotsWrap.hidden = true;
    backBtn.hidden = true;
    progress.textContent = preview ? 'Podgląd' : 'Zapisano';
    var nodes = [];
    if (preview) {
      nodes.push(el('p', { 'class': 'notice', id: 'done-title', tabindex: '-1' },
        'Podgląd strony. Formularz nie jest jeszcze podłączony, więc te dane nie zostały nigdzie wysłane.'));
    } else {
      nodes.push(el('h3', { 'class': 'level', id: 'done-title', tabindex: '-1' }, 'Zapisano'),
        el('p', {}, 'Dalsze informacje wyślemy na adres ' + email + '.'));
    }
    body.replaceChildren.apply(body, nodes);
    skipBtn.hidden = false;
    skipBtn.textContent = 'Rozwiąż test jeszcze raz';
    document.getElementById('done-title').focus({ preventScroll: true });
    keepCardInView();
  }

  function restart() {
    state = { view: 'quiz', i: 0, answers: [], score: null, level: null };
    renderQuiz(true);
    keepCardInView();
  }

  if (body && skipBtn && backBtn) {
    backBtn.addEventListener('click', function () {
      if (state.view === 'quiz' && state.i > 0) { state.i--; renderQuiz(true); }
    });

    skipBtn.addEventListener('click', function () {
      if (state.view === 'quiz') renderResult(true, true);
      else if (state.view === 'form') { renderQuiz(true); keepCardInView(); }
      else restart();
    });

    /* Buttons across the page: data-go="test" starts the test, data-go="form" opens the form */
    document.querySelectorAll('[data-go]').forEach(function (link) {
      link.addEventListener('click', function () {
        leadSource = resolveSource(link);
        var target = link.getAttribute('data-go');
        if (target === 'form' && state.view === 'quiz') renderResult(true, false);
        if (target === 'test' && state.view !== 'quiz') restart();
      });
    });

    renderQuiz(false);
  }

})();
