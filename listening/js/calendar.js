// 共通テストの日付と、音源の名前から読み取る年度

import { DAY, startOfDay } from '../../js/util.js';

/** 本試験の1日目（英語はこの日）。1月13日以降の最初の土曜日に行われる */
export function examDay(year) {
  const d = new Date(year, 0, 13);
  d.setDate(13 + ((6 - d.getDay() + 7) % 7));
  return d.getTime();
}

/** 次の共通テストまでの日数。当日は 0 */
export function daysToExam(now = Date.now()) {
  const today = startOfDay(now);
  const year = new Date(now).getFullYear();
  const day = examDay(year) >= today ? examDay(year) : examDay(year + 1);
  return Math.round((day - today) / DAY);
}

/** 「共通テスト 2025年度 本試」→ { title: '2025 本試', sub: '共通テスト', year: 2025 }。年度がない名前はそのまま使う */
export function titleOf(set) {
  const m = /^(.*?)\s*((?:19|20)\d\d)年度?\s*(.*)$/.exec(set.name);
  return m ? { title: `${m[2]} ${m[3]}`.trim(), sub: m[1], year: +m[2] } : { title: set.name, sub: '', year: 0 };
}

/** 新しい年度から順に、同じ年度は本試・追試の順。年度のないものは最後 */
export function byYear(sets) {
  return [...sets].sort((a, b) => titleOf(b).year - titleOf(a).year || titleOf(a).title.includes('追') - titleOf(b).title.includes('追'));
}
