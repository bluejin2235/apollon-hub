-- 제안 (적용 안 함) · 2026-12-23 · 22팀 3. 개발 → 31 인사팀 검토용
-- 블루진 12-23: 「마이너스가 되면 대표이사한테 승인 … 승인 없이 못 쓰도록 다 막아」
-- 앱(서버) 쪽 막기는 커밋에 들어 있다. 이 SQL 은 앱을 거치지 않는 길(직접 DB 입력 · 일괄 이관 · 다른 도구)을 막는 마지막 울타리다.
-- 잔여 계산(이월 · 리프레시 · 전사연휴 · 입사 1년 미만)은 앱 장부(lib/leave/ledger-db.ts)에만 있으므로
-- DB 에서는 「승인 표시가 없는 마이너스 확정」을 잡는 규칙만 둔다. 잔여를 DB 에서 다시 계산하지 않는다.

-- 1) 마이너스 동의가 있는(=마이너스로 판정된) 차감 휴가는 대표 결정(decided_by) 없이 확정될 수 없다.
--    「대표 승인 대기(requested) → 확정(confirmed)」도 decided_by 없이 바뀔 수 없다.
create or replace function public.leave_requests_negative_guard()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'confirmed'
     and new.leave_type in ('annual', 'half_am', 'half_pm', 'sick_other')
     and new.negative_consent_at is not null
     and new.decided_by is null then
    raise exception '마이너스 연차는 대표 승인이 필요합니다.' using errcode = 'P4093';
  end if;
  if tg_op = 'UPDATE' and old.status = 'requested' and new.status = 'confirmed' and new.decided_by is null then
    raise exception '대표 승인 대기 중인 휴가는 대표만 확정할 수 있습니다.' using errcode = 'P4094';
  end if;
  return new;
end;
$$;

drop trigger if exists leave_requests_negative_guard on public.leave_requests;
create trigger leave_requests_negative_guard
  before insert or update of status, negative_consent_at, decided_by on public.leave_requests
  for each row execute function public.leave_requests_negative_guard();

-- 확인(12-23): 지금 앱의 확정 경로는 모두 이 규칙과 맞는다.
--   새 신청 확정 줄은 동의 칸이 비어 있음 · 마이너스 승인(decideNegative) · 수정 요청 승인(request-edit) · 생일 예외(decideBirthday)는 decided_by 를 넣음.

-- 2) 확정 상태 변경 기록 (누가 언제 확정 · 취소했는지) — 일괄 이관처럼 registered_by 가 비는 입력도 남긴다.
--    주의: 앱은 서비스 키로 저장하므로 changed_by 는 앱 저장이면 'service_role' 로 남는다 (사람 구분은 앱의 decided_by · registered_by 로 본다).
--    이 기록은 「앱 밖에서 들어온 입력」(postgres · 다른 도구)을 가려내는 용도다.
create table if not exists public.leave_request_status_log (
  id bigserial primary key,
  request_id uuid not null,
  user_id uuid not null,
  old_status text,
  new_status text not null,
  changed_at timestamptz not null default now(),
  changed_by text not null default coalesce(current_setting('request.jwt.claim.sub', true), current_user)
);
alter table public.leave_request_status_log enable row level security;

create or replace function public.leave_requests_status_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or old.status is distinct from new.status then
    insert into public.leave_request_status_log (request_id, user_id, old_status, new_status)
    values (new.id, new.user_id, case when tg_op = 'UPDATE' then old.status end, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists leave_requests_status_log on public.leave_requests;
create trigger leave_requests_status_log
  after insert or update of status on public.leave_requests
  for each row execute function public.leave_requests_status_log();

-- 3) 일괄 이관 규칙 (DB 로는 잔여를 못 재므로 절차로 막는다)
--    앞으로 이전 대장을 옮길 때는 status = 'requested' 로 넣고 앱의 대표 승인함(마이너스 탭)에서 확정하거나,
--    앱 장부로 잔여를 확인한 뒤 마이너스가 없는 줄만 confirmed 로 넣는다.

-- 4) 지금 마이너스인 사람 확인용 (읽기만). 2026-12-11 08:55 일괄 이관 줄은 registered_by 가 비어 있다.
-- select left(user_id::text, 8) as who, leave_type, start_on, end_on, days, created_at at time zone 'Asia/Seoul' as made
--   from public.leave_requests
--  where status = 'confirmed' and registered_by is null and negative_consent_at is null
--    and created_at between '2026-12-10 23:55:00+00' and '2026-12-10 23:56:00+00'
--  order by user_id, start_on;
