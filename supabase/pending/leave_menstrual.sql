begin;

alter table public.leave_requests
  drop constraint leave_requests_leave_type_check,
  add constraint leave_requests_leave_type_check check (
    leave_type in ('annual', 'half_am', 'half_pm', 'birthday_half', 'congrats', 'sick_work', 'sick_other', 'menstrual')
  ),
  add column menstrual_portion text,
  add constraint leave_requests_menstrual_portion_check check (
    case when leave_type = 'menstrual' then
      menstrual_portion is not null and start_on = end_on and reason is null and
      ((menstrual_portion = 'full' and days = 1) or (menstrual_portion in ('am', 'pm') and days = 0.5))
    else menstrual_portion is null end
  );

create unique index leave_requests_menstrual_month_uq
  on public.leave_requests (user_id, (extract(year from start_on)), (extract(month from start_on)))
  where leave_type = 'menstrual' and status in ('confirmed', 'requested');

commit;
