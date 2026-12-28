// Профіль: власні дані, пошта, пароль і сповіщення. Одна сторінка для учнів, викладачів і адміністраторів.
'use strict';
const say = text => { throw { say: text }; }; // власне пояснення замість помилки сервера
const oops = e => e.say ? e.say : isCode(e, 'Invalid login') ? T('Obecne hasło się nie zgadza.')
  : isCode(e, 'different from the old') ? T('Nowe hasło musi się różnić od starego.')
  : isCode(e, 'already') ? T('Ten adres ma już inne konto.')
  : isCode(e, 'invalid') && isCode(e, 'mail') ? T('Sprawdź adres e-mail.')
  : isCode(e, 'Password should') || isCode(e, 'weak') ? T('Hasło jest za słabe. Użyj co najmniej 8 znaków.')
  : isCode(e, 'rate limit') || isCode(e, 'security purposes') ? T('Za dużo prób. Odczekaj chwilę i spróbuj ponownie.')
  : T('Coś poszło nie tak. Sprawdź internet i spróbuj ponownie.');
const PAGE = location.href.split(/[?#]/)[0].replace(/[^/]*$/, '');
const must = ({ data, error }) => { if (error) throw error; return data; };

// Форма, яка після успіху каже про це під кнопкою.
function saver(fields, label, save) {
  const said = h('p.saved', { role: 'status' });
  const f = form(fields, label, async data => { said.textContent = ''; said.textContent = await save(data); }, oops);
  f.addEventListener('input', () => { said.textContent = ''; });
  f.append(said);
  return f;
}
const secret = (label, name, fresh) => field(label, { name, type: 'password', required: true, minlength: fresh ? 8 : null, autocomplete: fresh ? 'new-password' : 'current-password' });

// Зміна згоди на cookies (../analytics.js). Без скрипта кнопки просто немає.
const cookieButton = () => { try { return window.siteAnalytics.settingsButton('btn small ghost cookie-choice'); } catch (e) { return false; } };

async function profile() {
  let d, user, ref;
  // Без посилання профіль усе одно працює.
  try { [d, user, ref] = await Promise.all([rpc('my_profile'), sb.auth.getUser().then(must).then(x => x.user), rpc('my_referral').catch(() => null)]); }
  catch (e) { return show(h('p.notice', oops(e)), h('button.btn', { onclick: () => location.reload() }, T('Spróbuj ponownie'))); }
  signedIn(true);
  const main = d.is_teacher ? 'panel.html' : './', back = d.is_teacher ? T('Wróć do panelu') : T('Wróć do zadań');
  document.querySelector('.brand').href = main;
  const row = (name, value) => value && value.length > 0 && [h('dt', name), h('dd', value)];
  // Чужий відкритий комп'ютер не має давати змоги забрати акаунт, тому пошту й пароль міняємо лише з чинним паролем.
  const prove = async password => must(await sb.auth.signInWithPassword({ email: user.email, password }));

  const title = h('h1', d.name || user.email);
  const waits = h('p.notice', { hidden: true });
  const pending = address => { waits.hidden = !address; waits.textContent = address ? T('Czekamy na potwierdzenie adresu ') + address + T('. Kliknij link w wiadomości. Jeśli wiadomość przyszła też na obecny adres, potwierdź i tam.') : ''; };
  pending(user.new_email);

  show(h('a.back', { href: main }, back), title,
    location.hash === '#mail' && !user.new_email && h('p.notice', T('Nowy e-mail potwierdzony.')),
    h('div.halves',
      h('div.stack',
        h('section.card', h('h2', T('Moje dane')),
          h('dl.datos', row(T('Rola'), d.is_admin ? T('administrator') : d.is_teacher ? T('lektor') : T('uczeń')), row(T('Grupy'), d.groups.join(', ')), row(T('Prowadzone grupy'), d.leads.join(', ')),
            !d.is_teacher && row(T('Dostęp'), d.access ? T('otwarty') : T('jeszcze zamknięty'))),
          saver([field(T('Imię i nazwisko'), { name: 'name', type: 'text', required: true, maxlength: 120, autocomplete: 'name', value: d.name })], T('Zapisz'), async f => {
            const full_name = f.get('name').trim();
            if (!full_name) say(T('Wpisz imię i nazwisko.'));
            must(await sb.auth.updateUser({ data: { full_name } }));
            title.textContent = full_name;
            return T('Zapisano.');
          })),
        !d.is_teacher && h('section.card', h('h2', T('Powiadomienia')), notices(d)),
        ref && referral(ref)),
      h('div.stack',
        h('section.card', h('h2', T('E-mail')), h('p', user.email), waits,
          fold(T('Zmień e-mail'), [field(T('Nowy e-mail'), { name: 'email', type: 'email', required: true, autocomplete: 'email' }), secret(T('Obecne hasło'), 'now')], async f => {
            const email = f.get('email').trim();
            if (email.toLowerCase() === user.email.toLowerCase()) say(T('To jest Twój obecny adres.'));
            await prove(f.get('now'));
            must(await sb.auth.updateUser({ email }, { emailRedirectTo: PAGE }));
            pending(email);
            return T('Wysłaliśmy wiadomość na ') + email + '.';
          })),
        h('section.card', h('h2', T('Hasło i bezpieczeństwo')),
          fold(T('Zmień hasło'), [secret(T('Obecne hasło'), 'now'), secret(T('Nowe hasło (co najmniej 8 znaków)'), 'pass', true), h('a.linkbtn', { href: './#haslo=1' }, T('Nie pamiętam hasła'))], async v => {
            await prove(v.get('now'));
            must(await sb.auth.updateUser({ password: v.get('pass') }));
            await sb.auth.signOut({ scope: 'others' });
            return T('Hasło zmienione. Na innych urządzeniach trzeba zalogować się ponownie.');
          }),
          form([], T('Wyloguj inne urządzenia'), async () => { must(await sb.auth.signOut({ scope: 'others' })); others.textContent = T('Inne urządzenia są wylogowane.'); }, oops), others),
        d.is_teacher && h('section.card', h('h2', T('Widok ucznia')), h('p.soft', T('Zobacz każde zadanie tak, jak widzi je uczeń. Nic się nie zapisuje.')), h('p', h('a.btn.small.ghost', { href: './?uczen' }, T('Otwórz widok ucznia')))),
        installCard(), cookieButton())));
  app.querySelectorAll('.stack form:not(:has(label)) .btn').forEach(b => b.classList.add('ghost', 'small'));
}
const others = h('p.saved', { role: 'status' });

// Форма схована за кнопкою, бо пошту й пароль міняють рідко. Після успіху згортається й лишає повідомлення.
function fold(label, fields, save) {
  const slot = h('div.fold');
  const open = h('button.btn.small.ghost', { type: 'button', onclick: () => {
    const f = form(fields, label, async data => { const text = await save(data); close(h('p.saved', { role: 'status' }, text)); }, oops);
    f.reset(); f.append(h('button.linkbtn', { type: 'button', onclick: () => { close(); open.focus(); } }, T('Anuluj')));
    slot.replaceChildren(f); f.querySelector('input').focus();
  } }, label);
  const close = said => slot.replaceChildren(open, ...(said ? [said] : []));
  close();
  return slot;
}
// Посилання для друга. Умови ті самі, що в блоці #polec на головній.
function referral(r) {
  const link = location.origin + '/?r=' + r.code, said = h('p.saved', { role: 'status' });
  const box = h('input', { type: 'text', readonly: true, value: link, 'aria-label': T('Twój link do polecania'), onfocus: () => box.select() });
  const copy = async () => { try { await navigator.clipboard.writeText(link); said.textContent = T('Link skopiowany.'); } catch (e) { box.focus(); said.textContent = T('Zaznaczyliśmy link. Skopiuj go z pola.'); } };
  return h('section.card', h('h2', T('Poleć kurs')), h('p', T('Kto zapisze się na kurs z Twojego linku, zapłaci 50 zł mniej. Gdy ta osoba zapłaci, odejmiemy 100 zł od Twojej następnej wpłaty. Zniżki się sumują.')),
    h('div.share-row', box, h('button.btn.small', { type: 'button', onclick: copy }, T('Kopiuj link')),
      navigator.share && h('button.btn.small.ghost', { type: 'button', onclick: () => navigator.share({ text: 'Zapisz się z mojego linku na kurs DELE B2, zapłacisz 50 zł mniej.', url: link }).catch(() => {}) }, T('Wyślij'))), said,
    r.friends > 0 && h('dl.datos', h('dt', T('Zapisały się z linku')), h('dd', String(r.friends)), h('dt', T('Zapłaciły')), h('dd', String(r.paid)), h('dt', T('Twoje zniżki')), h('dd', Number(r.given) + ' zł')));
}
function notices(d) {
  const said = h('p.saved', { role: 'status' });
  return [h('label.consent', h('input', { type: 'checkbox', checked: d.mail_results, onchange: async ev => {
    const box = ev.target; box.disabled = true; said.textContent = '';
    try { await rpc('my_mail', { p_on: box.checked }); said.textContent = T('Zapisano.'); } catch (e) { box.checked = !box.checked; said.textContent = oops(e); }
    box.disabled = false;
  } }), h('span', T('Wyślij mi e-mail, gdy lektorka sprawdzi moją pracę'))), h('p.soft', T('Wiadomości o koncie i haśle przychodzą zawsze.')), said];
}

(async () => {
  if (!sb) return location.replace('./');
  const out = document.getElementById('logout');
  out.textContent = T('Wyloguj się');
  out.onclick = async () => { await sb.auth.signOut({ scope: 'local' }); location.replace('./'); };
  const { data } = await sb.auth.getSession();
  if (!data.session) return location.replace('./');
  profile();
})();
