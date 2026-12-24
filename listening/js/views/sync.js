// 自動取り込みの登録と、受け取りの様子

import { el } from '../../../js/util.js';
import { confirmDialog, openSheet, toast } from '../../../js/ui.js';
import { cleanRepo, defaultRepo } from '../sync.js';

const NEW_KEY = 'https://github.com/settings/personal-access-tokens/new?name=kiku-listening&expires_in=365&contents=read';

/** ホームと音源の画面に出す1行。受け取り中と、直してほしいことがあるときだけ見せる */
export function syncLine({ sync }) {
  const text = el('p', { class: 'hint', role: 'status' });
  const bar = el('i');
  const box = el('section', { class: 'card card-pad section', 'aria-label': '自動取り込み' }, text, el('div', { class: 'k-bar' }, bar));
  function update() {
    const { now, total, error, offline } = sync.state;
    box.hidden = !total && (!error || offline);
    bar.parentNode.hidden = !total;
    text.textContent = total ? `音源を受け取っています　${now}/${total}（この画面を開いたままにしてください）` : error;
    text.dataset.tone = total ? '' : 'ng';
    bar.style.width = total ? `${Math.round(((now - 1) / total) * 100)}%` : '0';
  }
  update();
  return { el: box, update };
}

/** 「音源を追加」の画面に出す登録欄 */
export function syncCard({ sync, go }) {
  const box = el('section', { class: 'card card-pad section' });
  const note = el('p', { class: 'hint', role: 'status' });
  const tell = (text, ng = false) => {
    note.textContent = text;
    note.dataset.tone = ng ? 'ng' : '';
  };

  async function start(all) {
    try {
      const n = await sync.run(all);
      toast(n ? `${n}個の音源を取り込みました` : '新しい音源はありません');
    } catch {
      /* 理由は sync.state.error に入っている */
    }
  }

  function setup() {
    const repo = el('input', { class: 'input', value: sync.config?.repo || defaultRepo(), placeholder: '名前/kiku-packs', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    const key = el('input', { class: 'input', type: 'password', placeholder: 'github_pat_…', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
    const button = el('button', { class: 'btn btn-primary btn-block', type: 'submit' }, '登録して取り込む');
    async function submit(e) {
      e.preventDefault();
      const name = cleanRepo(repo.value);
      const value = key.value.trim();
      if (!name) return tell('置き場所は「名前/kiku-packs」の形で入れてください', true);
      // 文字以外が混ざると通信に使えないので、先に確かめる
      if (!/^[\w-]+$/.test(value)) return tell('鍵を貼り付けてください（github_pat_ で始まる文字）', true);
      button.disabled = true;
      tell('鍵を確かめています…');
      try {
        await sync.connect(name, value);
        go('sources');
        start(false);
      } catch (err) {
        tell(err.message, true);
        button.disabled = false;
      }
    }
    tell('一度登録すると、アプリを開いたときに新しい音源を自動で取り込みます。鍵はこの端末の中だけに保存します。');
    box.replaceChildren(
      el('h2', { class: 'k-label' }, '自動で取り込む'),
      note,
      el(
        'form',
        { class: 'section', onsubmit: submit },
        el('label', { class: 'field' }, el('span', {}, '置き場所'), repo),
        el('label', { class: 'field' }, el('span', {}, '鍵'), key),
        button,
        el('button', { class: 'link-btn k-left', type: 'button', onclick: () => keyHelp(cleanRepo(repo.value)) }, '鍵の作り方'),
      ),
    );
  }

  function status() {
    const check = el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => start(true) }, '足りない音源を取り込む');
    const off = el(
      'button',
      {
        class: 'link-btn k-left',
        type: 'button',
        onclick: async () => {
          if (!(await confirmDialog({ title: '自動取り込みをやめますか？', body: '登録した鍵をこの端末から消します。取り込んだ音源と学習記録は残ります。', ok: 'やめる' }))) return;
          sync.disconnect();
          setup();
        },
      },
      '自動取り込みをやめる・鍵を変える',
    );
    box.replaceChildren(el('h2', { class: 'k-label' }, '自動で取り込む'), note, check, off);
    update();
  }

  function update() {
    if (!sync.config) return;
    const { now, total, error } = sync.state;
    if (total) tell(`受け取っています　${now}/${total}`);
    else tell(error || `「${sync.config.repo}」から、アプリを開いたときに新しい音源を取り込みます。`, !!error);
  }

  if (sync.config) status();
  else setup();
  return { el: box, update };
}

function keyHelp(repo) {
  const step = (title, text) => el('li', {}, el('b', {}, title), el('p', {}, text));
  openSheet({
    title: '鍵の作り方',
    content: el(
      'div',
      { class: 'steps' },
      el(
        'ul',
        { class: 'help-list' },
        step('1. 鍵を作る画面を開く', '下のボタンから GitHub を開きます（ログインが必要です）。'),
        step('2. 期限を決める', 'Expiration は、できるだけ長くします（1年まで）。期限が来たら、同じ手順で新しい鍵に替えます。'),
        step('3. 読める場所を1つだけにする', `Repository access で「Only select repositories」を選び、${repo || '置き場所のリポジトリ'} だけを選びます。`),
        step('4. 読み取りだけにする', 'Permissions の Contents が「Read-only」になっているか確かめます。'),
        step('5. 作って貼り付ける', '「Generate token」を押し、表示された文字をコピーして、この画面の「鍵」に貼り付けます。鍵は人に見せないでください。'),
      ),
      el('a', { class: 'btn btn-primary btn-block', href: NEW_KEY, target: '_blank', rel: 'noopener' }, 'GitHub で鍵を作る'),
    ),
  });
}
