"use client";

import { useEffect, useState, type FormEvent } from "react";
import { addDays, refreshExpiresOn } from "@/lib/leave/calc";
import { validLeaveDate } from "@/lib/leave/edit";
import {
  calculatedRefresh, fields, keys, refreshWarning, validateWeekend, weekendChanges,
  type WeekendKey, type WeekendValues
} from "@/lib/leave/weekend-ledger";
import { LedgerDialog, leaveResponse } from "./ledger-ui";
import type { WeekendLedgerRow } from "./ledger-tabs";

type Project = { id: string; code: string; name: string };

export function WeekendEditor({ row, onClose, onSaved }: {
  row: WeekendLedgerRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [values, setValues] = useState(() => Object.fromEntries(keys.map(k => [k, row[k]])) as WeekendValues);
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void leaveResponse<{ projects: Project[] }>("/api/leave/projects?manage=1", { signal: controller.signal, cache: "no-store" })
      .then(data => setProjects(data.projects))
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, []);
  const changes = weekendChanges(row, values);
  function update(key: WeekendKey, value: string | number | null) {
    const next = { ...values, [key]: value };
    if (key === "refresh") setManual(true);
    if (!row.pending && (key === "recognized" || key === "date")) {
      if (!manual) next.refresh = next.date === row.date && next.recognized === row.recognized ? row.refresh : calculatedRefresh(next);
      if (next.date && validLeaveDate(next.date) && next.refresh) {
        if (!next.starts || (key === "date" && values.date && next.starts === addDays(values.date, 1))) next.starts = addDays(next.date, 1);
        if (!next.ends || (key === "date" && values.date && next.ends === refreshExpiresOn(values.date))) next.ends = refreshExpiresOn(next.date);
      }
    }
    setValues(next);
    setError("");
  }
  function heading(key: WeekendKey) {
    const change = changes.find(c => c.key === key);
    const display = (v: string | number | null) => {
      if (key !== "projectId") return v ?? "—";
      const p = projects.find(p => p.id === v);
      return p ? p.code + " " + p.name : row.project || "—";
    };
    return <span><b>{fields[key]}</b>{change && <small>{display(change.before)} → {display(change.after)}</small>}</span>;
  }
  function input(key: "date" | "reported" | "recognized" | "refresh" | "starts" | "ends" | "place") {
    const numeric = ["reported", "recognized", "refresh"].includes(key);
    const disabled = row.pending && !["date", "reported", "place"].includes(key);
    return <label className={key === "date" ? "full" : undefined}>
      {heading(key)}
      <input className="field" aria-label={fields[key]} disabled={disabled} type={numeric ? "number" : key === "place" ? "text" : "date"}
        min={numeric ? 0 : undefined} max={numeric ? key === "refresh" ? 99.75 : 24 : undefined}
        step={numeric ? key === "refresh" ? 0.25 : 0.01 : undefined}
        value={values[key] ?? ""} onChange={e => update(key, e.target.value ? numeric ? e.target.valueAsNumber : e.target.value : null)} />
    </label>;
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !changes.length) return;
    const invalid = validateWeekend(values, !!row.pending, row.id.startsWith("legacy-") ? row : undefined);
    if (invalid) return setError(invalid);
    const warning = refreshWarning(row, values);
    if (warning && !window.confirm(warning)) return;
    setBusy(true);
    try {
      const patch = (confirmNegative: boolean) => leaveResponse<{ warning?: string }>("/api/leave/weekend/ledger", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, version: row.version, values, confirmed: !!warning, ...(confirmNegative ? { confirmNegative: true } : {}) })
      });
      // 리프레시를 줄여 이미 쓴 휴가가 마이너스가 되면 서버가 막는다. 대표만 「마이너스 승인」으로 허용할 수 있다 (12-23)
      const saved = await patch(false).catch(async (err: unknown) => {
        const message = err instanceof Error ? err.message : "";
        if (!message.includes("「마이너스 승인」") || !window.confirm(`${message}\n\n대표 승인으로 마이너스를 허용할까요? (마이너스 승인)`)) throw err;
        return patch(true);
      });
      if (saved.warning) window.alert(saved.warning);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "저장하지 못했습니다.");
      setBusy(false);
    }
  }
  return <LedgerDialog title="휴일근무 수정" onClose={onClose} closeDisabled={busy}>
    <form className="weekend-edit" onSubmit={save}>
      <fieldset disabled={busy}>
        <div className="full"><b>직원</b><div className="locked between">{row.name}<small>🔒 직원은 바꿀 수 없음</small></div></div>
        <label className="full">{heading("projectId")}
          <select className="field" aria-label="프로젝트명" value={values.projectId ?? ""} onChange={e => update("projectId", e.target.value || null)}>
            {!row.projectId && <option value="">{row.project || "—"}</option>}
            {row.projectId && !projects.some(p => p.id === row.projectId) && <option value={row.projectId}>{row.project || "—"}</option>}
            {projects.map(p => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
          </select>
          <small>{loadError ? "프로젝트 목록을 불러오지 못했습니다." : "프로젝트 관리 리스트에서 고릅니다."}</small>
        </label>
        {input("date")}
        {input("reported")}{input("recognized")}
        {input("refresh")}{input("place")}
        {input("starts")}{input("ends")}
        <label className="full">{heading("note")}
          <textarea className="field" rows={3} maxLength={3000} value={values.note ?? ""} onChange={e => update("note", e.target.value || null)} />
        </label>
      </fieldset>
      {row.pending && <small>승인 대기 중에는 인정 시간과 리프레시, 사용 기간이 잠깁니다.</small>}
      <div className="summary" aria-live="polite">바뀐 칸 {changes.length}개　<strong>{changes.map(c => c.label).join(" · ")}</strong></div>
      {error && <p role="alert" className="notice warn">{error}</p>}
      <div className="actions">
        <button className="btn alt" type="button" disabled={busy} onClick={onClose}>취소</button>
        <button className="btn" type="submit" disabled={!changes.length || busy}>{busy ? "저장 중" : "저장"}</button>
      </div>
    </form>
  </LedgerDialog>;
}
