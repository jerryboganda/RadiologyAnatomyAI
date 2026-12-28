-- Who stands behind an item, drafts that cannot write over each other, and lessons in the queue.

-- Set by an administrator. Only somebody with this mark makes an item read "checked by a radiologist".
alter table users add column radiologist boolean not null default false;

alter table reviews drop constraint reviews_kind_check;
alter table reviews add constraint reviews_kind_check check (kind in ('plate', 'labels', 'text', 'lesson'));
-- Goes up with every saved draft, so a page that is out of date can be told apart.
alter table reviews add column ver bigint not null default 0;
alter table reviews add column saved_by uuid references users on delete set null;
alter table reviews add column saved_at timestamptz;

-- Work that was replaced, or set aside because somebody else had saved first. Nothing a reviewer wrote is thrown away.
create table review_versions (
  n bigint generated always as identity primary key,
  review_id text not null references reviews on delete cascade,
  ver bigint not null,
  user_id uuid references users on delete set null,
  at timestamptz not null default now(),
  aside boolean not null,
  work jsonb not null
);
create index review_versions_review on review_versions (review_id, n);

-- A signature belongs to a person. When the account goes, or loses its mark, the item is unchecked again.
create table signed (
  item text primary key references reviews on delete cascade,
  user_id uuid not null references users on delete cascade,
  at timestamptz not null default now()
);
