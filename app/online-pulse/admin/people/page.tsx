"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AdminSettings } from "@/components/online-pulse-ui/admin-settings";
import { Title } from "@/components/online-pulse-ui/base";
import { pulseJson } from "@/lib/online-pulse/client";
import { supabase } from "@/lib/supabase/client";

function Invite({ onInvited }: { onInvited: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [temporary, setTemporary] = useState("");
  const [invited, setInvited] = useState<{ name: string; email: string }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email") ?? "").trim().toLowerCase();
    if (!email.endsWith("@apollonworks.com")) {
      setMessage("회사 메일 주소를 입력해 주세요.");
      return;
    }
    setBusy(true);
    setMessage("");
    setTemporary("");
    setInvited(undefined);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setMessage("허브 세션이 만료되었습니다."); return; }
      const result = await pulseJson<{ temporaryPassword?: string }>("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ name: fields.get("name"), email, department: fields.get("department"), role: "멤버" })
      });
      if (result.ok && result.data.temporaryPassword) {
        form.reset();
        setTemporary(result.data.temporaryPassword);
        setInvited({ name: String(fields.get("name") ?? "").trim(), email });
        onInvited();
        setMessage("허브 계정을 만들었습니다. 임시 비밀번호를 복사해 초대받은 사람에게 전달하세요.");
      } else setMessage(result.status === 409 || result.status === 422 ? "이미 등록된 회사 메일인지 확인해 주세요." : "허브 초대를 완료하지 못했습니다.");
    } catch {
      setMessage("허브 초대를 완료하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(temporary);
      setMessage("임시 비밀번호를 복사했습니다.");
    } catch {
      setMessage("임시 비밀번호를 복사하지 못했습니다.");
    }
  }
  return <section className="card stack"><h2>사람 초대</h2>
    <p>허브 멤버 계정을 만들고 프로젝트를 배정할 수 있습니다.</p>
    <p><Link className="text-link" href="/settings?tab=team">허브 사용자 목록 보기</Link></p>
    <p className="muted">초대 기록이 저장된 계정의 첫 로그인 상태를 아래에서 확인할 수 있습니다. 기존 계정의 초대 여부는 확인할 수 없습니다.</p>
    <form className="stack" onSubmit={submit}>
      <div className="grid columns">
        <label className="stack">이름<input className="field" name="name" required maxLength={80} /></label>
        <label className="stack">회사 메일<input className="field" name="email" type="email" required maxLength={150} placeholder="name@apollonworks.com" /></label>
        <label className="stack">소속<input className="field" name="department" required maxLength={80} /></label>
      </div>
      <div><button className="btn" disabled={busy}>사람 초대</button></div>
    </form>
    {invited && <div className="details"><h3>최근 초대한 사람</h3>
      <p><strong>{invited.name}</strong> · {invited.email} · 계정 생성 완료</p>
      <p className="muted">임시 비밀번호 전달 필요</p>
    </div>}
    {temporary && <div><button className="btn alt" type="button" onClick={() => void copy()}>임시 비밀번호 복사</button></div>}
    {message && <p role="status">{message}</p>}
  </section>;
}

export default function PeoplePage() {
  const [revision, setRevision] = useState(0);
  return <>
    <Title title="사람" description="허브 멤버를 초대하고 프로젝트를 배정합니다." action={<Link className="btn alt" href="/online-pulse/admin/permissions">역할별 권한 보기</Link>} />
    <Invite onInvited={() => setRevision((value) => value + 1)} />
    <div className="grid pulse-two pulse-space"><AdminSettings key={revision} mode="assign" /></div>
  </>;
}
