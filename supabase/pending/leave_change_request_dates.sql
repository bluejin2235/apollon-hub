-- 미적용 — 승인 뒤 적용
alter table public.leave_change_requests
  add column if not exists request_kind text,
  add column if not exists new_start_on date,
  add column if not exists new_end_on date,
  add column if not exists new_half text;
