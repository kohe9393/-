import { el } from '../../../js/util.js';

/** 画面の中央に出す小窓。badge は上の縁に重ねる丸（正解・不正解） */
export function popup({ title, sub = '', badge = null, content }) {
  const dialog = el(
    'dialog',
    { class: `modal${badge ? ' has-badge' : ''}`, 'aria-label': title },
    el('div', { class: 'modal-box k-pop' }, badge, !badge && el('h2', {}, title, sub && el('small', {}, sub)), content),
  );
  const close = () => dialog.open && dialog.close();
  dialog.addEventListener('click', (e) => e.target === dialog && close());
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return { close };
}
