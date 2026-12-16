"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Badge, formatDate, Missing, SampleBadge, Title, ValueLegend } from "@/components/online-pulse-ui/base";
import { projectHref } from "@/components/online-pulse-ui/cards";
import { pulseJson, usePulse } from "@/lib/online-pulse/client";
import { useEscClose } from "@/lib/ui/use-esc-close";
import { STATUS_ORDER, type PulseChannel, type PulseProjectSummary } from "@/lib/online-pulse/types";

type ReqRow = { id: string; kind: string; project_id: string; status: string; error: string | null };

function Wizard({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [openDate, setOpenDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [baseTags, setBaseTags] = useState("");
  const [workTags, setWorkTags] = useState("");
  const [channels, setChannels] = useState<PulseChannel[]>(["instagram", "naver"]);
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEscClose(onClose, !busy); // Esc 는 [닫기]와 같다 (저장 중에는 막음)

  const split = (s: string) => s.split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
  const base = split(baseTags);
  const work = split(workTags);
  const periodOk = Boolean(openDate && start && end && end > start);
  const step1Ok = name.trim().length > 0 && periodOk;
  const igNeedsTag = channels.includes("instagram") && base.length + work.length === 0;

  const channelLabel = (c: PulseChannel) => c === "youtube" ? "유튜브" : c === "instagram" ? "인스타그램" : "네이버";

  const toggle = (c: PulseChannel) => setChannels((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const r = await pulseJson<{ error?: string }>("/api/online-pulse/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "create_project",
          project: {
            name: name.trim(),
            openDate,
            collectStart: start,
            collectEnd: end,
            baselineTags: base,
            workTags: work,
            channels,
            adminEmails: split(emails)
          }
        })
      });
      if (!r.ok) {
        setErr("프로젝트를 만들지 못했습니다.");
        return;
      }
      onDone();
    } catch {
      setErr("프로젝트를 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500";
  const labels = ["기본", "태그", "채널 · 사람", "확인"];

  return (
    <div className="pulse-wizard rounded-xl border-2 border-blue-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-slate-900">새 프로젝트 만들기</h3>
        <button onClick={onClose} className="text-xs text-slate-500 hover:underline">닫기</button>
      </div>
      <ol className="mt-3 flex gap-2 text-xs">
        {labels.map((l, i) => (
          <li key={l} className={`flex-1 rounded-lg border px-2 py-1.5 ${step === i + 1 ? "border-blue-500 bg-blue-50 font-bold text-blue-700" : i + 1 < step ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-400"}`}>
            {i + 1} {l}
          </li>
        ))}
      </ol>

      <div className="mt-4 space-y-3">
        {step === 1 ? (
          <>
            <div>
              <label className="text-xs font-semibold text-slate-600">프로젝트 이름</label>
              <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 군원로 라이트쇼" />
            </div>
            <div className="pulse-wizard-dates grid gap-3 sm:grid-cols-3">
              {([["오픈일", openDate, setOpenDate], ["수집 시작", start, setStart], ["수집 끝 (끝나면 자동 종료)", end, setEnd]] as const).map(([l, v, set]) => (
                <div key={l}>
                  <label className="text-xs font-semibold text-slate-600">{l}</label>
                  <input type="date" className={input} value={v} onChange={(e) => set(e.target.value)} />
                </div>
              ))}
            </div>
            <p className={`text-xs ${start && end && end <= start ? "text-rose-600" : "text-slate-400"}`}>
              기간은 기본값이 없습니다. 직접 정해야 다음으로 갑니다. 끝 날짜(한국 기준) 다음 날 0시에 자동으로 종료됩니다.
            </p>
          </>
        ) : null}
        {step === 2 ? (
          <>
            <div>
              <label className="text-xs font-semibold text-slate-600">기준선 태그 <span className="font-normal text-slate-400">(오픈 전부터 · 장소·지역, 쉼표로 구분)</span></label>
              <input className={input} value={baseTags} onChange={(e) => setBaseTags(e.target.value)} placeholder="군원로, 군원로산책" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">작품 태그 <span className="font-normal text-slate-400">(오픈 뒤 생김)</span></label>
              <input className={input} value={workTags} onChange={(e) => setWorkTags(e.target.value)} placeholder="군원로라이트쇼" />
            </div>
            <p className="text-xs text-amber-700">인스타그램는 계정당 최근 7일 고유 태그 30개까지만 조회합니다. 지금 {base.length + work.length}개 · 남은 칸은 관리 메뉴에서 봅니다.</p>
          </>
        ) : null}
        {step === 3 ? (
          <>
            <div>
              <label className="text-xs font-semibold text-slate-600">채널</label>
              <div className="mt-1 flex flex-wrap gap-2">
                {(["instagram", "naver", "youtube"] as PulseChannel[]).map((c) => (
                  <button key={c} type="button" onClick={() => toggle(c)} className={`rounded-full border px-3 py-1 text-xs font-medium ${channels.includes(c) ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-300 text-slate-600"}`}>
                    {channelLabel(c)}
                  </button>
                ))}
                {["페이스북", "틱톡"].map((c) => (
                  <span key={c} className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs text-slate-400" title="1차 제외">{c}</span>
                ))}
              </div>
              {igNeedsTag ? <p className="mt-1 text-xs text-rose-600">인스타그램를 고르면 태그가 하나는 있어야 합니다 (이전 단계).</p> : null}
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">관리자 회사 메일 <span className="font-normal text-slate-400">(쉼표로 구분 · 비우면 내 메일)</span></label>
              <input className={input} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="회사 메일 주소" />
              <p className="mt-1 text-xs text-slate-400">알림(종료 14일 전 · 급상승)은 회사 메일로 갑니다. 화면에는 가린 값(일부 가림)만 보입니다.</p>
            </div>
          </>
        ) : null}
        {step === 4 ? (
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            <p className="font-semibold">{name}</p>
            <p className="mt-1 text-xs">오픈 {openDate} · 수집 {start} ~ {end}</p>
            <p className="mt-1 text-xs">채널 {channels.map(channelLabel).join(" · ")} · 기준선 태그 {base.length} · 작품 태그 {work.length}</p>
            <p className="mt-2 text-xs text-slate-500">
              「만들기」를 누르면 요청이 저장되고, 사내 수집기가 다음 수집 때 가져가 반영합니다. 그때까지 목록에 <b>반영 대기</b>로 보입니다.
            </p>
          </div>
        ) : null}
      </div>

      {err ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p> : null}
      <div className="pulse-wizard-actions mt-4 flex gap-2">
        {step > 1 ? (
          <button onClick={() => setStep(step - 1)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600">이전</button>
        ) : null}
        {step < 4 ? (
          <button
            onClick={() => setStep(step + 1)}
            disabled={(step === 1 && !step1Ok) || (step === 3 && (channels.length === 0 || igNeedsTag))}
            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            다음
          </button>
        ) : (
          <button onClick={() => void submit()} disabled={busy} className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white disabled:bg-slate-300">
            {busy ? "저장 중" : "만들기"}
          </button>
        )}
      </div>
    </div>
  );
}

function ListInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const { file, source, role, loading, error, reload } = usePulse();
  const [query, setQuery] = useState("");
  const [reqs, setReqs] = useState<ReqRow[]>([]);
  const wizard = role === "admin" && sp.get("new") === "1";

  useEffect(() => {
    if (role !== "admin") return;
    const controller = new AbortController();
    void pulseJson<{ requests: ReqRow[] }>("/api/online-pulse/requests", { signal: controller.signal })
      .then((response) => { if (response.ok) setReqs(response.data.requests ?? []); })
      .catch(() => {});
    return () => controller.abort();
  }, [role, wizard]);

  const projects = file?.projects ?? [];
  const search = query.trim().toLocaleLowerCase("ko-KR");
  const rows = projects.filter((project) => project.name.toLocaleLowerCase("ko-KR").includes(search))
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
  const baselineWords = file?.baselineWords ?? [];
  const matchingWords = baselineWords.filter((name) => name.toLocaleLowerCase("ko-KR").includes(search));
  const pending = reqs.filter((request) => request.status === "pending");
  const failed = reqs.filter((request) => request.status === "failed");
  const close = () => router.replace("/online-pulse/projects");
  const repValue = (project: PulseProjectSummary) => {
    const value = project.interestCalculation?.value ?? project.ratioToBaseline.value;
    return value == null ? undefined : value.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
  };
  const noData = projects.filter((project) => project.status !== "종료" && repValue(project) === undefined);

  return (
    <>
      <ValueLegend />
      <Title title="프로젝트 목록" description="프로젝트와 비교 기준어의 최근 검색 관심을 확인합니다."
        action={role === "admin" && !wizard && source === "live" ? <Link className="btn alt" href="/online-pulse/projects?new=1">+ 새 프로젝트</Link> : undefined} />
      {wizard ? <Wizard onClose={close} onDone={() => { close(); reload(); }} /> : null}
      {pending.length ? <p className="upcoming" role="status">반영 대기 {pending.length}건 · 다음 수집 때 반영합니다.</p> : null}
      {failed.length ? <p className="upcoming" role="alert">반영 실패 {failed.length}건 · 관리에서 요청 상태를 확인해 주세요.</p> : null}
      {loading ? <p className="muted" role="status">불러오는 중</p> : error ? <p role="alert">프로젝트를 불러오지 못했습니다.</p> : (
        <>
          <div className="pulse-filter">
            <label htmlFor="search"><strong>프로젝트·기준어 이름</strong></label>
            <input id="search" className="field" type="search" placeholder="이름으로 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
            <span className="row"><Badge tone="good">프로젝트 {projects.length}개{baselineWords.length ? ` · 기준어 ${baselineWords.length}개` : ""}</Badge><SampleBadge source={source} /></span>
          </div>
          {noData.length ? (
            <div className="upcoming between">
              <span className="row"><strong>공개 전 자료가 부족합니다.</strong> <span>{noData.map((project) => project.name).join(" · ")}</span></span>
            </div>
          ) : null}
          <section className="card stack">
            <table className="table">
              <thead><tr><th>이름</th><th>오픈일</th><th>상태</th><th>대표 숫자</th><th /></tr></thead>
              <tbody>
                {rows.map((project) => {
                  const value = repValue(project);
                  const open = formatDate(project.openDate);
                  return (
                    <tr key={project.id} data-project={project.name}>
                      <td><Link className="text-link" href={projectHref(project.id)}><strong>{project.name}</strong></Link></td>
                      <td>{open || <Missing />}</td>
                      <td><Badge tone={project.status === "수집 중" ? "good" : ["곧 종료", "설정 오류"].includes(project.status) ? "warn" : undefined}>{project.status}</Badge></td>
                      <td>{value ? <strong className="accent">{value}배</strong> : <span className="muted small">공개 전 자료 부족</span>}</td>
                      <td><Link className="text-link" href={projectHref(project.id)}>보기</Link></td>
                    </tr>
                  );
                })}
                {matchingWords.map((name) => {
                  const data = file?.baselineCards?.[name];
                  return (
                    <tr key={name} data-project={name}>
                      <td><strong>{name}</strong></td>
                      <td><span className="muted small">네이버 검색 관심 비교</span></td>
                      <td><Badge>기준어</Badge></td>
                      <td>{data?.value != null ? <strong className="accent">{data.value.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}점</strong> : <span className="muted small">자료 없음</span>}</td>
                      <td><Link className="text-link" href={"/online-pulse/compare?" + new URLSearchParams({ 기준어: name, 프로젝트: data?.projectId ?? "" })}>비교에서 보기</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!search && !projects.length && !baselineWords.length ? <p className="muted">프로젝트가 없습니다.</p> : null}
          </section>
          <p className="muted small">값 종류: 올린 값 · 매일 쌓은 값 · 주간 표본</p>
          <p id="no-results" className="muted" hidden={!search || rows.length > 0 || matchingWords.length > 0}>입력한 이름과 일치하는 프로젝트나 기준어가 없습니다.</p>
        </>
      )}
    </>
  );
}

export default function OnlinePulseProjectsPage() {
  return <Suspense fallback={<p className="muted">불러오는 중</p>}><ListInner /></Suspense>;
}
