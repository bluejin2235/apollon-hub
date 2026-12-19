-- 생일 반차 예외 승인 (순서도 3-1): 대표 승인 전 상태를 휴가 신청에 둔다. 더하기만 한다.
alter table public.leave_requests drop constraint if exists leave_requests_status_check;
alter table public.leave_requests add constraint leave_requests_status_check
  check (status in ('confirmed', 'cancelled', 'requested', 'rejected'));
alter table public.leave_requests add column if not exists decided_by uuid;
alter table public.leave_requests add column if not exists decided_at timestamptz;
alter table public.leave_requests add column if not exists decision_note text;

-- 직원 생일 (월·일만). 대표가 설정 > 팀원 관리에서 입력.
alter table public.leave_staff add column if not exists birthday_month smallint check (birthday_month between 1 and 12);
alter table public.leave_staff add column if not exists birthday_day smallint check (birthday_day between 1 and 31);
