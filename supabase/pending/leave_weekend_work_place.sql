-- 이전 근무 기록은 장소를 알 수 없으므로 빈 칸으로 유지한다.
alter table public.leave_weekend_work
  add column if not exists work_place text;
