/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect } from "react";
import { Mail, Phone, X } from "lucide-react";
import type { OrgDirectory, OrgMember } from "@/lib/org/types";

type Props = {
  member: OrgMember | null;
  directory: OrgDirectory;
  onClose: () => void;
};

function unitPath(directory: OrgDirectory, member: OrgMember): string {
  const unit = directory.units.find((candidate) => candidate.id === member.org_unit_id);
  if (!unit) return member.department;
  const parent = directory.units.find((candidate) => candidate.id === unit.parent_id);
  return parent ? `${parent.name} · ${unit.name}` : unit.name;
}

/** 사람을 누르면 나오는 큰 얼굴 카드 — PC는 가운데 카드, 휴대폰은 아래에서 올라오는 시트 */
export function ProfileCard({ member, directory, onClose }: Props) {
  useEffect(() => {
    if (!member) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [member, onClose]);

  if (!member) return null;
  const subtitle = [member.job_title].filter(Boolean).join(" ");
  const telHref = member.phone ? `tel:${member.phone.replace(/[^0-9+]/g, "")}` : null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 sm:items-center sm:px-4"
      role="dialog"
      aria-modal
      aria-label={`${member.name} 프로필`}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[380px] overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative h-[240px] bg-gradient-to-b from-slate-200 to-slate-400 sm:h-[300px]">
          {member.photo_url ? (
            <img src={member.photo_url} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full w-full place-items-center">
              <span className="grid h-28 w-28 place-items-center rounded-full bg-white/70 text-5xl font-bold text-slate-600">
                {member.name.slice(0, 1) || "A"}
              </span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/70 to-transparent px-5 pb-4 pt-12 text-white">
            <p className="text-2xl font-bold">{member.name}</p>
            {subtitle ? <p className="text-sm font-semibold">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-white/80 text-slate-700 hover:bg-white"
          >
            <X size={18} />
          </button>
        </div>

        <dl className="px-5 pt-3 text-sm text-slate-800">
          <div className="border-b border-slate-100 py-2.5">
            <dt className="sr-only">소속</dt>
            <dd>
              <span className="font-semibold">{directory.company.name}</span>
              <span className="ml-2 text-slate-600">{unitPath(directory, member)}</span>
            </dd>
          </div>
          <div className="border-b border-slate-100 py-2.5">
            <dt className="sr-only">이메일</dt>
            <dd className="break-all">{member.email}</dd>
          </div>
          {member.phone ? (
            <div className="border-b border-slate-100 py-2.5">
              <dt className="sr-only">휴대폰</dt>
              <dd>{member.phone}</dd>
            </div>
          ) : null}
        </dl>

        <div className="grid grid-cols-2 gap-2 px-5 pb-6 pt-4">
          <a
            href={`mailto:${member.email}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50"
          >
            <Mail size={16} />
            이메일 쓰기
          </a>
          {telHref ? (
            <a
              href={telHref}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50"
            >
              <Phone size={16} />
              전화 걸기
            </a>
          ) : (
            <span className="rounded-xl bg-slate-50 px-3 py-2.5 text-center text-xs text-slate-500">
              휴대폰 번호는 비공개입니다
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
