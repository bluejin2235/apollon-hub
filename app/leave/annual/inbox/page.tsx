"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import {
  BirthdayReviewView,
  ChangeReviewView,
  InboxDoneView,
  InboxListView,
  SickReviewView,
  TAB_NAMES,
  WeekendReviewView,
  type ChangeMethod,
  type InboxData,
  type InboxTab
} from "@/components/leave-annual/inbox-views";
import { addDays } from "@/lib/leave/calc";

type Done = { rejected: boolean; title: string; sub: string; steps: { h: string; s: string; ok: boolean }[] };
const EMPTY: InboxData = { birthday: [], sick: [], congrats: [], weekendRequest: [], weekendReport: [], changes: [] };
const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

function Inner() {
  const { data } = useAnnual();
  const [inbox, setInbox] = useState<InboxData>(EMPTY);
  const [forbidden, setForbidden] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<InboxTab>("birthday");
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [sickDays, setSickDays] = useState("");
  const [annualDays, setAnnualDays] = useState("");
  const [met, setMet] = useState(false);
  const [method, setMethod] = useState<ChangeMethod>("change");
  const [newDate, setNewDate] = useState<string | null>(null);
  const [ym, setYm] = useState<[number, number] | null>(null);
  useCrumb(done ? "처리 완료" : open ? `${TAB_NAMES[tab]} 처리` : "대표 승인함");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/leave/admin/inbox", { credentials: "same-origin" });
      if (res.status === 403) return setForbidden(true);
      if (!res.ok) return setLoadFailed(true);
      setInbox((await res.json()) as InboxData);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!data) return null;
  if (forbidden) return <p className="card">대표만 볼 수 있는 화면입니다.</p>;
  const cur = ym ?? [+data.asOf.slice(0, 4), +data.asOf.slice(5, 7)];

  const reset = () => {
    setOpen(null);
    setNote("");
    setError(null);
    setMet(false);
    setNewDate(null);
    setMethod("change");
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
    const r = await fn();
    setBusy(false);
    if (typeof r === "string") return setError(r);
    setDone(r);
  }
  const mailStep = { h: "본인에게 결과 메일", s: "연차대장 오픈 뒤 발송 · 미리보기 단계", ok: false };

  /* ---------- 화면 ---------- */
  if (done) return <InboxDoneView {...done} onBack={back} />;

  if (open && tab === "birthday") {
    const item = inbox.birthday.find((x) => x.id === open);
    if (item) {
      const decide = (approve: boolean) =>
        void run(async () => {
          const r = await call("/api/leave/birthday/decide", { method: "POST", body: JSON.stringify({ id: item.id, action: approve ? "approve" : "reject", note }) });
          if (!r.ok) return String(r.d.error ?? "처리하지 못했습니다");
          return { rejected: !approve, title: approve ? "생일 반차를 승인했어요" : "생일 반차를 반려했어요", sub: `${item.name} 님의 신청을 처리했습니다.`, steps: [{ h: approve ? "승인 처리" : "반려 처리", s: "처리됨", ok: true }, ...(approve ? [{ h: "노션 통합 캘린더 등록", s: r.d.notion === "created" ? "등록됨" : "등록 대기 (처리는 끝났습니다)", ok: r.d.notion === "created" }] : []), mailStep] };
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
              const r = await call("/api/leave/admin/sick", { method: "PATCH", body: JSON.stringify({ id: item.id, annualDays: Number(annualDays), sickDays: Number(sickDays) }) });
              if (!r.ok) return String(r.d.error ?? "처리하지 못했습니다");
              return { rejected: false, title: "병가를 최종 승인했어요", sub: `${item.name} 님 · 병가 ${sickDays}일 + 연차 ${annualDays}일`, steps: [{ h: "최종 승인", s: "처리됨", ok: true }, { h: "연차대장·노션 반영", s: r.d.notion === "failed" ? "노션 반영 대기" : "반영됨", ok: r.d.notion !== "failed" }, mailStep] };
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
      const decide = (approve: boolean) =>
        void run(async () => {
          const action = rep ? (approve ? "approve_report" : "reject_report") : approve ? "approve" : "reject";
          const r = await call(`/api/leave/weekend/${item.id}`, { method: "POST", body: JSON.stringify({ action, note: approve ? "" : note }) });
          if (!r.ok) return String(r.d.error ?? "처리하지 못했습니다");
          return { rejected: !approve, title: `${rep ? "휴일 근무 보고를" : "휴일 근무 신청을"} ${approve ? "승인" : "반려"}했어요`, sub: `${item.name} 님 · ${item.project}`, steps: [{ h: approve ? "승인 처리" : "반려 처리", s: "처리됨", ok: true }, ...(rep && approve ? [{ h: "리프레시 부여", s: "부여됨", ok: true }] : []), { h: rep ? "본인에게 결과 메일" : "신청자·에스브이·시디·조직장 결과 메일", s: "발송 대기 · 연차대장 오픈 뒤 발송", ok: false }] };
        });
      return <WeekendReviewView kind={rep ? "report" : "request"} item={item} note={note} onNote={setNote} busy={busy} error={error} onApprove={() => decide(true)} onReject={() => decide(false)} onBack={back} />;
    }
  }
  if (open && tab === "changes") {
    const item = inbox.changes.find((x) => x.id === open);
    if (item) {
      const submit = () =>
        void run(async () => {
          let newStart: string | null = null;
          if (method === "change") {
            if (!newDate) return "바꿀 날짜를 골라 주세요";
            const span = item.endOn && item.startOn ? diffDays(item.startOn, item.endOn) : 0;
            const body: Record<string, unknown> = { id: item.requestId, leaveType: item.leaveType, startOn: newDate, endOn: item.leaveType === "annual" ? addDays(newDate, span) : newDate, negativeConsent: true };
            const r = await call("/api/leave/requests", { method: "PATCH", body: JSON.stringify(body) });
            if (!r.ok) return String(r.d.error ?? "날짜를 바꾸지 못했습니다");
            newStart = newDate;
          } else if (method === "cancel") {
            const r = await call(`/api/leave/requests?id=${item.requestId}`, { method: "DELETE" });
            if (!r.ok) return String(r.d.error ?? "취소하지 못했습니다");
          }
          const c = await call("/api/leave/admin/change", { method: "POST", body: JSON.stringify({ id: item.id, result: method === "change" ? "changed" : method === "cancel" ? "cancelled" : "rejected", note, newStartOn: newStart }) });
          if (!c.ok) return String(c.d.error ?? "요청을 닫지 못했습니다");
          const t = method === "change" ? "휴가 날짜를 바꿨어요" : method === "cancel" ? "휴가를 취소했어요" : "수정 요청을 거절했어요";
          return { rejected: method === "reject", title: t, sub: `${item.name} 님의 지난 휴가 수정 요청을 처리했습니다.`, steps: [{ h: method === "change" ? "날짜 변경" : method === "cancel" ? "취소 처리" : "거절 처리", s: "처리됨", ok: true }, mailStep] };
        });
      return <ChangeReviewView item={item} data={data} method={method} onMethod={setMethod} ym={cur as [number, number]} onMonth={(y, m) => setYm([y, m])} newDate={newDate} onPick={setNewDate} note={note} onNote={setNote} busy={busy} error={error} onSubmit={submit} onBack={back} />;
    }
  }
  return <InboxListView data={inbox} loadFailed={loadFailed} tab={tab} onTab={(t) => (setTab(t), reset())} onOpen={pick} />;
}

/** 대표 승인함 (순서도 대표 승인): 생일 예외 · 병가 최종 · 휴일 근무 사전/보고 · 지난 휴가 수정 요청 */
export default function InboxPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
