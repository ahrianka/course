// Кабінет учня. Інтерфейс польською, завдання іспанською.
'use strict';
const NAMES = { lectura: T('Czytanie'), auditiva: T('Słuchanie'), escrita: T('Pisanie'), oral: T('Mówienie') };
const ES = { lectura: 'Comprensión de lectura', auditiva: 'Comprensión auditiva', escrita: 'Expresión e interacción escritas', oral: 'Expresión e interacción orales' };
const plural = (n, one, few, many) => n + ' ' + (n === 1 || LANG === 'uk' && n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const PLAYS = p => p.plays === 1 ? T('Każde nagranie włączysz tylko raz i nie da się go zatrzymać') : T('Każde nagranie odtworzysz najwyżej 2 razy');
const ABOUT = {
  lectura: p => [plural(p.tasks, T('zadanie'), T('zadania'), T('zadań')), p.total && plural(p.total, T('pytanie'), T('pytania'), T('pytań'))].filter(Boolean).join(', '),
  auditiva: p => [plural((p.tracks || []).length, T('nagranie'), T('nagrania'), T('nagrań')), p.total && plural(p.total, T('pytanie'), T('pytania'), T('pytań'))].filter(Boolean).join(', ') + '. ' + PLAYS(p),
  escrita: p => T('Tekst na ') + p.words.join('–') + T(' słów') + (p.tracks && p.tracks.length ? T('. Przygotuj słuchawki, bo usłyszysz nagranie. ') + PLAYS(p) : ''),
  oral: p => T('Przygotowanie ') + clock(p.prep) + T(' min, ') + (p.record ? T('nagranie do ') + clock(p.record) + T(' min') : plural(p.tasks, T('zadanie'), T('zadania'), T('zadań'))) + T('. Potrzebny mikrofon')
};
const CRITERIA = {
  escrita: [T('Zgodność z poleceniem'), T('Spójność'), T('Poprawność'), T('Zakres językowy')],
  oral: [T('Spójność'), T('Płynność'), T('Poprawność'), T('Zakres językowy')]
};
let leave = () => true; // що зробити, коли учень іде з екрана частини

const pts = n => n === null || n === undefined ? '–' : String(n).replace('.', ',');
const oops = e => isCode(e, 'bad_code') ? T('Ten kod nie pasuje. Sprawdź go w wiadomości od lektorki.')
  : isCode(e, 'no_access') ? T('Dostęp do zadań jest teraz zamknięty. Napisz do lektorki.')
  : isCode(e, 'section_closed') ? T('Czas na tę część już minął.')
  : isCode(e, 'Invalid login') ? T('E-mail albo hasło się nie zgadza.')
  : isCode(e, 'not confirmed') ? T('Najpierw potwierdź e-mail. Kliknij link w wiadomości od nas.')
  : isCode(e, 'different from the old') ? T('Nowe hasło musi się różnić od starego.')
  : isCode(e, 'reauthentication') || isCode(e, 'urrent password') ? T('Ze względów bezpieczeństwa wyloguj się i użyj opcji „Nie pamiętam hasła”.')
  : isCode(e, 'already registered') ? T('To konto już istnieje. Zaloguj się.')
  : isCode(e, 'Password should') || isCode(e, 'weak') ? T('Hasło jest za słabe. Użyj co najmniej 8 znaków.')
  : isCode(e, 'rate limit') || isCode(e, 'security purposes') ? T('Za dużo prób. Odczekaj chwilę i spróbuj ponownie.')
  : T('Coś poszło nie tak. Sprawdź internet i spróbuj ponownie.');

// ---------- аналітика ----------
// Події для Google Analytics, лише після згоди на cookies (../analytics.js). Без імен, пошт, номерів, назв, відповідей і балів.
// Нічого не робить, коли скрипт заблоковано або викладач дивиться очима учня, і ніколи не заважає тесту.
const measured = () => !asStudent && !rehearsing && typeof window.siteAnalytics === 'object';
function stats(name, params) { try { if (measured()) window.trackEvent(name, params); } catch (e) { /* тест важливіший */ } }
function statsReady() { try { if (measured()) window.siteAnalytics.ready(); } catch (e) { /* тест важливіший */ } }
const cookieButton = () => { try { return measured() && window.siteAnalytics.settingsButton('linkbtn'); } catch (e) { return false; } };
const why = e => isCode(e, 'Invalid login') ? 'bad_login' : isCode(e, 'already registered') ? 'taken' : isCode(e, 'Password should') || isCode(e, 'weak') ? 'weak_password'
  : isCode(e, 'rate limit') || isCode(e, 'security purposes') ? 'rate_limit' : 'other';
let arrival = ''; // вхід рахуємо на головній, коли вже ясно, що це учень
let finishedIn = 0; // спроба, у якій щойно завершено частину

// ---------- вхід ----------
const PAGE = location.href.split(/[?#]/)[0];
// Викладач потрапляє в панель. Адреса з ?uczen показує йому кабінет очима учня.
const asStudent = new URLSearchParams(location.search).has('uczen');
let opened0 = ''; // яка форма відкрита, щоб зміна мови її не закрила
onLang.where = () => opened0;
// Логотип веде на головний екран людини: гостя на сайт курсу, учня до його завдань, викладача в панель.
const brandTo = href => { document.querySelector('.brand').href = href; };
function auth(mode, note) {
  if (mode === 'signup' && !SIGNUP_OPEN) mode = 'login';
  trail.step('auth', mode); paused = '';
  opened0 = mode; brandTo('../'); statsReady();
  const signup = mode === 'signup';
  show(h('section.auth', h('h1', signup ? T('Załóż konto') : T('Zaloguj się')), note && h('p.notice', note),
    h('p.soft', signup ? T('Konto jest potrzebne, żeby zapisać Twoje odpowiedzi i pokazać wynik.') : T('Wspólne logowanie dla uczniów i lektorów.')),
    form([
      signup && field(T('Imię i nazwisko'), { name: 'name', type: 'text', required: true, maxlength: 120, autocomplete: 'name' }),
      field(T('E-mail'), { name: 'email', type: 'email', required: true, autocomplete: 'email' }),
      field(signup ? T('Hasło (co najmniej 8 znaków)') : T('Hasło'), { name: 'pass', type: 'password', required: true, minlength: signup ? 8 : null, autocomplete: signup ? 'new-password' : 'current-password' }),
      signup && h('label.consent', h('input', { type: 'checkbox', name: 'ok', required: true }), h('span', T('Zgadzam się na zapisanie moich odpowiedzi i nagrania głosu, żeby lektorka mogła sprawdzić test.')))
    ], signup ? T('Załóż konto') : T('Zaloguj się'), async f => {
      const email = f.get('email').trim(), password = f.get('pass');
      const { data, error } = signup
        ? await sb.auth.signUp({ email, password, options: { data: { full_name: f.get('name').trim() }, emailRedirectTo: PAGE } })
        : await sb.auth.signInWithPassword({ email, password });
      if (error && isCode(error, 'not confirmed')) return confirmEmail(email, T('To konto czeka na potwierdzenie adresu e-mail.'));
      // Для вже зайнятої адреси Supabase не дає помилки, а повертає користувача без способів входу.
      const failed = error || (signup && data.user && data.user.identities && !data.user.identities.length && new Error('already registered'));
      if (failed) { stats(signup ? 'sign_up_error' : 'login_error', { error: why(failed) }); throw failed; }
      if (signup) stats('sign_up'); else arrival = 'login';
      keepLang();
      if (!data.session) return confirmEmail(email, T('Wysłaliśmy wiadomość na ') + email + '.');
      home();
    }, oops),
    SIGNUP_OPEN && h('button.linkbtn', { type: 'button', onclick: () => auth(signup ? 'login' : 'signup') }, signup ? T('Mam już konto') : T('Zarejestruj się')),
    !signup && h('button.linkbtn', { type: 'button', onclick: () => forgot() }, T('Nie pamiętam hasła')), cookieButton()));
}
function confirmEmail(email, text) {
  show(h('section.auth', h('h1', T('Potwierdź e-mail')), h('p', text + T(' Kliknij link w wiadomości, a wrócisz tutaj i zaczniesz.')),
    h('p.soft', T('Nie ma wiadomości? Sprawdź folder ze spamem albo wyślij ją jeszcze raz.')),
    form([], T('Wyślij ponownie'), async () => {
      const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: PAGE } });
      if (error) throw error;
      confirmEmail(email, T('Wysłaliśmy nową wiadomość na ') + email + '.');
    }, oops),
    h('button.linkbtn', { type: 'button', onclick: () => auth('login') }, T('Wróć do logowania'))));
}
function forgot(note) {
  trail.step('auth', 'forgot');
  opened0 = 'forgot';
  show(h('section.auth', h('h1', T('Nie pamiętam hasła')), note && h('p.notice', note), h('p.soft', T('Podaj e-mail z konta. Wyślemy link do ustawienia nowego hasła.')),
    form([field(T('E-mail'), { name: 'email', type: 'email', required: true, autocomplete: 'email' })], T('Wyślij link'), async f => {
      const { error } = await sb.auth.resetPasswordForEmail(f.get('email').trim(), { redirectTo: PAGE });
      if (error) throw error;
      stats('password_reset');
      show(h('section.auth', h('h1', T('Sprawdź pocztę')), h('p', T('Jeśli mamy konto z tym adresem, link do zmiany hasła jest już w drodze. Zajrzyj też do spamu.')),
        h('button.linkbtn', { type: 'button', onclick: () => auth('login') }, T('Wróć do logowania'))));
    }, oops), h('button.linkbtn', { type: 'button', onclick: () => auth('login') }, T('Wróć do logowania'))));
}
function newPassword() {
  opened0 = 'pass';
  show(h('section.auth', h('h1', T('Ustaw nowe hasło')), form([field(T('Nowe hasło (co najmniej 8 znaków)'), { name: 'pass', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })], T('Zapisz hasło'), async f => {
    const { error } = await sb.auth.updateUser({ password: f.get('pass') });
    if (error) throw error;
    home(T('Hasło zmienione.'));
  }, oops)));
}

// ---------- запасна копія ----------
// Усе, що сервер ще не підтвердив, лежить і на пристрої: телефон може закрити застосунок або втратити зв'язок будь-якої миті.
const spare = {
  key: (id, s) => 'kopia:' + id + ':' + s,
  save(id, s, answers) { if (!rehearsing) try { localStorage.setItem(this.key(id, s), JSON.stringify(answers)); } catch (e) { /* немає місця: лишається сервер */ } },
  read(id, s) { try { return JSON.parse(localStorage.getItem(this.key(id, s))); } catch (e) { return null; } },
  drop(id, s) { try { localStorage.removeItem(this.key(id, s)); } catch (e) { /* сховище заборонене */ } }
};
// Записи голосу завеликі для localStorage, тому вони в IndexedDB: { спроба: { i, blob, seconds } }.
function voices(mode, run) {
  return new Promise((yes, no) => {
    const open = indexedDB.open('dogadamos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('nagrania');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('nagrania', mode), ask = run(tx.objectStore('nagrania'));
      tx.oncomplete = () => { db.close(); yes(ask.result); };
      tx.onerror = tx.onabort = () => { db.close(); no(tx.error); };
    };
  });
}
const voice = {
  // Запис зберігаємо як байти: старі Safari не вміють тримати в базі Blob.
  save: async (id, i, blob, seconds) => { if (!rehearsing) try { const bytes = await blob.arrayBuffer(); await voices('readwrite', x => x.put({ i, bytes, type: blob.type, seconds }, id)); } catch (e) { /* лишається в пам'яті вкладки */ } },
  read: async id => { if (rehearsing) return null; try { const x = await voices('readonly', x => x.get(id)); return x ? { i: x.i, seconds: x.seconds, blob: new Blob([x.bytes], { type: x.type }) } : null; } catch (e) { return null; } },
  drop: async id => { try { await voices('readwrite', x => x.delete(id)); } catch (e) { /* нічого */ } }
};
const nameFile = blob => 'nagranie.' + (blob.type.includes('mp4') ? 'm4a' : 'webm');
// Записи, які лишилися на пристрої, бо застосунок закрили до надсилання.
async function waitingVoices(tests) {
  const out = [];
  for (const t of tests) {
    const a = t.attempt, st = a && a.sections.oral, kept = st && await voice.read(a.id);
    if (!kept) continue;
    out.push(st.finished
      ? h('section.card.open', h('div', h('h2', T('Nagranie nie dotarło na czas')), h('p', t.title + '. ' + T('Pobierz plik i wyślij go lektorce.'))),
        h('div.cta', h('a.btn.small', { href: URL.createObjectURL(kept.blob), download: nameFile(kept.blob) }, T('Pobierz nagranie')), h('button.linkbtn', { type: 'button', onclick: async ev => { const card = ev.target.closest('.card'); await voice.drop(a.id); card.remove(); } }, T('Usuń z urządzenia'))))
      : h('section.card.open', h('div', h('h2', T('Nagranie czeka na wysłanie')), h('p', t.title)), h('button.btn.small', { type: 'button', onclick: () => open(a.id, 'oral') }, T('Wyślij teraz'))));
  }
  return out;
}
// Екран не гасне, доки йде частина: інакше телефон перерве запис або аудіо.
let awake = null;
async function keepAwake(on) {
  try {
    if (!on) { const x = awake; awake = null; if (x) await x.release(); }
    else if (navigator.wakeLock && document.visibilityState === 'visible') awake = await navigator.wakeLock.request('screen');
  } catch (e) { /* браузер не дозволив: екран поводиться як завжди */ }
}
document.addEventListener('visibilitychange', () => { if (document.body.classList.contains('exam')) keepAwake(true); });

// ---------- головна ----------
let paused = ''; // що сказати на головній після виходу з частини
async function home(note, again) {
  opened0 = '';
  trail.step('home');
  if (paused) { note = note || paused; paused = ''; }
  if (location.hash || location.search && !asStudent) history.replaceState(history.state, '', location.pathname + (asStudent ? location.search : ''));
  signedIn(true);
  let d;
  try { d = await rpc('my_home'); }
  catch (e) { return show(h('p.notice', oops(e)), h('button.btn', { onclick: () => home() }, T('Spróbuj ponownie'))); }
  if (d.is_teacher && !asStudent) return location.replace('panel.html');
  if (d.is_teacher) return studentView(new URLSearchParams(location.search).get('uczen'));
  brandTo('./'); statsReady();
  if (arrival) { stats(arrival); arrival = ''; }
  if (finishedIn && d.tests.some(t => t.attempt && t.attempt.id === finishedIn && t.attempt.status === 'submitted')) stats('test_submitted');
  finishedIn = 0;
  const offset = Date.parse(d.now) - Date.now();
  const files = d.tests.filter(t => t.kind === 'material'), exams = d.tests.filter(t => t.kind !== 'material'), is = (t, x) => t.attempt && t.attempt.status === x;
  const waiting = exams.filter(t => is(t, 'submitted')), ready = exams.filter(t => is(t, 'published')), todo = exams.filter(t => !waiting.includes(t) && !ready.includes(t));
  const stuck = await waitingVoices(exams);
  show(h('h1', d.name ? T('Cześć, ') + d.name.split(' ')[0] + '!' : T('Cześć!')), typeof note === 'string' && h('p.notice', { role: 'status' }, note), stuck,
    todo.map(t => testCard(t, offset)),
    waiting.length > 0 && h('section.rows', h('h2', T('Czeka na sprawdzenie')), waiting.map(t => testCard(t, offset))),
    ready.length > 0 && h('section.rows', h('h2', T('Sprawdzone')), ready.map(t => testCard(t, offset))),
    files.length > 0 && h('section.rows', h('h2', T('Materiały')), files.map(t => testCard(t, offset))),
    !d.access && noAccess(d, again),
    d.access && !d.tests.length && h('p.notice', T('Nie masz jeszcze zadań. Pojawią się tutaj, gdy lektorka je przydzieli.')),
    !rehearsing && installCard(true));
  if (typeof note === 'string') window.scrollTo(0, 0); // повідомлення стоїть угорі
}
// Доступ відкриває школа. Хто вже вчився, бачить інший текст, ніж новий учень.
function noAccess(d, again) {
  const mail = 'kurs@dogadamos.com', at = new Date(d.now).toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' });
  return h('div.empty', h('h2', d.returning ? T('Dostęp do zadań jest zamknięty') : T('Konto jest gotowe')),
    h('p', d.returning ? T('Twoje prace i wyniki są zapisane. Zobaczysz je znowu, gdy szkoła otworzy dostęp.') : T('Teraz szkoła musi otworzyć Ci dostęp do zadań. Robimy to po potwierdzeniu miejsca na kursie.')),
    d.returning !== undefined && h('p', T('Gdy dostęp będzie otwarty, wyślemy Ci e-mail.')),
    h('p', T('Masz pytanie albo to trwa za długo? Napisz: '), h('a', { href: 'mailto:' + mail }, mail)),
    h('p.soft', { role: 'status' }, again && T('Sprawdzone o ') + at + T('. Dostęp jest jeszcze zamknięty.')),
    h('button.btn.small.ghost', { onclick: ev => { ev.target.disabled = true; home(undefined, true); } }, T('Sprawdź ponownie')));
}
function testCard(t, offset) {
  const a = t.attempt, parts = SECTIONS.filter(s => t.parts && t.parts[s]), next = a && parts.find(s => !(a.sections[s] && a.sections[s].finished));
  if (a && t.kind === 'material') return h('article.item', h('div.whom', h('b', t.title)), h('button.btn.small.ghost', { onclick: () => material(a.id) }, T('Otwórz')));
  if (!a) return h('section.card', h('h2', t.title),
    parts.length > 0 && h('p', T('Części: ') + parts.map(s => NAMES[s].toLowerCase()).join(', ') + T('. Każda ma osobny czas, a przerwę możesz zrobić między częściami. Zegar rusza, gdy otworzysz część, i nie da się go zatrzymać.')),
    parts.length > 0 && h('p', T('Złe odpowiedzi nie odejmują punktów, więc odpowiedz na wszystko.')),
    form([field(T('Kod dostępu od lektorki'), { name: 'code', type: 'text', required: true, autocomplete: 'off', autocapitalize: 'characters' })], T('Otwórz'),
      async f => { await rpc('start_attempt', { p_test: t.id, p_code: f.get('code') }); stats('test_start'); home(); }, oops));
  if (a.status === 'published') return h('article.item', h('div.whom', h('b', t.title), pastLink(a)),
    h('button.btn.small.ghost', { onclick: () => result(a.id) }, T('Zobacz wynik')));
  if (a.status === 'submitted') return h('article.item', h('div.whom', h('b', t.title), h('small', T('Punkty zobaczysz tutaj, gdy lektorka skończy sprawdzać.')), pastLink(a)));
  const done = parts.filter(s => a.sections[s] && a.sections[s].finished).length;
  return h('section.card', h('h2', t.title), parts.length > 1 && h('p.soft', T('Ukończone części: ') + done + T(' z ') + parts.length),
    !parts.length && h('p.soft', T('Lektorka jeszcze to przygotowuje.')),
    parts.length > 0 && h('p.soft', parts.includes('escrita') || parts.includes('oral') ? T('Wynik zobaczysz tutaj, gdy zrobisz wszystko, a lektorka sprawdzi pracę.') : T('Wynik zobaczysz tutaj od razu po zakończeniu.')), h('ol.sections', parts.map(s => {
      const st = a.sections[s];
      const left = st && !st.finished ? (Date.parse(st.deadline) - Date.now() - offset) / 1000 : 0;
      return h('li' + (st && st.finished ? '.done' : ''), h('div', h('b', NAMES[s]), h('span', ABOUT[s](t.parts[s]))),
        st && st.finished ? h('span.state', T('Gotowe'))
          : h('button.btn.small' + (st || s === next ? '' : '.ghost'), { onclick: () => st ? open(a.id, s) : confirmStart(a.id, s, t.parts[s]) },
            st ? T('Wróć (') + clock(left) + ')' : T('Zacznij, ') + t.minutes[s] + T(' min')));
    })), pastLink(a));
}
// Що чекає в говорінні: скільки готуватися, скільки говорити і що лишається в запасі.
function oralPlan(part) {
  const min = n => h('b', String(+(n / 60).toFixed(1)).replace('.', ',') + T(' min:')), many = part.tasks > 1, spare = part.minutes * 60 - part.prep - (part.record || 0);
  return [h('p', T('Czas: ') + part.minutes + T(' min. Zegar rusza od razu i nie zatrzymuje się po zamknięciu strony.')),
    h('ul.plan', part.prep > 0 && h('li', min(part.prep), ' ', many ? T('Przeczytaj zadania i zrób notatki.') : T('Przeczytaj zadanie i zrób notatki.')),
      part.record ? [h('li', min(part.record), ' ', T('Omów co najmniej 3 propozycje (zalety i wady), wybierz najlepszą i powiedz swoje zdanie.')), spare > 0 && h('li', min(spare), ' ', T('Zapas na mikrofon i zapisanie nagrania.'))]
        : h('li', many ? T('Potem nagraj odpowiedź do każdego zadania osobno.') : T('Potem nagraj odpowiedź.'))),
    h('p', T('Masz tylko jedną próbę, tak jak na egzaminie. Nagrania nie można powtórzyć.'))];
}
function confirmStart(id, s, part) {
  trail.step('confirm', id, s, part);
  show(h('section.card.narrow', h('h1', NAMES[s]), s === 'oral' ? oralPlan(part) : [h('p', ABOUT[s](part) + '.'),
    h('p', T('Czas: ') + part.minutes + T(' min. Zegar rusza od razu i liczy czas także po zamknięciu strony. Odpowiedzi zapisują się same.'))],
    (part.tracks || []).length > 0 && h('p', T('Odsłuchanie liczy się od razu po naciśnięciu „Posłuchaj”, także gdy je przerwiesz lub zamkniesz stronę.')),
    (s === 'oral' || (part.tracks || []).length > 0) && soundCheck(s === 'oral'),
    h('div.cta', h('button.btn', { onclick: ev => { ev.target.disabled = true; open(id, s, true); } }, T('Zaczynam')), h('button.btn.ghost', { onclick: () => home() }, T('Jeszcze nie')))));
}
// Без обробки для дзвінків: шумозаглушення й придушення луни з'їдають тихі звуки, а за записом оцінюють вимову.
async function microphone() {
  const clean = { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 }, id = localStorage.getItem('mic');
  if (id) try { return await navigator.mediaDevices.getUserMedia({ audio: { ...clean, deviceId: { exact: id } } }); } catch (e) { if (e.name === 'NotAllowedError') throw e; localStorage.removeItem('mic'); } // мікрофон від'єднали
  return navigator.mediaDevices.getUserMedia({ audio: clean });
}
// AAC у Safari потребує більше місця на ту саму якість, ніж Opus.
const taping = stream => {
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(x => MediaRecorder.isTypeSupported(x));
  return new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: type === 'audio/mp4' ? 128000 : 64000 });
};
const kind = rec => rec.mimeType.split(';')[0];
// Перевірка звуку до старту годинника.
function soundCheck(mic) {
  const out = h('p.soft');
  const meter = h('div.meter', h('i'));
  meter.hidden = true;
  const heard = h('div'), source = h('div');
  let link = '';
  // Пробний запис тими самими налаштуваннями, що й на іспиті: учень чує себе ще до старту годинника.
  const trial = async (button, ctx) => {
    button.disabled = true; heard.replaceChildren(); URL.revokeObjectURL(link);
    let stream;
    try { stream = await microphone(); } catch (e) { ctx.close(); button.disabled = false; out.textContent = T('Brak dostępu do mikrofonu. Zezwól na niego w ustawieniach przeglądarki.'); return; }
    const an = ctx.createAnalyser(), buf = new Float32Array(an.fftSize), chunks = [], rec = taping(stream), end = Date.now() + 6000;
    let loud = false;
    ctx.createMediaStreamSource(stream).connect(an);
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      clearInterval(t); stream.getTracks().forEach(x => x.stop()); ctx.close(); meter.hidden = true;
      if (!meter.isConnected) return;
      button.disabled = false; button.textContent = T('Nagraj próbę jeszcze raz');
      out.textContent = loud ? T('Posłuchaj próby. Tak samo usłyszy Cię lektorka.') : T('Nic nie słychać. Sprawdź, czy wybrany jest dobry mikrofon.');
      const blob = new Blob(chunks, { type: kind(rec) }); link = URL.createObjectURL(blob); heard.replaceChildren(await playback(blob, link));
    };
    const t = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      const v = Math.max(...buf.map(Math.abs));
      if (v > .02) loud = true;
      meter.firstChild.style.width = Math.min(100, v * 160) + '%';
      if ((Date.now() > end || !meter.isConnected) && rec.state !== 'inactive') rec.stop();
    }, 80);
    rec.start(); meter.hidden = false; out.textContent = T('Mów przez 6 sekund zwykłym głosem, potem posłuchasz nagrania.');
    choose(stream);
  };
  // Назви мікрофонів браузер показує лише після дозволу.
  const choose = async stream => {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId));
    const track = stream.getAudioTracks()[0], used = track.getSettings().deviceId, now = all.find(d => d.deviceId === used) || all.find(d => track.label.includes(d.label));
    source.replaceChildren(...[all.length > 1 && h('label.field', T('Mikrofon'), h('select', { onchange: e => { localStorage.setItem('mic', e.target.value); heard.replaceChildren(); out.textContent = T('Mikrofon zmieniony. Nagraj próbę jeszcze raz.'); } }, all.map(d => h('option', { value: d.deviceId, selected: d === now }, d.label)))),
      /bluetooth|hands-?free|airpods|headset/i.test(track.label) && h('p.soft', T('Słuchawki bezprzewodowe często nagrywają głos niewyraźnie. Jeśli możesz, wybierz mikrofon komputera lub telefonu.'))].filter(Boolean));
  };
  return h('div.check', h('button.btn.ghost.small', {
    type: 'button', onclick: async ev => {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      if (!mic) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        g.gain.value = .15; o.frequency.value = 520; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + .7);
        out.textContent = T('Jeśli słyszysz dźwięk, wszystko działa. Jeśli nie, zwiększ głośność.');
        return;
      }
      trial(ev.currentTarget, ctx);
    }
  }, mic ? T('Sprawdź mikrofon') : T('Sprawdź dźwięk')), meter, out, heard, source);
}

// ---------- матеріал без питань ----------
async function material(id) {
  trail.step('material', id);
  let m;
  try { m = await rpc('open_material', { p_attempt: id }); } catch (e) { return show(h('p.notice', oops(e)), h('button.btn', { onclick: () => home() }, T('Wróć'))); }
  if (!m) return home();
  stats('material_open');
  show(h('button.back', { onclick: () => home() }, T('Wróć do zadań')), h('h1', m.title), m.blocks.map(b => b.t === 'text'
    ? h('article.reading', b.title && h('h3', b.title), b.p.map(x => h('p', x)))
    : b.t === 'link' ? isLink(b.url) && h('p.attach', h('a', { href: b.url, target: '_blank', rel: 'noopener noreferrer' }, b.title || b.url))
    : b.path && attachment(b, T('Pobierz'), T('Wczytuję…'), T('Plik się nie wczytał. Spróbuj ponownie.'))));
  window.scrollTo(0, 0);
}

// ---------- частина тесту ----------
async function open(id, s, fresh) {
  trail.step('part', id + '/' + s);
  if (s === 'oral') bell.wake(); // браузер дозволяє звук лише після натискання
  let d;
  try { d = await rpc('start_section', { p_attempt: id, p_section: s }); }
  catch (e) { show(h('section.card.narrow', h('p.notice', oops(e)), h('button.btn', { onclick: () => home() }, T('Wróć')))); return; }
  if (fresh) stats('test_part_start', { part: s });
  const offset = Date.parse(d.now) - Date.now(), end = Date.parse(d.deadline);
  const left = () => (end - Date.now() - offset) / 1000;
  const S = { id, s, left, test: d.test, c: d.content, answers: d.answers, plays: d.plays, now: null, stop: [] };
  let dirty = false, timer = null, closed = false, sending = null;
  // Копія на пристрої є лише тоді, коли сервер цих відповідей не отримав.
  const left0 = !rehearsing && spare.read(id, s), held = s === 'oral' ? await voice.read(id) : null;
  if (held && held.i !== (S.answers.recordings || []).length) await voice.drop(id); // це завдання сервер уже має
  if (left0) { Object.assign(S.answers, left0); dirty = true; }

  const saved = h('span.saved', { 'aria-live': 'polite' }, T('Odpowiedzi zapisują się same'));
  const time = h('b.time', { role: 'timer' });
  const push = async () => {
    clearTimeout(timer);
    if (sending) await sending;
    if (!dirty || closed) return;
    dirty = false;
    sending = rpc('save_answers', { p_attempt: id, p_section: s, p_answers: S.answers })
      .then(() => { if (!dirty) spare.drop(id, s); saved.textContent = T('Zapisano'); }, e => {
        if (isRefusal(e)) { spare.drop(id, s); saved.textContent = oops(e); return; }
        dirty = true; saved.textContent = T('Brak połączenia, próbuję ponownie'); timer = setTimeout(push, 4000);
      }).finally(() => { sending = null; });
    await sending;
  };
  S.set = (k, v) => { S.answers[k] = v; dirty = true; spare.save(id, s, S.answers); saved.textContent = T('Zapisuję…'); clearTimeout(timer); timer = setTimeout(push, 700); counts(); };
  // Одразу пише відповіді на сервер, помилку віддає тому, хто викликав.
  S.keep = () => rpc('save_answers', { p_attempt: id, p_section: s, p_answers: S.answers });
  S.close = async () => {
    closed = true; clearTimeout(timer); if (sending) await sending;
    await rpc('finish_section', { p_attempt: id, p_section: s, p_answers: S.answers });
    spare.drop(id, s);
    stats('test_part_done', { part: s, timeout: S.timeout ? 'yes' : 'no' }); finishedIn = id;
    cleanup();
  };
  const cleanup = () => { closed = true; bell.rest(); clearInterval(tick); clearTimeout(timer); S.stop.forEach(f => f()); leave = () => true; window.onbeforeunload = null; document.body.classList.remove('exam'); keepAwake(false); };
  leave = () => {
    if (S.recording) { toast(T('Najpierw zakończ nagranie.')); return false; }
    push(); cleanup(); if (ask.open) ask.close();
    paused = T('Część nie jest zakończona i jej zegar nadal idzie. Możesz do niej wrócić.'); return true;
  };
  window.onbeforeunload = () => (dirty || S.recording || S.unsent) ? '' : undefined;

  // Про що легко забути перед завершенням: довжина текстів і невислухані записи.
  const gaps = () => {
    const out = [], quiet = (S.c.tracks || []).filter(t => !S.plays[t]).length;
    if (s === 'escrita') {
      const [lo, hi] = S.c.words, texts = letters(S).length > 1 ? letters(S).map(([, i]) => (S.answers.texts || {})[i]) : [S.answers.text];
      texts.map(words).forEach((n, i) => { if (n < lo || n > hi) out.push((texts.length > 1 ? T('Tekst ') + (i + 1) : T('Twój tekst')) + T(', słów: ') + n + T('. Potrzeba ') + lo + '–' + hi + '.'); });
    }
    if (quiet) out.push(T('Nagrania, których jeszcze nie słuchasz: ') + quiet + '.');
    return out;
  };
  async function finish(auto) {
    if (closed) return;
    if (!auto) {
      const qs = S.c.total ? S.c.total - allQuestions(S.c).filter(q => S.answers[q.n]).length : 0;
      if (!ask.open) {
        ask.replaceChildren(...gaps().map(x => h('p.notice', x)), h('p', qs ? T('Pytania bez odpowiedzi: ') + qs + T('. Po zakończeniu nie wrócisz do tej części.') : T('Po zakończeniu nie wrócisz do tej części.')),
          h('div.cta', h('button.btn', { onclick: () => { ask.close(); send(); } }, T('Zakończ część')), h('button.btn.ghost', { onclick: () => ask.close() }, T('Wracam do zadań'))));
        ask.showModal();
      }
      return;
    }
    if (ask.open) ask.close();
    send(true);
  }
  async function send(auto) {
    S.timeout = !!auto;
    S.stop.forEach(f => f());
    show(h('section.card.narrow', h('h1', auto ? T('Czas minął') : T('Zapisuję')), h('p', T('Wysyłam odpowiedzi…'))));
    try { await S.close(); home(s === 'oral' && !(S.answers.recordings || []).length ? T('Czas minął, a nagrania nie ma. Napisz do lektorki, żeby mogła dać Ci tę część jeszcze raz.') : T('Odpowiedzi dotarły. Ta część jest zakończona.')); }
    catch (e) {
      if (isRefusal(e)) { cleanup(); return home(); }
      show(h('section.card.narrow', h('h1', T('Brak połączenia')), h('p', T('Odpowiedzi jeszcze nie dotarły. Nie zamykaj strony i spróbuj ponownie.')), h('button.btn', { onclick: () => { send(auto); } }, T('Wyślij ponownie'))));
    }
  }

  const ask = h('dialog.ask');
  const tabs = h('div.tabs', { role: 'group', 'aria-label': T('Zadania') });
  const panes = S.c.tasks.map((t, i) => task(S, t, i));
  // Говоріння: один запис на завдання, панель запису переходить за відкритим завданням.
  if (s === 'oral') S.go = (i, only) => { [...tabs.children].forEach((b, j) => { b.hidden = only ? j !== i : S.c.tasks[j].cold && j > i; }); pick(i); };
  const mic = s === 'oral' && recorder(S);
  const pick = i => { panes.forEach((p, j) => { p.hidden = i !== j; }); [...tabs.children].forEach((b, j) => b.setAttribute('aria-pressed', i === j)); if (mic) panes[i].querySelector('.mic').append(mic.box); window.scrollTo(0, 0); };
  if (panes.length > 1) tabs.append(...S.c.tasks.map((t, i) => h('button', { type: 'button', onclick: () => pick(i) }, t.title, h('small'))));
  const counts = () => { if (panes.length > 1) S.c.tasks.forEach((t, i) => {
    const q = allQuestions({ tasks: [t] }), n = words((S.answers.texts || {})[i]);
    tabs.children[i].lastChild.textContent = s === 'oral' ? '' : s === 'escrita' ? (n ? T('słów: ') + n : '') : q.filter(x => S.answers[x.n]).length + '/' + q.length; }); };
  document.body.classList.add('exam'); keepAwake(true);
  underlineButton(S);
  show(h('div.exambar', h('div', h('b', { lang: 'es' }, ES[s]), saved), time), tabs, panes,
    s === 'lectura' && h('p.soft', T('Zaznacz słowa w tekście, żeby je podkreślić. Kliknij podkreślenie, żeby je usunąć.')),
    s !== 'oral' && h('div.examfoot', panes.length > 1 && h('button.btn.ghost', { onclick: () => { const i = panes.findIndex(p => !p.hidden); pick((i + 1) % panes.length); } }, T('Następne zadanie')),
      h('button.btn', { onclick: () => finish(false) }, T('Zakończ część'))), ask);
  counts(); if (left0) push(); if (mic) mic.start(held); else if (panes.length > 1) pick(0); else window.scrollTo(0, 0);
  const tick = setInterval(draw, 500);
  function draw() {
    const l = left(); time.textContent = clock(l); time.classList.toggle('low', l < 180);
    if (l <= 0 && !S.recording && !S.unsent) { clearInterval(tick); finish(true); }
  }
  draw();
}

const letters = S => S.c.tasks.map((t, i) => [t, i]).filter(([t]) => t.blocks.some(b => b.t === 'letter'));
// Назва завдання разом із вибраним варіантом.
const taskName = (S, i) => {
  const t = S.c.tasks[i], b = t.blocks.find(x => x.t === 'options');
  return (t.title || 'Tarea ' + (i + 1)) + (b && b.items.length > 1 ? ' (' + b.items[(S.answers.choice || {})[i] || 0].title + ')' : '');
};
function joinTexts(S) {
  if (S.s !== 'escrita' || letters(S).length < 2) return;
  const x = S.answers.texts || {};
  S.set('text', letters(S).filter(([, i]) => (x[i] || '').trim()).map(([, i]) => taskName(S, i) + '\n\n' + x[i].trim()).join('\n\n\n'));
}
function task(S, t, i) {
  const left = [], right = [];
  t.blocks.forEach((b, j) => {
    const node = block(S, b, i);
    if (node.classList && node.classList.contains('reading')) underline(S, node, i + '-' + j);
    (['text', 'list', 'bullets', 'image', 'bars', 'options'].includes(b.t) ? left : right).push(node);
  });
  if (t.track) right.unshift(player(S, t.track));
  // Нотатки під панеллю запису: їх видно і під час підготовки, і коли учень говорить.
  if (S.s === 'oral') right.push(h('div.mic'), t.cold ? [] : notes(S, i, S.c.tasks.length > 1));
  return h('section.task', { lang: 'es' }, (t.title || S.c.tasks.length > 1) && h('h2', t.title), t.intro && h('p.intro', t.intro),
    h('div' + (left.length && right.length ? '.two' : ''), left.length > 0 && h('div.side', left), h('div.side', right)));
}
// Нотатки для себе. Коли завдань кілька, у кожного свої.
function notes(S, i, many) {
  const now = S.answers.notes;
  return h('label.write', 'Notas (no se evalúan)', h('textarea', { rows: S.s === 'oral' ? 8 : 4, maxlength: many ? 1500 : 4000, value: (many ? (now || {})[i] : now) || '',
    oninput: ev => S.set('notes', many ? { ...S.answers.notes, [i]: ev.target.value } : ev.target.value) }));
}
function block(S, b, i) {
  const radio = (n, v, label) => h('label.pick', h('input', { type: 'radio', name: 'q' + n, value: v, checked: S.answers[n] === v, onchange: () => S.set(n, v) }), h('b', v), label && h('span', label));
  switch (b.t) {
    case 'text': return h('article.reading', b.title && h('h3', b.title), b.p.map(x => h('p', x)));
    case 'list': return h('div.reading', b.title && h('h3', b.title), h('dl', b.items.map(([k, v]) => [h('dt', k), h('dd', v)])));
    case 'bullets': return h('div.reading', h('ul', b.items.map(x => h('li', x))));
    case 'image': return b.path ? attachment(b, T('Pobierz'), T('Wczytuję…'), T('Zdjęcie się nie wczytało. Odśwież stronę.')) : [];
    case 'bars': return h('div.reading', b.title && h('h3', b.title), h('dl.bars', b.items.filter(x => x.l || x.v).map(x => [h('dt', x.l), h('dd', h('span.meter', h('i', { style: 'width:' + Math.min(100, parseFloat(String(x.v).replace(',', '.')) || 0) + '%' })), h('b', x.v + ' %'))])));
    case 'options': {
      // Учень вибирає один варіант. Вибір зберігаємо, щоб викладач бачив, що саме він робив.
      const panes = b.items.map(o => h('div.side', o.blocks.map(x => block(S, x, i))));
      if (panes.length < 2) return panes[0];
      const pick = k => { panes.forEach((p, j) => { p.hidden = j !== k; }); [...btns.children].forEach((x, j) => x.setAttribute('aria-pressed', j === k)); };
      const btns = h('div.tabs', { role: 'group', 'aria-label': 'Opciones' }, b.items.map((o, k) => h('button', { type: 'button', onclick: () => { if (S.fixed === i) return; S.set('choice', { ...S.answers.choice, [i]: k }); pick(k); joinTexts(S); } }, o.title)));
      pick((S.answers.choice || {})[i] || 0);
      return h('div.side', btns, panes);
    }
    case 'choice': return b.items.map(q => h('fieldset.q', q.h && h('p.qh', q.h), h('legend', q.n + '. ' + q.q), q.o.map(([v, l]) => radio(q.n, v, l))));
    case 'grid': return [b.example && h('p.example', b.example), b.items.map(q => h('fieldset.q.row', h('legend', q.n + '. ' + q.q), h('div', b.o.map(([v, l]) => radio(q.n, v, l)))))];
    case 'gaps': {
      const opts = n => b.items && !b.from ? b.items.find(q => q.n === n).o : b.o;
      return h('article.reading.gaps', b.title && h('h3', b.title), b.p.map(p => h('p', p.split(/(\[\[\d+\]\])/).map(x => {
        const m = x.match(/^\[\[(\d+)\]\]$/); if (!m) return x;
        const n = +m[1];
        return h('span.gapbox', h('sup', String(n)), h('select', { 'aria-label': 'Hueco ' + n, onchange: ev => S.set(n, ev.target.value) },
          h('option', { value: '' }, '…'), opts(n).map(([v, l]) => h('option', { value: v, selected: S.answers[n] === v }, l))));
      }))));
    }
    case 'letter': {
      const [lo, hi] = S.c.words, count = h('p.count-words', { 'aria-live': 'off' });
      const upd = v => { const n = words(v); count.textContent = 'Palabras: ' + n + ' (entre ' + lo + ' y ' + hi + ')'; count.classList.toggle('ok', n >= lo && n <= hi); };
      // Коли текстів кілька, кожен лежить окремо, а разом вони складаються в text для перевірки й результату.
      const many = letters(S).length > 1, get = k => many ? (S.answers[k + 's'] || {})[i] : S.answers[k];
      const put = v => { if (!many) return S.set('text', v); S.answers.texts = { ...S.answers.texts, [i]: v }; joinTexts(S); };
      const size = many ? Math.floor(12000 / letters(S).length) : 8000;
      upd(get('text'));
      return [notes(S, i, many),
        h('label.write', 'Su texto', h('textarea', { rows: 14, maxlength: size, spellcheck: 'false', autocorrect: 'off', autocapitalize: 'sentences', value: get('text') || '', oninput: ev => { put(ev.target.value); upd(ev.target.value); } })), count];
    }
  }
}

// ---------- підкреслення в текстах ----------
// Зберігаємо позиції символів у тексті блоку разом з відповідями. На бали вони не впливають.
const textNodes = root => {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.matches('.gapbox') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP });
  const out = []; let at = 0;
  while (w.nextNode()) { out.push([w.currentNode, at]); at += w.currentNode.length; }
  return out;
};
function underline(S, root, id) {
  root.dataset.ink = id;
  const draw = () => {
    root.querySelectorAll('mark').forEach(m => m.replaceWith(...m.childNodes));
    root.normalize();
    for (const [from, to] of (S.answers.marks || {})[id] || []) for (const [n, at] of textNodes(root)) {
      const a = Math.max(from - at, 0), b = Math.min(to - at, n.length);
      if (a >= b || !n.data.slice(a, b).trim()) continue;
      const part = a ? n.splitText(a) : n;
      if (b - a < part.length) part.splitText(b - a);
      const m = h('mark'); part.replaceWith(m); m.append(part); m.dataset.from = from;
    }
  };
  root.ink = {
    toggle(from, to) {
      const old = (S.answers.marks || {})[id] || [];
      const inside = old.some(([a, b]) => a <= from && b >= to);
      // Виділене всередині підкресленого знімає його, інакше зливаємо з сусідніми.
      const next = inside ? old.flatMap(([a, b]) => a <= from && b >= to ? [[a, from], [to, b]].filter(([x, y]) => x < y) : [[a, b]])
        : [...old.filter(([a, b]) => b < from || a > to), old.filter(([a, b]) => b >= from && a <= to).reduce(([x, y], [a, b]) => [Math.min(x, a), Math.max(y, b)], [from, to])];
      S.set('marks', { ...S.answers.marks, [id]: next.sort((a, b) => a[0] - b[0]) });
      draw();
      S.set('words', gatherWords());
    },
    // Слово або фрагмент і речення, у якому воно стоїть.
    words() {
      const flat = textNodes(root).map(([n, at]) => ({ n, at, p: n.parentElement.closest('p, li, dd, dt, h3') }));
      return ((S.answers.marks || {})[id] || []).map(([from, to]) => {
        let w = '', s = '', last = null;
        for (const { n, at, p } of flat) {
          const a = Math.max(from - at, 0), b = Math.min(to - at, n.length);
          if (a >= b) continue;
          if (last && p !== last) w += ' ';
          if (!last) {
            const mine = flat.filter(x => x.p === p), text = mine.map(x => x.n.data).join(''), pos = from - mine[0].at;
            const start = Math.max(...['. ', '? ', '! '].map(x => text.lastIndexOf(x, pos - 1) + 2).filter(x => x > 1 && x <= pos), 0);
            const end = text.slice(pos).search(/[.?!](\s|$)/);
            s = text.slice(start, end < 0 ? undefined : pos + end + 1).trim().replace(/ {2,}/g, ' ____ ');
          }
          last = p; w += n.data.slice(a, b);
        }
        return { w: w.trim(), s };
      }).filter(x => x.w);
    }
  };
  root.addEventListener('click', ev => {
    const m = ev.target.closest('mark');
    if (!m || !getSelection().isCollapsed) return;
    const r = S.answers.marks[id].find(x => x[0] === +m.dataset.from);
    if (r) root.ink.toggle(r[0], r[1]);
  });
  draw();
}
// Речення додаємо, поки список невеликий: у бази є межа на розмір відповідей.
function gatherWords() {
  let size = 0;
  return [...app.querySelectorAll('[data-ink]')].flatMap(r => r.ink.words()).map(({ w, s }) => {
    size += w.length + s.length + 20;
    return size < 12000 ? { w, s } : { w };
  });
}
// Межі виділення в символах блоку, без пробілів по краях.
function picked() {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0), base = r.commonAncestorContainer;
  const el = base.nodeType === 1 ? base : base.parentElement;
  const root = el && el.closest('[data-ink]');
  if (!root) return null;
  let from = null, to = null, text = '';
  for (const [n, at] of textNodes(root)) {
    if (!r.intersectsNode(n)) continue;
    const a = n === r.startContainer ? r.startOffset : 0, b = n === r.endContainer ? r.endOffset : n.length;
    if (a >= b) continue;
    if (from === null) from = at + a;
    to = at + b; text += n.data.slice(a, b);
  }
  if (from === null || !text.trim()) return null;
  return { root, from: from + text.length - text.trimStart().length, to: to - (text.length - text.trimEnd().length), box: r.getBoundingClientRect() };
}
function underlineButton(S) {
  const btn = h('button.btn.small.inkbtn', { type: 'button', hidden: true, onpointerdown: ev => ev.preventDefault() }, T('Podkreśl'));
  let p = null;
  const place = () => {
    p = picked(); btn.hidden = !p; if (!p) return;
    const had = (S.answers.marks || {})[p.root.dataset.ink] || [];
    btn.textContent = had.some(([a, b]) => a <= p.from && b >= p.to) ? T('Usuń podkreślenie') : T('Podkreśl');
    btn.style.top = Math.max(70, Math.min(innerHeight - 60, p.box.bottom + 10)) + 'px';
    btn.style.left = Math.max(10, Math.min(innerWidth - btn.offsetWidth - 10, p.box.left)) + 'px';
  };
  btn.onclick = () => { if (p) p.root.ink.toggle(p.from, p.to); getSelection().removeAllRanges(); btn.hidden = true; };
  document.addEventListener('selectionchange', place); addEventListener('scroll', place, { passive: true });
  document.body.append(btn);
  S.stop.push(() => { btn.remove(); document.removeEventListener('selectionchange', place); removeEventListener('scroll', place); });
}

// Запис слухають раз або двічі, без паузи й перемотування. Лічильник веде сервер.
// Грає лише один: новий запис зупиняє попередній. S.now це програвач, який зараз грає.
function player(S, track) {
  const most = S.c.plays || 2;
  let n = S.plays[track] || 0, ready = false;
  const audio = new Audio(), me = { stop() { audio.pause(); audio.currentTime = 0; } };
  const info = h('span', { lang: LANG }), bar = h('div.meter', h('i')), btn = h('button.btn.small', { type: 'button', lang: LANG, disabled: true });
  const draw = () => { btn.textContent = n && most > 1 ? T('Posłuchaj drugi raz') : T('Posłuchaj'); btn.disabled = !ready || n >= most || S.now === me; info.textContent = S.now === me ? T('Trwa odtwarzanie') : !ready && n < most ? T('Wczytuję nagranie…') : n >= most ? (most === 1 ? T('Nagranie odtworzone') : T('Oba odsłuchania wykorzystane')) : S.now ? T('Zatrzyma nagranie, którego teraz słuchasz. Przerwane liczy się jako wysłuchane.') : T('Pozostałe odsłuchania: ') + (most - n) + T('. Przerwane też się liczy'); };
  (S.players = S.players || []).push(draw);
  const free = () => { if (S.now === me) S.now = null; S.players.forEach(f => f()); };
  const halt = msg => { me.stop(); free(); if (msg) info.textContent = msg; };
  const load = async () => {
    const { data, error } = await sb.storage.from('audio').download(testOf(S) + '/' + track);
    if (error) { info.textContent = T('Nagranie się nie wczytało.'); btn.textContent = T('Wczytaj ponownie'); btn.disabled = false; btn.onclick = () => { btn.onclick = play; load(); }; return; }
    audio.src = URL.createObjectURL(data); ready = true; draw();
  };
  const play = async () => {
    if (S.now) S.now.stop();
    S.now = me; S.players.forEach(f => f());
    try {
      // play() має йти просто з натискання, інакше Safari його блокує; лічильник перевіряємо паралельно.
      const counted = rpc('register_play', { p_attempt: S.id, p_section: S.s, p_track: track }).then(ok => { n = ok ? n + 1 : most; S.plays[track] = n; if (S.now !== me) draw(); return ok; });
      const [, ok] = await Promise.all([audio.play(), counted]);
      if (!ok) halt();
    } catch (e) { if (S.now === me) halt(isRefusal(e) ? oops(e) : T('Nie udało się odtworzyć. Spróbuj ponownie.')); }
  };
  btn.onclick = play;
  audio.onended = free;
  audio.ontimeupdate = () => { bar.firstChild.style.width = (audio.currentTime / audio.duration * 100 || 0) + '%'; };
  S.stop.push(() => { audio.pause(); URL.revokeObjectURL(audio.src); });
  draw(); load();
  return h('div.player', btn, bar, info);
}
const testOf = S => S.test;

// Сигнал «час говорити»: три ноти вгору. Пристрій можуть приглушити, тому поруч завжди є конфеті й кнопка.
const bell = {
  wake() { try { this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)(); this.ctx.resume().catch(() => {}); } catch (e) { this.ctx = null; } },
  ring() {
    if (navigator.vibrate) navigator.vibrate(200);
    const c = this.ctx; if (!c) return;
    c.resume().then(() => [523, 659, 784].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain(), at = c.currentTime + i * .16;
      o.type = 'triangle'; o.frequency.value = f; o.connect(g).connect(c.destination);
      g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.3, at + .02); g.gain.exponentialRampToValueAtTime(.0001, at + .6);
      o.start(at); o.stop(at + .65);
    })).catch(() => {});
  },
  // Закриваємо перед записом, щоб сигнал не потрапив у відповідь.
  rest() { if (this.ctx) this.ctx.close().catch(() => {}); this.ctx = null; }
};
function confetti() {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const sky = h('div.confetti', { 'aria-hidden': 'true' }), COLORS = ['--red', '--sun', '--pen', '--ok'];
  document.body.append(sky);
  for (let i = 0; i < 70; i++) {
    const bit = h('i'), x = Math.random() * 100, drift = (Math.random() - .5) * 30, turn = 360 + Math.random() * 720;
    bit.style.background = 'var(' + COLORS[i % 4] + ')'; bit.style.left = x + 'vw';
    sky.append(bit);
    bit.animate([{ transform: 'translate(0,-5vh) rotate(0)' }, { transform: 'translate(' + drift + 'vw,105vh) rotate(' + turn + 'deg)' }], { duration: 1800 + Math.random() * 1400, delay: Math.random() * 500, easing: 'cubic-bezier(.3,.2,.6,1)', fill: 'both' });
  }
  setTimeout(() => sky.remove(), 3800);
}

// Кожне завдання має свій запис. Підготовка спільна, як на іспиті; завдання з cold її не має.
function recorder(S) {
  const box = h('div.recorder', { lang: LANG }), many = S.c.tasks.length > 1;
  const put = (...k) => box.replaceChildren(...k.filter(Boolean));
  const done = () => (S.answers.recordings || []).length;
  let iv; S.stop.push(() => clearInterval(iv));
  const count = (sec, el, end) => { const at = Date.now() + sec * 1000; clearInterval(iv); el.textContent = clock(sec); iv = setInterval(() => { const l = (at - Date.now()) / 1000; el.textContent = clock(l); if (l <= 0) { clearInterval(iv); end(); } }, 250); };

  function prep() {
    const t = h('b.bigtime');
    S.go(0);
    // Рахуємо від початку частини: перезавантажена сторінка не дає нової підготовки.
    const rest = Math.min(S.c.prep, S.c.prep - (S.c.minutes * 60 - S.left()));
    if (rest <= 1) return go();
    put(h('h3', T('Przygotowanie')), t, h('button.btn.ghost', { type: 'button', onclick: once(0) }, many ? T('Nagrywam już zadanie 1') : T('Nagrywam już teraz')));
    count(rest, t, () => { go(); bell.ring(); confetti(); });
  }
  // Підготовка минула. Запис починає сам учень, а годинник частини йде далі.
  function go() {
    const need = S.c.record || S.c.tasks[0].record, late = h('p.notice', { hidden: true, role: 'status' });
    S.go(0, true);
    put(h('h3', { role: 'status' }, T('Czas mówić!')), h('button.btn.loud', { type: 'button', onclick: once(0) }, many ? T('Nagraj audio, zadanie 1') : T('Nagraj audio')), late);
    const look = () => { const l = S.left(); if (l > 0 && l < need) { late.hidden = false; late.textContent = T('Zacznij teraz. Na nagranie zostało już tylko ') + clock(l) + T(' min.'); } };
    clearInterval(iv); look(); iv = setInterval(look, 1000);
    box.scrollIntoView({ block: 'center' });
  }
  // Мікрофон вмикається не миттєво, тому друге натискання не має почати другий запис.
  const once = i => ev => { ev.target.disabled = true; record(i); };
  // Між завданнями учень сам вирішує, коли почати, але час частини йде далі.
  function ready(i) {
    clearInterval(iv); S.go(i, true);
    put(h('h3', T('Zadanie ') + (i + 1) + T(' z ') + S.c.tasks.length), h('p', S.c.tasks[i].cold ? T('Tego zadania się nie przygotowuje. Przeczytaj je i zacznij mówić.') : T('Poprzednie nagranie jest zapisane. Możesz mówić dalej.')), h('button.btn', { type: 'button', onclick: once(i) }, T('Nagrywam zadanie ') + (i + 1)));
  }
  async function record(i) {
    clearInterval(iv); bell.rest(); S.go(i, true);
    let stream;
    try { stream = await microphone(); }
    catch (e) { put(h('p.notice', T('Brak dostępu do mikrofonu. Zezwól na niego w ustawieniach przeglądarki i spróbuj ponownie.')), h('button.btn', { type: 'button', onclick: once(i) }, T('Spróbuj ponownie'))); return; }
    if (!box.isConnected) return stream.getTracks().forEach(x => x.stop()); // час частини вже вийшов
    S.fixed = i;
    const rec = taping(stream);
    const max = Math.min(S.c.tasks[i].record || S.c.record, Math.max(15, S.left())), chunks = [], began = Date.now(), t = h('b.bigtime.rec');
    // Сховище приймає запис до 15 МБ. Деякі браузери пишуть якісніше, ніж просимо, тому зупиняємось раніше, а не втрачаємо відповідь.
    let weight = 0;
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); weight += e.data.size; if (weight > 14e6) stop(); };
    rec.onstop = () => { clearInterval(iv); stream.getTracks().forEach(x => x.stop()); S.unsent = true; S.recording = false; upload(i, new Blob(chunks, { type: kind(rec) }), Math.round((Date.now() - began) / 1000)); };
    rec.start(1000); S.recording = true;
    const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
    put(h('h3', many ? T('Nagrywanie, zadanie ') + (i + 1) : T('Nagrywanie')), t, h('button.btn', { type: 'button', onclick: stop }, T('Kończę nagranie')));
    count(max, t, stop);
    box.scrollIntoView({ block: 'center' }); // на телефоні панель і нотатки під текстом завдання
  }
  async function upload(i, blob, seconds) {
    S.unsent = true;
    put(h('h3', T('Wysyłam nagranie')), h('p', T('Nie zamykaj strony.')));
    await voice.save(S.id, i, blob, seconds);
    const path = S.id + '/oral-' + Date.now();
    try {
      if (done() === i) {
        const { error } = rehearsing ? {} : await sb.storage.from('recordings').upload(path, blob, { contentType: blob.type });
        if (error) throw error;
        S.answers.recordings = [...(S.answers.recordings || []), { path, seconds, title: many || S.answers.choice ? taskName(S, i) : '' }];
      }
      if (i + 1 < S.c.tasks.length && S.left() > 20) {
        await S.keep(); await voice.drop(S.id); S.unsent = false; S.fixed = null; return ready(i + 1);
      }
      await S.close(); await voice.drop(S.id); S.unsent = false; home(T('Nagranie dotarło. Ta część jest zakończona.'));
    } catch (e) {
      put(h('p.notice', T('Nagranie nie dotarło, ale jest zapisane na tym urządzeniu. Spróbuj ponownie, gdy będzie internet. Jeśli to nie pomoże, pobierz plik i wyślij go lektorce.')),
        h('button.btn', { type: 'button', onclick: () => upload(i, blob, seconds) }, T('Wyślij ponownie')),
        h('a', { href: URL.createObjectURL(blob), download: nameFile(blob) }, T('Pobierz nagranie')));
    }
  }
  return { box, start: held => held && held.i === done() ? upload(held.i, held.blob, held.seconds) : done() >= S.c.tasks.length ? S.close().then(() => home()) : done() ? ready(done()) : S.c.prep ? prep() : ready(0) };
}

// ---------- результат ----------
// Текст запису: порожній рядок ділить абзаци, імена мовців великими літерами й короткі заголовки виділяємо.
const script = text => text.split(/\n+/).map(x => x.trim()).filter(Boolean).map(x => {
  const who = x.match(/^(\p{Lu}[\p{Lu} .\d]{1,30}):\s*(.*)$/u);
  return who ? h('p', h('b', who[1] + ': '), who[2]) : x.length < 50 && /[\p{L}\d)]$/u.test(x) ? h('h3', x) : h('p', x);
});
async function result(id) {
  trail.step('result', id);
  let r;
  try { r = await rpc('get_result', { p_attempt: id }); } catch (e) { return show(h('p.notice', oops(e)), h('button.btn', { onclick: () => home() }, T('Wróć'))); }
  if (!r) return home();
  stats('result_view');
  const x = r.scores, parts = SECTIONS.filter(s => r.parts.includes(s)), sum = (a, b) => +(x[a].points + x[b].points).toFixed(2);
  const group = (name, v) => h('div.group', h('p', name), h('p', h('b', pts(v)), ' / 50'), h('div.meter.pass' + (v >= 30 ? '.ok' : ''), h('i', { style: 'width:' + v * 2 + '%' })), h('p.soft', v >= 30 ? T('Powyżej progu 30 punktów') : T('Do progu brakuje ') + pts(+(30 - v).toFixed(2)) + T(' pkt')));
  const rubric = s => h('ul.rubric', CRITERIA[s].map((c, i) => h('li', h('span', c), h('b', x[s].rubric['c' + (i + 1)] + ' / 3'))));
  const marks = s => h('ol.marks', Object.entries(r.marks[s] || {}).sort((a, b) => a[0] - b[0]).map(([n, m]) =>
    h('li' + (m.ok ? '.ok' : '.no'), h('b', n), h('span', m.answer || T('brak')), h('span', m.ok ? T('dobrze') : T('źle')))));
  // Розбір: завдання з відповіддю учня й правильною. Ключ сервер віддає лише разом з опублікованим результатом.
  const review = s => {
    const sec = (r.content || {})[s], key = (r.keys || {})[s] || {}, mine = n => ((r.marks[s] || {})[n] || {}).answer;
    if (!sec) return [];
    const S = { s, c: sec, answers: {}, set() {} };
    // Без підписів біля літер показуємо лише відповідь учня й правильну.
    const given = (n, o) => h('ul.given', o.filter(([v, l]) => l || v === key[n] || v === mine(n)).map(([v, l]) => { const good = v === key[n], own = v === mine(n);
      return h('li' + (good ? '.ok' : own ? '.no' : ''), h('b', v), h('span', l === v ? '' : l || ''), (good || own) && h('small', { lang: LANG }, good && own ? T('Twoja odpowiedź, dobrze') : good ? T('Poprawna odpowiedź') : T('Twoja odpowiedź'))); }),
      !mine(n) && h('li.none', h('small', { lang: LANG }, T('Nie było odpowiedzi'))));
    const asked = (n, text, o, over) => h('div.asked', over && h('p.qh', over), h('p', h('b', n + '. '), text), given(n, o));
    const draw = (b, i) => {
      if (b.t === 'choice') return b.items.map(q => asked(q.n, q.q, q.o, q.h));
      if (b.t === 'grid') return [b.example && h('p.example', b.example), b.items.map(q => asked(q.n, q.q, b.o))];
      if (b.t !== 'gaps') return block(S, b, i);
      const opts = n => b.items && !b.from ? b.items.find(q => q.n === n).o : b.o, name = (n, v) => (opts(n).find(o => o[0] === v) || [])[1] || v;
      return [h('article.reading.filled', b.title && h('h3', b.title), b.p.map(p => h('p', p.split(/(\[\[\d+\]\])/).map(t => {
        const m = t.match(/^\[\[(\d+)\]\]$/); if (!m) return t;
        const n = +m[1], own = mine(n);
        return [h('sup', String(n)), own && own !== key[n] && [h('s', name(n, own)), ' '], h('mark', name(n, key[n]))];
      })))), b.items && !b.from && b.items.map(q => asked(q.n, '', q.o))];
    };
    return sec.tasks.map((t, i) => { const q = allQuestions({ tasks: [t] }); return q.length > 0 && h('details.heard.review', h('summary', T('Pytania i odpowiedzi'), (t.title || sec.tasks.length > 1) && ': ' + (t.title || 'Tarea ' + (i + 1)),
      h('small', ' ' + q.filter(y => mine(y.n) === key[y.n]).length + '/' + q.length)), h('div.side', { lang: 'es' }, t.intro && h('p.intro', t.intro), t.blocks.map(b => draw(b, i)))); });
  };
  const auto = s => [x[s].total > 0 ? h('p', T('Dobre odpowiedzi: ') + x[s].correct + T(' z ') + x[s].total) : h('p', T('Bez pytań.')), marks(s)];
  // Тексти записів. Згорнуті, щоб спершу було видно бали.
  const heard = s => ((r.transcripts || {})[s] || []).map((t, i, all) => h('details.heard', h('summary', T('Tekst nagrania'), all.length > 1 && ': ' + t.title,
    t.from && h('small', ' ' + (t.from === t.to ? T('pytanie ') + t.from : T('pytania ') + t.from + '–' + t.to))), h('div.reading', { lang: 'es' }, script(t.text))));
  const body = {
    lectura: () => [auto('lectura'), review('lectura')], auditiva: () => [auto('auditiva'), review('auditiva'), heard('auditiva')],
    escrita: () => [rubric('escrita'), heard('escrita'), r.comments && r.comments.escrita && h('blockquote.hand', r.comments.escrita), r.letter && h('details', h('summary', T('Twój tekst')), h('p.pre', { lang: 'es' }, r.letter))],
    oral: () => [rubric('oral'), r.comments && r.comments.oral && h('blockquote.hand', r.comments.oral)]
  };
  show(h('button.back', { onclick: () => home() }, T('Wróć do zadań')), h('h1', T('Twój wynik')), h('p.soft', r.title),
    r.kind ? x.max > 0 && h('section.card.total', h('p.sum', Math.round(x.total / x.max * 100) + '%'))
      : h('section.card.total', h('p.sum', pts(x.total), h('span', ' / 100')), h('div.groups', group(T('Czytanie i pisanie'), sum('lectura', 'escrita')), group(T('Słuchanie i mówienie'), sum('auditiva', 'oral'))),
        h('p.soft', T('Na egzaminie DELE trzeba mieć co najmniej 30 punktów w każdej z tych dwóch grup. To krótki test, więc wynik jest orientacyjny.'))),
    h('div.results', parts.map(s => h('section.card', h('div.part-head', h('h2', NAMES[s]), x[s].points !== null && h('p', h('b', pts(x[s].points)), ' / 25')), body[s]()))));
  window.scrollTo(0, 0);
}

// Попередні спроби частин, які лекторка дала пройти ще раз.
async function past(id) {
  trail.step('past', id);
  let r;
  try { r = await rpc('my_past', { p_attempt: id }); } catch (e) { return show(h('p.notice', oops(e)), h('button.btn', { onclick: () => home() }, T('Wróć'))); }
  if (!r.past.length) return home();
  const one = (x, i) => { const s = x.section, c = x.score || {}; return h('details', { open: r.past.length === 1 },
    h('summary', T('Próba ') + (i + 1) + (x.finished_at ? ', ' + new Date(x.finished_at).toLocaleDateString(LANG, { day: 'numeric', month: 'long' }) : ''), ' ', h('b', pts(c.points)), ' / 25'),
    c.rubric && Object.keys(c.rubric).length > 0 && h('ul.rubric', CRITERIA[s].map((n, j) => h('li', h('span', n), h('b', (c.rubric['c' + (j + 1)] ?? '–') + ' / 3')))),
    x.comment && h('blockquote.hand', x.comment), x.letter && h('p.pre', { lang: 'es' }, x.letter),
    x.marks && h('ol.marks', Object.entries(x.marks).sort((a, b) => a[0] - b[0]).map(([n, m]) => h('li' + (m.ok ? '.ok' : '.no'), h('b', n), h('span', m.answer || T('brak')), h('span', m.ok ? T('dobrze') : T('źle')))))); };
  show(h('button.back', { onclick: () => home() }, T('Wróć do zadań')), h('h1', T('Poprzednie próby')), h('p.soft', r.title), h('p', T('Liczy się ostatnia próba. Wcześniejsze zostają tutaj, żeby było widać Twoje postępy.')),
    h('div.results', SECTIONS.map(s => [s, r.past.filter(x => x.section === s)]).filter(([, l]) => l.length).map(([s, l]) => h('section.card.tries', h('h2', NAMES[s]), l.map(one)))));
  window.scrollTo(0, 0);
}
const pastLink = a => a.past > 0 && h('button.linkbtn', { type: 'button', onclick: () => past(a.id) }, T('Poprzednie próby'));

// ---------- старт ----------
trail.routes = { start: () => home(), home: () => home(), auth: mode => sb.auth.getSession().then(({ data }) => data.session ? home() : mode === 'forgot' ? forgot() : auth(mode || 'login')),
  confirm: () => home(), part: () => home(), material, result, past };
trail.passing = ['start', 'confirm', 'auth']; trail.can = () => leave();
(async () => {
  if (!sb) return show(h('section.auth', h('h1', T('Platforma testów')), h('p.notice', T('Jeszcze przygotowujemy tę stronę. Zajrzyj tu wkrótce.'))));
  trail.start('home'); trail.put('replaceState', { ...trail.now, name: 'start', args: [] });
  const out = document.getElementById('logout');
  out.textContent = T('Wyloguj się');
  out.onclick = async () => { if (!leave()) return; await sb.auth.signOut({ scope: 'local' }); signedIn(false); auth('login'); };
  document.querySelector('.brand').onclick = ev => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; // нова вкладка
    if (!leave()) return ev.preventDefault();
    if (ev.currentTarget.getAttribute('href') === './') { ev.preventDefault(); home(); }
  };
  // Посилання з листа веде на наш домен і несе одноразовий код, який обмінюємо на вхід.
  let expired = arrived.has('error');
  if (arrived.has('token_hash')) {
    show(h('p.soft', T('Chwileczkę…')));
    const kind = arrived.get('type');
    const { error } = await sb.auth.verifyOtp({ token_hash: arrived.get('token_hash'), type: ['signup', 'magiclink'].includes(kind) ? 'email' : kind });
    // Без відповіді сервера код ще чинний, тому лишаємо його в адресі для повтору.
    if (error && !(error.status >= 400 && error.status < 500 && error.status !== 429)) return show(h('p.notice', oops(error)), h('button.btn', { onclick: () => location.reload() }, T('Spróbuj ponownie')));
    expired = !!error;
    history.replaceState(history.state, '', location.pathname);
  }
  const { data } = await sb.auth.getSession();
  if (expired) {
    history.replaceState(history.state, '', location.pathname);
    return auth('login', T('Ten link wygasł albo był już użyty. Zaloguj się lub poproś o nowy.'));
  }
  if (arrived.has('haslo')) { history.replaceState(history.state, '', location.pathname); return forgot(); }
  if (!data.session && arrived.get('type') === 'email_change') return auth('login', T('Potwierdzenie przyjęte. Zaloguj się.'));
  if (!data.session) return cameBack === 'forgot' ? forgot() : auth(cameBack === 'signup' ? 'signup' : 'login');
  signedIn(true);
  const type = arrived.get('type');
  if (type === 'email_change') return location.replace('profil.html#mail');
  if (type === 'recovery' || type === 'invite' || cameBack === 'pass') return newPassword();
  if (type === 'signup') arrival = 'email_confirmed';
  home(type === 'signup' && T('E-mail potwierdzony. Konto jest gotowe.'));
})();
