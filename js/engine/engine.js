/**
 * BizSim Hot-Seat — Silnik symulacji (Tick Engine)
 * ------------------------------------------------
 * Wyłącznie czyste funkcje: nie dotykają DOM, localStorage ani zegara.
 * processTurn(state) przyjmuje stan gry z decyzjami wszystkich zespołów
 * i zwraca NOWY stan (wejście nie jest modyfikowane).
 *
 * Kroki obliczeń (zgodnie ze specyfikacją, rozdz. 3):
 *   1. Atrakcyjność oferty:  S_i = (P_avg / P_i)^E · (1 + ln(1 + M_i/1000)) · (R_i / 50)
 *   2. Podział popytu:       D_total = D_base · Event_demand · (1 + 0.05 · N)
 *                            D_i = floor(D_total · S_i / ΣS)   (ΣS > 0, inaczej 0)
 *   3. Sprzedaż:             MaxCap_i = min(Prod_i, Employees_i · unitsPerEmployee, machineCapacity)
 *                            Sold_i = min(D_i, MaxCap_i);  Unsold_i = MaxCap_i − Sold_i
 *                            brak towaru (D_i > MaxCap_i) ⇒ reputacja −3
 *   4. Rachunek wyników:     Rev_i = Sold_i · P_i
 *                            Costs_i = MaxCap_i · UnitCost · Event_cost + Employees_i · Wage + M_i
 *                            EBIT_i = Rev_i − Costs_i;  Tax_i = EBIT_i > 0 ? EBIT_i · CIT : 0
 *   5. Aktualizacja stanu:   Interest_i = Cash_old < 0 ? |Cash_old| · 15% : 0
 *                            Cash_new = Cash_old + EBIT_i − Tax_i − Interest_i
 *                            Cash_new < −5000 ⇒ bankrut (zespół zablokowany)
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  // ---------------------------------------------------------------- helpers
  const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const toNum = (x, fallback = 0) => (Number.isFinite(Number(x)) ? Number(x) : fallback);
  const clone = (obj) => JSON.parse(JSON.stringify(obj));

  const isActive = (team) => !team.bankrupt;

  /** Opcje ustawiane w panelu nauczyciela (z wartościami domyślnymi dla starszych zapisów). */
  const DEFAULT_OPTIONS = { eventsMode: 'random', showCalculator: true, showFairShare: true };
  function gameOptions(config) {
    return { ...DEFAULT_OPTIONS, ...((config && config.options) || {}) };
  }

  /** Liczba pracowników po uwzględnieniu decyzji o zatrudnieniu. */
  function employeesAfterHire(team, hireDelta, rules) {
    return clamp(team.employees + Math.trunc(toNum(hireDelta)), rules.minEmployees, rules.maxEmployees);
  }

  /** Sprowadza decyzje zespołu do dozwolonych wartości (ochrona przed błędnym wejściem). */
  function sanitizeDecisions(team, decisions, config) {
    const rules = config.rules;
    const d = decisions || {};
    const hireDelta = clamp(Math.trunc(toNum(d.hireDelta)), rules.hireDeltaRange.min, rules.hireDeltaRange.max);
    return {
      unitPrice: round2(Math.max(0.01, toNum(d.unitPrice, 0.01))),
      productionVolume: Math.floor(clamp(toNum(d.productionVolume), 0, team.machineCapacity)),
      marketingBudget: round2(Math.max(0, toNum(d.marketingBudget))),
      hireDelta,
      submitted: Boolean(d.submitted),
    };
  }

  /** Całkowity popyt rynkowy w danej turze. */
  function totalDemand(config, activeTeamsCount) {
    const evt = config.activeMarketEvent || { demandMultiplier: 1 };
    return config.baseMarketDemand * evt.demandMultiplier * (1 + config.rules.demandPerTeamBonus * activeTeamsCount);
  }

  /** Krok 1: wskaźnik atrakcyjności oferty S_i. */
  function attractivenessScore(price, avgPrice, elasticity, marketing, reputation) {
    if (price <= 0 || avgPrice <= 0) return 0;
    const priceFactor = Math.pow(avgPrice / price, elasticity);
    const marketingFactor = 1 + Math.log(1 + Math.max(0, marketing) / 1000);
    const reputationFactor = Math.max(0, reputation) / 50;
    const s = priceFactor * marketingFactor * reputationFactor;
    return Number.isFinite(s) ? s : 0;
  }

  /**
   * Szacunkowy próg rentowności dla formularza decyzji (bez wiedzy o rywalach).
   * Koszt produkcji ponoszony jest od wszystkich wyprodukowanych sztuk, więc
   * minimalna sprzedaż do wyjścia na zero = (Q·v + koszty stałe) / cena.
   */
  function estimateBreakEven(team, decisions, config, activeTeamsCount) {
    const rules = config.rules;
    const evt = config.activeMarketEvent || { costMultiplier: 1, demandMultiplier: 1 };
    const d = sanitizeDecisions(team, decisions, config);
    const employees = employeesAfterHire(team, d.hireDelta, rules);
    const staffCapacity = employees * config.unitsPerEmployee;
    const effectiveProduction = Math.min(d.productionVolume, staffCapacity, team.machineCapacity);
    const variableCost = config.unitProductionCost * evt.costMultiplier;
    const fixedCosts = employees * config.fixedCostPerEmployee + d.marketingBudget;
    const productionCost = effectiveProduction * variableCost;
    const totalCosts = productionCost + fixedCosts;
    const breakEvenUnits = d.unitPrice > 0 ? Math.ceil(totalCosts / d.unitPrice) : Infinity;
    const maxProfit = effectiveProduction * d.unitPrice - totalCosts;
    const margin = d.unitPrice - variableCost;
    const activeCount = Math.max(1, activeTeamsCount || 1);
    return {
      employees,
      staffCapacity,
      effectiveProduction,
      productionCapped: d.productionVolume > effectiveProduction,
      variableCost: round2(variableCost),
      unitMargin: round2(margin),
      fixedCosts: round2(fixedCosts),
      totalCosts: round2(totalCosts),
      breakEvenUnits,
      breakEvenReachable: breakEvenUnits <= effectiveProduction,
      maxProfit: round2(maxProfit),
      fairShareDemand: Math.floor(totalDemand(config, activeCount) / activeCount),
    };
  }

  /** Czy wszystkie aktywne zespoły zatwierdziły decyzje? */
  function allSubmitted(state) {
    const active = state.teams.filter(isActive);
    return active.length > 0 && active.every((t) => t.currentDecisions && t.currentDecisions.submitted);
  }

  /** Ranking: najpierw aktywne, potem wg gotówki, przy remisie wg reputacji. */
  function ranking(state) {
    return state.teams
      .slice()
      .sort((a, b) => (a.bankrupt - b.bankrupt) || (b.cash - a.cash) || (b.reputation - a.reputation));
  }

  // ------------------------------------------------------------ processTurn
  /**
   * Główna funkcja tury. Zwraca nowy stan (wejście pozostaje nietknięte).
   * @param {object} state  GameState
   * @param {object} [deps] wstrzykiwane zależności (dla testów): { pickEventForTurn }
   */
  function processTurn(state, deps) {
    const randomEvent = (deps && deps.pickEventForTurn) || BizSim.Events.pickEventForTurn;
    const eventsOff = gameOptions(state.config).eventsMode === 'off';
    const pickEvent = (seed, turn) => (eventsOff ? randomEvent(seed, 1) : randomEvent(seed, turn));
    const next = clone(state);
    const cfg = next.config;
    const rules = cfg.rules;
    const event = cfg.activeMarketEvent || { id: 'EVT_STABLE', costMultiplier: 1, demandMultiplier: 1 };
    const turn = cfg.currentTurn;

    const active = next.teams.filter(isActive);
    const N = active.length;

    // Przygotowanie: zatwierdzone decyzje + zmiana zatrudnienia
    const work = active.map((team) => {
      const d = sanitizeDecisions(team, team.currentDecisions, cfg);
      const employees = employeesAfterHire(team, d.hireDelta, rules);
      return { team, d, employees };
    });

    // Krok 1 — atrakcyjność
    const avgPrice = N > 0 ? work.reduce((s, w) => s + w.d.unitPrice, 0) / N : 0;
    work.forEach((w) => {
      w.score = attractivenessScore(w.d.unitPrice, avgPrice, cfg.priceElasticity, w.d.marketingBudget, w.team.reputation);
    });
    const sumScores = work.reduce((s, w) => s + w.score, 0);

    // Krok 2 — podział popytu (ochrona przed dzieleniem przez zero)
    const dTotal = totalDemand(cfg, N);
    work.forEach((w) => {
      const share = sumScores > 0 ? w.score / sumScores : 0;
      w.demand = Math.floor(dTotal * share);
    });

    // Kroki 3–5 dla każdego zespołu
    let totalSold = 0;
    work.forEach((w) => {
      const { team, d, employees } = w;
      const maxCap = Math.max(0, Math.min(d.productionVolume, employees * cfg.unitsPerEmployee, team.machineCapacity));
      const sold = Math.min(w.demand, maxCap);
      const unsold = maxCap - sold;
      const stockout = w.demand > maxCap;

      const revenue = round2(sold * d.unitPrice);
      const productionCost = round2(maxCap * cfg.unitProductionCost * event.costMultiplier);
      const laborCost = round2(employees * cfg.fixedCostPerEmployee);
      const costs = round2(productionCost + laborCost + d.marketingBudget);
      const ebit = round2(revenue - costs);
      const tax = ebit > 0 ? round2(ebit * cfg.taxRateCIT) : 0;
      const interest = team.cash < 0 ? round2(-team.cash * rules.overdraftInterestRate) : 0;
      const netProfit = round2(ebit - tax - interest);
      const cashBefore = team.cash;
      const cashAfter = round2(cashBefore + netProfit);

      const reputationBefore = team.reputation;
      const repDelta = stockout ? -rules.stockoutReputationPenalty : rules.servedReputationBonus;
      const reputationAfter = round2(clamp(reputationBefore + repDelta, 0, 100));

      const bankrupt = cashAfter < -rules.overdraftLimit;

      totalSold += sold;
      w.result = {
        turn,
        eventId: event.id,
        decisions: { ...d, submitted: true },
        employees,
        score: round2(w.score),
        demand: w.demand,
        maxCap,
        sold,
        unsold,
        stockout,
        revenue,
        productionCost,
        laborCost,
        marketingCost: d.marketingBudget,
        costs,
        ebit,
        tax,
        interest,
        netProfit,
        cashBefore,
        cash: cashAfter,
        reputationBefore,
        reputation: reputationAfter,
        bankrupt,
      };

      team.employees = employees;
      team.cash = cashAfter;
      team.reputation = reputationAfter;
      team.bankrupt = bankrupt;
    });

    work.forEach((w) => {
      w.result.marketShare = totalSold > 0 ? round2((w.result.sold / totalSold) * 100) : 0;
      w.team.history.push(w.result);
    });

    next.marketHistory = next.marketHistory || [];
    next.marketHistory.push({
      turn,
      event: { ...event },
      activeTeams: N,
      avgPrice: round2(avgPrice),
      demandTotal: Math.floor(dTotal),
      totalSold,
    });

    // Reset decyzji (kurtyna prywatności) i przygotowanie kolejnej tury
    next.teams.forEach((team) => {
      team.currentDecisions = { ...next.defaultDecisions, submitted: false };
    });

    const anyActive = next.teams.some(isActive);
    if (turn >= cfg.maxTurns || !anyActive) {
      next.finished = true;
      cfg.activeMarketEvent = null;
    } else {
      cfg.currentTurn = turn + 1;
      cfg.activeMarketEvent = pickEvent(cfg.seed, cfg.currentTurn);
    }
    next.phase = 'LEADERBOARD';
    return next;
  }

  BizSim.Engine = {
    processTurn,
    gameOptions,
    DEFAULT_OPTIONS,
    sanitizeDecisions,
    attractivenessScore,
    estimateBreakEven,
    totalDemand,
    allSubmitted,
    ranking,
    isActive,
    employeesAfterHire,
    round2,
    clamp,
  };
})(typeof window !== 'undefined' ? window : globalThis);
