"use client";

import { useEffect, useRef } from "react";

/** 팝업이 열려 있는 동안 Esc 키를 누르면 [닫기]와 같은 동작을 한다. (저장 안 한 변경이 있어도 [닫기]와 똑같이 닫힘) */
export function useEscClose(onClose: () => void, enabled = true): void {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
