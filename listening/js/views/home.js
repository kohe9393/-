import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { openSheet } from '../../../js/ui.js';
import { byYear, daysToExam, titleOf } from '../calendar.js';
import { hasAnswers } from '../pack.js';
import { examCard } from './exam.js';
import { popup } from './popup.js';
import { syncLine } from './sync.js';

const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const menuIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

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
  const days = daysToExam();
  const line = syncLine(ctx);
  const page = (...children) => ({
    onSync: line.update,
    el: el(
      'div',
      {},
      el(
        'header',
        { class: 'k-top' },
        el('div', { class: 'k-top-in' }, el('div', {}, el('small', {}, 'きくリスニング'), el('h1', {}, days ? `共通テストまであと${days}日` : '今日は共通テスト当日')), el('button', { class: 'k-menu', type: 'button', 'aria-label': 'メニュー', onclick: () => menu(ctx), html: menuIcon })),
      ),
      el('div', { class: 'page' }, installHint(ctx), line.el, children),
    ),
  });
  if (!store.sets.length) {
    return page(
      el(
        'section',
        { class: 'card empty' },
        el('b', {}, 'まだ音源がありません'),
        el('p', {}, '手持ちの音声とスクリプトを取り込むと、聞く・書き取る・復習するがここから始められます。'),
        el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => go('import') }, '音源を取り込む'),
      ),
    );
  }

  const due = store.due().length;
  const weak = store.weak().length;
  const quick = (label, n, onclick) => el('button', { class: 'k-quick', type: 'button', onclick }, el('span', {}, label), n != null && el('b', { class: `num${n ? '' : ' is-zero'}` }, n));
  const tiles = store.accuracy().map(({ part, ok, total }) =>
    el(
      'button',
      { class: 'k-tile', type: 'button', disabled: !store.sets.some((s) => s.items.some((it) => it.part === part)), onclick: () => go('items', { part }) },
      el('b', {}, `第${part}問`),
      el('small', { class: 'num' }, total ? `正答率 ${Math.round((ok / total) * 100)}%` : '未挑戦'),
    ),
  );
  return page(
    el(
      'section',
      { class: 'section' },
      el('div', { class: 'section-head' }, el('h2', {}, '復習'), el('span', { class: 'small muted num' }, `今日 ${store.today} / ${store.settings.goal}文${store.today >= store.settings.goal ? '　達成！' : ''}`)),
      el(
        'div',
        { class: 'k-three' },
        quick('今日の復習', due, () => go(due ? 'dictation' : 'weak', due ? { review: true } : {})),
        quick('苦手な文', weak, () => go('weak')),
        quick('聞き流し', null, () => go('listen', { playlist: true })),
      ),
    ),
    el('section', { class: 'section' }, el('h2', { class: 'k-h2' }, '問題番号別'), el('div', { class: 'k-tiles' }, tiles)),
    el('section', { class: 'section' }, el('h2', { class: 'k-h2' }, '年代別'), byYear(store.sets).map((set) => yearRow(ctx, set))),
  );
}

const answerable = (set) => set.items.filter(hasAnswers);

function yearRow(ctx, set) {
  const { store } = ctx;
  const { title, sub } = titleOf(set);
  const items = answerable(set);
  const done = items.filter((it) => store.lastAttempt(set, it)).length;
  const all = done > 0 && done === items.length;
  return el(
    'button',
    { class: 'k-year', type: 'button', onclick: () => openYear(ctx, set) },
    el('span', { class: 'row-main' }, el('b', {}, title), el('small', {}, store.audioIds.has(set.id) ? sub || `${set.items.length}題` : '音声がまだありません')),
    el('span', { class: 'small muted num' }, done > 0 && `${done} / ${items.length}題`),
    el('span', { class: `k-ring${all ? ' is-all' : ''}`, style: { background: `conic-gradient(var(--accent) ${items.length ? (done / items.length) * 100 : 0}%, var(--line) 0)` }, html: all ? icons.check : '' }),
  );
}

/** 年度を押したときの小窓：通しで解くか、大問を選ぶ */
function openYear(ctx, set) {
  const { store, go } = ctx;
  const { title, sub } = titleOf(set);
  const to = (view, params) => {
    win.close();
    store.setSetting('setId', set.id);
    go(view, { setId: set.id, ...params });
  };
  const win = popup({
    title,
    sub,
    content: [
      examCard(ctx, set, () => to('exam')),
      el(
        'div',
        { class: 'k-parts' },
        [1, 2, 3, 4, 5, 6]
          .filter((part) => set.items.some((it) => it.part === part))
          .map((part) => {
            const items = answerable(set).filter((it) => it.part === part);
            const all = items.length > 0 && items.every((it) => store.lastAttempt(set, it));
            return el('button', { class: 'btn', type: 'button', onclick: () => to('items', { part }) }, `第${part}問`, all && el('span', { class: 'k-done', html: icons.check, 'aria-label': 'すべて解いた' }));
          }),
      ),
      el('button', { class: 'link-btn k-close', type: 'button', onclick: () => win.close() }, '閉じる'),
    ],
  });
}

function menu(ctx) {
  const option = (label, desc, act) =>
    el('button', { class: 'sheet-option', type: 'button', onclick: () => (sheet.close(), act()) }, el('div', {}, el('b', {}, label), el('span', {}, desc)), el('span', { html: icons.chevron }));
  const sheet = openSheet({
    title: 'メニュー',
    content: el('div', { class: 'steps' }, option('音源', '取り込む・名前を変える・書き出す', () => ctx.go('sources')), option('使い方', '学び方とデータの扱い', helpSheet)),
  });
}

function helpSheet() {
  const item = (title, text) => el('li', {}, el('b', {}, title), el('p', {}, text));
  openSheet({
    title: '使い方',
    content: el(
      'ul',
      { class: 'help-list' },
      item('問題番号別・年代別', '「問題番号別」は同じ大問を全部の年度から、「年代別」は1回分の中から選んで解きます。右の輪は、解き終えた割合です。'),
      item('1. 解く', '「音声再生」を押すと、本番と同じ回数だけ流れます（第1・2問は2回、第3〜6問は1回）。速さは左のボタンで変えられます。'),
      item('通しで解く', '「年代別」で年度を押すと選べます。1回分を最初から最後まで本番と同じ流れで解き、最後にまとめて採点します。途中で抜けても続きから再開できます。'),
      item('2. ディクテーション', '1文ずつ、空欄に聞こえた語を入れます。何度聞いても、遅くしてもかまいません。'),
      item('3. スクリプトを見ながら聞く', '原稿を見ながら聞き、最後は原稿を隠して音声だけで聞きます。文を押すとそこから流れます。'),
      item('復習', '聞き取れなかった文は翌日に出ます。聞き取れるたびに3日・7日・15日と間隔があき、別々の日に2回聞き取れると「苦手な文」から卒業します。'),
      item('データ', '音声も記録も、この端末の中だけに保存されます。機種変更の前に「音源」から書き出しておくと、新しい端末に移せます。'),
    ),
  });
}
