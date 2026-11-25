/**
 * BizSim Hot-Seat — Widok: LOBBY TURY (widok ogólny, wyświetlany na tablicy)
 * -------------------------------------------------------------------------
 * Tabela zespołów ze statusem [OCZEKUJE] / [GOTOWY] / [BANKRUT].
 * Nie pokazuje żadnych decyzji zespołów.
 *
 * ctx.actions — openCurtain(teamId), endQuarter()
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate } = BizSim.Dom;
  const { t } = BizSim.I18n;
  const { Engine, Charts, EventCard } = BizSim;
  const Icons = BizSim.Icons;

  /** Status jako pieczątka. Zespół, który przed chwilą zatwierdził, dostaje animację odbicia. */
  function statusStamp(team, justStamped) {
    if (team.bankrupt) return html`<span class="stamp stamp--danger">${t('lobby.bankrupt')}</span>`;
    if (team.currentDecisions.submitted) {
      const pressed = team.id === justStamped ? 'stamp--pressed' : '';
      return html`<span class="stamp stamp--success ${pressed}">${t('lobby.ready')}</span>`;
    }
    return html`<span class="stamp stamp--muted">${t('lobby.waiting')}</span>`;
  }

  function actionButton(team) {
    if (team.bankrupt) return html`<span class="text-muted">—</span>`;
    if (team.currentDecisions.submitted) {
      return html`<button class="btn btn--ghost btn--sm" data-action="open" data-team="${team.id}">${t('lobby.edit')}</button>`;
    }
    return html`
      <button class="btn btn--primary" data-action="open" data-team="${team.id}">
        ${Icons.lock}${t('lobby.enter', { name: team.name })}
      </button>
    `;
  }

  function render(container, ctx) {
    const game = ctx.game;
    const active = game.teams.filter(Engine.isActive);
    const done = active.filter((tm) => tm.currentDecisions.submitted).length;
    const canEnd = Engine.allSubmitted(game);
    const progress = active.length ? Math.round((done / active.length) * 100) : 0;

    mount(
      container,
      html`
        <div class="lobby">
          <div class="lobby__top">
            <header class="view-header">
              <h1 class="view-title">${t('lobby.title', { n: game.config.currentTurn })}</h1>
              <p class="view-intro">${t('lobby.intro')}</p>
            </header>
            ${EventCard.render(game.config.activeMarketEvent)}
          </div>

          <div class="card">
            <table class="table table--lobby">
              <thead>
                <tr>
                  <th class="col-num">#</th>
                  <th>${t('lobby.team')}</th>
                  <th class="col-status">${t('lobby.status')}</th>
                  <th class="col-action">${t('lobby.action')}</th>
                </tr>
              </thead>
              <tbody>
                ${game.teams.map(
                  (team, i) => html`
                    <tr class="${team.bankrupt ? 'is-bankrupt' : ''} ${team.currentDecisions.submitted ? 'is-ready' : ''}">
                      <td class="col-num"><span class="team-dot" style="--team-color:${Charts.teamColor(i)}">${i + 1}</span></td>
                      <td class="team-name">${team.name}</td>
                      <td class="col-status">${statusStamp(team, ctx.ui.justStamped)}</td>
                      <td class="col-action">${actionButton(team)}</td>
                    </tr>
                  `
                )}
              </tbody>
            </table>
          </div>

          <div class="lobby__footer">
            <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
              <div class="progress__bar" style="width:${progress}%"></div>
              <span class="progress__label">${t('lobby.progress', { done, total: active.length })}</span>
            </div>
            <div class="lobby__end">
              <button class="btn btn--accent btn--lg" data-action="endQuarter" ${canEnd ? '' : 'disabled'}>
                ${Icons.check}${t('lobby.endQuarter')}
              </button>
              ${canEnd ? '' : html`<p class="hint">${t('lobby.endQuarterHint')}</p>`}
            </div>
          </div>
        </div>
      `
    );

    delegate(container, 'click', {
      open: (e, btn) => ctx.actions.openCurtain(btn.getAttribute('data-team')),
      endQuarter: () => canEnd && ctx.actions.endQuarter(),
    });
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Lobby = { render };
})(typeof window !== 'undefined' ? window : globalThis);
