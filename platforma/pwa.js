// Платформа як застосунок: встановлення, робота без зв'язку, свіжа версія. Тексти тут, бо файл спільний для всіх сторінок.
'use strict';
const APP_TEXTS = {
  pl: { title: 'Dogadamos na telefonie', computer: 'Dogadamos jako aplikacja', about: 'Zadania otworzysz jednym dotknięciem ikony, na pełnym ekranie. Aplikacja zajmuje bardzo mało miejsca.', aboutPc: 'Platforma otworzy się w osobnym oknie, z ikoną na pulpicie.', install: 'Zainstaluj', later: 'Nie teraz', how: 'Pokaż, jak dodać ikonę',
    ios: ['Dotknij „Udostępnij”', '. Jeśli nie widzisz tego przycisku, otwórz najpierw menu strony obok adresu.', 'Przewiń listę i wybierz „Do ekranu głównego” (w starszych iPhone’ach „Do ekranu początkowego”).', 'Zostaw włączone „Otwórz jako aplikację www” i dotknij „Dodaj”.', 'Otwórz Dogadamos z nowej ikony i zaloguj się jeszcze raz.'],
    menu: 'Otwórz menu przeglądarki i wybierz „Zainstaluj aplikację” albo „Dodaj do ekranu głównego”.', inside: 'Ta strona jest otwarta wewnątrz innej aplikacji. Otwórz ją w Safari albo Chrome, żeby ją zainstalować.', done: 'Gotowe. Ikona Dogadamos jest już na ekranie.',
    off: 'Brak internetu', offExam: 'Brak internetu. Odpowiedzi są na tym urządzeniu, wyślemy je, gdy połączenie wróci.' },
  uk: { title: 'Dogadamos на телефоні', computer: 'Dogadamos як застосунок', about: 'Платформа відкриватиметься одним дотиком до іконки, на весь екран. Місця займає зовсім мало.', aboutPc: 'Платформа відкриватиметься в окремому вікні, з іконкою на робочому столі.', install: 'Встановити', later: 'Не зараз', how: 'Показати, як додати іконку',
    ios: ['Натисни «Поширити»', '. Якщо не бачиш цієї кнопки, спершу відкрий меню сторінки біля адреси.', 'Прокрути список і вибери «На Початковий екран».', 'Залиш увімкненим «Відкрити як вебпрограму» й натисни «Додати».', 'Відкрий Dogadamos з нової іконки й увійди ще раз.'],
    menu: 'Відкрий меню браузера й вибери «Встановити застосунок» або «Додати на головний екран».', inside: 'Сторінку відкрито всередині іншого застосунку. Щоб встановити, відкрий її в Safari або Chrome.', done: 'Готово. Іконка Dogadamos уже на екрані.',
    off: 'Немає інтернету', offExam: 'Немає інтернету. Відповіді на цьому пристрої, надішлемо їх, коли зв’язок повернеться.' },
  es: { title: 'Dogadamos en el móvil', computer: 'Dogadamos como aplicación', about: 'Abre la plataforma con un toque en el icono, a pantalla completa. Ocupa muy poco espacio.', aboutPc: 'La plataforma se abrirá en su propia ventana, con un icono en el escritorio.', install: 'Instalar', later: 'Ahora no', how: 'Ver cómo añadir el icono',
    ios: ['Toca «Compartir»', '. Si no ves este botón, abre primero el menú de página junto a la dirección.', 'Baja por la lista y elige «Añadir a pantalla de inicio».', 'Deja activado «Abrir como app web» y toca «Añadir».', 'Abre Dogadamos desde el icono nuevo y vuelve a iniciar sesión.'],
    menu: 'Abre el menú del navegador y elige «Instalar aplicación» o «Añadir a pantalla de inicio».', inside: 'La página está abierta dentro de otra aplicación. Ábrela en Safari o Chrome para instalarla.', done: 'Listo. El icono de Dogadamos ya está en la pantalla.',
    off: 'Sin conexión', offExam: 'Sin conexión. Las respuestas están en este dispositivo y se enviarán cuando vuelva.' }
}[LANG];

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* сайт працює й без цього */ });

// ---------- встановлення ----------
const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
const isPhone = isIos || /Android/.test(navigator.userAgent);
const isInside = /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly|; wv\)/.test(navigator.userAgent); // вбудований браузер іншого застосунку
let offer = null, installed = false; // пропозиція браузера показати своє вікно встановлення
const spots = new Set();
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); offer = ev; spots.forEach(f => f()); });
addEventListener('appinstalled', () => { offer = null; installed = true; spots.forEach(f => f()); });
const putOff = on => { try { if (on) localStorage.setItem('app-later', '1'); return !!localStorage.getItem('app-later'); } catch (e) { return false; } };

// Картка сама вирішує, чи їй бути видимою. На головній вона лише на телефоні й доки її не закрили, у профілі завжди.
function installCard(quiet) {
  const box = h('section.card.app-card', { hidden: true });
  const share = document.createRange().createContextualFragment('<svg class="share" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 6.500 12 2.500l4 4M7 10H5.500v11h13V10H17"/></svg>');
  const steps = list => quiet ? h('details', h('summary', APP_TEXTS.how), list) : list; // на головній коротко
  const draw = () => {
    if (quiet && !box.isConnected && box.dataset.drawn) return spots.delete(draw);
    box.dataset.drawn = '1';
    const x = APP_TEXTS, way = installed ? 'done' : isApp() ? '' : isInside ? 'inside' : isIos ? 'ios' : offer ? 'offer' : isPhone && !quiet ? 'menu' : '';
    box.hidden = !way || !!quiet && way !== 'done' && (!isPhone || putOff());
    if (box.hidden) return;
    const install = async ev => { ev.target.disabled = true; const o = offer; offer = null; o.prompt(); const { outcome } = await o.userChoice; if (outcome !== 'accepted') { putOff(true); spots.forEach(f => f()); } };
    box.replaceChildren(h('img', { src: 'ikony/app-192.png', alt: '', width: 56, height: 56 }), h('div', h('h2', isPhone ? x.title : x.computer),
      ...(way === 'done' ? [h('p', x.done)] : [h('p.soft', isPhone ? x.about : x.aboutPc),
        way === 'ios' && steps(h('ol', h('li', x.ios[0], ' ', share.cloneNode(true), x.ios[1]), x.ios.slice(2).map(t => h('li', t)))),
        (way === 'inside' || way === 'menu') && h('p', x[way]),
        h('div.cta', way === 'offer' && h('button.btn.small', { type: 'button', onclick: install }, x.install), quiet && h('button.linkbtn', { type: 'button', onclick: () => { putOff(true); box.hidden = true; } }, x.later))]).filter(Boolean)));
  };
  spots.add(draw); draw();
  return box;
}

// ---------- зв'язок ----------
const offBar = h('p.offline', { role: 'status', hidden: true });
document.body.append(offBar);
const showLink = () => { offBar.hidden = navigator.onLine; offBar.textContent = navigator.onLine ? '' : document.body.classList.contains('exam') ? APP_TEXTS.offExam : APP_TEXTS.off; };
addEventListener('online', showLink); addEventListener('offline', showLink); showLink();

// ---------- свіжа версія ----------
// Застосунок може висіти відкритим днями. Коли до нього повертаються, звіряємо версію й оновлюємо сторінку, якщо людина нічого не пише.
let checked = Date.now();
const version = text => (/core\.js\?v=([\w-]+)/.exec(text) || [])[1];
const idle = () => !document.body.classList.contains('exam') && !document.body.classList.contains('viewer') && !(typeof unsaved !== 'undefined' && unsaved) && ![...document.querySelectorAll('#app input:not([type=checkbox],[type=radio]), #app textarea')].some(x => x.value) && !document.querySelector('dialog[open]');
async function refresh() {
  if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - checked < 600000 || !idle()) return;
  checked = Date.now();
  try {
    const fresh = version(await (await fetch(location.pathname, { cache: 'no-store' })).text());
    if (!fresh || fresh === version(document.documentElement.innerHTML) || !idle()) return;
    // Якщо нова сторінка чомусь має ту саму стару версію, не перезавантажуємо її по колу.
    if (sessionStorage.getItem('version') === fresh) return;
    sessionStorage.setItem('version', fresh); sessionStorage.setItem('where', onLang.where());
    location.reload();
  } catch (e) { /* наступного разу */ }
}
document.addEventListener('visibilitychange', refresh);
