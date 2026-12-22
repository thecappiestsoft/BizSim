/**
 * BizSim Hot-Seat — Kontroler UI i maszyna stanów
 * -----------------------------------------------
 * Stany widoku (ui.view):
 *
 *   SETUP ──startGame──▶ DECISION_PHASE ──endQuarter──▶ SIMULATION_TICK ──▶ LEADERBOARD
 *                          ▲   sub: lobby ⇄ curtain ⇄ form                     │ sub: report / final
 *                          └──────────────────────── nextQuarter ◀────────────┘
 *
 *   TEACHER — panel nauczyciela, otwierany z nagłówka z lobby/raportu;
 *             po zamknięciu wraca do zapamiętanego widoku (ui.returnTo).
 *
 * Kontroler trzyma stan gry (GameState), deleguje obliczenia do Engine,
 * zapis do Storage, a rysowanie do modułów w js/ui/views/*.
 * Widoki nie modyfikują stanu bezpośrednio — wywołują akcje z `actions`.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { Engine, Factory, Storage, Preferences, Presets, I18n, Header, Views, Modal, Toast } = BizSim;
  const { t } = I18n;

  const SIMULATION_DELAY_MS = 1800;

  const VIEW = {
    SETUP: 'SETUP',
    DECISION_PHASE: 'DECISION_PHASE',
    SIMULATION_TICK: 'SIMULATION_TICK',
    LEADERBOARD: 'LEADERBOARD',
    TEACHER: 'TEACHER',
  };

  /** Ile stanów wstecz pamiętamy do „Cofnij ostatni kwartał” (tylko w pamięci sesji). */
  const UNDO_LIMIT = 5;

  // ------------------------------------------------------------------ stan
  const app = {
    game: null,
    ui: { view: VIEW.SETUP, sub: null, teamId: null, simulatedTurn: null, justStamped: null, returnTo: null },
    setup: null,
    teacher: null, // { draft } — szkic panelu nauczyciela
    undoStack: [],
    autosave: null,
    theme: 'light',
    busy: false,
    el: { header: null, main: null },
  };

  // ---------------------------------------------------- szkic konfiguracji
  function presetTeamNames(presetId) {
    const names = t(`presets.${presetId}.teamNames`);
    return Array.isArray(names) ? names : [];
  }

  function freshSetup() {
    const presetId = 'bakery';
    return {
      className: '',
      presetId,
      teamCount: 4,
      maxTurns: Presets.GAME_RULES.defaultMaxTurns,
      teamNames: presetTeamNames(presetId).slice(),
      touched: [],
    };
  }

  /** Nazwy zespołów, których nauczyciel nie edytował, podążają za scenariuszem i językiem. */
  function refreshUntouchedNames() {
    const defaults = presetTeamNames(app.setup.presetId);
    app.setup.teamNames = defaults.map((name, i) => (app.setup.touched[i] ? app.setup.teamNames[i] : name));
  }

  // -------------------------------------------------------------- rendering
  function viewModule() {
    const { view, sub } = app.ui;
    if (view === VIEW.SETUP) return Views.Setup;
    if (view === VIEW.SIMULATION_TICK) return Views.Simulation;
    if (view === VIEW.TEACHER) return Views.Teacher;
    if (view === VIEW.LEADERBOARD) return sub === 'final' ? Views.Final : Views.Report;
    if (sub === 'curtain') return Views.Curtain;
    if (sub === 'form') return Views.Decision;
    return Views.Lobby;
  }

  function render(opts) {
    document.title = `${t('app.title')} — ${t('app.tagline')}`;
    document.body.setAttribute('data-view', `${app.ui.view}${app.ui.sub ? ':' + app.ui.sub : ''}`);
    renderHeader();

    // Każdy render tworzy świeży kontener — stare nasłuchiwacze zdarzeń znikają razem z nim.
    const container = document.createElement('div');
    container.className = 'view';
    app.el.main.replaceChildren(container);
    viewModule().render(container, {
      game: app.game,
      ui: app.ui,
      setup: app.setup,
      autosave: app.autosave,
      teacher: app.teacher ? { ...app.teacher, canUndo: app.undoStack.length > 0 } : null,
      actions,
    });
    BizSim.Room.afterRender(container);
    if (!opts || !opts.keepScroll) root.scrollTo(0, 0);
    I18n.applyToDom(document);
  }

  /** Panel nauczyciela jest dostępny tylko na „publicznych” ekranach (nie w teczce zespołu). */
  function teacherAvailable() {
    const { view, sub } = app.ui;
    if (!app.game) return false;
    if (view === VIEW.DECISION_PHASE) return sub === 'lobby';
    return view === VIEW.LEADERBOARD;
  }

  function renderHeader() {
    Header.render(app.el.header, {
      game: app.game,
      theme: app.theme,
      lang: I18n.getLang(),
      showTeacher: teacherAvailable(),
      actions,
    });
  }

  function go(view, sub, extra) {
    app.ui = { ...app.ui, view, sub: sub || null, justStamped: null, ...(extra || {}) };
    render();
  }

  // ------------------------------------------------- panel nauczyciela
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const pinHash = (pin) => BizSim.sha256(`bizsim-pin:${pin}`);

  function buildTeacherDraft(tab) {
    const g = app.game;
    const c = g.config;
    const opts = Engine.gameOptions(c);
    return {
      tab: tab || 'market',
      market: {
        demandPerTeam: Math.round(c.baseMarketDemand / g.teams.length),
        priceElasticity: c.priceElasticity,
        unitProductionCost: c.unitProductionCost,
        fixedCostPerEmployee: c.fixedCostPerEmployee,
        unitsPerEmployee: c.unitsPerEmployee,
        taxPct: Engine.round2(c.taxRateCIT * 100),
        overdraftLimit: c.rules.overdraftLimit,
        overdraftPct: Engine.round2(c.rules.overdraftInterestRate * 100),
        stockoutPenalty: c.rules.stockoutReputationPenalty,
        servedBonus: c.rules.servedReputationBonus,
      },
      teams: g.teams.map((tm) => ({
        id: tm.id,
        name: tm.name,
        cash: tm.cash,
        reputation: tm.reputation,
        employees: tm.employees,
        machineCapacity: tm.machineCapacity,
        bankrupt: tm.bankrupt,
        wasBankrupt: tm.bankrupt,
      })),
      eventId: c.activeMarketEvent ? c.activeMarketEvent.id : 'EVT_STABLE',
      eventsMode: opts.eventsMode,
      game: {
        maxTurns: c.maxTurns,
        showCalculator: opts.showCalculator,
        showFairShare: opts.showFairShare,
        pin: '',
        pinSet: Boolean(c.teacherPinHash),
        clearPin: false,
      },
    };
  }

  /** Przenosi zatwierdzony szkic do stanu gry (z ograniczeniem zakresów). */
  function applyTeacherDraft(d) {
    const g = app.game;
    const c = g.config;
    const n = (v, min, max, fallback) => {
      const x = Number(v);
      return v !== '' && Number.isFinite(x) ? Engine.clamp(x, min, max) : fallback;
    };
    const m = d.market;
    c.baseMarketDemand = n(m.demandPerTeam, 0, 1e7, c.baseMarketDemand / g.teams.length) * g.teams.length;
    c.priceElasticity = n(m.priceElasticity, 0.5, 3, c.priceElasticity);
    c.unitProductionCost = Engine.round2(n(m.unitProductionCost, 0, 1e6, c.unitProductionCost));
    c.fixedCostPerEmployee = Engine.round2(n(m.fixedCostPerEmployee, 0, 1e7, c.fixedCostPerEmployee));
    c.unitsPerEmployee = Math.round(n(m.unitsPerEmployee, 1, 1e6, c.unitsPerEmployee));
    c.taxRateCIT = n(m.taxPct, 0, 50, c.taxRateCIT * 100) / 100;
    c.rules.overdraftLimit = n(m.overdraftLimit, 0, 1e7, c.rules.overdraftLimit);
    c.rules.overdraftInterestRate = n(m.overdraftPct, 0, 100, c.rules.overdraftInterestRate * 100) / 100;
    c.rules.stockoutReputationPenalty = n(m.stockoutPenalty, 0, 20, c.rules.stockoutReputationPenalty);
    c.rules.servedReputationBonus = n(m.servedBonus, 0, 20, c.rules.servedReputationBonus);

    d.teams.forEach((dt) => {
      const tm = g.teams.find((x) => x.id === dt.id);
      if (!tm) return;
      tm.name = String(dt.name || '').trim() || tm.name;
      tm.cash = Engine.round2(n(dt.cash, -1e9, 1e9, tm.cash));
      tm.reputation = n(dt.reputation, 0, 100, tm.reputation);
      tm.employees = Math.round(n(dt.employees, c.rules.minEmployees, c.rules.maxEmployees, tm.employees));
      tm.machineCapacity = Math.round(n(dt.machineCapacity, 0, 1e7, tm.machineCapacity));
      // Ratunek z bankructwa: zespół wraca do gry od bieżącego kwartału
      if (tm.bankrupt && !dt.bankrupt) {
        tm.bankrupt = false;
        tm.currentDecisions = { ...g.defaultDecisions, submitted: false };
      }
    });

    if (!g.finished) {
      const evt = BizSim.Events.getEventById(d.eventId);
      if (evt) c.activeMarketEvent = { id: evt.id, costMultiplier: evt.costMultiplier, demandMultiplier: evt.demandMultiplier };
    }
    c.maxTurns = Math.round(n(d.game.maxTurns, c.currentTurn, 20, c.maxTurns));
    c.options = {
      ...Engine.gameOptions(c),
      eventsMode: d.eventsMode === 'off' ? 'off' : 'random',
      showCalculator: Boolean(d.game.showCalculator),
      showFairShare: Boolean(d.game.showFairShare),
    };
    if (d.game.clearPin) delete c.teacherPinHash;
    else if (String(d.game.pin || '').trim()) c.teacherPinHash = pinHash(String(d.game.pin).trim());

    // Wydłużenie gry po jej zakończeniu wznawia rozgrywkę
    if (g.finished && c.maxTurns > g.marketHistory.length) {
      g.finished = false;
      c.currentTurn = g.marketHistory.length + 1;
      c.activeMarketEvent = BizSim.Events.pickEventForTurn(c.seed, c.currentTurn);
    }
  }

  function setPath(obj, path, value) {
    const parts = path.split('.');
    const last = parts.pop();
    const target = parts.reduce((o, k) => o[k], obj);
    target[last] = value;
  }

  function leaveTeacher() {
    const back = app.ui.returnTo || { view: VIEW.DECISION_PHASE, sub: 'lobby' };
    app.teacher = null;
    go(back.view, back.sub, { returnTo: null });
  }


  function persist() {
    if (!app.game) return;
    if (!Storage.autosave(app.game)) Toast.show(t('storage.autosaveFail'), 'error');
  }

  function viewForLoadedGame(game) {
    if (game.phase === VIEW.LEADERBOARD && game.marketHistory.length) {
      return [VIEW.LEADERBOARD, game.finished ? 'final' : 'report'];
    }
    return [VIEW.DECISION_PHASE, 'lobby'];
  }

  function enterGame(game) {
    app.game = game;
    app.autosave = null;
    const [view, sub] = viewForLoadedGame(game);
    go(view, sub, { teamId: null });
  }

  // ------------------------------------------------------------------ akcje
  const actions = {
    // --- SETUP
    updateSetup(patch, opts) {
      const rules = Presets.GAME_RULES;
      Object.assign(app.setup, patch);
      app.setup.teamCount = Engine.clamp(app.setup.teamCount, rules.minTeams, rules.maxTeams);
      if ('presetId' in patch) refreshUntouchedNames();
      if (!opts || !opts.silent) render({ keepScroll: true });
    },

    renameSetupTeam(index, value) {
      app.setup.teamNames[index] = value;
      app.setup.touched[index] = true;
    },

    startGame() {
      const s = app.setup;
      const names = s.teamNames
        .slice(0, s.teamCount)
        .map((n, i) => (String(n || '').trim() || t('setup.teamPlaceholder', { n: i + 1 })));
      const game = Factory.createInitialState({
        className: s.className || t(`presets.${s.presetId}.name`),
        presetId: s.presetId,
        teamNames: names,
        maxTurns: s.maxTurns,
      });
      app.game = game;
      app.autosave = null;
      persist();
      go(VIEW.DECISION_PHASE, 'lobby');
    },

    resumeAutosave() {
      const saved = Storage.loadAutosave();
      if (saved) enterGame(saved);
    },

    discardAutosave() {
      Storage.clearAutosave();
      app.autosave = null;
      render({ keepScroll: true });
    },

    // --- DECISION_PHASE
    openCurtain(teamId) {
      go(VIEW.DECISION_PHASE, 'curtain', { teamId });
    },

    revealForm() {
      go(VIEW.DECISION_PHASE, 'form');
    },

    backToLobby() {
      go(VIEW.DECISION_PHASE, 'lobby', { teamId: null });
    },

    submitDecisions(teamId, decisions) {
      const team = app.game.teams.find((tm) => tm.id === teamId);
      if (!team || team.bankrupt) return;
      team.currentDecisions = { ...Engine.sanitizeDecisions(team, decisions, app.game.config), submitted: true };
      persist();
      go(VIEW.DECISION_PHASE, 'lobby', { teamId: null, justStamped: team.id });
      Toast.show(t('decision.saved', { name: team.name }), 'success');
    },

    endQuarter() {
      if (app.busy || !Engine.allSubmitted(app.game)) return;
      app.busy = true;
      const turn = app.game.config.currentTurn;
      app.game.phase = VIEW.SIMULATION_TICK;
      app.undoStack = app.undoStack.concat([clone({ ...app.game, phase: VIEW.DECISION_PHASE })]).slice(-UNDO_LIMIT);
      const next = Engine.processTurn(app.game);
      go(VIEW.SIMULATION_TICK, null, { simulatedTurn: turn });
      setTimeout(() => {
        app.game = next;
        app.busy = false;
        persist();
        go(VIEW.LEADERBOARD, 'report');
      }, SIMULATION_DELAY_MS);
    },

    // --- LEADERBOARD
    nextQuarter() {
      app.game.phase = VIEW.DECISION_PHASE;
      persist();
      go(VIEW.DECISION_PHASE, 'lobby');
    },

    showFinal() {
      go(VIEW.LEADERBOARD, 'final');
    },

    backToReport() {
      go(VIEW.LEADERBOARD, 'report');
    },

    // --- pliki i gra
    async save() {
      if (!app.game) return;
      const res = await Storage.exportToFile(app.game);
      if (res.ok) Toast.show(t('storage.saved', { file: res.fileName }), 'success');
    },

    async load() {
      if (app.game && !app.game.finished) {
        const ok = await Modal.confirm({ title: t('modal.importTitle'), body: t('modal.importBody') });
        if (!ok) return;
      }
      const text = await Storage.pickFileText();
      if (text === null) return;
      try {
        const game = Storage.parseAndValidate(text);
        enterGame(game);
        persist();
        Toast.show(t('storage.loaded', { name: game.meta.className }), 'success');
      } catch (err) {
        const key = err && err.i18nKey ? err.i18nKey : 'storage.errJson';
        await Modal.alert({ title: t('modal.errorTitle'), body: t(key), variant: 'danger' });
      }
    },

    async newGame() {
      if (app.game && !app.game.finished) {
        const ok = await Modal.confirm({ title: t('modal.newGameTitle'), body: t('modal.newGameBody'), variant: 'danger' });
        if (!ok) return;
      }
      app.game = null;
      app.autosave = null;
      app.undoStack = [];
      app.setup = freshSetup();
      go(VIEW.SETUP, null, { teamId: null });
    },

    // --- panel nauczyciela
    async openTeacher() {
      if (!teacherAvailable()) return;
      const hash = app.game.config.teacherPinHash;
      if (hash) {
        let error = null;
        for (;;) {
          const pin = await Modal.prompt({ title: t('teacher.pinPrompt'), inputType: 'password', error });
          if (pin === null) return;
          if (pinHash(pin.trim()) === hash) break;
          error = t('teacher.pinWrong');
        }
      }
      app.teacher = { draft: buildTeacherDraft() };
      go(VIEW.TEACHER, null, { returnTo: { view: app.ui.view, sub: app.ui.sub } });
    },

    teacherTab(tab) {
      app.teacher.draft.tab = tab;
      render({ keepScroll: true });
    },

    updateTeacher(path, value, opts) {
      setPath(app.teacher.draft, path, value);
      if (opts && opts.rerender) render({ keepScroll: true });
    },

    adjustCash(index, delta) {
      const tm = app.teacher.draft.teams[index];
      tm.cash = Engine.round2(Number(tm.cash) + delta);
      render({ keepScroll: true });
    },

    saveTeacher() {
      const wasFinished = app.game.finished;
      applyTeacherDraft(app.teacher.draft);
      persist();
      Toast.show(t('teacher.saved'), 'success');
      // Gra wydłużona po zakończeniu → przejście do raportu z przyciskiem „kolejny kwartał”
      if (wasFinished && !app.game.finished) {
        app.teacher = null;
        go(VIEW.LEADERBOARD, 'report', { returnTo: null });
        return;
      }
      leaveTeacher();
    },

    closeTeacher() {
      leaveTeacher();
    },

    resetSubmissions() {
      app.game.teams.forEach((tm) => {
        if (!tm.bankrupt) tm.currentDecisions = { ...app.game.defaultDecisions, submitted: false };
      });
      persist();
      Toast.show(t('teacher.game.resetDone'), 'success');
      leaveTeacher();
    },

    async undoQuarter() {
      if (!app.undoStack.length) return;
      const ok = await Modal.confirm({ title: t('teacher.game.undo'), body: t('teacher.game.undoConfirm'), variant: 'danger' });
      if (!ok) return;
      app.game = app.undoStack[app.undoStack.length - 1];
      app.undoStack = app.undoStack.slice(0, -1);
      app.teacher = null;
      persist();
      Toast.show(t('teacher.game.undoDone', { n: app.game.config.currentTurn }), 'success');
      go(VIEW.DECISION_PHASE, 'lobby', { returnTo: null });
    },

    // --- preferencje

    toggleTheme() {
      app.theme = app.theme === 'dark' ? 'light' : 'dark';
      Preferences.applyTheme(app.theme);
      renderHeader();
    },

    setLang(lang) {
      if (lang === I18n.getLang()) return;
      I18n.setLang(lang);
      Preferences.setLang(lang);
      if (app.setup) refreshUntouchedNames();
      render({ keepScroll: true });
    },
  };

  // ------------------------------------------------------------------- init
  function init() {
    app.el.header = document.getElementById('app-header');
    app.el.main = document.getElementById('app-main');
    app.theme = Preferences.getTheme();
    Preferences.applyTheme(app.theme);
    I18n.setLang(Preferences.getLang());

    app.setup = freshSetup();
    app.autosave = Storage.loadAutosave();

    // Ochrona przed przypadkowym F5 / zamknięciem karty
    root.addEventListener('beforeunload', (e) => {
      if (app.game && !app.game.finished) {
        e.preventDefault();
        e.returnValue = t('storage.unloadWarning');
        return e.returnValue;
      }
      return undefined;
    });

    BizSim.Room.boot(app);
    render();
  }

  /** Decyzje z urządzenia zespołu: bez zmiany ekranu, jeśli ktoś właśnie wypełnia formularz przy komputerze. */
  function submitRemote(teamId, decisions) {
    const team = app.game && !app.busy && app.game.phase === VIEW.DECISION_PHASE && app.game.teams.find((tm) => tm.id === teamId);
    if (!team || team.bankrupt) return false;
    team.currentDecisions = { ...Engine.sanitizeDecisions(team, decisions, app.game.config), submitted: true };
    persist();
    if (app.ui.view === VIEW.DECISION_PHASE && app.ui.sub === 'lobby') {
      app.ui.justStamped = team.id;
      render({ keepScroll: true });
    } else BizSim.Room.publish();
    return true;
  }

  BizSim.App = { init, VIEW, _state: app, actions, submitRemote, refresh: () => render({ keepScroll: true }) };
})(typeof window !== 'undefined' ? window : globalThis);
