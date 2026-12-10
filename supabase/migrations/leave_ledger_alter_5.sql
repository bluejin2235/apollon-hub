-- 연차대장: 휴일 표에 종류(법정 공휴일 / 전사연휴)를 더하고 2026·2027 법정 공휴일을 넣는다.
--  · 법정(public): 연차 일수에서 그날을 안 세고, 휴일 근무 신청 가능일로 인정하되, 연차 장부에서 자동 차감하지 않는다.
--  · 전사연휴(company): 기존대로 전원 연차 장부에서 자동 차감.
-- 출처 (2026-12-10 확인):
--  2027: 우주항공청 2027년 월력요항 보도자료(2026-06-29) https://m.korea.kr/briefing/pressReleaseView.do?newsId=156768474
--        한국천문연구원 달력자료(2027) https://astro.kasi.re.kr/kor/life/post/calendarData?search_year=2027
--  2026: 한국천문연구원 달력자료(2026, 생성 2024-07-25) https://astro.kasi.re.kr/kor/life/post/calendarData?search_year=2026
--        노동절(5/1)·제헌절(7/17)은 2026년부터 관공서 공휴일 — 월력요항 보도자료 문구(올해부터 관공서의 공휴일로 지정)로 보정
--  2026 월력요항 원문과 법령 원문은 직접 읽지 못함 → 인사팀이 인사혁신처·우주항공청 공식 발표와 한 번 더 대조할 것
alter table public.leave_holidays add column if not exists kind text not null default 'company';
alter table public.leave_holidays drop constraint if exists leave_holidays_kind_check;
alter table public.leave_holidays add constraint leave_holidays_kind_check check (kind in ('company', 'public'));

insert into public.leave_holidays (holiday_on, label, days, kind) values
  ('2026-01-01','신정',1,'public'),
  ('2026-02-16','설 연휴',1,'public'), ('2026-02-17','설날',1,'public'), ('2026-02-18','설 연휴',1,'public'),
  ('2026-03-01','삼일절',1,'public'), ('2026-03-02','삼일절 대체공휴일',1,'public'),
  ('2026-05-01','노동절(근로자의 날)',1,'public'),
  ('2026-05-05','어린이날',1,'public'),
  ('2026-05-24','부처님오신날',1,'public'), ('2026-05-25','부처님오신날 대체공휴일',1,'public'),
  ('2026-06-03','전국동시지방선거',1,'public'),
  ('2026-06-06','현충일',1,'public'),
  ('2026-07-17','제헌절',1,'public'),
  ('2026-08-15','광복절',1,'public'), ('2026-08-17','광복절 대체공휴일',1,'public'),
  ('2026-09-24','추석 연휴',1,'public'), ('2026-09-25','추석',1,'public'), ('2026-09-26','추석 연휴',1,'public'),
  ('2026-10-03','개천절',1,'public'), ('2026-10-05','개천절 대체공휴일',1,'public'),
  ('2026-10-09','한글날',1,'public'),
  ('2026-12-25','성탄절',1,'public'),
  ('2027-01-01','신정',1,'public'),
  ('2027-02-06','설 연휴',1,'public'), ('2027-02-07','설날',1,'public'), ('2027-02-08','설 연휴',1,'public'), ('2027-02-09','설날 대체공휴일',1,'public'),
  ('2027-03-01','삼일절',1,'public'),
  ('2027-05-01','노동절',1,'public'), ('2027-05-03','노동절 대체공휴일',1,'public'),
  ('2027-05-05','어린이날',1,'public'),
  ('2027-05-13','부처님오신날',1,'public'),
  ('2027-06-06','현충일',1,'public'),
  ('2027-07-17','제헌절',1,'public'), ('2027-07-19','제헌절 대체공휴일',1,'public'),
  ('2027-08-15','광복절',1,'public'), ('2027-08-16','광복절 대체공휴일',1,'public'),
  ('2027-09-14','추석 연휴',1,'public'), ('2027-09-15','추석',1,'public'), ('2027-09-16','추석 연휴',1,'public'),
  ('2027-10-03','개천절',1,'public'), ('2027-10-04','개천절 대체공휴일',1,'public'),
  ('2027-10-09','한글날',1,'public'), ('2027-10-11','한글날 대체공휴일',1,'public'),
  ('2027-12-25','성탄절',1,'public'), ('2027-12-27','성탄절 대체공휴일',1,'public')
on conflict (holiday_on) do nothing;
