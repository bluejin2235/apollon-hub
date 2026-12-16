"use client";

import { useMemo, useState } from "react";
import { Minus } from "lucide-react";
import { Avatar } from "@/components/org/avatar";
import { unitOptions } from "@/components/settings-v2/members-screen";
import { Notice, ScreenTitle, dangerBtn, ghostBtn, inputCls, primaryBtn } from "@/components/settings-v2/ui";
import { buildOrgTree } from "@/lib/org/build-tree";
import { leaderLabel } from "@/lib/org/leader";
import { memberCountOfPart } from "@/lib/org/types";
import { authedFetch, readApiError, useOrgDirectory } from "@/lib/org/use-directory";

type EditorMode = "add-part" | "add-team" | "rename" | null;

/** 조직도 관리 — 왼쪽 나무(파트 → 팀), 오른쪽 선택한 팀의 사람. 추가 · 수정 · 삭제 · 사람 배정을 한 화면에서. */
export function OrgAdminScreen() {
  const { directory, loading, error, reload } = useOrgDirectory(true, { admin: true });
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<EditorMode>(null);
  const [draft, setDraft] = useState("");
  const [assignId, setAssignId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const tree = useMemo(() => (directory ? buildOrgTree(directory) : []), [directory]);
  const unit = directory?.units.find((candidate) => candidate.id === selected) ?? null;
  const parentOfSelected = unit?.parent_id ? directory?.units.find((candidate) => candidate.id === unit.parent_id) ?? null : null;
  const isPart = Boolean(unit && unit.parent_id === null);
  const members = (directory?.members ?? []).filter((member) => member.status !== "퇴사" && !member.departed && member.org_unit_id === selected);
  const others = (directory?.members ?? []).filter((member) => member.status !== "퇴사" && !member.departed && member.org_unit_id !== selected);

  const call = async (input: RequestInfo, init: RequestInit, okText: string) => {
    setBusy(true);
    setMessage(null);
    const res = await authedFetch(input as string, { ...init, headers: { "Content-Type": "application/json" } });
    setBusy(false);
    if (!res.ok) {
      setMessage({ tone: "error", text: await readApiError(res, "처리에 실패했습니다.") });
      return false;
    }
    setMessage({ tone: "ok", text: okText });
    await reload();
    return true;
  };

  const submitEditor = async () => {
    const name = draft.trim();
    if (!name) return;
    if (mode === "add-part") {
      await call("/api/admin/org-units", { method: "POST", body: JSON.stringify({ name, parent_id: null }) }, "파트를 추가했습니다.");
    } else if (mode === "add-team") {
      const partId = isPart ? selected : unit?.parent_id;
      await call("/api/admin/org-units", { method: "POST", body: JSON.stringify({ name, parent_id: partId }) }, "팀을 추가했습니다.");
    } else if (mode === "rename" && selected) {
      await call("/api/admin/org-units", { method: "PATCH", body: JSON.stringify({ id: selected, name }) }, "이름을 바꿨습니다.");
    }
    setMode(null);
    setDraft("");
  };

  const move = (memberId: string, unitId: string | null) =>
    call(`/api/admin/members/${memberId}`, { method: "PATCH", body: JSON.stringify({ org_unit_id: unitId }) }, "옮겼습니다.");

  return (
    <>
      <ScreenTitle>조직도 관리</ScreenTitle>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {loading && !directory ? <p className="text-sm text-slate-500">불러오는 중…</p> : null}
      {directory && !directory.orgReady ? (
        <Notice tone="warn">조직도 표가 아직 DB에 준비되지 않아 지금은 보기만 됩니다. (준비되면 여기서 파트 · 팀을 만들고 사람을 배정합니다.)</Notice>
      ) : null}

      {directory ? (
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap gap-2">
              <button type="button" className={primaryBtn} disabled={!directory.orgReady || busy} onClick={() => { setMode("add-part"); setDraft(""); }}>
                + 파트
              </button>
              <button type="button" className={ghostBtn} disabled={!directory.orgReady || busy || !unit} onClick={() => { setMode("add-team"); setDraft(""); }}>
                + 팀
              </button>
              <button type="button" className={ghostBtn} disabled={!directory.orgReady || busy || !unit} onClick={() => { setMode("rename"); setDraft(unit?.name ?? ""); }}>
                수정
              </button>
              <button
                type="button"
                className={dangerBtn}
                disabled={!directory.orgReady || busy || !unit}
                onClick={() => {
                  if (unit && window.confirm(`「${unit.name}」을(를) 삭제할까요?`)) {
                    void call("/api/admin/org-units", { method: "DELETE", body: JSON.stringify({ id: unit.id }) }, "삭제했습니다.").then((ok) => {
                      if (ok) setSelected(null);
                    });
                  }
                }}
              >
                삭제
              </button>
            </div>

            {mode ? (
              <div className="mb-3 flex gap-2">
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={mode === "add-part" ? "새 파트 이름" : mode === "add-team" ? "새 팀 이름" : "새 이름"}
                  className={inputCls}
                  maxLength={40}
                  autoFocus
                />
                <button type="button" className={primaryBtn} onClick={() => void submitEditor()} disabled={busy || !draft.trim()}>
                  확인
                </button>
                <button type="button" className={ghostBtn} onClick={() => setMode(null)}>
                  취소
                </button>
              </div>
            ) : null}

            <ul className="space-y-1">
              {tree.map((part) => (
                <li key={part.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(part.id)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-bold ${selected === part.id ? "bg-apollon-50 text-apollon-700" : "text-slate-900 hover:bg-slate-50"}`}
                  >
                    <Minus size={12} className="text-slate-400" />
                    {part.name}
                    <span className="font-normal text-slate-500">({memberCountOfPart(part)})</span>
                  </button>
                  <ul className="ml-5 space-y-0.5">
                    {part.teams.map((team) => (
                      <li key={team.id}>
                        <button
                          type="button"
                          onClick={() => setSelected(team.id)}
                          className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${selected === team.id ? "bg-apollon-50 font-semibold text-apollon-700" : "text-slate-800 hover:bg-slate-50"}`}
                        >
                          {team.name}
                          <span className="text-slate-500">({team.members.length})</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            {unit ? (
              <>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900">{unit.name}</h2>
                  {parentOfSelected ? (
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">상위: {parentOfSelected.name}</span>
                  ) : null}
                </div>
                <p className="mb-3 text-xs text-slate-500">구성원 {members.length}명 · 아래에서 다른 팀으로 옮길 수 있음</p>
                <ul className="divide-y divide-slate-100">
                  {members.map((member) => (
                    <li key={member.id} className="flex items-center gap-3 py-2.5">
                      <Avatar name={member.name} photoUrl={member.photo_url} sizeClass="h-8 w-8" textClass="text-xs" />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="font-semibold text-slate-900">{member.name}</span>
                        <span className="ml-2 text-slate-600">{member.job_title ?? ""}</span>
                        {leaderLabel(member, directory.units) ? <span className="ml-2 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800">{leaderLabel(member, directory.units)}</span> : null}
                      </span>
                      <select
                        aria-label={`${member.name} 다른 팀으로 이동`}
                        className="max-w-[9.5rem] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        value=""
                        disabled={busy}
                        onChange={(event) => {
                          if (event.target.value) void move(member.id, event.target.value);
                        }}
                      >
                        <option value="">이동…</option>
                        {unitOptions(directory.units)
                          .filter((option) => option.id !== selected)
                          .map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                      </select>
                    </li>
                  ))}
                  {members.length === 0 ? <li className="py-3 text-sm text-slate-500">아직 배정된 구성원이 없습니다.</li> : null}
                </ul>

                <div className="mt-3 flex gap-2">
                  <select value={assignId} onChange={(event) => setAssignId(event.target.value)} className={inputCls} aria-label="배정할 구성원">
                    <option value="">+ 구성원 배정…</option>
                    {others.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} {member.job_title ? `(${member.job_title})` : ""}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={primaryBtn}
                    disabled={busy || !assignId || !selected}
                    onClick={() => void move(assignId, selected).then(() => setAssignId(""))}
                  >
                    배정
                  </button>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">왼쪽에서 파트나 팀을 고르면 사람이 보입니다.</p>
            )}
            {message ? (
              <div className="mt-3">
                <Notice tone={message.tone}>{message.text}</Notice>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  );
}
