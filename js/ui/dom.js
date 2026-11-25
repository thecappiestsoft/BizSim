/**
 * BizSim Hot-Seat — Pomocnicze funkcje DOM i szablony HTML
 * --------------------------------------------------------
 *  html`...`   — tagowany szablon, który AUTOMATYCZNIE escapuje wstawiane
 *                wartości (np. nazwy zespołów wpisane przez uczniów).
 *                Zagnieżdżone html`` i tablice są wstawiane bez escapowania.
 *  raw(str)    — oznacza zaufany HTML (np. ikony SVG, wykresy)
 *  mount(el, html`...`) — podmienia zawartość kontenera
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  class SafeHtml {
    constructor(value) {
      this.value = value;
    }
    toString() {
      return this.value;
    }
  }

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

  function toHtml(value) {
    if (value === null || value === undefined || value === false) return '';
    if (value instanceof SafeHtml) return value.value;
    if (Array.isArray(value)) return value.map(toHtml).join('');
    return escapeHtml(value);
  }

  function html(strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) out += toHtml(values[i]) + strings[i + 1];
    return new SafeHtml(out);
  }

  const raw = (str) => new SafeHtml(String(str));

  function mount(container, content) {
    container.innerHTML = toHtml(content);
  }

  const $ = (sel, scope) => (scope || document).querySelector(sel);
  const $$ = (sel, scope) => Array.from((scope || document).querySelectorAll(sel));

  /**
   * Delegacja zdarzeń po atrybucie data-action.
   * handlers = { actionName: (event, element) => void }
   */
  function delegate(container, eventName, handlers) {
    const listener = (event) => {
      const el = event.target.closest('[data-action]');
      if (!el || !container.contains(el)) return;
      const fn = handlers[el.getAttribute('data-action')];
      if (fn) fn(event, el);
    };
    container.addEventListener(eventName, listener);
    return () => container.removeEventListener(eventName, listener);
  }

  BizSim.Dom = { html, raw, mount, escapeHtml, toHtml, SafeHtml, $, $$, delegate };
})(typeof window !== 'undefined' ? window : globalThis);
