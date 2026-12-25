import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { itemRange } from '../pack.js';
import { header, itemTitle, loadAudio } from './common.js';
import { questionList } from './questions.js';

const GAP = 3; // 1回目と2回目の間（秒）

export function render(ctx) {
  const { store, player, go, params } = ctx;
  const set = store.set(params.setId);
  const item = set.items.find((it) => it.id === params.itemId);
  const answers = item.questions.map(() => null);
  const range = itemRange(item);
  let phase = 'before'; // before → playing → played → done
  let round = 1;

  loadAudio(ctx, set);
  const bar = el('i', { style: { width: '0%' } });
  const state = el('b', {});
  const note = el('small', {});
  const start = el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: begin }, '音声を流す');
  const panel = el('section', { class: 'card card-pad k-exam' }, el('span', { class: 'k-exam-icon', html: icons.speaker }), state, note, el('div', { class: 'k-bar' }, bar), start);
  const list = questionList(item, answers, paintFoot);
  const foot = el('div', { class: 'section' });

  const off = player.onTick((t) => {
    if (phase !== 'playing') return;
    const now = player.range?.round || item.plays;
    if (now !== round) {
      round = now;
      paintPanel();
    }
    const part = Math.min(1, Math.max(0, (t - range.start) / (range.end - range.start)));
    bar.style.width = `${part * 100}%`;
  });

  function begin() {
    phase = 'playing';
    player.setRate(1);
    player.play({
      ...range,
      times: item.plays,
      gap: GAP,
      onEnd() {
        if (phase === 'playing') phase = 'played';
        paintPanel();
      },
    });
    paintPanel();
    paintFoot();
  }

  function paintPanel() {
    start.hidden = phase !== 'before';
    state.textContent = { before: `${item.plays}回だけ流れます`, playing: item.plays > 1 ? `${round}回目を再生中` : '再生中', played: '再生が終わりました', done: '' }[phase];
    note.textContent = { before: '先に設問を読んでおきましょう', playing: '一時停止・巻き戻し・原稿は使えません', played: '答えを選んで「解答する」を押してください', done: '' }[phase];
    if (phase === 'played') bar.style.width = '100%';
    panel.hidden = phase === 'done';
  }

  function paintFoot() {
    if (phase !== 'done') {
      const left = answers.filter((a) => a == null).length;
      foot.replaceChildren(el('button', { class: 'btn btn-dark btn-block', type: 'button', disabled: phase === 'before' || left > 0, onclick: submit }, left && phase !== 'before' ? `解答する（あと${left}問）` : '解答する'));
      return;
    }
    const ok = item.questions.filter((q, i) => q.answer === answers[i]).length;
    const all = ok === answers.length;
    const next = set.items.slice(set.items.indexOf(item) + 1).find((it) => it.questions.length && store.canPlay(set, it));
    const p = { setId: set.id, itemId: item.id };
    foot.replaceChildren(
      el(
        'div',
        { class: 'feedback', dataset: { tone: all ? 'ok' : 'ng' }, role: 'status' },
        el('div', { class: 'feedback-title' }, el('span', { html: all ? icons.checkCircle : icons.xCircle, style: { display: 'grid' } }), answers.length === 1 ? (all ? '正解' : '不正解') : `${answers.length}問中 ${ok}問 正解`),
        item.explain && el('p', { class: 'feedback-body k-explain' }, item.explain),
      ),
      el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => go('dictation', p) }, 'ディクテーションへ'),
      el('div', { class: 'k-two' }, el('button', { class: 'btn', type: 'button', onclick: () => go('listen', p) }, '聞き直す'), next && el('button', { class: 'btn', type: 'button', onclick: () => go('solve', { setId: set.id, itemId: next.id }) }, '次の問題')),
    );
  }

  function submit() {
    player.stop();
    phase = 'done';
    store.addAttempt(set, item, answers);
    list.finish();
    paintPanel();
    paintFoot();
    foot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  paintPanel();
  paintFoot();
  return {
    el: el('div', { class: 'page' }, header(itemTitle(item), { onBack: () => go('items'), right: `${item.plays}回読み` }), item.scene && el('p', { class: 'k-scene' }, item.scene), panel, item.image && el('img', { class: 'k-img', src: item.image, alt: '問題の図' }), list.el, foot),
    cleanup: off,
  };
}
