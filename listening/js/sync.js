// 非公開の置き場所（GitHub のリポジトリ）から、新しい取り込み用ファイルを自動で受け取る。
// 鍵は読み取り専用のものを使い、この端末の中だけに保存する。

import { readPack } from './pack.js';

const API = 'https://api.github.com';
const AGAIN = 10 * 60 * 1000;

/** 公開先が <名前>.github.io なら、同じ名前の人の置き場所を最初の候補にする */
export function defaultRepo(host = globalThis.location?.hostname || '') {
  const owner = /^([a-z\d-]+)\.github\.io$/i.exec(host)?.[1];
  return owner ? `${owner}/kiku-packs` : '';
}

export function cleanRepo(text) {
  const m = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(text).trim());
  return m ? `${m[1]}/${m[2]}` : '';
}

/** 一覧のうち、まだ受け取っていないもの。新しい年度を先にする。all なら端末から消したものも含める */
export function pending(files, got, has, all = false) {
  return files
    .filter((f) => got[f.path]?.sha !== f.sha || (all && !has(got[f.path].id)))
    .sort((a, b) => {
      const year = (f) => Number(/\d{4}/.exec(f.name)?.[0]) || 0;
      return year(b) - year(a) || (a.name < b.name ? -1 : 1);
    });
}

class SyncError extends Error {}

async function get(cfg, path, raw) {
  let res;
  try {
    res = await fetch(`${API}/repos/${cfg.repo}/${path}`, {
      headers: { Authorization: `Bearer ${cfg.key}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout?.(raw ? 300000 : 20000),
    });
  } catch {
    const e = new SyncError('つながりませんでした。電波のよい所で、もう一度お試しください');
    e.offline = true;
    throw e;
  }
  if (res.ok) return res;
  if (res.status === 401) throw new SyncError('鍵が正しくないか、期限が切れています。新しい鍵を登録してください');
  if (res.status === 404) throw new SyncError('置き場所が見つかりません。鍵を作るときに、この置き場所を選んだか確かめてください');
  if (res.status === 403 || res.status === 429) throw new SyncError('いまは読み取れません。鍵の「Contents」が読み取り可になっているか確かめるか、時間をおいてお試しください');
  throw new SyncError(`置き場所から読み取れませんでした（${res.status}）`);
}

export class Sync {
  constructor(store) {
    this.store = store;
    this.running = null;
    this.checked = 0;
    /** 画面に出す状態。{ now, total, name } は受け取り中 */
    this.state = { now: 0, total: 0, name: '', error: '' };
    this.onChange = () => {};
    this.onSaved = () => {};
  }

  get config() {
    return this.store.settings.sync;
  }

  #set(state) {
    this.state = { now: 0, total: 0, name: '', error: '', ...state };
    this.onChange(this.state);
  }

  /** 鍵を試し、使えたら保存する */
  async connect(repo, key) {
    const cfg = { repo, key };
    await this.list(cfg);
    this.store.setSetting('sync', { ...cfg, got: this.config?.repo === repo ? this.config.got : {} });
  }

  disconnect() {
    this.store.setSetting('sync', null);
    this.#set({});
  }

  async list(cfg) {
    const files = await (await get(cfg, 'contents/')).json();
    if (!Array.isArray(files)) throw new SyncError('置き場所の中身を読み取れませんでした');
    return files.filter((f) => f.type === 'file' && /\.kiku$/i.test(f.name));
  }

  /** 開いたとき・戻ってきたときの確認。続けて何度も呼ばれても、しばらくは確認しない */
  auto() {
    if (this.config && !this.running && Date.now() - this.checked > AGAIN) return this.run().catch(() => {});
  }

  /** 受け取った数を返す。同時には1つしか動かさない */
  run(all = false) {
    this.running ??= this.#run(all).finally(() => (this.running = null));
    return this.running;
  }

  async #run(all) {
    const { store } = this;
    const cfg = this.config;
    if (!cfg) return 0;
    let done = 0;
    try {
      const todo = pending(await this.list(cfg), cfg.got, (id) => !!store.set(id), all);
      const failed = [];
      for (const f of todo) {
        if (this.config?.key !== cfg.key) return done; // 途中で解除された
        this.#set({ now: done + failed.length + 1, total: todo.length, name: f.name });
        const blob = await (await get(cfg, `git/blobs/${f.sha}`, true)).blob();
        // 読めないファイルも記録しておき、開くたびに同じものを受け取り直さない
        const pack = await readPack(blob).catch(() => null);
        if (pack?.set.id) {
          await store.saveSet(pack.set, pack.audio && { data: pack.audio, type: pack.set.audioType }).catch((e) => {
            throw new SyncError(e?.name === 'QuotaExceededError' ? '端末の空き容量が足りません' : '端末に保存できませんでした');
          });
          done++;
        } else failed.push(f.name);
        // 受け取っている間に解除されていたら、鍵を書き戻さない
        if (this.config?.key === cfg.key) store.setSetting('sync', { ...this.config, got: { ...this.config.got, [f.path]: { sha: f.sha, id: pack?.set.id || '' } } });
        if (pack?.set.id) this.onSaved(pack.set.id);
      }
      this.checked = Date.now();
      this.#set({ error: failed.length ? `取り込めなかったファイル：${failed.join('、')}` : '' });
      return done;
    } catch (e) {
      this.#set({ error: e instanceof SyncError ? e.message : '受け取りの途中で止まりました。もう一度お試しください', offline: !!e.offline });
      throw e;
    }
  }
}
