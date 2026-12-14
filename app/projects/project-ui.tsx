import type { ReactNode } from "react";

const paths = {
  tag: <path d="M3 3h9l9 9-9 9-9-9z M8 8h.01" />,
  plus: <path d="M12 5v14M5 12h14" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  pencil: <path d="m14 6 4 4M4 20l4-.8L20 7l-4-4L4 15z" />,
  trash: <path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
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
