-- 2026-12-14 31 인사팀이 운영 DB에 적용함(블루진 「적용해」), 다시 적용 금지
alter table public.leave_weekend_work
  add column if not exists report_first_approved_at timestamptz;
