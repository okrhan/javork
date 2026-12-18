import { q, one } from '../db.js';
import { json, str, uuid } from '../http.js';
import { requireStore } from '../auth.js';

async function report({ ctx, query }) {
  const days = Math.min(365, Math.max(1, Math.round(Number(query.get('days')) || 30)));
  const storeParam = query.get('store');
  const group = str(query.get('group'), 120);
  const maker = str(query.get('maker'), 120);
  let stores = ctx.stores;
  if (storeParam && storeParam !== 'all') { requireStore(ctx, uuid(storeParam, 'Mağaza')); stores = stores.filter(s => s.id === storeParam); }
  if (group && group !== 'all') stores = stores.filter(s => s.brand === group);
  const ids = stores.map(s => s.id);
  const tz = ctx.org.tz || 'Asia/Baku';
  const mk = maker === 'all' ? '' : maker;
  const low = ctx.org.low_stock_default;

  const b = await one(`SELECT ((date_trunc('day', now() AT TIME ZONE $1) - (($2::int - 1) || ' days')::interval) AT TIME ZONE $1) AS start,
    ((now() AT TIME ZONE $1)::date - ($2::int - 1))::text AS first_day, (now() AT TIME ZONE $1)::date::text AS today`, [tz, days]);

  const lines = `WITH lines AS (
    SELECT s.at, s.store_id, si.brand, si.total AS amt, si.qty * si.cost AS cst, s.id AS sale_id
    FROM sales s JOIN sale_items si ON si.sale_id = s.id
    WHERE s.org_id = $1 AND s.store_id = ANY($2) AND s.at >= $3 AND ($4 = '' OR si.brand = $4)
    UNION ALL
    SELECT r.at, r.store_id, ri.brand, -ri.amount, -ri.cost, NULL
    FROM returns r JOIN return_items ri ON ri.return_id = r.id
    WHERE r.org_id = $1 AND r.store_id = ANY($2) AND r.at >= $3 AND ($4 = '' OR ri.brand = $4))`;
  const p = [ctx.org.id, ids, b.start, mk];

  const [daily, byStore, byBrand, exp, inv, invStore, invBrand, lowList, makers, pays, recv] = await Promise.all([
    q(`${lines} SELECT ((at AT TIME ZONE $5)::date)::text AS d, SUM(amt) AS rev, SUM(cst) AS cost FROM lines GROUP BY 1`, [...p, tz]),
    q(`${lines} SELECT store_id, SUM(amt) AS rev, SUM(cst) AS cost, COUNT(DISTINCT sale_id) AS n FROM lines GROUP BY 1`, p),
    q(`${lines} SELECT COALESCE(NULLIF(brand,''),'Brendsiz') AS brand, SUM(amt) AS rev, SUM(cst) AS cost FROM lines GROUP BY 1`, p),
    one(`SELECT COALESCE(SUM(amount),0) AS t FROM expenses WHERE org_id=$1 AND store_id = ANY($2) AND at >= $3`, [ctx.org.id, ids, b.start]),
    one(`SELECT COUNT(*) AS n, COALESCE(SUM(stock),0) AS units, COALESCE(SUM(stock*cost),0) AS value,
      COUNT(*) FILTER (WHERE stock <= COALESCE(min_stock,$4)) AS low FROM products WHERE org_id=$1 AND store_id = ANY($2) AND NOT archived AND ($3='' OR brand=$3)`, [ctx.org.id, ids, mk, low]),
    q(`SELECT store_id, COALESCE(SUM(stock),0) AS units, COALESCE(SUM(stock*cost),0) AS value, COUNT(*) FILTER (WHERE stock <= COALESCE(min_stock,$4)) AS low
      FROM products WHERE org_id=$1 AND store_id = ANY($2) AND NOT archived AND ($3='' OR brand=$3) GROUP BY 1`, [ctx.org.id, ids, mk, low]),
    q(`SELECT COALESCE(NULLIF(brand,''),'Brendsiz') AS brand, COALESCE(SUM(stock),0) AS units FROM products WHERE org_id=$1 AND store_id = ANY($2) AND NOT archived AND ($3='' OR brand=$3) GROUP BY 1`, [ctx.org.id, ids, mk]),
    q(`SELECT id, store_id AS store, name, sku, stock, COALESCE(min_stock,$4) AS min FROM products WHERE org_id=$1 AND store_id = ANY($2) AND NOT archived AND ($3='' OR brand=$3)
      AND stock <= COALESCE(min_stock,$4) ORDER BY stock, name LIMIT 100`, [ctx.org.id, ids, mk, low]),
    q(`SELECT DISTINCT brand FROM products WHERE org_id=$1 AND store_id = ANY($2) AND NOT archived AND brand <> '' ORDER BY 1`, [ctx.org.id, ctx.allowedIds]),
    q(`SELECT sp.method, SUM(sp.amount) AS amount FROM sale_payments sp JOIN sales s ON s.id=sp.sale_id
      WHERE s.org_id=$1 AND s.store_id = ANY($2) AND s.at >= $3 GROUP BY 1`, [ctx.org.id, ids, b.start]),
    ctx.role === 'cashier' ? { t: null } : one('SELECT COALESCE(SUM(amount),0) AS t FROM customer_ledger WHERE org_id=$1', [ctx.org.id]),
  ]);

  // Fill daily series
  const map = new Map(daily.map(r => [r.d, r]));
  const series = [];
  for (let d = new Date(b.first_day + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= b.today; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = d.toISOString().slice(0, 10), r = map.get(k);
    series.push({ d: k, rev: r ? r.rev : 0, profit: r ? r.rev - r.cost : 0 });
  }
  const rev = series.reduce((s, x) => s + x.rev, 0);
  const cost = daily.reduce((s, r) => s + Number(r.cost), 0);
  const brandStock = new Map(invBrand.map(r => [r.brand, r.units]));
  const brands = [...new Set([...byBrand.map(r => r.brand), ...invBrand.map(r => r.brand)])].sort().map(brand => {
    const r = byBrand.find(x => x.brand === brand);
    return { brand, rev: r?.rev || 0, profit: r ? r.rev - r.cost : 0, units: brandStock.get(brand) || 0 };
  });
  return json({
    days, today: b.today, series,
    totals: { rev, cost, profit: rev - cost, expenses: exp.t, net: rev - cost - exp.t, receivables: recv.t },
    payments: Object.fromEntries(pays.map(r => [r.method, r.amount])),
    inventory: { products: inv.n, units: inv.units, value: inv.value, low: inv.low },
    stores: stores.map(s => {
      const r = byStore.find(x => x.store_id === s.id), i = invStore.find(x => x.store_id === s.id);
      return { ...s, rev: r?.rev || 0, profit: r ? r.rev - r.cost : 0, sales: r?.n || 0, units: i?.units || 0, value: i?.value || 0, low: i?.low || 0 };
    }),
    brands, lowList, makers: makers.map(r => r.brand),
  });
}

export default [['GET', '/api/report', report]];
