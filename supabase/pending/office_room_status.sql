-- 허브 「사무실」 (방들이 일하는 모습을 픽셀 사무실로 보는 화면) 저장소.
-- 승인: 블루진 2026-12-17 (9. AX 리더 방) 「추천대로 진행해」 — 허브 DB 표 1개 추가. 22팀장 전달.
-- 실행: 허브 Supabase 프로젝트 (ejcxaoyhpgvozmrzrbhd). 홈페이지 프로젝트에는 실행하지 말 것. 적용은 22팀장이 한다 (개발은 파일만 만듦).
-- 접근: 허브 서버 API(service role)만. RLS 켜고 정책 없음 = 브라우저 직접 읽기·쓰기 불가.
-- 쓰는 곳: 회사 PC 프로그램이 10~20초마다 POST /api/office/ingest (비밀 토큰) → 이 표를 덮어씀. 화면은 서버 API 로만 읽음(대표 계정만).
-- 크기: 방 한 개 = 행 한 개(약 60개). 이력은 쌓지 않고 최신 상태만 둔다.
-- 개인정보: 이름·금액·계좌·급여 숫자는 task(지금 하는 일)에 넣지 않는다. 서버가 한 번 더 걸러서 저장한다.

create table if not exists public.office_room_status (
  room_id text primary key,                 -- 방 id (local_… 또는 고정 별칭)
  name text not null,                       -- 방 이름 (예: 3. 개발)
  team text not null,                       -- 소속 팀 이름 (예: 22 플랫폼운영팀). 대표실 · 비서실 · 아폴론 총괄은 그 이름 그대로
  kind text not null check (kind in ('대표', '총괄', '비서', '팀장', '팀원')),
  role_line text,                           -- 역할 한 줄 (팀 CLAUDE.md 의 한 줄 소개, 40자)
  state text not null check (state in ('일함', '쉼', '잠', '답 대기')),
  place text check (place in ('책상', '회의실', '수면실', '총괄자리')), -- 비어 있으면 화면이 state 로 정함
  last_active_at timestamptz,               -- 마지막 활동
  bubble text check (bubble in ('지시함', '받음', '진행 중', '완료', '막힘', '결정 대기', '잠')),
  bubble_at timestamptz,                    -- 말풍선이 생긴 시각 (같은 값이면 다시 띄우지 않음)
  bubble_to text,                           -- 상대 방 id (지시함 · 보고 때 서류가 날아갈 곳)
  task text,                                -- 지금 하는 일 (일의 이름만, 40자)
  backlog int not null default 0 check (backlog >= 0),
  peers text[] not null default '{}',       -- 지금 주고받는 상대 방 id 목록 (최대 8)
  sort_no int,
  seen_at timestamptz not null default now() -- 이 행이 마지막으로 PC 보고에 들어 있던 시각 (오래되면 조직에서 빠진 방)
);

create index if not exists office_room_status_seen_idx on public.office_room_status (seen_at);
alter table public.office_room_status enable row level security;
revoke all on public.office_room_status from anon, authenticated;

/* 롤백
drop table if exists public.office_room_status;
*/
