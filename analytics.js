/* ============================================
   Google Tag Manager with a cookie consent box (Consent Mode v2).
   Nothing is loaded from Google and no cookie is set before the visitor agrees.
   Two purposes, asked separately: statistics and advertising.
   Empty GTM_ID = off: no box, no footer button, no tracking.
   ============================================ */

(function () {
  'use strict';

  /* Container ID from Google Tag Manager, looks like GTM-XXXXXXX */
  var GTM_ID = 'GTM-WMZVNCV3';

  /* Set to true in the same change that adds a Meta or Google Ads tag to the container.
     The box then also asks about advertising, and everyone is asked again. */
  var ADS = false;

  var KEY = 'cookie-consent';
  var VERSION = ADS ? 2 : 1;
  var MAX_AGE = 365 * 864e5; /* ask again after a year */
  var current = null; /* { stats, ads } once the visitor has chosen */
  var active = false;
  var box = null;

  /* Consent commands must reach the data layer as an arguments object, not an array */
  function gtag() {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(arguments);
  }

  /* Data layer events for Tag Manager, sent by script.js: signup_click, level_test_done,
     generate_lead. Never pass names, e-mails or phone numbers here. */
  window.trackEvent = function (name, params) {
    if (active) window.dataLayer.push(Object.assign({ event: name }, params));
  };

  if (!GTM_ID) return;

  function readChoice() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && saved.v === VERSION && Date.now() - saved.at < MAX_AGE) {
        return { stats: saved.stats === true, ads: ADS && saved.ads === true };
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
    if (!active && !c.stats && !c.ads) return;
    if (!active) gtag('consent', 'default', signals({ stats: false, ads: false }));
    gtag('consent', 'update', signals(c));
    if (active) { window.dataLayer.push({ event: 'consent_change' }); return; }
    active = true;
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtm.js?id=' + GTM_ID;
    document.head.append(script);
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
    box.remove();
    box = null;
    apply(c);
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
    return { input: input, row: make('label', {}, [input, make('span', {}, [make('b', { textContent: label }), ' ' + note])]) };
  }

  function ask(focus) {
    if (box) return;
    var text = make('p', { textContent: ADS
      ? 'Za Twoją zgodą użyjemy cookies do statystyk (Google Analytics) i do reklam (Google Ads, Meta). Decyzję zmienisz w każdej chwili w stopce.'
      : 'Za Twoją zgodą użyjemy cookies Google Analytics, żeby wiedzieć, skąd trafiasz na stronę i co na niej czytasz. Decyzję zmienisz w każdej chwili w stopce.' });
    var row = make('div', { className: 'consent-row' }, [
      button('Odrzuć', function () { choose({ stats: false, ads: false }); }),
      button('Akceptuję', function () { choose({ stats: true, ads: ADS }); })
    ]);
    box = make('section', { className: 'consent-box', tabIndex: -1 }, [text, row]);
    box.setAttribute('aria-label', 'Zgoda na cookies');

    if (ADS) {
      var now = current || { stats: false, ads: false };
      var stats = option('Statystyki', 'skąd przychodzisz i co czytasz', now.stats);
      var ads = option('Reklamy', 'czy reklama zadziałała i komu ją pokazać', now.ads);
      var more = make('button', { type: 'button', className: 'consent-more', textContent: 'Wybierz osobno' });
      more.addEventListener('click', function () {
        more.replaceWith(make('div', { className: 'consent-options' }, [stats.row, ads.row,
          button('Zapisz wybór', function () { choose({ stats: stats.input.checked, ads: ads.input.checked }); })]));
        stats.input.focus();
      });
      box.append(more);
    }
    document.body.append(box);
    if (focus) box.focus({ preventScroll: true });
  }

  var docs = document.querySelector('.foot nav');
  if (docs) {
    var settings = make('button', { type: 'button', className: 'cookie-settings', textContent: 'Ustawienia cookies' });
    settings.addEventListener('click', function () { ask(true); });
    docs.append(settings);
  }

  current = readChoice();
  if (current) apply(current);
  else ask(false);
})();
