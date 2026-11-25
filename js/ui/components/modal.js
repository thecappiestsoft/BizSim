/**
 * BizSim Hot-Seat — Okna modalne (oparte na <dialog>)
 *   await Modal.confirm({ title, body }) → true / false
 *   await Modal.alert({ title, body })
 *   await Modal.prompt({ title, body, inputType }) → tekst / null
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, $ } = BizSim.Dom;
  const { t } = BizSim.I18n;

  function open({ title, body, confirmLabel, cancelLabel, variant }) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = `modal modal--${variant || 'default'}`;
      mount(
        dialog,
        html`
          <form method="dialog" class="modal__form">
            <h2 class="modal__title">${title}</h2>
            <p class="modal__body">${body}</p>
            <div class="modal__actions">
              ${cancelLabel ? html`<button class="btn btn--ghost" value="cancel">${cancelLabel}</button>` : ''}
              <button class="btn ${variant === 'danger' ? 'btn--danger' : 'btn--primary'}" value="ok" autofocus>
                ${confirmLabel}
              </button>
            </div>
          </form>
        `
      );
      document.body.appendChild(dialog);
      dialog.addEventListener('close', () => {
        resolve(dialog.returnValue === 'ok');
        dialog.remove();
      });
      dialog.showModal();
      const btn = $('[value="ok"]', dialog);
      if (btn) btn.focus();
    });
  }

  /** Okno z polem tekstowym (np. PIN). Zwraca wpisany tekst albo null po anulowaniu. */
  function prompt({ title, body, inputType, error }) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'modal';
      mount(
        dialog,
        html`
          <form method="dialog" class="modal__form">
            <h2 class="modal__title">${title}</h2>
            ${body ? html`<p class="modal__body">${body}</p>` : ''}
            <input class="input" type="${inputType || 'text'}" autocomplete="off" inputmode="numeric" data-prompt />
            ${error ? html`<p class="modal__body is-bad">${error}</p>` : ''}
            <div class="modal__actions">
              <button class="btn btn--ghost" value="cancel" formnovalidate>${t('modal.cancel')}</button>
              <button class="btn btn--primary" value="ok">${t('modal.ok')}</button>
            </div>
          </form>
        `
      );
      document.body.appendChild(dialog);
      const input = $('[data-prompt]', dialog);
      // Enter = OK (domyślnym przyciskiem formularza byłby pierwszy, czyli „Anuluj”)
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          dialog.close('ok');
        }
      });
      dialog.addEventListener('close', () => {
        resolve(dialog.returnValue === 'ok' ? input.value : null);
        dialog.remove();
      });
      dialog.showModal();
      input.focus();
    });
  }

  const confirm = ({ title, body, variant }) =>
    open({ title, body, variant, confirmLabel: t('modal.confirm'), cancelLabel: t('modal.cancel') });

  const alert = ({ title, body, variant }) => open({ title, body, variant, confirmLabel: t('modal.ok') });

  BizSim.Modal = { confirm, alert, prompt };
})(typeof window !== 'undefined' ? window : globalThis);
