/* ============================================
   Google Tag Manager with a cookie consent box (Consent Mode v2).
   Nothing is loaded from Google and no cookie is set before the visitor agrees.
   Two purposes, asked separately: statistics and advertising.
   Empty GTM_ID = off: no box, no footer button, no tracking.
   ============================================ */

(function () {
  'use strict';

  /* Container ID from Google Tag Manager, looks like GTM-XXXXXXX */
  /* OFF since 30.12.2026, until the privacy policy is published. To switch back on: put 'GTM-WMZVNCV3'
     here, raise ?v= of this file in the pages and allow the Google and Meta hosts in _headers (see README). */
  var GTM_ID = '';

  /* Where the script runs, from data-mode on its tag:
     (none)   the course page: starts by itself;
     platform the student's page: waits for siteAnalytics.ready(), called once the login code
              is out of the address and it is clear that the person is not a teacher;
     settings the profile page: only the button that changes the choice, nothing is measured. */
  var MODE = (document.currentScript && document.currentScript.getAttribute('data-mode')) || 'site';

  var TEXTS = {
    pl: {
      intro: 'Za Twoją zgodą użyjemy cookies do statystyk (Google Analytics) i reklam (Google Ads, Meta). Bez zgody strona działa tak samo. ',
      site: 'Wybór zmienisz w każdej chwili na dole strony.', platform: 'Wybór zmienisz w każdej chwili w profilu.',
      reject: 'Odrzuć wszystkie', accept: 'Akceptuję wszystkie', more: 'Wybierz osobno', save: 'Zapisz wybór',
      pick: 'Zaznacz, na co się zgadzasz. Możesz zostawić oba pola puste.',
      stats: 'Statystyki', statsNote: 'Google Analytics: skąd trafiasz na stronę i co na niej robisz.',
      ads: 'Reklamy', adsNote: 'Google Ads i Meta: czy nasza reklama zadziałała i komu ją pokazać.',
      close: 'Zamknij bez zmian', settings: 'Ustawienia cookies'
    },
    uk: {
      intro: 'З твоєї згоди використаємо cookies для статистики (Google Analytics) і реклами (Google Ads, Meta). Без згоди сторінка працює так само. ',
      site: 'Вибір можна змінити будь-коли внизу сторінки.', platform: 'Вибір можна змінити будь-коли в профілі.',
      reject: 'Відхилити всі', accept: 'Приймаю всі', more: 'Вибрати окремо', save: 'Зберегти вибір',
      pick: 'Познач, на що погоджуєшся. Можна залишити обидва поля порожніми.',
      stats: 'Статистика', statsNote: 'Google Analytics: звідки ти приходиш на сторінку і що на ній робиш.',
      ads: 'Реклама', adsNote: 'Google Ads і Meta: чи спрацювала наша реклама і кому її показати.',
      close: 'Закрити без змін', settings: 'Налаштування cookies'
    },
    es: {
      intro: 'Con tu permiso usaremos cookies para estadísticas (Google Analytics) y publicidad (Google Ads, Meta). Sin permiso, la página funciona igual. ',
      site: 'Puedes cambiar tu elección en cualquier momento al final de la página.', platform: 'Puedes cambiar tu elección en cualquier momento en tu perfil.',
      reject: 'Rechazar todas', accept: 'Aceptar todas', more: 'Elegir por separado', save: 'Guardar elección',
      pick: 'Marca lo que aceptas. Puedes dejar las dos casillas vacías.',
      stats: 'Estadísticas', statsNote: 'Google Analytics: cómo llegas a la página y qué haces en ella.',
      ads: 'Publicidad', adsNote: 'Google Ads y Meta: si nuestro anuncio ha funcionado y a quién mostrarlo.',
      close: 'Cerrar sin cambios', settings: 'Configuración de cookies'
    }
  };
  var text = TEXTS[document.documentElement.lang] || TEXTS.pl;

  var KEY = 'cookie-consent';
  /* Raise when the purposes or the companies named in the box change: everyone is asked again */
  var VERSION = 3;
  var MAX_AGE = 365 * 864e5; /* ask again after a year */
  var current = null; /* { stats, ads } once the visitor has chosen */
  var active = false;
  var box = null;
  var opener = null; /* the settings button that opened the box; focus goes back to it */

  /* Consent commands must reach the data layer as an arguments object, not an array */
  function gtag() {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(arguments);
  }

  /* Every parameter an event may carry. The data layer remembers old values, so each event
     resets the ones it does not use. A new name also needs a variable in the container. */
  var PARAMS = ['source', 'plan', 'level', 'score', 'section', 'percent', 'question', 'faq',
    'network', 'error', 'choice', 'part', 'timeout'];

  /* Sends one event through Tag Manager; returns false without consent.
     The container forwards every event with site_event 'yes', so new ones need no new tag.
     The mark is taken off right after, or the container's own events would be forwarded too.
     Never pass names, e-mails, phone numbers, ids or what people typed. */
  window.trackEvent = function (name, params) {
    if (!active) return false;
    var data = { event: name, site_event: 'yes' };
    PARAMS.forEach(function (key) { data[key] = undefined; });
    window.dataLayer.push(Object.assign(data, params));
    window.dataLayer.push({ site_event: undefined });
    return true;
  };

  function cleanReferrer() {
    try { var from = new URL(document.referrer); return from.origin + from.pathname; } catch (e) { return ''; }
  }

  /* Address without the hash and unknown parameters: on the platform they carry one-time login codes */
  function cleanAddress() {
    var kept = new URLSearchParams();
    new URLSearchParams(location.search).forEach(function (value, key) {
      if (/^(utm_[a-z_]+|gclid|gad_[a-z]+|gbraid|wbraid|fbclid|ttclid)$/.test(key)) kept.append(key, value);
    });
    var query = kept.toString();
    return location.origin + location.pathname + (query ? '?' + query : '');
  }

  if (!GTM_ID) {
    /* Off: forget the choice and the cookies of those who agreed earlier; they will be asked again */
    try { localStorage.removeItem(KEY); } catch (e) { /* storage is off */ }
    clearCookies(/^(_ga|_gcl|_gac|_fbp$|_fbc$)/);
    return;
  }

  function readChoice() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && saved.v === VERSION && Date.now() - saved.at < MAX_AGE) {
        return { stats: saved.stats === true, ads: saved.ads === true };
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function saveChoice(c) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: VERSION, at: Date.now(), stats: c.stats, ads: c.ads }));
    } catch (e) { /* ignore */ }
  }

  function signals(c) {
    var ads = c.ads ? 'granted' : 'denied';
    return {
      analytics_storage: c.stats ? 'granted' : 'denied', ad_storage: ads, ad_user_data: ads, ad_personalization: ads
    };
  }

  /* The container loads only when at least one purpose is allowed */
  function apply(c) {
    if (MODE === 'settings') return;
    if (!active && !c.stats && !c.ads) return;
    if (!active) gtag('consent', 'default', signals({ stats: false, ads: false }));
    gtag('consent', 'update', signals(c));
    if (active) { window.dataLayer.push({ event: 'consent_change' }); return; }
    active = true;
    window.dataLayer.push({ page_address: cleanAddress(), page_from: cleanReferrer() });
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtm.js?id=' + GTM_ID;
    document.head.append(script);
    document.dispatchEvent(new Event('analytics:on'));
  }

  function clearCookies(pattern) {
    var domains = ['', '; domain=' + location.hostname, '; domain=.' + location.hostname.replace(/^www\./, '')];
    document.cookie.split(';').forEach(function (pair) {
      var name = pair.split('=')[0].trim();
      if (!pattern.test(name)) return;
      domains.forEach(function (d) { document.cookie = name + '=; max-age=0; path=/' + d; });
    });
  }

  function choose(c) {
    var before = current || { stats: false, ads: false };
    var withdrawn = (before.stats && !c.stats) || (before.ads && !c.ads);
    current = c;
    saveChoice(c);
    close();
    apply(c);
    window.trackEvent('cookie_choice', { choice: c.stats && c.ads ? 'all' : c.stats ? 'stats' : c.ads ? 'ads' : 'none' });
    if (withdrawn) {
      /* Remove the cookies of the purpose taken back and start without its tags */
      if (!c.stats) clearCookies(/^_ga/);
      if (!c.ads) clearCookies(/^(_gcl|_gac|_fbp$|_fbc$)/);
      location.reload();
    }
  }

  function make(tag, props, children) {
    var node = Object.assign(document.createElement(tag), props);
    node.append.apply(node, children || []);
    return node;
  }

  function button(label, onClick) {
    var b = make('button', { type: 'button', className: 'btn small ghost', textContent: label });
    b.addEventListener('click', onClick);
    return b;
  }

  function option(label, note, checked) {
    var input = make('input', { type: 'checkbox', checked: checked });
    return {
      input: input,
      row: make('label', {}, [input, make('span', {}, [make('b', { textContent: label }), make('span', { textContent: note })])])
    };
  }

  function close() {
    var inside = box.contains(document.activeElement);
    box.remove();
    box = null;
    if (inside && opener && opener.isConnected) opener.focus({ preventScroll: true });
  }

  /* First view: reject and accept side by side, equally visible, plus the way to choose separately */
  function askView() {
    var more = make('button', { type: 'button', className: 'consent-more', textContent: text.more });
    more.addEventListener('click', function () { show(optionsView()); });
    return [
      make('p', { textContent: text.intro + (MODE === 'site' ? text.site : text.platform) }),
      make('div', { className: 'consent-row' }, [
        button(text.reject, function () { choose({ stats: false, ads: false }); }),
        button(text.accept, function () { choose({ stats: true, ads: true }); })
      ]),
      more
    ];
  }

  /* Second view, also opened from the footer: one switch per purpose, off unless already allowed */
  function optionsView() {
    var now = current || { stats: false, ads: false };
    var stats = option(text.stats, text.statsNote, now.stats);
    var ads = option(text.ads, text.adsNote, now.ads);
    return [
      make('p', { textContent: text.pick }),
      make('div', { className: 'consent-options' }, [stats.row, ads.row]),
      make('div', { className: 'consent-row' }, [
        button(text.save, function () { choose({ stats: stats.input.checked, ads: ads.input.checked }); }),
        button(text.accept, function () { choose({ stats: true, ads: true }); })
      ])
    ];
  }

  function show(content) {
    var head = [make('h2', { textContent: 'Cookies', id: 'consent-title' })];
    if (current) {
      /* Someone who has already chosen can leave without changing anything */
      var x = make('button', { type: 'button', className: 'consent-close', textContent: '×' });
      x.setAttribute('aria-label', text.close);
      x.addEventListener('click', close);
      head.push(x);
    }
    var first = !box;
    if (first) {
      box = make('section', { className: 'consent-box', tabIndex: -1 });
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-labelledby', 'consent-title');
      box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && current) close(); });
      /* First in the page, so the keyboard reaches it before everything else */
      document.body.prepend(box);
    }
    box.replaceChildren.apply(box, [make('div', { className: 'consent-head' }, head)].concat(content));
    if (!first || current) box.focus({ preventScroll: true });
  }

  /* The button that opens the choice again; the platform puts it where it fits */
  function settingsButton(className) {
    var b = make('button', { type: 'button', className: className, textContent: text.settings });
    b.addEventListener('click', function () {
      opener = b;
      show(current ? optionsView() : askView());
    });
    return b;
  }

  current = readChoice();
  var started = false;
  function ready() {
    if (started) return;
    started = true;
    if (current) apply(current);
    else show(askView());
  }

  window.siteAnalytics = { ready: ready, settingsButton: settingsButton };

  if (MODE === 'site') {
    var docs = document.querySelector('.foot nav');
    if (docs) docs.append(settingsButton('cookie-settings'));
    ready();
  }
})();
