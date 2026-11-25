/**
 * BizSim Hot-Seat — Punkt startowy
 * Uruchamia aplikację po załadowaniu wszystkich skryptów (kolejność w index.html).
 */
(function (root) {
  'use strict';
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => root.BizSim.App.init());
  } else {
    root.BizSim.App.init();
  }
})(window);
