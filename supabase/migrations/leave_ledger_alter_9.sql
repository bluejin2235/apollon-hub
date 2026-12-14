-- 연차대장 대표 메시지함: 지난 휴가 수정 요청의 사유·처리 결과를 남긴다 (추가만, 기존 값 변경 없음)
alter table public.leave_change_requests add column if not exists reason text;
alter table public.leave_change_requests add column if not exists result text;
alter table public.leave_change_requests add column if not exists result_note text;
