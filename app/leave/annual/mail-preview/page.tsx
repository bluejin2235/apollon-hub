"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAnnual } from "@/components/leave-annual/base";
import { MailPreviewView, mailSet, type MailKind } from "@/components/leave-annual/mailbox-views";

const KINDS: MailKind[] = ["minus", "birthday", "sick", "weekend", "change"];

function Inner() {
  const { data } = useAnnual();
  const query = useSearchParams();
  const k = query.get("kind") ?? "";
  const kind: MailKind = (KINDS as string[]).includes(k) ? (k as MailKind) : "minus";
  if (!data) return null;
  const set = mailSet(kind, data.me.name, query.get("id") ?? "");
  return <MailPreviewView name={data.me.name} title={set.title} mails={set.mails} />;
}

/** 메일 미리보기 (마이너스·생일·병가·휴일 근무·지난 휴가 수정). 실제 메일은 연차대장 오픈 뒤 발송 */
export default function MailPreviewPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
