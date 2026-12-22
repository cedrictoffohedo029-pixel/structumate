-- StructuMate – mise à jour v4 : projets de chantier (calculs enregistrés)
-- À exécuter une fois dans Supabase > SQL Editor > New query > Run (projets Testnet ET Mainnet).

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_uid text not null,
  username text not null,
  name text not null check (char_length(name) between 1 and 120),
  location text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_user_idx on public.projects (user_uid, updated_at desc);

create table if not exists public.project_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_uid text not null,
  kind text not null,
  label text not null,
  inputs jsonb not null default '{}'::jsonb,
  summary jsonb not null default '[]'::jsonb,
  qty jsonb not null default '{}'::jsonb,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists project_items_project_idx on public.project_items (project_id, updated_at desc);
create index if not exists project_items_user_idx on public.project_items (user_uid);

-- Lien demande d'étude ↔ projet et estimation d'origine
alter table public.requests add column if not exists project_id uuid references public.projects (id) on delete set null;
alter table public.requests add column if not exists estimate jsonb;

-- Accès uniquement par le serveur (clé secrète) : RLS activé, aucune politique publique
alter table public.projects enable row level security;
alter table public.project_items enable row level security;
