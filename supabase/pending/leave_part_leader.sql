-- 2026-12-14 31 인사팀이 운영 DB에 적용함(블루진 「적용해」), 다시 적용 금지
alter table public.leave_staff
  add column if not exists part_leader_id uuid references public.leave_staff(user_id) on delete set null;
