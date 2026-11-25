/**
 * BizSim Hot-Seat — Widok: WPROWADZANIE DECYZJI (widok prywatny zespołu)
 * ---------------------------------------------------------------------
 * Suwaki: cena, produkcja, marketing, zatrudnienie + kalkulator progu
 * rentowności przeliczany na żywo (Engine.estimateBreakEven).
 *
 * Formularz ZAWSZE startuje z wartości domyślnych scenariusza — po
 * „Zatwierdź i ukryj” DOM jest czyszczony, a kolejny zespół nie zobaczy
 * decyzji poprzedników.
 *
 * ctx.actions — submitDecisions(teamId, decisions), backToLobby()
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate, $, $$ } = BizSim.Dom;
  const { t, money, num, pct } = BizSim.I18n;
  const { Engine, Presets, EventCard, Charts } = BizSim;
  const Icons = BizSim.Icons;

  /** Definicje suwaków (zakresy zależą od scenariusza i zespołu). */
  function sliderDefs(game, team) {
    const preset = Presets.getPreset(game.meta.presetId);
    const rules = game.config.rules;
    const unit = t(`presets.${preset.id}.unit`);
    return [
      {
        key: 'unitPrice', label: t('decision.price'), suffix: t('decision.perUnit', { unit }),
        ...preset.ranges.unitPrice, digits: preset.ranges.unitPrice.step < 1 ? 2 : 0, fmt: (v) => money(v, { digits: 2 }),
      },
      {
        key: 'productionVolume', label: t('decision.production'), suffix: unit,
        min: 0, max: team.machineCapacity, step: team.machineCapacity >= 2000 ? 50 : 10, digits: 0, fmt: (v) => num(v),
      },
      {
        key: 'marketingBudget', label: t('decision.marketing'), suffix: 'PLN',
        ...preset.ranges.marketingBudget, digits: 0, fmt: (v) => money(v),
      },
      {
        key: 'hireDelta', label: t('decision.hiring'), suffix: '',
        min: rules.hireDeltaRange.min, max: rules.hireDeltaRange.max, step: 1, digits: 0,
        fmt: (v) => (v > 0 ? `+${v}` : String(v)),
      },
    ];
  }

  function sliderRow(def, value) {
    return html`
      <div class="slider-row" data-slider="${def.key}">
        <div class="slider-row__head">
          <label class="slider-row__label" for="rng-${def.key}">${def.label}</label>
          <output class="slider-row__value" data-out="${def.key}">${def.fmt(value)}</output>
        </div>
        <div class="slider-row__controls">
          <div class="slider-row__track">
            <input id="rng-${def.key}" class="range" type="range" min="${def.min}" max="${def.max}" step="${def.step}"
              value="${value}" data-key="${def.key}" />
            <div class="slider-row__scale"><span>${def.fmt(def.min)}</span><span>${def.fmt(def.max)}</span></div>
          </div>
          <div class="number-input">
            <input class="input input--num" type="number" min="${def.min}" max="${def.max}" step="${def.step}"
              value="${value}" data-key="${def.key}" aria-label="${def.label}" />
            ${def.suffix ? html`<span class="number-input__suffix">${def.suffix}</span>` : ''}
          </div>
        </div>
        ${def.key === 'hireDelta' ? html`<p class="hint" data-hire-hint></p>` : ''}
      </div>
    `;
  }

  function stat(label, value, extraClass) {
    return html`<div class="stat ${extraClass || ''}"><span class="stat__label">${label}</span><span class="stat__value">${value}</span></div>`;
  }

  function calcPanel(est, options) {
    const row = (label, value, cls) =>
      html`<div class="calc__row ${cls || ''}"><dt>${label}</dt><dd>${value}</dd></div>`;
    return html`
      ${est.productionCapped ? html`<p class="calc__warn">${Icons.alert}${t('decision.productionCapped')}</p>` : ''}
      <dl class="calc__list">
        ${row(t('decision.effProduction'), num(est.effectiveProduction))}
        ${row(t('decision.variableCost'), money(est.variableCost, { digits: 2 }))}
        ${row(t('decision.unitMargin'), money(est.unitMargin, { digits: 2 }), est.unitMargin <= 0 ? 'is-bad' : '')}
        ${row(t('decision.fixedCosts'), money(est.fixedCosts))}
        ${row(t('decision.totalCosts'), money(est.totalCosts))}
        ${row(
          t('decision.breakEven'),
          est.breakEvenReachable ? num(est.breakEvenUnits) : t('decision.breakEvenUnreachable'),
          est.breakEvenReachable ? 'is-strong' : 'is-bad'
        )}
        ${row(t('decision.maxProfit'), money(est.maxProfit), est.maxProfit >= 0 ? 'is-good is-strong' : 'is-bad is-strong')}
        ${options.showFairShare ? row(t('decision.fairShare'), num(est.fairShareDemand)) : ''}
      </dl>
    `;
  }

  function lastQuarter(team) {
    const last = team.history[team.history.length - 1];
    if (!last) return '';
    return html`
      <section class="card card--sub">
        <h3 class="card__title">${t('decision.lastQuarter')} (${t('report.quarterShort', { n: last.turn })})</h3>
        <div class="stats stats--2">
          ${stat(t('decision.lastDemand'), num(last.demand))}
          ${stat(t('decision.lastSold'), num(last.sold))}
          ${stat(t('decision.lastNet'), money(last.netProfit), last.netProfit >= 0 ? 'is-good' : 'is-bad')}
          ${stat(t('decision.lastShare'), pct(last.marketShare))}
        </div>
      </section>
    `;
  }

  function render(container, ctx) {
    const game = ctx.game;
    const team = game.teams.find((tm) => tm.id === ctx.ui.teamId);
    const index = game.teams.indexOf(team);
    const defs = sliderDefs(game, team);
    const draft = { ...game.defaultDecisions, submitted: false };
    const activeCount = game.teams.filter(Engine.isActive).length;
    const options = Engine.gameOptions(game.config);

    mount(
      container,
      html`
        <div class="decision" style="--team-color:${Charts.teamColor(index)}">
          <header class="decision__header">
            <div class="decision__who">
              <div class="decision__meta">
                <span class="stamp stamp--danger">${t('stamps.confidential')}</span>
                <span class="eyebrow">${t('decision.quarter', { n: game.config.currentTurn })}</span>
              </div>
              <h1 class="decision__team"><span class="team-dot">${index + 1}</span>${team.name}</h1>
            </div>
            ${EventCard.render(game.config.activeMarketEvent, { compact: true })}
          </header>

          <div class="decision__grid">
            <form class="card decision__form" data-form="decision" novalidate>
              <h2 class="card__title">${t('decision.title')}</h2>
              ${defs.map((d) => sliderRow(d, draft[d.key]))}
              <div class="form-actions">
                <button type="button" class="btn btn--ghost" data-action="cancel">${t('decision.cancel')}</button>
                <button type="submit" class="btn btn--primary btn--lg">${Icons.eyeOff}${t('decision.submit')}</button>
              </div>
            </form>

            <aside class="decision__side">
              <section class="card card--sub">
                <div class="stats stats--2">
                  ${stat(t('decision.cash'), money(team.cash), team.cash < 0 ? 'is-bad' : '')}
                  ${stat(t('decision.reputation'), num(team.reputation, 0) + ' / 100')}
                  ${stat(t('decision.employees'), num(team.employees))}
                  ${stat(t('decision.capacity'), t('decision.capacityValue', {
                    staff: num(team.employees * game.config.unitsPerEmployee),
                    machine: num(team.machineCapacity),
                  }))}
                </div>
              </section>

              ${options.showCalculator
                ? html`
                    <section class="card calc">
                      <h2 class="card__title">${t('decision.calcTitle')}</h2>
                      <p class="hint">${t('decision.calcNote')}</p>
                      <div data-calc></div>
                    </section>
                  `
                : html`<section class="card card--sub calc--hidden">${t('decision.calcOff')}</section>`}

              ${lastQuarter(team)}
            </aside>
          </div>
        </div>
      `
    );

    const calcEl = $('[data-calc]', container);
    const hireHint = $('[data-hire-hint]', container);

    function refresh() {
      const est = Engine.estimateBreakEven(team, draft, game.config, activeCount);
      if (calcEl) mount(calcEl, calcPanel(est, options));
      hireHint.textContent = t('decision.hiringHint', { now: team.employees, after: est.employees });
      defs.forEach((d) => {
        $(`[data-out="${d.key}"]`, container).textContent = d.fmt(draft[d.key]);
      });
    }

    container.addEventListener('input', (e) => {
      const key = e.target.getAttribute('data-key');
      if (!key) return;
      const def = defs.find((d) => d.key === key);
      let value = Number(e.target.value);
      if (!Number.isFinite(value)) return;
      value = Engine.clamp(value, def.min, def.max);
      draft[key] = def.digits ? Engine.round2(value) : Math.round(value);
      // synchronizacja suwak ↔ pole liczbowe
      $$(`[data-key="${key}"]`, container).forEach((el) => {
        if (el !== e.target) el.value = draft[key];
      });
      refresh();
    });
    // Po opuszczeniu pola liczbowego pokaż wartość po korekcie zakresu
    container.addEventListener('change', (e) => {
      const key = e.target.getAttribute('data-key');
      if (key) e.target.value = draft[key];
    });

    delegate(container, 'click', { cancel: () => ctx.actions.backToLobby() });

    $('[data-form="decision"]', container).addEventListener('submit', (e) => {
      e.preventDefault();
      const decisions = { ...draft, submitted: true };
      // Czyszczenie formularza w DOM przed powrotem do lobby
      e.target.reset();
      ctx.actions.submitDecisions(team.id, decisions);
    });

    refresh();
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Decision = { render };
})(typeof window !== 'undefined' ? window : globalThis);
