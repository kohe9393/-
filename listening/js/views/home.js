import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { openSheet } from '../../../js/ui.js';
import { syncLine } from './sync.js';

const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function installHint({ store, refresh }) {
  if (!isIOS() || isStandalone() || store.settings.hintClosed) return null;
  return el(
    'section',
    { class: 'card card-pad k-hint' },
    el('b', {}, '先にホーム画面へ追加してください'),
    el('p', {}, 'Safari とホーム画面のアプリは、データの保存場所が別です。共有ボタン →「ホーム画面に追加」のあと、そのアプリから音源を取り込んでください。'),
    el('button', { class: 'link-btn', type: 'button', onclick: () => (store.setSetting('hintClosed', true), refresh()) }, 'この案内を閉じる'),
  );
}

export function render(ctx) {
  const { store, go } = ctx;
  const head = el(
    'header',
    { class: 'home-head' },
    el('div', { class: 'home-title' }, el('h1', {}, 'きくリスニング')),
    el(
      'div',
      { class: 'head-actions' },
      el('button', { class: 'head-action', type: 'button', onclick: () => go('sources') }, el('span', { html: icons.library }), '音源'),
      el('button', { class: 'head-action', type: 'button', onclick: helpSheet }, el('span', { class: 'k-q' }, '?'), '使い方'),
    ),
  );
  const line = syncLine(ctx);
  if (!store.sets.length) {
    return {
      onSync: line.update,
      el: el(
        'div',
        { class: 'page' },
        head,
        installHint(ctx),
        line.el,
        el(
          'section',
          { class: 'card empty' },
          el('b', {}, 'まだ音源がありません'),
          el('p', {}, '手持ちの音声とスクリプトを取り込むと、聞く・書き取る・復習するがここから始められます。'),
          el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => go('import') }, '音源を取り込む'),
        ),
      ),
    };
  }

  const due = store.due();
  const weak = store.weak();
  const unsolved = store.unsolved().length;
  const rows = store.accuracy().map(({ part, ok, total }) => {
    const pct = total ? Math.round((ok / total) * 100) : null;
    return el(
      'div',
      { class: 'k-rate' },
      el('span', {}, `第${part}問`),
      el('div', { class: 'k-bar' }, el('i', { class: pct != null && pct < 65 ? 'is-low' : '', style: { width: `${pct ?? 0}%` } })),
      el('b', { class: 'num' }, pct == null ? '—' : `${pct}%`),
    );
  });
  const task = (no, label, meta, tone, onclick) =>
    el(
      'button',
      { class: 'task', type: 'button', onclick },
      el('span', { class: 'task-no' }, no),
      el('span', { class: 'task-title' }, label),
      meta && el('span', { class: `task-meta ${tone}` }, meta),
    );
  const { goal } = store.settings;
  return {
    onSync: line.update,
    el: el(
      'div',
      { class: 'page' },
      head,
      installHint(ctx),
      line.el,
      el('section', { class: 'card card-pad', 'aria-label': '大問別の正答率' }, el('h2', { class: 'k-label' }, '大問別の正答率'), rows),
      el(
        'div',
        { class: 'tasks' },
        task('01', '今日の復習', due.length ? `${due.length}文` : 'なし', due.length ? 'is-accent' : '', () => go(due.length ? 'dictation' : 'weak', due.length ? { review: true } : {})),
        task('02', '問題を解く', unsolved ? `未挑戦 ${unsolved}` : null, '', () => go('items')),
        task('03', '苦手な文', `${weak.length}文`, weak.length ? 'is-ng' : '', () => go('weak')),
        task('04', '聞き流し', null, '', () => go('listen', { playlist: true })),
      ),
      el('p', { class: 'today-line' }, el('span', {}, '今日 ', el('b', {}, store.today), '文'), el('span', {}, store.today >= goal ? '目標達成！' : `目標 ${goal}文`)),
    ),
  };
}

function helpSheet() {
  const item = (title, text) => el('li', {}, el('b', {}, title), el('p', {}, text));
  openSheet({
    title: '使い方',
    content: el(
      'ul',
      { class: 'help-list' },
      item('1. 解く', '本番と同じ回数だけ聞いて答えます（第1・2問は2回、第3〜6問は1回）。途中で止めたり戻したりはできません。'),
      item('通しで解く', '「問題を解く」の一番上から、1回分を最初から最後まで本番と同じ流れで解きます。採点は最後にまとめて行い、途中で抜けても続きから再開できます。'),
      item('2. ディクテーション', '1文ずつ、空欄に聞こえた語を入れます。何度聞いても、遅くしてもかまいません。'),
      item('3. 聞き直す', '原稿を見ながら聞き、最後は原稿を隠して音声だけで聞きます。文を押すとそこから流れます。'),
      item('復習', '聞き取れなかった文は翌日に出ます。聞き取れるたびに3日・7日・15日と間隔があき、別々の日に2回聞き取れると「苦手な文」から卒業します。'),
      item('データ', '音声も記録も、この端末の中だけに保存されます。機種変更の前に「音源」から書き出しておくと、新しい端末に移せます。'),
    ),
  });
}
