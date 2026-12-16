-- 현재 대장과 과거 대장의 선택 칸이 달라도 실제로 바뀐 칸만 저장한다.
create or replace function public.leave_weekend_edit_apply(
  p_actor uuid, p_table text, p_id uuid, p_expected jsonb, p_patch jsonb, p_changes jsonb
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  original jsonb;
  columns_sql text;
  saved uuid;
  allowed text[] := array['project_id','project','work_on','hours','recognized_hours',
    'refresh_days','work_note','reason','valid_from','updated_at'];
begin
  if p_table = 'leave_weekend_work' then
    allowed := allowed || array['work_place','expires_on'];
  elsif p_table = 'leave_legacy_refresh' then
    allowed := allowed || array['place','valid_to','year'];
  else
    raise exception '허용되지 않은 대장입니다.';
  end if;
  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_table)
    into original using p_id;
  if original is null or (original @> p_expected) is not true
     or (p_table = 'leave_weekend_work' and original->>'status' is distinct from 'done') then
    return false;
  end if;
  select string_agg(format('%1$I = v.%1$I', k), ', ') into columns_sql
    from jsonb_object_keys(p_patch) as keys(k)
    having bool_and(k = any(allowed));
  if columns_sql is null then raise exception '수정할 칸을 확인해 주세요.'; end if;
  insert into public.leave_weekend_edit_log(actor_id, source_table, record_id, employee_id, changes)
    values (p_actor, p_table, p_id, (original->>'user_id')::uuid, p_changes);
  execute format('update public.%1$I t set %2$s
    from jsonb_populate_record(null::public.%1$I, $1) v where t.id = $2 returning t.id',
    p_table, columns_sql) into saved using p_patch, p_id;
  if saved is null then raise exception '원본을 저장하지 못했습니다.'; end if;
  return true;
end;
$$;
revoke execute on function public.leave_weekend_edit_apply(uuid,text,uuid,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.leave_weekend_edit_apply(uuid,text,uuid,jsonb,jsonb,jsonb) to service_role;
