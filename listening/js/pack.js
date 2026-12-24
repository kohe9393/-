// 取り込み用ファイル（.kiku）：問題・文の位置・画像を JSON で、音声をそのまま後ろにつなげた1つのファイル。
// 形式： "KIKU1\n" ＋ JSON の長さ（4バイト）＋ JSON ＋ 音声

import { PART_PLAYS } from './script.js';

const MAGIC = 'KIKU1\n';
const HEAD = MAGIC.length + 4;

export function buildPack(data, audio) {
  const json = new TextEncoder().encode(JSON.stringify(data));
  const head = new Uint8Array(HEAD);
  head.set(new TextEncoder().encode(MAGIC));
  new DataView(head.buffer).setUint32(MAGIC.length, json.length);
  return new Blob([head, json, ...(audio ? [audio] : [])], { type: 'application/octet-stream' });
}

export async function readPack(blob) {
  const head = await blob.slice(0, HEAD).arrayBuffer();
  if (head.byteLength < HEAD || new TextDecoder().decode(head.slice(0, MAGIC.length)) !== MAGIC) return null;
  const len = new DataView(head).getUint32(MAGIC.length);
  if (HEAD + len > blob.size) throw new Error('ファイルが途中で切れています');
  let data;
  try {
    data = JSON.parse(await blob.slice(HEAD, HEAD + len).text());
  } catch {
    throw new Error('ファイルの中身を読み取れませんでした');
  }
  const rest = blob.slice(HEAD + len);
  return { data, set: normalizeSet(data.set), audio: rest.size ? await rest.arrayBuffer() : null };
}

const str = (v) => (typeof v === 'string' ? v : '');
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
const img = (v) => (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(str(v)) ? v : '');

/** 外から来たデータを、アプリが前提にする形にそろえる */
export function normalizeSet(set) {
  if (!set || typeof set !== 'object' || !Array.isArray(set.items)) throw new Error('問題のデータが入っていません');
  const items = set.items
    .filter((it) => it && Array.isArray(it.sentences) && it.sentences.length)
    .map((it, n) => {
      const part = Math.min(6, Math.max(1, Math.round(Number(it.part)) || 1));
      return {
        id: str(it.id) || `item${n + 1}`,
        part,
        label: str(it.label) || `${n + 1}`,
        plays: it.plays === 1 || it.plays === 2 ? it.plays : PART_PLAYS[part],
        scene: str(it.scene),
        image: img(it.image),
        explain: str(it.explain),
        sentences: it.sentences.map((s) => ({ sp: str(s.sp), en: str(s.en), ja: str(s.ja), start: num(s.start), end: num(s.end) })),
        questions: (Array.isArray(it.questions) ? it.questions : []).map((q, i) => ({
          no: Number(q.no) || i + 1,
          prompt: str(q.prompt),
          image: img(q.image),
          choices: (Array.isArray(q.choices) ? q.choices : []).map(str),
          answer: Number(q.answer) || null,
          ...(q.group ? { group: str(q.group) } : {}),
          ...(q.order ? { order: true } : {}),
        })),
      };
    });
  if (!items.length) throw new Error('問題のデータが入っていません');
  return { id: str(set.id), name: str(set.name) || '名前のない音源', audioName: str(set.audioName), audioType: str(set.audioType) || 'audio/mpeg', items };
}

export const isMarked = (it) => it.sentences.every((s) => s.start != null && s.end != null && s.end > s.start);
export const itemRange = (it) => ({ start: it.sentences[0].start, end: it.sentences[it.sentences.length - 1].end });
export const hasAnswers = (it) => it.questions.length > 0 && it.questions.every((q) => q.answer);

/** 同じ選択肢を使う設問をまとめる（第4問の表うめ・並べ替えなど） */
export function questionGroups(questions) {
  const groups = [];
  for (const q of questions) {
    const g = q.group && groups.find((x) => x.key === q.group);
    if (g) g.questions.push(q);
    else groups.push({ key: q.group || null, questions: [q], order: !!q.order });
  }
  return groups;
}
