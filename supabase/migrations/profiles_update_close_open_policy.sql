-- profiles UPDATE 구멍 막기 (2026-12-09)
-- 문제: 실서버에 policy "profiles_update" (authenticated, USING true / WITH CHECK true) 가 남아 있어
--       정책은 OR 로 합쳐지므로 로그인한 누구나 「다른 사람」 profiles 행을 고칠 수 있음
--       (기존 트리거는 자기 행의 role 변경만 막음 → 멤버가 남의 role 을 슈퍼관리자로 올릴 수 있음).
-- 안전 근거: 브라우저에서 profiles 를 고치는 곳은 2군데뿐
--   (1) app/settings/page.tsx handleProfileSave → 본인 name·department  → profiles_update_self 로 충분
--   (2) components/settings/team-member-edit-modal.tsx → 슈퍼관리자만 여는 팀 관리 → profiles_update_admin_role 로 충분
--   서버(service role) 는 RLS 를 거치지 않으므로 영향 없음.
-- 실행: AX 리더가 Supabase 연결 도구로. (profiles_update_security.sql 이 이미 적용된 상태가 전제)

-- 1) 열린 정책 제거 (이름 두 가지 모두)
drop policy if exists "profiles_update" on public.profiles;
drop policy if exists "profiles_update_auth" on public.profiles;

-- 2) 겹방어: role · status 는 슈퍼관리자만 바꿀 수 있다 (본인 행·남의 행 모두).
--    auth.uid() 가 null 인 호출(service role · SQL Editor)은 통과.
create or replace function public.profiles_prevent_role_self_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and (new.role is distinct from old.role or new.status is distinct from old.status) then
    if not exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = '슈퍼관리자'::member_role
    ) then
      raise exception
        '권한(role)·상태(status)는 슈퍼관리자만 변경할 수 있습니다.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_prevent_role_self_change on public.profiles;
create trigger profiles_prevent_role_self_change
  before update on public.profiles
  for each row
  execute function public.profiles_prevent_role_self_change();

-- 확인용 (실행 뒤 읽기 전용 조회): UPDATE 정책이 self · admin_role 두 개만 남아야 함
-- select policyname, roles, cmd, qual, with_check from pg_policies
--  where schemaname = 'public' and tablename = 'profiles' and cmd in ('UPDATE', 'ALL');
