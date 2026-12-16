import { NextRequest, NextResponse } from "next/server";
import { acceptableJobTitle } from "@/lib/org/job-titles";
import { computeIsLeader } from "@/lib/org/leader-server";
import { cleanPhone, cleanText, jsonError, loadDirectory, requireActor } from "@/lib/org/server";

export const dynamic = "force-dynamic";

/** 내 정보(휴대폰 포함) */
export async function GET(request: NextRequest) {
  const auth = await requireActor(request);
  if (auth instanceof NextResponse) return auth;
  const directory = await loadDirectory(auth.svc, auth.actor);
  const me = directory.members.find((member) => member.id === auth.actor.id) ?? null;
  return NextResponse.json({ me, orgReady: directory.orgReady, units: directory.units });
}

/** 내가 고칠 수 있는 것: 이름 · 직책 · 휴대폰 · 휴대폰 공개 여부 (소속은 관리자만) */
export async function PUT(request: NextRequest) {
  const auth = await requireActor(request);
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;

  const body = (await request.json().catch(() => ({}))) as {
    name?: unknown;
    job_title?: unknown;
    phone?: unknown;
  };

  const name = cleanText(body.name, 40);
  if (name === null || name === "invalid") return jsonError("이름을 1~40자로 입력해 주세요.", 400);
  const jobTitle = cleanText(body.job_title, 40);
  if (jobTitle === "invalid") return jsonError("직책은 40자 이하로 입력해 주세요.", 400);
  const storedTitle = await svc.from("profiles").select("job_title").eq("id", actor.id).maybeSingle();
  const stored = storedTitle.error ? null : ((storedTitle.data?.job_title as string | null | undefined) ?? null);
  if (!acceptableJobTitle(jobTitle, stored)) return jsonError("직책은 대표 · 이사 · 팀장 · 매니져 중에서 골라 주세요.", 400);
  const phone = cleanPhone(body.phone);
  if (phone === "invalid") return jsonError("휴대폰 번호는 숫자와 하이픈만, 20자 이하로 입력해 주세요.", 400);

  const base = await svc.from("profiles").update({ name }).eq("id", actor.id);
  if (base.error) return jsonError("이름 저장에 실패했습니다.", 500);

  const warnings: string[] = [];
  // 직책이 바뀌면 리더 여부도 직책으로 다시 계산한다 (직책이 곧 리더)
  const leader = await computeIsLeader(svc, actor.id, { title: jobTitle });
  const titleRes = await svc.from("profiles").update(leader === null ? { job_title: jobTitle } : { job_title: jobTitle, is_unit_leader: leader }).eq("id", actor.id);
  if (titleRes.error) warnings.push("직책 칸이 아직 준비되지 않아 직책은 저장하지 못했습니다.");

  const contactRes = await svc
    .from("profile_contacts")
    // 모든 직원의 휴대폰 번호는 공개 (2026-12-16 블루진). 숨기는 것은 슈퍼관리자가 구성원 관리에서만
    .upsert({ user_id: actor.id, phone, phone_public: Boolean(phone), updated_at: new Date().toISOString() });
  if (contactRes.error) warnings.push("휴대폰 칸이 아직 준비되지 않아 휴대폰은 저장하지 못했습니다.");

  return NextResponse.json({ ok: true, warnings });
}
