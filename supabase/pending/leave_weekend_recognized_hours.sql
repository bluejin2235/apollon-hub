alter table public.leave_weekend_work
  add column if not exists recognized_hours numeric(4,2)
  check (recognized_hours between 0 and 24);

comment on column public.leave_weekend_work.recognized_hours is
  '대표이사가 휴일근무 보고 승인 시 인정한 근무 시간. 기존 승인 건의 빈 값은 보고 시간(hours)을 사용한다.';
