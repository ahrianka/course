/* ============================================
   Google Analytics 4 with a cookie consent box.
   Nothing is loaded from Google and no cookie is set before the visitor agrees.
   Empty GA_ID = analytics off: no box, no footer button, no tracking.
   ============================================ */

(function () {
  'use strict';

  /* Measurement ID from Google Analytics, looks like G-XXXXXXXXXX */
  var GA_ID = '';

  var KEY = 'cookie-consent';
  var MAX_AGE = 365 * 864e5; /* ask again after a year */
  var active = false;
  var box = null;

  /* Used by script.js. Never pass names, e-mails or phone numbers here. */
  window.trackEvent = function (name, params) {
    if (active) window.gtag('event', name, params || {});
  };

  if (!GA_ID) return;

  function readChoice() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && Date.now() - saved.at < MAX_AGE) return saved.choice;
    } catch (e) { /* ignore */ }
    return null;
  }

  function saveChoice(choice) {
    try { localStorage.setItem(KEY, JSON.stringify({ choice: choice, at: Date.now() })); } catch (e) { /* ignore */ }
  }

  function start() {
    if (active) return;
    active = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {
      analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
    });
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.append(script);
  }

  function clearCookies() {
    var domains = ['', '; domain=' + location.hostname, '; domain=.' + location.hostname.replace(/^www\./, '')];
    document.cookie.split(';').forEach(function (pair) {
      var name = pair.split('=')[0].trim();
      if (!/^_ga/.test(name)) return;
      domains.forEach(function (d) { document.cookie = name + '=; max-age=0; path=/' + d; });
    });
  }

  function choose(choice) {
    saveChoice(choice);
    box.remove();
    box = null;
    if (choice === 'yes') { start(); return; }
    if (active) {
      /* Consent withdrawn: stop Google's script, remove its cookies, start clean */
      window['ga-disable-' + GA_ID] = true;
      clearCookies();
      location.reload();
    }
  }

  function button(label, choice) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn small ghost';
    b.textContent = label;
    b.addEventListener('click', function () { choose(choice); });
    return b;
  }

  function ask(focus) {
    if (box) return;
    box = document.createElement('section');
    box.className = 'consent-box';
    box.setAttribute('aria-label', 'Zgoda na cookies');
    box.tabIndex = -1;
    var text = document.createElement('p');
    text.textContent = 'Za Twoją zgodą użyjemy cookies Google Analytics, żeby wiedzieć, skąd trafiasz na stronę ' +
      'i co na niej czytasz. Decyzję zmienisz w każdej chwili w stopce.';
    var row = document.createElement('div');
    row.append(button('Odrzuć', 'no'), button('Akceptuję', 'yes'));
    box.append(text, row);
    document.body.append(box);
    if (focus) box.focus({ preventScroll: true });
  }

  var docs = document.querySelector('.foot nav');
  if (docs) {
    var settings = document.createElement('button');
    settings.type = 'button';
    settings.className = 'cookie-settings';
    settings.textContent = 'Ustawienia cookies';
    settings.addEventListener('click', function () { ask(true); });
    docs.append(settings);
  }

  var choice = readChoice();
  if (choice === 'yes') start();
  else if (choice !== 'no') ask(false);
})();
