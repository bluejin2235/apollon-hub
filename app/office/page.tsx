"use client";

import { useEffect, useMemo, useState } from "react";
import { OfficeStage } from "@/components/office/office-stage";
import { useOfficeAccess, useOfficeState } from "@/lib/office/client";
import { demoRooms } from "@/lib/office/demo";

const LEGEND: [string, string][] = [["일함", "#22c55e"], ["쉼", "#94a3b8"], ["잠", "#6366f1"], ["답 대기", "#ef4444"]];

export default function OfficePage() {
  const load = useOfficeState();
  const wantsDemo = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("demo") === "1";
  const demoAllowed = useOfficeAccess(wantsDemo); // 시험용 가짜 방은 대표 계정에게만
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!(wantsDemo && demoAllowed)) return;
    const t = setInterval(() => setTick((v) => v + 1), 10000);
    return () => clearInterval(t);
  }, [wantsDemo, demoAllowed]);

  const demoList = useMemo(() => demoRooms(tick, Date.now()), [tick]);

  if (load.status === "forbidden") return <main className="of-page"><p>이 화면을 볼 권한이 없습니다.</p></main>;

  const demo = wantsDemo && demoAllowed;
  return (
    <main className="of-page">
      <div className="of-top">
        <h1>사무실{demo ? " (시험용 가짜 방)" : ""}</h1>
        <p className="of-legend">{LEGEND.map(([label, color]) => <span key={label} style={{ ["--c" as string]: color }}>{label}</span>)}</p>
        <small>방들이 일하는 모습 · 실시간(약 1.5초)</small>
      </div>
      {demo ? <OfficeStage rooms={demoList} first={tick === 0} now={now} lastReportAt={new Date(now).toISOString()} /> : (
        <>
          {load.status === "loading" ? <p role="status">불러오는 중</p> : null}
          {load.status === "error" ? <p role="alert">불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p> : null}
          {load.status === "missing" ? <p role="status">저장소 준비 중입니다 (표가 아직 없습니다).</p> : null}
          {load.status === "ok" ? <OfficeStage rooms={load.snapshot.rooms} first={load.first} now={now} lastReportAt={load.snapshot.lastReportAt} /> : null}
        </>
      )}
    </main>
  );
}
