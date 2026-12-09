-- 허브 「연차대장」 저장소 (기준: D:\Dev\hub-leave\연차대장_기획.md). 오픈 전까지 이택진 계정만 사용.
-- 실행: AX 리더가 Supabase 연결 도구로 (허브 프로젝트 ejcxaoyhpgvozmrzrbhd). 홈페이지 프로젝트에는 실행하지 말 것.
-- 접근: 허브 서버 API(service role)만. RLS 켜고 정책 없음 = 브라우저 직접 읽기·쓰기 불가.

-- 직원별 입사·퇴사일 (할당·정산 계산용)
create table if not exists public.leave_staff (
  user_id uuid primary key,
  hire_date date not null,
  leave_date date,
  leader_id uuid,                    -- 주말근무 승인: 조직장 (직원별 고정. 본인이거나 비어 있으면 대표가 대신)
  dept text,                         -- 소속 (예: 콘텐츠기획팀, 임원)
  position text,                     -- 직급 (대표·이사·팀장·매니저) — SV 후보 = 대표·이사·팀장
  notion_user_id text,               -- 노션 참석자 알림용 노션 사용자 id
  updated_at timestamptz not null default now()
);

-- 연차 묶음: 이월분(다음 해 6/30 소멸) · 올해 할당
create table if not exists public.leave_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null check (kind in ('carryover', 'annual', 'carried_debt')),
  year int not null,
  days numeric(5,2) not null,
  granted_on date not null,
  expires_on date,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, kind, year)
);

-- 전사연휴 (시무식에서 정해 관리자가 등록 → 전원 연차에서 자동 차감)
create table if not exists public.leave_holidays (
  holiday_on date primary key,
  label text not null,
  days numeric(3,2) not null default 1
);

-- 연차·반차·경조·병가 신청 (승인 없음 → 확정)
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  leave_type text not null check (leave_type in ('annual', 'half_am', 'half_pm', 'birthday_half', 'congrats', 'sick_work', 'sick_other')),
  start_on date not null,
  end_on date not null,
  days numeric(4,2) not null,
  annual_days numeric(4,2),          -- 병가 나눔: 연차로 처리한 일수 (대표가 고침)
  sick_days numeric(4,2),            -- 병가 나눔: 병가로 처리한 일수
  sick_pay_ratio numeric(4,2),       -- 병가 급여 비율 (본인·대표만 봄)
  reason text,                       -- 병가 사유 (본인·대표만 봄)
  congrats_kind text,                -- 경조 종류
  event_on date,                     -- 경조사일
  registered_by uuid,                -- 대신 신청한 사람
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  notion_page_id text,
  created_at timestamptz not null default now()
);

-- 주말근무 (SV + 조직장 둘 다 승인 → 근무 뒤 시간 기록 → 확정 → 리프레시 지급)
create table if not exists public.leave_weekend_work (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  work_on date not null,
  reason text,
  project text,                      -- SV 는 프로젝트마다 다르므로 신청 때 프로젝트와 SV 를 고른다
  sv_id uuid,                        -- 신청자가 고른 SV (비어 있으면 대표가 대신)
  status text not null default 'requested' check (status in ('requested', 'approved', 'done', 'rejected', 'cancelled')),
  sv_approved_by uuid,
  sv_approved_at timestamptz,
  leader_approved_by uuid,
  leader_approved_at timestamptz,
  hours numeric(4,2),                -- 휴식 제외 실제 근무 시간 (근무 뒤 기록)
  work_note text,
  refresh_days numeric(4,2),         -- 4시간 이상 0.75 · 8시간 이상 1.5
  expires_on date,                   -- 근무일 + 90일
  notion_page_id text,
  created_at timestamptz not null default now()
);

create index if not exists leave_requests_user_idx on public.leave_requests (user_id, start_on);
create index if not exists leave_weekend_work_user_idx on public.leave_weekend_work (user_id, work_on);

alter table public.leave_staff enable row level security;
alter table public.leave_grants enable row level security;
alter table public.leave_holidays enable row level security;
alter table public.leave_requests enable row level security;
alter table public.leave_weekend_work enable row level security;
