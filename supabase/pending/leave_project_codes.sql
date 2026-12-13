-- 기존 A26B04 두 행을 유지한다. 신규 코드는 서버 함수에서 직렬화해 발급한다.
begin;

create unique index if not exists hub_projects_new_code_uq
  on public.hub_projects (code) where code <> 'A26B04';

alter table public.leave_weekend_work
  add column if not exists project_id uuid references public.hub_projects(id) on delete restrict,
  add column if not exists cd_id uuid references public.profiles(id) on delete set null;

create index if not exists leave_weekend_work_project_id_idx
  on public.leave_weekend_work (project_id);

alter table public.leave_legacy_refresh
  add column if not exists project_id uuid references public.hub_projects(id) on delete restrict;

create index if not exists leave_legacy_refresh_project_id_idx
  on public.leave_legacy_refresh (project_id);

-- 과거 텍스트는 보존하고, 이름 또는 코드_이름이 한 건에만 일치할 때 연결한다.
with matches as (
  select w.id, min(p.id::text)::uuid as project_id
  from public.leave_weekend_work w
  join public.hub_projects p on w.project in (p.name, p.code || '_' || p.name)
  where w.project_id is null
  group by w.id
  having count(*) = 1
)
update public.leave_weekend_work w
set project_id = matches.project_id
from matches
where w.id = matches.id;

with matches as (
  select r.id, min(p.id::text)::uuid as project_id
  from public.leave_legacy_refresh r
  join public.hub_projects p on r.project in (p.name, p.code || '_' || p.name)
  where r.project_id is null
  group by r.id
  having count(*) = 1
)
update public.leave_legacy_refresh r
set project_id = matches.project_id
from matches
where r.id = matches.id;

create or replace function public.create_leave_project(
  p_prefix text, p_name text, p_type text, p_status text, p_note text,
  p_sv uuid, p_cd uuid
) returns text
language plpgsql
set search_path = ''
as $$
declare
  next_serial integer;
  next_code text;
begin
  if p_prefix is null or p_prefix !~ '^A[0-9]{2}[BDRME]$' then
    raise exception '잘못된 프로젝트 코드 접두어' using errcode = '22023';
  end if;

  -- 번호를 읽기 전에 잠근다. 동시에 들어온 요청은 앞선 등록을 포함해 다시 최대값을 계산한다.
  lock table public.hub_projects in share row exclusive mode;
  select coalesce(max(right(code, 2)::integer), 0) + 1 into next_serial
  from public.hub_projects
  where code ~ ('^' || p_prefix || '[0-9]{2}$');

  if next_serial > 99 then
    raise exception '이 연도와 유형의 프로젝트 번호를 모두 사용했습니다.' using errcode = '22003';
  end if;
  next_code := p_prefix || lpad(next_serial::text, 2, '0');

  insert into public.hub_projects (code, name, type, status, note, sv_user_id, cd_user_id, sort_no)
  values (next_code, p_name, p_type, p_status, p_note, p_sv, p_cd,
    (select coalesce(max(sort_no), 0) + 1 from public.hub_projects));
  return next_code;
end;
$$;

create or replace function public.delete_leave_project(p_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  target public.hub_projects%rowtype;
begin
  select * into target from public.hub_projects where id = p_id for update;
  if not found then
    return false;
  end if;

  -- 식별자가 없는 과거 기록과 가져온 리프레시 기록도 보호한다.
  if exists (
    select 1 from public.leave_weekend_work
    where project_id is null and project in (target.name, target.code || '_' || target.name)
  ) or exists (
    select 1 from public.leave_legacy_refresh
    where project_id is null and project in (target.name, target.code || '_' || target.name)
  ) then
    raise exception '프로젝트에 연결된 기록이 있습니다.' using errcode = '23503';
  end if;

  delete from public.hub_projects where id = p_id;
  return true;
end;
$$;

revoke execute on function public.create_leave_project(text, text, text, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_leave_project(text, text, text, text, text, uuid, uuid) to service_role;

revoke execute on function public.delete_leave_project(uuid) from public, anon, authenticated;
grant execute on function public.delete_leave_project(uuid) to service_role;

commit;
