-- 이전 연차대장: 플로우 캘린더에서 읽은 날짜별 휴가 기록(과거 기록 전용, 잔여 계산에는 쓰지 않음). additive.
create table if not exists public.leave_legacy_daily (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  person_name text not null,
  kind text not null,
  title text,
  start_on date not null,
  end_on date not null,
  days numeric not null default 0,
  holiday_days numeric,
  flow_ids text,
  raw text,
  src_line int,
  needs_check boolean not null default false,
  check_note text,
  source text not null default 'flow',
  created_at timestamptz not null default now()
);
create unique index if not exists leave_legacy_daily_uq on public.leave_legacy_daily (src_line, person_name);
create index if not exists leave_legacy_daily_user_idx on public.leave_legacy_daily (user_id, start_on);
alter table public.leave_legacy_daily enable row level security;