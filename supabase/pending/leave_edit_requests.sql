-- 2026-12-13 31 인사팀이 적용함, 다시 적용 금지
-- 기존 휴가 수정 요청에 휴일 근무 연결을 추가한다.
begin;

alter table public.leave_change_requests
  alter column request_id drop not null,
  add column if not exists weekend_id uuid references public.leave_weekend_work (id) on delete cascade;

alter table public.leave_change_requests
  drop constraint if exists leave_change_requests_one_target,
  add constraint leave_change_requests_one_target
  check ((request_id is null) <> (weekend_id is null));

create unique index if not exists leave_change_requests_open_weekend_uq
  on public.leave_change_requests (weekend_id) where status = 'open' and weekend_id is not null;

commit;
