import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { byYear, titleOf } from '../calendar.js';
import { itemRange } from '../pack.js';
import { RATES, backTo, header, itemTitle, loadAudio } from './common.js';
import { popup } from './popup.js';
import { figure, questionList } from './questions.js';

const GAP = 3; // 1回目と2回目の間（秒）

export function render(ctx) {
  const { store, player, go, params } = ctx;
  const set = store.set(params.setId);
  const item = set.items.find((it) => it.id === params.itemId);
  const answers = item.questions.map(() => null);
  const range = itemRange(item);
  const next = following(store, set, item, params.from);
  const p = { setId: set.id, itemId: item.id, from: params.from };
  const back = backTo(ctx, 'items');
  let done = false;
  let loaded = false;
  let playing = false;
  let win = null;

  const list = questionList(item, answers, paint);
  const foot = el('div', { class: 'section', hidden: true });
  const bar = el('i');
  const note = el('span');
  const speed = el('button', { class: 'k-speed num', type: 'button', 'aria-label': '再生の速さ', onclick: changeRate });
  const play = el('button', { class: 'btn', type: 'button', onclick: toggle });
  const decide = el('button', { class: 'btn', type: 'button' });

  function toggle() {
    if (playing) return halt();
    playing = true;
    player.setRate(store.settings.solveRate);
    player.play({
      ...range,
      times: item.plays,
      gap: GAP,
      onEnd() {
        playing = false;
        paint();
      },
    });
    paint();
  }

  function halt() {
    player.stop();
    playing = false;
    bar.style.width = '0';
    paint();
  }

  function changeRate() {
    const rate = RATES[(RATES.indexOf(store.settings.solveRate) + 1) % RATES.length];
    store.setSetting('solveRate', rate);
    if (playing) player.setRate(rate);
    paint();
  }

  const off = player.onTick((t, sounding) => {
    if (!playing || player.seekTo != null) return;
    if (!sounding) return halt(); // 電話などで止められた
    bar.style.width = `${Math.min(1, Math.max(0, (t - range.start) / (range.end - range.start))) * 100}%`;
    paintNote();
  });

  function paintNote() {
    const text = !playing ? `${item.plays}回流れます` : item.plays > 1 ? `${player.range?.round || 1}回目を再生中（全${item.plays}回）` : '再生中';
    if (note.textContent !== text) note.textContent = text;
  }

  function paint() {
    paintNote();
    speed.textContent = `${store.settings.solveRate.toFixed(2).replace(/0$/, '')}x`;
    play.textContent = playing ? '音声停止' : '音声再生';
    play.className = `btn ${playing ? 'k-stop' : 'btn-primary'}`;
    const left = answers.filter((a) => a == null).length;
    decide.textContent = done ? (next ? '次の問題へ' : '一覧へ') : left && left < answers.length ? `あと${left}問` : '解答決定';
    decide.className = `btn ${done ? 'k-blue' : 'btn-dark'}`;
    play.disabled = !loaded;
    decide.disabled = !done && left > 0;
    decide.onclick = done ? forward : submit;
  }

  const forward = () => (next ? go('solve', { setId: next.set.id, itemId: next.item.id, from: params.from }) : back());

  function submit() {
    if (playing) halt();
    store.addAttempt(set, item, answers);
    done = true;
    list.finish();
    const ok = item.questions.filter((q, i) => q.answer === answers[i]).length;
    const all = ok === answers.length;
    const verdict = answers.length === 1 ? (all ? '正解' : '不正解') : `${answers.length}問中 ${ok}問 正解`;
    foot.hidden = false;
    foot.replaceChildren(
      el(
        'div',
        { class: 'feedback', dataset: { tone: all ? 'ok' : 'ng' } },
        el('div', { class: 'feedback-title' }, el('span', { html: all ? icons.checkCircle : icons.xCircle, style: { display: 'grid' } }), verdict),
        item.explain && el('p', { class: 'feedback-body k-explain' }, item.explain),
      ),
      el('div', { class: 'k-two' }, el('button', { class: 'btn', type: 'button', onclick: () => go('listen', p) }, 'スクリプト'), el('button', { class: 'btn', type: 'button', onclick: () => go('dictation', p) }, 'ディクテーション')),
    );
    paint();
    options(el('div', { class: `k-badge ${all ? 'is-ok' : 'is-ng'}`, role: 'status' }, answers.length === 1 ? verdict : [el('span', { class: 'num' }, `${ok}/${answers.length}`), '正解']));
  }

  /** 次にすることを選ぶ小窓。解いたあとは結果の丸を付ける */
  function options(badge) {
    const act = (fn) => () => {
      win.close();
      fn();
    };
    const option = (label, fn) => el('button', { class: 'k-option', type: 'button', onclick: act(fn) }, label, el('span', { html: icons.chevron }));
    win = popup({
      title: badge ? '採点の結果' : itemTitle(item),
      badge,
      content: [
        badge && item.explain && option('解説へ', () => foot.scrollIntoView({ block: 'start', behavior: 'smooth' })),
        option('スクリプトを見ながら聞く', () => go('listen', p)),
        option('ディクテーション', () => go('dictation', p)),
        el('div', { class: 'k-two' }, el('button', { class: 'btn btn-dark', type: 'button', onclick: act(() => {}) }, '問題へ戻る'), next && el('button', { class: 'btn k-blue', type: 'button', onclick: act(forward) }, '次の問題へ')),
      ],
    });
  }

  paint();
  loadAudio(ctx, set).then(() => {
    loaded = true;
    paint();
  });
  return {
    el: el(
      'div',
      { class: 'k-screen' },
      header(itemTitle(item), { onBack: back, sub: titleOf(set).title, right: el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'この問題のメニュー', onclick: () => options(null), html: moreIcon }) }),
      el('div', { class: 'k-scroll' }, figure(item), list.el, foot),
      el('div', { class: 'k-dock' }, el('div', { class: 'k-bar' }, bar), el('p', { class: 'k-note' }, note), el('div', { class: 'k-play3' }, speed, play, decide)),
    ),
    cleanup() {
      off();
      win?.close();
    },
  };
}

const moreIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>';

/** 次に解く問題。問題番号別から来たときは、同じ大問を次の年度へ進む */
function following(store, set, item, from) {
  const sets = from?.part && !from.setId ? byYear(store.sets) : [set];
  const all = sets.flatMap((s) => s.items.filter((it) => it.questions.length && (sets.length === 1 || it.part === from.part)).map((it) => ({ set: s, item: it })));
  return all.slice(all.findIndex((x) => x.item === item) + 1).find((x) => store.canPlay(x.set, x.item)) || null;
}
