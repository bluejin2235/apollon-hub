-- 연차대장 표 보완 2 (2026-12-09): 경조휴가 종류·경조사일·대신 신청한 사람 칸. 여러 번 실행해도 안전.
-- 실행 순서: leave_ledger_alter_1.sql → 이 파일.
alter table public.leave_requests add column if not exists congrats_kind text;   -- 경조 종류 (marriage_self 등)
alter table public.leave_requests add column if not exists event_on date;        -- 경조사일 (배우자 출산이면 출산일)
alter table public.leave_requests add column if not exists registered_by uuid;   -- 대신 신청한 사람 (본인이 직접이면 비움)
create index if not exists leave_requests_congrats_idx on public.leave_requests (user_id, congrats_kind, event_on);

-- 같은 날 중복 신청 방지 (동시에 두 번 눌러도 한 건만 저장됨)
create unique index if not exists leave_requests_one_start_uq on public.leave_requests (user_id, start_on) where status = 'confirmed';
create unique index if not exists leave_weekend_work_one_day_uq on public.leave_weekend_work (user_id, work_on) where status in ('requested', 'approved', 'done');

-- 마이너스 연차 이월: 올해 할당에서 차감하는 「이월된 마이너스」 종류 추가
alter table public.leave_grants drop constraint if exists leave_grants_kind_check;
alter table public.leave_grants add constraint leave_grants_kind_check check (kind in ('carryover', 'annual', 'carried_debt'));
