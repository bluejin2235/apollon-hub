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


## 프로젝트 태그 수집

회사 수집기는 기존 수집 토큰으로 `GET /api/online-pulse/projects/[id]/tags`를 호출합니다. 응답의 `tags`에는 `tag`, `phase`, `revision`, `requestedAt`이 들어 있습니다. 같은 경로에 집계 결과나 설정 반영 결과를 보냅니다.

수집 토큰으로 조회하면 `completedTags` 배열도 받습니다. 현재 상태가 `enabled` 또는 `deleted`인 요청을 완료 시각이 늦은 순으로 최대 1,000건 돌려주며, 각 항목에는 `tag`, `phase`, `revision`, `completedAt`이 들어 있습니다. `completedAt`은 허브가 `applied` 처리 시 기록한 `uploaded_at`을 국제 표준 날짜·시각 형식(ISO 8601)의 문자열로 반환한 값입니다. 이 `revision`은 허브가 `applied` 처리 후 발급한 개정값이며 해당 응답의 `tag.revision`과 같습니다. 수집기는 응답을 저장하기 전에 중단되면 이 배열에서 반영 완료 여부를 확인할 수 있습니다. 처리 중인 요청은 기존대로 `tags` 배열에서 조회합니다.

| 요청 상태 | 수집기 처리 | 결과 본문 |
| --- | --- | --- |
| `pending` | 다음 수집 때 태그를 시험 수집 | `{action:"result",tag,revision,counts:{naver:18,youtube:4,instagram:12}}` |
| `enabling` | 정기 수집 설정에 태그를 포함 | `{action:"applied",tag,revision}` |
| `deleting` | 정기 수집 설정에서 태그를 제거 | `{action:"applied",tag,revision}` |

성공한 채널만 건수를 보냅니다. 실제로 잡힌 결과가 없으면 0을 보내고, 수집에 실패했으면 해당 채널의 키를 생략합니다. 성공한 채널이 하나도 없으면 시험 수집 실패로 표시됩니다. 인스타그램은 집계 건수만 보냅니다. 설정 반영 후에는 프로젝트 상세 스냅샷에도 최신 수집 태그를 올립니다. 처리 중 재시작할 수 있으므로 태그 포함과 제거를 멱등하게 처리합니다. 허브는 현재 요청과 개정값이 같은 결과만 받으며 이미 처리했거나 바뀐 요청은 409로 응답합니다.

상세 화면에서 읽는 선택 항목은 기존 프로젝트 스냅샷의 `series`에 담습니다. 전체 지표는 `term`을 생략하고 태그 지표에는 태그 이름을 넣습니다.

| 채널 | 지표 이름 | 값 |
| --- | --- | --- |
| `naver` | `daily_search_interest` | 일별 검색 관심 점수 |
| `naver` | `daily_baseline_interest` | 일별 기준어 검색 관심 점수. 기준어 이름을 `term`에 넣습니다. |
| `naver` | `weekly_search_interest` | 월요일 날짜로 기록하는 주간 검색 관심 점수. 검색량이 아주 적어 0으로 판단된 주는 0으로 보냅니다. |
| `naver` | `daily_blog_results` | 일별 블로그 검색 결과 건수 |
| `youtube` | `daily_likes` | 확정된 일별 좋아요 수. 허브는 수집된 날의 값만 합산하고 집계 일수를 표시합니다. |
| `youtube` | `yt_likes` | 영상 표본의 수집 시점 좋아요 합계. 허브는 일별 합계와 별도로 최근 표본을 표시합니다. |
| `instagram` | `daily_sample_index` | 일별 표본 집계 지수 |
| `facebook`, `tiktok` | `weekly_top_posts` | 채널별 주간 상위 게시물 표본 건수 |

일별 날짜는 한국 시간 0시부터 다음 날 0시까지의 확정 값입니다. 실패한 날은 해당 날짜의 점을 생략합니다. 주간 표본은 확인한 날짜를 기록합니다.
