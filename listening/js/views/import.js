import { el, uid } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { toast } from '../../../js/ui.js';
import { parseScript, summarize } from '../script.js';
import { isMarked, readPack } from '../pack.js';
import { header } from './common.js';
import { syncCard } from './sync.js';

const SAMPLE = `# 第3問 問1
場面: 友人同士が話しています。
W: Did you pick up the tickets?
訳: チケットは受け取った？
M: I would have, but the office was closed.
訳: そうするつもりだったけど、閉まっていたんだ。
Q: What did the man do?
1) He found the office closed.
2) He bought the tickets.
3) He called the woman.
4) He lost the tickets.
答: 1`;

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;

export function fileDrop({ label, accept, onFile }) {
  const input = el('input', { type: 'file', accept });
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (file) onFile(file);
  });
  return el('label', { class: 'file-drop' }, input, el('span', { html: icons.upload, style: { display: 'grid' } }), label);
}

/** 音声ファイルを保存用の形にする。Blob のままだと iOS で読めなくなることがあるので中身で持つ */
export async function audioRecord(file) {
  const name = file.name || '';
  const type = file.type || (/\.m4a$|\.mp4$/i.test(name) ? 'audio/mp4' : /\.wav$/i.test(name) ? 'audio/wav' : 'audio/mpeg');
  return { data: await file.arrayBuffer(), type };
}

export function render(ctx) {
  const { store, go } = ctx;
  let audio = null;
  let items = [];
  let busy = false;

  const packNote = el('p', { class: 'hint' }, '拡張子が .kiku のファイルです。問題・正解・文の位置をまとめて読み込みます。');
  async function onPack(file) {
    if (busy) return;
    busy = true;
    packNote.textContent = '読み込んでいます…';
    try {
      const pack = await readPack(file);
      if (!pack) throw new Error('取り込み用ファイル（.kiku）ではありません');
      const old = store.set(pack.set.id);
      const saved = await store.saveSet({ ...pack.set, id: pack.set.id || uid() }, pack.audio && { data: pack.audio, type: pack.set.audioType });
      ctx.player.unload(saved.id);
      store.mergeProgress(saved.id, pack.data.progress);
      store.setSetting('setId', saved.id);
      toast(old ? `「${saved.name}」を更新しました` : `「${saved.name}」を追加しました`);
      go(store.audioIds.has(saved.id) && saved.items.every(isMarked) ? 'items' : 'sources');
    } catch (e) {
      packNote.textContent = e.message || '読み込めませんでした';
      packNote.dataset.tone = 'ng';
    } finally {
      busy = false;
    }
  }

  const name = el('input', { class: 'input', placeholder: '例：模試 第1回', autocomplete: 'off', oninput: update });
  const audioNote = el('p', { class: 'hint' }, 'MP3 や M4A。1本に全問入った音声でもかまいません。');
  const text = el('textarea', { class: 'textarea', placeholder: SAMPLE, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', oninput: update });
  const result = el('p', { class: 'hint', role: 'status' });
  const save = el('button', { class: 'btn btn-dark btn-block', type: 'button', onclick: create }, '次へ：文の位置を記録');

  function update() {
    items = parseScript(text.value);
    const n = summarize(items);
    result.textContent = !text.value.trim()
      ? '「Question No. 1」で始まる試験のスクリプトは、そのまま貼り付けられます。'
      : n.items
        ? `${n.items}題・${n.sentences}文・設問${n.questions}${n.questions ? `（正解あり ${n.answers}）` : '（設問がないので、書き取りと聞き直しだけ使えます）'}`
        : '問題を読み取れませんでした。書き方の例を見てください。';
    save.disabled = !n.items || !audio;
  }

  async function onAudio(file) {
    audio = file;
    audioNote.textContent = `${file.name}・${mb(file.size)}`;
    if (!name.value) name.value = file.name.replace(/\.\w+$/, '');
    update();
  }

  async function create() {
    if (busy) return;
    busy = true;
    save.disabled = true;
    try {
      const rec = await audioRecord(audio);
      const set = await store.saveSet({ id: uid(), name: name.value.trim() || '名前のない音源', audioName: audio.name, audioType: rec.type, items }, rec);
      store.setSetting('setId', set.id);
      go('mark', { setId: set.id });
    } catch {
      toast('保存できませんでした。端末の空き容量を確認してください');
      busy = false;
      save.disabled = false;
    }
  }

  update();
  const auto = syncCard(ctx);
  return {
    onSync: auto.update,
    el: el(
      'div',
      { class: 'page' },
      header('音源を追加', { onBack: () => go(store.sets.length ? 'sources' : 'home') }),
      auto.el,
      el('section', { class: 'card card-pad section' }, el('h2', { class: 'k-label' }, '取り込み用ファイルがある'), fileDrop({ label: '取り込み用ファイルを選ぶ', onFile: onPack }), packNote),
      el(
        'section',
        { class: 'card card-pad section' },
        el('h2', { class: 'k-label' }, '自分で作る'),
        el('div', { class: 'field' }, el('span', {}, '1　音声'), fileDrop({ label: '音声を選ぶ', accept: 'audio/*,.mp3,.m4a,.wav', onFile: onAudio }), audioNote),
        el('label', { class: 'field' }, el('span', {}, '2　名前'), name),
        el('label', { class: 'field' }, el('span', {}, '3　スクリプト'), text),
        result,
        el('button', { class: 'link-btn k-left', type: 'button', onclick: () => ((text.value = SAMPLE), update()) }, '書き方の例を入れる'),
        save,
      ),
    ),
  };
}
