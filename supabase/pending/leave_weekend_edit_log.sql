-- 대표의 휴일근무 대장 수정 이력. 서버 전용이며 원본 삭제 뒤에도 남긴다.
create table if not exists public.leave_weekend_edit_log (
  id uuid primary key default gen_random_uuid(),
  edited_at timestamptz not null default now(),
  actor_id uuid not null,
  source_table text not null,
  record_id uuid not null,
  employee_id uuid,
  changes jsonb not null
);
alter table public.leave_weekend_edit_log enable row level security;
-- 서버 역할에 삽입 권한이 없는 환경에서만 별도로 부여한다.
-- grant insert on public.leave_weekend_edit_log to service_role;
