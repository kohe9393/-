// 聞き取れなかった文の復習：1日 → 3日 → 7日 → 15日と間隔をあける。
// 別々の日に2回聞き取れたら「苦手」から卒業し、最後の間隔まで聞き取れたら復習も終わる。

import { DAY, dayKey, startOfDay } from '../../js/util.js';

export const STEPS = [1, 3, 7, 15];

export function newSentence() {
  return { seen: 0, ok: 0, wrong: 0, step: 0, due: 0, last: 0, weak: false, run: 0, runDay: '', miss: {} };
}

export function record(prev, { ok, missed = [], now = Date.now() }) {
  const p = { ...newSentence(), ...(prev || {}) };
  const s = { ...p, miss: { ...p.miss }, seen: p.seen + 1, last: now };
  const today = dayKey(now);
  if (!ok) {
    s.wrong += 1;
    s.weak = true;
    s.run = 0;
    s.runDay = today; // 同じ日の解き直しは卒業の証拠にしない
    s.step = 0;
    s.due = startOfDay(now) + STEPS[0] * DAY;
    for (const w of missed) s.miss[w] = (s.miss[w] || 0) + 1;
    return s;
  }
  s.ok += 1;
  if (s.weak && s.runDay !== today) {
    s.run += 1;
    s.runDay = today;
    if (s.run >= 2) s.weak = false;
  }
  if (p.due && p.due <= now) {
    s.step = p.step + 1;
    s.due = s.step < STEPS.length ? startOfDay(now) + STEPS[s.step] * DAY : 0;
  }
  return s;
}

export const isDue = (s, now = Date.now()) => !!s && s.due > 0 && s.due <= now;

/** よく聞き逃す語（回数の多い順） */
export function missedWords(states, limit = 12) {
  const n = new Map();
  for (const s of states) for (const [w, c] of Object.entries(s.miss || {})) n.set(w, (n.get(w) || 0) + c);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
}
