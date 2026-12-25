import { el } from '../../../js/util.js';
import { questionGroups } from '../pack.js';

const mark = (n) => String.fromCharCode(0x245f + n); // ①②③…
const isPlain = (q) => q.choices.every((c) => !c); // 選択肢が絵の中にある設問

/** 設問の前に出す、場面の説明と図 */
export function figure(item) {
  const pictures = item.questions.length === 1 && isPlain(item.questions[0]);
  return [item.scene && el('p', { class: 'k-scene' }, item.scene), item.image && el('img', { class: `k-img${pictures ? ' k-pic' : ''}`, src: item.image, alt: '問題の図' })];
}

/**
 * 1題分の設問と選択肢。選ばれた番号を answers に書き込み、そのつど onChange を呼ぶ。
 * finish() のあとは選べなくなり、正解と選んだ答えに色が付く。
 */
export function questionList(item, answers, onChange = () => {}) {
  const buttons = [];
  let done = false;

  const state = (q, i, n) => {
    if (!done) return answers[i] === n ? ' is-picked' : '';
    if (q.answer === n) return ' is-correct';
    return answers[i] === n ? ' is-wrong' : '';
  };

  function paint() {
    for (const { node, base, q, i, n } of buttons) {
      node.className = base + state(q, i, n);
      node.disabled = done;
      node.setAttribute('aria-pressed', String(answers[i] === n));
    }
  }

  function choose(i, n, group) {
    // 並べ替えでは、同じ番号を2か所に入れられない
    if (group.order) group.questions.forEach((q) => {
      const j = item.questions.indexOf(q);
      if (answers[j] === n) answers[j] = null;
    });
    answers[i] = n;
    paint();
    onChange();
  }

  function button(base, q, k, group, attrs, content) {
    const i = item.questions.indexOf(q);
    const node = el('button', { type: 'button', onclick: () => choose(i, k + 1, group), ...attrs }, content);
    buttons.push({ node, base, q, i, n: k + 1 });
    return node;
  }

  function single(q, group) {
    const plain = isPlain(q);
    return el(
      'section',
      { class: 'section' },
      el('h2', { class: 'k-prompt' }, el('span', { class: 'num' }, `問${q.no}`), q.prompt || (item.part === 2 ? '（問いは音声で流れます）' : '')),
      q.image && el('img', { class: `k-img${plain ? ' k-pic' : ''}`, src: q.image, alt: `問${q.no}の図` }),
      el(
        'div',
        { class: plain ? 'k-nums k-pairs' : 'section' },
        q.choices.map((c, k) =>
          plain ? button('k-num', q, k, group, {}, mark(k + 1)) : button('opt', q, k, group, {}, [el('span', { class: 'k-mark' }, mark(k + 1)), el('span', { class: 'opt-text' }, c)]),
        ),
      ),
    );
  }

  function table(group) {
    const [first] = group.questions;
    return el(
      'section',
      { class: 'section' },
      first.image && el('img', { class: 'k-img', src: first.image, alt: '図' }),
      first.choices.some(Boolean) && el('ul', { class: 'k-shared card' }, first.choices.map((c, k) => el('li', {}, el('span', { class: 'k-mark' }, mark(k + 1)), c))),
      group.order && el('p', { class: 'hint' }, '行う順番に、番号を1つずつ選びます。'),
      group.questions.map((q) =>
        el(
          'div',
          { class: 'k-qrow card' },
          el('p', {}, el('b', { class: 'num' }, `問${q.no}`), q.prompt),
          el(
            'div',
            { class: 'k-nums', role: 'group', 'aria-label': `問${q.no}` },
            first.choices.map((c, k) => button('k-num', q, k, group, { 'aria-label': `${mark(k + 1)} ${c}` }, mark(k + 1))),
          ),
        ),
      ),
    );
  }

  const root = el('div', { class: 'section k-qs' }, questionGroups(item.questions).map((g) => (g.key ? table(g) : single(g.questions[0], g))));
  paint();
  return {
    el: root,
    finish() {
      done = true;
      paint();
    },
  };
}
