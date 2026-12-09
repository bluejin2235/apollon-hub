# 측2 허브 연결 규격 (허브 쪽, 2026-12-09)

회사 PC → 허브 (모두 `Authorization: Bearer <ONLINE_PULSE_INGEST_TOKEN>`, https 또는 localhost)

| 일 | 요청 | 본문 / 응답 |
|---|---|---|
| 올리기 | `POST /api/online-pulse/ingest` | `{kind:"projects"|"project"|"outbox", name, payload}` (또는 `{items:[…]}` 최대 100). projects=projects.json 통째, project=project_<id>.json 통째(id 는 payload.id), outbox=outbox JSON(key 로 중복 발송 방지). 응답 `{ok,count,failed,results}` (일부 실패 207) |
| 요청 가져오기 | `GET /api/online-pulse/requests?pending=1` | `{requests:[{id,type:"create",project:{설정JSON}} , {id,type:"update_end",projectId,collectEnd}]}` |
| 결과 알리기 | `POST /api/online-pulse/requests/ack` | `{id, status:"ok"|"rejected", reason?}` |

- outbox 는 허브가 회사 메일(Resend)로 보내고 `online_pulse_outbox_log` 에 가린 주소로만 기록한다. 같은 key 는 한 번만 보낸다.
- 화면은 올라온 최신 JSON 만 읽는다 (표 online_pulse_snapshots). 열람 API 는 허브 로그인 + 서버 역할 검사 (슈퍼관리자=관리자, 중간관리자·멤버=열람자).
- 만들기·종료일 변경은 관리자만 요청 저장 → PC 가 당겨 가 반영 → ack. 반영 전 「반영 대기」.
- 표 만들기 SQL: `supabase/migrations/online_pulse_tables.sql` (AX 리더가 Supabase 연결 도구로 실행).
