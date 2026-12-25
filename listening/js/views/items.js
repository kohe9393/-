import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { byYear, titleOf } from '../calendar.js';
import { hasAnswers, isMarked } from '../pack.js';
import { header, ready } from './common.js';
import { examCard } from './exam.js';

/** params: { setId, part? } で1回分の一覧、{ part } だけなら同じ大問を全部の年度から */
export function render(ctx) {
  const { store, go, params } = ctx;
  const back = { onBack: () => go('home') };
  if (params.part && !params.setId) return { el: el('div', { class: 'page' }, header(`第${params.part}問`, { ...back, sub: '問題番号別' }), across(ctx, params.part)) };

  const set = store.set(params.setId) || store.current;
  const { title, sub } = titleOf(set);
  const parts = [1, 2, 3, 4, 5, 6].filter((p) => (params.part ? p === params.part : set.items.some((it) => it.part === p)));
  return {
    el: el(
      'div',
      { class: 'page' },
      header(params.part ? `${title}　第${params.part}問` : title, { ...back, sub: [sub, params.part && `${set.items.find((it) => it.part === params.part)?.plays}回読み`].filter(Boolean).join('・') }),
      !params.part && examCard(ctx, set, () => go('exam', { setId: set.id })),
      parts.map((p) => {
        const items = set.items.filter((it) => it.part === p);
        return el('section', { class: 'section' }, !params.part && el('div', { class: 'section-head' }, el('h2', {}, `第${p}問`), el('span', { class: 'small muted' }, `${items[0].plays}回読み`)), items.map((it) => row(ctx, set, it)));
      }),
    ),
  };
}

/** 最後に解いた結果。まだなら null */
function outcome(store, set, item) {
  const last = store.lastAttempt(set, item);
  if (!last) return null;
  const ok = last.ok.reduce((a, b) => a + b, 0);
  const all = ok === last.ok.length;
  return { all, text: last.ok.length === 1 ? (all ? '正解' : '不正解') : `${ok}/${last.ok.length}問 正解` };
}

function row(ctx, set, item) {
  const { store, params } = ctx;
  const weak = item.sentences.filter((_, n) => store.sentence(set, item, n)?.weak).length;
  const last = outcome(store, set, item);
  const status = !isMarked(item) ? '位置が未記録' : last ? last.text : hasAnswers(item) ? '' : '設問なし';
  return el(
    'button',
    { class: 'k-year', type: 'button', onclick: () => open(ctx, set, item, { setId: set.id, part: params.part }) },
    el('span', { class: 'row-main' }, el('b', {}, item.label), el('small', { class: 'k-one' }, [weak && `苦手 ${weak}文`, item.scene.split('\n')[0] || `${item.sentences.length}文`].filter(Boolean).join('・'))),
    el('span', { class: `k-status ${last ? (last.all ? 'is-ok' : 'is-ng') : ''}` }, status),
    el('span', { class: 'chev', html: icons.chevron }),
  );
}

function across(ctx, part) {
  const { store } = ctx;
  return byYear(store.sets)
    .map((set) => [set, set.items.filter((it) => it.part === part)])
    .filter(([, items]) => items.length)
    .map(([set, items]) => {
      const { title, sub } = titleOf(set);
      return el(
        'section',
        { class: 'card k-across' },
        el('h2', {}, title, el('small', {}, sub)),
        el(
          'div',
          { class: 'k-pills' },
          items.map((item) => {
            const last = outcome(store, set, item);
            return el('button', { class: `k-pill num ${last ? (last.all ? 'is-ok' : 'is-ng') : ''}`, type: 'button', 'aria-label': `${item.label} ${last?.text || '未挑戦'}`, onclick: () => open(ctx, set, item, { part }) }, item.label, last && el('i', { 'aria-hidden': 'true' }, last.all ? '○' : '×'));
          }),
        ),
      );
    });
}

function open(ctx, set, item, from) {
  if (ready(ctx, set, item)) ctx.go(hasAnswers(item) ? 'solve' : 'listen', { setId: set.id, itemId: item.id, from });
}
