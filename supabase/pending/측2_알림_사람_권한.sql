-- 적용문. 아래 되돌리기 구간은 별도 실행합니다.
begin;

create table public.online_pulse_alert_settings (
  project_id text primary key check (char_length(project_id) between 1 and 40),
  end_warning boolean not null default true,
  surge boolean not null default true
);

create table public.online_pulse_assignments (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  project_id text not null check (char_length(project_id) between 1 and 40),
  role text not null default 'viewer' check (role in ('viewer', 'editor')),
  primary key (profile_id, project_id)
);

alter table public.online_pulse_alert_settings enable row level security;
alter table public.online_pulse_assignments enable row level security;
revoke all on public.online_pulse_alert_settings, public.online_pulse_assignments from public, anon, authenticated;
grant select, insert, update on public.online_pulse_alert_settings to service_role;
grant select, insert, update, delete on public.online_pulse_assignments to service_role;
notify pgrst, 'reload schema';
commit;

-- 되돌리는 SQL. 별도로 선택하여 실행합니다. 저장된 설정과 배정이 삭제됩니다.
-- begin;
-- drop table public.online_pulse_assignments;
-- drop table public.online_pulse_alert_settings;
-- notify pgrst, 'reload schema';
-- commit;
