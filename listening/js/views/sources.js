import { el } from '../../../js/util.js';
import { icons } from '../../../js/icons.js';
import { confirmDialog, openSheet, promptDialog, toast } from '../../../js/ui.js';
import { buildPack, isMarked } from '../pack.js';
import { audioRecord, fileDrop } from './import.js';
import { header } from './common.js';
import { syncLine } from './sync.js';

export function render(ctx) {
  const { store, go } = ctx;
  const line = syncLine(ctx);
  return {
    onSync: line.update,
    el: el(
      'div',
      { class: 'page' },
      header('音源', { onBack: () => go('home') }),
      line.el,
      store.sets.map((set) => card(ctx, set)),
      el('button', { class: 'btn btn-block', type: 'button', onclick: () => go('import') }, el('span', { html: icons.plus, style: { display: 'grid' } }), '音源を追加'),
      el('p', { class: 'hint' }, '音源はこの端末の中だけに保存されます。書き出したファイルは、自分の学習のためだけに使ってください。'),
    ),
  };
}

function card(ctx, set) {
  const { store, player, go, refresh } = ctx;
  const hasAudio = store.audioIds.has(set.id);
  const marked = set.items.filter(isMarked).length;
  const done = marked === set.items.length;

  async function onAudio(file) {
    try {
      const rec = await audioRecord(file);
      player.unload(set.id);
      await store.saveSet({ ...set, audioName: file.name, audioType: rec.type }, rec);
      toast('音声を保存しました');
      refresh();
    } catch {
      toast('音声を保存できませんでした。端末の空き容量を確認してください');
    }
  }

  return el(
    'section',
    { class: 'card card-pad section' },
    el(
      'div',
      { class: 'k-src' },
      el('div', {}, el('h2', {}, set.name), el('p', { class: 'hint' }, `${set.items.length}題・${set.items.reduce((n, it) => n + it.sentences.length, 0)}文`)),
      el('button', { class: 'btn btn-sm', type: 'button', onclick: () => menu(ctx, set, onAudio) }, '編集'),
    ),
    el(
      'div',
      { class: 'tags' },
      el('span', { class: `tag ${hasAudio ? 'tag-ok' : 'tag-ng'}` }, hasAudio ? '音声あり' : '音声なし'),
      el('span', { class: `tag ${done ? 'tag-ok' : 'tag-mid'}` }, done ? '文の位置 記録済み' : `文の位置 ${marked}/${set.items.length}題`),
    ),
    !hasAudio && fileDrop({ label: '音声を追加', accept: 'audio/*,.mp3,.m4a,.wav', onFile: onAudio }),
    hasAudio && !done && el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => go('mark', { setId: set.id }) }, marked ? '続きから位置を記録' : '文の位置を記録'),
    hasAudio && done && el('button', { class: 'btn btn-dark btn-block', type: 'button', onclick: () => (store.setSetting('setId', set.id), go('items', { setId: set.id })) }, '問題を開く'),
  );
}

function menu(ctx, set, onAudio) {
  const { store, player, go, refresh } = ctx;
  const option = (label, desc, onclick) =>
    el('button', { class: 'sheet-option', type: 'button', onclick: () => (sheet.close(), onclick()) }, el('div', {}, el('b', {}, label), el('span', {}, desc)), el('span', { html: icons.chevron }));
  const sheet = openSheet({
    title: set.name,
    content: el(
      'div',
      { class: 'steps' },
      option('名前を変える', '一覧に出る名前', async () => {
        const name = await promptDialog({ title: '名前を変える', label: '名前', value: set.name });
        if (name) {
          await store.saveSet({ ...set, name });
          refresh();
        }
      }),
      store.audioIds.has(set.id) && option('文の位置を記録し直す', '最初の問題から順に', () => go('mark', { setId: set.id, itemId: set.items[0].id })),
      option('書き出す', '音声・文の位置・学習記録を1つのファイルに', () => exportSet(ctx, set)),
      store.audioIds.has(set.id) && fileDrop({ label: '音声を差し替える', accept: 'audio/*,.mp3,.m4a,.wav', onFile: (f) => (sheet.close(), onAudio(f)) }),
      option('削除', '音声と学習記録も消えます', async () => {
        const ok = await confirmDialog({ title: `「${set.name}」を削除しますか？`, body: 'この音源の音声・文の位置・学習記録が端末から消えます。元に戻せません。', ok: '削除', danger: true });
        if (!ok) return;
        player.unload(set.id);
        await store.removeSet(set.id);
        refresh();
      }),
    ),
  });
}

async function exportSet({ store }, set) {
  const audio = store.audioIds.has(set.id) ? await store.audio(set.id) : null;
  const blob = buildPack({ set: { ...set, audioType: audio?.type || set.audioType }, progress: store.progressOf(set.id) }, audio?.data);
  const filename = `${set.name.replace(/[\\/:*?"<>|\s]+/g, '_')}.kiku`;
  const url = URL.createObjectURL(blob);
  const file = new File([blob], filename, { type: 'application/octet-stream' });
  // 共有できる端末では「"ファイル"に保存」を選べるように共有シートを使う。
  // 書き出しの準備で時間がたつと共有を開けないので、あらためて押してもらう
  const canShare = navigator.canShare?.({ files: [file] });
  const sheet = openSheet({
    title: '書き出しの準備ができました',
    onClose: () => setTimeout(() => URL.revokeObjectURL(url), 60000),
    content: el(
      'div',
      { class: 'steps' },
      canShare && el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => navigator.share({ files: [file] }).then(() => sheet.close(), () => {}) }, '共有・保存する'),
      el('a', { class: 'btn btn-block', href: url, download: filename }, 'ダウンロードする'),
    ),
  });
}
