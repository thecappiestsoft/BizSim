/**
 * BizSim Hot-Seat — Tłumaczenia (i18n) i formatowanie liczb
 * ---------------------------------------------------------
 *  • I18n.register(lang, dict)  — rejestruje słownik (js/i18n/locales/*.js)
 *  • I18n.t('a.b.c', {x: 1})    — tłumaczenie z interpolacją {x}
 *  • I18n.applyToDom(el)        — tłumaczy elementy z atrybutami:
 *        data-i18n="klucz"                    → textContent
 *        data-i18n-attr="title:klucz;aria-label:klucz2"
 *  • I18n.money / num / pct     — formatowanie zgodne z bieżącym językiem
 *
 * Aby dodać język: skopiuj locales/en.js, przetłumacz wartości,
 * dodaj <script> w index.html i kod języka w Preferences.LANGS.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  const dictionaries = {};
  const LOCALES = { pl: 'pl-PL', en: 'en-GB' };
  let current = 'pl';
  const listeners = new Set();

  function register(lang, dict) {
    dictionaries[lang] = dict;
  }

  function lookup(dict, key) {
    return key.split('.').reduce((node, part) => (node && part in node ? node[part] : undefined), dict);
  }

  /** Zwraca tłumaczenie; tablice/obiekty zwracane są bez zmian (np. listy nazw). */
  function t(key, params) {
    let value = lookup(dictionaries[current], key);
    if (value === undefined) value = lookup(dictionaries.pl, key);
    if (value === undefined) return key;
    if (typeof value !== 'string') return value;
    if (!params) return value;
    return value.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
  }

  function setLang(lang) {
    if (!dictionaries[lang]) return;
    current = lang;
    document.documentElement.setAttribute('lang', lang);
    listeners.forEach((fn) => fn(lang));
  }

  function getLang() {
    return current;
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function applyToDom(rootEl) {
    const scope = rootEl || document;
    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    scope.querySelectorAll('[data-i18n-attr]').forEach((el) => {
      el.getAttribute('data-i18n-attr').split(';').forEach((pair) => {
        const [attr, key] = pair.split(':').map((s) => s.trim());
        if (attr && key) el.setAttribute(attr, t(key));
      });
    });
  }

  // ------------------------------------------------------------- formatters
  const locale = () => LOCALES[current] || 'pl-PL';

  function money(value, opts) {
    const digits = opts && opts.digits !== undefined ? opts.digits : 0;
    return new Intl.NumberFormat(locale(), {
      style: 'currency',
      currency: 'PLN',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(Number(value) || 0);
  }

  function num(value, digits) {
    const d = digits === undefined ? 0 : digits;
    return new Intl.NumberFormat(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }).format(
      Number(value) || 0
    );
  }

  function pct(value, digits) {
    return `${num(value, digits === undefined ? 1 : digits)}%`;
  }

  /** Mnożnik jako zmiana procentowa, np. 1.25 → "+25%". */
  function multiplier(value) {
    const delta = Math.round((value - 1) * 100);
    if (delta === 0) return '±0%';
    return `${delta > 0 ? '+' : '−'}${Math.abs(delta)}%`;
  }

  BizSim.I18n = { register, t, setLang, getLang, onChange, applyToDom, money, num, pct, multiplier, locale };
})(typeof window !== 'undefined' ? window : globalThis);
