/**
 * BizSim Hot-Seat — Widok: SETUP (konfiguracja nowej gry)
 * ------------------------------------------------------
 * ctx.setup   — szkic formularza trzymany w kontrolerze (przetrwa zmianę języka)
 * ctx.autosave — znaleziony autozapis lub null
 * ctx.actions — updateSetup(patch), startGame(), load(), resumeAutosave(), discardAutosave()
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate, $ } = BizSim.Dom;
  const { t, money } = BizSim.I18n;
  const { Presets } = BizSim;
  const Icons = BizSim.Icons;

  function autosaveBanner(autosave) {
    if (!autosave) return '';
    return html`
      <div class="banner banner--info">
        <div class="banner__text">
          <strong>${t('setup.autosaveFound')}</strong>
          <span>${t('setup.autosaveInfo', {
            name: autosave.meta.className || '—',
            turn: autosave.config.currentTurn,
            max: autosave.config.maxTurns,
          })}</span>
        </div>
        <div class="banner__actions">
          <button class="btn btn--ghost btn--sm" data-action="discardAutosave">${t('setup.discard')}</button>
          <button class="btn btn--primary btn--sm" data-action="resumeAutosave">${Icons.arrowRight}${t('setup.resume')}</button>
        </div>
      </div>
    `;
  }

  function scenarioCard(preset, selectedId) {
    const checked = preset.id === selectedId;
    return html`
      <label class="scenario ${checked ? 'is-selected' : ''}">
        <input type="radio" name="preset" value="${preset.id}" ${checked ? 'checked' : ''} data-action="preset" />
        <span class="scenario__icon" aria-hidden="true">${preset.icon}</span>
        ${checked ? html`<span class="stamp stamp--primary scenario__stamp">${t('stamps.selected')}</span>` : ''}
        <span class="scenario__name">${t(`presets.${preset.id}.name`)}</span>
        <span class="scenario__desc">${t(`presets.${preset.id}.desc`)}</span>
        <span class="scenario__meta">
          <span>${t('setup.startCapital')}: <strong>${money(preset.team.cash)}</strong></span>
          <span>${t('setup.staff')}: <strong>${preset.team.employees}</strong></span>
        </span>
      </label>
    `;
  }

  function render(container, ctx) {
    const s = ctx.setup;
    const rules = Presets.GAME_RULES;
    const turnOptions = [4, 6, 8, 10, 12];

    mount(
      container,
      html`
        <div class="setup">
          ${autosaveBanner(ctx.autosave)}

          <header class="view-header">
            <h1 class="view-title">${t('setup.title')}</h1>
            <p class="view-intro">${t('setup.intro')}</p>
          </header>

          <form class="card setup__form" data-form="setup" novalidate>
            <div class="field">
              <label class="field__label" for="className">${t('setup.className')}</label>
              <input
                id="className"
                class="input"
                type="text"
                maxlength="80"
                value="${s.className}"
                placeholder="${t('setup.classNamePlaceholder')}"
                data-field="className"
              />
            </div>

            <fieldset class="field">
              <legend class="field__label">${t('setup.scenario')}</legend>
              <div class="scenario-grid">${Presets.list().map((p) => scenarioCard(p, s.presetId))}</div>
            </fieldset>

            <div class="setup__row">
              <div class="field">
                <span class="field__label">${t('setup.teams')}</span>
                <div class="stepper">
                  <button type="button" class="stepper__btn" data-action="teamsDec" aria-label="${t('setup.decrease')}"
                    ${s.teamCount <= rules.minTeams ? 'disabled' : ''}>${Icons.minus}</button>
                  <output class="stepper__value">${s.teamCount}</output>
                  <button type="button" class="stepper__btn" data-action="teamsInc" aria-label="${t('setup.increase')}"
                    ${s.teamCount >= rules.maxTeams ? 'disabled' : ''}>${Icons.plus}</button>
                </div>
              </div>

              <div class="field">
                <label class="field__label" for="maxTurns">${t('setup.turns')}</label>
                <select id="maxTurns" class="input" data-field="maxTurns">
                  ${turnOptions.map(
                    (n) => html`<option value="${n}" ${n === s.maxTurns ? 'selected' : ''}>${t('setup.turnsOption', { n })}</option>`
                  )}
                </select>
              </div>
            </div>

            <fieldset class="field">
              <legend class="field__label">${t('setup.teamNames')}</legend>
              <div class="team-names">
                ${s.teamNames.slice(0, s.teamCount).map(
                  (name, i) => html`
                    <div class="team-names__item">
                      <span class="team-dot" style="--team-color:${BizSim.Charts.teamColor(i)}">${i + 1}</span>
                      <input class="input" type="text" maxlength="40" value="${name}"
                        placeholder="${t('setup.teamPlaceholder', { n: i + 1 })}"
                        data-field="teamName" data-index="${i}" />
                    </div>
                  `
                )}
              </div>
            </fieldset>

            <div class="form-actions">
              <button type="button" class="btn btn--ghost" data-action="load">${Icons.open}${t('setup.load')}</button>
              <button type="submit" class="btn btn--primary btn--lg">${t('setup.start')}${Icons.arrowRight}</button>
            </div>
          </form>
        </div>
      `
    );

    const a = ctx.actions;
    delegate(container, 'click', {
      teamsDec: () => a.updateSetup({ teamCount: s.teamCount - 1 }),
      teamsInc: () => a.updateSetup({ teamCount: s.teamCount + 1 }),
      load: () => a.load(),
      resumeAutosave: () => a.resumeAutosave(),
      discardAutosave: () => a.discardAutosave(),
    });
    delegate(container, 'change', {
      preset: (e) => a.updateSetup({ presetId: e.target.value }),
    });

    // Pola tekstowe aktualizują szkic bez ponownego renderowania (zachowują fokus)
    container.addEventListener('input', (e) => {
      const field = e.target.getAttribute('data-field');
      if (field === 'className') a.updateSetup({ className: e.target.value }, { silent: true });
      if (field === 'maxTurns') a.updateSetup({ maxTurns: Number(e.target.value) }, { silent: true });
      if (field === 'teamName') {
        a.renameSetupTeam(Number(e.target.getAttribute('data-index')), e.target.value);
      }
    });
    $('[data-form="setup"]', container).addEventListener('submit', (e) => {
      e.preventDefault();
      a.startGame();
    });
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Setup = { render };
})(typeof window !== 'undefined' ? window : globalThis);
