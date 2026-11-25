/**
 * BizSim Hot-Seat — Widok: KURTYNA PRYWATNOŚCI
 * -------------------------------------------
 * Pełnoekranowa zasłona przed formularzem decyzji — reszta klasy widzi
 * tylko nazwę wywołanego zespołu, nie jego dane.
 *
 * ctx.actions — revealForm(), backToLobby()
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate } = BizSim.Dom;
  const { t } = BizSim.I18n;
  const Icons = BizSim.Icons;

  function render(container, ctx) {
    const team = ctx.game.teams.find((tm) => tm.id === ctx.ui.teamId);
    const index = ctx.game.teams.indexOf(team);
    mount(
      container,
      html`
        <div class="curtain" style="--team-color:${BizSim.Charts.teamColor(index)}">
          <section class="folder" aria-label="${t('curtain.title')}">
            <span class="stamp stamp--danger stamp--lg folder__stamp">${t('stamps.confidential')}</span>
            <p class="folder__call">${t('curtain.call')}</p>
            <h1 class="folder__team">${team.name}</h1>
            <p class="folder__others">${t('curtain.othersLook')}</p>
            <div class="folder__actions">
              <button class="btn btn--ghost" data-action="back">${Icons.arrowLeft}${t('curtain.back')}</button>
              <button class="btn btn--primary btn--lg" data-action="reveal" autofocus>${Icons.eye}${t('curtain.reveal')}</button>
            </div>
          </section>
        </div>
      `
    );
    delegate(container, 'click', {
      back: () => ctx.actions.backToLobby(),
      reveal: () => ctx.actions.revealForm(),
    });
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Curtain = { render };
})(typeof window !== 'undefined' ? window : globalThis);
