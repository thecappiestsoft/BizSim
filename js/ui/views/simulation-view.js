/**
 * BizSim Hot-Seat — Widok: SIMULATION_TICK
 * Krótka animacja „liczenia” kwartału. Same obliczenia są natychmiastowe
 * (Engine.processTurn); animacja buduje napięcie przed raportem.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount } = BizSim.Dom;
  const { t } = BizSim.I18n;

  function render(container, ctx) {
    const steps = t('simulation.steps');
    mount(
      container,
      html`
        <div class="simulation" role="status">
          <h1 class="view-title">${t('simulation.title', { n: ctx.ui.simulatedTurn })}</h1>
          <div class="simulation__tape">
            <ol class="simulation__steps">
              ${steps.map((s, i) => html`<li style="--i:${i}"><span>${s}</span></li>`)}
            </ol>
          </div>
        </div>
      `
    );
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Simulation = { render };
})(typeof window !== 'undefined' ? window : globalThis);
