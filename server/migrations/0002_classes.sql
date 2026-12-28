-- Classes, who is in them, what was set and how it went. Nothing is erased at once: `gone_at` lets a teacher undo, and the hourly sweep clears it a day later.
create table classes (
  id text primary key,
  owner uuid not null references users on delete cascade,
  name text not null,
  term text not null,
  code text not null unique,
  created_at timestamptz not null default now(),
  gone_at timestamptz
);
create index classes_owner on classes (owner);

-- Invited by address first (no user yet), claimed by the person when they join.
create table members (
  class_id text not null references classes on delete cascade,
  id text not null,
  n bigint generated always as identity,
  user_id uuid references users on delete cascade,
  name text not null,
  email text not null,
  gone_at timestamptz,
  -- the student left by choice, so only they can come back
  quit boolean not null default false,
  primary key (class_id, id)
);
create unique index members_invited on members (class_id, lower(email)) where user_id is null and gone_at is null;
create unique index members_joined on members (class_id, user_id) where gone_at is null;
create index members_user on members (user_id);
create index members_email on members (lower(email)) where user_id is null;

create table tasks (
  class_id text not null references classes on delete cascade,
  id text not null,
  n bigint generated always as identity,
  title text not null,
  mode text not null,
  regions jsonb not null,
  count integer not null,
  due date not null,
  status text not null check (status in ('draft', 'open', 'closed')),
  ref text,
  gone_at timestamptz,
  primary key (class_id, id)
);

create table results (
  class_id text not null,
  task_id text not null,
  member_id text not null,
  score integer not null check (score between 0 and 100),
  at timestamptz not null default now(),
  items jsonb not null,
  primary key (class_id, task_id, member_id),
  foreign key (class_id, task_id) references tasks on delete cascade,
  foreign key (class_id, member_id) references members on delete cascade
);

create table notices (
  id uuid primary key,
  user_id uuid not null references users on delete cascade,
  at timestamptz not null default now(),
  title text not null,
  body text not null,
  href text not null,
  read boolean not null default false
);
create index notices_user on notices (user_id, at desc);
