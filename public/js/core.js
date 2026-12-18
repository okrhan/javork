// Shared state, helpers and API client.
export const $ = s => document.querySelector(s);
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = n => Number(n || 0).toLocaleString('az-AZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₼';
export const localdate = d => new Date(d).toLocaleDateString('az-AZ');
export const localtime = d => new Date(d).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const uid = () => crypto.randomUUID();
export const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
export const r2 = x => Math.round(x * 100) / 100;
export const cents = x => Math.round(Number(x || 0) * 100);
export const normCode = v => String(v ?? '').normalize('NFKD').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const AUTO = 'Avtomobil ehtiyat hissələri';
export const CATALOG = {
  'Avtomobil ehtiyat hissələri': ['Filtrlər', 'Əyləc sistemi', 'Mühərrik', 'Asqı və sükan', 'Elektrik sistemi', 'Yağ və mayelər', 'Transmissiya', 'Kuzov', 'Təkər və disk', 'Aksesuarlar', 'Digər'],
  'Geyim': ['Köynək', 'Şalvar', 'Üst geyim', 'Ayaqqabı', 'Aksesuarlar'],
  'Kosmetika': ['Ətir', 'Dəriyə qulluq', 'Makiyaj'],
  'Elektronika': ['Telefon', 'Komputer', 'Aksesuarlar'],
  'Ərzaq': ['İçkilər', 'Qida məhsulları'],
  'Digər': ['Ümumi', 'Aksesuarlar', 'Ev əşyaları'],
};
export const METHOD = { cash: 'Nağd', card: 'Kart', credit: 'Nisyə', bank: 'Bank' };
export const ROLE = { owner: 'Sahib', manager: 'Menecer', cashier: 'Kassir' };

// Global state
export const S = {
  view: 'dashboard', scope: 'all', group: 'all', maker: 'all', period: 30,
  query: '', category: '', sectorFilter: '',
  cart: new Map(), saleId: null, cartDiscount: '', customerId: '', payMode: 'cash', pay: { cash: '', card: '', credit: '' }, received: '', posStore: null,
};

export const actions = {};      // data-action → handler(el, event)
export const changes = {};      // element id → handler(el, event)
export const inputs = {};       // element id → handler(el, event)
export const submits = {};      // form id → handler(data, form)
export const views = {};        // view → { render(): string|Promise<string>, after?() }

export function can(perm) {
  const r = S.role;
  if (perm === 'all') return true;
  if (perm === 'manage') return r === 'owner' || r === 'manager';
  if (perm === 'owner') return r === 'owner';
  return false;
}

export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
export async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError('İnternet bağlantısı yoxdur. Yenidən cəhd edin.', 0);
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { location.assign(location.pathname === '/demo' ? '/demo' : '/login'); throw new ApiError('Giriş tələb olunur', 401); }
  if (!r.ok) throw new ApiError(data.error || 'Xəta baş verdi', r.status);
  return data;
}

export function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('show');
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => el.classList.remove('show'), 3800);
}

export function modal(title, body, foot = '') {
  $('#dialog-content').innerHTML = '<div class="modalhead"><h2>' + title + '</h2><button class="close" data-action="close" aria-label="Bağla">×</button></div>' + body + (foot ? '<div class="modalfoot">' + foot + '</div>' : '');
  if (!$('#modal').open) $('#modal').showModal();
}
export const closeModal = () => $('#modal').open && $('#modal').close();

export const btn = (label, action, cls = '', extra = '') => '<button class="btn ' + cls + '" data-action="' + action + '" ' + extra + '>' + label + '</button>';
export const head = (title, subtitle, acts = '') => '<div class="pagehead"><div><h1>' + title + '</h1><p>' + subtitle + '</p></div><div class="actions">' + acts + '</div></div>';
export const metric = (label, val, icon, sub) => '<div class="card"><div class="metric-label">' + label + '<span class="metric-icon">' + icon + '</span></div><div class="metric-val">' + val + '</div><div class="metric-sub">' + sub + '</div></div>';
export const table = (heads, rows, empty = 'Məlumat yoxdur') => '<div class="scroll"><table><thead><tr>' + heads.map(x => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>' + (rows.length ? rows.join('') : '<tr><td colspan="' + heads.length + '" class="empty">' + empty + '</td></tr>') + '</tbody></table></div>';
export const field = (label, key, value = '', type = 'text', extra = '') => '<label>' + label + '<input name="' + key + '" type="' + type + '" value="' + esc(value) + '" ' + extra + '></label>';

// Store helpers
export const storeName = id => S.stores.find(s => s.id === id)?.name || '—';
export const storeBrand = id => S.stores.find(s => s.id === id)?.brand || '';
export const allowed = id => (S.scope === 'all' || id === S.scope) && (S.group === 'all' || storeBrand(id) === S.group);
export const brandNames = () => [...new Set(S.stores.map(s => s.brand).filter(Boolean))];
export const selectedStore = () => S.scope === 'all' ? (S.stores.find(s => S.group === 'all' || s.brand === S.group)?.id || S.stores[0]?.id) : S.scope;
export const storeOptions = (selected, all = false) => (all ? '<option value="all" ' + (selected === 'all' ? 'selected' : '') + '>Bütün mağazalar</option>' : '') +
  S.stores.filter(s => S.group === 'all' || s.brand === S.group || !all).map(s => '<option value="' + s.id + '" ' + (s.id === selected ? 'selected' : '') + '>' + esc(s.name) + '</option>').join('');
export const lowLimit = p => p.minStock ?? S.org.lowStockDefault;
export const tag = p => p.stock === 0 ? '<span class="tag bad">Bitib</span>' : p.stock <= lowLimit(p) ? '<span class="tag warn">Az qalıb</span>' : '<span class="tag">Stokda</span>';
export const isAuto = () => S.org.sector === AUTO;
export const productById = id => S.products.find(p => p.id === id);
export function patchProducts(list) {
  for (const x of list) {
    const p = productById(x.id);
    if (p) Object.assign(p, x);
    else if (x.name) S.products.push(x);
  }
}

export function download(name, content, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const csvCell = v => '"' + String(v ?? '').replaceAll('"', '""') + '"';

// Parse "10%" or "5.5" against a base amount → discount in AZN
export function parseDiscount(v, base) {
  const s = String(v || '').trim().replace(',', '.');
  if (!s) return 0;
  if (s.endsWith('%')) { const p = Number(s.slice(0, -1)); return Number.isFinite(p) && p >= 0 ? r2(base * Math.min(p, 100) / 100) : NaN; }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? r2(n) : NaN;
}
