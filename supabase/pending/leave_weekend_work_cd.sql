-- 신청 시 확인한 프로젝트 CD를 사전 승인·반려 알림에 사용한다.
alter table public.leave_weekend_work
  add column if not exists cd_id uuid references public.profiles(id) on delete set null;
