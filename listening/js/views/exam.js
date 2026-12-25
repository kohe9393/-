import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { confirmDialog, segmented } from '../../../js/ui.js';
import { examItems, grade, locate, scoreText, timeline } from '../exam.js';
import { clock, header, itemTitle, loadAudio, playIcon } from './common.js';
import { figure, questionList } from './questions.js';

const SAVE = 5; // 途中の記録を残す間隔（秒）

/** 音声の長さの目安（分）。5分きざみで切り上げる */
const minutes = (items) => Math.ceil(timeline(items).at(-1).to / 300) * 5;

/** params: { setId } で解く、{ setId, result: 'ng' | 'all', at? } で最後の結果を見る */
export function render(ctx) {
  const set = ctx.store.set(ctx.params.setId);
  const items = examItems(set);
  return ctx.params.result && ctx.store.exams(set).length ? result(ctx, set, items) : take(ctx, set, items);
}

/** 通しで解く入口。音声や位置がそろっていない音源では出さない */
export function examCard({ store }, set, onclick) {
  const items = examItems(set);
  if (!items.length || !store.audioIds.has(set.id)) return null;
  const count = items.reduce((n, it) => n + it.questions.length, 0);
  const saved = store.running[set.id];
  const last = store.exams(set).at(-1);
  const { index } = saved ? locate(timeline(items), saved.t) : {};
  const status = saved ? (index < 0 ? '採点待ち' : `${items[index].label}から再開`) : last && `前回 ${scoreText(grade(items, last.answers))}`;
  return el(
    'button',
    { class: 'k-through', type: 'button', onclick },
    el('span', { class: 'k-through-icon', html: playIcon }),
    el('span', { class: 'row-main' }, el('b', {}, '通しで解く'), el('small', { class: 'num' }, [`約${minutes(items)}分・全${count}問`, status].filter(Boolean).join('　'))),
  );
}

/** 大問が変わるところに見出しを入れる */
const partHead = (items, item) => {
  const before = items[items.indexOf(item) - 1];
  return before?.part !== item.part && el('div', { class: 'section-head' }, el('h2', {}, `第${item.part}問`), el('span', { class: 'small muted' }, `${item.plays}回読み`));
};

// ---- 解く ----

function take(ctx, set, items) {
  const { store, player, go } = ctx;
  const rows = timeline(items);
  const count = items.reduce((a, it) => a + it.questions.length, 0);
  const root = el('div', { class: 'k-fill' });
  let cleanup = () => {};

  function ready() {
    const saved = store.running[set.id];
    const last = store.exams(set).at(-1);
    const start = el('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: true, onclick: () => run(saved) }, saved ? '続きから' : '始める');
    loadAudio(ctx, set).then(() => (start.disabled = false));
    const restart = async () => {
      if (await confirmDialog({ title: '最初からやり直しますか？', body: '途中までの答えは消えます。', ok: '最初から', danger: true })) run(null);
    };
    const { index } = saved ? locate(rows, saved.t) : {};
    root.replaceChildren(
      el(
        'div',
        { class: 'page' },
        header('通しで解く', { onBack: () => go('home'), sub: set.name }),
        el(
          'section',
          { class: 'card card-pad k-exam' },
          el('span', { class: 'k-exam-icon', html: icons.speaker }),
          el('b', {}, saved ? (index < 0 ? '放送は終わっています' : `${items[index].label}の途中です`) : `全${count}問・約${minutes(items)}分`),
          el('small', {}, saved ? `答えた数 ${answered(saved.answers)} / ${count}問` : '試験の音声を、最初から最後まで流します'),
          start,
          saved && el('button', { class: 'link-btn', type: 'button', onclick: restart }, '最初からやり直す'),
        ),
        el(
          'ul',
          { class: 'card card-pad k-notes' },
          el('li', {}, '説明と、設問を先に読む時間も本番のまま流れます。'),
          el('li', {}, '一時停止や巻き戻しはできません。'),
          el('li', {}, 'どの問題にもいつでも答えられ、採点は最後にまとめて行います。'),
          el('li', {}, '戻るボタンで抜けても、続きから再開できます。'),
        ),
        last && el('button', { class: 'btn btn-block', type: 'button', onclick: () => go('exam', { setId: set.id, result: 'ng' }) }, `前回の結果を見る（${scoreText(grade(items, last.answers))}）`),
      ),
    );
  }

  const answered = (answers) => Object.values(answers).flat().filter((a) => a != null).length;

  function run(saved) {
    const answers = Object.fromEntries(items.map((it) => [it.id, it.questions.map((_, i) => saved?.answers[it.id]?.[i] ?? null)]));
    let t = saved?.t || 0;
    let savedAt = t;
    let at = locate(rows, t);
    let ended = false; // 音声が最後まで流れた
    let halted = false; // 電話などで音声が止まった
    let closed = false;

    const save = () => {
      savedAt = t;
      // 説明の途中で抜けただけなら、何も残さない
      store.saveRunning(set.id, t > rows[0].from || answered(answers) ? { t, answers } : null);
    };

    const blocks = items.map((item) => {
      const list = questionList(item, answers[item.id], () => {
        save();
        paint();
      });
      return el('section', { class: 'k-block' }, partHead(items, item), figure(item), list.el);
    });
    const scroll = el('div', { class: 'k-scroll k-paper' }, blocks);
    const bar = el('i');
    const done = el('span');
    const left = el('span');
    const button = el('button', { type: 'button' });

    const jump = (i) => blocks[i].scrollIntoView({ block: 'start', behavior: 'smooth' });

    /** 次の問題に移ったら画面も進める。先の問題や前の問題を見ているときは動かさない */
    function follow(i) {
      const view = scroll.getBoundingClientRect();
      const [prev, next] = [blocks[i - 1], blocks[i]].map((b) => b?.getBoundingClientRect());
      const seen = next.top >= view.top && next.bottom <= view.bottom;
      const away = prev && (prev.bottom < view.top || prev.top > view.bottom);
      if (!seen && !away) jump(i);
    }

    function paint() {
      const n = answered(answers);
      done.textContent = `答えた数 ${n} / ${count}問`;
      const over = ended || at.index < 0;
      const [label, tone, act] = halted
        ? ['続きから流す', 'btn-primary', () => player.resume()]
        : over
          ? [n < count ? `採点する（あと${count - n}問）` : '採点する', 'btn-dark', submit]
          : [at.now ? `いま流れているのは ${items[at.index].label}` : `次は ${itemTitle(items[at.index])}`, '', () => jump(at.index)];
      button.textContent = label;
      button.className = `btn btn-block ${tone}`;
      button.onclick = act;
    }

    function progress() {
      const total = Number.isFinite(player.audio.duration) ? player.audio.duration : rows.at(-1).to;
      bar.style.width = `${Math.min(100, (t / total) * 100)}%`;
      left.textContent = ended ? '放送は終わりました' : `残り ${clock(total - t)}`;
    }

    async function submit() {
      const n = count - answered(answers);
      if (n && !(await confirmDialog({ title: '採点しますか？', body: `まだ答えていない設問が${n}問あります。`, ok: '採点する' }))) return;
      close(false);
      store.addExam(set, items, answers);
      go('exam', { setId: set.id, result: 'ng' });
    }

    const off = player.onTick((time, playing) => {
      if (ended || player.seekTo != null) return;
      t = time;
      const next = locate(rows, t);
      const stopped = !playing && !player.audio.ended;
      if (next.index !== at.index || next.now !== at.now || stopped !== halted) {
        at = next;
        halted = stopped;
        paint();
        if (at.now) follow(at.index);
      }
      progress();
      if (t - savedAt > SAVE) save();
    });

    // 解いている間は画面が消えないようにする（対応していない端末では何もしない）
    let lock = null;
    const awake = () =>
      navigator.wakeLock
        ?.request('screen')
        .then((l) => (closed ? l.release() : (lock = l)))
        .catch(() => {});
    const onVisible = () => (document.visibilityState === 'visible' ? awake() : !ended && save());
    document.addEventListener('visibilitychange', onVisible);
    awake();

    function close(keep = true) {
      if (closed) return;
      closed = true;
      off();
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
      if (keep) save();
    }
    cleanup = close;

    player.setRate(1);
    player.play({
      start: 0,
      from: t,
      onEnd() {
        ended = true;
        halted = false;
        t = Math.max(t, player.audio.duration || 0);
        save();
        paint();
        progress();
      },
    });
    paint();
    progress();
    root.replaceChildren(
      el(
        'div',
        { class: 'k-screen' },
        header('通しで解く', { onBack: () => go('home'), sub: set.name }),
        scroll,
        el('div', { class: 'k-dock' }, el('div', { class: 'k-bar' }, bar), el('div', { class: 'k-times num' }, done, left), button),
      ),
    );
    if (at.index > 0) blocks[at.index].scrollIntoView({ block: 'start' });
  }

  ready();
  return { el: root, cleanup: () => cleanup() };
}

// ---- 結果 ----

function result(ctx, set, items) {
  const { store, go, params } = ctx;
  const past = store.exams(set);
  const { answers } = past.at(-1);
  const before = past.at(-2);
  const g = grade(items, answers);
  const perfect = (item) => item.questions.every((q, i) => answers[item.id]?.[i] === q.answer);
  const wrong = items.filter((it) => !perfect(it));
  // 戻ってきた問題が隠れてしまわないようにする
  let show = params.result === 'all' || !wrong.length ? 'all' : 'ng';
  const body = el('div', { class: 'k-paper' });

  const block = (list, item) => {
    const qs = questionList(item, answers[item.id] || []);
    qs.finish();
    const p = { setId: set.id, itemId: item.id, exam: show };
    const skipped = item.questions.filter((_, i) => answers[item.id]?.[i] == null).map((q) => `問${q.no}`);
    return el(
      'section',
      { class: 'k-block', dataset: { id: item.id } },
      partHead(list, item),
      figure(item),
      qs.el,
      el(
        'div',
        { class: 'feedback', dataset: { tone: perfect(item) ? 'ok' : 'ng' } },
        el('div', { class: 'feedback-title' }, el('span', { html: perfect(item) ? icons.checkCircle : icons.xCircle, style: { display: 'grid' } }), verdict(item, answers[item.id] || [])),
        skipped.length > 0 && el('p', { class: 'feedback-body' }, `${skipped.join('・')}は答えていません。`),
        item.explain && el('p', { class: 'feedback-body k-explain' }, item.explain),
      ),
      el('div', { class: 'k-two' }, el('button', { class: 'btn', type: 'button', onclick: () => go('dictation', p) }, 'ディクテーション'), el('button', { class: 'btn', type: 'button', onclick: () => go('listen', p) }, 'スクリプト')),
    );
  };

  function paint() {
    const list = show === 'ng' ? wrong : items;
    body.replaceChildren(...list.map((it) => block(list, it)));
  }
  paint();

  const el0 = el(
    'div',
    { class: 'page' },
    header('通しの結果', { onBack: () => go('home'), sub: set.name }),
    el(
      'section',
      { class: 'card card-pad k-exam' },
      el('b', { class: 'k-big num' }, scoreText(g)),
      el('small', {}, [g.full && `${g.total}問中 ${g.ok}問 正解`, before && `前回 ${scoreText(grade(items, before.answers))}`].filter(Boolean).join('　')),
    ),
    el(
      'section',
      { class: 'card card-pad' },
      el('h2', { class: 'k-label' }, '大問ごとの結果'),
      g.parts.map((p) => {
        const [got, all] = g.full ? [p.point, p.full] : [p.ok, p.total];
        return el('div', { class: 'k-rate' }, el('span', {}, `第${p.part}問`), el('div', { class: 'k-bar' }, el('i', { class: got / all < 0.65 ? 'is-low' : '', style: { width: `${(got / all) * 100}%` } })), el('b', { class: 'num' }, `${got}/${all}`));
      }),
    ),
    wrong.length > 0 &&
      wrong.length < items.length &&
      segmented({
        options: [
          { value: 'ng', label: 'まちがえた問題' },
          { value: 'all', label: 'すべての問題' },
        ],
        value: show,
        label: '見る問題',
        onChange: (v) => ((show = v), paint()),
      }),
    body,
    el('button', { class: 'btn btn-block', type: 'button', onclick: () => go('exam', { setId: set.id }) }, 'もう一度通しで解く'),
  );
  if (params.at) requestAnimationFrame(() => [...body.children].find((b) => b.dataset.id === params.at)?.scrollIntoView({ block: 'start' }));
  return { el: el0 };
}

function verdict(item, given) {
  const n = item.questions.length;
  const ok = item.questions.filter((q, i) => given[i] === q.answer).length;
  return n === 1 ? (ok ? '正解' : '不正解') : `${n}問中 ${ok}問 正解`;
}
