-- 건강검진 반차 (블루진 2026-12-28): leave_requests.leave_type 에 health_am · health_pm 을 허용한다.
-- 아직 적용하지 않은 안. 적용 전에는 건강검진 반차 저장이 23514 로 막히고, 화면에는
-- 「건강검진 반차 저장에 필요한 데이터베이스 변경이 아직 적용되지 않았습니다.」가 나온다.
-- 기존 값은 그대로 두고 두 값만 더하므로 기존 기록 · 기존 화면에는 영향이 없다. 코드 배포보다 먼저 적용해도 된다.

begin;

alter table public.leave_requests drop constraint leave_requests_leave_type_check;
alter table public.leave_requests add constraint leave_requests_leave_type_check
  check (leave_type = any (array[
    'annual'::text, 'half_am'::text, 'half_pm'::text, 'birthday_half'::text, 'congrats'::text,
    'sick_work'::text, 'sick_other'::text, 'menstrual'::text,
    'health_am'::text, 'health_pm'::text
  ]));

-- 반일 · 하루만, 사유(개인 건강정보)는 저장하지 않는다 — 코드가 지키는 규칙을 DB 에서도 한 번 더 막는다.
alter table public.leave_requests add constraint leave_requests_health_check_half
  check (leave_type not in ('health_am', 'health_pm')
    or (start_on = end_on and days = 0.5 and reason is null and annual_days is null));

commit;

-- 되돌리기 (건강검진 반차 기록이 하나도 없을 때만 가능):
-- alter table public.leave_requests drop constraint leave_requests_health_check_half;
-- alter table public.leave_requests drop constraint leave_requests_leave_type_check;
-- alter table public.leave_requests add constraint leave_requests_leave_type_check
--   check (leave_type = any (array['annual'::text, 'half_am'::text, 'half_pm'::text, 'birthday_half'::text,
--     'congrats'::text, 'sick_work'::text, 'sick_other'::text, 'menstrual'::text]));
