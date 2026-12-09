"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { STATUS_STYLE, SampleBanner, daysLabel, fmtDate, pulseJson, ratioText, usePulse } from "@/lib/online-pulse/client";
import { CHANNEL_LABEL, STATUS_ORDER, type PulseChannel, type PulseStatus } from "@/lib/online-pulse/types";

const FILTERS: ("전체" | PulseStatus)[] = ["전체", "준비", "수집 중", "곧 종료", "종료", "참고", "설정 오류"];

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

  const split = (s: string) => s.split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
  const base = split(baseTags);
  const work = split(workTags);
  const periodOk = Boolean(openDate && start && end && end > start);
  const step1Ok = name.trim().length > 0 && periodOk;
  const igNeedsTag = channels.includes("instagram") && base.length + work.length === 0;

  const toggle = (c: PulseChannel) => setChannels((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  async function submit() {
    setBusy(true);
    setErr(null);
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
    setBusy(false);
    if (!r.ok) {
      setErr(r.data.error ?? "만들지 못했습니다.");
      return;
    }
    onDone();
  }

  const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500";
  const labels = ["기본", "태그", "채널 · 사람", "확인"];

  return (
    <div className="rounded-xl border-2 border-blue-200 bg-white p-4">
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
            <div className="grid gap-3 sm:grid-cols-3">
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
            <p className="text-xs text-amber-700">인스타는 계정당 최근 7일 고유 태그 30개까지만 조회합니다. 지금 {base.length + work.length}개 · 남은 칸은 관리 메뉴에서 봅니다.</p>
          </>
        ) : null}
        {step === 3 ? (
          <>
            <div>
              <label className="text-xs font-semibold text-slate-600">채널</label>
              <div className="mt-1 flex flex-wrap gap-2">
                {(["instagram", "naver", "youtube"] as PulseChannel[]).map((c) => (
                  <button key={c} type="button" onClick={() => toggle(c)} className={`rounded-full border px-3 py-1 text-xs font-medium ${channels.includes(c) ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-300 text-slate-600"}`}>
                    {CHANNEL_LABEL[c]}
                  </button>
                ))}
                {["틱톡", "X"].map((c) => (
                  <span key={c} className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs text-slate-400" title="1차 제외">{c}</span>
                ))}
              </div>
              {igNeedsTag ? <p className="mt-1 text-xs text-rose-600">인스타를 고르면 태그가 하나는 있어야 합니다 (이전 단계).</p> : null}
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">관리자 회사 메일 <span className="font-normal text-slate-400">(쉼표로 구분 · 비우면 내 메일)</span></label>
              <input className={input} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="name@apollonworks.com" />
              <p className="mt-1 text-xs text-slate-400">알림(종료 14일 전 · 급상승)은 회사 메일로 갑니다. 화면에는 가린 값(t***@…)만 보입니다.</p>
            </div>
          </>
        ) : null}
        {step === 4 ? (
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            <p className="font-semibold">{name}</p>
            <p className="mt-1 text-xs">오픈 {openDate} · 수집 {start} ~ {end}</p>
            <p className="mt-1 text-xs">채널 {channels.map((c) => CHANNEL_LABEL[c]).join(" · ")} · 기준선 태그 {base.length} · 작품 태그 {work.length}</p>
            <p className="mt-2 text-xs text-slate-500">
              「만들기」를 누르면 요청이 저장되고, 회사 PC가 다음 수집 때 가져가 반영합니다. 그때까지 목록에 <b>반영 대기</b>로 보입니다.
            </p>
          </div>
        ) : null}
      </div>

      {err ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p> : null}
      <div className="mt-4 flex gap-2">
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
            {busy ? "저장 중…" : "만들기"}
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
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("전체");
  const [q, setQ] = useState("");
  const [wizard, setWizard] = useState(false);
  const [reqs, setReqs] = useState<ReqRow[]>([]);

  useEffect(() => {
    if (sp.get("new") === "1" && role === "admin") setWizard(true);
  }, [sp, role]);

  useEffect(() => {
    if (role !== "admin") return;
    void pulseJson<{ requests: ReqRow[] }>("/api/online-pulse/requests").then((r) => setReqs(r.data.requests ?? []));
  }, [role, wizard]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { 전체: file?.projects.length ?? 0 };
    for (const p of file?.projects ?? []) c[p.status] = (c[p.status] ?? 0) + 1;
    return c;
  }, [file]);

  const rows = useMemo(() => {
    const list = (file?.projects ?? []).filter((p) => (filter === "전체" || p.status === filter) && p.name.includes(q.trim()));
    return [...list].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
  }, [file, filter, q]);

  if (loading) return <p className="text-sm text-slate-400">불러오는 중…</p>;
  if (error || !file) return <p className="text-sm text-rose-600">{error ?? "데이터가 없습니다."}</p>;

  const pending = reqs.filter((r) => r.status === "pending");
  const failedReq = reqs.filter((r) => r.status === "failed");

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <SampleBanner source={source} />
      <div className="flex items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="프로젝트 찾기" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500" />
        {role === "admin" ? (
          <button onClick={() => setWizard(true)} className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">+ 새 프로젝트</button>
        ) : null}
      </div>

      {wizard ? (
        <Wizard
          onClose={() => {
            setWizard(false);
            router.replace("/online-pulse/projects");
          }}
          onDone={() => {
            setWizard(false);
            router.replace("/online-pulse/projects");
            reload();
          }}
        />
      ) : null}
      {pending.length > 0 ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          반영 대기 {pending.length}건: {pending.map((r) => `${r.project_id}(${r.kind === "create_project" ? "만들기" : "종료일 변경"})`).join(" · ")} — 회사 PC가 다음 수집 때 가져가 반영합니다.
        </div>
      ) : null}
      {failedReq.length > 0 ? (
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          반영 실패: {failedReq.map((r) => `${r.project_id} — ${r.error ?? "이유 없음"}`).join(" · ")}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-xs font-medium ${filter === f ? "bg-blue-100 font-bold text-blue-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
            {f} {counts[f] ?? 0}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-800 text-xs text-white">
            <tr>
              {["프로젝트", "상태", "수집 기간", "채널", "○배", "마지막 수집 성공", "관리자"].map((h) => (
                <th key={h} className="px-3 py-2 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const r = ratioText(p);
              const failedNow = p.lastFailedAt && (!p.lastCollectedAt || p.lastFailedAt > p.lastCollectedAt);
              return (
                <tr key={p.id} className="border-t border-slate-100 align-top hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <Link href={`/online-pulse/projects/${encodeURIComponent(p.id)}`} className="font-bold text-slate-900 hover:underline">{p.name}</Link>
                    <div className="text-xs text-slate-400">{p.readOnly ? "읽기 전용" : `태그 ${p.tagCount}`}</div>
                  </td>
                  <td className="px-3 py-2"><span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[p.status]}`}>{p.status}</span></td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {p.collectStart ? `${p.collectStart} ~ ${fmtDate(p.collectEnd)}` : p.status === "참고" ? "옛 설정으로 수집" : "—"}
                    <div className="text-slate-400">{daysLabel(p)}</div>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">{p.channels.map((c) => CHANNEL_LABEL[c]).join(" · ") || "—"}</td>
                  <td className="px-3 py-2">
                    <b className="text-base text-blue-600">{r.text}</b>
                    {r.provisional ? <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-700">잠정 {r.weeks}주</span> : null}
                    {p.ratioToBaseline.value == null && p.ratioToBaseline.reason ? <div className="text-[11px] text-slate-400">{p.ratioToBaseline.reason}</div> : null}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {failedNow ? <span className="mr-1 rounded bg-rose-100 px-1.5 py-0.5 text-rose-700">어제 실패</span> : null}
                    {fmtDate(p.lastCollectedAt)}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-500">{p.admins.length ? p.admins.join(", ") : "—"}</td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-10 text-center text-sm text-slate-400">조건에 맞는 프로젝트가 없습니다.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {rows.some((p) => p.status === "설정 오류") ? (
        <div className="space-y-1 text-xs text-rose-700">
          {rows.filter((p) => p.status === "설정 오류").map((p) => (
            <p key={p.id}>{p.name}: {(p.errors ?? ["설정을 확인하세요"]).join(" / ")}{role === "admin" ? "" : " — 관리자에게 알려 주세요"}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function OnlinePulseProjectsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-400">불러오는 중…</p>}>
      <ListInner />
    </Suspense>
  );
}
