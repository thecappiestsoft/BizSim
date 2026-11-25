/**
 * BizSim Hot-Seat — Krótkie powiadomienia (toast)
 *   Toast.show('Tekst', 'success' | 'error' | 'info')
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  function container() {
    let el = document.getElementById('toasts');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toasts';
      el.className = 'toasts';
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    return el;
  }

  function show(message, type) {
    const el = document.createElement('div');
    el.className = `toast toast--${type || 'info'}`;
    el.textContent = message;
    container().appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-visible'));
    setTimeout(() => {
      el.classList.remove('is-visible');
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  BizSim.Toast = { show };
})(typeof window !== 'undefined' ? window : globalThis);
