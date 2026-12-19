-- 이전 연차대장(2022~2025) 과거 기록 전용 표. 잔여 계산(loadLedger)에는 쓰지 않는다. additive.
create table if not exists public.leave_legacy_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  person_name text not null,
  year int not null,
  hire_date date,
  dept text,
  position text,
  carry_in numeric,
  grant_days numeric,
  extra_days numeric,
  company_holiday numeric,
  refresh numeric,
  monthly numeric[] not null default '{}',
  remaining numeric,
  memo text,
  source_file text,
  source_sheet text,
  created_at timestamptz not null default now(),
  unique (person_name, year)
);
create table if not exists public.leave_legacy_refresh (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  person_name text not null,
  year int not null,
  project text,
  work_note text,
  work_on date,
  hours numeric,
  refresh_days numeric,
  valid_from date,
  valid_to date,
  place text,
  memo text,
  source_file text,
  source_sheet text,
  created_at timestamptz not null default now()
);
create index if not exists leave_legacy_usage_user_idx on public.leave_legacy_usage (user_id, year);
create index if not exists leave_legacy_refresh_user_idx on public.leave_legacy_refresh (user_id, year);
alter table public.leave_legacy_usage enable row level security;
alter table public.leave_legacy_refresh enable row level security;