-- 휴일 근무: 사전 신청 반려 사유 · 보고 반려 사유 · 보고 요청 메일 발송 시각 (additive)
alter table public.leave_weekend_work add column if not exists reject_note text;
alter table public.leave_weekend_work add column if not exists report_reject_note text;
alter table public.leave_weekend_work add column if not exists report_reminded_at timestamptz;