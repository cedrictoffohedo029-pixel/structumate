-- StructuMate v2 – à coller une seule fois dans Supabase > SQL Editor > Run

create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  user_uid text not null,
  username text not null,
  service text not null,
  title text not null,
  description text not null,
  location text,
  status text not null default 'new'
    check (status in ('new','quoted','deposit_paid','milestone_due','milestone_paid','delivered','completed','cancelled')),
  quote_amount numeric(20,7),
  quote_note text,
  deposit_pct int not null default 30 check (deposit_pct between 10 and 100),
  milestone_pct int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists requests_user_idx on public.requests (user_uid);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  kind text not null check (kind in ('client','deliverable')),
  path text not null unique,
  name text not null,
  size bigint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists files_request_idx on public.files (request_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  user_uid text not null,
  kind text not null check (kind in ('deposit','milestone','balance')),
  pi_payment_id text not null unique,
  amount numeric(20,7) not null,
  txid text,
  status text not null check (status in ('approved','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_request_idx on public.payments (request_id);

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  user_uid text not null,
  username text not null,
  organization text,
  project text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.requests(id) on delete cascade,
  user_uid text not null,
  username text not null,
  rating int not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

-- Sécurité : seules les fonctions serveur de StructuMate (clé secrète) accèdent aux données.
alter table public.requests enable row level security;
alter table public.files    enable row level security;
alter table public.payments enable row level security;
alter table public.partners enable row level security;
alter table public.reviews  enable row level security;

revoke all on public.requests, public.files, public.payments, public.partners, public.reviews from anon, authenticated;
grant all on public.requests, public.files, public.payments, public.partners, public.reviews to service_role;

-- Espace de stockage privé pour les fichiers (25 Mo max par fichier)
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 26214400)
on conflict (id) do nothing;
