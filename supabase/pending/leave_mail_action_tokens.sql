-- 31 인사팀 적용용. 서명이나 메일 본문은 저장하지 않는다.
create table if not exists public.leave_mail_action_tokens (
  nonce uuid primary key,
  approver_id uuid not null,
  target_id uuid not null,
  action_kind text not null,
  used_at timestamptz not null default now()
);
alter table public.leave_mail_action_tokens enable row level security;
revoke all on public.leave_mail_action_tokens from public, anon, authenticated;
grant select, insert on public.leave_mail_action_tokens to service_role;
