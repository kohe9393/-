import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { openSheet } from '../../../js/ui.js';
import { examItems, grade, locate, scoreText, timeline } from '../exam.js';
import { hasAnswers, isMarked } from '../pack.js';
import { header, itemTitle, playIcon, ready } from './common.js';
import { minutes } from './exam.js';

export function render(ctx) {
  const { store, go } = ctx;
  const set = store.current;
  const row = (item) => {
    const last = store.lastAttempt(set, item);
    const ok = last ? last.ok.reduce((a, b) => a + b, 0) : 0;
    const weak = item.sentences.filter((_, n) => store.sentence(set, item, n)?.weak).length;
    const status = !isMarked(item)
      ? ['位置が未記録', '']
      : last
        ? [last.ok.length === 1 ? (ok ? '正解' : '不正解') : `${ok}/${last.ok.length}問 正解`, ok === last.ok.length ? 'is-ok' : 'is-ng']
        : [hasAnswers(item) ? '未挑戦' : '設問なし', ''];
    return el(
      'li',
      {},
      el(
        'button',
        { class: 'row', type: 'button', onclick: () => open(ctx, set, item) },
        el('div', { class: 'row-main' }, el('span', { class: 'row-term' }, item.label), el('span', { class: 'row-meaning' }, `${item.sentences.length}文${weak ? `・苦手 ${weak}文` : ''}`)),
        el('span', { class: `k-status ${status[1]}` }, status[0]),
        el('span', { class: 'chev', html: icons.chevron }),
      ),
    );
  };
  const parts = [1, 2, 3, 4, 5, 6].filter((p) => set.items.some((it) => it.part === p));
  return {
    el: el(
      'div',
      { class: 'page' },
      header('問題を解く', { onBack: () => go('home') }),
      store.sets.length > 1 &&
        el(
          'select',
          { class: 'select', 'aria-label': '音源', onchange: (e) => (store.setSetting('setId', e.target.value), go('items')) },
          store.sets.map((s) => el('option', { value: s.id, selected: s === set }, s.name)),
        ),
      store.sets.length === 1 && el('p', { class: 'hint' }, set.name),
      examCard(ctx, set),
      parts.map((p) =>
        el(
          'section',
          { class: 'section' },
          el('div', { class: 'section-head' }, el('h2', {}, `第${p}問`), el('span', { class: 'small muted' }, `${set.items.find((it) => it.part === p).plays}回読み`)),
          el('ul', { class: 'list card' }, set.items.filter((it) => it.part === p).map(row)),
        ),
      ),
    ),
  };
}

/** 通しで解く入口。音声や位置がそろっていない音源では出さない */
function examCard({ store, go }, set) {
  const items = examItems(set);
  if (!items.length || !store.audioIds.has(set.id)) return null;
  const count = items.reduce((n, it) => n + it.questions.length, 0);
  const saved = store.running[set.id];
  const last = store.exams(set).at(-1);
  const { index } = saved ? locate(timeline(items), saved.t) : {};
  const status = saved ? (index < 0 ? '採点待ち' : `${items[index].label}から再開`) : last ? scoreText(grade(items, last.answers)) : '未挑戦';
  return el(
    'button',
    { class: 'k-through', type: 'button', onclick: () => go('exam', { setId: set.id }) },
    el('span', { class: 'k-through-icon', html: playIcon }),
    el('span', { class: 'row-main' }, el('b', {}, '通しで解く'), el('small', {}, `本番と同じ流れで 約${minutes(items)}分・全${count}問`)),
    el('span', { class: 'k-through-side num' }, status),
  );
}

function open(ctx, set, item) {
  if (!ready(ctx, set, item)) return;
  const { go } = ctx;
  const params = { setId: set.id, itemId: item.id };
  const option = (label, desc, view) =>
    el('button', { class: 'sheet-option', type: 'button', onclick: () => (sheet.close(), go(view, params)) }, el('div', {}, el('b', {}, label), el('span', {}, desc)), el('span', { html: icons.chevron }));
  const sheet = openSheet({
    title: itemTitle(item),
    content: el(
      'div',
      { class: 'steps' },
      hasAnswers(item) && option('解く', `本番と同じ${item.plays}回だけ聞いて答える`, 'solve'),
      option('ディクテーション', `${item.sentences.length}文を1文ずつ書き取る`, 'dictation'),
      option('聞き直す', '原稿を見ながら、または隠して聞く', 'listen'),
    ),
  });
}
