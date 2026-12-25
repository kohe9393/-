// 端末への保存（IndexedDB）。音声は大きいので別に置き、使うときだけ読み出す。

import { dayKey, uid } from '../../js/util.js';
import { hasAnswers, isMarked } from './pack.js';
import { newSentence, record, isDue } from './review.js';

const DB = 'kiku';
const KINDS = ['attempts', 'sentences', 'exams']; // 音源ごとの記録。キーは「音源の id/…」
export const DEFAULTS = { goal: 20, rate: 1, level: 'many', showScript: true, showJa: false, setId: '', hintClosed: false, sync: null };

const wait = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

function openDb() {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => {
    for (const name of ['sets', 'audio', 'kv']) req.result.createObjectStore(name);
  };
  return wait(req);
}

export class Store {
  constructor(db) {
    this.db = db;
    this.sets = [];
    this.audioIds = new Set();
    this.progress = { attempts: {}, sentences: {}, exams: {}, daily: {} };
    /** 通しで解いている途中の記録。{ 音源の id: { t, answers } } */
    this.running = {};
    this.settings = { ...DEFAULTS };
    this.onError = () => {};
  }

  static async open() {
    const store = new Store(await openDb());
    const tx = store.db.transaction(['sets', 'audio', 'kv']);
    const [sets, audioIds, progress, settings, running] = await Promise.all([
      wait(tx.objectStore('sets').getAll()),
      wait(tx.objectStore('audio').getAllKeys()),
      wait(tx.objectStore('kv').get('progress')),
      wait(tx.objectStore('kv').get('settings')),
      wait(tx.objectStore('kv').get('running')),
    ]);
    store.sets = sets.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    store.audioIds = new Set(audioIds);
    Object.assign(store.progress, progress);
    Object.assign(store.settings, settings);
    Object.assign(store.running, running);
    return store;
  }

  /** 書き込みが終わるまで待つ。失敗（容量不足など）は onError で知らせてから投げ直す */
  async write(names, fn) {
    try {
      const tx = this.db.transaction(names, 'readwrite');
      fn(tx);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch (e) {
      this.onError(e);
      throw e;
    }
  }

  // ---- 音源 ----

  get current() {
    return this.sets.find((s) => s.id === this.settings.setId) || this.sets[this.sets.length - 1] || null;
  }

  set(id) {
    return this.sets.find((s) => s.id === id) || null;
  }

  /** 音声がなければ audio は null。同じ id の音源は置き換え、音声は渡されたときだけ差し替える */
  async saveSet(set, audio) {
    const old = this.set(set.id);
    const next = { ...set, id: set.id || uid(), createdAt: old?.createdAt || set.createdAt || Date.now() };
    await this.write(['sets', 'audio'], (tx) => {
      tx.objectStore('sets').put(next, next.id);
      if (audio) tx.objectStore('audio').put(audio, next.id);
    });
    if (audio) this.audioIds.add(next.id);
    this.sets = old ? this.sets.map((s) => (s === old ? next : s)) : [...this.sets, next];
    return next;
  }

  async removeSet(id) {
    const mine = (key) => key.startsWith(`${id}/`);
    const strip = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !mine(k)));
    const progress = { ...this.progress, ...Object.fromEntries(KINDS.map((k) => [k, strip(this.progress[k])])) };
    const { [id]: _, ...running } = this.running;
    await this.write(['sets', 'audio', 'kv'], (tx) => {
      tx.objectStore('sets').delete(id);
      tx.objectStore('audio').delete(id);
      tx.objectStore('kv').put(progress, 'progress');
      tx.objectStore('kv').put(running, 'running');
    });
    this.progress = progress;
    this.running = running;
    this.sets = this.sets.filter((s) => s.id !== id);
    this.audioIds.delete(id);
  }

  audio(id) {
    return wait(this.db.transaction('audio').objectStore('audio').get(id));
  }

  /** この音源の学習記録（書き出し用） */
  progressOf(id) {
    const pick = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith(`${id}/`)).map(([k, v]) => [k.slice(id.length + 1), v]));
    return Object.fromEntries(KINDS.map((k) => [k, pick(this.progress[k])]));
  }

  /** 端末にまだ記録がない問題・文だけ、書き出したファイルの記録で補う */
  mergeProgress(id, extra) {
    if (!extra || typeof extra !== 'object') return;
    for (const kind of KINDS)
      for (const [k, v] of Object.entries(extra[kind] || {})) {
        if (v && typeof v === 'object') this.progress[kind][`${id}/${k}`] ??= v;
      }
    this.saveProgress();
  }

  // ---- 学習の記録 ----

  saveProgress() {
    this.write(['kv'], (tx) => tx.objectStore('kv').put(this.progress, 'progress')).catch(() => {});
  }

  setSetting(key, value) {
    this.settings[key] = value;
    this.write(['kv'], (tx) => tx.objectStore('kv').put(this.settings, 'settings')).catch(() => {});
  }

  #attempt(set, item, answers) {
    const ok = item.questions.map((q, i) => (answers[i] === q.answer ? 1 : 0));
    const key = `${set.id}/${item.id}`;
    this.progress.attempts[key] = [...(this.progress.attempts[key] || []), { t: Date.now(), answers, ok }].slice(-20);
  }

  addAttempt(set, item, answers) {
    this.#attempt(set, item, answers);
    this.saveProgress();
  }

  /** 通しで解いている途中の記録。state が null なら消す */
  saveRunning(id, state) {
    if (state) this.running[id] = state;
    else delete this.running[id];
    this.write(['kv'], (tx) => tx.objectStore('kv').put(this.running, 'running')).catch(() => {});
  }

  /** 通しの採点。1題ごとの記録（正答率・一覧の印）にも同じ答えを残す */
  addExam(set, items, answers) {
    for (const item of items) this.#attempt(set, item, answers[item.id]);
    const key = `${set.id}/exam`;
    this.progress.exams[key] = [...(this.progress.exams[key] || []), { t: Date.now(), answers }].slice(-10);
    this.saveProgress();
    this.saveRunning(set.id, null);
  }

  /** 通しで解いた記録（古い順） */
  exams(set) {
    return this.progress.exams[`${set.id}/exam`] || [];
  }

  lastAttempt(set, item) {
    return this.progress.attempts[`${set.id}/${item.id}`]?.at(-1) || null;
  }

  sentence(set, item, n) {
    return this.progress.sentences[`${set.id}/${item.id}/${n}`] || null;
  }

  recordSentence(set, item, n, result) {
    const key = `${set.id}/${item.id}/${n}`;
    const next = record(this.progress.sentences[key] || newSentence(), result);
    this.progress.sentences[key] = next;
    const day = dayKey();
    this.progress.daily[day] = (this.progress.daily[day] || 0) + 1;
    this.saveProgress();
    return next;
  }

  get today() {
    return this.progress.daily[dayKey()] || 0;
  }

  // ---- 集計 ----

  canPlay(set, item) {
    return this.audioIds.has(set.id) && isMarked(item);
  }

  /** 記録のある文を、元の問題とあわせて返す */
  sentences(filter = () => true) {
    const out = [];
    for (const set of this.sets)
      for (const item of set.items)
        item.sentences.forEach((s, n) => {
          const st = this.sentence(set, item, n);
          if (st && filter(st)) out.push({ set, item, n, s, st });
        });
    return out;
  }

  due() {
    return this.sentences((st) => isDue(st)).filter((x) => this.canPlay(x.set, x.item)).sort((a, b) => a.st.due - b.st.due);
  }

  weak() {
    return this.sentences((st) => st.weak).sort((a, b) => b.st.last - a.st.last);
  }

  /** 大問別の正答率（問題ごとに最後の解答で数える） */
  accuracy() {
    return [1, 2, 3, 4, 5, 6].map((part) => {
      let ok = 0;
      let total = 0;
      for (const set of this.sets)
        for (const item of set.items) {
          const last = item.part === part && this.lastAttempt(set, item);
          if (last) {
            ok += last.ok.reduce((a, b) => a + b, 0);
            total += last.ok.length;
          }
        }
      return { part, ok, total };
    });
  }

  unsolved() {
    return this.sets.flatMap((set) => set.items.filter((it) => hasAnswers(it) && this.canPlay(set, it) && !this.lastAttempt(set, it)));
  }
}
