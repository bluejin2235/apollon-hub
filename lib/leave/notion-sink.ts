// 노션 「통합 캘린더」 일정 연결 자리. 키(LEAVE_NOTION_TOKEN) 와 DB id(LEAVE_NOTION_DB_ID)가 없으면 「가짜」로 동작해 호출만 기록한다.
// 확정된 휴가·주말근무를 일정으로 만들고(공지 = 일정 생성), 취소·수정도 반영한다. 알림은 「참석자」 칸에 본인을 넣는 방식(노션 기본 알림).
import { NOTION_TYPE, type LeaveType } from "./rules";

export type CalendarEvent = {
  title: string;
  start: string;
  end?: string;
  leaveType?: LeaveType | "weekend_work" | "menstrual";
  attendeeNotionUserId?: string | null;
};

export interface CalendarSink {
  readonly mode: "fake" | "notion";
  create(ev: CalendarEvent): Promise<{ pageId: string }>;
  update(pageId: string, ev: CalendarEvent): Promise<void>;
  cancel(pageId: string): Promise<void>;
}

export const fakeCalls: { op: string; arg: unknown }[] = [];

const fake: CalendarSink = {
  mode: "fake",
  async create(ev) {
    fakeCalls.push({ op: "create", arg: ev });
    return { pageId: `fake-${Date.now().toString(36)}` };
  },
  async update(pageId, ev) {
    fakeCalls.push({ op: "update", arg: { pageId, ev } });
  },
  async cancel(pageId) {
    fakeCalls.push({ op: "cancel", arg: pageId });
  }
};

function calendarTitle(ev: CalendarEvent): string {
  return ev.leaveType === "menstrual" ? ev.title.replace(/생리 휴가$/, "보건 휴가") : ev.title;
}

const NOTION_VERSION = "2022-06-28";

function notionSink(token: string, dbId: string): CalendarSink {
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`https://api.notion.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Notion-Version": NOTION_VERSION, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error(`notion ${res.status}`); // 본문·토큰은 오류에 넣지 않는다
    return (await res.json()) as { id: string };
  };
  const props = (ev: CalendarEvent) => ({
    일정명: { title: [{ text: { content: calendarTitle(ev).slice(0, 200) } }] },
    날짜: { date: { start: ev.start, ...(ev.end && ev.end !== ev.start ? { end: ev.end } : {}) } },
    유형: { select: { name: ev.leaveType && ev.leaveType !== "weekend_work" && ev.leaveType !== "menstrual" ? NOTION_TYPE[ev.leaveType] : "기타" } },
    ...(ev.attendeeNotionUserId ? { 참석자: { people: [{ id: ev.attendeeNotionUserId }] } } : {})
  });
  return {
    mode: "notion",
    async create(ev) {
      const r = await call("POST", "/pages", { parent: { database_id: dbId }, properties: props(ev) });
      return { pageId: r.id };
    },
    async update(pageId, ev) {
      await call("PATCH", `/pages/${pageId}`, { properties: props(ev) });
    },
    async cancel(pageId) {
      await call("PATCH", `/pages/${pageId}`, { archived: true });
    }
  };
}

export function getCalendarSink(): CalendarSink {
  const token = process.env.LEAVE_NOTION_TOKEN;
  const db = process.env.LEAVE_NOTION_DB_ID;
  return token && db ? notionSink(token, db) : fake;
}
