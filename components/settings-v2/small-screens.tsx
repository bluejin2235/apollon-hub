"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Field, Notice, ScreenTitle, inputCls, primaryBtn, ghostBtn } from "@/components/settings-v2/ui";
import { Avatar } from "@/components/org/avatar";
import { authedFetch, readApiError } from "@/lib/org/use-directory";
import { settingsHref } from "@/lib/settings/nav";

/** 연동: Notion 등 바깥 서비스 연결 안내 */
export function IntegrationsScreen({ isSuper }: { isSuper: boolean }) {
  return (
    <>
      <ScreenTitle>연동</ScreenTitle>
      <section className="max-w-[640px] rounded-2xl border border-slate-200 bg-white p-5 md:p-7">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-slate-900">Notion</p>
            <p className="mt-1 text-sm text-slate-600">
              회사 Notion 은 LUNA 가 지식으로 읽습니다. 연결과 읽기 범위는 관리자가 LUNA 관리에서 정합니다.
            </p>
          </div>
          {isSuper ? (
            <Link href="/settings?menu=knowledge&sub=primary&source=notion" className={ghostBtn}>
              LUNA 관리에서 보기
            </Link>
          ) : null}
        </div>
      </section>
    </>
  );
}

type LogItem = {
  id: number;
  actor_name: string | null;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
};

function formatKst(iso: string): string {
  return new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour12: false });
}

/** 관리자 변경 기록: 누가 · 언제 · 무엇을 */
export function ChangeLogScreen() {
  const [items, setItems] = useState<LogItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const res = await authedFetch("/api/admin/change-log");
      if (!res.ok) {
        setError(await readApiError(res, "기록을 불러오지 못했습니다."));
        return;
      }
      setItems(((await res.json()) as { items: LogItem[] }).items);
    })();
  }, []);

  return (
    <>
      <ScreenTitle>관리자 변경 기록</ScreenTitle>
      {error ? <Notice tone="warn">{error}</Notice> : null}
      {items && items.length === 0 ? <p className="text-sm text-slate-500">아직 기록이 없습니다.</p> : null}
      {items && items.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2.5">언제</th>
                <th className="px-4 py-2.5">누가</th>
                <th className="px-4 py-2.5">무엇을</th>
                <th className="px-4 py-2.5">대상</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatKst(item.created_at)}</td>
                  <td className="px-4 py-2.5">{item.actor_name ?? "-"}</td>
                  <td className="px-4 py-2.5 font-medium">{item.action}</td>
                  <td className="px-4 py-2.5 text-slate-700">{item.target ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}

/** 회사 정보: 회사명 · 로고 두 가지만 */
export function CompanyScreen() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await authedFetch("/api/org/directory");
      if (!res.ok) return;
      const json = (await res.json()) as { company: { name: string; logo_url: string | null } };
      setName(json.company.name);
      setLogo(json.company.logo_url);
    })();
  }, []);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const res = await authedFetch("/api/admin/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name })
    });
    setBusy(false);
    setMessage(res.ok ? { tone: "ok", text: "저장했습니다." } : { tone: "error", text: await readApiError(res, "저장에 실패했습니다.") });
  };

  const uploadLogo = async (file: File) => {
    setBusy(true);
    setMessage(null);
    const form = new FormData();
    form.append("file", file);
    form.append("kind", "company");
    const res = await authedFetch("/api/me/photo", { method: "POST", body: form });
    setBusy(false);
    if (!res.ok) {
      setMessage({ tone: "error", text: await readApiError(res, "로고를 올리지 못했습니다.") });
      return;
    }
    setLogo(((await res.json()) as { url: string }).url);
    setMessage({ tone: "ok", text: "로고를 바꿨습니다." });
  };

  return (
    <>
      <ScreenTitle>회사 정보</ScreenTitle>
      <section className="max-w-[520px] rounded-2xl border border-slate-200 bg-white p-5 md:p-7">
        <div className="mb-5 flex items-center gap-3">
          <Avatar name={name} photoUrl={logo} sizeClass="h-14 w-14" textClass="text-xl" />
          <button type="button" className={ghostBtn} onClick={() => fileRef.current?.click()} disabled={busy}>
            로고 바꾸기
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadLogo(file);
            }}
          />
        </div>
        <Field label="회사명">
          <input value={name} onChange={(event) => setName(event.target.value)} className={inputCls} maxLength={60} />
        </Field>
        {message ? (
          <div className="mt-4">
            <Notice tone={message.tone}>{message.text}</Notice>
          </div>
        ) : null}
        <button type="button" onClick={() => void save()} disabled={busy || !name.trim()} className={`${primaryBtn} mt-4`}>
          저장
        </button>
      </section>
      <p className="mt-3 text-xs text-slate-500">
        파트·팀 구성은 <Link href={settingsHref("org")} className="text-apollon-700 underline">조직도 관리</Link>에서 바꿉니다.
      </p>
    </>
  );
}
