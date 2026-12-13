import { useRef, useState } from "react";

export function useSubmitLock() {
  const locked = useRef(false);
  const [pending, setPending] = useState(false);

  async function run(task: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    try {
      await task();
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return { pending, run };
}
