/**
 * BizSim Hot-Seat — Widok: PANEL NAUCZYCIELA
 * -----------------------------------------
 * Cztery zakładki: Rynek / Zespoły / Zdarzenia / Gra.
 * Edytowany jest SZKIC (ctx.teacher.draft) — do stanu gry trafia dopiero
 * po kliknięciu „Zapisz zmiany” (actions.saveTeacher). Wyjątkiem są
 * operacje natychmiastowe w zakładce „Gra” (cofnięcie kwartału itp.).
 *
 * Pola formularza mają atrybut data-path="sekcja.klucz" i data-type
 * (number | text | bool), więc dodanie nowego ustawienia to jeden wiersz
 * w odpowiedniej funkcji poniżej + obsługa w app.js → applyTeacherDraft().
 *
 * ctx.actions — teacherTab, updateTeacher, adjustCash, saveTeacher,
 *               closeTeacher, undoQuarter, resetSubmissions
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate } = BizSim.Dom;
  const { t, money, num } = BizSim.I18n;
  const { Charts, Events } = BizSim;
  const Icons = BizSim.Icons;

  const TABS = [
    { id: 'market', icon: 'sliders' },
    { id: 'teams', icon: 'users' },
    { id: 'events', icon: 'zap' },
    { id: 'game', icon: 'cap' },
  ];

  const CASH_STEPS = [-1000, -500, 500, 1000];

  // ------------------------------------------------------------ pola
  function numberField(path, value, label, help, attrs) {
    const a = attrs || {};
    return html`
      <label class="field">
        <span class="field__label">${label}</span>
        <input class="input input--num" type="number" data-path="${path}" data-type="number"
          value="${value}" min="${a.min}" max="${a.max}" step="${a.step || 'any'}" />
        ${help ? html`<span class="field__help">${help}</span>` : ''}
      </label>
    `;
  }

  function checkField(path, checked, label, help) {
    return html`
      <label class="check">
        <input type="checkbox" data-path="${path}" data-type="bool" ${checked ? 'checked' : ''} />
        <span class="check__text"><strong>${label}</strong>${help ? html`<span>${help}</span>` : ''}</span>
      </label>
    `;
  }

  // --------------------------------------------------------- zakładki
  function marketTab(d) {
    const m = d.market;
    return html`
      <p class="teacher__lead">${t('teacher.market.lead')}</p>
      <div class="teacher__grid">
        ${numberField('market.demandPerTeam', m.demandPerTeam, t('teacher.market.demandPerTeam'), t('teacher.market.demandPerTeamHelp'), { min: 0, step: 50 })}
        ${numberField('market.priceElasticity', m.priceElasticity, t('teacher.market.elasticity'), t('teacher.market.elasticityHelp'), { min: 0.5, max: 3, step: 0.05 })}
        ${numberField('market.unitProductionCost', m.unitProductionCost, t('teacher.market.unitCost'), null, { min: 0, step: 0.1 })}
        ${numberField('market.fixedCostPerEmployee', m.fixedCostPerEmployee, t('teacher.market.wage'), null, { min: 0, step: 100 })}
        ${numberField('market.unitsPerEmployee', m.unitsPerEmployee, t('teacher.market.unitsPerEmployee'), null, { min: 1, step: 10 })}
        ${numberField('market.taxPct', m.taxPct, t('teacher.market.cit'), null, { min: 0, max: 50, step: 1 })}
        ${numberField('market.overdraftLimit', m.overdraftLimit, t('teacher.market.overdraft'), t('teacher.market.overdraftHelp'), { min: 0, step: 500 })}
        ${numberField('market.overdraftPct', m.overdraftPct, t('teacher.market.overdraftRate'), null, { min: 0, max: 100, step: 1 })}
        ${numberField('market.stockoutPenalty', m.stockoutPenalty, t('teacher.market.stockoutPenalty'), null, { min: 0, max: 20, step: 1 })}
        ${numberField('market.servedBonus', m.servedBonus, t('teacher.market.servedBonus'), null, { min: 0, max: 20, step: 1 })}
      </div>
    `;
  }

  function teamsTab(d) {
    return html`
      <p class="teacher__lead">${t('teacher.teams.lead')}</p>
      <div class="teacher__teams">
        ${d.teams.map(
          (tm, i) => html`
            <article class="team-sheet ${tm.bankrupt ? 'is-bankrupt' : ''}" style="--team-color:${Charts.teamColor(i)}">
              <header class="team-sheet__head">
                <span class="team-dot">${i + 1}</span>
                <input class="input team-sheet__name" type="text" maxlength="40" value="${tm.name}"
                  data-path="teams.${i}.name" data-type="text" aria-label="${t('teacher.teams.name')}" />
              </header>

              <div class="team-sheet__cash">
                <span class="field__label">${t('teacher.teams.cash')}</span>
                <output class="team-sheet__cash-value ${tm.cash < 0 ? 'is-bad' : ''}">${money(tm.cash)}</output>
                <div class="team-sheet__adjust" role="group" aria-label="${t('teacher.teams.adjust')}">
                  ${CASH_STEPS.map(
                    (step) => html`
                      <button type="button" class="btn btn--ghost btn--sm ${step > 0 ? 'is-good' : 'is-bad'}"
                        data-action="cash" data-index="${i}" data-step="${step}">
                        ${step > 0 ? '+' : '−'}${num(Math.abs(step))}
                      </button>
                    `
                  )}
                </div>
              </div>

              <div class="team-sheet__fields">
                ${numberField(`teams.${i}.reputation`, tm.reputation, t('teacher.teams.reputation'), null, { min: 0, max: 100, step: 1 })}
                ${numberField(`teams.${i}.employees`, tm.employees, t('teacher.teams.employees'), null, { min: 1, max: 12, step: 1 })}
                ${numberField(`teams.${i}.machineCapacity`, tm.machineCapacity, t('teacher.teams.machines'), null, { min: 0, step: 100 })}
              </div>

              ${tm.bankrupt || tm.wasBankrupt
                ? checkField(`teams.${i}.bankrupt`, tm.bankrupt, t('teacher.teams.bankrupt'), t('teacher.teams.bankruptHelp'))
                : ''}
            </article>
          `
        )}
      </div>
    `;
  }

  function eventsTab(d) {
    return html`
      <p class="teacher__lead">${t('teacher.events.lead')}</p>
      <div class="teacher__grid teacher__grid--wide">
        <fieldset class="field">
          <legend class="field__label">${t('teacher.events.current')}</legend>
          <div class="event-picker">
            ${Events.EVENT_CATALOG.map(
              (evt) => html`
                <label class="event-option ${d.eventId === evt.id ? 'is-selected' : ''}">
                  <input type="radio" name="eventId" value="${evt.id}" data-path="eventId" data-type="text"
                    ${d.eventId === evt.id ? 'checked' : ''} />
                  <span class="event-option__title">${t(`events.${evt.id}.title`)}</span>
                  <span class="event-option__desc">${t(`events.${evt.id}.desc`)}</span>
                </label>
              `
            )}
          </div>
        </fieldset>

        <fieldset class="field">
          <legend class="field__label">${t('teacher.events.mode')}</legend>
          <label class="check">
            <input type="radio" name="eventsMode" value="random" data-path="eventsMode" data-type="text"
              ${d.eventsMode === 'random' ? 'checked' : ''} />
            <span class="check__text"><strong>${t('teacher.events.random')}</strong><span>${t('teacher.events.randomHelp')}</span></span>
          </label>
          <label class="check">
            <input type="radio" name="eventsMode" value="off" data-path="eventsMode" data-type="text"
              ${d.eventsMode === 'off' ? 'checked' : ''} />
            <span class="check__text"><strong>${t('teacher.events.off')}</strong><span>${t('teacher.events.offHelp')}</span></span>
          </label>
        </fieldset>
      </div>
    `;
  }

  function gameTab(d, ctx) {
    const g = d.game;
    return html`
      <div class="teacher__grid">
        ${numberField('game.maxTurns', g.maxTurns, t('teacher.game.maxTurns'),
          t('teacher.game.maxTurnsHelp', { n: ctx.game.config.currentTurn }), { min: ctx.game.config.currentTurn, max: 20, step: 1 })}

        <label class="field">
          <span class="field__label">${t('teacher.game.pin')}</span>
          <input class="input" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"
            data-path="game.pin" data-type="text" value="${g.pin}"
            placeholder="${g.pinSet ? '••••' : ''}" />
          <span class="field__help">${g.pinSet ? t('teacher.game.pinSetHelp') : t('teacher.game.pinHelp')}</span>
          ${g.pinSet ? checkField('game.clearPin', g.clearPin, t('teacher.game.clearPin')) : ''}
        </label>
      </div>

      <fieldset class="field teacher__block">
        <legend class="field__label">${t('teacher.game.helpers')}</legend>
        ${checkField('game.showCalculator', g.showCalculator, t('teacher.game.showCalculator'), t('teacher.game.showCalculatorHelp'))}
        ${checkField('game.showFairShare', g.showFairShare, t('teacher.game.showFairShare'), t('teacher.game.showFairShareHelp'))}
      </fieldset>

      <fieldset class="field teacher__block">
        <legend class="field__label">${t('teacher.game.now')}</legend>
        <p class="field__help">${t('teacher.game.nowHelp')}</p>
        <div class="teacher__now">
          <button type="button" class="btn btn--ghost" data-action="resetSubmissions"
            ${ctx.ui.returnTo && ctx.ui.returnTo.view === 'DECISION_PHASE' ? '' : 'disabled'}>
            ${Icons.undo}${t('teacher.game.resetSubmissions')}
          </button>
          <button type="button" class="btn btn--ghost" data-action="undoQuarter" ${ctx.teacher.canUndo ? '' : 'disabled'}>
            ${Icons.undo}${t('teacher.game.undo')}
          </button>
        </div>
        <p class="field__help">${t('teacher.game.undoHelp')}</p>
      </fieldset>
    `;
  }

  // ------------------------------------------------------------ render
  function render(container, ctx) {
    const d = ctx.teacher.draft;
    const body = { market: marketTab, teams: teamsTab, events: eventsTab, game: gameTab }[d.tab](d, ctx);

    mount(
      container,
      html`
        <div class="teacher">
          <header class="view-header view-header--row">
            <div>
              <h1 class="view-title">${t('teacher.title')}</h1>
              <p class="view-intro">${t('teacher.intro')}</p>
            </div>
            <span class="stamp stamp--primary">${t('stamps.teacher')}</span>
          </header>

          <nav class="tabs" role="tablist" aria-label="${t('teacher.title')}">
            ${TABS.map(
              (tab) => html`
                <button type="button" role="tab" class="tabs__tab" data-action="tab" data-tab="${tab.id}"
                  aria-selected="${d.tab === tab.id}">
                  ${Icons[tab.icon]}${t(`teacher.tabs.${tab.id}`)}
                </button>
              `
            )}
          </nav>

          <form class="card teacher__panel" data-form="teacher" novalidate>
            ${body}
          </form>

          <div class="form-actions teacher__actions">
            <button type="button" class="btn btn--ghost" data-action="close">${t('teacher.cancel')}</button>
            <button type="button" class="btn btn--primary btn--lg" data-action="saveTeacher">${Icons.check}${t('teacher.save')}</button>
          </div>
        </div>
      `
    );

    const a = ctx.actions;
    delegate(container, 'click', {
      tab: (e, btn) => a.teacherTab(btn.getAttribute('data-tab')),
      cash: (e, btn) => a.adjustCash(Number(btn.getAttribute('data-index')), Number(btn.getAttribute('data-step'))),
      saveTeacher: () => a.saveTeacher(),
      close: () => a.closeTeacher(),
      undoQuarter: () => a.undoQuarter(),
      resetSubmissions: () => a.resetSubmissions(),
    });

    const onField = (e) => {
      const el = e.target;
      const path = el.getAttribute('data-path');
      if (!path) return;
      const type = el.getAttribute('data-type');
      let value = el.value;
      if (type === 'number') value = el.value === '' ? '' : Number(el.value);
      if (type === 'bool') value = el.checked;
      if (el.type === 'radio' && !el.checked) return;
      // Radio-przyciski zmieniają wygląd zaznaczenia → pełny render; reszta po cichu
      a.updateTeacher(path, value, { rerender: el.type === 'radio' });
    };
    container.addEventListener('input', onField);
    container.addEventListener('change', (e) => {
      if (e.target.type === 'checkbox' || e.target.type === 'radio') onField(e);
    });
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Teacher = { render };
})(typeof window !== 'undefined' ? window : globalThis);
