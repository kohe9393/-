import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { toast } from '../../../js/ui.js';
import { isMarked } from '../pack.js';

export const RATES = [0.5, 0.75, 1, 1.25, 1.5];

export const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
export const pauseIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';

export function clock(t) {
  const s = Math.max(0, Math.floor(t || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function header(title, { onBack, sub = '', right = null } = {}) {
  return el(
    'header',
    { class: 'k-head' },
    el('button', { class: 'icon-btn', type: 'button', 'aria-label': '戻る', onclick: onBack, html: icons.back }),
    el('h1', {}, title, sub && el('small', {}, sub)),
    el('div', { class: 'k-head-right num' }, right),
  );
}

/** 問題の画面から戻る先。通しの結果から来たときは結果の同じ問題に、一覧から来たときはその一覧に戻る */
export const backTo =
  ({ go, params }, view) =>
  () => {
    if (params.exam) go('exam', { setId: params.setId, result: params.exam, at: params.itemId });
    else if (view === 'items') go('items', params.from || { setId: params.setId });
    else go(view);
  };

export const itemTitle = (item) => `第${item.part}問 ${item.label}`;

/** 丸い再生ボタン。押すたびに再生と一時停止を切り替える */
export function playButton(onclick, { label = '再生' } = {}) {
  const button = el('button', { class: 'k-play', type: 'button', 'aria-label': label, onclick, html: playIcon });
  let shown = false;
  return {
    el: button,
    set(playing) {
      if (playing === shown) return;
      shown = playing;
      button.innerHTML = playing ? pauseIcon : playIcon;
      button.setAttribute('aria-label', playing ? '一時停止' : label);
    },
  };
}

/** 速さを順に切り替えるボタン */
export function rateButton({ store, player }) {
  const button = el('button', { class: 'k-side num', type: 'button', 'aria-label': '再生の速さ' }, `${store.settings.rate}倍`);
  button.addEventListener('click', () => {
    const next = RATES[(RATES.indexOf(store.settings.rate) + 1) % RATES.length];
    store.setSetting('rate', next);
    player.setRate(next);
    button.textContent = `${next}倍`;
  });
  return button;
}

/** 音声や文の位置がまだない問題を開いたとき、足りないものへ案内する。使えるなら true */
export function ready({ store, go }, set, item) {
  if (!store.audioIds.has(set.id)) {
    toast('先に音声を追加してください');
    go('sources');
    return false;
  }
  if (!isMarked(item)) {
    toast('先に文の位置を記録してください');
    go('mark', { setId: set.id, itemId: item.id });
    return false;
  }
  return true;
}

export function loadAudio({ store, player }, set) {
  return player.load(store, set.id).catch(() => toast('音声を読み込めませんでした。音源の画面から入れ直してください'));
}
