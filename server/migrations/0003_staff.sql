-- What reviewers check and publish, which scans are hidden, and the log of what staff did.
alter table users add column plan text not null default 'Free' check (plan in ('Free', 'Pro', 'Campus'));

-- One row for each plate, text or scan outline somebody has worked on. Everything else still waits as it was made.
create table reviews (
  id text primary key,
  kind text not null check (kind in ('plate', 'labels', 'text')),
  ref text not null,
  label integer,
  title text not null,
  region text not null,
  status text not null default 'waiting' check (status in ('waiting', 'changes', 'approved', 'published')),
  prev text not null default 'waiting',
  at timestamptz not null default now(),
  -- what the reviewer is working on, and what learners get
  work jsonb not null default '{}',
  live jsonb
);
create table review_notes (
  n bigint generated always as identity primary key,
  review_id text not null references reviews on delete cascade,
  user_id uuid references users on delete set null,
  at timestamptz not null default now(),
  -- a comment, or a step in the history
  said boolean not null,
  text text not null,
  vox jsonb,
  place text
);
create index review_notes_review on review_notes (review_id, n);

create table hidden (scan text primary key);
-- Goes up whenever learners should see something different.
create table site (one boolean primary key default true check (one), content bigint not null default 1);
insert into site default values;

-- People are kept by id, so a deleted account leaves no name behind.
create table audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references users on delete set null,
  action text not null,
  target text not null default '',
  person uuid references users on delete set null
);
