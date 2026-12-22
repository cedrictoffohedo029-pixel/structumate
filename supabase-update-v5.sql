-- StructuMate – mise à jour v5 : offre détaillée (délai et périmètre du devis)
-- À exécuter une fois dans Supabase > SQL Editor > New query > Run (projets Testnet ET Mainnet).
alter table public.requests add column if not exists quote_days integer check (quote_days is null or (quote_days between 1 and 365));
alter table public.requests add column if not exists quote_scope text check (quote_scope is null or char_length(quote_scope) <= 2000);
