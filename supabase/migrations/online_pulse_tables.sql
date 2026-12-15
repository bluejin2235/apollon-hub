-- 측2 「온라인 반응」(online-pulse) 저장소.
-- 실행: Supabase SQL Editor (허브 프로젝트 ejcxaoyhpgvozmrzrbhd). 홈페이지 프로젝트(qvkpycyhgzqyujzjozyp)에는 실행하지 말 것.
-- 접근: 허브 서버 API(service role)만. 브라우저에서 직접 읽기·쓰기 불가 (RLS 켜고 정책 없음).

create table if not exists public.online_pulse_snapshots (
  id text primary key,               -- 'projects' | 'project:<프로젝트id>' | 'outbox:<key>'
  kind text not null check (kind in ('projects', 'project', 'outbox')),
  payload jsonb not null,
  generated_at timestamptz,          -- JSON 안의 generatedAt
  uploaded_at timestamptz not null default now()
);

create table if not exists public.online_pulse_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('create_project', 'change_end')),
  project_id text not null,
  payload jsonb not null,            -- create_project: 설정 JSON(hub-json-format 3절) · change_end: { collectEnd }
  status text not null default 'pending' check (status in ('pending', 'applied', 'failed')),
  error text,
  requested_by uuid,
  requested_by_name text,
  requested_at timestamptz not null default now(),
  applied_at timestamptz
);

create index if not exists online_pulse_requests_status_idx on public.online_pulse_requests (status, requested_at);

-- 같은 프로젝트의 만들기 요청은 대기 중에 하나만
create unique index if not exists online_pulse_requests_one_pending_create on public.online_pulse_requests (project_id) where kind = 'create_project' and status = 'pending';

create table if not exists public.online_pulse_outbox_log (
  key text primary key,              -- outbox JSON 의 key (중복 발송 방지)
  project_id text,
  kind text,
  to_masked text,
  subject text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.online_pulse_snapshots enable row level security;
alter table public.online_pulse_requests enable row level security;
alter table public.online_pulse_outbox_log enable row level security;
-- 정책을 만들지 않는다 = anon·authenticated 는 접근 불가, service role 만 접근.
