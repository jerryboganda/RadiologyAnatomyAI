-- Practice exams. The questions with their right answers stay on the server until the exam is over.
create table exams (
  id uuid primary key,
  user_id uuid not null references users on delete cascade,
  mode text not null,
  -- which case or picture each question is about, and at which version
  items jsonb not null,
  given jsonb not null,
  started_at timestamptz not null default now(),
  ends_at timestamptz,
  ended_at timestamptz,
  result jsonb,
  -- the daily one exists once a day
  day date,
  -- class and task, when a teacher set it
  task text
);
create unique index exams_daily on exams (user_id, day) where day is not null;
create index exams_user on exams (user_id, started_at desc);
-- pictures that anatomy questions use, open to everybody without a case
alter table media add column spot boolean not null default false;
