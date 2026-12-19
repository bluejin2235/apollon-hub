-- 연차대장 보완 3 (2026-12-10 취업규칙 대조 결정): 마이너스 동의 기록 · 휴일 근무 보고 승인 단계. 여러 번 실행해도 안전.
-- 실행 순서: leave_ledger_alter_2.sql → 이 파일. (아직 실행 전 — 실행하기 전에는 마이너스 신청과 휴일 근무 보고 등록이 저장되지 않는다)
alter table public.leave_requests add column if not exists negative_consent_at timestamptz; -- 「마이너스 일수는 급여에서 공제」에 동의한 시각

alter table public.leave_weekend_work drop constraint if exists leave_weekend_work_status_check;
alter table public.leave_weekend_work add constraint leave_weekend_work_status_check
  check (status in ('requested', 'approved', 'reported', 'done', 'rejected', 'cancelled'));
-- 같은 날 중복 막기에도 reported 포함
drop index if exists public.leave_weekend_work_one_day_uq;
create unique index if not exists leave_weekend_work_one_day_uq on public.leave_weekend_work (user_id, work_on) where status in ('requested', 'approved', 'reported', 'done');
