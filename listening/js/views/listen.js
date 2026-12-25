import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { openSheet, segmented, toast } from '../../../js/ui.js';
import { itemRange } from '../pack.js';
import { RATES, backTo, clock, header, itemTitle, loadAudio, playButton } from './common.js';
import { tokenize, plain } from '../dictation.js';

/** 聞き直し。playlist なら、位置を記録した問題を続けて流す（聞き流し） */
export function render(ctx) {
  const { store, player, go, params } = ctx;
  const set = params.setId ? store.set(params.setId) : store.current;
  const items = params.playlist ? set.items.filter((it) => store.canPlay(set, it)) : set.items.filter((it) => it.id === params.itemId);
  const back = backTo(ctx, params.playlist ? 'home' : 'items');
  if (!items.length) {
    return {
      el: el(
        'div',
        { class: 'page' },
        header('聞き流し', { onBack: back }),
        el('section', { class: 'card empty' }, el('p', {}, '音声を追加して文の位置を記録すると、続けて聞けます。'), el('button', { class: 'btn btn-primary', type: 'button', onclick: () => go('sources') }, '音源を開く')),
      ),
    };
  }
  loadAudio(ctx, set);
  const show = store.settings;
  let index = 0;
  let item = items[0];
  let now = -1;
  let repeat = false;
  let lines = [];

  const title = el('span');
  const list = el('div', { class: 'k-script' });
  const bar = el('i');
  const left = el('span');
  const right = el('span');
  const play = playButton(() => {
    if (player.playing) player.pause();
    else if (player.range) player.resume();
    else from(Math.max(0, now));
  });
  const repeatBtn = el('button', { class: 'k-side', type: 'button', 'aria-pressed': 'false', onclick: toggleRepeat }, '1文リピート');

  /** n 番目の文から流す。リピート中はその文だけ */
  function from(n, at = item.sentences[n].start) {
    highlight(n);
    player.setRate(show.rate);
    if (repeat) player.play({ start: item.sentences[n].start, end: item.sentences[n].end, from: at, times: Infinity, gap: 0.6 });
    else player.play({ ...itemRange(item), from: at, onEnd: ended });
  }

  function ended() {
    if (!params.playlist) return;
    index = (index + 1) % items.length;
    open(items[index]);
    from(0);
  }

  function toggleRepeat() {
    repeat = !repeat;
    repeatBtn.setAttribute('aria-pressed', String(repeat));
    if (player.range) {
      const was = player.playing;
      from(Math.max(0, now), player.time);
      if (!was) player.pause();
    }
  }

  function back3() {
    const range = repeat ? item.sentences[Math.max(0, now)] : itemRange(item);
    const t = Math.max(range.start, player.time - 3);
    if (player.range) player.seek(t);
    else from(sentenceAt(t), t);
  }

  function sentenceAt(t) {
    let n = 0;
    item.sentences.forEach((s, i) => {
      if (t >= s.start - 0.02) n = i;
    });
    return n;
  }

  function highlight(n) {
    if (n === now) return;
    lines[now]?.classList.remove('is-on');
    now = n;
    lines[n]?.classList.add('is-on');
    lines[n]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function open(next) {
    item = next;
    now = -1;
    title.textContent = params.playlist ? `${index + 1} / ${items.length}題` : '';
    head.querySelector('h1').firstChild.textContent = itemTitle(item);
    lines = item.sentences.map((s, n) => {
      const miss = store.sentence(set, item, n)?.miss || {};
      return el(
        'button',
        { class: 'k-say', type: 'button', onclick: () => from(n) },
        s.sp && el('span', { class: 'k-sp' }, s.sp),
        el('span', { class: 'k-en' }, tokenize(s.en).map((t) => (t.word && miss[plain(t.text)] ? el('mark', { class: 'is-ng' }, t.text) : t.text))),
        s.ja && el('span', { class: 'k-ja' }, s.ja),
      );
    });
    list.replaceChildren(...lines);
    progress(itemRange(item).start);
  }

  function progress(t) {
    const r = itemRange(item);
    bar.style.width = `${Math.min(100, Math.max(0, ((t - r.start) / (r.end - r.start)) * 100))}%`;
    left.textContent = clock(t - r.start);
    right.textContent = clock(r.end - r.start);
  }

  const off = player.onTick((t, playing) => {
    play.set(playing);
    if (!player.range || player.seekTo != null) return;
    progress(t);
    if (!repeat) highlight(sentenceAt(t));
  });

  const toggle = (key, on, offLabel) => {
    const b = el('button', { class: 'btn btn-sm', type: 'button' });
    const paint = () => {
      b.textContent = show[key] ? on : offLabel;
      list.classList.toggle(key === 'showScript' ? 'no-script' : 'no-ja', !show[key]);
    };
    b.addEventListener('click', () => (store.setSetting(key, !show[key]), paint()));
    paint();
    return b;
  };

  function adjust() {
    const n = Math.max(0, now);
    const s = item.sentences[n];
    const label = el('p', { class: 'num k-center' });
    const paint = () => (label.textContent = `始まり ${s.start.toFixed(1)}秒 ／ 終わり ${s.end.toFixed(1)}秒`);
    const test = () => (player.setRate(1), player.play({ start: s.start, end: s.end }));
    const shift = (kind, d) => {
      const t = Math.round((s[kind] + d) * 100) / 100;
      const prev = item.sentences[n - 1];
      const next = item.sentences[n + 1];
      // 隣の文と重ならない範囲で動かす。つながっている文どうしは、境目を一緒に動かす
      if (t < (kind === 'start' ? (prev?.start ?? -0.2) + 0.2 : s.start + 0.2) || t > (kind === 'end' ? (next?.end ?? Infinity) - 0.2 : s.end - 0.2)) return;
      if (kind === 'start' && prev && (prev.end === s.start || t < prev.end)) prev.end = t;
      if (kind === 'end' && next && (next.start === s.end || t > next.start)) next.start = t;
      s[kind] = t;
      paint();
      test();
    };
    const row = (kind, name) =>
      el('div', { class: 'section' }, el('h3', { class: 'k-label' }, name), el('div', { class: 'k-four' }, [-0.5, -0.1, 0.1, 0.5].map((d) => el('button', { class: 'btn btn-sm num', type: 'button', onclick: () => shift(kind, d) }, `${d > 0 ? '＋' : '−'}${Math.abs(d)}`))));
    paint();
    player.stop();
    openSheet({
      title: '文の位置を直す',
      onClose: () => {
        player.stop();
        store.saveSet(set).then(() => toast('位置を保存しました'), () => {});
      },
      content: el('div', { class: 'steps' }, el('p', {}, s.en), label, row('start', '始まり（秒）'), row('end', '終わり（秒）'), el('button', { class: 'btn btn-dark btn-block', type: 'button', onclick: test }, 'この文を聞く')),
    });
  }

  const head = header('　', { onBack: back, right: params.playlist ? title : el('button', { class: 'icon-btn', type: 'button', 'aria-label': '文の位置を直す', onclick: adjust, html: icons.edit }) });
  open(item);
  return {
    el: el(
      'div',
      { class: 'k-screen' },
      head,
      el('div', { class: 'k-scroll' }, item.scene && !params.playlist && el('p', { class: 'k-scene' }, item.scene), list),
      el(
        'div',
        { class: 'k-dock' },
        el('div', { class: 'k-bar' }, bar),
        el('div', { class: 'k-times num' }, left, right),
        segmented({ options: RATES.map((r) => ({ value: r, label: String(r) })), value: show.rate, label: '再生の速さ', onChange: (r) => (store.setSetting('rate', r), player.setRate(r)) }),
        el('div', { class: 'k-ctl' }, el('button', { class: 'k-side', type: 'button', onclick: back3 }, '−3秒'), play.el, repeatBtn),
        el('div', { class: 'k-two' }, toggle('showScript', '原稿を隠す', '原稿を見る'), toggle('showJa', '和訳を隠す', '和訳を見る')),
      ),
    ),
    cleanup: off,
  };
}
