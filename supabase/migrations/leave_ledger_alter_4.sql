-- 연차대장 보완 4 (2026-12-10): 병가 증명서 — 비공개 저장소 + 신청 건에 파일 경로. 여러 번 실행해도 안전.
-- 본인과 대표만 열람: 버킷은 비공개이고 공개·사용자 정책을 하나도 만들지 않는다(서버 API 가 본인·대표만 확인한 뒤 짧은 서명 주소를 준다).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leave-sick-cert', 'leave-sick-cert', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];
alter table public.leave_requests add column if not exists cert_path text; -- 증명서 파일 경로 (버킷 leave-sick-cert)
