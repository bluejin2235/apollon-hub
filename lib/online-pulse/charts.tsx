"use client";

export type LineSeries = { name: string; color: string; points: { x: number; y: number }[]; dashed?: boolean };

/** 의존성 없는 SVG 꺾은선. xLabel(x) 로 가로 눈금 글자, vline 으로 세로 기준선(오픈일 등) */
export function LineChart({
  series,
  width = 640,
  height = 220,
  xLabel,
  vline,
  yFmt,
  yCap
}: {
  series: LineSeries[];
  width?: number;
  height?: number;
  xLabel: (x: number) => string;
  vline?: { x: number; label: string };
  yFmt?: (y: number) => string;
  /** 이 값을 넘는 점은 위 끝에 붙여 그리고 실제 숫자를 적는다 (튀는 값 하나가 나머지를 바닥에 붙이지 않게) */
  yCap?: number;
}) {
  const clipped: { x: number; y: number; color: string }[] = [];
  if (yCap !== undefined) {
    series = series.map((s) => ({
      ...s,
      points: s.points.map((p) => {
        if (p.y <= yCap) return p;
        clipped.push({ x: p.x, y: p.y, color: s.color });
        return { x: p.x, y: yCap };
      })
    }));
  }
  const pts = series.flatMap((s) => s.points);
  if (pts.length === 0) return <p className="py-8 text-center text-sm text-slate-400">그릴 데이터가 없습니다.</p>;
  const pad = { l: 44, r: 12, t: 12, b: 26 };
  const xs = pts.map((p) => p.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs, minX + 1);
  const maxY = Math.max(...pts.map((p) => p.y), 1) * (yCap !== undefined ? 1.15 : 1.1);
  const sx = (x: number) => pad.l + ((x - minX) / (maxX - minX)) * (width - pad.l - pad.r);
  const sy = (y: number) => height - pad.b - (y / maxY) * (height - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxY);
  const xt = Array.from({ length: 5 }, (_, i) => minX + ((maxX - minX) * i) / 4);
  const fmt = yFmt ?? ((y: number) => String(Math.round(y * 10) / 10));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={width - pad.r} y1={sy(t)} y2={sy(t)} stroke="#e2e8f0" />
          <text x={pad.l - 6} y={sy(t) + 3} textAnchor="end" fontSize="10" fill="#94a3b8">{fmt(t)}</text>
        </g>
      ))}
      {xt.map((x) => (
        <text key={x} x={sx(x)} y={height - 8} textAnchor="middle" fontSize="10" fill="#94a3b8">{xLabel(x)}</text>
      ))}
      {vline && vline.x >= minX && vline.x <= maxX ? (
        <g>
          <line x1={sx(vline.x)} x2={sx(vline.x)} y1={pad.t} y2={height - pad.b} stroke="#f97316" strokeDasharray="4 3" />
          <text x={sx(vline.x) + 4} y={pad.t + 10} fontSize="10" fill="#f97316">{vline.label}</text>
        </g>
      ) : null}
      {series.map((s) => (
        <polyline
          key={s.name}
          fill="none"
          stroke={s.color}
          strokeWidth="2"
          strokeDasharray={s.dashed ? "5 4" : undefined}
          points={[...s.points].sort((a, b) => a.x - b.x).map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")}
        />
      ))}
      {clipped.map((c, i) => {
        // 숫자는 선(색)마다 가장 큰 값 하나만 적고, 나머지는 삼각형에 마우스를 올리면 실제 값이 보인다
        const top = clipped.filter((o) => o.color === c.color).reduce((m, o) => (o.y > m.y ? o : m));
        const cy = sy(yCap ?? 0);
        return (
          <g key={`clip-${i}`}>
            <polygon points={`${sx(c.x) - 4},${cy - 1} ${sx(c.x) + 4},${cy - 1} ${sx(c.x)},${cy - 8}`} fill={c.color}>
              <title>{`${xLabel(c.x)}: ${fmt(c.y)}`}</title>
            </polygon>
            {top === c ? (
              <text x={sx(c.x)} y={cy - 11} textAnchor="middle" fontSize="10" fontWeight="bold" fill={c.color}>
                {fmt(c.y)} ↑
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-600">
      {items.map((i) => (
        <span key={i.name} className="flex items-center gap-1">
          <span className="inline-block h-2 w-4 rounded" style={{ background: i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  );
}

export const PALETTE = ["#2563eb", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#0ea5e9"];
