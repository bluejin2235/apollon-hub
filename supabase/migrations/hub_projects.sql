-- 허브 「프로젝트 관리 > 프로젝트 리스트」 저장소 (2026-12-10 블루진 승인, 31 인사팀 전달).
-- 실행: 허브 Supabase 프로젝트 (ejcxaoyhpgvozmrzrbhd). 홈페이지 프로젝트에는 실행하지 말 것.
-- 접근: 허브 서버 API(service role)만. RLS 켜고 정책 없음 = 브라우저 직접 읽기·쓰기 불가.
-- 코드 규칙: 6자리 = 연도 2 + Type 1 + 일련번호 2 (예 A26B04). 원본 엑셀에 같은 코드가 두 줄 있어 코드에는 유일 제약을 걸지 않고, DB 키는 id 를 따로 둔다.

create table if not exists public.hub_projects (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  type text not null,                 -- 상용_B2B · 비상용_사업개발 및 제안 · 비상용_R&D · 비상용_마케팅/홍보 · 비상용_기타
  status text not null check (status in ('상시', '진행중', '종료', '예정')),
  note text,
  sv_user_id uuid,                    -- SV (슈퍼바이저). 직원 목록(leave_staff)에서 고름. 비어 있으면 휴일 근무 승인은 대표가 대신
  cd_user_id uuid,                    -- CD
  sort_no int,                        -- 원본 엑셀 줄 순서
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hub_projects_code_idx on public.hub_projects (code);
alter table public.hub_projects enable row level security;
