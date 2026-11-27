# StructuMate

Construction calculators and civil engineering services paid in Pi.

- Static front-end (HTML/CSS/JS, no build step), French / English
- `api/rpc.js`: single Vercel function – quote requests, Pi payments (approve / complete / incomplete, all checked server-side), files in Supabase Storage, partnerships, reviews, engineer area
- `api/me.js`: Pi access token check
- `supabase-setup.sql`: tables + private storage bucket (run once in Supabase SQL Editor)
- Pi SDK 2.0, sandbox mode with `?sandbox=1`

Environment variables (Vercel): `PI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `ADMIN_USERNAME`.
