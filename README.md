# Javork — POS və anbar idarəetməsi

Vercel (Node.js funksiyası) + Postgres (Neon və ya Supabase).

## Struktur
- `api/index.js` — bütün `/api/*` sorğuları üçün tək Vercel funksiyası
- `lib/` — verilənlər bazası, sxem (ilk sorğuda avtomatik yaranır), autentifikasiya, marşrutlar
- `public/` — landing, giriş/qeydiyyat, tətbiq (`/app`, `/demo`)
- `test/api.test.mjs` — API testləri (izolyasiya, paralel satış, qaytarma, nisyə, rollar…)

## Lokal işə salma
```bash
npm install
DATABASE_URL=postgres://user:pass@localhost:5432/javork npm run dev   # http://localhost:4173
DATABASE_URL=... npm test
```

## Deploy
Vercel-də repo-nu idxal edin (Framework: Other), Storage → Neon Postgres qoşun.
`DATABASE_URL` (və ya `POSTGRES_URL`) avtomatik oxunur. Başqa dəyişən lazım deyil.

## Rollar
- **Sahib** — hər şey, komanda və parametrlər
- **Menecer** — məhsul, mədaxil, qaytarma, xərc, hesabat
- **Kassir** — kassa, satış tarixçəsi, müştərilər; yalnız təyin olunmuş mağazalar

Javork çeki fiskal sənəd deyil; NKA inteqrasiyası ayrıca provayder tələb edir.
