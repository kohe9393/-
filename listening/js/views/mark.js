import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { segmented, toast } from '../../../js/ui.js';
import { REACTION, firstUnmarked, markSteps, readMark, setMark } from '../marks.js';
import { clock, header, itemTitle, loadAudio, playButton } from './common.js';

export function render(ctx) {
  const { store, player, go, params } = ctx;
  const set = structuredClone(store.set(params.setId));
  const steps = markSteps(set.items);
  let at = params.itemId ? steps.findIndex((s) => set.items[s.item].id === params.itemId) : firstUnmarked(set.items, steps);
  let rate = 1;
  let dirty = false;

  loadAudio(ctx, set);
  const back = () => go('sources');
  const count = el('span');
  const time = el('div', { class: 'k-clock num' }, '0:00');
  const slider = el('input', { class: 'k-slider', type: 'range', min: 0, max: 1, step: 0.1, value: 0, 'aria-label': '再生位置' });
  const list = el('div', { class: 'section' });
  const tap = el('button', { class: 'k-tap', type: 'button', onclick: onTap });
  const undo = el('button', { class: 'btn btn-sm', type: 'button', onclick: onUndo }, el('span', { html: icons.undo, style: { display: 'grid' } }), '1つ戻す');
  const nudge = (d) => el('button', { class: 'btn btn-sm num', type: 'button', onclick: () => onNudge(d), 'aria-label': `直前の位置を${Math.abs(d)}秒${d < 0 ? '前' : 'うしろ'}へ` }, d < 0 ? '−0.1秒' : '＋0.1秒');
  const nudges = [nudge(-0.1), nudge(0.1)];
  const play = playButton(() => {
    if (player.playing) player.pause();
    else {
      player.play({ start: player.time });
      player.setRate(rate);
    }
  });

  let dragging = false;
  slider.addEventListener('input', () => {
    dragging = true;
    time.textContent = clock(slider.value);
  });
  slider.addEventListener('change', () => {
    dragging = false;
    player.seek(Number(slider.value));
  });
  const skip = (d) => player.seek(player.time + d);

  const off = player.onTick((t, playing) => {
    play.set(playing);
    const d = player.audio.duration;
    if (Number.isFinite(d)) slider.max = d;
    if (!dragging) {
      slider.value = t;
      time.textContent = clock(t);
    }
    // 音声が流れている間だけ、位置を記録できる
    tap.disabled = at < steps.length && !playing;
  });

  async function save() {
    if (!dirty) return;
    dirty = false;
    await store.saveSet(set).catch(() => {});
  }

  function onTap() {
    if (at >= steps.length) {
      save();
      go('items', { setId: set.id });
      return;
    }
    const t = player.time - REACTION * rate;
    const prev = steps[at - 1];
    if (prev && prev.item === steps[at].item && t <= readMark(set.items, prev) + 0.2) return; // 二度押し
    setMark(set.items, steps[at], t);
    dirty = true;
    at += 1;
    if (steps[at - 1].kind === 'end') save();
    if (at === steps.length) {
      player.pause();
      toast('すべての位置を記録しました');
    }
    paint();
  }

  function onUndo() {
    at -= 1;
    const t = readMark(set.items, steps[at]);
    setMark(set.items, steps[at], null);
    dirty = true;
    if (t != null) player.seek(t - 2);
    paint();
  }

  function onNudge(d) {
    const step = steps[at - 1];
    setMark(set.items, step, readMark(set.items, step) + d);
    dirty = true;
    if (step.kind === 'start') {
      const start = readMark(set.items, step);
      player.play({ start, end: start + 1.5 });
      player.setRate(1);
    }
    paint();
  }

  function jumpTo(itemIndex) {
    at = steps.findIndex((s) => s.item === itemIndex);
    const t = readMark(set.items, steps[at]);
    if (t != null) player.seek(t - 2);
    paint();
  }

  function paint() {
    const step = steps[Math.min(at, steps.length - 1)];
    const item = set.items[step.item];
    const finished = at >= steps.length;
    count.textContent = `${step.item + 1} / ${set.items.length}題`;
    const rows = item.sentences.map((s, i) => {
      const isNow = !finished && step.kind === 'start' && step.sentence === i;
      const isDone = finished || step.kind === 'end' || i < step.sentence;
      const row = el(
        'div',
        { class: `k-line${isNow ? ' is-now' : ''}${isDone ? ' is-done' : ''}` },
        el('small', { class: 'num' }, isDone && s.start != null ? `${clock(s.start)}.${Math.floor((s.start * 10) % 10)}` : isNow ? '次の文' : '—'),
        s.sp && el('span', { class: 'k-sp' }, s.sp),
        s.en,
      );
      if (isNow) requestAnimationFrame(() => row.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      return row;
    });
    list.replaceChildren(
      el(
        'div',
        { class: 'k-nav' },
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': '前の問題', disabled: step.item === 0, onclick: () => jumpTo(step.item - 1), html: icons.back }),
        el('b', {}, itemTitle(item)),
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': '次の問題', disabled: step.item === set.items.length - 1, onclick: () => jumpTo(step.item + 1), html: icons.chevron }),
      ),
      ...rows,
    );
    tap.textContent = finished ? '完了：問題を開く' : step.kind === 'end' ? 'この問題の英文が終わったらタップ' : 'この文が始まったらタップ';
    tap.classList.toggle('is-end', step.kind === 'end' && !finished);
    tap.disabled = !finished && !player.playing;
    undo.disabled = at === 0;
    for (const b of nudges) b.disabled = at === 0 || readMark(set.items, steps[at - 1]) == null;
  }

  paint();
  return {
    el: el(
      'div',
      { class: 'k-screen' },
      header('文の位置を記録', { onBack: back, right: count }),
      el('div', { class: 'k-scroll' }, list, el('p', { class: 'hint' }, '第1・2問は2回流れますが、記録するのは1回目だけです。日本語の案内や2回目は、早送りで飛ばせます。')),
      el(
        'div',
        { class: 'k-dock' },
        slider,
        el('div', { class: 'k-ctl k-ctl-5' }, el('button', { class: 'k-side', type: 'button', onclick: () => skip(-3) }, '−3秒'), play.el, el('button', { class: 'k-side', type: 'button', onclick: () => skip(10) }, '＋10秒'), time),
        segmented({ options: [0.75, 1, 1.5].map((v) => ({ value: v, label: `${v}倍` })), value: 1, label: '再生の速さ', onChange: (v) => ((rate = v), player.setRate(v)) }),
        tap,
        el('div', { class: 'k-three' }, undo, ...nudges),
      ),
    ),
    cleanup() {
      off();
      save();
    },
  };
}
