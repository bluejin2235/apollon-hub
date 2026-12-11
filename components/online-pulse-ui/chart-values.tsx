"use client";

import { useState } from "react";
import { Missing } from "./base";

export function ChartValues({ labels, series }: {
  labels: string[];
  series: { name: string; unit: string; values: (number | undefined)[] }[];
}) {
  const [selected, setSelected] = useState("");
  const index = labels.indexOf(selected);
  return <div className="stack">
    <div className="pulse-wrap" role="group" aria-label="날짜별 값 보기">
      {labels.map((label) => <button key={label} type="button" className={selected === label ? "btn" : "btn alt"}
        aria-pressed={selected === label} onClick={() => setSelected(label)}>{label}</button>)}
    </div>
    <div aria-live="polite">{index >= 0 && <div className="pulse-wrap">
      <strong>{selected}</strong>
      {series.map(({ name, unit, values }) => {
        const value = values[index];
        return <span key={name}>{name} · {value === undefined ? <Missing /> :
          value.toLocaleString("ko-KR", { maximumFractionDigits: 2 }) + unit}</span>;
      })}
    </div>}</div>
  </div>;
}
