/**
 * BizSim Hot-Seat — Wbudowane scenariusze (Piekarnia, Software House, Kawiarnia)
 * -----------------------------------------------------------------------------
 * Każdy scenariusz definiuje parametry rynku, stan początkowy zespołów,
 * domyślne decyzje oraz zakresy suwaków w formularzu decyzji.
 *
 * Nazwy, jednostki i przykładowe nazwy firm są w plikach tłumaczeń:
 *   presets.<id>.name / .desc / .unit / .teamNames
 *
 * Uwaga projektowa: specyfikacja podaje wydajność 150 szt./pracownika na
 * sztywno. Tutaj jest to parametr `unitsPerEmployee`, żeby każdy scenariusz
 * był ekonomicznie grywalny (płaca kwartalna musi dać się "odrobić").
 *
 * `demandPerTeam` × liczba zespołów = config.baseMarketDemand, dzięki czemu
 * gra jest zbalansowana niezależnie od liczby grup w klasie.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  const PRESETS = {
    bakery: {
      id: 'bakery',
      icon: '🥖',
      market: {
        demandPerTeam: 1500,
        priceElasticity: 1.45,
        fixedCostPerEmployee: 4800.0,
        unitProductionCost: 4.2,
        unitsPerEmployee: 1000,
      },
      team: { cash: 25000.0, employees: 2, machineCapacity: 3000, reputation: 50.0 },
      decisions: { unitPrice: 12.5, productionVolume: 1800, marketingBudget: 1500, hireDelta: 0 },
      ranges: {
        unitPrice: { min: 5, max: 30, step: 0.1 },
        marketingBudget: { min: 0, max: 10000, step: 100 },
      },
    },

    softwareHouse: {
      id: 'softwareHouse',
      icon: '💻',
      market: {
        demandPerTeam: 450,
        priceElasticity: 1.1,
        fixedCostPerEmployee: 18000.0,
        unitProductionCost: 40.0,
        unitsPerEmployee: 150,
      },
      team: { cash: 60000.0, employees: 3, machineCapacity: 900, reputation: 50.0 },
      decisions: { unitPrice: 180, productionVolume: 450, marketingBudget: 3000, hireDelta: 0 },
      ranges: {
        unitPrice: { min: 60, max: 400, step: 1 },
        marketingBudget: { min: 0, max: 25000, step: 250 },
      },
    },

    cafe: {
      id: 'cafe',
      icon: '☕',
      market: {
        demandPerTeam: 2200,
        priceElasticity: 1.8,
        fixedCostPerEmployee: 6000.0,
        unitProductionCost: 3.5,
        unitsPerEmployee: 1200,
      },
      team: { cash: 20000.0, employees: 2, machineCapacity: 3600, reputation: 50.0 },
      decisions: { unitPrice: 12, productionVolume: 2400, marketingBudget: 1000, hireDelta: 0 },
      ranges: {
        unitPrice: { min: 5, max: 30, step: 0.5 },
        marketingBudget: { min: 0, max: 8000, step: 100 },
      },
    },
  };

  /** Wspólne zasady gry (niezależne od scenariusza). */
  const GAME_RULES = {
    taxRateCIT: 0.09,
    overdraftLimit: 5000,
    overdraftInterestRate: 0.15,
    demandPerTeamBonus: 0.05,
    stockoutReputationPenalty: 3,
    servedReputationBonus: 1,
    minEmployees: 1,
    maxEmployees: 12,
    hireDeltaRange: { min: -2, max: 3 },
    minTeams: 2,
    maxTeams: 8,
    defaultMaxTurns: 8,
  };

  function getPreset(id) {
    return PRESETS[id] || PRESETS.bakery;
  }

  BizSim.Presets = { PRESETS, GAME_RULES, getPreset, list: () => Object.values(PRESETS) };
})(typeof window !== 'undefined' ? window : globalThis);
