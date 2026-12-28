-- Radiology cases: written and changed without a new version of the app, marked by the server, with their pictures.

create table media (
  id text primary key,
  owner uuid references users on delete set null,
  name text not null,
  state text not null default 'filling' check (state in ('filling', 'waiting', 'working', 'ready', 'failed')),
  why text not null default '',
  -- ships with the app, so its files are in the app's own folder
  pack boolean not null default false,
  -- who may fetch it besides staff: nobody, people on a paid plan, or everybody. Follows from the published cases that show it.
  open text not null default 'no' check (open in ('no', 'pro', 'all')),
  -- what the reviewer asked for before the picture is prepared: crop and turn
  edit jsonb not null default '{}',
  -- size, spacing, number of pictures and starting window, written by the job that prepares it
  meta jsonb not null default '{}',
  -- author, address and licence. Without them a case cannot be published.
  source jsonb not null default '{}',
  bytes bigint not null default 0,
  files int not null default 0,
  at timestamptz not null default now()
);
create index media_state on media (state, at) where state in ('waiting', 'working');

create table cases (
  id text primary key,
  seq bigint generated always as identity,
  status text not null default 'draft' check (status in ('draft', 'review', 'published', 'archived')),
  -- the working copy. Learners never get this one.
  doc jsonb not null,
  ver bigint not null default 1,
  saved_by uuid references users on delete set null,
  saved_at timestamptz not null default now(),
  -- the version learners get, from case_docs
  live int,
  -- a radiologist's signature on the live version. It goes when the account goes or loses its mark.
  signed_by uuid references users on delete set null,
  signed_at timestamptz,
  -- an AI's check of the live version: its name, the day and the sources it opened
  ai jsonb,
  -- fingerprint of the file this case came from, when it shipped with the app
  origin text,
  at timestamptz not null default now()
);

-- What learners were given, version by version. A case that changes does not change under somebody who is in the middle of it. Version 0 is a reviewer's own look at the working copy.
create table case_docs (
  case_id text not null references cases on delete cascade,
  n int not null,
  doc jsonb not null,
  by uuid references users on delete set null,
  at timestamptz not null default now(),
  primary key (case_id, n)
);

-- Work that was replaced, or set aside because somebody else had saved first. Nothing is thrown away.
create table case_versions (
  n bigint generated always as identity primary key,
  case_id text not null references cases on delete cascade,
  ver bigint not null,
  user_id uuid references users on delete set null,
  at timestamptz not null default now(),
  aside boolean not null,
  doc jsonb not null
);
create index case_versions_case on case_versions (case_id, n);

create table case_notes (
  n bigint generated always as identity primary key,
  case_id text not null references cases on delete cascade,
  user_id uuid references users on delete set null,
  at timestamptz not null default now(),
  said boolean not null,
  text text not null
);
create index case_notes_case on case_notes (case_id, n);

-- One go at a case. A visitor has no account, so for them the random id is the key.
create table attempts (
  id uuid primary key default gen_random_uuid(),
  case_id text not null,
  n int not null,
  user_id uuid references users on delete cascade,
  stage text not null default 'look' check (stage in ('look', 'think', 'done')),
  tries int not null default 0,
  found boolean not null default false,
  marks jsonb not null default '[]',
  answer jsonb,
  score jsonb,
  -- only a case somebody checked counts towards a score
  counts boolean not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (case_id, n) references case_docs on delete cascade
);
create index attempts_user on attempts (user_id, case_id, started_at);
create index attempts_case on attempts (case_id, n);
create index attempts_guest on attempts (started_at) where user_id is null;

-- Results are written by the server that marked them, so what a browser sent earlier is only kept as it was.
