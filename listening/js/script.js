// スクリプト（英文の原稿）を読み取って、問題ごと・文ごとに分ける。
// 2つの書き方に対応する：
//   1. 「# 第3問 問12」で始まるアプリの書式（設問・選択肢・正解・訳も書ける）
//   2. 「Question No. 12」で始まる試験のスクリプト（PDF からのコピー。日本語の指示文は読み飛ばす）

export const PART_PLAYS = { 1: 2, 2: 2, 3: 1, 4: 1, 5: 1, 6: 1 };

const JP = /[぀-ヿ一-鿿]/;
const CIRCLED = '①②③④⑤⑥⑦⑧⑨';
const ABBR = /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|St|vs|etc|No|Prof|Jr|Sr|[A-Z])\.$/;

export function toHalf(s) {
  return String(s ?? '')
    .replace(/[０-９Ａ-Ｚａ-ｚ：＃）．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ');
}

export function wordCount(s) {
  return (String(s).match(/[A-Za-z0-9][A-Za-z0-9'’:-]*/g) || []).length;
}

/** 英文を文に分ける。1〜2語だけの短い文（"OK." など）は隣の文とまとめる */
export function splitSentences(text) {
  const src = String(text).replace(/\s+/g, ' ').trim();
  if (!src) return [];
  const raw = [];
  let from = 0;
  const re = /[.!?]+["”’')]*(?=\s+["“‘'(]?[A-Z0-9])/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const end = m.index + m[0].length;
    const piece = src.slice(from, end);
    if (m[0][0] === '.' && ABBR.test(piece) && !/\bI\.$/.test(piece)) continue;
    raw.push(piece.trim());
    from = end;
  }
  raw.push(src.slice(from).trim());
  const out = [];
  let carry = '';
  for (const s of raw.filter(Boolean)) {
    const joined = carry ? `${carry} ${s}` : s;
    if (wordCount(joined) <= 2) carry = joined;
    else {
      out.push(joined);
      carry = '';
    }
  }
  if (carry) {
    if (out.length) out[out.length - 1] += ` ${carry}`;
    else out.push(carry);
  }
  return out;
}

const splitJa = (s) => (String(s).match(/[^。！？!?]+[。！？!?]*[」』]?/g) || []).map((x) => x.trim()).filter(Boolean);

/** 話者ごとの発言（turn）を、練習の単位である文に分ける */
export function turnsToSentences(turns) {
  return turns.flatMap(({ sp, en, ja }) => {
    const list = splitSentences(en);
    const jas = ja ? splitJa(ja) : [];
    const aligned = jas.length === list.length;
    return list.map((s, i) => ({ sp: sp || '', en: s, ja: aligned ? jas[i] : ja || '', start: null, end: null }));
  });
}

function partOf(q) {
  if (q <= 8) return 1;
  if (q <= 11) return 2;
  if (q <= 17) return 3;
  if (q <= 26) return 4;
  if (q <= 33) return 5;
  return 6;
}

function makeItem({ part, label, nos }) {
  const p = part >= 1 && part <= 6 ? part : partOf(nos[0] || 1);
  return { id: '', part: p, label, plays: PART_PLAYS[p], scene: '', image: '', explain: '', nos, sentences: [], questions: [] };
}

function finish(items) {
  const used = new Set();
  return items
    .filter((it) => it.turns.length)
    .map(({ turns, nos, printed, choices, answers, ...it }) => {
      it.sentences = turnsToSentences(turns);
      const base = nos.length ? `q${nos.join('-')}` : 'item';
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
      used.add(id);
      it.id = id;
      if (choices?.length || answers?.length) {
        const count = Math.max(1, answers.length);
        const max = Math.max(4, ...answers);
        const opts = choices.length ? choices : Array.from({ length: max }, () => '');
        it.questions = Array.from({ length: count }, (_, i) => ({
          no: nos.length ? nos[0] + i : i + 1,
          prompt: printed || '',
          image: '',
          choices: opts,
          answer: answers[i] ?? null,
          ...(count > 1 ? { group: 'a' } : {}),
        }));
      }
      return it;
    });
}

function rangeOf(text) {
  const n = (text.match(/\d+/g) || []).map(Number);
  if (!n.length) return [];
  const to = n.length > 1 ? n[n.length - 1] : n[0];
  return to >= n[0] && to - n[0] < 20 ? Array.from({ length: to - n[0] + 1 }, (_, i) => n[0] + i) : [n[0]];
}

const SPEAKER = /^([A-Z][A-Za-z.]*(?: [A-Z0-9])?)\s*:\s*(.*)$/;

function parseAppFormat(lines) {
  const items = [];
  let it = null;
  let last = null; // 続きの行をつなぐ相手
  for (const raw of lines) {
    const line = toHalf(raw).trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^#+\s*(.+)$/))) {
      const part = Number(m[1].match(/第\s*(\d)\s*問/)?.[1] || 0);
      const rest = m[1].replace(/第\s*\d\s*問/, '').trim();
      const nos = rangeOf(rest);
      it = { ...makeItem({ part, label: rest || m[1].trim(), nos }), turns: [], printed: '', choices: [], answers: [] };
      items.push(it);
      last = null;
    } else if (!it) {
      continue;
    } else if ((m = line.match(/^(?:答え?|正解|解答)\s*:\s*(.+)$/))) {
      it.answers = [...m[1]].map((c) => (CIRCLED.includes(c) ? CIRCLED.indexOf(c) + 1 : Number(c))).filter((n) => n >= 1 && n <= 9);
      last = null;
    } else if ((m = line.match(/^訳\s*:\s*(.+)$/))) {
      const t = [...it.turns].reverse().find(Boolean);
      if (t) t.ja = t.ja ? `${t.ja}${m[1]}` : m[1];
      last = null;
    } else if ((m = line.match(/^(?:場面|状況)\s*:\s*(.+)$/))) {
      it.scene = m[1];
      last = null;
    } else if ((m = line.match(/^設問\s*:\s*(.+)$/))) {
      it.printed = m[1];
      last = null;
    } else if ((m = line.match(/^解説\s*:\s*(.+)$/))) {
      it.explain = m[1];
      last = null;
    } else if ((m = line.match(/^(?:([1-9])\s*[).]|([①-⑨]))\s*(.+)$/))) {
      it.choices.push(m[3]);
      last = { append: (s) => (it.choices[it.choices.length - 1] += ` ${s}`) };
    } else if ((m = line.match(/^(?:Q|Question)\s*:\s*(.*)$/)) && it.part !== 2) {
      // 第2問以外の問いは音声ではなく、冊子に印刷されている
      it.printed = m[1];
      last = { append: (s) => (it.printed += ` ${s}`) };
    } else {
      m = line.match(SPEAKER);
      if (m) {
        const t = { sp: m[1] === 'Question' ? 'Q' : m[1], en: m[2], ja: '' };
        it.turns.push(t);
        last = { append: (s) => (t.en += ` ${s}`) };
      } else if (last) last.append(line);
      else if (!JP.test(line)) {
        const t = { sp: '', en: line, ja: '' };
        it.turns.push(t);
        last = { append: (s) => (t.en += ` ${s}`) };
      }
    }
  }
  return finish(items);
}

function parseExamFormat(lines) {
  const items = [];
  let it = null;
  let turn = null;
  let part = 0;
  for (const raw of lines) {
    const line = toHalf(raw).trim();
    let m;
    if ((m = line.match(/^Questions?\s+No\.?\s*(.+)$/i))) {
      const nos = rangeOf(m[1]);
      const label = nos.length > 1 ? `問${nos[0]}〜${nos[nos.length - 1]}` : `問${nos[0] ?? ''}`;
      it = { ...makeItem({ part, label, nos }), turns: [] };
      items.push(it);
      turn = null;
    } else if (JP.test(line)) {
      // 日本語の指示文が出たら、その問題の英文は終わり
      const p = line.match(/^第\s*(\d)\s*問/);
      if (p) part = Number(p[1]);
      it = null;
      turn = null;
    } else if (!it || /^\d{0,3}$/.test(line)) {
      if (!line && turn && !turn.sp) turn = null; // 段落の切れ目
    } else if (/^Question\s*:/.test(line)) {
      turn = { sp: 'Q', en: line.replace(/^Question\s*:\s*/, '') };
      it.turns.push(turn);
    } else if ((m = line.match(/^([①-⑨])\s*(.*)$/))) {
      turn = { sp: m[1], en: m[2] };
      it.turns.push(turn);
    } else if ((m = line.match(SPEAKER))) {
      turn = { sp: m[1], en: m[2] };
      it.turns.push(turn);
    } else if (turn) turn.en += ` ${line}`;
    else {
      turn = { sp: '', en: line };
      it.turns.push(turn);
    }
  }
  return finish(items);
}

export function parseScript(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\f/g, '\n').split('\n');
  return lines.some((l) => /^\s*[#＃]/.test(l)) ? parseAppFormat(lines) : parseExamFormat(lines);
}

export function summarize(items) {
  return {
    items: items.length,
    sentences: items.reduce((n, it) => n + it.sentences.length, 0),
    questions: items.reduce((n, it) => n + it.questions.length, 0),
    answers: items.reduce((n, it) => n + it.questions.filter((q) => q.answer).length, 0),
  };
}
