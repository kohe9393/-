import { agoLabel, el } from '../../../js/util.js';
import { missedWords } from '../review.js';
import { plain, tokenize } from '../dictation.js';
import { header, itemTitle, ready } from './common.js';

export function render(ctx) {
  const { store, go } = ctx;
  const weak = store.weak();
  const due = store.due();
  const words = missedWords(store.sentences().map((x) => x.st));
  return {
    el: el(
      'div',
      { class: 'page' },
      header('苦手な文', { onBack: () => go('home'), right: `${weak.length}文` }),
      due.length > 0 && el('button', { class: 'btn btn-dark btn-block', type: 'button', onclick: () => go('dictation', { review: true }) }, `今日の${due.length}文を復習`),
      !weak.length && el('section', { class: 'card empty' }, el('p', {}, '苦手な文はありません。ディクテーションで聞き取れなかった文がここに集まります。')),
      weak.map(({ set, item, n, s, st }) =>
        el(
          'button',
          { class: 'card k-weak', type: 'button', onclick: () => ready(ctx, set, item) && go('dictation', { setId: set.id, itemId: item.id, only: n }) },
          el('span', {}, tokenize(s.en).map((t) => (t.word && st.miss[plain(t.text)] ? el('mark', { class: 'is-ng' }, t.text) : t.text))),
          el('small', {}, `${itemTitle(item)}・${agoLabel(st.last)}・${st.wrong}回ミス`),
        ),
      ),
      words.length > 0 && el('section', { class: 'card card-pad' }, el('h2', { class: 'k-label' }, 'よく聞き逃す語'), el('div', { class: 'tags' }, words.map(([w, c]) => el('span', { class: 'k-word num' }, w, el('b', {}, c))))),
      weak.length > 0 && el('p', { class: 'hint k-center' }, '別々の日に2回聞き取れたら卒業します。'),
    ),
  };
}
