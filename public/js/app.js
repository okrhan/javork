import { $, esc, money, localdate, localtime, uid, sum, r2, normCode, S, actions, changes, inputs, submits, views, can, api, toast, modal, closeModal, btn, head, metric, table, field,
  storeName, storeBrand, allowed, brandNames, selectedStore, storeOptions, tag, isAuto, productById, patchProducts, download, csvCell, CATALOG, AUTO, METHOD, ROLE } from './core.js';
import { seedParts } from '/parts-catalog.js';
import { csvParse, readWorkbook, fields, detectHeader, inferMapping, importSignature, colName, num } from './excel.js';
import './pos.js';

const NAV = [
  ['dashboard', '◫', 'İcmal', 'manage'], ['stores', '▣', 'Mağazalar və brendlər', 'manage'], ['products', '▦', 'Məhsullar', 'all'], ['parts', '▧', 'Ehtiyat hissələri', 'all'],
  ['pos', '⊞', 'Kassa / POS', 'all'], ['sales', '≋', 'Satışlar', 'all'], ['customers', '☺', 'Müştərilər və nisyə', 'all'], ['purchases', '⇩', 'Mədaxil və təchizat', 'manage'],
  ['stock', '▤', 'Anbar hərəkətləri', 'manage'], ['expenses', '◈', 'Xərclər', 'manage'], ['import', '⇧', 'Excel idxalı', 'manage'], ['team', '◉', 'Komanda', 'owner'], ['settings', '⚙', 'Parametrlər', 'owner'],
];
const navVisible = () => NAV.filter(([v, , , perm]) => can(perm) && (v !== 'parts' || isAuto()));
const DEMO = location.pathname === '/demo';

// ---------------- Shell ----------------
export function go(v) {
  if (!navVisible().some(n => n[0] === v)) v = can('manage') ? 'dashboard' : 'pos';
  S.view = v; S.query = ''; S.category = ''; S.sectorFilter = '';
  setMenu(false);
  history.replaceState(null, '', location.pathname + '#' + v);
  render();
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  $('#business-sector').innerHTML = Object.keys(CATALOG).map(c => '<option ' + (c === S.org.sector ? 'selected' : '') + '>' + esc(c) + '</option>').join('');
  $('#business-sector').disabled = !can('manage');
  $('#nav').innerHTML = navVisible().map(([v, i, l]) => '<button data-action="nav" data-view="' + v + '" class="' + (S.view === v ? 'active' : '') + '"><span class="nav-icon">' + i + '</span>' + l + '</button>').join('');
  $('#today').textContent = localdate(new Date());
  $('#crumb').innerHTML = 'İdarəetmə <span>/</span> ' + (NAV.find(x => x[0] === S.view)?.[2] || '');
  const multi = S.stores.length > 1;
  $('.header-filters').hidden = !multi;
  $('#scope').innerHTML = storeOptions(S.scope, true);
  $('#group').innerHTML = '<option value="all">Bütün brendlər</option>' + brandNames().map(b => '<option ' + (S.group === b ? 'selected' : '') + '>' + esc(b) + '</option>').join('');
  $('#workspace-label').textContent = S.scope === 'all' ? (multi ? 'Bütün mağazalar' : S.stores[0]?.name || '') : storeName(S.scope);
  $('#workspace-sub').textContent = (S.group === 'all' ? S.stores.length + ' satış nöqtəsi' : S.group) + (S.org.demo ? ' · Demo' : '');
  document.body.classList.toggle('on-pos', S.view === 'pos');
  const view = views[S.view];
  const out = view.render();
  if (out instanceof Promise) {
    if (!$('#page').dataset.view || $('#page').dataset.view !== S.view) $('#page').innerHTML = '<div class="skeleton"></div>';
    try {
      const html = await out;
      if (seq !== renderSeq) return;
      $('#page').innerHTML = html;
    } catch (e) {
      if (seq !== renderSeq) return;
      $('#page').innerHTML = '<div class="card"><h2>Məlumat yüklənmədi</h2><p class="muted">' + esc(e.message) + '</p>' + btn('Yenidən cəhd et', 'rerender', 'primary') + '</div>';
      return;
    }
  } else $('#page').innerHTML = out;
  $('#page').dataset.view = S.view;
  view.after?.();
}
actions.rerender = () => render();
actions.nav = el => go(el.dataset.view);
actions.close = () => closeModal();

function setMenu(open) {
  $('#sidebar').classList.toggle('open', open);
  $('#menu').setAttribute('aria-expanded', String(open));
  $('#menu-backdrop').hidden = !open;
  document.body.classList.toggle('menu-open', open);
}

function setOnline() {
  const on = navigator.onLine;
  $('#sync-status').className = 'mini' + (on ? '' : ' offline');
  $('#sync-status').innerHTML = '<span class="dot"></span>' + (DEMO || S.org.demo ? 'Demo · məlumatlar 12 saat saxlanılır' : on ? 'Buludla bağlıdır' : 'İnternet yoxdur — satışlar göndərilmir');
}

// ---------------- Dashboard ----------------
const PERIODS = [[7, 'Son 7 gün'], [30, 'Son 30 gün'], [90, 'Son 90 gün'], [180, 'Son 6 ay'], [365, 'Son 365 gün']];
const dayShort = d => d.slice(8, 10) + '.' + d.slice(5, 7);
const fmtDay = d => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
export async function loadReport(days = S.period) {
  const p = new URLSearchParams({ days, store: S.scope, group: S.group, maker: S.maker });
  return api('/api/report?' + p);
}

function analyticsChart(rep) {
  const period = rep.days, step = period <= 30 ? 1 : period === 90 ? 7 : 30, points = [];
  for (let i = 0; i < rep.series.length; i += step) {
    const chunk = rep.series.slice(i, i + step);
    points.push({ short: dayShort(chunk[0].d), label: step === 1 ? fmtDay(chunk[0].d) : fmtDay(chunk[0].d) + ' – ' + fmtDay(chunk.at(-1).d), turnover: sum(chunk, x => x.rev), profit: sum(chunk, x => x.profit) });
  }
  const rawMax = Math.max(1, ...points.flatMap(p => [p.turnover, p.profit])), rawMin = Math.min(0, ...points.map(p => p.profit));
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, rawMax - rawMin))), unit = Math.max(1, magnitude / 2), max = Math.ceil(rawMax / unit) * unit, min = Math.floor(rawMin / unit) * unit;
  const X = i => points.length > 1 ? i / (points.length - 1) * 100 : 50, Y = v => 100 - (v - min) / (max - min) * 100;
  const path = k => points.map((p, i) => (i ? 'L' : 'M') + (X(i) * 10).toFixed(2) + ' ' + (Y(p[k]) * 2.2).toFixed(2)).join(' ');
  const ticks = Array.from({ length: 5 }, (_, i) => max - (max - min) * i / 4);
  const labels = points.filter((_, i) => points.length <= 7 || i === 0 || i === points.length - 1 || i % Math.ceil((points.length - 1) / 5) === 0);
  return '<section class="card analytics-card" aria-label="Dövriyyə və gəlir qrafiki"><div class="analytics-header"><div><h2>Dövriyyə və gəlir</h2><p class="sub">Satış dövriyyəsi və ümumi mənfəət · AZN · qaytarmalar çıxılıb</p></div><select id="analytics-period" aria-label="Qrafikin tarix intervalı">' + PERIODS.map(([n, label]) => '<option value="' + n + '" ' + (period === n ? 'selected' : '') + '>' + label + '</option>').join('') + '</select></div><div class="analytics-summary"><div><span><i class="series-dot revenue-dot"></i> Dövriyyə</span><b>' + money(rep.totals.rev) + '</b></div><div><span><i class="series-dot profit-dot"></i> Gəlir (ümumi mənfəət)</span><b>' + money(rep.totals.profit) + '</b></div></div><div class="analytics-plot"><div class="analytics-axis">' + ticks.map((t, i) => '<span style="top:' + i * 25 + '%">' + Math.round(t).toLocaleString('az-AZ') + '</span>').join('') + '</div><div class="line-area"><div class="line-plot"><svg viewBox="0 0 1000 220" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="turnoverFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10a66a" stop-opacity=".16"/><stop offset="1" stop-color="#10a66a" stop-opacity=".01"/></linearGradient></defs>' + ticks.map((_, i) => '<line x1="0" y1="' + i * 55 + '" x2="1000" y2="' + i * 55 + '" stroke="#e5ebe8" vector-effect="non-scaling-stroke"/>').join('') + '<path d="' + path('turnover') + ' L 1000 220 L 0 220 Z" fill="url(#turnoverFill)"/><path d="' + path('turnover') + '" class="line-revenue"/><path d="' + path('profit') + '" class="line-profit"/></svg>' + points.map((p, i) => '<button type="button" class="line-hit' + (X(i) < 25 ? ' edge-left' : X(i) > 75 ? ' edge-right' : '') + '" style="left:' + X(i) + '%;width:' + 100 / Math.max(1, points.length - 1) / (i === 0 || i === points.length - 1 ? 2 : 1) + '%;--rev:' + Y(p.turnover) + '%;--profit:' + Y(p.profit) + '%" aria-label="' + esc(p.label + ' · Dövriyyə: ' + money(p.turnover) + ' · Gəlir: ' + money(p.profit)) + '"><i class="point revenue-point"></i><i class="point profit-point"></i><span class="line-tip"><b>' + esc(p.label) + '</b><span>Dövriyyə <strong>' + money(p.turnover) + '</strong></span><span>Gəlir <strong>' + money(p.profit) + '</strong></span></span></button>').join('') + '</div><div class="analytics-labels">' + labels.map(p => '<span style="left:' + X(points.indexOf(p)) + '%">' + p.short + '</span>').join('') + '</div></div></div><p class="analytics-note">Gəlir = satış dövriyyəsi − məhsulların maya dəyəri. Əməliyyat xərcləri daxil deyil.' + (step > 1 ? ' Qrafik ' + (step === 7 ? '7 günlük' : '30 günlük') + ' intervallarla göstərilir.' : '') + '</p></section>';
}

function storeCard(st) {
  return '<button class="card store-card" data-action="store-dashboard" data-id="' + st.id + '"><span class="store-card-top"><span class="shop-icon">▣</span><span class="tag">' + esc(st.brand || 'Brendsiz') + '</span></span><b>' + esc(st.name) + '</b><span class="muted small">' + esc(st.address || '') + '</span><span class="store-number">' + money(st.rev) + '</span><span class="muted small">Satış · ' + st.sales + ' əməliyyat</span><span class="store-card-foot"><span>' + st.units + ' əd. stok</span><span>' + st.low + ' az qalıq</span></span></button>';
}

views.dashboard = {
  async render() {
    const rep = await loadReport();
    const periodLabel = PERIODS.find(([n]) => n === S.period)[1];
    const days = rep.series.slice(-7).map(x => ({ label: ['Baz', 'B.e', 'Ç.a', 'Çər', 'C.a', 'Cüm', 'Şən'][new Date(x.d + 'T12:00:00Z').getUTCDay()], val: x.rev }));
    const max = Math.max(100, ...days.map(x => x.val));
    const inv = rep.inventory, share = inv.products ? (inv.products - inv.low) / inv.products * 100 : 0;
    const t = rep.totals;
    return head(S.scope === 'all' ? 'Biznes icmalı' : esc(storeName(S.scope)), (S.group === 'all' ? 'Bütün şəbəkə brendləri' : esc(S.group)) + ' · ' + periodLabel, btn('Excel idxalı', 'nav', '', 'data-view="import"') + btn('+ Məhsul əlavə et', 'add-product', 'primary'))
      + demoNotice()
      + '<div class="scopebar"><span class="scope-title">Məhsul brendi</span><select id="maker"><option value="all">Bütün istehsalçılar</option>' + rep.makers.map(b => '<option ' + (b === S.maker ? 'selected' : '') + '>' + esc(b) + '</option>').join('') + '</select><span class="muted">' + rep.stores.length + ' mağaza · ' + inv.products + ' stok qeydi</span></div>'
      + analyticsChart(rep)
      + '<div class="metrics">' + metric('Satış dövriyyəsi', money(t.rev), '₼', periodLabel) + metric(S.maker === 'all' ? 'Əməliyyat nəticəsi' : 'Ümumi mənfəət', money(S.maker === 'all' ? t.net : t.profit), '↗', S.maker === 'all' ? 'Maya dəyəri və ' + money(t.expenses) + ' xərc çıxılıb' : 'Maya dəyəri çıxıldıqdan sonra') + metric('Anbarın maya dəyəri', money(inv.value), '▦', inv.units + ' ədəd') + metric('Az qalan məhsul', inv.low, '!', 'Minimum həddə və ya altında') + '</div>'
      + '<div class="card" style="margin-bottom:18px"><div class="cardhead"><div><h2>Ödəniş növləri</h2><p class="sub">' + periodLabel + ' · satış anındakı ödənişlər</p></div>' + (t.receivables !== null ? '<button class="link" data-action="nav" data-view="customers">Müştəri borcları: ' + money(t.receivables) + '</button>' : '') + '</div><div class="pay-split">' + ['cash', 'card', 'credit'].map(m => '<div><span>' + METHOD[m] + '</span><b>' + money(rep.payments[m] || 0) + '</b></div>').join('') + '</div></div>'
      + '<div class="dashboard-grid"><div class="card"><div class="cardhead"><div><h2>Satış dinamikası</h2><p class="sub">Son 7 gün · AZN</p></div><b>' + money(sum(days, d => d.val)) + '</b></div><div class="chart"><div class="yaxis">' + [1, .75, .5, .25, 0].map(i => '<span>' + Math.round(max * i) + '</span>').join('') + '</div><div class="bars">' + days.map(d => '<div class="barwrap"><button type="button" class="bar" aria-label="' + esc(d.label + ' · ' + money(d.val)) + '" style="height:' + Math.max(1, d.val / max * 90) + '%"><span class="bar-tip">' + money(d.val) + '</span></button><span class="day">' + esc(d.label) + '</span></div>').join('') + '</div></div></div>'
      + '<div class="card"><div class="cardhead"><div><h2>Anbar vəziyyəti</h2><p class="sub">Məhsul qeydləri üzrə</p></div></div><div class="ring" style="--share:' + share + '%"><div class="ring-center"><b>' + inv.products + '</b><small>Məhsul</small></div></div><div class="legend"><span>Normal stok</span><b>' + (inv.products - inv.low) + '</b></div><div class="legend gray"><span>Az qalıb və bitib</span><b>' + inv.low + '</b></div></div></div>'
      + '<div class="sectionhead"><h2>Mağazalar üzrə nəticələr</h2>' + (can('owner') ? '<button class="link" data-action="nav" data-view="stores">Mağazaları idarə et</button>' : '') + '</div><div class="store-grid">' + rep.stores.map(storeCard).join('') + '</div>'
      + '<div class="card table-card" style="margin-top:18px"><div class="table-title"><h2>İstehsalçı brendləri üzrə satış</h2><p class="sub">' + periodLabel + '</p></div>' + table(['Brend', 'Satış dövriyyəsi', 'Ümumi mənfəət', 'Anbar qalığı'], rep.brands.map(b => '<tr><td><b>' + esc(b.brand) + '</b></td><td>' + money(b.rev) + '</td><td>' + money(b.profit) + '</td><td>' + b.units + ' əd.</td></tr>')) + '</div>'
      + '<div class="card table-card" style="margin-top:18px"><div class="table-title cardhead"><div><h2>Stok xəbərdarlıqları</h2><p class="sub">Minimum həddə çatan məhsullar · sifariş verin</p></div><button class="link" data-action="nav" data-view="purchases">Mədaxil et</button></div>' + table(['Məhsul', 'Mağaza', 'SKU', 'Qalıq', 'Minimum', 'Status'], rep.lowList.map(p => '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(storeName(p.store)) + '</td><td>' + esc(p.sku) + '</td><td>' + p.stock + ' əd.</td><td>' + p.min + '</td><td>' + (p.stock === 0 ? '<span class="tag bad">Bitib</span>' : '<span class="tag warn">Az qalıb</span>') + '</td></tr>'), 'Bütün qalıqlar normaldır') + '</div>';
  },
  after() { },
};
changes['analytics-period'] = el => { S.period = Number(el.value); render(); };
changes.maker = el => { S.maker = el.value; render(); };
actions['store-dashboard'] = el => { S.scope = el.dataset.id; S.group = 'all'; S.maker = 'all'; go('dashboard'); };
actions['brand-dashboard'] = el => { S.scope = 'all'; S.group = el.dataset.brand; S.maker = 'all'; go('dashboard'); };

function demoNotice() {
  return S.org.demo ? '<div class="notice demo-notice"><b>Demo iş məkanı</b> · 2 mağaza, 6 aylıq simulyasiya edilmiş məlumatlar. Bu nüsxə yalnız sizindir və 12 saat sonra silinir. <a href="/register">Öz iş məkanını yarat</a></div>'
    : !S.products.length ? '<div class="notice"><b>İş məkanınız hələ boşdur</b> — rəqəmlər ilk satışdan sonra görünəcək. Başlamaq üçün <button class="link" data-action="nav" data-view="import">Excel-dən məhsulları idxal edin</button> və ya <button class="link" data-action="add-product">məhsul əlavə edin</button>. Nümunə rəqəmlərə baxmaq üçün demonu gizli (incognito) pəncərədə açın: <b>javork.vercel.app/demo</b></div>' : '';
}

// ---------------- Stores ----------------
views.stores = {
  async render() {
    const rep = await api('/api/report?days=7');
    return head('Mağazalar və brendlər', 'Şəbəkə brendlərini və satış nöqtələrini idarə edin. Rəqəmlər son 7 gün üzrədir.', can('owner') ? btn('+ Mağaza əlavə et', 'store-add', 'primary') : '')
      + '<div class="store-grid">' + rep.stores.map(st => '<div>' + storeCard(st) + (can('owner') ? '<button class="btn wide store-edit" data-action="store-edit" data-id="' + st.id + '">Mağazanı düzəlt</button>' : '') + '</div>').join('') + '</div>'
      + '<div class="card table-card" style="margin-top:20px"><div class="table-title"><h2>Şəbəkə brendləri üzrə icmal</h2></div>' + table(['Brend', 'Mağaza sayı', 'Son 7 gün satış', 'Anbar dəyəri'], brandNames().map(b => { const ss = rep.stores.filter(s => s.brand === b); return '<tr><td><button class="link" data-action="brand-dashboard" data-brand="' + esc(b) + '">' + esc(b) + '</button></td><td>' + ss.length + '</td><td>' + money(sum(ss, s => s.rev)) + '</td><td>' + money(sum(ss, s => s.value)) + '</td></tr>'; })) + '</div>';
  },
};
function storeModal(id) {
  const st = S.stores.find(x => x.id === id) || { name: '', brand: S.stores[0]?.brand || '', address: '' };
  modal(id ? 'Mağazanı düzəlt' : 'Yeni mağaza', '<form id="store-form" data-id="' + (id || '') + '" class="formgrid">' + field('Mağaza adı *', 'name', st.name, 'text', 'required maxlength="120"') + field('Şəbəkə brendi *', 'brand', st.brand, 'text', 'required maxlength="120"') + '<div class="full">' + field('Ünvan', 'address', st.address) + '</div></form>', btn('Ləğv et', 'close') + '<button form="store-form" class="btn primary" type="submit">Yadda saxla</button>');
}
actions['store-add'] = () => storeModal();
actions['store-edit'] = el => storeModal(el.dataset.id);
submits['store-form'] = async (d, f) => {
  const id = f.dataset.id;
  const r = await api(id ? '/api/stores/' + id : '/api/stores', { method: id ? 'PUT' : 'POST', body: d });
  const i = S.stores.findIndex(s => s.id === r.store.id);
  if (i >= 0) S.stores[i] = r.store; else S.stores.push(r.store);
  S.scope = 'all'; S.group = 'all';
  closeModal(); go('stores'); toast('Mağaza yadda saxlandı');
};

// ---------------- Products ----------------
export function matchesPart(p, q) {
  q = String(q || '').trim();
  if (!q) return true;
  const n = normCode(q);
  return [p.name, p.fit, p.brand, p.cat].some(v => String(v ?? '').toLocaleLowerCase('az').includes(q.toLocaleLowerCase('az')))
    || (n.length > 0 && [p.sku, p.oem, p.barcode].some(v => String(v ?? '').split(/[;|,\n]+/).some(code => normCode(code).includes(n))));
}
const makers = () => [...new Set(S.products.map(p => p.brand).filter(Boolean))].sort();
const productScope = () => S.products.filter(p => allowed(p.store) && (S.maker === 'all' || p.brand === S.maker));
const productRows = () => productScope().filter(p => (!S.sectorFilter || p.sector === S.sectorFilter) && (!S.category || p.cat === S.category) && matchesPart(p, S.query));

views.products = {
  render() {
    const rows = productRows();
    return head('Məhsullar', can('manage') ? 'Mağaza üzrə stok, OEM nömrələri, minimum qalıq və qiymətlər.' : 'Mağazanızdakı məhsullar və qalıqlar.',
      (isAuto() ? btn('Ehtiyat hissələri kataloqu', 'nav', '', 'data-view="parts"') : '') + (can('manage') ? btn('Excel idxalı', 'nav', '', 'data-view="import"') + btn('CSV ixracı', 'export') + btn('+ Yeni məhsul', 'add-product', 'primary') : ''))
      + '<div class="card table-card"><div class="table-tools"><input id="search" class="search" placeholder="Ad, artikul, OEM, barkod, avtomobil modeli..." value="' + esc(S.query) + '"><select id="sector-filter"><option value="">Bütün sahələr</option>' + Object.keys(CATALOG).map(c => '<option ' + (S.sectorFilter === c ? 'selected' : '') + '>' + esc(c) + '</option>').join('') + '</select><select id="category"><option value="">Bütün kateqoriyalar</option>' + [...new Set(productScope().filter(p => !S.sectorFilter || p.sector === S.sectorFilter).map(p => p.cat).filter(Boolean))].sort().map(c => '<option ' + (c === S.category ? 'selected' : '') + '>' + esc(c) + '</option>').join('') + '</select><select id="maker"><option value="all">Bütün məhsul brendləri</option>' + makers().map(b => '<option ' + (S.maker === b ? 'selected' : '') + '>' + esc(b) + '</option>').join('') + '</select></div><div id="product-list">' + productTable(rows) + '</div></div>';
  },
};
function productTable(rows) {
  const shown = rows.slice(0, 500);
  return (!rows.length && S.query && isAuto() ? '<div class="notice" style="margin:14px">Anbarda tapılmadı. <button class="link" data-action="catalog-search-query">Kataloqda axtar</button></div>' : '')
    + table(['Məhsul / İstehsalçı', 'Mağaza', 'Artikul / OEM', 'Kateqoriya', 'Alış', 'Satış', 'Qalıq', 'Status', ''], shown.map(p => '<tr><td><div class="product-name"><span class="sku-icon">' + esc(p.name.slice(0, 1)) + '</span><div><b>' + esc(p.name) + '</b><div class="small muted">' + esc(p.brand || '—') + ' · ' + esc(p.fit || p.sector || '') + '</div></div></div></td><td>' + esc(storeName(p.store)) + '</td><td>' + esc(p.sku || p.barcode || '—') + '<div class="small muted">' + esc(p.oem || '') + '</div></td><td>' + esc(p.cat || '—') + '</td><td>' + money(p.cost) + '</td><td><b>' + money(p.price) + '</b></td><td>' + p.stock + (p.bin ? '<div class="small muted">Rəf ' + esc(p.bin) + '</div>' : '') + '</td><td>' + tag(p) + '</td><td>' + (can('manage') ? '<button class="link" data-action="edit-product" data-id="' + p.id + '">Düzəlt</button>' : '') + '</td></tr>'))
    + '<div class="foot">' + rows.length + ' stok qeydi · Cəmi ' + sum(rows, p => p.stock) + ' ədəd' + (rows.length > 500 ? ' · ilk 500 göstərilir, axtarışla daraldın' : '') + '</div>';
}
inputs.search = el => { S.query = el.value; $('#product-list').innerHTML = productTable(productRows()); };
changes['sector-filter'] = el => { S.sectorFilter = el.value; S.category = ''; render(); };
changes.category = el => { S.category = el.value; $('#product-list').innerHTML = productTable(productRows()); };

function catOptions(sector, current = '') {
  const cs = [...(CATALOG[sector] || [])];
  if (current && !cs.includes(current)) cs.push(current);
  return cs.map(c => '<option ' + (c === current ? 'selected' : '') + '>' + esc(c) + '</option>').join('');
}
export function productModal(id, part) {
  let p = productById(id) || { name: '', sku: '', barcode: '', cat: CATALOG[S.org.sector][0], sector: S.org.sector, brand: '', oem: '', fit: '', bin: '', store: selectedStore(), cost: 0, price: 0, stock: 0, minStock: null };
  if (part) p = { ...p, ...part, sector: S.org.sector, cat: CATALOG[S.org.sector].includes(part.cat) ? part.cat : 'Digər', store: selectedStore(), cost: 0, price: 0, stock: 0 };
  modal(id ? 'Məhsulu düzəlt' : 'Yeni məhsul', '<form id="product-form" class="formgrid" data-id="' + (id || '') + '"><label>Mağaza<select name="store" ' + (id ? 'disabled' : '') + '>' + storeOptions(p.store) + '</select></label><label>Biznes sahəsi<select name="sector" id="product-sector">' + Object.keys(CATALOG).map(c => '<option ' + (c === p.sector ? 'selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label><label>Kateqoriya<select id="product-cat" name="cat">' + catOptions(p.sector, p.cat) + '</select></label>' + field('Məhsul brendi / İstehsalçı', 'brand', p.brand) + field('Məhsul adı *', 'name', p.name, 'text', 'required') + field('Artikul / SKU', 'sku', p.sku) + field('Barkod', 'barcode', p.barcode) + '<div class="full auto-fields" id="auto-fields" ' + (p.sector === AUTO ? '' : 'hidden') + '><div class="formgrid">' + field('OEM nömrəsi', 'oem', p.oem) + field('Avtomobil uyğunluğu (marka, model, il, mühərrik)', 'fit', p.fit) + '</div></div>' + field('Anbar rəfi', 'bin', p.bin) + field('Alış qiyməti (AZN)', 'cost', p.cost, 'number', 'min="0" step="0.01" required') + field('Satış qiyməti (AZN)', 'price', p.price, 'number', 'min="0" step="0.01" required') + field('Qalıq (ədəd)', 'stock', p.stock, 'number', 'min="0" step="1" required') + field('Minimum qalıq (boş = ' + S.org.lowStockDefault + ')', 'minStock', p.minStock ?? '', 'number', 'min="0" step="1"') + '</form>' + (id ? '<p class="small muted">Qalığı dəyişsəniz, fərq anbar hərəkətlərində "Qalıq düzəlişi" kimi qeyd olunur. Mal qəbulu üçün "Mədaxil" bölməsindən istifadə edin.</p>' : ''),
    (id ? btn('Arxivə göndər', 'archive-product', 'danger', 'data-id="' + id + '"') : '') + btn('Ləğv et', 'close') + '<button class="btn primary" form="product-form" type="submit">Yadda saxla</button>');
}
actions['add-product'] = () => productModal();
actions['edit-product'] = el => productModal(el.dataset.id);
actions['archive-product'] = async el => {
  if (!confirm('Məhsul arxivə göndərilsin? Satış tarixçəsi qalacaq.')) return;
  await api('/api/products/' + el.dataset.id, { method: 'DELETE' });
  S.products = S.products.filter(p => p.id !== el.dataset.id);
  closeModal(); render(); toast('Məhsul arxivə göndərildi');
};
changes['product-sector'] = el => { $('#product-cat').innerHTML = catOptions(el.value); $('#auto-fields').hidden = el.value !== AUTO; };
submits['product-form'] = async (d, f) => {
  const id = f.dataset.id;
  if (id) d.store = productById(id).store;
  const r = await api(id ? '/api/products/' + id : '/api/products', { method: id ? 'PUT' : 'POST', body: d });
  patchProducts([r.product]);
  S.scope = S.stores.length > 1 ? r.product.store : 'all'; S.maker = 'all';
  closeModal(); go('products'); toast('Məhsul yadda saxlandı');
};
actions.export = () => download('javork-anbar.csv', [['Mağaza', 'Məhsul adı', 'SKU', 'Barkod', 'Biznes sahəsi', 'Kateqoriya', 'Brend', 'OEM', 'Avtomobil uyğunluğu', 'Anbar rəfi', 'Alış qiyməti', 'Satış qiyməti', 'Qalıq', 'Minimum qalıq'], ...productScope().map(p => [storeName(p.store), p.name, p.sku, p.barcode, p.sector, p.cat, p.brand, p.oem, p.fit, p.bin, p.cost, p.price, p.stock, p.minStock ?? ''])].map(r => r.map(csvCell).join(',')).join('\r\n'));

// ---------------- Parts catalog ----------------
let catalogQuery = '', catalogBrand = '', catalogCategory = '', catalogPage = 0, catUpload = null;
const partKey = p => normCode(p.brand) + '|' + normCode(p.sku);
function allParts() { const m = new Map(seedParts.map(p => [partKey(p), p])); S.customParts.forEach(p => m.set(partKey(p), p)); return [...m.values()]; }
function stockForPart(p) { return S.products.filter(x => allowed(x.store) && ((p.barcode && normCode(x.barcode) === normCode(p.barcode)) || (normCode(x.brand) === normCode(p.brand) && normCode(x.sku) === normCode(p.sku)))); }
function catalogResults() {
  const full = allParts().filter(p => (!catalogBrand || p.brand === catalogBrand) && (!catalogCategory || p.cat === catalogCategory) && matchesPart(p, catalogQuery));
  const q = normCode(catalogQuery);
  if (q) full.sort((a, b) => Number([b.sku, b.barcode, ...String(b.oem || '').split(';')].some(c => normCode(c) === q)) - Number([a.sku, a.barcode, ...String(a.oem || '').split(';')].some(c => normCode(c) === q)));
  const count = full.length, pages = Math.max(1, Math.ceil(count / 50));
  catalogPage = Math.min(catalogPage, pages - 1);
  return '<div class="table-title catalog-count"><b>' + count + ' nəticə</b><span class="muted">Stok: seçilmiş mağazalar üzrə</span></div>' + table(['Məhsul / Brend', 'Artikul', 'OEM nömrələri / Barkod', 'Avtomobil uyğunluğu', 'Anbar qalığı', ''], full.slice(catalogPage * 50, catalogPage * 50 + 50).map(p => { const stocks = stockForPart(p); return '<tr><td><div class="product-name"><span class="sku-icon">▧</span><div><b>' + esc(p.name) + '</b><div class="small muted">' + esc(p.brand) + ' · ' + esc(p.cat) + '</div></div></div></td><td><b class="part-code">' + esc(p.sku) + '</b></td><td><div class="catalog-oem">' + esc(p.oem || '—') + '</div><div class="small muted">' + esc(p.barcode || '') + '</div></td><td><div class="catalog-fit">' + esc(p.fit || 'Mənbədə yoxlayın') + '</div>' + (p.source && /^https:\/\//i.test(p.source) ? '<a class="source-link" href="' + esc(p.source) + '" target="_blank" rel="noopener noreferrer">Mənbə</a>' : '<span class="small muted">Təchizatçı məlumatı</span>') + '</td><td>' + (stocks.length ? '<span class="tag">' + sum(stocks, x => x.stock) + ' əd.</span>' : '<span class="muted">Anbar qeydi yoxdur</span>') + '</td><td>' + (can('manage') ? '<button class="btn" data-action="catalog-add" data-id="' + esc(p.id) + '">Anbara əlavə et</button>' : '') + '</td></tr>'; }), 'Uyğun kod tapılmadı. Başqa kod yazın və ya təchizatçı kataloqunu yükləyin.') + '<div class="foot catalog-pagination"><span>' + count + ' qeyd · ' + (catalogPage + 1) + ' / ' + pages + ' səhifə</span><div class="actions"><button class="btn" data-action="catalog-prev" ' + (!catalogPage ? 'disabled' : '') + '>Əvvəlki</button><button class="btn" data-action="catalog-next" ' + (catalogPage >= pages - 1 ? 'disabled' : '') + '>Növbəti</button></div></div>';
}
views.parts = {
  render() {
    const parts = allParts(), brands = [...new Set(parts.map(p => p.brand))].sort(), cats = [...new Set(parts.map(p => p.cat))].sort();
    return head('Ehtiyat hissələri kataloqu', 'Artikul, OEM və barkodla axtarın. Kataloq qeydləri anbar qalığından ayrıdır.', can('manage') ? btn('Kataloq Excel idxalı', 'catalog-import', 'primary') + btn('Excel şablonu', 'catalog-template') : '')
      + '<div class="catalog-overview"><div class="card"><div class="metric-label">Kataloq qeydləri</div><div class="metric-val">' + parts.length + '</div></div><div class="card"><div class="metric-label">İstehsalçılar</div><div class="metric-val">' + brands.length + '</div></div><div class="card"><div class="metric-label">Təchizatçı qeydləri</div><div class="metric-val">' + S.customParts.length + '</div></div></div><div class="notice">İlkin istinad kataloqudur. Uyğun model, il, mühərrik və VIN məlumatlarını istehsalçı mənbəsindən təsdiqləyin. Tam TecDoc bazası qoşulmayıb.</div><div class="card table-card"><div class="table-tools catalog-tools"><input id="catalog-search" class="search" placeholder="Artikul, OEM, barkod, məhsul, model..." value="' + esc(catalogQuery) + '" aria-label="Ehtiyat hissəsi axtar"><select id="catalog-brand" aria-label="İstehsalçı"><option value="">Bütün istehsalçılar</option>' + brands.map(b => '<option ' + (b === catalogBrand ? 'selected' : '') + '>' + esc(b) + '</option>').join('') + '</select><select id="catalog-cat" aria-label="Kateqoriya"><option value="">Bütün kateqoriyalar</option>' + cats.map(c => '<option ' + (c === catalogCategory ? 'selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></div><div id="catalog-list">' + catalogResults() + '</div></div>';
  },
};
inputs['catalog-search'] = el => { catalogQuery = el.value; catalogPage = 0; $('#catalog-list').innerHTML = catalogResults(); };
changes['catalog-brand'] = el => { catalogBrand = el.value; catalogPage = 0; $('#catalog-list').innerHTML = catalogResults(); };
changes['catalog-cat'] = el => { catalogCategory = el.value; catalogPage = 0; $('#catalog-list').innerHTML = catalogResults(); };
actions['catalog-prev'] = () => { catalogPage--; $('#catalog-list').innerHTML = catalogResults(); };
actions['catalog-next'] = () => { catalogPage++; $('#catalog-list').innerHTML = catalogResults(); };
actions['catalog-add'] = el => { const p = allParts().find(x => x.id === el.dataset.id); if (p) productModal(null, p); };
actions['catalog-search-query'] = () => { catalogQuery = S.query; catalogBrand = ''; catalogCategory = ''; catalogPage = 0; go('parts'); };
actions['catalog-template'] = () => download('javork-kataloq-sablonu.csv', 'Məhsul adı,Artikul,Brend,Barkod,OEM,Avtomobil uyğunluğu,Kateqoriya\nYağ filtri,SAMPLE-01,Nümunə,,,Model,Filtrlər');
const catFields = [['name', 'Məhsul adı *'], ['sku', 'Artikul / SKU *'], ['brand', 'İstehsalçı *'], ['barcode', 'Barkod'], ['oem', 'OEM nömrələri'], ['fit', 'Avtomobil uyğunluğu'], ['cat', 'Kateqoriya']];
actions['catalog-import'] = () => modal('Təchizatçı kataloqunu yüklə', '<div class="notice">Yüklənən qeydlər yalnız kataloqa daxil ediləcək. Qiymət və anbar qalığı dəyişməyəcək. İstifadə hüququnuz olan faylı seçin.</div><div class="drop"><strong>XLSX və ya CSV faylı</strong><p class="sub">Sütun uyğunlaşdırması növbəti addımdadır.</p><input type="file" id="catalog-file" accept=".xlsx,.csv"></div><div id="catalog-file-status" class="muted"></div><details class="paste-panel"><summary>Excel-dən kopyalayıb yapışdır</summary><textarea id="catalog-paste" rows="5" placeholder="Başlıq və məlumat sətirlərini yapışdırın"></textarea><button class="btn primary" data-action="catalog-paste">Məlumatları oxu</button></details>', btn('Ləğv et', 'close'));
function catMapAuto() { const rows = catUpload.sheets[catUpload.sheet].rows; catUpload.header = detectHeader(rows); const m = inferMapping(rows[catUpload.header] || [], rows.slice(catUpload.header + 1, catUpload.header + 25)).mapping; catUpload.mapping = Object.fromEntries(catFields.map(([k]) => [k, m[k] ?? -1])); }
function catMapDialog() {
  const d = catUpload, rows = d.sheets[d.sheet].rows, h = rows[d.header] || [], n = Math.max(h.length, ...rows.slice(d.header + 1, d.header + 20).map(r => r.length), 0);
  modal('Kataloq sütunlarını uyğunlaşdır', '<div class="notice">' + esc(d.file) + ' · ' + (rows.length - 1) + ' məlumat sətri</div><div class="toolbar"><label>Vərəq <select id="catalog-sheet">' + d.sheets.map((s, i) => '<option value="' + i + '" ' + (i === d.sheet ? 'selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select></label><label>Başlıq sətri <input type="number" id="catalog-header" min="1" max="' + rows.length + '" value="' + (d.header + 1) + '"></label></div><div class="mapgrid">' + catFields.map(([k, label]) => '<div class="smart-map-row"><label>' + label + '<select data-cat-map="' + k + '"><option value="-1">Uyğunlaşdırılmayıb</option>' + Array.from({ length: n }, (_, i) => '<option value="' + i + '" ' + (d.mapping[k] === i ? 'selected' : '') + '>' + esc(h[i] || ('Sütun ' + (i + 1))) + '</option>').join('') + '</select></label></div>').join('') + '</div><div class="notice">Eyni brend və artikul təkrar yüklənərsə kataloq qeydi yenilənəcək. Stok dəyişməyəcək.</div>', btn('Geri', 'catalog-import') + btn('Yoxla', 'catalog-check', 'primary'));
}
actions['catalog-paste'] = () => { const rows = csvParse($('#catalog-paste').value.trim()); if (rows.length < 2) return toast('Başlıq və məlumat sətri daxil edin'); catUpload = { file: 'Yapışdırılmış məlumat', sheets: [{ name: 'Excel', rows }], sheet: 0 }; catMapAuto(); catMapDialog(); };
actions['catalog-map'] = () => catMapDialog();
changes['catalog-file'] = async el => { if (!el.files.length) return; try { const f = el.files[0]; $('#catalog-file-status').textContent = 'Fayl oxunur…'; const sheets = await readWorkbook(f); if (!sheets.some(s => s.rows.length)) throw Error('Fayl boşdur'); catUpload = { file: f.name, sheets, sheet: sheets.findIndex(s => s.rows.length) }; catMapAuto(); catMapDialog(); } catch (err) { $('#catalog-file-status').textContent = 'Xəta: ' + err.message; } };
changes['catalog-sheet'] = el => { catUpload.sheet = Number(el.value); catMapAuto(); catMapDialog(); };
changes['catalog-header'] = el => { const d = catUpload, rows = d.sheets[d.sheet].rows; d.header = Math.max(0, Math.min(rows.length - 1, Number(el.value) - 1 || 0)); const m = inferMapping(rows[d.header] || [], rows.slice(d.header + 1, d.header + 25)).mapping; d.mapping = Object.fromEntries(catFields.map(([k]) => [k, m[k] ?? -1])); catMapDialog(); };
actions['catalog-check'] = () => {
  const d = catUpload, m = d.mapping;
  if (['name', 'brand', 'sku'].some(k => m[k] < 0)) return toast('Məhsul adı, artikul və istehsalçı sütunlarını seçin');
  const used = Object.values(m).filter(i => i >= 0);
  if (new Set(used).size !== used.length) return toast('Eyni sütunu bir neçə sahəyə uyğunlaşdırmayın');
  const map = new Map(); let skipped = 0;
  for (const row of d.sheets[d.sheet].rows.slice(d.header + 1)) {
    if (row.every(v => !String(v ?? '').trim())) continue;
    const p = Object.fromEntries(catFields.map(([k]) => [k, String(row[m[k]] ?? '').trim()]));
    if (!p.name || !p.brand || !p.sku) { skipped++; continue; }
    p.cat = p.cat || 'Digər'; map.set(partKey(p), p);
  }
  d.plan = [...map.values()];
  modal('Kataloq idxalını təsdiqlə', '<div class="notice">' + d.plan.length + ' unikal qeyd hazırdır · ' + skipped + ' natamam sətir keçildi</div>' + table(['Məhsul', 'İstehsalçı', 'Artikul', 'OEM'], d.plan.slice(0, 10).map(p => '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.brand) + '</td><td>' + esc(p.sku) + '</td><td>' + esc(p.oem) + '</td></tr>')) + '<p class="sub">İdxaldan sonra bu məhsullar kodla axtarıla biləcək.</p>', btn('Geri', 'catalog-map') + '<button class="btn primary" data-action="catalog-commit" ' + (!d.plan.length ? 'disabled' : '') + '>Kataloqa əlavə et</button>');
};
actions['catalog-commit'] = async el => {
  el.disabled = true;
  let saved = [];
  for (let i = 0; i < catUpload.plan.length; i += 5000) saved = saved.concat((await api('/api/catalog', { method: 'POST', body: { parts: catUpload.plan.slice(i, i + 5000) } })).parts);
  const m = new Map(S.customParts.map(p => [partKey(p), p])); saved.forEach(p => m.set(partKey(p), p)); S.customParts = [...m.values()];
  closeModal(); catalogQuery = ''; go('parts'); toast(saved.length + ' kataloq qeydi yadda saxlandı');
};

// ---------------- Stock moves ----------------
let movesCache = null;
views.stock = {
  async render() {
    movesCache = await api('/api/moves?' + new URLSearchParams({ store: S.scope === 'all' ? 'all' : S.scope }));
    return movesPage();
  },
};
function movesPage() {
  const list = movesCache.moves.filter(m => allowed(m.store));
  return head('Anbar hərəkətləri', 'Mədaxil, satış, qaytarma, transfer və qalıq düzəlişləri — kim, nə vaxt.', btn('Mağazalararası transfer', 'transfer') + btn('+ Stok hərəkəti', 'adjust', 'primary'))
    + '<div class="card table-card"><div class="table-title"><h2>Hərəkət tarixçəsi</h2></div>' + table(['Tarix', 'Mağaza', 'Məhsul', 'Əməliyyat', 'Dəyişiklik', 'Son qalıq', 'İstifadəçi'], list.map(m => '<tr><td>' + localtime(m.at) + '</td><td>' + esc(storeName(m.store)) + '</td><td>' + esc(m.name) + '</td><td>' + esc(m.type) + (m.note ? ' <span class="muted small">' + esc(m.note) + '</span>' : '') + '</td><td class="num">' + (m.delta > 0 ? '+' : '') + m.delta + '</td><td>' + m.stock + '</td><td>' + esc(m.user_name || '—') + '</td></tr>'))
    + (movesCache.more ? '<div class="loadmore">' + btn('Daha çox yüklə', 'moves-more') + '</div>' : '') + '</div>';
}
actions['moves-more'] = async () => {
  const more = await api('/api/moves?' + new URLSearchParams({ store: S.scope === 'all' ? 'all' : S.scope, before: movesCache.moves.at(-1).at }));
  movesCache = { moves: movesCache.moves.concat(more.moves), more: more.more };
  $('#page').innerHTML = movesPage();
};
actions.transfer = () => {
  if (S.stores.length < 2) return toast('Transfer üçün ən azı 2 mağaza lazımdır');
  modal('Mağazalararası transfer', '<form id="transfer-form" class="formgrid"><label class="full">Məhsul və göndərən mağaza<select name="id" required>' + productScope().filter(p => p.stock > 0).map(p => '<option value="' + p.id + '">' + esc(storeName(p.store) + ' · ' + p.name + ' · ' + p.sku) + ' (' + p.stock + ' əd.)</option>').join('') + '</select></label><label>Qəbul edən mağaza<select name="to">' + S.stores.map(s => '<option value="' + s.id + '">' + esc(s.name) + '</option>').join('') + '</select></label>' + field('Miqdar', 'qty', 1, 'number', 'required min="1" step="1"') + '</form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="transfer-form">Transfer et</button>');
};
submits['transfer-form'] = async d => { const r = await api('/api/stock/transfer', { method: 'POST', body: d }); patchProducts(r.products); closeModal(); render(); toast('Transfer tamamlandı'); };
actions.adjust = () => modal('Anbar hərəkəti', '<form id="adjust-form" class="formgrid"><label class="full">Məhsul<select name="id" required>' + productScope().map(p => '<option value="' + p.id + '">' + esc(storeName(p.store) + ' · ' + p.name) + ' (' + p.stock + ' əd.)</option>').join('') + '</select></label><label>Əməliyyat<select name="type"><option value="in">Anbara giriş</option><option value="out">Anbardan çıxış (xarab, itki)</option></select></label>' + field('Miqdar', 'qty', 1, 'number', 'required min="1" step="1"') + '<div class="full">' + field('Qeyd', 'note', '', 'text', 'maxlength="300"') + '</div></form><p class="small muted">Təchizatçıdan mal qəbulu üçün "Mədaxil" bölməsindən istifadə edin — maya dəyəri və borc avtomatik hesablanır.</p>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="adjust-form">Təsdiqlə</button>');
submits['adjust-form'] = async d => { const r = await api('/api/stock/adjust', { method: 'POST', body: d }); patchProducts([r.product]); closeModal(); render(); toast('Stok yeniləndi'); };

// ---------------- Expenses ----------------
let expDays = 30;
views.expenses = {
  async render() {
    const r = await api('/api/expenses?' + new URLSearchParams({ days: expDays, store: S.scope === 'all' ? 'all' : S.scope }));
    const list = r.expenses.filter(e => allowed(e.store));
    return head('Xərclər', 'Gündəlik əməliyyat xərclərinin qeydiyyatı.', btn('+ Xərc əlavə et', 'expense', 'primary'))
      + '<div class="card table-card"><div class="table-title cardhead"><div><h2>Xərc tarixçəsi</h2><p class="sub">Cəmi: ' + money(sum(list, e => e.amount)) + '</p></div><select id="exp-days">' + [[30, 'Son 30 gün'], [90, 'Son 90 gün'], [365, 'Son 365 gün']].map(([n, l]) => '<option value="' + n + '" ' + (n === expDays ? 'selected' : '') + '>' + l + '</option>').join('') + '</select></div>' + table(['Tarix', 'Mağaza', 'Kateqoriya', 'Açıqlama', 'Məbləğ', 'İstifadəçi'], list.map(e => '<tr><td>' + localdate(e.at) + '</td><td>' + esc(storeName(e.store)) + '</td><td>' + esc(e.category) + '</td><td>' + esc(e.note) + '</td><td>' + money(e.amount) + '</td><td>' + esc(e.user_name || '—') + '</td></tr>')) + '</div>';
  },
};
changes['exp-days'] = el => { expDays = Number(el.value); render(); };
actions.expense = () => modal('Yeni xərc', '<form id="expense-form" class="formgrid"><label>Mağaza<select name="store">' + storeOptions(selectedStore()) + '</select></label><label>Kateqoriya<input name="category" list="exp-cats" required maxlength="80"><datalist id="exp-cats">' + ['İcarə', 'Əmək haqqı', 'Kommunal', 'Marketinq', 'Logistika', 'Vergi', 'Digər'].map(c => '<option value="' + c + '">').join('') + '</datalist></label>' + field('Məbləğ (AZN)', 'amount', '', 'number', 'required min="0.01" step="0.01"') + field('Açıqlama', 'note') + '</form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="expense-form">Yadda saxla</button>');
submits['expense-form'] = async d => { await api('/api/expenses', { method: 'POST', body: d }); closeModal(); render(); toast('Xərc əlavə edildi'); };

// ---------------- Purchases & suppliers ----------------
let purchTab = 'purchases', purchCache = null, purchDraft = null;
views.purchases = {
  async render() {
    purchCache = await api('/api/purchases?' + new URLSearchParams({ store: S.scope === 'all' ? 'all' : S.scope }));
    const debt = sum(S.suppliers, s => Math.max(0, s.balance));
    return head('Mədaxil və təchizat', 'Təchizatçıdan mal qəbulu, maya dəyəri və təchizatçı borcları.', btn('+ Təchizatçı', 'supplier-add') + btn('+ Yeni mədaxil', 'purchase-new', 'primary'))
      + '<div class="metrics three">' + metric('Təchizatçılara borc', money(debt), '⇩', S.suppliers.filter(s => s.balance > 0).length + ' təchizatçı') + metric('Təchizatçılar', S.suppliers.length, '▣', 'Aktiv qeydlər') + metric('Son mədaxillər', purchCache.purchases.length, '▤', 'Göstərilən qeyd') + '</div>'
      + '<div class="tabs"><button class="' + (purchTab === 'purchases' ? 'on' : '') + '" data-action="purch-tab" data-tab="purchases">Mədaxil tarixçəsi</button><button class="' + (purchTab === 'suppliers' ? 'on' : '') + '" data-action="purch-tab" data-tab="suppliers">Təchizatçılar</button></div>'
      + (purchTab === 'purchases'
        ? '<div class="card table-card">' + table(['Tarix', 'Mağaza', 'Təchizatçı', 'Sənəd', 'Məhsullar', 'Cəmi', 'Ödənilib'], purchCache.purchases.filter(p => allowed(p.store)).map(p => '<tr><td>' + localdate(p.at) + '</td><td>' + esc(storeName(p.store)) + '</td><td>' + esc(p.supplier || '—') + '</td><td>' + esc(p.doc_no || '—') + '</td><td class="small">' + esc((p.items || []).map(i => i.name + ' ×' + i.qty).join(', ')).slice(0, 160) + '</td><td><b>' + money(p.total) + '</b></td><td>' + (p.paid < p.total ? '<span class="tag warn">' + money(p.paid) + '</span>' : money(p.paid)) + '</td></tr>'), 'Hələ mədaxil yoxdur. "+ Yeni mədaxil" ilə təchizatçıdan gələn malı qəbul edin.') + '</div>'
        : '<div class="card table-card">' + table(['Təchizatçı', 'Telefon', 'Qeyd', 'Borcumuz', ''], S.suppliers.map(s => '<tr><td><b>' + esc(s.name) + '</b></td><td>' + esc(s.phone) + '</td><td>' + esc(s.note) + '</td><td>' + (s.balance > 0 ? '<b>' + money(s.balance) + '</b>' : money(0)) + '</td><td><div class="actions">' + btn('Ödəniş et', 'supplier-pay', '', 'data-id="' + s.id + '"' + (s.balance > 0 ? '' : ' disabled')) + btn('Tarixçə', 'supplier-ledger', '', 'data-id="' + s.id + '"') + btn('Düzəlt', 'supplier-edit', '', 'data-id="' + s.id + '"') + '</div></td></tr>'), 'Təchizatçı yoxdur') + '</div>');
  },
};
actions['purch-tab'] = el => { purchTab = el.dataset.tab; render(); };
function supplierModal(id) {
  const s = S.suppliers.find(x => x.id === id) || { name: '', phone: '', note: '' };
  modal(id ? 'Təchizatçını düzəlt' : 'Yeni təchizatçı', '<form id="supplier-form" class="formgrid" data-id="' + (id || '') + '">' + field('Ad *', 'name', s.name, 'text', 'required maxlength="150"') + field('Telefon', 'phone', s.phone) + '<div class="full">' + field('Qeyd', 'note', s.note) + '</div></form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="supplier-form">Yadda saxla</button>');
}
actions['supplier-add'] = () => supplierModal();
actions['supplier-edit'] = el => supplierModal(el.dataset.id);
submits['supplier-form'] = async (d, f) => {
  const id = f.dataset.id;
  const r = await api(id ? '/api/suppliers/' + id : '/api/suppliers', { method: id ? 'PUT' : 'POST', body: d });
  const i = S.suppliers.findIndex(s => s.id === r.supplier.id);
  if (i >= 0) S.suppliers[i] = r.supplier; else S.suppliers.push(r.supplier);
  if (purchDraft) { purchDraft.supplierId = r.supplier.id; return purchaseModal(); }
  closeModal(); purchTab = 'suppliers'; render(); toast('Təchizatçı yadda saxlandı');
};
actions['supplier-pay'] = el => { const s = S.suppliers.find(x => x.id === el.dataset.id); modal('Təchizatçıya ödəniş · ' + esc(s.name), '<p>Cari borc: <b>' + money(s.balance) + '</b></p><form id="supplier-pay-form" class="formgrid" data-id="' + s.id + '">' + field('Məbləğ (AZN)', 'amount', s.balance, 'number', 'required min="0.01" step="0.01" max="' + s.balance + '"') + '<label>Üsul<select name="method"><option value="cash">Nağd</option><option value="card">Kart</option><option value="bank">Bank köçürməsi</option></select></label><div class="full">' + field('Qeyd', 'note') + '</div></form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="supplier-pay-form">Ödənişi qeyd et</button>'); };
submits['supplier-pay-form'] = async (d, f) => { const r = await api('/api/suppliers/' + f.dataset.id + '/payments', { method: 'POST', body: d }); S.suppliers.find(s => s.id === f.dataset.id).balance = r.balance; closeModal(); render(); toast('Ödəniş qeyd edildi'); };
actions['supplier-ledger'] = async el => {
  const r = await api('/api/suppliers/' + el.dataset.id + '/ledger');
  modal('Təchizatçı hesabı · ' + esc(r.supplier.name), '<p>Cari borcumuz: <b>' + money(r.supplier.balance) + '</b></p>' + table(['Tarix', 'Əməliyyat', 'Məbləğ', 'Qeyd'], r.ledger.map(l => '<tr><td>' + localdate(l.at) + '</td><td>' + (l.type === 'purchase' ? 'Mədaxil' : 'Ödəniş' + (l.method ? ' · ' + (METHOD[l.method] || l.method) : '')) + '</td><td class="num">' + (l.amount > 0 ? '+' : '') + money(l.amount) + '</td><td>' + esc(l.note) + '</td></tr>')), btn('Bağla', 'close'));
};

function purchaseModal() {
  const d = purchDraft;
  const ps = S.products.filter(p => p.store === d.store);
  const total = r2(sum(d.items, i => i.qty * i.cost));
  modal('Yeni mədaxil', '<form id="purchase-form" class="formgrid"><label>Mağaza<select id="purch-store">' + storeOptions(d.store) + '</select></label><label>Təchizatçı<span class="split" style="display:flex;gap:6px"><select id="purch-supplier" style="flex:1"><option value="">— Təchizatçısız (nağd alış) —</option>' + S.suppliers.map(s => '<option value="' + s.id + '" ' + (s.id === d.supplierId ? 'selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select>' + btn('+', 'supplier-add', '', 'type="button" title="Yeni təchizatçı"') + '</span></label>' + field('Sənəd / qaimə №', 'docNo', d.docNo, 'text', 'id="purch-doc" maxlength="60"') + field('Qeyd', 'note', d.note, 'text', 'id="purch-note" maxlength="300"') + '</form>'
    + '<h3 style="margin:18px 0 8px">Məhsullar</h3><div class="purchase-add"><label>Məhsul (ad, SKU və ya barkod)<input id="purch-product" list="purch-products" autocomplete="off"><datalist id="purch-products">' + ps.map(p => '<option value="' + esc(p.sku ? p.sku + ' · ' + p.name : p.name) + '">').join('') + '</datalist></label><label>Miqdar<input id="purch-qty" type="number" min="1" step="1" value="1"></label><label>Alış qiyməti<input id="purch-cost" type="number" min="0" step="0.01"></label>' + btn('Əlavə et', 'purch-add-line', '', 'type="button"') + '</div><p class="small muted">Siyahıda olmayan məhsulu əvvəlcə "Məhsullar" bölməsində yaradın.</p>'
    + table(['Məhsul', 'Mövcud qalıq', 'Miqdar', 'Alış qiyməti', 'Cəmi', ''], d.items.map((i, n) => { const p = productById(i.id); return '<tr><td>' + esc(p.name) + '<div class="small muted">' + esc(p.sku) + '</div></td><td>' + p.stock + '</td><td>' + i.qty + '</td><td>' + money(i.cost) + '</td><td>' + money(i.qty * i.cost) + '</td><td><button class="cart-remove" data-action="purch-remove" data-i="' + n + '" aria-label="Sil">×</button></td></tr>'; }), 'Məhsul əlavə edin')
    + '<div class="cart-sums"><div><span>Cəmi</span><b>' + money(total) + '</b></div>' + (d.supplierId ? '<div><span>İndi ödənilən</span><input id="purch-paid" type="number" min="0" step="0.01" value="' + (d.paid ?? total) + '"></div><div class="small muted"><span>Qalan məbləğ təchizatçıya borc kimi yazılır.</span></div>' : '') + '</div>',
    btn('Ləğv et', 'purch-cancel') + btn('Mədaxili təsdiqlə', 'purch-save', 'primary', d.items.length ? '' : 'disabled'));
}
actions['purchase-new'] = () => { purchDraft = { store: selectedStore(), supplierId: '', docNo: '', note: '', items: [], paid: null }; purchaseModal(); };
actions['purch-cancel'] = () => { purchDraft = null; closeModal(); };
const syncDraft = () => { if (!purchDraft) return; purchDraft.docNo = $('#purch-doc')?.value || ''; purchDraft.note = $('#purch-note')?.value || ''; const pd = $('#purch-paid'); if (pd) purchDraft.paid = pd.value; };
changes['purch-store'] = el => { syncDraft(); purchDraft.store = el.value; purchDraft.items = []; purchaseModal(); };
changes['purch-supplier'] = el => { syncDraft(); purchDraft.supplierId = el.value; purchaseModal(); };
changes['purch-product'] = el => {
  const p = findPurchProduct(el.value);
  if (p) $('#purch-cost').value = p.cost;
};
function findPurchProduct(v) {
  const ps = S.products.filter(p => p.store === purchDraft.store);
  return ps.find(p => (p.sku ? p.sku + ' · ' + p.name : p.name) === v) || ps.find(p => v && (normCode(p.barcode) === normCode(v) || normCode(p.sku) === normCode(v)));
}
actions['purch-add-line'] = () => {
  syncDraft();
  const p = findPurchProduct($('#purch-product').value.trim());
  if (!p) return toast('Məhsul tapılmadı — siyahıdan seçin');
  const qty = Number($('#purch-qty').value), cost = Number($('#purch-cost').value || p.cost);
  if (!Number.isInteger(qty) || qty < 1 || !(cost >= 0)) return toast('Miqdar və qiyməti yoxlayın');
  const ex = purchDraft.items.find(i => i.id === p.id);
  if (ex) { ex.qty += qty; ex.cost = cost; } else purchDraft.items.push({ id: p.id, qty, cost });
  purchDraft.paid = null; purchaseModal(); $('#purch-product').focus();
};
actions['purch-remove'] = el => { syncDraft(); purchDraft.items.splice(Number(el.dataset.i), 1); purchDraft.paid = null; purchaseModal(); };
actions['purch-save'] = async el => {
  syncDraft(); el.disabled = true;
  try {
    const d = purchDraft;
    const r = await api('/api/purchases', { method: 'POST', body: { store: d.store, supplierId: d.supplierId || null, docNo: d.docNo, note: d.note, paid: d.paid === null || d.paid === '' ? undefined : Number(d.paid), items: d.items } });
    patchProducts(r.products);
    if (d.supplierId && r.supplierBalance !== null) S.suppliers.find(s => s.id === d.supplierId).balance = r.supplierBalance;
    purchDraft = null; closeModal(); purchTab = 'purchases'; go('purchases'); toast('Mədaxil qəbul edildi, qalıqlar yeniləndi');
  } catch (e) { el.disabled = false; throw e; }
};

// ---------------- Excel import ----------------
let importData = null, importStage = 0;
views.import = {
  async render() {
    const r = await api('/api/imports');
    return head('Excel idxalı', 'Mövcud anbarınızı yeni sistemə təhlükəsiz köçürün.') + '<div class="import-intro"><div class="card"><h2>Mövcud fayldan idxal</h2><p class="sub">XLSX və CSV fayllarını yükləyin. Sütunlarınızı sistem sahələri ilə uyğunlaşdırın.</p><div class="drop"><strong>⇧ Excel faylını seçin</strong><p class="sub">.xlsx və .csv · 20 MB-a qədər</p>' + btn('Faylı seç və başla', 'startimport', 'primary') + '</div><button class="link" data-action="sample">Nümunə CSV şablonunu endir</button></div><div class="card"><h2>Necə işləyir?</h2><ol class="guide"><li>Excel faylını və uyğun vərəqi seçin.</li><li>Başlıq sətrini və sütun uyğunluğunu təsdiqləyin.</li><li>Yanlış və təkrarlanan qeydləri yoxlayın.</li><li>Yeni məhsulları əlavə edin və ya mövcud stokları yeniləyin.</li></ol><div class="notice">İdxaldan əvvəl bütün məlumatlar serverdə yoxlanılır və önizlənir.</div></div></div><div class="card table-card" style="margin-top:18px"><div class="table-title"><h2>İdxal tarixçəsi</h2></div>' + table(['Tarix', 'Mağaza', 'Fayl', 'Yeni', 'Yenilənmiş', 'Keçilib'], r.imports.filter(i => allowed(i.store)).map(i => '<tr><td>' + localdate(i.at) + '</td><td>' + esc(storeName(i.store)) + '</td><td>' + esc(i.file) + '</td><td>' + i.added + '</td><td>' + i.updated + '</td><td>' + i.skipped + '</td></tr>')) + '</div>';
  },
};
actions.sample = () => download('javork-numune.csv', 'Məhsul adı,SKU,Barkod,Biznes sahəsi,Kateqoriya,Brend,OEM,Avtomobil uyğunluğu,Anbar rəfi,Alış qiyməti,Satış qiyməti,Qalıq\nYağ filtri,NEW-001,1234567890123,Avtomobil ehtiyat hissələri,Filtrlər,Bosch,04E115561H,VW Golf VII,A1,10,20,15');
actions.startimport = () => { importData = null; importStage = 1; drawImport(); };
function mapAuto() {
  const d = importData, rows = d.sheets[d.sheet].rows, h = rows[d.header] || [];
  d.columnCount = Math.max(h.length, ...rows.slice(d.header + 1, d.header + 16).map(r => r.length), 0);
  d.signature = importSignature(h);
  const saved = S.importMappings.find(x => x.signature === d.signature);
  const result = inferMapping(h, rows.slice(d.header + 1, d.header + 26), saved?.mapping);
  d.mapping = result.mapping; d.confidence = result.confidence;
}
function mappingSummary() {
  const d = importData, rows = d.sheets[d.sheet].rows, mapped = fields.filter(([k]) => d.mapping[k] >= 0), missing = fields.filter(([k]) => d.mapping[k] < 0), used = new Set(mapped.map(([k]) => d.mapping[k])), h = rows[d.header] || [], unused = Array.from({ length: d.columnCount }, (_, i) => i).filter(i => !used.has(i));
  const foreign = ['cost', 'price'].some(k => d.mapping[k] >= 0 && (/\b(usd|eur|rub|try|tl)\b/i.test(String(h[d.mapping[k]] || '')) || /[$€₽₺]/.test(String(h[d.mapping[k]] || ''))));
  return (foreign ? '<div class="notice warn">Qiymət sütununda xarici valyuta qeyd edilib. Sistem valyutanı çevirmir; idxaldan əvvəl dəyərlərin AZN olduğuna əmin olun.</div>' : '') + '<div class="map-overview"><span><b>' + mapped.length + '</b> uyğun sahə</span><span><b>' + unused.length + '</b> istifadə edilməyən sütun</span></div>' + (unused.length ? '<div class="notice warn">Uyğunlaşdırılmayan Excel sütunları: ' + unused.map(i => esc(h[i] || colName(i))).join(', ') + '. Lazım olanı aşağıdan seçin.</div>' : '') + (missing.some(([k]) => ['name', 'stock', 'cost', 'price'].includes(k)) ? '<div class="notice warn">Məhsul adı, qalıq və qiymət sahələrini yoxlayın. Boş qiymət və qalıq yeni məhsulda 0 olacaq.</div>' : '') + '<h3>Sistemə köçürüləcək məlumatlar</h3><p class="sub">Başlıqlar Javork sahələri ilə eyniləşdirilib. Dəyişikliklər dərhal burada görünür.</p>' + table(mapped.map(([, label]) => esc(label.replace(' *', ''))), rows.slice(d.header + 1, d.header + 6).filter(r => r.some(v => String(v ?? '').trim())).map(r => '<tr>' + mapped.map(([k]) => '<td>' + esc(r[d.mapping[k]] ?? '') + '</td>').join('') + '</tr>'), 'Uyğun sütun seçin');
}
function sourceSelect(k, label, h, d) {
  const idx = d.mapping[k], reason = d.confidence[k] || 'Əl ilə seçin';
  return '<div class="maprow smart-map-row"><label><span>' + esc(label) + '</span><select data-map="' + k + '"><option value="-1">— İdxal etmə —</option>' + Array.from({ length: d.columnCount }, (_, i) => '<option value="' + i + '" ' + (idx === i ? 'selected' : '') + '>' + esc(colName(i) + ' · ' + (h[i] || 'Başlıqsız sütun')) + '</option>').join('') + '</select></label><span class="map-status ' + (idx >= 0 ? 'matched' : '') + '" data-status="' + k + '">' + esc(idx < 0 ? 'Uyğun sütun seçilməyib' : reason) + '</span></div>';
}
const steps = () => '<div class="steps">' + ['Fayl', 'Sütun uyğunluğu', 'Yoxlama'].map((s, i) => '<span class="step ' + (importStage === i + 1 ? 'on' : '') + '">' + (i + 1) + '. ' + s + '</span>').join('') + '</div>';
function drawImport() {
  if (importStage === 1) return modal('Excel-dən anbar köçür', steps() + '<div class="drop"><strong>Faylı seçin</strong><p class="sub">XLSX və CSV · maksimum 20 MB</p><input id="file" type="file" accept=".xlsx,.csv"></div><div id="file-status" class="small muted">Fayl seçildikdən sonra sütunlar avtomatik təklif ediləcək.</div><details class="paste-panel"><summary>Excel-dən kopyalayıb yapışdır</summary><textarea id="paste-excel" placeholder="Excel-də başlıqlar və məlumatları seçib bura yapışdırın." rows="5"></textarea><button class="btn primary" data-action="paste-import">Məlumatları oxu</button></details>');
  const d = importData, rows = d.sheets[d.sheet].rows, h = rows[d.header] || [];
  if (importStage === 2) return modal('Sütunları uyğunlaşdır', steps() + '<div class="notice">' + esc(d.file) + ' · ' + rows.length + ' sətir</div><div class="toolbar"><label>Hədəf mağaza <select id="import-store">' + storeOptions(d.store) + '</select></label><label>Standart sahə <select id="import-sector">' + Object.keys(CATALOG).map(c => '<option ' + (c === d.sector ? 'selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label><label>Vərəq <select id="sheet">' + d.sheets.map((s, i) => '<option value="' + i + '" ' + (i === d.sheet ? 'selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select></label><label>Başlıq sətri <input id="headerrow" type="number" value="' + (d.header + 1) + '" min="1" max="' + rows.length + '" style="width:85px"></label>' + btn('Tətbiq et', 'header-apply') + '</div><div class="notice">Sistem fərqli başlıqları və məlumat nümunələrini müqayisə edərək uyğun sütunları təklif etdi. Təklifləri təsdiqləmədən heç nə anbara yazılmır.</div><div class="cardhead"><div><h3 style="margin:0">Excel → Javork</h3><p class="sub">Hər sistem sahəsi üçün istənilən Excel sütununu seçin.</p></div>' + btn('Yenidən uyğunlaşdır', 'auto-remap') + '</div><div class="mapgrid">' + fields.map(([key, label]) => sourceSelect(key, label, h, d)).join('') + '</div><div id="mapping-preview">' + mappingSummary() + '</div><div class="notice warn">Mövcud məhsullar SKU və ya barkodla tanınır. Qalıq sütunu seçilərsə, yeniləmə zamanı mövcud qalıq əvəz olunur.</div><label class="small">Təkrarlanan məhsullar üçün <select id="duplicate"><option value="skip" ' + (d.mode === 'skip' ? 'selected' : '') + '>Keç, dəyişiklik etmə</option><option value="update" ' + (d.mode === 'update' ? 'selected' : '') + '>Mövcud məhsulu yenilə</option></select></label>', btn('Geri', 'import-back') + btn('Yoxla', 'validate-import', 'primary'));
  const plan = d.plan;
  modal('İdxalı təsdiqlə', steps() + '<div class="metrics">' + metric('Yeni məhsul', plan.counts.add, '+', 'Əlavə ediləcək') + metric('Yenilənəcək', plan.counts.update, '↻', 'Mövcud məhsul') + metric('Keçiləcək', plan.counts.skip, '−', 'Təkrarlanan') + metric('Xətalı', plan.counts.errors, '!', 'İdxal edilməyəcək') + '</div>' + (plan.errors.length ? '<div class="notice error">' + plan.errors.slice(0, 10).map(esc).join('<br>') + (plan.counts.errors > 10 ? '<br>Digər ' + (plan.counts.errors - 10) + ' xəta' : '') + '</div>' : '') + table(['Məhsul', 'SKU', 'Alış', 'Satış', 'Qalıq', 'Əməliyyat'], plan.preview.map(p => '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.sku) + '</td><td>' + money(p.cost) + '</td><td>' + money(p.price) + '</td><td>' + p.stock + '</td><td>' + p.action + '</td></tr>')) + '<div id="import-progress"></div><p class="small muted">Təsdiqlədikdə yalnız uyğun qeydlər daxil ediləcək. İlk 30 qeyd göstərilir.</p>', btn('Geri', 'import-back') + '<button class="btn primary" data-action="commit-import" ' + (!plan.counts.add && !plan.counts.update ? 'disabled' : '') + '>İdxalı tamamla</button>');
}
function importRows() {
  const d = importData, rows = d.sheets[d.sheet].rows.slice(d.header + 1), out = [], seenSku = new Set(), seenBar = new Set();
  let dup = 0;
  rows.forEach((r, i) => {
    if (!r.some(v => String(v ?? '').trim())) return;
    const o = { line: i + d.header + 2 };
    for (const [k] of fields) if (d.mapping[k] >= 0) {
      const v = String(r[d.mapping[k]] ?? '').trim();
      if (['cost', 'price', 'stock'].includes(k)) { if (v !== '') { const n = num(v); o[k] = Number.isFinite(n) ? n : v; } } else o[k] = v;
    }
    const sk = String(o.sku || '').toLowerCase(), bc = o.barcode || '';
    if ((sk && seenSku.has(sk)) || (bc && seenBar.has(bc))) { dup++; return; }
    if (sk) seenSku.add(sk); if (bc) seenBar.add(bc);
    out.push(o);
  });
  return { rows: out, dup };
}
const CHUNK = 1500;
actions['validate-import'] = async el => {
  if (importData.mapping.name < 0) return toast('Məhsul adı sütununu seçin');
  const a = Object.values(importData.mapping).filter(x => x >= 0);
  if (new Set(a).size !== a.length) return toast('Bir sütunu iki sahəyə uyğunlaşdırmayın');
  el.disabled = true; el.textContent = 'Yoxlanılır…';
  try {
    const { rows, dup } = importRows();
    const plan = { counts: { add: 0, update: 0, skip: dup, errors: 0 }, errors: [], preview: [], dup };
    for (let i = 0; i < rows.length; i += CHUNK) {
      const r = await api('/api/import', { method: 'POST', body: { dry: true, store: importData.store, sector: importData.sector, mode: importData.mode, rows: rows.slice(i, i + CHUNK) } });
      for (const k of ['add', 'update', 'skip', 'errors']) plan.counts[k] += r.counts[k];
      plan.errors.push(...r.errors); if (plan.preview.length < 30) plan.preview.push(...r.preview.slice(0, 30 - plan.preview.length));
    }
    importData.plan = plan; importData.rows = rows; importStage = 3; drawImport();
  } catch (e) { el.disabled = false; el.textContent = 'Yoxla'; throw e; }
};
actions['commit-import'] = async el => {
  el.disabled = true;
  const d = importData, importId = uid(), total = d.rows.length;
  let added = 0, updated = 0;
  try {
    for (let i = 0; i < total; i += CHUNK) {
      $('#import-progress').innerHTML = '<div class="progress"><i style="width:' + Math.round(i / total * 100) + '%"></i></div><p class="small muted">' + i + ' / ' + total + ' sətir yazıldı…</p>';
      const r = await api('/api/import', { method: 'POST', body: { store: d.store, sector: d.sector, mode: d.mode, importId, file: d.file, rows: d.rows.slice(i, i + CHUNK), extraSkipped: i === 0 ? d.plan.dup : 0, signature: i === 0 ? d.signature : undefined, mapping: i === 0 ? d.mapping : undefined } });
      added += r.counts.add; updated += r.counts.update;
    }
  } catch (e) {
    toast('İdxal yarımçıq qaldı: ' + e.message + ' · ' + added + ' yeni, ' + updated + ' yenilənmiş yazıldı');
  }
  const boot = await api('/api/bootstrap');
  S.products = boot.products; S.importMappings = boot.importMappings;
  S.scope = S.stores.length > 1 ? d.store : 'all'; S.maker = 'all';
  closeModal(); go('products'); toast(added + ' yeni, ' + updated + ' yenilənmiş məhsul');
};
actions['paste-import'] = () => {
  const value = $('#paste-excel').value.trim();
  if (!value) return toast('Excel məlumatlarını yapışdırın');
  const rows = csvParse(value);
  if (rows.length < 2) return toast('Başlıq və ən azı bir məlumat sətri lazımdır');
  importData = { file: 'Excel-dən yapışdırılan məlumat', sheets: [{ name: 'Yapışdırma', rows }], sheet: 0, header: detectHeader(rows), mapping: {}, mode: 'skip', store: selectedStore(), sector: S.org.sector };
  mapAuto(); importStage = 2; drawImport();
};
actions['import-back'] = () => { importStage--; drawImport(); };
actions['header-apply'] = () => { importData.header = Math.max(0, Math.min(importData.sheets[importData.sheet].rows.length - 1, Number($('#headerrow').value) - 1 || 0)); mapAuto(); drawImport(); };
actions['auto-remap'] = () => { const d = importData, rows = d.sheets[d.sheet].rows; const r = inferMapping(rows[d.header] || [], rows.slice(d.header + 1, d.header + 26)); d.mapping = r.mapping; d.confidence = r.confidence; drawImport(); };
changes.file = async el => {
  if (!el.files.length) return;
  const f = el.files[0];
  $('#file-status').textContent = 'Fayl oxunur…';
  try {
    const sheets = await readWorkbook(f);
    if (!sheets.some(s => s.rows.length)) throw Error('Fayl boşdur');
    importData = { file: f.name, sheets, sheet: sheets.findIndex(s => s.rows.length), header: 0, mapping: {}, mode: 'skip', store: selectedStore(), sector: S.org.sector };
    importData.header = detectHeader(importData.sheets[importData.sheet].rows);
    mapAuto(); importStage = 2; drawImport();
  } catch (err) { $('#file-status').textContent = 'Xəta: ' + err.message; }
};
changes.sheet = el => { importData.sheet = Number(el.value); importData.header = detectHeader(importData.sheets[importData.sheet].rows); mapAuto(); drawImport(); };
changes['import-store'] = el => { importData.store = el.value; };
changes['import-sector'] = el => { importData.sector = el.value; };
changes.duplicate = el => { importData.mode = el.value; };
function onMapChange(t) {
  const k = t.dataset.map, i = Number(t.value);
  if (i >= 0) for (const [other, idx] of Object.entries(importData.mapping)) if (other !== k && idx === i) {
    importData.mapping[other] = -1; importData.confidence[other] = '';
    const sel = document.querySelector('[data-map="' + other + '"]'); if (sel) sel.value = '-1';
    const st = document.querySelector('[data-status="' + other + '"]'); if (st) { st.textContent = 'Uyğun sütun seçilməyib'; st.classList.remove('matched'); }
  }
  importData.mapping[k] = i; importData.confidence[k] = 'Əl ilə seçilib';
  const badge = document.querySelector('[data-status="' + k + '"]');
  if (badge) { badge.textContent = i >= 0 ? 'Əl ilə seçilib' : 'Uyğun sütun seçilməyib'; badge.classList.toggle('matched', i >= 0); }
  $('#mapping-preview').innerHTML = mappingSummary();
}

// ---------------- Team ----------------
let teamCache = null;
views.team = {
  async render() {
    teamCache = await api('/api/team');
    const storesLabel = ids => !ids || !ids.length ? 'Bütün mağazalar' : ids.map(storeName).join(', ');
    return head('Komanda', 'İşçiləri dəvət edin, rollarını və mağazalarını təyin edin.', btn('+ İşçi dəvət et', 'invite', 'primary'))
      + '<div class="notice"><b>Rollar:</b> <b>Sahib</b> — hər şey. <b>Menecer</b> — məhsul, mədaxil, qaytarma, xərc, hesabatlar (komanda və parametrlər xaric). <b>Kassir</b> — yalnız kassa, satış tarixçəsi, müştərilər və məhsullara baxış; yalnız təyin olunmuş mağazalarda.</div>'
      + '<div class="card table-card"><div class="table-title"><h2>Üzvlər</h2></div>' + table(['Ad', 'Email', 'Rol', 'Mağazalar', 'Status', ''], teamCache.members.map(m => '<tr><td><b>' + esc(m.name) + '</b></td><td>' + esc(m.email) + '</td><td>' + ROLE[m.role] + '</td><td>' + esc(m.role === 'owner' ? 'Bütün mağazalar' : storesLabel(m.store_ids)) + '</td><td>' + (m.active ? '<span class="tag">Aktiv</span>' : '<span class="tag gray">Deaktiv</span>') + '</td><td>' + (m.role !== 'owner' ? btn('Düzəlt', 'member-edit', '', 'data-id="' + m.id + '"') : '') + '</td></tr>')) + '</div>'
      + '<div class="card table-card" style="margin-top:18px"><div class="table-title"><h2>Gözləyən dəvətlər</h2><p class="sub">Linklər 7 gün etibarlıdır və bir dəfə istifadə olunur.</p></div>' + table(['Email', 'Rol', 'Mağazalar', 'Bitmə tarixi', ''], teamCache.invites.map(i => '<tr><td>' + esc(i.email) + '</td><td>' + ROLE[i.role] + '</td><td>' + esc(storesLabel(i.store_ids)) + '</td><td>' + localdate(i.expires_at) + '</td><td>' + btn('Ləğv et', 'invite-delete', 'danger', 'data-id="' + i.id + '"') + '</td></tr>'), 'Gözləyən dəvət yoxdur') + '</div>';
  },
};
const storeChecks = (sel = []) => '<div class="checklist">' + S.stores.map(s => '<label><input type="checkbox" name="store" value="' + s.id + '" ' + (sel?.includes(s.id) ? 'checked' : '') + '> ' + esc(s.name) + '</label>').join('') + '</div><p class="small muted">Heç biri seçilməsə, bütün mağazalara giriş olur.</p>';
actions.invite = () => modal('İşçi dəvət et', '<form id="invite-form" class="formgrid">' + field('Email *', 'email', '', 'email', 'required') + '<label>Rol<select name="role"><option value="cashier">Kassir</option><option value="manager">Menecer</option></select></label><div class="full"><label>Mağazalar</label>' + storeChecks() + '</div></form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="invite-form">Dəvət linki yarat</button>');
submits['invite-form'] = async (d, f) => {
  const storeIds = [...f.querySelectorAll('input[name=store]:checked')].map(x => x.value);
  const r = await api('/api/team/invites', { method: 'POST', body: { email: d.email, role: d.role, storeIds } });
  modal('Dəvət linki hazırdır', '<p>Bu linki işçiyə WhatsApp, SMS və ya email ilə göndərin. İşçi linki açıb öz şifrəsini təyin edəcək.</p><div class="copybox"><input id="invite-link" readonly value="' + esc(r.link) + '">' + btn('Kopyala', 'copy-invite', 'primary') + '</div><p class="small muted">Link 7 gün etibarlıdır və yalnız bir dəfə işləyir.</p>', btn('Bağla', 'close'));
  render();
};
actions['copy-invite'] = async () => { const el = $('#invite-link'); el.select(); try { await navigator.clipboard.writeText(el.value); toast('Link kopyalandı'); } catch { document.execCommand('copy'); toast('Link kopyalandı'); } };
actions['invite-delete'] = async el => { await api('/api/team/invites/' + el.dataset.id, { method: 'DELETE' }); render(); toast('Dəvət ləğv edildi'); };
actions['member-edit'] = el => {
  const m = teamCache.members.find(x => x.id === el.dataset.id);
  modal('İşçini düzəlt · ' + esc(m.name), '<form id="member-form" class="formgrid" data-id="' + m.id + '"><label>Rol<select name="role"><option value="cashier" ' + (m.role === 'cashier' ? 'selected' : '') + '>Kassir</option><option value="manager" ' + (m.role === 'manager' ? 'selected' : '') + '>Menecer</option></select></label><label>Status<select name="active"><option value="1" ' + (m.active ? 'selected' : '') + '>Aktiv</option><option value="0" ' + (!m.active ? 'selected' : '') + '>Deaktiv (giriş bağlanır)</option></select></label><div class="full"><label>Mağazalar</label>' + storeChecks(m.store_ids || []) + '</div></form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="member-form">Yadda saxla</button>');
};
submits['member-form'] = async (d, f) => {
  await api('/api/team/members/' + f.dataset.id, { method: 'PUT', body: { role: d.role, active: d.active === '1', storeIds: [...f.querySelectorAll('input[name=store]:checked')].map(x => x.value) } });
  closeModal(); render(); toast('Yadda saxlandı');
};

// ---------------- Settings ----------------
views.settings = {
  render() {
    const o = S.org;
    return head('Parametrlər', 'Biznes məlumatları, çek rekvizitləri və anbar həddləri.')
      + '<div class="card"><form id="settings-form" class="formgrid">' + field('Biznes / şəbəkə adı *', 'name', o.name, 'text', 'required maxlength="120"') + '<label>Biznes sahəsi<select name="sector">' + Object.keys(CATALOG).map(c => '<option ' + (c === o.sector ? 'selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>' + field('Hüquqi ad (çekdə)', 'legalName', o.legalName) + field('VÖEN', 'voen', o.voen, 'text', 'maxlength="40"') + field('Ünvan', 'address', o.address) + field('Telefon', 'phone', o.phone) + field('Çekin altında qeyd', 'receiptNote', o.receiptNote, 'text', 'maxlength="300" placeholder="Məs: Qaytarma 14 gün ərzində, çeklə"') + field('Standart minimum qalıq', 'lowStockDefault', o.lowStockDefault, 'number', 'min="0" step="1" required') + '<div class="full"><button class="btn primary" type="submit">Yadda saxla</button></div></form></div>'
      + '<div class="notice warn" style="margin-top:18px"><b>Fiskal kassa (NKA):</b> Javork çeki fiskal sənəd deyil. Nağd satışlarda qanunvericiliyin tələb etdiyi onlayn kassa aparatından istifadə etməyə davam edin. NKA provayderi ilə inteqrasiya ayrıca müqavilə tələb edir.</div>'
      + '<div class="card danger-zone" style="margin-top:18px"><h2>Bütün əməliyyat məlumatlarını sil</h2><p class="sub">Məhsullar, satışlar, qaytarmalar, müştərilər, təchizatçılar, mədaxillər, xərclər və hərəkətlər silinir. Mağazalar, komanda və parametrlər qalır. Bu əməliyyat geri qaytarılmır — əvvəlcə CSV ixracı edin.</p><div class="actions" style="margin-top:12px">' + btn('CSV ixrac et', 'export') + btn('Məlumatları sil…', 'reset', 'danger') + '</div></div>';
  },
};
submits['settings-form'] = async d => {
  await api('/api/settings', { method: 'PUT', body: d });
  Object.assign(S.org, { name: d.name, sector: d.sector, legalName: d.legalName, voen: d.voen, address: d.address, phone: d.phone, receiptNote: d.receiptNote, lowStockDefault: Number(d.lowStockDefault) });
  render(); toast('Parametrlər yadda saxlandı');
};
actions.reset = () => modal('Bütün məlumatları sil', '<div class="notice error">Bu əməliyyat geri qaytarılmır. Təsdiq üçün biznes adını dəqiq yazın: <b>' + esc(S.org.name) + '</b></div><form id="reset-form">' + field('Biznes adı', 'confirm', '', 'text', 'required autocomplete="off"') + '</form>', btn('Ləğv et', 'close') + '<button class="btn danger-fill" type="submit" form="reset-form">Hamısını sil</button>');
submits['reset-form'] = async d => { await api('/api/reset', { method: 'POST', body: d }); await loadBoot(); closeModal(); go('dashboard'); toast('Məlumatlar silindi'); };

// ---------------- Global events ----------------
document.addEventListener('click', async e => {
  const a = e.target.closest('[data-action]');
  if (!a || a.disabled) return;
  const fn = actions[a.dataset.action];
  if (!fn) return;
  e.preventDefault();
  try { await fn(a, e); } catch (err) { toast(err.message); }
});
document.addEventListener('input', e => { const fn = inputs[e.target.id]; if (fn) fn(e.target, e); });
document.addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.dataset.map) return onMapChange(t);
    if (t.dataset.catMap) { catUpload.mapping[t.dataset.catMap] = Number(t.value); return; }
    const fn = changes[t.id];
    if (fn) await fn(t, e);
  } catch (err) { toast(err.message); }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, fn = submits[f.id];
  if (!fn) return;
  const b = f.id && document.querySelector('[form="' + f.id + '"][type=submit]') || f.querySelector('[type=submit]');
  if (b) b.disabled = true;
  try { await fn(Object.fromEntries(new FormData(f)), f); } catch (err) { toast(err.message); } finally { if (b && document.contains(b)) b.disabled = false; }
});
changes.scope = el => { S.scope = el.value; S.maker = 'all'; render(); };
changes.group = el => { S.group = el.value; S.scope = 'all'; S.maker = 'all'; render(); };
changes['business-sector'] = async el => {
  await api('/api/settings/sector', { method: 'PUT', body: { sector: el.value } });
  S.org.sector = el.value;
  if (S.view === 'parts' && !isAuto()) go('dashboard'); else render();
};
changes['org-select'] = async el => { await api('/api/auth/switch', { method: 'POST', body: { orgId: el.value } }); location.reload(); };
actions.logout = async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); location.assign('/'); };
$('#menu').addEventListener('click', () => setMenu(!$('#sidebar').classList.contains('open')));
$('#menu-backdrop').addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
window.addEventListener('online', setOnline);
window.addEventListener('offline', setOnline);
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== S.view && views[v]) go(v); });

// ---------------- Boot ----------------
export async function loadBoot() {
  const b = await api('/api/bootstrap');
  Object.assign(S, { user: b.user, role: b.role, org: b.org, orgs: b.orgs, stores: b.stores, products: b.products, customers: b.customers, suppliers: b.suppliers, customParts: b.customParts, importMappings: b.importMappings });
  if (!S.stores.some(s => s.id === S.scope)) S.scope = 'all';
}

async function boot() {
  try {
    if (DEMO) {
      const me = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (me.ok && !(await me.json()).org.demo) {
        $('#page').innerHTML = '<div class="card"><h2>Siz öz hesabınızla daxil olmusunuz</h2><p class="muted">Demo ayrıca nümunə iş məkanıdır (2 mağaza, 6 aylıq satış). Onu görmək üçün hesabınızdan çıxın — məlumatlarınız silinmir. Və ya demonu brauzerin gizli (incognito) pəncərəsində açın.</p><div class="actions" style="margin-top:14px">' + btn('Çıxış edib demonu aç', 'demo-switch', 'primary') + '<a class="btn" href="/app">Öz iş məkanıma qayıt</a></div></div>';
        actions['demo-switch'] = async () => { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); location.reload(); };
        return;
      }
      if (!me.ok) { $('#page').innerHTML = '<div class="card"><h2>Demo hazırlanır…</h2><p class="muted">2 mağaza və 6 aylıq nümunə məlumat yaradılır.</p></div>'; await api('/api/demo', { method: 'POST' }); }
    }
    await loadBoot();
  } catch (e) {
    $('#page').innerHTML = '<div class="card"><h1>İş məkanı açılmadı</h1><p>' + esc(e.message) + '</p>' + btn('Yenilə', 'reload', 'primary') + '</div>';
    actions.reload = () => location.reload();
    return;
  }
  const name = S.user.name || 'Javork';
  $('#profile-name').textContent = name;
  $('#profile-role').textContent = ROLE[S.role] + ' · ' + S.org.name;
  $('#profile-avatar').textContent = name.split(/\s+/).slice(0, 2).map(x => x.charAt(0)).join('').toUpperCase();
  $('#org-switch').innerHTML = S.orgs.length > 1 ? '<div class="org-switch"><select id="org-select" aria-label="İş məkanı">' + S.orgs.map(o => '<option value="' + o.id + '" ' + (o.id === S.org.id ? 'selected' : '') + '>' + esc(o.name) + '</option>').join('') + '</select></div>' : '';
  $('#profile-links').innerHTML = S.org.demo ? '<a href="/">Ana səhifə</a><a href="/register">Qeydiyyat</a><button data-action="logout">Demodan çıx</button>' : '<a href="/">Ana səhifə</a><button data-action="logout">Çıxış</button>';
  $('#sector-box').hidden = !can('manage');
  setOnline();
  const start = location.hash.slice(1);
  go(views[start] ? start : (can('manage') ? 'dashboard' : 'pos'));
}
boot();
