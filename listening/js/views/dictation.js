import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { segmented } from '../../../js/ui.js';
import { LEVELS, grade, pickBlanks, tokenize } from '../dictation.js';
import { backTo, header, itemTitle, loadAudio, playButton, rateButton } from './common.js';

/** params: { setId, itemId, only?: 文の番号 } か { review: true }（今日の復習） */
export function render(ctx) {
  const { store, player, go, params } = ctx;
  let queue;
  if (params.review) queue = store.due().map(({ set, item, n }) => ({ set, item, n }));
  else {
    const set = store.set(params.setId);
    const item = set.items.find((it) => it.id === params.itemId);
    queue = (params.only != null ? [params.only] : item.sentences.map((_, n) => n)).map((n) => ({ set, item, n }));
  }
  const back = backTo(ctx, params.review ? 'home' : params.only != null ? 'weak' : 'items');
  let at = 0;
  let good = 0;
  const root = el('div', { class: 'page k-dict' });
  let off = () => {};

  function show() {
    off();
    player.stop();
    if (at >= queue.length) return finish();
    const { set, item, n } = queue[at];
    const s = item.sentences[n];
    const st = store.sentence(set, item, n);
    const tokens = tokenize(s.en);
    loadAudio(ctx, set);

    let blanks;
    let inputs;
    let result = null;
    const card = el('form', { class: 'card card-pad k-sent', onsubmit: (e) => (e.preventDefault(), check()) });
    const below = el('div', { class: 'section' });
    const play = playButton(() => {
      if (player.playing) player.pause();
      else if (player.range) player.resume();
      else listen();
    });
    const listen = () => {
      player.setRate(store.settings.rate);
      player.play({ start: s.start, end: s.end });
    };
    off = player.onTick((_, playing) => play.set(playing));

    function build() {
      const must = Object.keys(st?.miss || {});
      blanks = pickBlanks(tokens, store.settings.level, { must, seed: (st?.seen || 0) + 1 });
      inputs = new Map();
      const order = [...blanks].sort((a, b) => a - b);
      card.replaceChildren(
        ...(s.sp ? [el('span', { class: 'k-sp' }, s.sp)] : []),
        ...tokens.map((t, i) => {
          if (!blanks.has(i)) return document.createTextNode(t.text);
          const input = el('input', {
            class: 'k-blank',
            type: 'text',
            autocapitalize: 'none',
            autocorrect: 'off',
            autocomplete: 'off',
            spellcheck: 'false',
            enterkeyhint: i === order.at(-1) ? 'done' : 'next',
            'aria-label': `空欄${order.indexOf(i) + 1}`,
            style: { width: `${Math.max(3, t.text.length) + 1.6}ch` },
          });
          input.addEventListener('keydown', (e) => {
            if (e.isComposing || (e.key !== 'Enter' && e.key !== ' ')) return;
            // スペースで次の空欄へ（「five thirty」のような数の入力は除く）
            if (e.key === ' ' && /[\d:-]/.test(t.text)) return;
            e.preventDefault();
            const next = inputs.get(order[order.indexOf(i) + 1]);
            if (next) next.focus();
            else if (e.key === 'Enter') check();
          });
          inputs.set(i, input);
          return input;
        }),
        el('button', { type: 'submit', hidden: true }),
      );
    }

    function check() {
      if (result) return;
      player.stop();
      result = grade(tokens, blanks, Object.fromEntries([...inputs].map(([i, inp]) => [i, inp.value])));
      const next = store.recordSentence(set, item, n, { ok: result.ok, missed: result.missed });
      if (result.ok) good += 1;
      document.activeElement?.blur();
      const bad = new Map(result.results.map((r) => [r.i, r]));
      card.replaceChildren(
        ...(s.sp ? [el('span', { class: 'k-sp' }, s.sp)] : []),
        ...tokens.map((t, i) => (bad.has(i) ? el('mark', { class: bad.get(i).ok ? 'is-ok' : 'is-ng' }, t.text) : document.createTextNode(t.text))),
      );
      paintBelow(next);
    }

    function paintBelow(next) {
      const wrong = result?.results.filter((r) => !r.ok) || [];
      below.replaceChildren(
        ...(!result
          ? [el('p', { class: 'hint k-center' }, 'この文だけを再生します。何度聞いてもかまいません。'), el('button', { class: 'btn btn-dark btn-block', type: 'button', onclick: check }, '答え合わせ')]
          : [
              el(
                'div',
                { class: 'feedback', dataset: { tone: result.ok ? 'ok' : 'ng' }, role: 'status' },
                el('div', { class: 'feedback-title' }, el('span', { html: result.ok ? icons.checkCircle : icons.xCircle, style: { display: 'grid' } }), result.ok ? '聞き取れました' : `${result.total}語中 ${result.correct}語`),
                wrong.length > 0 && el('div', { class: 'feedback-body' }, wrong.map((r) => el('p', {}, el('mark', { class: 'is-ng' }, r.answer), ` あなたの答え：${r.input || '（空欄）'}`))),
                el('p', { class: 'feedback-body' }, result.ok ? (st?.weak && !next.weak ? '「苦手な文」から卒業しました。' : '') : '「苦手な文」に入れました。明日もう一度出ます。'),
              ),
              s.ja && el('div', { class: 'card card-pad' }, el('h2', { class: 'k-label' }, '和訳'), el('p', {}, s.ja)),
              el('button', { class: 'btn btn-dark btn-block', type: 'button', onclick: () => ((at += 1), show()) }, at + 1 < queue.length ? '次の文へ' : '終わる'),
            ].filter(Boolean)),
      );
      levels.hidden = !!result;
    }

    const levels = segmented({
      options: LEVELS.map((l) => ({ value: l.value, label: l.value === 'few' ? `空欄 ${l.label}` : l.label })),
      value: store.settings.level,
      label: '空欄の量',
      onChange: (v) => {
        store.setSetting('level', v);
        build();
      },
    });
    build();
    paintBelow();
    root.replaceChildren(
      header(params.review ? '今日の復習' : 'ディクテーション', { onBack: back, sub: itemTitle(item), right: `${at + 1} / ${queue.length}文` }),
      levels,
      card,
      el('div', { class: 'k-ctl' }, el('button', { class: 'k-side', type: 'button', onclick: listen }, '最初から'), play.el, rateButton(ctx)),
      below,
    );
  }

  function finish() {
    const p = { setId: params.setId, itemId: params.itemId, exam: params.exam, from: params.from };
    root.replaceChildren(
      header('おつかれさまでした', { onBack: back }),
      el('section', { class: 'card empty' }, el('b', { class: 'k-big num' }, `${good} / ${queue.length}文`), el('p', {}, '聞き取れました'), good < queue.length && el('p', {}, '残りの文は「苦手な文」に入り、明日もう一度出ます。')),
      ...(params.review || params.only != null
        ? [el('button', { class: 'btn btn-dark btn-block', type: 'button', onclick: () => go('home') }, 'ホームへ')]
        : [el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => go('listen', p) }, '原稿を見ながら聞き直す'), el('button', { class: 'btn btn-block', type: 'button', onclick: back }, params.exam ? '結果に戻る' : '問題の一覧へ')]),
    );
  }

  show();
  return { el: root, cleanup: () => off() };
}
