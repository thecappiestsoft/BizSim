/**
 * BizSim Hot-Seat — Widok: RANKING KOŃCOWY
 * ---------------------------------------
 * Podium (top 3), pełna tabela rankingu (Engine.ranking) i wykres gotówki.
 *
 * ctx.actions — newGame(), save(), backToReport()
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate } = BizSim.Dom;
  const { t, money, num } = BizSim.I18n;
  const { Engine, Charts } = BizSim;
  const Report = BizSim.Views.Report;
  const Icons = BizSim.Icons;

  const totalProfit = (team) => team.history.reduce((s, h) => s + h.netProfit, 0);

  function render(container, ctx) {
    const game = ctx.game;
    const ranked = Engine.ranking(game).map((team) => ({
      team,
      index: game.teams.indexOf(team),
      profit: Engine.round2(totalProfit(team)),
    }));
    const podium = ranked.slice(0, 3);
    // kolejność wizualna podium: 2 – 1 – 3
    const podiumOrder = [podium[1], podium[0], podium[2]].filter(Boolean);
    const cash = Report.cashSeries(game);

    mount(
      container,
      html`
        <div class="final">
          <header class="view-header view-header--center">
            <h1 class="view-title view-title--xl">${t('final.title')}</h1>
            <p class="view-intro">${t('final.subtitle', { className: game.meta.className || '—', turns: game.marketHistory.length })}</p>
          </header>

          <div class="podium">
            ${podiumOrder.map((p) => {
              const place = ranked.indexOf(p) + 1;
              return html`
                <div class="podium__place podium__place--${place}" style="--team-color:${Charts.teamColor(p.index)}">
                  <span class="podium__name">${p.team.name}</span>
                  <span class="podium__cash">${money(p.team.cash)}</span>
                  <div class="podium__block"><span class="podium__rank">${place}</span></div>
                </div>
              `;
            })}
          </div>

          <section class="card">
            <div class="table-wrap">
              <table class="table table--final">
                <thead>
                  <tr>
                    <th class="col-num">${t('final.rank')}</th>
                    <th>${t('report.colTeam')}</th>
                    <th class="num">${t('final.cash')}</th>
                    <th class="num">${t('final.totalProfit')}</th>
                    <th class="num">${t('final.reputation')}</th>
                    <th>${t('final.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  ${ranked.map(
                    (p, i) => html`
                      <tr class="${p.team.bankrupt ? 'is-bankrupt' : ''}">
                        <td class="col-num"><strong>${i + 1}.</strong></td>
                        <td>
                          <span class="team-cell">
                            <span class="legend__swatch" style="background:${Charts.teamColor(p.index)}"></span>${p.team.name}
                          </span>
                        </td>
                        <td class="num strong ${p.team.cash < 0 ? 'is-bad' : ''}">${money(p.team.cash)}</td>
                        <td class="num ${p.profit < 0 ? 'is-bad' : 'is-good'}">${money(p.profit)}</td>
                        <td class="num">${num(p.team.reputation)}</td>
                        <td>
                          ${p.team.bankrupt
                            ? html`<span class="stamp stamp--danger">${t('final.bankrupt')}</span>`
                            : html`<span class="stamp stamp--success">${t('final.active')}</span>`}
                        </td>
                      </tr>
                    `
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section class="card chart-card">
            <h2 class="card__title">${t('report.cashChart')}</h2>
            ${Charts.line({ xLabels: cash.xLabels, series: cash.series, format: Report.compactMoney })}
            ${Report.legend(cash.series)}
          </section>

          <div class="form-actions form-actions--center">
            <button class="btn btn--ghost" data-action="back">${Icons.arrowLeft}${t('final.backToReport')}</button>
            <button class="btn btn--ghost" data-action="save">${Icons.save}${t('final.export')}</button>
            <button class="btn btn--primary btn--lg" data-action="newGame">${Icons.plus}${t('final.newGame')}</button>
          </div>
        </div>
      `
    );

    delegate(container, 'click', {
      back: () => ctx.actions.backToReport(),
      save: () => ctx.actions.save(),
      newGame: () => ctx.actions.newGame(),
    });
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Final = { render };
})(typeof window !== 'undefined' ? window : globalThis);
