// 通しで解くときの計算：音声のどこでどの問題が流れるかと、配点

import { hasAnswers, isMarked, itemRange } from './pack.js';

const PARTS = [1, 2, 3, 4, 5, 6];
const LEAD = 4; // 本文の前に「問5」などの読み上げが入る分（秒）
const AGAIN = 12; // 1回目と2回目の間の、長めの見積もり（秒）

/** 通しで解ける問題を、流れる順に返す。位置の記録がない問題が混ざっていれば空 */
export function examItems(set) {
  const items = set.items.filter(hasAnswers);
  if (items.length < 2 || !items.every(isMarked)) return [];
  return [...items].sort((a, b) => itemRange(a).start - itemRange(b).start);
}

/** 問題ごとに、流れ始める時刻と流れ終わる時刻。記録があるのは1回目の位置だけなので、2回目の分は見積もる */
export function timeline(items) {
  const rows = [];
  for (const item of items) {
    const { start, end } = itemRange(item);
    const prev = rows.at(-1);
    const from = Math.max(prev ? prev.end : 0, start - LEAD);
    if (prev) prev.to = Math.min(prev.to, from);
    rows.push({ item, end, from, to: start + (end - start) * item.plays + AGAIN * (item.plays - 1) });
  }
  return rows;
}

/** 時刻 t に流れている問題の番号。間の説明や待ち時間なら次の問題で now が false、全部終わっていれば -1 */
export function locate(rows, t) {
  const index = rows.findIndex((r) => t < r.to);
  return { index, now: index >= 0 && t >= rows[index].from };
}

// 公表されている配点。[点, 設問数] の並びで、設問数が2以上のところは全部正解のときだけ点になる
const each = (point, n) => Array.from({ length: n }, () => [point, 1]);
const MIDDLE = [...each(3, 6), [4, 4], ...each(1, 4), [4, 1], [3, 1], [2, 2], [2, 2], [4, 1]]; // 第3問〜第5問の問32
const LAST = [...each(3, 2), ...each(4, 2)]; // 第6問
/** 大問ごとの設問数で見分ける */
const SCHEMES = {
  '6,7,6,6,0,0': each(2, 25), // センター試験（50点）
  '7,4,6,9,7,4': [...each(4, 4), ...each(3, 3), ...each(4, 4), ...MIDDLE, [4, 1], ...LAST], // 共通テスト 2021〜2024年度（100点）
  '8,3,6,9,7,4': [...each(4, 4), ...each(3, 4), ...each(4, 3), ...MIDDLE, [5, 1], ...LAST], // 共通テスト 2025年度〜（100点）
};

/** 採点。answers は { 問題の id: [選んだ番号, …] }。配点が分からない音源では point と full が null */
export function grade(items, answers) {
  const rows = items.flatMap((it) => it.questions.map((q, i) => ({ part: it.part, ok: answers[it.id]?.[i] === q.answer })));
  const parts = PARTS.map((part) => {
    const mine = rows.filter((r) => r.part === part);
    return { part, ok: mine.filter((r) => r.ok).length, total: mine.length, point: 0, full: 0 };
  });
  const scheme = SCHEMES[parts.map((p) => p.total).join()];
  let at = 0;
  for (const [point, n] of scheme || []) {
    const group = rows.slice(at, (at += n));
    const p = parts[group[0].part - 1];
    p.full += point;
    if (group.every((r) => r.ok)) p.point += point;
  }
  const sum = (key) => parts.reduce((a, p) => a + p[key], 0);
  return {
    ok: sum('ok'),
    total: rows.length,
    point: scheme ? sum('point') : null,
    full: scheme ? sum('full') : null,
    parts: parts.filter((p) => p.total),
  };
}

export const scoreText = (g) => (g.full ? `${g.point} / ${g.full}点` : `${g.ok} / ${g.total}問`);
