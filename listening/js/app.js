// 画面の切り替えと起動処理

import { toast } from '../../js/ui.js';
import { el } from '../../js/util.js';
import { Player } from './player.js';
import { Store } from './store.js';
import { Sync } from './sync.js';
import * as home from './views/home.js';
import * as sources from './views/sources.js';
import * as importer from './views/import.js';
import * as mark from './views/mark.js';
import * as items from './views/items.js';
import * as solve from './views/solve.js';
import * as exam from './views/exam.js';
import * as dictation from './views/dictation.js';
import * as listen from './views/listen.js';
import * as weak from './views/weak.js';

const VIEWS = { home, sources, import: importer, mark, items, solve, exam, dictation, listen, weak };
const viewRoot = document.getElementById('view');
const player = new Player();
player.onError = () => toast('音声を再生できませんでした。もう一度押してください');
let store;
let sync;
let current = null;

// 自動取り込みで音源が増えたとき、描き直してよい画面（問題を解いている途中などは触らない）
const LIVE = ['home', 'sources'];
// 一覧の画面は、戻ってきたときに同じ場所から見られるようにする
const LISTS = ['home', 'items'];
const scrolls = new Map();
const place = (name, params) => (LISTS.includes(name) ? `${name} ${params.setId || ''} ${params.part || ''}` : null);

function go(name, params = {}) {
  if (current) scrolls.set(place(current.name, current.params), viewRoot.scrollTop);
  try {
    current?.cleanup?.();
  } catch {
    /* 前の画面の後片付けに失敗しても進める */
  }
  player.stop();
  const ctx = { store, sync, player, go, params, refresh: () => go(name, params) };
  const out = VIEWS[name].render(ctx);
  current = { name, params, cleanup: out.cleanup, onSync: out.onSync };
  document.documentElement.dataset.mode = name === 'home' ? 'browse' : 'study';
  viewRoot.replaceChildren(out.el);
  viewRoot.scrollTop = scrolls.get(place(name, params) || '') || 0;
  freshen();
}

// 新しい版が届いたら、解いている途中や受け取り中でないときに読み直す
let stale = false;
function freshen() {
  if (stale && LIVE.includes(current?.name) && !sync?.state.total && !document.querySelector('dialog[open]')) location.reload();
}

async function boot() {
  try {
    store = await Store.open();
  } catch {
    viewRoot.replaceChildren(
      el('div', { class: 'page' }, el('div', { class: 'card empty' }, el('b', {}, 'データの保存場所を開けませんでした'), el('p', {}, 'プライベートブラウズでは使えないことがあります。ふつうのタブか、ホーム画面のアプリから開いてください。'))),
    );
    return;
  }
  store.onError = () => toast('端末に保存できませんでした。空き容量を確認してください');
  // 容量が足りないときに、音声がブラウザに消されないように頼んでおく
  navigator.storage?.persist?.().catch(() => {});
  sync = new Sync(store);
  sync.onChange = () => current?.onSync?.();
  sync.onSaved = (id) => {
    if (!LIVE.includes(current?.name)) return;
    player.unload(id);
    const top = viewRoot.scrollTop;
    go(current.name, current.params);
    viewRoot.scrollTop = top;
  };
  go('home');
  sync.auto();
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sync.auto());
  window.addEventListener('online', () => sync.auto());
}

boot();

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const sw = navigator.serviceWorker;
  let had = !!sw.controller; // はじめて登録したときは、もう最新なので読み直さない
  sw.addEventListener('controllerchange', () => {
    stale = had;
    had = true;
    freshen();
  });
  window.addEventListener('load', async () => {
    try {
      const reg = await sw.register('sw.js');
      // ホーム画面のアプリは閉じずに残っていることが多いので、戻ってきたときにも確かめる
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => {}));
    } catch {
      /* プレビュー環境などでは登録できないことがある */
    }
  });
}
