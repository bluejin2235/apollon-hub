type Person = { name: string; departed?: boolean; firstYear?: number; lastYear?: number };

/**
 * 전 직원 연차 현황에 보일 사람 (블루진 결정 「퇴사자는 그해만 회색」).
 * - 올해: 재직자 + 올해 퇴사한 사람(회색·퇴사 표시). 지난해 이전에 퇴사한 사람은 뺀다.
 * - 지난 해: 그해에 재직한 사람 전부(퇴사자는 퇴사 표시).
 * 부여·사용 기록이 하나도 없어도 줄은 보인다.
 */
export function visibleStaff<T extends Person>(everyone: T[], former: T[], year: number, current: number): T[] {
  const people = year === current
    ? [...everyone, ...former.filter((person) => person.lastYear === year)]
    : [...everyone, ...former].filter(
      (person) => (!person.firstYear || person.firstYear <= year) && (!person.departed || (person.lastYear != null && person.lastYear >= year))
    );
  return people.sort((a, b) => a.name.localeCompare(b.name, "ko"));
}
