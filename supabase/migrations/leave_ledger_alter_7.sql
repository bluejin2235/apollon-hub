-- 지난 휴가 수정 요청 (12-10 블루진: 지난 날짜는 본인이 못 고치고 「대표에게 요청」 → 대표가 처리).
-- 요청 한 건 = 지난 휴가 한 건에 대한 요청. 처리되기 전(open)에는 같은 휴가에 두 번 만들지 않는다.
create table if not exists public.leave_change_requests (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.leave_requests (id) on delete cascade,
  user_id uuid not null,
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create unique index if not exists leave_change_requests_open_uq on public.leave_change_requests (request_id) where status = 'open';
create index if not exists leave_change_requests_user_idx on public.leave_change_requests (user_id);
-- 허브의 다른 연차대장 표와 같이: 행 보안은 켜고 정책은 두지 않는다 (서버 API 가 서비스 키로만 읽고 쓴다)
alter table public.leave_change_requests enable row level security;
