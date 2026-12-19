-- 병가 흐름 변경 (12-10 블루진): 신청 때는 증명서 없이(사유+예상 기간) → 병가가 끝난 뒤 증명서를 올림 → 대표가 확인·대면 상담 → 대표 최종 승인.
-- cert_uploaded_at: 증명서를 올린 시각 / sick_approved_at: 대표가 최종 승인(연차·병가 나눔 확정)한 시각.
alter table public.leave_requests add column if not exists cert_uploaded_at timestamptz;
alter table public.leave_requests add column if not exists sick_approved_at timestamptz;
-- 이미 증명서를 붙여 신청한 병가가 있으면 올린 시각을 채워 둔다
update public.leave_requests set cert_uploaded_at = created_at where cert_path is not null and cert_uploaded_at is null;
