/**
 * BizSim Hot-Seat — Tworzenie nowej gry (GameState)
 * -------------------------------------------------
 * Buduje kompletny obiekt stanu zgodny ze schematem pliku .bizsim
 * (specyfikacja, rozdz. 2) na podstawie wybranego scenariusza.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  const SCHEMA_VERSION = '1.0.0';

  /**
   * @param {object} opts
   * @param {string} opts.className
   * @param {string} opts.presetId
   * @param {string[]} opts.teamNames
   * @param {number} opts.maxTurns
   * @param {number} [opts.seed]       ziarno losowania zdarzeń
   * @param {string} [opts.createdAt]  ISO date (wstrzykiwane dla testów)
   */
  function createInitialState(opts) {
    const { Presets, Events } = BizSim;
    const preset = Presets.getPreset(opts.presetId);
    const rules = { ...Presets.GAME_RULES };
    const teamCount = Math.min(rules.maxTeams, Math.max(rules.minTeams, opts.teamNames.length));
    const seed = Number.isFinite(opts.seed) ? opts.seed >>> 0 : Math.floor(Math.random() * 0xffffffff);
    const defaultDecisions = { ...preset.decisions, submitted: false };

    const teams = opts.teamNames.slice(0, teamCount).map((name, idx) => ({
      id: `TEAM_${idx + 1}`,
      name: String(name || '').trim() || `Team ${idx + 1}`,
      cash: preset.team.cash,
      employees: preset.team.employees,
      machineCapacity: preset.team.machineCapacity,
      reputation: preset.team.reputation,
      bankrupt: false,
      currentDecisions: { ...defaultDecisions },
      history: [],
    }));

    return {
      meta: {
        version: SCHEMA_VERSION,
        createdAt: opts.createdAt || new Date().toISOString(),
        className: String(opts.className || '').trim(),
        presetId: preset.id,
        checksum: '',
      },
      config: {
        maxTurns: Math.max(1, Math.min(20, Math.trunc(opts.maxTurns || rules.defaultMaxTurns))),
        currentTurn: 1,
        seed,
        baseMarketDemand: preset.market.demandPerTeam * teamCount,
        priceElasticity: preset.market.priceElasticity,
        fixedCostPerEmployee: preset.market.fixedCostPerEmployee,
        unitProductionCost: preset.market.unitProductionCost,
        unitsPerEmployee: preset.market.unitsPerEmployee,
        taxRateCIT: rules.taxRateCIT,
        rules,
        options: { ...BizSim.Engine.DEFAULT_OPTIONS },
        activeMarketEvent: Events.pickEventForTurn(seed, 1),
      },
      defaultDecisions,
      phase: 'DECISION_PHASE',
      finished: false,
      teams,
      marketHistory: [],
    };
  }

  BizSim.Factory = { createInitialState, SCHEMA_VERSION };
})(typeof window !== 'undefined' ? window : globalThis);
