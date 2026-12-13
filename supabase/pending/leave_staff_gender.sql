-- 2026-12-13 31 인사팀이 적용함, 다시 적용 금지
-- 남성 4명 이택진·양진영·성호준·이준용은 M, 나머지는 F로 지정함.
alter table public.leave_staff add column if not exists gender text check (gender in ('M','F'));
