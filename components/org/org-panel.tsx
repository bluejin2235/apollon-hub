"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Search, X } from "lucide-react";
import { Avatar } from "@/components/org/avatar";
import { ProfileCard } from "@/components/org/profile-card";
import { buildOrgTree, memberMatches } from "@/lib/org/build-tree";
import { leaderLabel } from "@/lib/org/leader";
import { memberCountOfPart, type OrgDirectory, type OrgMember } from "@/lib/org/types";

type Props = {
  open: boolean;
  onClose: () => void;
  directory: OrgDirectory | null;
  loading: boolean;
  error: string;
  viewerId: string | null;
};

function Toggle({ open }: { open: boolean }) {
  return (
    <span className="grid h-4 w-4 shrink-0 place-items-center rounded border border-slate-300 text-slate-500">
      {open ? <Minus size={10} /> : <Plus size={10} />}
    </span>
  );
}

function MemberRow({ member, onPick, leader }: { member: OrgMember; onPick: (member: OrgMember) => void; leader: string | null }) {
  return (
    <button
      type="button"
      onClick={() => onPick(member)}
      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-50"
    >
      <Avatar name={member.name} photoUrl={member.photo_url} sizeClass="h-8 w-8" textClass="text-xs" />
      <span className="min-w-0 text-sm text-slate-900">
        <span className="font-semibold">{member.name}</span>
        {member.job_title ? <span className="ml-1 text-slate-600">{member.job_title}</span> : null}
        {leader ? (
          <span className="ml-2 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800">{leader}</span>
        ) : null}
      </span>
    </button>
  );
}

/** 상단 조직도 아이콘을 누르면 오른쪽에서 열리는 패널 — 1안: 팀 밑으로 사람이 펼쳐짐 */
export function OrgPanel({ open, onClose, directory, loading, error, viewerId }: Props) {
  const [keyword, setKeyword] = useState("");
  const [openParts, setOpenParts] = useState<Record<string, boolean>>({});
  const [openTeams, setOpenTeams] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<OrgMember | null>(null);

  const tree = useMemo(() => (directory ? buildOrgTree(directory) : []), [directory]);
  const total = useMemo(() => tree.reduce((sum, part) => sum + memberCountOfPart(part), 0), [tree]);
  const me = useMemo(() => directory?.members.find((member) => member.id === viewerId) ?? null, [directory, viewerId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !picked) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, picked]);

  // 처음 열 때: 파트는 모두 펼치고, 내 팀만 펼친다.
  useEffect(() => {
    if (!directory) return;
    const parts: Record<string, boolean> = {};
    const teams: Record<string, boolean> = {};
    for (const part of tree) {
      parts[part.id] = true;
      for (const team of part.teams) {
        if (me && team.members.some((member) => member.id === me.id)) teams[team.id] = true;
      }
    }
    setOpenParts(parts);
    setOpenTeams(teams);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directory]);

  const searching = keyword.trim().length > 0;
  const pathOf = (partName: string, teamName?: string) => (teamName ? `${partName} ${teamName}` : partName);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 top-14 z-[55] bg-slate-900/20" onClick={onClose} aria-hidden />
      <aside
        className="fixed bottom-0 right-0 top-14 z-[60] flex w-full max-w-[420px] flex-col border-l border-slate-200 bg-white shadow-xl"
        aria-label="조직도"
      >
        <div className="flex items-start justify-between px-5 pb-2 pt-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">조직도</h2>
            <p className="mt-1 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">{directory?.company.name ?? ""}</span>
              {directory ? ` · ${total}명` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="조직도 닫기"
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 pb-3">
          <label className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2">
            <Search size={16} className="text-slate-400" />
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="이름, 소속, 전화번호 검색"
              className="w-full bg-transparent text-sm outline-none"
            />
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
          {loading && !directory ? <p className="px-3 py-4 text-sm text-slate-500">불러오는 중…</p> : null}
          {error ? <p className="px-3 py-4 text-sm text-rose-700">{error}</p> : null}

          {tree.map((part) => {
            const partOpen = searching || openParts[part.id] !== false;
            const partMembers = part.members.filter((member) => memberMatches(member, keyword, pathOf(part.name)));
            const visibleTeams = part.teams
              .map((team) => ({
                team,
                members: team.members.filter((member) => memberMatches(member, keyword, pathOf(part.name, team.name)))
              }))
              .filter((entry) => !searching || entry.members.length > 0);
            if (searching && partMembers.length === 0 && visibleTeams.length === 0) return null;

            return (
              <div key={part.id} className="mt-1">
                <button
                  type="button"
                  onClick={() => setOpenParts((prev) => ({ ...prev, [part.id]: !partOpen }))}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50"
                >
                  <Toggle open={partOpen} />
                  <span className="text-sm font-bold text-slate-900">{part.name}</span>
                  <span className="text-sm text-slate-500">({memberCountOfPart(part)})</span>
                </button>

                {partOpen ? (
                  <div className="ml-4">
                    {partMembers.map((member) => (
                      <MemberRow key={member.id} member={member} onPick={setPicked} leader={leaderLabel(member, directory?.units ?? [])} />
                    ))}
                    {visibleTeams.map(({ team, members }) => {
                      const teamOpen = searching || Boolean(openTeams[team.id]);
                      return (
                        <div key={team.id}>
                          <button
                            type="button"
                            onClick={() => setOpenTeams((prev) => ({ ...prev, [team.id]: !teamOpen }))}
                            className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50 ${
                              teamOpen ? "bg-apollon-50" : ""
                            }`}
                          >
                            <Toggle open={teamOpen} />
                            <span className={`text-sm ${teamOpen ? "font-semibold text-apollon-700" : "text-slate-800"}`}>
                              {team.name}
                            </span>
                            <span className="text-sm text-slate-500">({team.members.length})</span>
                          </button>
                          {teamOpen ? (
                            <div className="ml-5">
                              {members.map((member) => (
                                <MemberRow key={member.id} member={member} onPick={setPicked} leader={leaderLabel(member, directory?.units ?? [])} />
                              ))}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}

          {directory && !directory.orgReady ? (
            <p className="mx-2 mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              조직도 표가 아직 준비되지 않아 소속을 「부서」 글자로 묶어 보여 드립니다.
            </p>
          ) : null}
        </div>
      </aside>
      {directory ? <ProfileCard member={picked ? directory.members.find((m) => m.id === picked.id) ?? null : null} directory={directory} onClose={() => setPicked(null)} /> : null}
    </>
  );
}
