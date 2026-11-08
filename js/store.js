// データの保存（端末の localStorage）。単語帳・学習記録・設定をまとめて1つの JSON で持つ。

import { dayKey, normalizeText, uid } from './util.js';
import { newState, noteConfusion, review, status } from './srs.js';
import { toCSV } from './parser.js';

export const STORAGE_KEY = 'mekuru.v1';

export const DEFAULT_SETTINGS = {
  dailyGoal: 30, // 1日の目標回答数（1回の出題数にもなる）
  direction: 'term', // term: 単語→意味 / meaning: 意味→単語 / mix
  autoSpeak: false,
  showButtons: false, // スワイプの代わりに押せるボタン
  autoAdvance: true, // 4択で正解したら自動で次へ
  theme: 'light', // 端末がダークモードでも、明るい画面で始める
  deck: 'all',
  coachQ: false, // 操作説明を見たか（出題側）
  coachA: false, // 操作説明を見たか（答え側）
};

// 以前の版（streak / interval / ease）の記録を今の形に合わせる
function migrateState(st) {
  if (!st || typeof st !== 'object' || 'iv' in st) return st;
  const s = { ...newState(), seen: st.seen || 0, correct: st.correct || 0, wrong: st.wrong || 0, last: st.last || 0, hist: st.hist || '', conf: st.conf || {} };
  s.iv = st.interval || 0;
  s.ef = st.ease || 2.5;
  s.due = st.due || 0;
  s.n = st.streak || 0;
  s.lapses = st.lapses || 0;
  if (s.seen && s.hist.endsWith('0')) {
    s.weak = 'miss';
    s.weakAt = s.last;
  }
  return s;
}

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    memory: true,
  };
}

export function browserStorage() {
  try {
    const s = globalThis.localStorage;
    s.setItem('__mekuru_probe', '1');
    s.removeItem('__mekuru_probe');
    return s;
  } catch {
    return memoryStorage();
  }
}

function emptyData() {
  return { version: 1, decks: [], stats: {}, daily: {}, settings: { ...DEFAULT_SETTINGS } };
}

function cleanEntry(e) {
  return {
    term: String(e.term ?? '').trim(),
    meaning: String(e.meaning ?? '').trim(),
    example: String(e.example ?? '').trim(),
    note: String(e.note ?? '').trim(),
  };
}

function validate(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.decks)) throw new Error('単語帳のデータが見つかりません');
  const out = emptyData();
  out.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  // v2.1 から明るい画面が標準。それ以前の「自動」は明るい画面に切り替える
  if (!out.settings.themeV) {
    if (out.settings.theme === 'auto') out.settings.theme = 'light';
    out.settings.themeV = 1;
  }
  out.stats = {};
  for (const [id, st] of Object.entries(data.stats && typeof data.stats === 'object' ? data.stats : {})) out.stats[id] = migrateState(st);
  out.daily = data.daily && typeof data.daily === 'object' ? data.daily : {};
  out.decks = data.decks.map((d) => ({
    id: String(d.id || uid()),
    name: String(d.name || '単語帳'),
    createdAt: d.createdAt || Date.now(),
    words: (Array.isArray(d.words) ? d.words : [])
      .map((w) => ({ id: String(w.id || uid()), ...cleanEntry(w), createdAt: w.createdAt || Date.now(), ...(w.updatedAt ? { updatedAt: w.updatedAt } : {}) }))
      .filter((w) => w.term && w.meaning),
  }));
  return out;
}

function structuredCloneSafe(v) {
  return JSON.parse(JSON.stringify(v));
}

export class Store {
  constructor(storage = browserStorage()) {
    this.storage = storage;
    this.persistent = !storage.memory;
    this.listeners = new Set();
    this.lastSaveOk = true;
    this.data = this.load();
    this.reindex();
  }

  load() {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (raw) return validate(JSON.parse(raw));
    } catch {
      /* 壊れたデータは読み捨てる */
    }
    return emptyData();
  }

  save() {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.lastSaveOk = true;
    } catch {
      this.lastSaveOk = false;
    }
    for (const fn of this.listeners) fn(this);
    return this.lastSaveOk;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  reindex() {
    this.index = new Map();
    for (const deck of this.data.decks) for (const word of deck.words) this.index.set(word.id, { word, deck });
  }

  // ---- 設定 ----
  get settings() {
    return this.data.settings;
  }

  setSetting(key, value) {
    this.data.settings[key] = value;
    this.save();
  }

  // ---- 単語帳 ----
  get decks() {
    return this.data.decks;
  }

  deck(id) {
    return this.data.decks.find((d) => d.id === id) || null;
  }

  /** deckId が 'all' ならすべての単語帳の単語 */
  words(deckId = 'all') {
    if (deckId === 'all') return this.data.decks.flatMap((d) => d.words);
    return this.deck(deckId)?.words ?? [];
  }

  word(id) {
    return this.index.get(id)?.word ?? null;
  }

  deckOf(wordId) {
    return this.index.get(wordId)?.deck ?? null;
  }

  createDeck(name, entries = []) {
    const deck = { id: uid(), name: String(name || '').trim() || '新しい単語帳', createdAt: Date.now(), words: [] };
    this.data.decks.push(deck);
    const result = this.addEntries(deck.id, entries, { save: false });
    this.save();
    return { deck, ...result };
  }

  addEntries(deckId, entries, { save = true } = {}) {
    const deck = this.deck(deckId);
    if (!deck) throw new Error('単語帳が見つかりません');
    const existing = new Set(deck.words.map((w) => normalizeText(w.term)));
    let added = 0;
    let duplicates = 0;
    for (const raw of entries) {
      const entry = cleanEntry(raw);
      if (!entry.term || !entry.meaning) continue;
      const key = normalizeText(entry.term);
      if (existing.has(key)) {
        duplicates += 1;
        continue;
      }
      existing.add(key);
      const word = { id: uid() + added.toString(36), ...entry, createdAt: Date.now() };
      deck.words.push(word);
      this.index.set(word.id, { word, deck });
      added += 1;
    }
    if (save) this.save();
    return { added, duplicates };
  }

  renameDeck(id, name) {
    const deck = this.deck(id);
    if (!deck || !String(name).trim()) return;
    deck.name = String(name).trim();
    this.save();
  }

  deleteDeck(id) {
    const deck = this.deck(id);
    if (!deck) return;
    for (const w of deck.words) delete this.data.stats[w.id];
    this.data.decks = this.data.decks.filter((d) => d.id !== id);
    if (this.settings.deck === id) this.settings.deck = 'all';
    this.reindex();
    this.save();
  }

  updateWord(id, patch) {
    const word = this.word(id);
    if (!word) return;
    const next = cleanEntry({ ...word, ...patch });
    if (!next.term || !next.meaning) return;
    Object.assign(word, next, { updatedAt: Date.now() });
    this.save();
  }

  deleteWord(id) {
    const deck = this.deckOf(id);
    if (!deck) return;
    deck.words = deck.words.filter((w) => w.id !== id);
    delete this.data.stats[id];
    this.index.delete(id);
    this.save();
  }

  // ---- 学習記録 ----
  state(id) {
    return this.data.stats[id] || null;
  }

  getState = (id) => this.state(id);

  /**
   * 回答を記録する。戻り値を undo() に渡すと記録前に戻せる。
   * @param answer { correct, confidence, ms, confusedWith, now }
   */
  record(id, { correct, confidence = 'mid', ms = null, confusedWith = null, now = Date.now() } = {}) {
    const prev = this.state(id);
    const key = dayKey(now);
    const prevDay = this.data.daily[key] ? structuredCloneSafe(this.data.daily[key]) : null;
    let s = review(prev || newState(), { correct, confidence, ms, now });
    if (!correct && confusedWith && confusedWith !== id) s = noteConfusion(s, confusedWith);
    this.data.stats[id] = s;

    const day = this.data.daily[key] || { a: 0, c: 0, u: [], m: [], g: 0 };
    day.u = day.u || [];
    day.m = day.m || [];
    day.g = day.g || 0;
    day.a += 1;
    if (correct) day.c += 1;
    if (!day.u.includes(id)) day.u.push(id);
    if (!correct && !day.m.includes(id)) day.m.push(id);
    if (status(prev) !== 'learned' && status(s) === 'learned') day.g += 1;
    this.data.daily[key] = day;
    this.save();
    return { id, prev, next: s, key, prevDay };
  }

  undo(token) {
    if (!token) return;
    if (token.prev) this.data.stats[token.id] = token.prev;
    else delete this.data.stats[token.id];
    if (token.prevDay) this.data.daily[token.key] = token.prevDay;
    else delete this.data.daily[token.key];
    this.save();
  }

  resetStats(ids = null) {
    if (!ids) {
      this.data.stats = {};
      this.data.daily = {};
    } else for (const id of ids) delete this.data.stats[id];
    this.save();
  }

  // ---- バックアップ ----
  exportBackup() {
    return JSON.stringify({ app: 'mekuru', exportedAt: new Date().toISOString(), ...this.data }, null, 1);
  }

  restoreBackup(text) {
    const parsed = typeof text === 'string' ? JSON.parse(text) : text;
    this.data = validate(parsed);
    this.reindex();
    this.save();
    return { decks: this.data.decks.length, words: this.index.size };
  }

  /**
   * ほかの端末の同期ファイルを、いまのデータに統合する（置き換えない）。
   * ・単語帳は同じもの（id、なければ名前）にまとめ、ない単語だけ足す（同じ単語は見出し語で判定）
   * ・単語の中身は、あとから編集したほうを使う
   * ・学習記録は、単語ごとに最後に答えたほうを使う
   * ・日ごとの記録は、多いほうの回数と、両方の単語をあわせたものにする
   */
  mergeBackup(text) {
    const incoming = validate(typeof text === 'string' ? JSON.parse(text) : text);
    const remap = new Map(); // 取り込む側の単語 id → こちらの単語 id
    let newDecks = 0;
    let newWords = 0;
    for (const deck of incoming.decks) {
      let local = this.deck(deck.id) || this.data.decks.find((d) => d.name === deck.name);
      if (!local) {
        local = { id: deck.id, name: deck.name, createdAt: deck.createdAt, words: [] };
        this.data.decks.push(local);
        newDecks += 1;
      }
      const byTerm = new Map(local.words.map((w) => [normalizeText(w.term), w]));
      const byId = new Map(local.words.map((w) => [w.id, w]));
      for (const word of deck.words) {
        const mine = byId.get(word.id) || byTerm.get(normalizeText(word.term));
        if (mine) {
          remap.set(word.id, mine.id);
          if ((word.updatedAt || 0) > (mine.updatedAt || 0)) Object.assign(mine, cleanEntry(word), { updatedAt: word.updatedAt });
          continue;
        }
        const copy = { ...word, id: this.index.has(word.id) ? uid() + newWords.toString(36) : word.id };
        local.words.push(copy);
        this.index.set(copy.id, { word: copy, deck: local });
        byTerm.set(normalizeText(copy.term), copy);
        remap.set(word.id, copy.id);
        newWords += 1;
      }
    }
    for (const [id, st] of Object.entries(incoming.stats)) {
      const to = remap.get(id);
      if (!to) continue;
      const mine = this.data.stats[to];
      if (!mine || (st.last || 0) > (mine.last || 0)) {
        const conf = {};
        for (const [other, n] of Object.entries(st.conf || {})) if (remap.has(other)) conf[remap.get(other)] = n;
        this.data.stats[to] = { ...st, conf };
      }
    }
    const ids = (list) => (list || []).map((id) => remap.get(id) || id);
    for (const [key, day] of Object.entries(incoming.daily)) {
      const mine = this.data.daily[key];
      if (!mine) {
        this.data.daily[key] = { ...day, u: ids(day.u), m: ids(day.m) };
        continue;
      }
      mine.a = Math.max(mine.a || 0, day.a || 0);
      mine.c = Math.max(mine.c || 0, day.c || 0);
      mine.g = Math.max(mine.g || 0, day.g || 0);
      mine.u = [...new Set([...(mine.u || []), ...ids(day.u)])];
      mine.m = [...new Set([...(mine.m || []), ...ids(day.m)])];
    }
    this.reindex();
    this.save();
    return { newDecks, newWords, decks: this.data.decks.length, words: this.index.size };
  }

  exportDeckCSV(deckId) {
    const deck = this.deck(deckId);
    if (!deck) return '';
    return toCSV([['単語', '意味', '例文', 'メモ'], ...deck.words.map((w) => [w.term, w.meaning, w.example, w.note])]);
  }

  clearAll() {
    this.data = emptyData();
    this.reindex();
    this.save();
  }
}
