/**
 * BizSim Hot-Seat — Widok: RAPORT KWARTALNY (LEADERBOARD)
 * ------------------------------------------------------
 * Wykres słupkowy zysku netto, kołowy udziału w rynku, liniowy gotówki,
 * tabela wyników oraz zapowiedź zdarzenia na kolejny kwartał.
 *
 * ctx.actions — nextQuarter(), showFinal()
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate } = BizSim.Dom;
  const { t, money, num, pct } = BizSim.I18n;
  const { Charts, EventCard } = BizSim;
  const Icons = BizSim.Icons;

  /** Skrócony zapis kwot na osiach wykresów (np. 12 tys. / 12k). */
  function compactMoney(v) {
    return new Intl.NumberFormat(BizSim.I18n.locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(v);
  }

  /** Wyniki zespołów dla wskazanej tury (z indeksem koloru). */
  function resultsForTurn(game, turn) {
    return game.teams
      .map((team, index) => ({ team, index, r: team.history.find((h) => h.turn === turn) }))
      .filter((x) => x.r);
  }

  /** Dane wykresu gotówki: Start, Q1, Q2, ... */
  function cashSeries(game) {
    const turns = game.marketHistory.map((m) => m.turn);
    const xLabels = [t('report.start')].concat(turns.map((n) => t('report.quarterShort', { n })));
    const series = game.teams.map((team, index) => {
      const start = team.history.length ? team.history[0].cashBefore : team.cash;
      const values = [start].concat(turns.map((n) => {
        const h = team.history.find((x) => x.turn === n);
        return h ? h.cash : null;
      }));
      return { label: team.name, color: Charts.teamColor(index), values };
    });
    return { xLabels, series };
  }

  function legend(items) {
    return html`
      <ul class="legend">
        ${items.map(
          (i) => html`<li class="legend__item"><span class="legend__swatch" style="background:${i.color}"></span>${i.label}${
            i.extra ? html`<span class="legend__extra">${i.extra}</span>` : ''
          }</li>`
        )}
      </ul>
    `;
  }

  function kpi(label, value) {
    return html`<div class="kpi"><span class="kpi__label">${label}</span><span class="kpi__value">${value}</span></div>`;
  }

  function resultsTable(rows) {
    const cls = (v) => (v < 0 ? 'is-bad' : v > 0 ? 'is-good' : '');
    return html`
      <div class="table-wrap">
        <table class="table table--report">
          <thead>
            <tr>
              <th>${t('report.colTeam')}</th>
              <th class="num">${t('report.colPrice')}</th>
              <th class="num">${t('report.colDemand')}</th>
              <th class="num">${t('report.colSold')}</th>
              <th class="num">${t('report.colUnsold')}</th>
              <th class="num">${t('report.colRevenue')}</th>
              <th class="num">${t('report.colCosts')}</th>
              <th class="num">${t('report.colEbit')}</th>
              <th class="num">${t('report.colTax')}</th>
              <th class="num">${t('report.colInterest')}</th>
              <th class="num">${t('report.colNet')}</th>
              <th class="num">${t('report.colCash')}</th>
              <th class="num">${t('report.colRep')}</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              ({ team, index, r }) => html`
                <tr class="${r.bankrupt ? 'is-bankrupt' : ''}">
                  <td>
                    <span class="team-cell">
                      <span class="legend__swatch" style="background:${Charts.teamColor(index)}"></span>
                      <span>${team.name}</span>
                      ${r.stockout ? html`<span class="flag flag--warn" title="${t('report.stockout')}">${Icons.alert}</span>` : ''}
                    </span>
                    ${r.bankrupt ? html`<div class="table-note is-bad">${t('report.wentBankrupt')}</div>` : ''}
                  </td>
                  <td class="num">${money(r.decisions.unitPrice, { digits: 2 })}</td>
                  <td class="num">${num(r.demand)}</td>
                  <td class="num">${num(r.sold)}</td>
                  <td class="num">${num(r.unsold)}</td>
                  <td class="num">${money(r.revenue)}</td>
                  <td class="num">${money(r.costs)}</td>
                  <td class="num ${cls(r.ebit)}">${money(r.ebit)}</td>
                  <td class="num">${money(r.tax)}</td>
                  <td class="num">${money(r.interest)}</td>
                  <td class="num strong ${cls(r.netProfit)}">${money(r.netProfit)}</td>
                  <td class="num strong ${cls(r.cash)}">${money(r.cash)}</td>
                  <td class="num">${num(r.reputation)}${
                    r.reputation !== r.reputationBefore
                      ? html` <small class="${r.reputation > r.reputationBefore ? 'is-good' : 'is-bad'}">(${r.reputation > r.reputationBefore ? '+' : ''}${num(r.reputation - r.reputationBefore)})</small>`
                      : ''
                  }</td>
                </tr>
              `
            )}
          </tbody>
        </table>
      </div>
      <p class="hint">${Icons.alert} ${t('report.stockout')}</p>
    `;
  }

  function render(container, ctx) {
    const game = ctx.game;
    const market = game.marketHistory[game.marketHistory.length - 1];
    const rows = resultsForTurn(game, market.turn);
    const barItems = rows.map(({ team, index, r }) => ({ label: team.name, value: r.netProfit, color: Charts.teamColor(index) }));
    const pieItems = rows.map(({ team, index, r }) => ({ label: team.name, value: r.sold, color: Charts.teamColor(index), extra: pct(r.marketShare) }));
    const cash = cashSeries(game);

    mount(
      container,
      html`
        <div class="report">
          <header class="view-header view-header--row">
            <div>
              <h1 class="view-title">${t('report.title', { n: market.turn })}</h1>
            </div>
            ${EventCard.render(market.event, { compact: true })}
          </header>

          <div class="kpis">
            ${kpi(t('report.totalDemand'), num(market.demandTotal))}
            ${kpi(t('report.totalSold'), num(market.totalSold))}
            ${kpi(t('report.avgPrice'), money(market.avgPrice, { digits: 2 }))}
            ${kpi(t('report.activeTeams'), num(market.activeTeams))}
          </div>

          <div class="charts-row">
            <section class="card chart-card chart-card--wide">
              <h2 class="card__title">${t('report.netProfitChart')}</h2>
              ${Charts.bar({ items: barItems, format: compactMoney })}
            </section>
            <section class="card chart-card">
              <h2 class="card__title">${t('report.shareChart')}</h2>
              <div class="pie-wrap">
                ${Charts.pie({ items: pieItems, format: (v) => pct(v), centerLabel: market.totalSold > 0 ? num(market.totalSold) : t('report.noSales') })}
                ${legend(pieItems)}
              </div>
            </section>
          </div>

          <section class="card chart-card">
            <h2 class="card__title">${t('report.cashChart')}</h2>
            ${Charts.line({ xLabels: cash.xLabels, series: cash.series, format: compactMoney })}
            ${legend(cash.series)}
          </section>

          <section class="card">
            <h2 class="card__title">${t('report.table')}</h2>
            ${resultsTable(rows)}
          </section>

          <div class="report__footer">
            ${game.finished
              ? html`<span></span>`
              : EventCard.render(game.config.activeMarketEvent, { label: t('events.nextLabel') })}
            <button class="btn btn--accent btn--lg" data-action="${game.finished ? 'final' : 'next'}">
              ${game.finished ? html`${Icons.trophy}${t('report.final')}` : html`${t('report.next', { n: game.config.currentTurn })}${Icons.arrowRight}`}
            </button>
          </div>
        </div>
      `
    );

    delegate(container, 'click', {
      next: () => ctx.actions.nextQuarter(),
      final: () => ctx.actions.showFinal(),
    });
  }

  BizSim.Views = BizSim.Views || {};
  BizSim.Views.Report = { render, cashSeries, compactMoney, legend };
})(typeof window !== 'undefined' ? window : globalThis);
