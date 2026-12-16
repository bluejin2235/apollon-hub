import { addDays, refreshDaysForHours, weekendGrant } from "./calc";
import { kstToday } from "./staff-status";
import { validLeaveDate } from "./edit";

export type WeekendValues = {
  projectId: string | null;
  date: string | null;
  reported: number | null;
  recognized: number | null;
  refresh: number | null;
  place: string | null;
  starts: string | null;
  ends: string | null;
  note: string | null;
};

export const fields = {
  projectId: "프로젝트명", date: "휴일 근무일", reported: "보고 시간", recognized: "인정 시간",
  refresh: "리프레시 (일)", place: "근무 장소", starts: "사용 시작일", ends: "사용 종료일", note: "근무 내용"
};
export type WeekendKey = keyof WeekendValues;
export const keys = Object.keys(fields) as WeekendKey[];
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function weekendChanges(before: WeekendValues, after: WeekendValues) {
  return keys.filter(key => before[key] !== after[key]).map(key => ({
    key, label: fields[key], before: before[key], after: after[key]
  }));
}

export function calculatedRefresh(value: WeekendValues) {
  return value.recognized != null && value.date && validLeaveDate(value.date)
    ? refreshDaysForHours(value.recognized, value.date) : null;
}

export function refreshWarning(before: WeekendValues, after: WeekendValues) {
  const expected = calculatedRefresh(after);
  if (expected == null || after.refresh == null || expected === after.refresh ||
      (before.refresh === after.refresh && before.recognized === after.recognized && before.date === after.date)) return "";
  return `인정 시간 기준 리프레시는 ${expected.toFixed(2)}일입니다. 입력한 ${after.refresh.toFixed(2)}일로 저장할까요?`;
}

export const pendingMessage = "승인이 완료된 휴일근무만 수정할 수 있습니다.";

export function validateWeekend(value: WeekendValues, pending: boolean, archived?: WeekendValues, today = kstToday()) {
  if (pending) return pendingMessage;
  if (!value || typeof value !== "object" || Object.keys(value).some(k => !Object.hasOwn(fields, k))) return "수정할 항목을 확인해 주세요.";
  const { projectId, date, reported, recognized, refresh, starts, ends, place, note } = value;
  if (projectId !== null && (typeof projectId !== "string" || !uuid.test(projectId))) return "프로젝트를 확인해 주세요.";
  const day = (d: unknown): d is string => typeof d === "string" && validLeaveDate(d) && /^20\d\d-/.test(d);
  // 이관 당시 비어 있던 칸은 다른 항목을 수정할 때 임의로 채우지 않는다.
  const unchanged = (key: WeekendKey) => archived && archived[key] === null && value[key] === null;
  if (!unchanged("date") && !day(date)) return "근무일을 확인해 주세요.";
  if (date && date > today) return "미래 날짜는 완료된 근무일로 지정할 수 없습니다.";
  const hours = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 24 && n === Number(n.toFixed(2));
  if (!unchanged("reported") && (!hours(reported) || reported === 0)) return "보고 시간은 0시간 초과 24시간 이하로 입력해 주세요.";
  if (!unchanged("recognized") && !hours(recognized)) return "인정 시간은 0~24시간 사이로 입력해 주세요.";
  if (!unchanged("refresh") && (typeof refresh !== "number" || refresh < 0 || refresh >= 100 || !Number.isInteger(refresh * 4))) return "리프레시는 0 이상 100 미만으로 0.25일 단위로 입력해 주세요.";
  const keepPeriod = archived && archived.starts === starts && archived.ends === ends && archived.date === date && archived.refresh === refresh;
  const noGrant = refresh === 0 && starts === null && (ends === null || (day(ends) && (!date || ends > date)));
  if (!keepPeriod && !noGrant && (refresh || starts !== null || ends !== null) && (!day(starts) || !day(ends) || (date && starts <= date) || starts > ends)) return "사용 시작일은 근무 다음 날부터이며 종료일보다 늦을 수 없습니다.";
  if (place !== null && (typeof place !== "string" || place.length > 200)) return "근무 장소를 확인해 주세요.";
  if (note !== null && (typeof note !== "string" || note.length > 3000)) return "근무 내용을 확인해 주세요.";
  return "";
}

type Source = {
  project_id?: string | null; work_on: string | null; hours: number | null; recognized_hours?: number | null;
  refresh_days: number | null; work_place?: string | null; place?: string | null; work_note?: string | null; reason?: string | null;
  valid_from?: string | null; valid_to?: string | null; expires_on?: string | null; status?: string;
};

/** 이관 당시 근무 내용이 비었거나 안내 문구뿐이면 노션 업무명(reason)을 근무 내용으로 보여 준다(DB는 바꾸지 않음). */
const IMPORT_NOTE = "이전 연차대장 등록";
export function displayNote(row: { work_note?: string | null; reason?: string | null }) {
  const note = row.work_note?.trim() ?? "";
  const reason = row.reason?.trim() ?? "";
  if (reason && (!note || note.includes(IMPORT_NOTE))) return reason;
  return row.work_note ?? null;
}

export function weekendValues(row: Source, legacy: boolean): WeekendValues {
  const pending = !legacy && row.status !== "done";
  const date = row.work_on;
  const recognized = pending ? null : row.recognized_hours ?? (legacy ? null : row.hours);
  const grant = !legacy && !pending && date ? weekendGrant({ ...row, work_on: date }) : null;
  const refresh = legacy ? row.refresh_days : grant?.days ?? null;
  return {
    projectId: row.project_id ?? null, date, reported: row.hours, recognized, refresh,
    place: (legacy ? row.place : row.work_place) ?? null, note: displayNote(row),
    starts: row.valid_from ?? (!legacy && date && refresh ? addDays(date, 1) : null),
    ends: legacy ? row.valid_to ?? null : grant?.expiresOn ?? null
  };
}
