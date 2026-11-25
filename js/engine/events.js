/**
 * BizSim Hot-Seat — Katalog zdarzeń rynkowych i generator losowy
 * --------------------------------------------------------------
 * Zdarzenia są losowane deterministycznie (seed gry + numer tury), więc ta
 * sama gra zawsze daje tę samą sekwencję zdarzeń — także po imporcie pliku.
 *
 * Tytuły i opisy zdarzeń są w plikach tłumaczeń: events.<ID>.title / .desc
 *
 * Aby dodać zdarzenie: dopisz obiekt do EVENT_CATALOG i dodaj tłumaczenia
 * w js/i18n/locales/pl.js oraz en.js.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  /** weight = względna szansa wylosowania */
  const EVENT_CATALOG = [
    { id: 'EVT_STABLE',            costMultiplier: 1.0,  demandMultiplier: 1.0,  weight: 4 },
    { id: 'EVT_ENERGY_SPIKE',      costMultiplier: 1.25, demandMultiplier: 0.95, weight: 2 },
    { id: 'EVT_HOLIDAY_SEASON',    costMultiplier: 1.0,  demandMultiplier: 1.25, weight: 2 },
    { id: 'EVT_RECESSION',         costMultiplier: 1.0,  demandMultiplier: 0.8,  weight: 2 },
    { id: 'EVT_SUPPLIER_DISCOUNT', costMultiplier: 0.85, demandMultiplier: 1.0,  weight: 2 },
    { id: 'EVT_VIRAL_TREND',       costMultiplier: 1.0,  demandMultiplier: 1.15, weight: 2 },
    { id: 'EVT_RAW_SHORTAGE',      costMultiplier: 1.15, demandMultiplier: 1.0,  weight: 2 },
    { id: 'EVT_NEW_COMPETITOR',    costMultiplier: 1.0,  demandMultiplier: 0.9,  weight: 1 },
  ];

  /** Deterministyczny generator liczb pseudolosowych (mulberry32). */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Zwraca kopię zdarzenia z katalogu (bez pola weight). */
  function toStateEvent(evt) {
    return {
      id: evt.id,
      costMultiplier: evt.costMultiplier,
      demandMultiplier: evt.demandMultiplier,
    };
  }

  /**
   * Losuje zdarzenie dla danej tury. Tura 1 jest zawsze stabilna,
   * aby uczniowie mogli spokojnie poznać mechanikę.
   */
  function pickEventForTurn(seed, turn) {
    if (turn <= 1) return toStateEvent(EVENT_CATALOG[0]);
    const rnd = mulberry32((seed ^ Math.imul(turn, 0x9e3779b1)) >>> 0)();
    const totalWeight = EVENT_CATALOG.reduce((s, e) => s + e.weight, 0);
    let acc = 0;
    for (const evt of EVENT_CATALOG) {
      acc += evt.weight / totalWeight;
      if (rnd < acc) return toStateEvent(evt);
    }
    return toStateEvent(EVENT_CATALOG[0]);
  }

  function getEventById(id) {
    return EVENT_CATALOG.find((e) => e.id === id) || null;
  }

  BizSim.Events = { EVENT_CATALOG, pickEventForTurn, getEventById, mulberry32 };
})(typeof window !== 'undefined' ? window : globalThis);
