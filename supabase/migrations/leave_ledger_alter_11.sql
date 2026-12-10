-- 메일 중복 발송 방지: 발송 키를 한 번만 잡을 수 있게 한다 (코덱스 검수 10). additive.
create table if not exists public.leave_mail_log (
  key text primary key,
  created_at timestamptz not null default now()
);
alter table public.leave_mail_log enable row level security;