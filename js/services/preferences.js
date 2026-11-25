/**
 * BizSim Hot-Seat — Preferencje interfejsu (motyw jasny/ciemny, język)
 * -------------------------------------------------------------------
 * Zapisywane w localStorage. Motyw ustawiany jest atrybutem
 * <html data-theme="light|dark">, kolory są w css/base/themes.css.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  const KEYS = { theme: 'bizsim_theme', lang: 'bizsim_lang' };
  const THEMES = ['light', 'dark'];
  const LANGS = ['pl', 'en'];

  function read(key) {
    const ls = BizSim.Storage.safeLocalStorage();
    return ls ? ls.getItem(key) : null;
  }
  function write(key, value) {
    const ls = BizSim.Storage.safeLocalStorage();
    if (ls) ls.setItem(key, value);
  }

  function getTheme() {
    const saved = read(KEYS.theme);
    if (THEMES.includes(saved)) return saved;
    const prefersDark = root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches;
    return prefersDark ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    write(KEYS.theme, theme);
  }

  function getLang() {
    const saved = read(KEYS.lang);
    // Domyślnie polski (język bazowy aplikacji); wybór użytkownika jest zapamiętywany
    return LANGS.includes(saved) ? saved : 'pl';
  }

  function setLang(lang) {
    write(KEYS.lang, lang);
  }

  BizSim.Preferences = { THEMES, LANGS, getTheme, applyTheme, getLang, setLang };
})(typeof window !== 'undefined' ? window : globalThis);
