-- What went wrong, counted by the minute, so that somebody can look before people complain. No names, no addresses, nothing a person wrote.
create table faults (
  at timestamptz not null default date_trunc('minute', now()),
  kind text not null check (kind in ('server', 'page')),
  place text not null,
  said text not null,
  n int not null default 1,
  primary key (at, kind, place, said)
);
