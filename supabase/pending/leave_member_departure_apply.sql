-- 퇴사일과 구성원 정보를 함께 저장한다. 한쪽이라도 실패하면 전부 취소한다.
create or replace function public.leave_member_departure_apply(
  p_id uuid, p_leave_date date, p_profile jsonb
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  member public.profiles%rowtype;
begin
  if p_profile->>'status' is distinct from '퇴사' or p_leave_date is null then
    return false;
  end if;
  select * into strict member from public.profiles where id = p_id for update;
  member := jsonb_populate_record(member, p_profile);
  update public.leave_staff set leave_date = p_leave_date, updated_at = now()
    where user_id = p_id and hire_date < p_leave_date;
  if not found then raise exception '직원 정보와 입사일을 확인해 주세요.'; end if;
  update public.profiles set status = member.status, name = member.name, role = member.role,
    department = member.department, org_unit_id = member.org_unit_id,
    job_title = member.job_title, is_unit_leader = member.is_unit_leader
    where id = p_id;
  if not found then raise exception '프로필을 저장하지 못했습니다.'; end if;
  if p_profile ? 'phone' then
    insert into public.profile_contacts as contact(user_id, phone)
      values (p_id, p_profile->>'phone')
      on conflict (user_id) do update set phone = excluded.phone, updated_at = now(),
        phone_public = case when excluded.phone is null then false else contact.phone_public end;
  end if;
  return true;
end;
$$;
revoke execute on function public.leave_member_departure_apply(uuid,date,jsonb) from public, anon, authenticated;
grant execute on function public.leave_member_departure_apply(uuid,date,jsonb) to service_role;
