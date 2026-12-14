-- 미적용 — 승인 뒤 적용
alter table public.leave_weekend_work
  add column if not exists report_first_approved_at timestamptz;
