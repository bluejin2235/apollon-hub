-- 미적용 — 승인 뒤 적용
alter table public.leave_staff
  add column if not exists part_leader_id uuid references public.leave_staff(user_id) on delete set null;
