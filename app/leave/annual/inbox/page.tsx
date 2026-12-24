"use client";

import { fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import {
  BirthdayReviewView,
  ChangeReviewView,
  InboxDoneView,
  InboxListView,
  SickReviewView,
  TAB_NAMES,
  TAB_ORDER,
  WeekendReviewView,
  WEEKEND_TABS,
  type InboxData,
  type InboxTab
} from "@/components/leave-annual/inbox-views";
import { changeHalfFor, shiftChangeEnd, type ChangeHalf, type ChangeResult } from "@/lib/leave/change-request";
import { isAnnualKind, kindForHalf } from "@/lib/leave/ongoing-change";
import { leaveLabel } from "@/components/leave-annual/ledger-ui";
import { fmt, rangeFull } from "@/lib/leave/annual";

type Done = { rejected: boolean; title: string; sub: string; steps: { h: string; s: string; ok: boolean }[] };
const EMPTY: InboxData = { negative: [], birthday: [], sick: [], congrats: [], weekendRequest: [], weekendReport: [], changes: [] };

type LinkedItem = {
  stageLabel?: string | null; approverName?: string | null;
  name: string; startOn?: string; endOn?: string; status: string; project?: string | null; days?: number | null;
  reason?: string | null; note?: string | null; workNote?: string | null; workPlace?: string | null; hours?: number | null;
  previousReportRejectNote?: string | null;
  recognizedHours?: number | null;
  expiresOn?: string | null; annualDays?: number | null; sickDays?: number | null;
};
const STATUS: Record<string, string> = { confirmed: "확정", cancelled: "취소", requested: "승인 대기", approved: "승인", rejected: "반려", reported: "보고 완료", done: "처리 완료", open: "처리 대기", changed: "날짜 변경 완료", report_rejected: "보고 반려", sick_approved: "대표이사 최종 승인" };

function Inner({ linkedId, linkedTab }: { linkedId: string; linkedTab: string }) {
  const { data } = useAnnual();
  const [inbox, setInbox] = useState<InboxData>(EMPTY);
  const [weekendOnly, setWeekendOnly] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<InboxTab>(TAB_ORDER.find((entry) => entry === linkedTab) ?? "changes");
  const [open, setOpen] = useState<string | null>(linkedId || null);
  const [linkedItem, setLinkedItem] = useState<LinkedItem | null>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [sickDays, setSickDays] = useState("");
  const [annualDays, setAnnualDays] = useState("");
  const [met, setMet] = useState(false);
  const [newEnd, setNewEnd] = useState<string | null>(null);
  const [newHalf, setNewHalf] = useState<ChangeHalf | null>(null);
  const [newDate, setNewDate] = useState<string | null>(null);
  const [ym, setYm] = useState<[number, number] | null>(null);
  useCrumb(done ? "메시지함 · 처리 완료" : "메시지함");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const { status, body: payload } = await fetchWithTimeout("/api/leave/admin/inbox", { credentials: "same-origin" }, async (res) => ({
        status: res.status, body: res.ok ? await res.json() as Partial<InboxData> & { weekendOnly?: boolean } : null
      }));
      if (status === 403) return setForbidden(true);
      if (!payload) return setLoadFailed(true);
      const body = { ...EMPTY, ...payload };
      setInbox(body);
      setWeekendOnly(!!payload.weekendOnly);
      if (payload.weekendOnly && !WEEKEND_TABS.some((entry) => entry === linkedTab)) {
        setTab((current) => WEEKEND_TABS.some((entry) => entry === current) ? current : "weekendRequest");
        setOpen(null);
        return;
      }
      const sick = linkedTab === "sick" && body.sick.find((item) => item.id === linkedId);
      if (sick) {
        setAnnualDays("0.00");
        setSickDays(sick.days.toFixed(2));
      }
      const linkedPending = TAB_ORDER.find((entry) => entry === linkedTab);
      if (linkedId && (linkedTab === "weekendReport" || !linkedPendingItem(body, linkedPending, linkedId))) {
        const item = await fetchWithTimeout("/api/leave/admin/inbox?" + new URLSearchParams({ id: linkedId, tab: linkedTab }), { credentials: "same-origin" }, async (response) => {
          if (!response.ok && response.status !== 404) throw new Error();
          return response.ok ? (await response.json()).item as LinkedItem | null : null;
        });
        setLinkedItem(item);
      }
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [linkedId, linkedTab]);
  useEffect(() => {
    void load();
  }, [load]);

  if (forbidden) return <p className="card">메시지함을 볼 권한이 없습니다.</p>;
  if (loading) return <p role="status" className="card">메시지함을 불러오는 중입니다.</p>;
  const change = tab === "changes" ? inbox.changes.find((item) => item.id === open || item.requestId === open) : undefined;
  const reviewDate = change?.newStartOn ?? change?.startOn;
  const calendarDate = reviewDate || data?.asOf || "";
  const cur = ym ?? [+calendarDate.slice(0, 4), +calendarDate.slice(5, 7)];

  const reset = () => {
    setOpen(null);
    setNote("");
    setError(null);
    setMet(false);
    setNewDate(null);
    setNewEnd(null);
    setNewHalf(null);
    setYm(null);
  };
  const back = () => {
    reset();
    setDone(null);
    void load();
  };
  const pick = (id: string) => {
    reset();
    setOpen(id);
    const s = inbox.sick.find((x) => x.id === id);
    if (tab === "sick" && s) {
      setAnnualDays("0.00");
      setSickDays(s.days.toFixed(2));
    }
  };
  async function call(url: string, init: RequestInit): Promise<{ ok: boolean; d: Record<string, unknown> }> {
    const res = await fetch(url, { credentials: "same-origin", ...init, headers: { "Content-Type": "application/json" } });
    const d = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, d };
  }
  async function run(fn: () => Promise<Done | string>) {
    setBusy(true);
    setError(null);
    try {
      const result = await fn();
      if (typeof result === "string") return setError(result);
      setDone(result);
      window.dispatchEvent(new Event("leave-inbox-updated"));
    } catch {
      setError("처리 결과를 확인하지 못했습니다. 메시지함을 다시 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  const mailStep = (result: Record<string, unknown>, h = "본인에게 결과 메일") => ({
    h,
    s: result.mailSent ? (result.mailPreview ? "발송됨 (미리보기: 시험 주소)" : "발송됨")
      : result.mailPreview ? "시험 주소로 발송하지 못했습니다" : "발송되지 않음",
    ok: result.mailSent === true
  });

  /* ---------- 화면 ---------- */
  if (done) return <InboxDoneView {...done} onBack={back} />;

  if (open && (tab === "birthday" || tab === "negative")) {
    const negative = tab === "negative";
    const item = inbox[tab].find((x) => x.id === open);
    if (item) {
      const decide = (approve: boolean) =>
        void run(async () => {
          const r = await call(negative ? "/api/leave/admin/inbox" : "/api/leave/birthday/decide", { method: "POST", body: JSON.stringify({
            id: item.id, action: approve ? "approve" : "reject", note,
            ...(approve && "endOn" in item ? { startOn: item.startOn, endOn: item.endOn, days: item.days } : {})
          }) });
          if (!r.ok) return String(r.d.error ?? "처리하지 못했습니다");
          const notionStatus = r.d.notion === "created" ? "등록됨" : r.d.notion === "skipped" ? "노션 등록은 오픈 뒤" : "노션 등록에 실패했습니다. 대표에게 알려 주세요.";
          return { rejected: !approve, title: (negative ? "마이너스 신청을" : "생일 반차를") + (approve ? " 승인했어요" : " 반려했어요"), sub: `${item.name} 님의 신청을 처리했습니다.`, steps: [{ h: approve ? "승인 처리" : "반려 처리", s: "처리됨", ok: true }, ...(approve ? [{ h: "노션 통합 캘린더 등록", s: notionStatus, ok: r.d.notion === "created" }] : []), mailStep(r.d)] };
        });
      return <BirthdayReviewView item={item} note={note} onNote={setNote} busy={busy} error={error} onApprove={() => decide(true)} onReject={() => decide(false)} onBack={back} />;
    }
  }
  if (open && tab === "sick") {
    const item = inbox.sick.find((x) => x.id === open);
    if (item) {
      return (
        <SickReviewView
          item={item}
          today={today}
          note={note}
          onNote={setNote}
          onReject={() => void run(async () => {
            const r = await call("/api/leave/admin/sick", { method: "PATCH", body: JSON.stringify({ id: item.id, action: "reject", note }) });
            if (!r.ok) return String(r.d.error ?? "반려하지 못했습니다.");
            return { rejected: true, title: "병가 신청을 반려했어요", sub: item.name, steps: [
              { h: "반려 처리", s: "처리됨", ok: true },
              ...(r.d.warning ? [{ h: "연차 이월", s: String(r.d.warning), ok: false }] : []), mailStep(r.d)
            ] };
          })}
          sickDays={sickDays}
          onSick={setSickDays}
          annualDays={annualDays}
          onAnnual={setAnnualDays}
          met={met}
          onMet={setMet}
          busy={busy}
          error={error}
          onViewCert={() =>
            void (async () => {
              const r = await call(`/api/leave/sick-cert?id=${item.id}`, { method: "GET" });
              if (r.ok && r.d.url) window.open(String(r.d.url), "_blank", "noopener");
              else setError(String(r.d.error ?? "열지 못했습니다"));
            })()
          }
          onApprove={() =>
            void run(async () => {
              const split = { id: item.id, annualDays: Number(annualDays), sickDays: Number(sickDays) };
              let r = await call("/api/leave/admin/sick", { method: "PATCH", body: JSON.stringify(split) });
              // 연차로 나눈 일수가 마이너스를 만들면 대표가 「마이너스 승인」을 눌러야 저장된다 (12-23)
              if (!r.ok && r.d.code === "negative_confirm_required" &&
                  window.confirm(`${String(r.d.error ?? "마이너스가 생깁니다.")}\n\n대표 승인으로 마이너스를 허용할까요? (마이너스 승인)`)) {
                r = await call("/api/leave/admin/sick", { method: "PATCH", body: JSON.stringify({ ...split, confirmNegative: true }) });
              }
              if (!r.ok) return String(r.d.error ?? "처리하지 못했습니다");
              const notionStatus = r.d.notion === "updated" ? "반영됨" : r.d.notion === "skipped" ? "노션 등록은 오픈 뒤" : "노션 등록에 실패했습니다. 대표에게 알려 주세요.";
              return { rejected: false, title: "병가를 최종 승인했어요", sub: `${item.name} 님 · 병가 ${sickDays}일 + 연차 ${annualDays}일`, steps: [{ h: "최종 승인", s: "처리됨", ok: true }, { h: "연차대장 반영", s: r.d.warning ? String(r.d.warning) : "반영됨", ok: !r.d.warning }, { h: "노션 통합 캘린더", s: notionStatus, ok: r.d.notion === "updated" }, mailStep(r.d)] };
            })
          }
          onBack={back}
        />
      );
    }
  }
  if (open && (tab === "weekendRequest" || tab === "weekendReport")) {
    const rep = tab === "weekendReport";
    const item = (rep ? inbox.weekendReport : inbox.weekendRequest).find((x) => x.id === open);
    if (item) {
      const first = item.stage === "first";
      const decide = (approve: boolean, recognizedHours?: number) =>
        void run(async () => {
          const decision = approve ? "approve" : "reject";
          const action = !rep ? decision : first ? decision + "_first_report" : decision + "_report";
          const r = await call(`/api/leave/weekend/${item.id}`, { method: "POST", body: JSON.stringify({ action, note: approve ? "" : note, recognizedHours }) });
          if (!r.ok) return String(r.d.error ?? "처리하지 못했습니다");
          const recognition = rep && approve && !first ? [{ h: `인정 ${r.d.recognizedHours}시간`, s: `리프레시 ${fmt(Number(r.d.refreshDays))}`, ok: true }] : [];
          return { rejected: !approve, title: `${rep ? "휴일 근무 보고를" : "휴일 근무 신청을"} ${approve ? "승인" : "반려"}했어요`, sub: `${item.name} 님 · ${item.project}`, steps: [{ h: approve ? "승인 처리" : "반려 처리", s: "처리됨", ok: true }, ...recognition, mailStep(r.d, rep && first && approve ? "대표이사 최종 승인 요청" : rep ? "본인에게 결과 메일" : "신청자와 담당자에게 결과 메일")] };
        });
      const previousRejectNote = rep && linkedTab === tab && open === linkedId ? linkedItem?.previousReportRejectNote : null;
      return (
        <>
          {previousRejectNote != null ? (
            <p className="warning">이전 보고는 반려되었으며, 새 보고는 승인 대기 중입니다.{previousRejectNote ? ` 반려 사유: ${previousRejectNote}` : ""}</p>
          ) : null}
          <WeekendReviewView key={item.id} kind={rep ? "report" : "request"} item={item} note={note} onNote={setNote} busy={busy} error={error} onApprove={(hours) => decide(true, hours)} onReject={() => decide(false)} onBack={back} />
        </>
      );
    }
  }
  if (open && change && data) {
    const start = newDate ?? change.newStartOn ?? "";
    const defaultEnd = shiftChangeEnd(change.newStartOn ?? change.startOn, change.newEndOn ?? change.endOn, start);
    const end = newEnd ?? defaultEnd;
    const half = newHalf ?? change.newHalf ?? changeHalfFor(change.leaveType, change.portion);
    const submit = (result: ChangeResult) => void run(async () => {
      const dates = result === "changed" ? {
        newStartOn: newDate ?? undefined,
        newEndOn: newEnd ?? (newDate && change.newEndOn ? end : undefined),
        newHalf: newHalf ?? undefined
      } : {};
      const response = await call("/api/leave/admin/change", { method: "POST", body: JSON.stringify({
        id: change.id, result, note: result === "rejected" ? note : undefined, ...dates
      }) });
      if (!response.ok) return String(response.d.error ?? "수정 요청을 처리하지 못했습니다.");
      const kind = leaveLabel(change.leaveType);
      const kindChanged = isAnnualKind(change.leaveType) && kindForHalf(half, change.leaveType) !== change.leaveType;
      const datesChanged = start !== change.startOn || end !== change.endOn;
      const what = kindChanged && datesChanged ? "종류 · 날짜" : kindChanged ? "종류" : "날짜";
      const action = result === "changed" ? what + " 변경" : result === "cancelled" ? "취소" : "반려";
      const title = result === "changed" ? kind + " " + what + "를 바꿨어요"
        : result === "cancelled" ? kind + " 취소를 완료했어요" : kind + " 수정 요청을 반려했어요";
      return { rejected: result === "rejected", title, sub: change.name + " 님의 " + kind + " 수정 요청을 처리했습니다.",
        steps: [{ h: action, s: "처리됨", ok: true }, mailStep(response.d)] };
    });
    return <ChangeReviewView item={change} data={data} ym={cur} onMonth={(y, m) => setYm([y, m])}
      start={start} end={end} half={half} onStart={(date) => {
        if (newEnd !== null) setNewEnd(shiftChangeEnd(start, end, date));
        setNewDate(date);
      }} onEnd={setNewEnd} onHalf={setNewHalf} note={note} onNote={setNote} busy={busy} error={error} onSubmit={submit} onBack={back} />;
  }
  if (open && open === linkedId) return (
    <section className="card stack">
      <button type="button" className="text-link back" onClick={back}>메시지함 목록</button>
      <h2>{linkedTab === "confirmed" ? "확정된 연차 신청" : TAB_NAMES[tab] + " 항목"}</h2>
      {linkedItem ? <dl className="facts">
        <div><dt>신청자</dt><dd>{linkedItem.name}</dd></div>
        {linkedItem.startOn && linkedItem.endOn ? <div><dt>기간</dt><dd>{rangeFull(linkedItem.startOn, linkedItem.endOn)}</dd></div> : null}
        <div><dt>상태</dt><dd>{STATUS[linkedItem.status] ?? "처리됨"}</dd></div>
        {linkedItem.approverName ? <div><dt>승인자</dt><dd>{linkedItem.approverName}</dd></div> : null}
        {linkedItem.days != null ? <div><dt>일수</dt><dd>{fmt(linkedItem.days)}</dd></div> : null}
        {linkedItem.reason ? <div><dt>신청 사유</dt><dd>{linkedItem.reason}</dd></div> : null}
        {linkedItem.note ? <div><dt>처리 메모</dt><dd>{linkedItem.note}</dd></div> : null}
        {linkedItem.previousReportRejectNote != null ? <div><dt>이전 보고 반려</dt><dd>{linkedItem.previousReportRejectNote || "반려됨"}</dd></div> : null}
        {linkedItem.workNote ? <div><dt>근무 내용</dt><dd>{linkedItem.workNote}</dd></div> : null}
        {linkedItem.workPlace ? <div><dt>근무 장소</dt><dd>{linkedItem.workPlace}</dd></div> : null}
        {linkedItem.hours != null ? <div><dt>근무 시간</dt><dd>{linkedItem.recognizedHours == null
          ? `보고 ${linkedItem.hours}시간`
          : linkedItem.hours === linkedItem.recognizedHours ? `인정 ${linkedItem.recognizedHours}시간`
          : `보고 ${linkedItem.hours}시간 → 인정 ${linkedItem.recognizedHours}시간`}</dd></div> : null}
        {linkedItem.expiresOn ? <div><dt>리프레시 사용기한</dt><dd>{linkedItem.expiresOn}</dd></div> : null}
        {linkedItem.annualDays != null ? <div><dt>연차</dt><dd>{fmt(linkedItem.annualDays)}</dd></div> : null}
        {linkedItem.sickDays != null ? <div><dt>병가</dt><dd>{fmt(linkedItem.sickDays)}</dd></div> : null}
        {linkedItem.project ? <div><dt>프로젝트</dt><dd>{linkedItem.project}</dd></div> : null}
      </dl> : loadFailed ? <div className="row ledger-controls"><p role="alert">항목을 불러오지 못했습니다.</p><button className="btn alt" type="button" onClick={() => void load()}>다시 불러오기</button></div> : <p role="status">항목을 찾지 못했습니다.</p>}
    </section>
  );
  return <InboxListView data={inbox} today={today} weekendOnly={weekendOnly} loadFailed={loadFailed} onRetry={() => void load()} tab={tab} onTab={(t) => (setTab(t), reset())} onOpen={pick} />;
}

function linkedPendingItem(inbox: InboxData, tab: InboxTab | undefined, id: string) {
  if (!tab) return false;
  if (tab === "changes") return inbox.changes.some((item) => item.id === id || item.requestId === id);
  return inbox[tab].some((item) => item.id === id);
}

function InboxFromQuery() {
  const query = useSearchParams();
  const id = query.get("id") ?? "";
  const tab = query.get("tab") ?? "";
  return <Inner key={tab + ":" + id} linkedId={id} linkedTab={tab} />;
}

/** 대표 메시지함 (순서도 대표 승인): 생일 예외 · 병가 최종 · 휴일 근무 사전/보고 · 지난 휴가 수정 요청 */
export default function InboxPage() {
  return (
    <Suspense fallback={null}>
      <InboxFromQuery />
    </Suspense>
  );
}
