"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, use, useEffect, useRef, useState, type FormEvent } from "react";
import { Badge, Channel, formatDate, Mark, Missing, Title, VALUE_KINDS } from "./base";
import { ProjectData, tagFailureReason, tagsApi, useTagRequests, type Detail } from "./project-data";
import { pulseJson } from "@/lib/online-pulse/client";
import { decodePathSegment, projectPath, projectTags, tagName, tagPath, TRIAL_CHANNELS, type TrialCounts } from "@/lib/online-pulse/tags";

type TrialChannel = (typeof TRIAL_CHANNELS)[number];

type Screen = "new" | "pending" | "check" | "enable" | "delete";
const STEPS = ["요청 저장", "시험 수집", "잡힌 건수 확인", "켜기"];
const LABELS = ["네이버 블로그 검색 결과", "유튜브 영상", "시험 수집의 표본 건수"];

function Steps({ current, failed = false }: { current: number; failed?: boolean }) {
  return <div className="steps" aria-label="태그 수집 진행">{STEPS.map((step, index) => (
    <Fragment key={step}>{index > 0 && <span className="line" />}
      <span className={index === current ? "current" : index < current ? "done" : undefined} aria-current={index === current ? "step" : undefined}>{"①②③④"[index] + " "}{failed && index === current ? "시험 수집 실패" : step}</span>
    </Fragment>
  ))}</div>;
}

function Counts({ counts, targets, compact = false }: { counts?: TrialCounts; targets: TrialChannel[]; compact?: boolean }) {
  const rows = targets.map((id) => {
    const count = counts?.[id];
    const value = count == null ? "결과 없음" : count.toLocaleString("ko-KR") + "건";
    return compact ? <div key={id}><dt><Channel id={id} /></dt><dd>{value}</dd></div> :
      <div className="between rule" key={id}>
        <div className="stack"><Channel id={id} /><span className="muted">{LABELS[TRIAL_CHANNELS.indexOf(id)]}</span></div>
        <div className="row"><Badge tone="tint">{VALUE_KINDS[0]}</Badge><strong className="big">{value}</strong></div>
      </div>;
  });
  const excluded = TRIAL_CHANNELS.filter((id) => !targets.includes(id));
  return <>
    {targets.length ? compact ? <dl className="facts">{rows}</dl> : rows : <p>시험 수집 대상 채널이 없습니다.</p>}
    {excluded.length > 0 && <div className="pulse-wrap"><span className="muted">시험 수집 대상 아님</span>{excluded.map((id) => <Channel id={id} key={id} />)}</div>}
  </>;
}

function Guard({ title, body, root, second }: { title: string; body?: string; root: string; second?: { href?: string; label: string; reload?: boolean } }) {
  return <section className="card stack" style={{ maxWidth: 480, alignItems: "center", textAlign: "center" }} role="status">
    <Mark name="warning" tone="warn" />
    <h2>{title}</h2>
    {body && <p className="muted">{body}</p>}
    <div className="actions">
      <Link className="btn" href={root}>프로젝트로 돌아가기</Link>
      {second?.reload ? <button type="button" className="btn alt" onClick={() => window.location.reload()}>{second.label}</button> : second?.href && <Link className="btn alt" href={second.href}>{second.label}</Link>}
    </div>
  </section>;
}

function Confirm({ tag, project, deleting, back, busy, error, submit }: {
  tag: string; project: string; deleting: boolean; back: string; busy: boolean; error: string; submit: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="card cancel-dialog" aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) router.push(back); }}>
    <div className="stack">
      <Mark name="warning" tone="warn" />
      <h2 id="dialog-title">{deleting ? "이 태그를 삭제할까요?" : "이 태그를 켤까요?"}</h2>
      <div className="details"><strong>#{tag}</strong><p>{project}{!deleting && " · 잡힌 건수 확인 완료"}</p></div>
      <p className={deleting ? "notice warn compact-notice" : undefined}>{deleting ? "삭제하면 다음 수집에서 제외됩니다. 이 동작은 되돌릴 수 없습니다." : "켜면 다음 정기 수집에 포함됩니다. 이 동작은 되돌릴 수 없습니다."}</p>
      <div className="actions">
        {busy ? <button className="btn alt" disabled>돌아가기</button> : <Link className="btn alt" href={back}>{deleting ? "그대로 두기" : "돌아가기"}</Link>}
        <button className="btn danger" disabled={busy} onClick={submit}>{deleting ? "삭제" : "태그 켜기"}</button>
      </div>
      {error && <p role="status">{error}</p>}
    </div>
  </dialog>;
}

function Flow({ detail, screen, tag, fromAdmin }: { detail: Detail; screen: Screen; tag: string; fromAdmin: boolean }) {
  const { project, source } = detail;
  const targets = TRIAL_CHANNELS.filter((id) => project.channels.includes(id));
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editable = detail.canEdit && source === "live" && !project.readOnly && project.status !== "참고";
  const states = useTagRequests(project.id, editable && screen !== "new", screen === "pending" || screen === "check");
  const request = states?.tags.find((item) => item.tag === tag);
  const root = projectPath(project.id);
  const base = tagPath(project.id, tag);
  const settings = fromAdmin ? "/online-pulse/admin/project?" + new URLSearchParams({ 프로젝트: project.id }) : root + "?설정=1";

  async function save(action: "request" | "enable" | "delete", value: string) {
    setBusy(true);
    setError("");
    try {
      const response = await pulseJson<{ error?: string }>(tagsApi(project.id), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, tag: value, revision: request?.revision })
      });
      if (response.ok) router.push(action === "request" ? tagPath(project.id, value) + "/pending" : action === "delete" ? settings : root + "/summary?" + new URLSearchParams({ 태그: value, 켜기: "1" }));
      else setError("요청을 저장하지 못했습니다. 이유: " + (response.data.error ?? tagFailureReason(response.status).replace(/^.*이유: /, "")));
    } catch {
      setError("요청을 저장하지 못했습니다. 이유: 네트워크 연결이 끊겼습니다. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  if (!editable) return <><Title title="태그를 관리할 수 없는 프로젝트입니다" /><Guard title="태그를 관리할 수 없는 프로젝트입니다" root={root} /></>;
  if (screen === "new") return <>
    <Steps current={0} /><Title title="어떤 태그를 모을까요?" description={project.name + " 프로젝트에 시험 수집 요청을 저장합니다."} />
    <div className="grid pulse-form">
      <section className="card stack"><h2>태그 정보</h2>
        <form className="stack" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void save("request", tagName(name)); }}>
          <label className="stack"><strong>태그 이름</strong><input className="field" value={name} onChange={(event) => setName(event.target.value)} required maxLength={41} /></label>
          <div className="stack"><h3>확인할 채널</h3>{targets.length ? <div className="pulse-wrap">{targets.map((id) => <Channel id={id} key={id} />)}</div> : <p>시험 수집 대상 채널이 없습니다.</p>}
            <p className="muted small">페이스북·틱톡은 주간 사람 표본이라 태그 건수를 따로 잡지 않습니다.</p>
          </div>
          <div className="actions"><Link className="btn alt" href={root}>돌아가기</Link><button className="btn" disabled={busy || !tagName(name)}>요청 저장</button></div>
          {error && <p role="status">{error}</p>}
        </form>
      </section>
      <section className="card stack"><h2>다음 수집에서 시험 수집</h2><p>채널별로 잡힌 건수를 확인한 뒤 태그를 켤 수 있습니다.</p>
        <p className="upcoming"><strong>시험 수집 예정</strong></p>
      </section>
    </div>
  </>;
  if (!states) return <p className="muted" role="status">태그 요청을 불러오는 중</p>;
  if (states.error) return <><Title title="반영 상태를 불러오지 못했습니다" /><Guard title="반영 상태를 불러오지 못했습니다" body={states.error} root={root} second={{ label: "다시 확인", reload: true }} /></>;
  const ready = request?.phase === "checked";
  const failed = request?.phase === "failed";
  if (screen === "delete" && (request?.phase === "enabled" || request?.phase === "enabling" || (!request && projectTags(project).includes(tag)))) return <>
    <Title title="태그" description={project.name + " · 프로젝트 설정"} />
    <section className="card stack"><h2>태그 상태</h2><div className="between rule"><strong>#{tag}</strong><Badge tone="tint">{request?.phase === "enabling" ? "켜는 중" : "켜짐"}</Badge></div></section>
    <Confirm tag={tag} project={project.name} deleting back={settings} busy={busy} error={error} submit={() => void save("delete", tag)} />
  </>;
  if (!request || screen === "delete") return <><Title title="이 태그의 요청을 진행할 수 없습니다" /><Guard title="이 태그의 요청을 진행할 수 없습니다" root={root} second={screen === "enable" ? { href: base + "/check", label: "건수 확인으로" } : { href: settings, label: "태그 목록 보기" }} /></>;
  if (screen === "pending" && failed) return <>
    <Steps current={1} failed /><Title title="시험 수집 실패" description={project.name + " · #" + tag} />
    <div className="notice warn"><p>시험 수집에 성공한 채널이 없습니다. 태그를 다시 요청할 수 있습니다.</p></div>
    <section className="card stack accrual pulse-accrual"><h2>요청 진행</h2><ol>
      <li><strong>{formatDate(request.requestedAt, "time")}</strong><span>요청 저장 완료</span></li>
      <li className="next-accrual"><strong>{formatDate(request.checkedAt, "time") || "수집 시각 미확인"}</strong><span>시험 수집 실패</span></li>
    </ol><div className="actions"><Link className="btn alt" href={base + "/check"}>시험 수집 결과 보기</Link><Link className="btn" href={root + "/tags/new"}>다시 요청하기</Link></div></section>
  </>;
  if (screen === "pending") return <>
    <Steps current={ready ? 2 : 1} /><Title title={ready ? "시험 수집이 끝났습니다" : request.phase === "pending" ? "시험 수집을 기다리는 중" : "태그 요청 진행"} description={project.name + " · #" + tag} />
    <div className={ready ? "notice" : "notice waiting"}><div><strong>{ready ? "시험 수집 완료" : "태그 요청을 저장했습니다"}</strong><p>{ready ? "채널별로 잡힌 건수를 확인해 주세요." : "다음 수집 때 채널별 건수를 확인합니다."}</p></div></div>
    <section className="card stack accrual pulse-accrual"><h2>요청 진행</h2><ol>
      <li><strong>{formatDate(request.requestedAt, "time")}</strong><span>요청 저장 완료</span></li>
      <li className={ready ? undefined : "next-accrual"}><strong>{ready ? formatDate(request.checkedAt, "time") || "수집 완료" : "다음 수집"}</strong><span>{ready ? "시험 수집 완료" : "시험 수집"}</span></li>
      <li className={ready ? "next-accrual" : undefined}><strong>{ready ? "지금 확인" : "수집 이후"}</strong><span>잡힌 건수 확인</span></li>
      <li><strong>건수 검토 이후</strong><span>태그 켜기</span></li>
    </ol><div className="actions"><Link className="btn alt" href={root + "/summary"}>이미 켜진 태그 요약 보기</Link><Link className="btn" href={base + "/check"}>시험 수집 결과 보기</Link></div></section>
  </>;
  if (screen === "enable" && ready) return <>
    <Steps current={3} /><Title title="태그" description={project.name + " · #" + tag} />
    <section className="card stack"><h2>시험 건수</h2><Counts counts={request.counts} targets={targets} compact /></section>
    <Confirm tag={tag} project={project.name} deleting={false} back={base + "/check"} busy={busy} error={error} submit={() => void save("enable", tag)} />
  </>;
  return <>
    <Steps current={request.phase === "pending" || failed ? 1 : 2} failed={failed} /><Title title={failed ? "시험 수집 실패" : "잡힌 건수를 확인해 주세요"} description={<>{ "#" + tag} · {formatDate(request.checkedAt, "time") || <Missing />}</>} />
    <div className="grid pulse-form">
      <section className="card stack"><h2>채널별로 잡힌 건수</h2><Counts counts={request.counts} targets={targets} /></section>
      <section className="card stack"><Mark name={ready ? "check" : "calendar"} tone={ready ? "good" : undefined} />
        <h2>{request.phase === "failed" ? "시험 수집 실패" : request.checkedAt ? "시험 수집 완료" : "시험 수집 대기"}</h2>
        <p>페이스북·틱톡은 주간 사람 표본이라 태그 건수를 따로 잡지 않습니다.</p>
        {ready && <Link className="btn" href={base + "/enable"}>태그 켜기 확인</Link>}
        <Link className="btn alt" href={request.phase === "failed" ? root + "/tags/new" : base + "/pending"}>{request.phase === "failed" ? "다시 요청하기" : "요청 다시 보기"}</Link>
      </section>
    </div>
  </>;
}

export function TagFlowPage({ params, screen, fromAdmin = false }: { params: Promise<{ id: string; tagId?: string }>; screen: Screen; fromAdmin?: boolean }) {
  const { id: segment, tagId } = use(params);
  const id = decodePathSegment(segment);
  const tag = tagName(decodePathSegment(tagId ?? "").replace(/^@/, ""));
  return <ProjectData key={id} id={id}>{(detail) => <Flow key={screen + ":" + tag} detail={detail} screen={screen} tag={tag} fromAdmin={fromAdmin} />}</ProjectData>;
}
