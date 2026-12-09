-- 연차대장 직원 기초 자료 (출처: D:\Dev\hub-leave\직원_승인자.md, 31 인사팀 2026-12-09)
-- 메일·노션 사용자는 적지 않는다. 허브 계정(profiles)과 「이름」으로 맞추고, 맞지 않은 이름은 아래 마지막 조회에 나온다.
-- 실행: AX 리더가 Supabase 연결 도구로 (leave_ledger_tables.sql 뒤에). 여러 번 실행해도 안전(upsert).

with src(name, hire_date, dept, position, leader_name) as (
  values
    ('이택진', date '2020-06-11', '임원',         '대표', null),
    ('양진영', date '2020-06-11', '임원',         '이사', '이택진'),
    ('김서하', date '2021-11-08', '콘텐츠기획팀',  '팀장', '이택진'),   -- 팀장 본인 → 대표가 대신
    ('장다혜', date '2022-01-03', '비주얼디자인팀', '팀장', '이택진'),
    ('성호준', date '2022-09-26', '공간기획팀',    '팀장', '이택진'),
    ('박예림', date '2024-04-11', '비주얼디자인팀', '매니저', '장다혜'),
    ('이준용', date '2024-11-11', '공간디자인팀',   '매니저', '이택진'), -- 팀장 공석, 대표 겸임
    ('남은빈', date '2024-11-14', '공간기획팀',    '매니저', '성호준'),
    ('김벼리', date '2024-11-25', '콘텐츠기획팀',  '매니저', '김서하')
),
matched as (
  select p.id as user_id, s.hire_date, s.dept, s.position, l.id as leader_id
  from src s
  join public.profiles p on p.name = s.name
  left join public.profiles l on l.name = s.leader_name
)
insert into public.leave_staff (user_id, hire_date, dept, position, leader_id)
select user_id, hire_date, dept, position, leader_id from matched
on conflict (user_id) do update
  set hire_date = excluded.hire_date, dept = excluded.dept, position = excluded.position, leader_id = excluded.leader_id, updated_at = now();

-- 확인(읽기 전용): 허브 계정과 이름이 안 맞은 사람 / 이름이 겹친 계정 → 31 인사팀에 확인
-- select s.name from (values ('이택진'),('양진영'),('김서하'),('장다혜'),('성호준'),('박예림'),('이준용'),('남은빈'),('김벼리')) as s(name)
--  where (select count(*) from public.profiles p where p.name = s.name) <> 1;
