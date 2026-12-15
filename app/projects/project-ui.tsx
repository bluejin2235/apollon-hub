import type { ReactNode } from "react";

const paths = {
  plus: <path d="M12 5v14M5 12h14" />,
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="pm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export const Title = ({ h, p, right }: { h: string; p?: string; right?: ReactNode }) => (
  <div className="pm-title">
    <div>
      <h1>{h}</h1>
      {p ? <p className="pm-muted">{p}</p> : null}
    </div>
    {right}
  </div>
);
