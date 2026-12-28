-- Accounts and each learner's own records.
create table users (
  id uuid primary key,
  email text not null,
  name text not null,
  pass_hash text not null,
  role text not null default 'learner' check (role in ('learner', 'reviewer', 'educator', 'admin')),
  status text not null default 'active' check (status in ('active', 'invited', 'suspended')),
  onboarded boolean not null default false,
  stage text not null default '',
  goal text not null default '',
  avatar text not null default 'var(--c2)',
  study jsonb not null,
  prefs jsonb not null,
  rev bigint not null default 1,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create unique index users_email on users (lower(email));

-- Only the hash of a sign-in token is kept, so a copied table cannot be used to sign in.
create table logins (
  token_hash bytea primary key,
  user_id uuid not null references users on delete cascade,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index logins_user on logins (user_id);

create table resets (
  token_hash bytea primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);
create index resets_user on resets (user_id);

-- Cards, results, notes and so on. The body is checked against a strict shape before it is stored.
create table records (
  user_id uuid not null references users on delete cascade,
  kind text not null,
  id text not null,
  body jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);

-- A request sent twice (a retry after a lost answer) is applied once.
create table applied (
  user_id uuid not null references users on delete cascade,
  key uuid not null,
  at timestamptz not null default now(),
  primary key (user_id, key)
);

create table throttle (key text primary key, n integer not null, ends timestamptz not null);

-- Messages waiting for an email service. Nothing is sent until one is connected.
create table outbox (
  id bigint generated always as identity primary key,
  to_addr text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
