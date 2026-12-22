// 허브 공통 부품: 숫자 · 배지 · 구역 · 표. 모양은 hub-ui.css(토큰만 사용). 새 화면은 직접 그리지 말고 이 부품을 쓴다.
import type { ReactNode } from "react";

type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

/** 숫자: 고정폭 · 줄바꿈 없음. negative 가 참이면(기본: value 가 0보다 작으면) 빨강. */
export function Num({ value, children, negative, className }: { value?: number | null; children?: ReactNode; negative?: boolean; className?: string }) {
  const minus = negative ?? (typeof value === "number" && value < 0);
  return <span className={["hub-num", minus ? "hub-num-negative" : "", className ?? ""].filter(Boolean).join(" ")}>{children ?? value ?? "-"}</span>;
}

/** 배지: 상태 · 종류 표시. 색은 tone 다섯 가지만. */
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={tone === "neutral" ? "hub-badge" : `hub-badge hub-badge-${tone}`}>{children}</span>;
}

/** 구역: 제목 줄(오른쪽 조작 칸 선택) + 내용. 구역 안에 구역을 넣지 않는다(카드 안 카드 금지). */
export function Section({ title, actions, children, id }: { title: ReactNode; actions?: ReactNode; children: ReactNode; id?: string }) {
  const headingId = id ? id + "-title" : undefined;
  return (
    <section className="hub-section" id={id} aria-labelledby={headingId}>
      <div className="hub-section-head">
        <h2 className="hub-section-title" id={headingId}>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export type Column<Row> = { key: string; label: ReactNode; numeric?: boolean; render: (row: Row) => ReactNode };

/** 표: 좁은 화면에서는 가로로 밀어서 본다. numeric 칸은 오른쪽 정렬 · 고정폭. */
export function DataTable<Row>({ columns, rows, rowKey, caption, empty = "자료가 없습니다." }: { columns: Column<Row>[]; rows: Row[]; rowKey: (row: Row, index: number) => string; caption?: string; empty?: ReactNode }) {
  if (!rows.length) return <p className="hub-table-empty">{empty}</p>;
  return (
    <div className="hub-table-wrap">
      <table className="hub-table">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead><tr>{columns.map((column) => <th key={column.key} scope="col" className={column.numeric ? "hub-cell-num" : undefined}>{column.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>{columns.map((column) => <td key={column.key} className={column.numeric ? "hub-cell-num" : undefined}>{column.render(row)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
