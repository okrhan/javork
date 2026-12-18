import { $, esc, money, localtime, uid, sum, r2, cents, normCode, S, actions, changes, inputs, submits, views, can, api, toast, modal, closeModal, btn, head, metric, table, field,
  storeName, allowed, selectedStore, storeOptions, productById, patchProducts, parseDiscount, METHOD } from './core.js';
import { render, go, matchesPart } from './app.js';

// ---------------- POS ----------------
const posProducts = () => S.products.filter(p => p.store === S.posStore && matchesPart(p, S.query));

function resetCart() {
  S.cart = new Map(); S.saleId = null; S.cartDiscount = ''; S.customerId = ''; S.payMode = 'cash'; S.pay = { cash: '', card: '', credit: '' }; S.received = '';
}

function cartTotals() {
  const lines = [...S.cart.entries()].map(([id, l]) => ({ p: productById(id), ...l })).filter(l => l.p);
  let bad = false;
  for (const l of lines) {
    l.gross = r2(l.p.price * l.qty);
    l.discAmt = parseDiscount(l.disc, l.gross);
    if (!Number.isFinite(l.discAmt) || l.discAmt > l.gross) { bad = true; l.discAmt = 0; }
    l.net = r2(l.gross - l.discAmt);
  }
  const subtotal = r2(sum(lines, l => l.gross)), afterLine = r2(sum(lines, l => l.net));
  let cartDisc = parseDiscount(S.cartDiscount, afterLine);
  if (!Number.isFinite(cartDisc) || cartDisc > afterLine) { bad = true; cartDisc = 0; }
  const total = r2(afterLine - cartDisc);
  return { lines, subtotal, lineDisc: r2(subtotal - afterLine), cartDisc, total, bad, count: sum(lines, l => l.qty) };
}

function payments(t) {
  if (S.payMode === 'mixed') return ['cash', 'card', 'credit'].map(m => ({ method: m, amount: r2(Number(S.pay[m] || 0)) })).filter(p => p.amount > 0);
  return t.total > 0 ? [{ method: S.payMode, amount: t.total }] : [];
}

views.pos = {
  render() {
    if (!S.posStore || !S.stores.some(s => s.id === S.posStore)) S.posStore = selectedStore();
    return head('Kassa / POS', 'Barkodu skan edin və ya məhsulu axtarın. Enter — səbətə əlavə, Ctrl+Enter — satışı tamamla.', S.stores.length > 1 ? '<select id="pos-store" aria-label="Satış mağazası">' + storeOptions(S.posStore) + '</select>' : '')
      + '<div class="pos-layout"><div class="card"><div class="pos-search-row"><input id="pos-search" value="' + esc(S.query) + '" placeholder="Barkod, SKU, OEM və ya məhsul adı…" autocomplete="off" autofocus></div><div class="scan-hint">Skaner barkodu yazıb Enter basdıqda məhsul avtomatik səbətə düşür.</div><div class="pos-products" id="tiles">' + tiles() + '</div></div><div class="card" id="cart">' + cartHTML() + '</div></div>'
      + '<button class="pos-cart-bar" id="cart-bar" data-action="scroll-cart" ' + (S.cart.size ? '' : 'hidden') + '></button>';
  },
  after() { updateBar(); if (matchMedia('(min-width: 721px)').matches) $('#pos-search')?.focus(); },
};
function tiles() {
  const list = posProducts();
  return list.slice(0, 120).map(p => '<button class="tile" data-action="cart-add" data-id="' + p.id + '" ' + (p.stock <= 0 ? 'disabled' : '') + '><b>' + esc(p.name) + '</b><span class="muted small">' + esc(p.sku || p.barcode || '') + ' · ' + p.stock + ' əd.' + (p.bin ? ' · ' + esc(p.bin) : '') + '</span><strong>' + money(p.price) + '</strong></button>').join('')
    + (list.length > 120 ? '<p class="muted small">Daha ' + (list.length - 120) + ' məhsul var — axtarışla daraldın.</p>' : '')
    || '<p class="muted">Məhsul tapılmadı.</p>';
}
function cartHTML() {
  const t = cartTotals();
  const custOpts = '<option value="">— Müştərisiz —</option>' + S.customers.map(c => '<option value="' + c.id + '" ' + (c.id === S.customerId ? 'selected' : '') + '>' + esc(c.name) + (c.balance > 0 ? ' · borc ' + money(c.balance) : '') + '</option>').join('');
  const modes = [['cash', 'Nağd'], ['card', 'Kart'], ['credit', 'Nisyə'], ['mixed', 'Qarışıq']];
  let payBlock = '';
  if (S.payMode === 'cash') {
    const rec = Number(S.received || 0), change = r2(rec - t.total);
    payBlock = '<div class="pay-inputs"><label>Müştəridən alınan<input id="pay-received" type="number" min="0" step="0.01" inputmode="decimal" value="' + esc(S.received) + '" placeholder="' + t.total.toFixed(2) + '"></label></div>' + (S.received !== '' ? '<div class="change ' + (change < 0 ? 'bad' : '') + '"><span>' + (change < 0 ? 'Çatışmır' : 'Qaytarılacaq pul') + '</span><span>' + money(Math.abs(change)) + '</span></div>' : '');
  } else if (S.payMode === 'mixed') {
    const paid = r2(sum(['cash', 'card', 'credit'], m => Number(S.pay[m] || 0))), left = r2(t.total - paid);
    payBlock = '<div class="pay-inputs">' + ['cash', 'card', 'credit'].map(m => '<label>' + METHOD[m] + '<input data-pay="' + m + '" type="number" min="0" step="0.01" inputmode="decimal" value="' + esc(S.pay[m]) + '"></label>').join('') + '</div><div class="change ' + (Math.abs(left) > 0.001 ? 'bad' : '') + '"><span>' + (left >= 0 ? 'Qalan' : 'Artıq') + '</span><span>' + money(Math.abs(left)) + '</span></div>';
  } else if (S.payMode === 'credit') payBlock = '<p class="small muted">Məbləğ müştərinin borcuna yazılacaq.</p>';
  return '<div class="cardhead"><div><h2>Satış səbəti</h2><p class="sub">' + t.count + ' ədəd məhsul · ' + esc(storeName(S.posStore)) + '</p></div><button class="link" data-action="cart-clear">Təmizlə</button></div>'
    + (t.lines.length ? t.lines.map(l => '<div class="cart-row"><div class="cart-name"><b>' + esc(l.p.name) + '</b><div class="small muted">' + money(l.p.price) + ' · qalıq ' + l.p.stock + '</div></div><div class="qty"><button data-action="cart-minus" data-id="' + l.p.id + '" aria-label="Azalt">−</button><input data-qty="' + l.p.id + '" type="number" min="1" step="1" value="' + l.qty + '" aria-label="Miqdar"><button data-action="cart-add" data-id="' + l.p.id + '" aria-label="Artır">+</button></div><b class="num">' + money(l.net) + '</b><button class="cart-remove" data-action="cart-remove" data-id="' + l.p.id + '" aria-label="Səbətdən sil">×</button>'
      + (l.showDisc || l.disc ? '<div class="line-disc">Endirim<input data-disc="' + l.p.id + '" value="' + esc(l.disc) + '" placeholder="5 və ya 10%">' + (l.discAmt ? '−' + money(l.discAmt) : '') + '</div>' : '<div class="line-disc"><button class="link small" data-action="line-disc" data-id="' + l.p.id + '">+ endirim</button></div>') + '</div>').join('') : '<div class="empty">Səbət boşdur<br><span class="small">Barkodu skan edin</span></div>')
    + '<div class="cart-sums"><div><span>Məbləğ</span><span class="num">' + money(t.subtotal) + '</span></div>' + (t.lineDisc ? '<div><span>Sətir endirimləri</span><span class="num">−' + money(t.lineDisc) + '</span></div>' : '') + '<div><span>Səbət endirimi</span><input id="cart-discount" value="' + esc(S.cartDiscount) + '" placeholder="0 və ya 10%" aria-label="Səbət endirimi"></div>' + (t.bad ? '<div class="small" style="color:#a93a3a">Endirim yanlışdır və ya məbləğdən böyükdür</div>' : '') + '</div>'
    + '<div class="total"><span>Cəmi</span><span class="num">' + money(t.total) + '</span></div>'
    + '<div class="cart-field">Müştəri<div class="split"><select id="pos-customer">' + custOpts + '</select>' + btn('+ Yeni', 'customer-add', '', 'type="button"') + '</div></div>'
    + '<div class="segmented" role="group" aria-label="Ödəniş üsulu">' + modes.map(([m, l]) => '<button type="button" data-action="pay-mode" data-mode="' + m + '" class="' + (S.payMode === m ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' + payBlock
    + '<button class="btn primary wide" data-action="checkout" ' + (!t.lines.length || t.bad ? 'disabled' : '') + '>Satışı tamamla · ' + money(t.total) + '</button>';
}
function redrawCart() {
  const focused = document.activeElement;
  const key = focused && (focused.id || focused.dataset.disc || focused.dataset.pay || focused.dataset.qty);
  const sel = focused && focused.id ? '#' + focused.id : focused?.dataset.disc ? '[data-disc="' + focused.dataset.disc + '"]' : focused?.dataset.pay ? '[data-pay="' + focused.dataset.pay + '"]' : focused?.dataset.qty ? '[data-qty="' + focused.dataset.qty + '"]' : null;
  const pos = focused?.selectionStart;
  $('#cart').innerHTML = cartHTML();
  if (key && sel && $('#cart').querySelector(sel)) { const el = $('#cart').querySelector(sel); el.focus(); try { el.setSelectionRange(pos, pos); } catch {} }
  updateBar();
}
function updateBar() {
  const bar = $('#cart-bar'); if (!bar) return;
  const t = cartTotals();
  bar.hidden = !t.lines.length;
  bar.innerHTML = '<span>Səbət · ' + t.count + ' əd.</span><span>' + money(t.total) + ' →</span>';
}
function addToCart(id, n = 1) {
  const p = productById(id);
  if (!p) return;
  const cur = S.cart.get(id) || { qty: 0, disc: '' };
  if (cur.qty + n > p.stock) return toast('Anbarda kifayət qədər məhsul yoxdur (' + p.stock + ' əd.)');
  cur.qty += n; S.cart.set(id, cur);
  if (!S.saleId) S.saleId = uid();
  redrawCart();
}
actions['cart-add'] = el => addToCart(el.dataset.id);
actions['cart-minus'] = el => { const l = S.cart.get(el.dataset.id); if (!l) return; if (--l.qty <= 0) S.cart.delete(el.dataset.id); redrawCart(); };
actions['cart-remove'] = el => { S.cart.delete(el.dataset.id); redrawCart(); };
actions['cart-clear'] = () => { resetCart(); redrawCart(); };
actions['line-disc'] = el => { const l = S.cart.get(el.dataset.id); l.showDisc = true; redrawCart(); $('[data-disc="' + el.dataset.id + '"]')?.focus(); };
actions['pay-mode'] = el => { S.payMode = el.dataset.mode; if (S.payMode === 'mixed') { const t = cartTotals(); S.pay = { cash: String(t.total), card: '', credit: '' }; } redrawCart(); };
actions['scroll-cart'] = () => $('#cart').scrollIntoView({ behavior: 'smooth' });
changes['pos-store'] = el => { if (S.cart.size && !confirm('Mağaza dəyişdikdə səbət təmizlənəcək. Davam edilsin?')) { el.value = S.posStore; return; } S.posStore = el.value; resetCart(); render(); };
changes['pos-customer'] = el => { S.customerId = el.value; };
inputs['pos-search'] = el => { S.query = el.value; $('#tiles').innerHTML = tiles(); };
inputs['cart-discount'] = el => { S.cartDiscount = el.value; redrawCart(); };
inputs['pay-received'] = el => { S.received = el.value; redrawCart(); };
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.disc) { const l = S.cart.get(t.dataset.disc); if (l) { l.disc = t.value; redrawCart(); } }
  if (t.dataset.pay) { S.pay[t.dataset.pay] = t.value; redrawCart(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (!t.dataset.qty) return;
  const p = productById(t.dataset.qty), l = S.cart.get(t.dataset.qty), n = Number(t.value);
  if (!l || !Number.isInteger(n) || n < 1) { redrawCart(); return; }
  if (n > p.stock) { toast('Anbarda ' + p.stock + ' əd. var'); l.qty = p.stock; } else l.qty = n;
  redrawCart();
});
document.addEventListener('keydown', e => {
  if (S.view !== 'pos' || $('#modal').open) return;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); actions.checkout($('[data-action="checkout"]')); return; }
  if (e.key === 'Enter' && e.target.id === 'pos-search') {
    e.preventDefault();
    const v = e.target.value.trim(); if (!v) return;
    const n = normCode(v), inStore = S.products.filter(p => p.store === S.posStore);
    const exact = inStore.filter(p => (p.barcode && normCode(p.barcode) === n) || (p.sku && normCode(p.sku) === n));
    const hit = exact.length === 1 ? exact[0] : posProducts().length === 1 ? posProducts()[0] : null;
    if (!hit) { toast(exact.length > 1 ? 'Bu kod bir neçə məhsula uyğundur — siyahıdan seçin' : 'Kod tapılmadı: ' + v); return; }
    addToCart(hit.id);
    e.target.value = ''; S.query = ''; $('#tiles').innerHTML = tiles();
  }
});

actions.checkout = async el => {
  if (!el || el.disabled) return;
  const t = cartTotals();
  if (!t.lines.length || t.bad) return;
  const pays = payments(t);
  const paid = r2(sum(pays, p => p.amount));
  if (cents(paid) !== cents(t.total)) return toast('Ödəniş cəmi satış məbləğinə bərabər olmalıdır');
  if (pays.some(p => p.method === 'credit') && !S.customerId) return toast('Nisyə satış üçün müştəri seçin');
  if (S.payMode === 'cash' && S.received !== '' && Number(S.received) < t.total) return toast('Alınan məbləğ kifayət deyil');
  el.disabled = true; el.textContent = 'Göndərilir…';
  const change = S.payMode === 'cash' && S.received !== '' ? r2(Number(S.received) - t.total) : 0;
  try {
    const body = { id: S.saleId || (S.saleId = uid()), store: S.posStore, customerId: S.customerId || null, cartDiscount: t.cartDisc, items: t.lines.map(l => ({ id: l.p.id, qty: l.qty, discount: l.discAmt })), payments: pays };
    const r = await api('/api/sales', { method: 'POST', body });
    patchProducts(r.stock);
    const credit = sum(pays.filter(p => p.method === 'credit'), p => p.amount);
    if (credit) { const c = S.customers.find(x => x.id === S.customerId); if (c) c.balance = r2(c.balance + credit); }
    resetCart(); S.query = '';
    render();
    receiptModal(r.sale, change);
  } catch (e) {
    toast(e.message + (e.status === 0 ? ' Satış yadda saxlanmayıb — yenidən basın, təkrar satış yaranmayacaq.' : ''));
    el.disabled = false; el.textContent = 'Satışı tamamla · ' + money(t.total);
  }
};

// ---------------- Receipt ----------------
let lastSale = null;
function receiptModal(sale, change = 0) {
  lastSale = sale;
  modal('Satış tamamlandı', '<div class="receipt-summary"><div class="muted">Çek #' + sale.receiptNo + '</div><div class="big">' + money(sale.total) + '</div>' + (change > 0 ? '<p>Qaytarılacaq pul: <b>' + money(change) + '</b></p>' : '') + '<p class="muted small">' + sale.payments.map(p => METHOD[p.method] + ' ' + money(p.amount)).join(' · ') + (sale.customerName ? ' · ' + esc(sale.customerName) : '') + '</p></div>',
    btn('Çeki çap et', 'print-receipt') + '<button class="btn primary" data-action="close" autofocus>Yeni satış</button>');
}
function receiptHTML(sale) {
  const o = S.org, st = S.stores.find(s => s.id === sale.store) || {};
  return '<div class="receipt"><h3>' + esc(o.legalName || o.name) + '</h3><div class="c">' + esc(st.name || '') + (st.address ? '<br>' + esc(st.address) : o.address ? '<br>' + esc(o.address) : '') + (o.voen ? '<br>VÖEN: ' + esc(o.voen) : '') + (o.phone ? '<br>Tel: ' + esc(o.phone) : '') + '</div><hr>'
    + '<div>Çek #' + sale.receiptNo + '<br>' + localtime(sale.at) + (sale.cashier ? '<br>Kassir: ' + esc(sale.cashier) : '') + (sale.customerName ? '<br>Müştəri: ' + esc(sale.customerName) : '') + '</div><hr><table>'
    + sale.items.map(i => '<tr><td colspan="2">' + esc(i.name) + (i.sku ? ' (' + esc(i.sku) + ')' : '') + '</td></tr><tr><td>' + i.qty + ' × ' + Number(i.price).toFixed(2) + (i.discount ? ' −' + Number(i.discount).toFixed(2) : '') + '</td><td class="r">' + Number(i.total).toFixed(2) + '</td></tr>').join('')
    + '</table><hr><table><tr><td>Məbləğ</td><td class="r">' + Number(sale.subtotal).toFixed(2) + '</td></tr>' + (sale.discount ? '<tr><td>Endirim</td><td class="r">−' + Number(sale.discount).toFixed(2) + '</td></tr>' : '') + '<tr class="tot"><td>CƏMİ AZN</td><td class="r">' + Number(sale.total).toFixed(2) + '</td></tr>'
    + sale.payments.map(p => '<tr><td>' + METHOD[p.method] + '</td><td class="r">' + Number(p.amount).toFixed(2) + '</td></tr>').join('') + (sale.returnedTotal ? '<tr><td>Qaytarılıb</td><td class="r">−' + Number(sale.returnedTotal).toFixed(2) + '</td></tr>' : '') + '</table><hr>'
    + (o.receiptNote ? '<div class="c">' + esc(o.receiptNote) + '</div>' : '') + '<div class="c">Təşəkkür edirik!<br><small>Bu sənəd fiskal çek deyil</small></div></div>';
}
function printSale(sale) {
  $('#print-area').innerHTML = receiptHTML(sale);
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
}
actions['print-receipt'] = () => lastSale && printSale(lastSale);

// ---------------- Sales history ----------------
let salesCache = null, salesQuery = '', salesTimer;
const statusTag = s => s.status === 'returned' ? '<span class="tag bad">Qaytarılıb</span>' : s.status === 'partially_returned' ? '<span class="tag warn">Qismən qaytarılıb</span>' : '<span class="tag">Tamamlanıb</span>';
async function fetchSales(before) {
  return api('/api/sales?' + new URLSearchParams({ store: S.scope === 'all' ? 'all' : S.scope, q: salesQuery, ...(before ? { before } : {}) }));
}
views.sales = {
  async render() { salesCache = await fetchSales(); return salesPage(); },
  after() { const el = $('#sales-search'); if (el && salesQuery) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } },
};
function salesPage() {
  const list = salesCache.sales.filter(s => allowed(s.store));
  return head('Satışlar', 'Satış tarixçəsi, çeklər və qaytarmalar.', btn('+ Yeni satış', 'pos', 'primary'))
    + '<div class="card table-card"><div class="table-tools"><input id="sales-search" class="search" placeholder="Çek №, müştəri, məhsul və ya SKU…" value="' + esc(salesQuery) + '"></div>'
    + table(['Çek', 'Tarix', 'Mağaza', 'Məhsullar', 'Ödəniş', 'Məbləğ', 'Status'], list.map(s => '<tr class="row-click" data-action="sale-open" data-id="' + s.id + '"><td><b>#' + s.receiptNo + '</b></td><td>' + localtime(s.at) + '</td><td>' + esc(storeName(s.store)) + '</td><td class="small">' + esc(s.items.map(i => i.name + ' ×' + i.qty).join(', ')).slice(0, 120) + '</td><td>' + s.payments.map(p => METHOD[p.method]).join(' + ') + (s.customerName ? '<div class="small muted">' + esc(s.customerName) + '</div>' : '') + '</td><td><b>' + money(s.total) + '</b>' + (s.discount ? '<div class="small muted">endirim ' + money(s.discount) + '</div>' : '') + '</td><td>' + statusTag(s) + '</td></tr>'), salesQuery ? 'Heç nə tapılmadı' : 'Hələ satış yoxdur')
    + (salesCache.more ? '<div class="loadmore">' + btn('Daha çox yüklə', 'sales-more') + '</div>' : '') + '</div>';
}
actions.pos = () => go('pos');
inputs['sales-search'] = el => { salesQuery = el.value.trim(); clearTimeout(salesTimer); salesTimer = setTimeout(() => render(), 350); };
actions['sales-more'] = async () => { const more = await fetchSales(salesCache.sales.at(-1).at); salesCache = { sales: salesCache.sales.concat(more.sales), more: more.more }; $('#page').innerHTML = salesPage(); };
function saleModal(s) {
  lastSale = s;
  modal('Çek #' + s.receiptNo + ' ' + statusTag(s), '<div class="kv"><span>Tarix</span><b>' + localtime(s.at) + '</b><span>Mağaza</span><b>' + esc(storeName(s.store)) + '</b><span>Kassir</span><b>' + esc(s.cashier || '—') + '</b><span>Müştəri</span><b>' + esc(s.customerName || '—') + '</b><span>Ödəniş</span><b>' + s.payments.map(p => METHOD[p.method] + ' ' + money(p.amount)).join(' · ') + '</b></div>'
    + table(['Məhsul', 'Miqdar', 'Qiymət', 'Endirim', 'Cəmi', 'Qaytarılıb'], s.items.map(i => '<tr><td>' + esc(i.name) + '<div class="small muted">' + esc(i.sku) + '</div></td><td>' + i.qty + '</td><td>' + money(i.price) + '</td><td>' + (i.discount ? money(i.discount) : '—') + '</td><td>' + money(i.total) + '</td><td>' + (i.returnedQty || '—') + '</td></tr>'))
    + '<div class="cart-sums"><div><span>Məbləğ</span><span>' + money(s.subtotal) + '</span></div><div><span>Endirim</span><span>−' + money(s.discount) + '</span></div><div><b>Cəmi</b><b>' + money(s.total) + '</b></div>' + (s.returnedTotal ? '<div><span>Qaytarılıb</span><span>−' + money(s.returnedTotal) + '</span></div>' : '') + '</div>',
    btn('Çeki çap et', 'print-receipt') + (can('manage') && s.status !== 'returned' ? btn('Qaytarma', 'sale-return', 'danger', 'data-id="' + s.id + '"') : '') + btn('Bağla', 'close', 'primary'));
}
actions['sale-open'] = async el => { const r = await api('/api/sales/' + el.dataset.id); saleModal(r.sale); };
actions['sale-return'] = () => {
  const s = lastSale;
  modal('Qaytarma · Çek #' + s.receiptNo, '<form id="return-form">' + table(['Məhsul', 'Satılıb', 'Qaytarıla bilər', 'Qaytarılır'], s.items.map(i => { const left = i.qty - i.returnedQty; return '<tr><td>' + esc(i.name) + '</td><td>' + i.qty + '</td><td>' + left + '</td><td><input type="number" name="q_' + i.id + '" min="0" max="' + left + '" step="1" value="' + left + '" ' + (left ? '' : 'disabled') + ' style="width:80px"></td></tr>'; }))
    + '<div class="formgrid" style="margin-top:14px"><label>Pul necə qaytarılır<select name="refundMethod"><option value="cash">Nağd</option><option value="card">Karta</option>' + (s.customerId ? '<option value="credit" ' + (s.payments.some(p => p.method === 'credit') ? 'selected' : '') + '>Müştərinin borcundan çıx</option>' : '') + '</select></label>' + field('Səbəb / qeyd', 'note', '', 'text', 'maxlength="300"') + '</div><p class="small muted">Qaytarılan məhsullar avtomatik anbara geri yazılır. Endirimli satışda məbləğ proporsional hesablanır.</p></form>',
    btn('Geri', 'sale-back') + '<button class="btn danger-fill" type="submit" form="return-form">Qaytarmanı təsdiqlə</button>');
};
actions['sale-back'] = () => saleModal(lastSale);
submits['return-form'] = async d => {
  const items = lastSale.items.map(i => ({ saleItemId: i.id, qty: Number(d['q_' + i.id] || 0) })).filter(x => x.qty > 0);
  if (!items.length) return toast('Qaytarılacaq miqdar seçin');
  const r = await api('/api/sales/' + lastSale.id + '/return', { method: 'POST', body: { items, refundMethod: d.refundMethod, note: d.note } });
  patchProducts(r.stock);
  if (d.refundMethod === 'credit' && r.sale.customerId) { const c = S.customers.find(x => x.id === r.sale.customerId); if (c) c.balance = r2(c.balance - (r.sale.returnedTotal - lastSale.returnedTotal)); }
  saleModal(r.sale); if (S.view === 'sales') { salesCache.sales = salesCache.sales.map(x => x.id === r.sale.id ? r.sale : x); $('#page').innerHTML = salesPage(); }
  toast('Qaytarma qeydə alındı, məhsullar anbara qaytarıldı');
};

// ---------------- Customers ----------------
let custQuery = '';
views.customers = {
  render() {
    const list = S.customers.filter(c => !custQuery || (c.name + ' ' + c.phone).toLocaleLowerCase('az').includes(custQuery.toLocaleLowerCase('az')));
    const debtors = S.customers.filter(c => c.balance > 0);
    return head('Müştərilər və nisyə', 'Müştəri bazası, nisyə satışlar və borc ödənişləri.', btn('+ Yeni müştəri', 'customer-add', 'primary'))
      + '<div class="metrics three">' + metric('Ümumi müştəri borcu', money(sum(debtors, c => c.balance)), '₼', debtors.length + ' borclu müştəri') + metric('Müştərilər', S.customers.length, '☺', 'Bazada') + metric('Ən böyük borc', money(Math.max(0, ...debtors.map(c => c.balance))), '!', esc(debtors.sort((a, b) => b.balance - a.balance)[0]?.name || '—')) + '</div>'
      + '<div class="card table-card"><div class="table-tools"><input id="cust-search" class="search" placeholder="Ad və ya telefon…" value="' + esc(custQuery) + '"></div><div id="cust-list">' + custTable(list) + '</div></div>';
  },
};
function custTable(list) {
  return table(['Müştəri', 'Telefon', 'Qeyd', 'Borc', ''], list.map(c => '<tr><td><b>' + esc(c.name) + '</b></td><td>' + esc(c.phone) + '</td><td class="small">' + esc(c.note) + '</td><td>' + (c.balance > 0 ? '<span class="tag warn">' + money(c.balance) + '</span>' : '<span class="muted">—</span>') + '</td><td><div class="actions">' + btn('Ödəniş qəbul et', 'customer-pay', '', 'data-id="' + c.id + '"' + (c.balance > 0 ? '' : ' disabled')) + btn('Tarixçə', 'customer-ledger', '', 'data-id="' + c.id + '"') + (can('manage') ? btn('Düzəlt', 'customer-edit', '', 'data-id="' + c.id + '"') : '') + '</div></td></tr>'), 'Müştəri yoxdur');
}
inputs['cust-search'] = el => { custQuery = el.value; $('#cust-list').innerHTML = custTable(S.customers.filter(c => !custQuery || (c.name + ' ' + c.phone).toLocaleLowerCase('az').includes(custQuery.toLocaleLowerCase('az')))); };
function customerModal(id) {
  const c = S.customers.find(x => x.id === id) || { name: '', phone: '', note: '' };
  modal(id ? 'Müştərini düzəlt' : 'Yeni müştəri', '<form id="customer-form" class="formgrid" data-id="' + (id || '') + '">' + field('Ad / şirkət *', 'name', c.name, 'text', 'required maxlength="150"') + field('Telefon', 'phone', c.phone, 'tel') + '<div class="full">' + field('Qeyd', 'note', c.note) + '</div></form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="customer-form">Yadda saxla</button>');
}
actions['customer-add'] = () => customerModal();
actions['customer-edit'] = el => customerModal(el.dataset.id);
submits['customer-form'] = async (d, f) => {
  const id = f.dataset.id;
  const r = await api(id ? '/api/customers/' + id : '/api/customers', { method: id ? 'PUT' : 'POST', body: d });
  const i = S.customers.findIndex(c => c.id === r.customer.id);
  if (i >= 0) S.customers[i] = r.customer; else S.customers.push(r.customer);
  S.customers.sort((a, b) => a.name.localeCompare(b.name, 'az'));
  closeModal();
  if (S.view === 'pos') { S.customerId = r.customer.id; redrawCart(); } else render();
  toast('Müştəri yadda saxlandı');
};
actions['customer-pay'] = el => {
  const c = S.customers.find(x => x.id === el.dataset.id);
  modal('Borc ödənişi · ' + esc(c.name), '<p>Cari borc: <b>' + money(c.balance) + '</b></p><form id="customer-pay-form" class="formgrid" data-id="' + c.id + '">' + field('Məbləğ (AZN)', 'amount', c.balance, 'number', 'required min="0.01" step="0.01" max="' + c.balance + '"') + '<label>Üsul<select name="method"><option value="cash">Nağd</option><option value="card">Kart</option></select></label>' + (S.stores.length > 1 ? '<label>Mağaza<select name="store">' + storeOptions(selectedStore()) + '</select></label>' : '') + field('Qeyd', 'note') + '</form>', btn('Ləğv et', 'close') + '<button class="btn primary" type="submit" form="customer-pay-form">Ödənişi qəbul et</button>');
};
submits['customer-pay-form'] = async (d, f) => {
  const r = await api('/api/customers/' + f.dataset.id + '/payments', { method: 'POST', body: d });
  S.customers.find(c => c.id === f.dataset.id).balance = r.balance;
  closeModal(); render(); toast('Ödəniş qəbul edildi');
};
actions['customer-ledger'] = async el => {
  const r = await api('/api/customers/' + el.dataset.id + '/ledger');
  const type = { sale: 'Nisyə satış', payment: 'Ödəniş', return: 'Qaytarma' };
  modal('Müştəri hesabı · ' + esc(r.customer.name), '<p>Cari borc: <b>' + money(r.customer.balance) + '</b>' + (r.customer.phone ? ' · ' + esc(r.customer.phone) : '') + '</p>' + table(['Tarix', 'Əməliyyat', 'Məbləğ', 'Mağaza', 'Qeyd'], r.ledger.map(l => '<tr><td>' + localtime(l.at) + '</td><td>' + type[l.type] + (l.method ? ' · ' + (METHOD[l.method] || l.method) : '') + '</td><td class="num">' + (l.amount > 0 ? '+' : '') + money(l.amount) + '</td><td>' + esc(l.store || '—') + '</td><td>' + esc(l.note) + '</td></tr>'), 'Hələ əməliyyat yoxdur'), btn('Bağla', 'close'));
};
