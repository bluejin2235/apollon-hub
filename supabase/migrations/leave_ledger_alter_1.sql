-- 연차대장 표 보완 1 (2026-12-09): leave_ledger_tables.sql 을 먼저 실행한 DB 에 칸을 맞춘다. 여러 번 실행해도 안전.
-- 이유: 승인 구조 확정(SV 는 프로젝트마다 신청자가 선택, 조직장은 직원별 고정) · 직원 소속·직급 칸.

alter table public.leave_staff add column if not exists dept text;
alter table public.leave_staff add column if not exists position text;
alter table public.leave_staff add column if not exists leader_id uuid;
alter table public.leave_staff add column if not exists notion_user_id text;
-- 직원별 고정 SV 는 쓰지 않는다 (SV 는 신청 건마다 선택)
alter table public.leave_staff drop column if exists sv_id;

alter table public.leave_weekend_work add column if not exists project text;
alter table public.leave_weekend_work add column if not exists sv_id uuid;
