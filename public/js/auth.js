const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SECTORS = ['Avtomobil ehtiyat hissələri', 'Geyim', 'Kosmetika', 'Elektronika', 'Ərzaq', 'Digər'];
const root = $('#auth-root');
const path = location.pathname;

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Xəta baş verdi');
  return data;
}

function form(title, intro, fields, submit, foot, onSubmit) {
  document.title = title + ' — Javork';
  root.innerHTML = `<h1>${esc(title)}</h1><p>${intro}</p><form class="auth-form" novalidate>${fields}<div class="auth-error" role="alert"></div>
    <button class="button primary" type="submit">${esc(submit)}</button></form><small>${foot}</small>`;
  const f = root.querySelector('form');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = f.querySelector('button[type=submit]'), err = f.querySelector('.auth-error');
    err.textContent = ''; btn.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(f))); location.assign('/app'); }
    catch (x) { err.textContent = x.message; btn.disabled = false; }
  });
  f.querySelector('input')?.focus();
}

const field = (label, name, type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}" ${extra}></label>`;

async function main() {
  // Already signed in → straight to the app
  if (path !== '/invite') {
    const me = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (me.ok && !(await me.json()).org.demo) return location.replace('/app');
  }
  if (path === '/register') {
    form('Javork hesabınızı yaradın', 'Pulsuz iş məkanı yaradın, mağazanızı və komandanızı əlavə edin.',
      field('Biznes / şəbəkə adı', 'company', 'text', 'required autocomplete="organization"') +
      `<div class="row">${field('Adınız', 'name', 'text', 'required autocomplete="name"')}${field('İlk mağaza', 'storeName', 'text', 'value="Mağaza 1"')}</div>` +
      `<label>Biznes sahəsi<select name="sector">${SECTORS.map(s => `<option>${esc(s)}</option>`).join('')}</select></label>` +
      field('Email', 'email', 'email', 'required autocomplete="email"') +
      field('Şifrə (ən azı 8 simvol)', 'password', 'password', 'required minlength="8" autocomplete="new-password"'),
      'Hesab yarat', 'Artıq hesabınız var? <a class="plain-link" href="/login">Giriş edin</a>',
      d => post('/api/auth/register', d));
  } else if (path === '/invite') {
    const token = location.hash.slice(1);
    let info;
    try {
      const r = await fetch('/api/invite/' + encodeURIComponent(token));
      info = await r.json();
      if (!r.ok) throw new Error(info.error);
    } catch (e) {
      root.innerHTML = `<h1>Dəvət açılmadı</h1><p>${esc(e.message || 'Dəvət etibarsızdır')}</p><a class="button primary" href="/login">Girişə keç</a>`;
      return;
    }
    const role = { manager: 'menecer', cashier: 'kassir' }[info.role];
    form(`${esc(info.orgName)} komandasına qoşulun`, `Sizi <b>${esc(role)}</b> kimi dəvət ediblər · ${esc(info.email)}`,
      (info.existing ? '<p class="auth-hint">Bu email ilə artıq hesabınız var. Təsdiq üçün şifrənizi daxil edin.</p>' : field('Adınız', 'name', 'text', 'required autocomplete="name"')) +
      field(info.existing ? 'Şifrə' : 'Yeni şifrə (ən azı 8 simvol)', 'password', 'password', `required minlength="8" autocomplete="${info.existing ? 'current-password' : 'new-password'}"`),
      'Komandaya qoşul', '', d => post('/api/invite/accept', { ...d, token }));
  } else {
    form('Javork-a giriş edin', 'Email və şifrənizlə iş məkanınıza daxil olun.',
      field('Email', 'email', 'email', 'required autocomplete="email"') + field('Şifrə', 'password', 'password', 'required autocomplete="current-password"'),
      'Daxil ol', 'Yeni istifadəçisiniz? <a class="plain-link" href="/register">Qeydiyyat</a> · <a class="plain-link" href="/demo">Demonu sına</a>',
      d => post('/api/auth/login', d));
  }
}
main().catch(() => { root.innerHTML = '<h1>Bağlantı xətası</h1><p>İnternet bağlantısını yoxlayıb səhifəni yeniləyin.</p>'; });
