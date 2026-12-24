// ディクテーション：空欄にする語を選び、答えを採点する。

import { seededRandom } from '../../js/util.js';

// 会話の中で弱く短く読まれやすく、聞き逃しやすい語
const WEAK_FORMS = new Set(
  'a an the of to for at from in on and but or as than that them him her his us you your are is was were be been am do does have has had can could would should must will some any it there if so not into with by'.split(' '),
);
// アポストロフィを抜くと別の単語になるもの（書き落としを正解にしない）
const NOT_SAME = new Set(['were', 'well', 'ill', 'id', 'wed', 'hell', 'shell', 'its', 'cant', 'wont', 'lets', 'shed']);

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

export const LEVELS = [
  { value: 'few', label: '少なめ', ratio: 0.25 },
  { value: 'many', label: '多め', ratio: 0.5 },
  { value: 'all', label: '全文', ratio: 1 },
];

/** 文を「単語」と「それ以外（空白・記号）」に分ける */
export function tokenize(sentence) {
  const out = [];
  const re = /[A-Za-z0-9]+(?:[’':.,-][A-Za-z0-9]+)*/g;
  let from = 0;
  for (let m = re.exec(sentence); m; m = re.exec(sentence)) {
    if (m.index > from) out.push({ text: sentence.slice(from, m.index), word: false });
    out.push({ text: m[0], word: true });
    from = m.index + m[0].length;
  }
  if (from < sentence.length) out.push({ text: sentence.slice(from), word: false });
  return out;
}

export function plain(word) {
  return String(word).toLowerCase().replace(/[’‘`´]/g, "'").trim();
}

/** 比べるための形。大文字小文字・記号・数字のつづりの違いをそろえる */
export function canonical(input) {
  const s = plain(input).replace(/:00\b/g, '');
  const parts = s.replace(/[^a-z0-9']+/g, ' ').trim().split(' ').filter(Boolean);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const w = parts[i];
    if (w in TENS) {
      const one = ONES.indexOf(parts[i + 1]);
      if (one >= 1 && one <= 9) {
        out += TENS[w] + one;
        i += 1;
      } else out += TENS[w];
    } else if (ONES.includes(w)) out += ONES.indexOf(w);
    else out += w === 'okay' ? 'ok' : w;
  }
  return out.replace(/^'+|'+$/g, '');
}

export function sameWord(answer, input) {
  const a = canonical(answer);
  const b = canonical(input);
  if (!b) return false;
  if (a === b) return true;
  return a.replace(/'/g, '') === b && !NOT_SAME.has(b);
}

/**
 * 空欄にする単語の位置を選ぶ。
 * @param must いつも空欄にする語（前に聞き取れなかった語）
 * @param seed 変えると違う語が選ばれる（2回目以降は別の語も練習する）
 */
export function pickBlanks(tokens, level = 'many', { must = [], seed = 1 } = {}) {
  const words = tokens.map((t, i) => ({ ...t, i })).filter((t) => t.word);
  const ratio = LEVELS.find((l) => l.value === level)?.ratio ?? 0.5;
  if (ratio >= 1) return new Set(words.map((w) => w.i));
  const target = Math.max(1, Math.round(words.length * ratio));
  const rng = seededRandom(seed * 7919 + words.length);
  const mustSet = new Set(must.map(canonical));
  const first = words[0]?.i;
  const scored = words.map((w) => {
    const p = plain(w.text);
    let score = rng() * 2;
    if (mustSet.has(canonical(w.text))) score += 100;
    if (p.includes("'")) score += 1.6;
    else if (WEAK_FORMS.has(p)) score += 1.2;
    else if (p.length >= 4) score += 0.6;
    // 文の途中の大文字は人名・地名など。初めて聞く人には当てられないので避ける
    if (w.i !== first && /^[A-Z]/.test(w.text) && !/^I(?:$|[’'])/.test(w.text)) score -= 5;
    return { i: w.i, score };
  });
  const need = Math.max(target, scored.filter((s) => s.score >= 100).length);
  return new Set(
    scored
      .sort((a, b) => b.score - a.score)
      .slice(0, need)
      .map((s) => s.i),
  );
}

/** @param inputs { 位置: 入力 } */
export function grade(tokens, blanks, inputs) {
  const results = [...blanks]
    .sort((a, b) => a - b)
    .map((i) => ({ i, answer: tokens[i].text, input: String(inputs[i] ?? '').trim(), ok: sameWord(tokens[i].text, inputs[i] ?? '') }));
  const correct = results.filter((r) => r.ok).length;
  return { results, correct, total: results.length, ok: correct === results.length, missed: results.filter((r) => !r.ok).map((r) => plain(r.answer)) };
}
