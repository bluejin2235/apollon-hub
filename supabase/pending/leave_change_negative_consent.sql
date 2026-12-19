-- 제안만 작성. 동의 시각은 수정 요청의 created_at을 사용한다.
alter table public.leave_change_requests
  add column if not exists negative_consent_days numeric check (negative_consent_days > 0);
