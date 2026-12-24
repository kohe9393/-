// 文の位置の記録：音声を聞きながら、文が始まる瞬間にタップして時刻を入れていく。

export const REACTION = 0.25; // 聞こえてから押すまでの遅れ（秒）

/** 記録する順番。文の始まりごとに1回、問題の最後に「終わり」を1回 */
export function markSteps(items) {
  return items.flatMap((it, i) => [
    ...it.sentences.map((s, j) => ({ item: i, sentence: j, kind: 'start' })),
    { item: i, sentence: it.sentences.length - 1, kind: 'end' },
  ]);
}

export function readMark(items, step) {
  return items[step.item].sentences[step.sentence][step.kind];
}

/** 時刻を入れる。文の始まりは、前の文の終わりでもある */
export function setMark(items, step, time) {
  const list = items[step.item].sentences;
  const t = time == null ? null : Math.max(0, Math.round(time * 100) / 100);
  list[step.sentence][step.kind] = t;
  if (step.kind === 'start' && step.sentence > 0) list[step.sentence - 1].end = t;
}

export function firstUnmarked(items, steps = markSteps(items)) {
  const i = steps.findIndex((s) => readMark(items, s) == null);
  return i < 0 ? steps.length : i;
}
