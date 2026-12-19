-- 허브 설정 UI 개편 (2026-12-15, 블루진 승인: B안 상단 메뉴 · 조직도 1안 · 설정 화면 5~9)
-- 적용 전 22팀장(블루진) 승인 필요. 전부 「칸·표 추가」이며 기존 데이터·동작은 바뀌지 않는다.
-- 되돌리기: 맨 아래 롤백 블록 참고.

-- 1) 파트 → 팀 나무 (2단계). parent_id 가 비면 파트, 있으면 팀.
create table if not exists public.org_units (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.org_units(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_org_units_parent on public.org_units (parent_id, sort);

-- 2) profiles 에 직책 · 얼굴 사진 · 소속 팀 · 팀 리더 (휴대폰은 따로 — 아래)
alter table public.profiles add column if not exists job_title text;
alter table public.profiles add column if not exists photo_url text;
alter table public.profiles add column if not exists org_unit_id uuid references public.org_units(id) on delete set null;
alter table public.profiles add column if not exists is_unit_leader boolean not null default false;

-- 3) 휴대폰은 profiles(로그인한 누구나 읽음)에 두지 않고 따로 둔다. 기본 공개 (2026-12-16 블루진: 모든 직원의 휴대폰 번호는 공개).
create table if not exists public.profile_contacts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  phone text,
  phone_public boolean not null default true,
  updated_at timestamptz not null default now()
);
-- 이미 만들어진 표가 있어도 기본값을 공개로 맞추고, 지금 있는 직원은 모두 공개로 맞춘다
alter table public.profile_contacts alter column phone_public set default true;
update public.profile_contacts set phone_public = true where phone is not null and phone_public is distinct from true;

-- 4) 회사 정보 (회사명 · 로고) — 한 줄만
create table if not exists public.company_info (
  id integer primary key default 1 check (id = 1),
  name text,
  logo_url text,
  updated_at timestamptz not null default now()
);
insert into public.company_info (id, name) values (1, '아폴론이머시브웍스') on conflict (id) do nothing;

-- 5) 관리자 변경 기록
create table if not exists public.admin_change_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_name text,
  action text not null,
  target text,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_change_log_created on public.admin_change_log (created_at desc);

-- 6) 접근 규칙: 쓰기는 모두 서버(비밀 키)로만. 읽기만 연다.
alter table public.org_units enable row level security;
alter table public.profile_contacts enable row level security;
alter table public.company_info enable row level security;
alter table public.admin_change_log enable row level security;

drop policy if exists "org_units_select_auth" on public.org_units;
create policy "org_units_select_auth" on public.org_units for select to authenticated using (true);

drop policy if exists "profile_contacts_select_self" on public.profile_contacts;
create policy "profile_contacts_select_self" on public.profile_contacts for select to authenticated using (user_id = auth.uid());

drop policy if exists "company_info_select_auth" on public.company_info;
create policy "company_info_select_auth" on public.company_info for select to authenticated using (true);
-- admin_change_log: 정책 없음 = 서버(비밀 키)만 읽고 씀

-- 7) 얼굴 사진 · 로고 저장소 (공개 읽기)
insert into storage.buckets (id, name, public)
values ('profile-photos', 'profile-photos', true)
on conflict (id) do nothing;

/* 롤백
drop table if exists public.admin_change_log;
drop table if exists public.company_info;
drop table if exists public.profile_contacts;
alter table public.profiles drop column if exists is_unit_leader, drop column if exists org_unit_id, drop column if exists photo_url, drop column if exists job_title;
drop table if exists public.org_units;
*/
