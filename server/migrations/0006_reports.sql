-- Mistakes people find, and questions they have. Reviewers and administrators answer them inside Strata.
create table reports (
  id uuid primary key,
  user_id uuid references users on delete set null,
  mail text not null default '',
  about text not null,
  title text not null,
  href text not null,
  said text not null,
  at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references users on delete set null,
  answer text not null default ''
);
create index reports_open on reports (at desc) where done_at is null;
