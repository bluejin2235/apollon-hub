-- 직원 정보 한 곳(leave_staff)에 생년월일·사번을 둔다. 생일(월·일)은 생년월일에서 맞춰 넣고, 연차대장은 이 값을 읽는다. additive.
alter table public.leave_staff add column if not exists birth_date date;
alter table public.leave_staff add column if not exists employee_no text;