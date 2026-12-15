-- 기존 표에 독립적인 사용 시작일과 이관 자료의 인정 시간을 저장할 경우에만 필요하다.
alter table public.leave_weekend_work add column if not exists valid_from date;
alter table public.leave_legacy_refresh add column if not exists recognized_hours numeric(4,2)
  check (recognized_hours between 0 and 24);
