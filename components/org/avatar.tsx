/* eslint-disable @next/next/no-img-element */
const GRADIENTS = [
  "from-violet-500 to-apollon-500",
  "from-sky-500 to-indigo-500",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-500",
  "from-rose-500 to-pink-500",
  "from-fuchsia-500 to-purple-600"
];

function pickGradient(seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return GRADIENTS[hash % GRADIENTS.length];
}

type Props = {
  name: string;
  photoUrl?: string | null;
  /** tailwind 크기 클래스, 예: "h-8 w-8" */
  sizeClass?: string;
  textClass?: string;
  className?: string;
};

/** 얼굴 사진. 사진이 없으면 이름 첫 글자를 색 원에 넣는다. */
export function Avatar({ name, photoUrl, sizeClass = "h-8 w-8", textClass = "text-sm", className = "" }: Props) {
  const initial = name.trim().slice(0, 1) || "A";
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt=""
        className={`${sizeClass} shrink-0 rounded-full object-cover ${className}`}
        loading="lazy"
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`grid ${sizeClass} shrink-0 place-items-center rounded-full bg-gradient-to-br ${pickGradient(name)} font-bold text-white ${textClass} ${className}`}
    >
      {initial}
    </span>
  );
}
