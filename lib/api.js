import { json, fail, sameOrigin, HttpError } from './http.js';
import { context } from './auth.js';
import { hasDb } from './db.js';
import authRoutes from './routes/auth.js';
import coreRoutes from './routes/core.js';
import salesRoutes from './routes/sales.js';
import stockRoutes from './routes/stock.js';
import reportRoutes from './routes/report.js';

// Each route: [method, '/api/path/:param', handler, { public?: true }]
const routes = [...authRoutes, ...coreRoutes, ...salesRoutes, ...stockRoutes, ...reportRoutes,
  ['GET', '/api/health', async () => json({ ok: true, db: hasDb() }), { public: true }],
].map(([method, path, handler, opts = {}]) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  return { method, re, keys, handler, opts };
});

export async function handle(request) {
  const url = new URL(request.url);
  try {
    const candidates = routes.filter(r => r.re.test(url.pathname));
    if (!candidates.length) fail(404, 'Tapılmadı');
    const route = candidates.find(r => r.method === request.method);
    if (!route) fail(405, 'Metod dəstəklənmir');
    if (request.method !== 'GET' && !sameOrigin(request)) fail(403, 'İcazəsiz sorğu');
    const m = url.pathname.match(route.re);
    const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    let ctx = null;
    if (!route.opts.public) {
      ctx = await context(request);
      if (!ctx) fail(401, 'Giriş tələb olunur');
    }
    return await route.handler({ request, url, params, ctx, query: url.searchParams });
  } catch (err) {
    if (err instanceof HttpError || err.expose) return json({ error: err.message }, err.status || 400);
    if (err.code === '23505') return json({ error: 'Bu qeyd artıq mövcuddur' }, 409);
    if (err.code === '23514') return json({ error: 'Məlumat yoxlamadan keçmədi' }, 400);
    console.error('Javork API error', url.pathname, err);
    return json({ error: 'Server xətası' }, 500);
  }
}
