-- 적용 대기. 배우자 출산휴가의 사용 기간, 확정 건수와 일수를 저장 트랜잭션에서 검사한다.
begin;

create or replace function public.check_leave_spouse_birth_limit()
returns trigger
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  used_count bigint;
  used_days numeric;
begin
  if new.event_on is null or new.days < 1 or new.days <> pg_catalog.trunc(new.days) then
    raise exception using errcode = '23514', message = '배우자 출산일과 신청 일수를 확인해 주세요.';
  end if;

  if new.start_on < new.event_on or new.end_on < new.start_on or new.end_on > new.event_on + 120 then
    raise exception using errcode = 'P4092', message = '배우자 출산휴가는 출산일부터 120일 이내에 마쳐야 합니다.';
  end if;

  -- 잠금을 기다린 뒤의 집계가 직전 트랜잭션에서 확정한 행을 볼 수 있어야 한다.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception using errcode = '25000', message = '배우자 출산휴가 저장에는 커밋 읽기 격리 수준이 필요합니다.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'leave_spouse_birth:' || new.user_id::text || ':' || (new.event_on - date '2000-01-01')::text, 0
  ));

  select count(*), coalesce(sum(r.days), 0)
    into used_count, used_days
    from public.leave_requests r
   where r.user_id = new.user_id
     and r.event_on = new.event_on
     and r.leave_type = 'congrats'
     and r.congrats_kind = 'birth_spouse'
     and r.status = 'confirmed'
     and r.id <> new.id;

  if used_count >= 3 then
    raise exception using errcode = 'P4091', message = '배우자 출산휴가는 3회까지만 나누어 쓸 수 있습니다.';
  end if;
  if used_days + new.days > 10 then
    raise exception using errcode = 'P4091', message = '배우자 출산휴가는 합계 10일까지 쓸 수 있습니다.';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_leave_spouse_birth_limit() from public, anon, authenticated;
grant execute on function public.check_leave_spouse_birth_limit() to service_role;

drop trigger if exists leave_spouse_birth_limit on public.leave_requests;
create trigger leave_spouse_birth_limit
before insert or update of user_id, event_on, leave_type, congrats_kind, status, days, start_on, end_on
on public.leave_requests
for each row
when (new.leave_type = 'congrats' and new.congrats_kind = 'birth_spouse' and new.status = 'confirmed')
execute function public.check_leave_spouse_birth_limit();

commit;
