/* ============================================
   UI Script — DELE course landing page
   Lightweight vanilla JS: sign-up form with a package choice, an optional
   level test that is filled in first and then shown corrected in red pen,
   calendar to the exam, small UI touches.
   No build step, no dependencies.
   ============================================ */

(function () {
  'use strict';

  /* ---- Config ---- */

  /* Address that receives leads as JSON (POST), the Supabase
     function in supabase/functions/lead: it stores them and e-mails the school. Empty = preview mode: nothing is sent
     and the page says so. */
  var LEAD_ENDPOINT = 'https://amxxdiucrhwnneuaontn.supabase.co/functions/v1/lead';
  var LEAD_SERVICE = 'Kurs DELE B2 online';

  /* Exam sat at the end of the course; also sent with every lead. */
  var EXAM = 'DELE B2';

  /* Moments the page counts down to, in UTC: 22 January 18:00 and 2 April 0:00 in Warsaw. */
  var COUNTDOWN = [
    { at: Date.UTC(2027, 0, 22, 17), title: 'Zaczynamy w piątek, 22 stycznia o 18:00' },
    { at: Date.UTC(2027, 3, 1, 22), title: 'Do egzaminu DELE B2 zostało' }
  ];

  /* ---- DOM References ---- */
  var body = document.getElementById('test-body');
  var progress = document.getElementById('test-progress');
  var intro = document.getElementById('test-intro');
  var againBtn = document.getElementById('test-again');
  var signupLink = document.getElementById('test-signup');
  var backBtn = document.getElementById('test-back');
  var dotsWrap = document.getElementById('test-dots');
  var dots = Array.prototype.slice.call(document.querySelectorAll('#test-dots li'));
  var stickyCta = document.getElementById('sticky-cta');
  var testCard = document.getElementById('test');
  var paper = document.getElementById('paper');
  var signupCard = document.getElementById('signup-card');
  var leadForm = document.getElementById('lead-form');
  var planSelect = document.getElementById('lead-plan');
  /* The e-mail card that replaces the form while the form is off */
  var mailWrite = document.getElementById('mail-write');
  var mailPlan = document.getElementById('mail-plan');
  var mailAddress = document.getElementById('mail-address');
  var testNote = document.getElementById('lead-test');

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

  /* Analytics event; without consent it does nothing and returns false (see analytics.js) */
  function track(name, params) {
    return window.trackEvent ? window.trackEvent(name, params) : false;
  }

  /* The same, at most once per page view. If consent comes later, the event can still be sent then. */
  var sent = {};
  function trackOnce(key, name, params) {
    if (!sent[key]) sent[key] = track(name, params);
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
     REFERRAL — ?r=CODE in the address: the friend pays 50 zł less.
     The code can be kept in the browser for REF_DAYS, so that the discount survives closing the page.
     0 = not kept: it works only while the page is open. It was 60 until 30.12.2026; put it back when the
     privacy policy is published. The code is taken out of the
     address, so it does not reach analytics and is not passed on by copying the link.
     The discount is promised only after the server has confirmed the code.
     ============================================ */
  var REF_KEY = 'polecenie';
  var REF_DAYS = 0;
  var REF_SHAPE = /^[A-HJKMNP-Z2-9]{6}$/;
  var refCode = '';

  (function readReferral() {
    try {
      if (!REF_DAYS) localStorage.removeItem(REF_KEY);
    } catch (e) { /* storage is off */ }
    try {
      var address = new URL(window.location.href);
      var fresh = (address.searchParams.get('r') || '').trim().toUpperCase();
      if (address.searchParams.has('r')) {
        address.searchParams.delete('r');
        window.history.replaceState(window.history.state, '', address.pathname + address.search + address.hash);
      }
      if (REF_SHAPE.test(fresh)) {
        refCode = fresh;
        if (REF_DAYS) try { localStorage.setItem(REF_KEY, JSON.stringify({ code: fresh, at: Date.now() })); } catch (e) { /* storage is off */ }
      } else {
        var kept = JSON.parse(localStorage.getItem(REF_KEY) || 'null');
        if (kept && REF_SHAPE.test(kept.code) && Date.now() - kept.at < REF_DAYS * 864e5) refCode = kept.code;
        else if (kept) localStorage.removeItem(REF_KEY);
      }
    } catch (e) { /* no code, no discount */ }
    if (!refCode || !LEAD_ENDPOINT) return;
    fetch(LEAD_ENDPOINT + '?r=' + refCode).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      if (!d.ok) { refCode = ''; try { localStorage.removeItem(REF_KEY); } catch (e) { /* storage is off */ } return; }
      ['ref-hero', 'ref-note'].forEach(function (id) {
        var note = document.getElementById(id);
        if (note) note.hidden = false;
      });
      paintMail();
    }).catch(function () { /* offline: the code still travels with the lead */ });
  })();


  /* ============================================
     COUNTDOWN — to the first class, then to the exam; after that the block is hidden
     ============================================ */
  (function countdown() {
    var clock = document.getElementById('clock');
    var title = document.getElementById('count-title');
    if (!clock || !title) return;
    var cells = clock.querySelectorAll('b');
    var daysUnit = clock.querySelector('span');

    /* Every digit gets its own box of the same width, so the numbers do not jump */
    function show(cell, text) {
      if (cell.getAttribute('data-v') === text) return;
      cell.setAttribute('data-v', text);
      cell.textContent = '';
      text.split('').forEach(function (digit) {
        var i = document.createElement('i');
        i.textContent = digit;
        cell.appendChild(i);
      });
    }

    function two(n) { return (n < 10 ? '0' : '') + n; }

    function tick() {
      var time = Date.now();
      var target = COUNTDOWN.filter(function (t) { return t.at > time; })[0];
      if (!target) { clock.closest('section').hidden = true; return; }
      var left = Math.ceil((target.at - time) / 1000);
      var days = Math.floor(left / 86400);
      if (title.textContent !== target.title) title.textContent = target.title;
      show(cells[0], String(days));
      show(cells[1], two(Math.floor(left / 3600) % 24));
      show(cells[2], two(Math.floor(left / 60) % 60));
      show(cells[3], two(left % 60));
      daysUnit.textContent = days === 1 ? 'dzień' : 'dni';
      clock.hidden = false;
      setTimeout(tick, 1000 - time % 1000);
    }
    tick();
  })();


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
     MOBILE STICKY CTA — hidden while the hero button, the test or the form is on screen
     ============================================ */
  var heroCta = document.querySelector('.hero .cta');
  if (stickyCta && 'IntersectionObserver' in window) {
    var seen = new Set();
    var ctaObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) seen.add(entry.target); else seen.delete(entry.target);
      });
      stickyCta.classList.toggle('off', seen.size > 0);
    }, { threshold: 0.15 });
    if (testCard) ctaObserver.observe(testCard);
    if (heroCta) ctaObserver.observe(heroCta);
    if (signupCard) ctaObserver.observe(signupCard);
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
     LEVEL TEST — runs only when its block is in index.html (now commented out there)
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

  /* What each result says. The course is for people who already have B2. */
  var LOW_LEVEL_TEXT = 'Ten kurs jest dla osób, które mają już poziom B2, a zajęcia są w całości po hiszpańsku. ' +
    'Zostaw zgłoszenie, a damy znać, jeśli otworzymy grupę na niższym poziomie.';
  var RESULTS = {
    'B2':  { title: 'Poziom B2', cta: 'Zapisz się na kurs DELE B2', verdict: '¡Excelente! Tu nivel: B2.',
             text: 'Możesz od razu zacząć przygotowania do DELE B2.' },
    'B1+': { title: 'Mocne B1, blisko B2', cta: 'Zostaw zgłoszenie', verdict: '¡Muy bien! Casi B2.',
             text: 'Do B2 brakuje Ci niewiele. Kurs zakłada poziom B2, więc zostaw zgłoszenie, a wspólnie ocenimy, czy to dobry moment.' },
    'B1':  { title: 'Poziom B1', cta: 'Zostaw zgłoszenie', verdict: '¡Bien! Tu nivel: B1.', text: LOW_LEVEL_TEXT },
    'A2':  { title: 'Poziom A2', cta: 'Zostaw zgłoszenie', verdict: 'Todavía falta un poco. ¡Ánimo!', text: LOW_LEVEL_TEXT },
    'A1':  { title: 'Poziom A1', cta: 'Zostaw zgłoszenie', verdict: 'Todavía falta un poco. ¡Ánimo!', text: LOW_LEVEL_TEXT }
  };

  /* While sign-up is closed (no sign-up card on the page) the result does not invite people to write */
  if (!signupCard) {
    LOW_LEVEL_TEXT = 'Ten kurs jest dla osób, które mają już poziom B2, a zajęcia są w całości po hiszpańsku.';
    RESULTS['B1+'].text = 'Do B2 brakuje Ci niewiele. Ten kurs zakłada poziom B2.';
    ['B1', 'A2', 'A1'].forEach(function (level) { RESULTS[level].text = LOW_LEVEL_TEXT; });
    Object.keys(RESULTS).forEach(function (level) { RESULTS[level].cta = 'Zobacz ceny'; });
  }

  var state = { view: 'quiz', i: 0, answers: [], score: null, level: null };
  var locked = false;
  var testRun = { n: 1, at: 0 }; /* which attempt, and the last question answered in it */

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
    againBtn.hidden = true;
    signupLink.hidden = false;
    if (focus) sentence.focus({ preventScroll: true });
  }

  function choose(idx, gap, group, btn) {
    if (locked) return;
    locked = true;
    state.answers[state.i] = idx;
    testRun.at = state.i + 1;
    trackOnce('start' + testRun.n, 'level_test_start');
    trackOnce('q' + testRun.n + '-' + testRun.at, 'level_test_step', { question: testRun.at });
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
        track('level_test_done', { level: state.level, score: state.score });
        renderResult();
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
  /* Step 3 — the result: the checked sheet, the level in Polish and a button to the sign-up form.
     The form is its own block further down the page, because the test is optional. */
  function renderResult() {
    state.view = 'result';
    intro.hidden = true;
    dotsWrap.hidden = true;
    backBtn.hidden = true;
    signupLink.hidden = true;
    againBtn.hidden = false;
    progress.textContent = 'Wynik';
    paintDots();

    var result = RESULTS[state.level];
    var cta = el('a', { 'class': 'btn', href: signupCard ? '#zapis' : '#cena', id: 'result-cta' }, result.cta);
    cta.addEventListener('click', function () { leadSource = 'test'; });
    body.replaceChildren(
      checkedSheet(result),
      el('h3', { 'class': 'level', id: 'result-title', tabindex: '-1' }, result.title),
      el('p', {}, result.text),
      el('p', { 'class': 'note' }, 'To krótki test orientacyjny. Sprawdza gramatykę i słownictwo, bez mówienia i pisania.'),
      cta
    );

    /* The result is shown in the form and travels with the lead */
    if (testNote) {
      testNote.textContent = 'Wynik testu: ' + state.score + '/' + QUESTIONS.length + ' (' + state.level + ').';
      testNote.hidden = false;
    }
    paintMail();

    document.getElementById('result-title').focus({ preventScroll: true });
    keepCardInView();
  }

  function restart() {
    state = { view: 'quiz', i: 0, answers: [], score: null, level: null };
    testRun = { n: testRun.n + 1, at: 0 };
    track('level_test_restart');
    if (testNote) testNote.hidden = true;
    paintMail();
    renderQuiz(true);
    keepCardInView();
  }

  if (body && againBtn && backBtn && signupLink) {
    backBtn.addEventListener('click', function () {
      if (state.view === 'quiz' && state.i > 0) { state.i--; renderQuiz(true); }
    });
    againBtn.addEventListener('click', restart);
    renderQuiz(false);
  }


  /* ============================================
     SIGN-UP FORM — its own block; works with or without the test
     ============================================ */
  async function sendLead(payload) {
    var response = await fetch(LEAD_ENDPOINT, {
      method: 'POST',
      /* text/plain keeps this a simple request, so there is no CORS preflight */
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    var result = await response.json().catch(function () { return {}; });
    if (!response.ok || result.ok === false) {
      throw new Error((result && result.error) || 'Lead sending failed');
    }
    return result;
  }

  /* The visitor's own link, shown right after the form is sent */
  function shareBox(code) {
    var link = window.location.origin + '/?r=' + code;
    var box = el('div', { 'class': 'share' });
    var input = el('input', { type: 'text', readonly: '', value: link, 'aria-label': 'Twój link do polecania' });
    var copy = el('button', { type: 'button', 'class': 'btn small' }, 'Kopiuj link');
    var said = el('p', { 'class': 'note', role: 'status' });
    input.addEventListener('focus', function () { input.select(); });
    copy.addEventListener('click', function () {
      track('referral_share', { choice: 'copy' });
      var manual = function () { input.focus(); input.select(); said.textContent = 'Zaznaczyliśmy link. Skopiuj go z pola.'; };
      if (!navigator.clipboard) { manual(); return; }
      navigator.clipboard.writeText(link).then(function () { said.textContent = 'Link skopiowany.'; }, manual);
    });
    var row = el('div', { 'class': 'share-row' });
    row.append(input, copy);
    if (navigator.share) {
      var send = el('button', { type: 'button', 'class': 'btn small ghost' }, 'Wyślij');
      send.addEventListener('click', function () {
        track('referral_share', { choice: 'share' });
        navigator.share({ text: 'Zapisz się z mojego linku na kurs DELE B2, zapłacisz 50 zł mniej.', url: link }).catch(function () { /* closed */ });
      });
      row.append(send);
    }
    box.append(el('h4', {}, 'Poleć kurs i zapłać 100 zł mniej'),
      el('p', {}, 'To Twój link. Kto zapisze się z niego na kurs, zapłaci 50 zł mniej. Gdy ta osoba zapłaci, odejmiemy 100 zł od Twojej następnej wpłaty.'),
      row, said);
    return box;
  }

  function renderDone(email, preview, ref) {
    var box = el('div', { 'class': 'done', id: 'done', tabindex: '-1' });
    if (preview) {
      box.append(el('p', { 'class': 'notice' },
        'Podgląd strony. Formularz nie jest jeszcze podłączony, więc te dane nie zostały nigdzie wysłane.'));
    } else {
      box.append(el('h3', { 'class': 'level' }, 'Zgłoszenie wysłane'),
        el('p', {}, 'Odpiszemy na adres ' + email + ' w ciągu 2 dni roboczych.'));
      if (ref && ref.off) box.append(el('p', { 'class': 'ref-note' }, 'Zniżka ' + Number(ref.off) + ' zł z polecenia jest zapisana przy Twoim zgłoszeniu.'));
      else if (ref && refCode) box.append(el('p', { 'class': 'note' }, 'Zniżki z polecenia nie mogliśmy naliczyć: link jest Twój albo kurs masz już opłacony. Jeśli to pomyłka, odpisz na naszą wiadomość.'));
      if (ref && ref.code) box.append(shareBox(ref.code));
    }
    leadForm.replaceWith(box);
    box.focus({ preventScroll: true });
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

    if (!name.value.trim()) { error.textContent = 'Wpisz imię.'; name.focus(); track('lead_form_error', { error: 'name' }); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) {
      error.textContent = 'Wpisz poprawny adres e-mail, na przykład anna@example.com.';
      email.focus();
      track('lead_form_error', { error: 'email' });
      return;
    }
    if (!consent.checked) {
      error.textContent = 'Zaznacz zgodę, żebyśmy mogli się z Tobą skontaktować.';
      consent.focus();
      track('lead_form_error', { error: 'consent' });
      return;
    }
    /* Honeypot filled in: a bot. Pretend it worked and send nothing. */
    if (document.getElementById('lead-site').value) { renderDone(email.value.trim(), false); return; }
    if (!LEAD_ENDPOINT) { renderDone(email.value.trim(), true); return; }

    var tested = state.score !== null;
    var payload = {
      name: name.value.trim(),
      email: email.value.trim(),
      phone: phone.value.trim(),
      exam: EXAM,
      plan: planSelect.value,
      level: tested ? state.level : 'bez testu',
      score: tested ? state.score + '/' + QUESTIONS.length : null,
      page: window.location.href,
      source: leadSource,
      utm: getUtm(),
      ref: refCode,
      service: LEAD_SERVICE + ' / pakiet: ' + planSelect.value,
      timestamp: getLocalTimestamp()
    };

    /* Block the button to avoid duplicate leads */
    button.disabled = true;
    button.textContent = 'Wysyłanie...';
    try {
      var saved = await sendLead(payload);
      track('generate_lead', { plan: payload.plan, source: payload.source, level: payload.level, score: tested ? state.score : undefined });
      renderDone(payload.email, false, saved.ref);
    } catch (err) {
      button.disabled = false;
      button.textContent = label;
      track('lead_form_error', { error: 'send' });
      error.textContent = 'Nie udało się wysłać zgłoszenia. Sprawdź połączenie z internetem i spróbuj ponownie.';
    }
  }

  if (leadForm && planSelect) {
    leadForm.addEventListener('submit', onSubmit);
    leadForm.addEventListener('input', function () { trackOnce('form', 'lead_form_start', { source: leadSource }); });
    planSelect.addEventListener('change', function () { track('plan_change', { plan: planSelect.value }); });

    /* Phone: digits, plus sign and spaces only */
    document.getElementById('lead-phone').addEventListener('input', function () {
      this.value = this.value.replace(/[^\d+\s]/g, '');
    });

  }

  /* Every link to the sign-up block remembers where the visitor came from;
     the price buttons also pick the package */
  document.querySelectorAll('a[href="#zapis"]').forEach(function (link) {
    link.addEventListener('click', function () {
      leadSource = resolveSource(link);
      var plan = link.getAttribute('data-plan');
      var select = planSelect || mailPlan;
      if (plan && select) select.value = plan;
      paintMail();
      track('signup_click', { source: leadSource, plan: plan || 'none' });
    });
  });


  /* ============================================
     SIGN-UP BY E-MAIL — stands in for the form while the form is off.
     The letter is already filled in: package, test result and referral code.
     ============================================ */
  function paintMail() {
    if (!mailWrite) return;
    var lines = ['Dzień dobry,', '', 'chcę zapisać się na kurs DELE B2.', '', 'Imię: ', 'Pakiet: ' + mailPlan.value];
    if (state.score !== null) lines.push('Wynik testu na stronie: ' + state.score + '/' + QUESTIONS.length + ' (' + state.level + ')');
    if (refCode) lines.push('Kod polecenia: ' + refCode);
    mailWrite.href = 'mailto:' + mailAddress.value + '?subject=' + encodeURIComponent('Zapis na kurs DELE B2') +
      '&body=' + encodeURIComponent(lines.join('\r\n') + '\r\n');
    document.getElementById('ref-code').textContent = refCode;
  }

  if (mailWrite) {
    var mailCopy = document.getElementById('mail-copy');
    var mailSaid = document.getElementById('mail-said');
    var mailEvent = function (choice) {
      track('email_click', { source: leadSource, plan: mailPlan.value, level: state.level || (testCard ? 'bez testu' : undefined), choice: choice });
    };
    paintMail();
    mailPlan.addEventListener('change', function () { paintMail(); track('plan_change', { plan: mailPlan.value }); });
    mailWrite.addEventListener('click', function () { mailEvent('write'); });
    mailAddress.addEventListener('focus', function () { mailAddress.select(); });
    mailCopy.hidden = false;
    mailCopy.addEventListener('click', function () {
      mailEvent('copy');
      var manual = function () { mailAddress.focus(); mailAddress.select(); mailSaid.textContent = 'Zaznaczyliśmy adres. Skopiuj go z pola.'; };
      if (!navigator.clipboard) { manual(); return; }
      navigator.clipboard.writeText(mailAddress.value).then(function () { mailSaid.textContent = 'Adres skopiowany.'; }, manual);
    });
  }


  /* ============================================
     ANALYTICS — what people read, open and click
     ============================================ */
  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('a[href]');
    if (!link) return;
    var href = link.getAttribute('href');
    var social = /(facebook|instagram|tiktok)\.com/.exec(href);
    if (social) track('social_click', { network: social[1] });
    else if (href.indexOf('mailto:') === 0) { if (link !== mailWrite) track('email_click', { choice: 'footer' }); }
    else if (href.indexOf('platforma') === 0) track('login_click', { source: resolveSource(link) });
    else if (link.closest('.menu')) track('menu_click', { section: href.slice(1) });
    else if (href === '#sprawdz-poziom') track('level_test_click', { source: resolveSource(link) });
  });

  /* Which question was opened (closing one is not counted) */
  var faq = document.querySelector('.faq');
  if (faq) {
    faq.addEventListener('click', function (e) {
      var summary = e.target.closest('summary');
      if (summary && !summary.parentNode.open) track('faq_open', { faq: summary.textContent.slice(0, 100) });
    });
  }

  /* A section counts as seen after a second on screen */
  if ('IntersectionObserver' in window) {
    var onScreen = {};
    var seeSection = function (id) {
      if (onScreen[id]) trackOnce('see-' + id, 'section_view', { section: id });
    };
    var sectionObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var id = entry.target.id;
        clearTimeout(onScreen[id]);
        onScreen[id] = entry.isIntersecting ? setTimeout(seeSection, 1000, id) : 0;
      });
    }, { rootMargin: '-35% 0px -35% 0px' });
    document.querySelectorAll('main section[id]').forEach(function (section) { sectionObserver.observe(section); });
    /* Consent given: the section on screen right now has not been counted yet */
    document.addEventListener('analytics:on', function () { Object.keys(onScreen).forEach(seeSection); });
  }

  /* How far down the page; 25, 50, 75 and 100 % */
  var depthTimer = 0;
  window.addEventListener('scroll', function () {
    if (depthTimer) return;
    depthTimer = setTimeout(function () {
      depthTimer = 0;
      var page = document.documentElement;
      var percent = (window.scrollY + window.innerHeight) / page.scrollHeight * 100;
      [25, 50, 75, 100].forEach(function (mark) {
        if (percent >= mark - 1) trackOnce('depth' + mark, 'scroll_depth', { percent: mark });
      });
    }, 300);
  }, { passive: true });

  /* Left in the middle of the level test: the number is the last question answered */
  window.addEventListener('pagehide', function () {
    if (testRun.at && state.view === 'quiz') trackOnce('left' + testRun.n, 'level_test_abandon', { question: testRun.at });
  });

})();
