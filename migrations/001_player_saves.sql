create table if not exists players (
  id text primary key,
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token text primary key,
  player_id text not null references players (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists saves (
  player_id text primary key references players (id) on delete cascade,
  payload text not null,
  updated_at timestamptz not null default now()
);
