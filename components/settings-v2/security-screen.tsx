"use client";

import { useState } from "react";
import { Field, Notice, ScreenTitle, inputCls, primaryBtn } from "@/components/settings-v2/ui";
import { supabase } from "@/lib/supabase/client";

/** 보안: 비밀번호 변경만 (접속기기 · 자동 로그아웃 · 2차 인증은 2차) */
export function SecurityScreen() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const change = async () => {
    setMessage(null);
    if (!current || !next) {
      setMessage({ tone: "error", text: "현재 비밀번호와 새 비밀번호를 모두 입력해 주세요." });
      return;
    }
    if (next.length < 6) {
      setMessage({ tone: "error", text: "새 비밀번호는 최소 6자 이상이어야 합니다." });
      return;
    }
    if (next === current) {
      setMessage({ tone: "error", text: "새 비밀번호가 현재 비밀번호와 같습니다." });
      return;
    }
    setBusy(true);
    const {
      data: { session }
    } = await supabase.auth.getSession();
    const email = session?.user?.email;
    if (!email) {
      setBusy(false);
      setMessage({ tone: "error", text: "로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요." });
      return;
    }
    // 현재 비밀번호가 맞는지 먼저 확인한다.
    const verify = await supabase.auth.signInWithPassword({ email, password: current });
    if (verify.error) {
      setBusy(false);
      setMessage({ tone: "error", text: "현재 비밀번호가 맞지 않습니다." });
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: next });
    setBusy(false);
    if (error) {
      setMessage({ tone: "error", text: "비밀번호 변경에 실패했습니다. 다시 시도해 주세요." });
      return;
    }
    setCurrent("");
    setNext("");
    setMessage({ tone: "ok", text: "비밀번호를 변경했습니다." });
  };

  return (
    <>
      <ScreenTitle>보안</ScreenTitle>
      <section className="max-w-[520px] rounded-2xl border border-slate-200 bg-white p-5 md:p-7">
        <h2 className="mb-4 text-base font-bold text-slate-900">비밀번호 변경</h2>
        <div className="space-y-4">
          <Field label="현재 비밀번호">
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputCls} autoComplete="current-password" />
          </Field>
          <Field label="새 비밀번호" hint="최소 6자 이상">
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} className={inputCls} autoComplete="new-password" />
          </Field>
          {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
          <button type="button" onClick={() => void change()} disabled={busy} className={primaryBtn}>
            {busy ? "변경 중…" : "변경"}
          </button>
        </div>
      </section>
    </>
  );
}
