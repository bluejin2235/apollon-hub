"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Avatar } from "@/components/org/avatar";
import { Field, Notice, ScreenTitle, inputCls, primaryBtn } from "@/components/settings-v2/ui";
import { authedFetch, readApiError } from "@/lib/org/use-directory";
import type { OrgMember, OrgUnit } from "@/lib/org/types";

type MeResponse = { me: OrgMember | null; orgReady: boolean; units: OrgUnit[] };

function unitText(units: OrgUnit[], member: OrgMember | null): string {
  if (!member) return "";
  const unit = units.find((candidate) => candidate.id === member.org_unit_id);
  if (!unit) return member.department;
  const parent = units.find((candidate) => candidate.id === unit.parent_id);
  return parent ? `${parent.name} · ${unit.name}` : unit.name;
}

/** 내 정보: 사진 · 이름 · 직책 · 소속(관리자만 변경) · 휴대폰과 공개 여부 */
export function MyInfoScreen() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<MeResponse | null>(null);
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [phone, setPhone] = useState("");
  const [phonePublic, setPhonePublic] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error" | "warn"; text: string } | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await authedFetch("/api/me/profile");
      if (!res.ok) {
        setMessage({ tone: "error", text: await readApiError(res, "내 정보를 불러오지 못했습니다.") });
        return;
      }
      const json = (await res.json()) as MeResponse;
      setData(json);
      if (json.me) {
        setName(json.me.name);
        setJobTitle(json.me.job_title ?? "");
        setPhone(json.me.phone ?? "");
        setPhonePublic(json.me.phone_public);
        setPhotoUrl(json.me.photo_url);
      }
    })();
  }, []);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const res = await authedFetch("/api/me/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, job_title: jobTitle, phone, phone_public: phonePublic })
    });
    setBusy(false);
    if (!res.ok) {
      setMessage({ tone: "error", text: await readApiError(res, "저장에 실패했습니다.") });
      return;
    }
    const json = (await res.json()) as { warnings?: string[] };
    if (json.warnings?.length) setMessage({ tone: "warn", text: json.warnings.join(" ") });
    else setMessage({ tone: "ok", text: "변경사항을 저장했습니다." });
  };

  const uploadPhoto = async (file: File) => {
    setBusy(true);
    setMessage(null);
    const form = new FormData();
    form.append("file", file);
    const res = await authedFetch("/api/me/photo", { method: "POST", body: form });
    setBusy(false);
    if (!res.ok) {
      setMessage({ tone: "error", text: await readApiError(res, "사진을 올리지 못했습니다.") });
      return;
    }
    const json = (await res.json()) as { url: string };
    setPhotoUrl(json.url);
    setMessage({ tone: "ok", text: "사진을 바꿨습니다." });
  };

  if (!data) {
    return (
      <>
        <ScreenTitle>내 정보</ScreenTitle>
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : <p className="text-sm text-slate-500">불러오는 중…</p>}
      </>
    );
  }

  return (
    <>
      <ScreenTitle>내 정보</ScreenTitle>
      <section className="max-w-[880px] rounded-2xl border border-slate-200 bg-white p-5 md:p-7">
        <div className="mb-6 flex items-center gap-4">
          <div className="relative">
            <Avatar name={name} photoUrl={photoUrl} sizeClass="h-[72px] w-[72px]" textClass="text-3xl" />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="사진 바꾸기"
              className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Pencil size={13} />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void uploadPhoto(file);
              }}
            />
          </div>
          <div className="min-w-0">
            <p className="text-lg font-bold text-slate-900">{name || "-"}</p>
            <p className="truncate text-sm text-slate-600">
              {data.me?.email} · 사진은 눌러서 바꿈
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Field label="이름">
            <input value={name} onChange={(event) => setName(event.target.value)} className={inputCls} maxLength={40} />
          </Field>
          <Field label="직책">
            <input value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} className={inputCls} maxLength={40} />
          </Field>
          <Field label="소속">
            <input value={`${unitText(data.units, data.me)} (관리자만 변경)`} disabled className={inputCls} />
          </Field>
          <Field label="휴대폰">
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className={inputCls}
              inputMode="tel"
              maxLength={20}
              placeholder="010-0000-0000"
            />
          </Field>
        </div>

        <fieldset className="mt-5">
          <legend className="mb-1.5 text-xs font-semibold text-slate-700">휴대폰 번호 공개</legend>
          <div className="flex gap-2">
            {[
              { value: false, label: "비공개 (기본)" },
              { value: true, label: "공개" }
            ].map((option) => (
              <button
                key={String(option.value)}
                type="button"
                onClick={() => setPhonePublic(option.value)}
                aria-pressed={phonePublic === option.value}
                disabled={option.value && !phone.trim()}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-40 ${
                  phonePublic === option.value ? "bg-violet-100 text-violet-800" : "bg-slate-100 text-slate-700"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">공개를 켜야 프로필 카드 · 조직도 검색에 번호가 보입니다.</p>
        </fieldset>

        {message ? (
          <div className="mt-5">
            <Notice tone={message.tone}>{message.text}</Notice>
          </div>
        ) : null}
        <button type="button" onClick={() => void save()} disabled={busy} className={`${primaryBtn} mt-5 w-full`}>
          {busy ? "저장 중…" : "변경사항 저장"}
        </button>
      </section>
    </>
  );
}
