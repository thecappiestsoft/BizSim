/**
 * BizSim Hot-Seat — Karta zdarzenia rynkowego
 *   EventCard.render(event, { label, compact })  → SafeHtml
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html } = BizSim.Dom;
  const { t, multiplier } = BizSim.I18n;
  const Icons = BizSim.Icons;

  function effectClass(value, higherIsGood) {
    if (value === 1) return 'chip--neutral';
    return (value > 1) === higherIsGood ? 'chip--good' : 'chip--bad';
  }

  function render(event, opts) {
    if (!event) return '';
    const o = opts || {};
    const isStable = event.costMultiplier === 1 && event.demandMultiplier === 1;
    return html`
      <section class="event-card ${o.compact ? 'event-card--compact' : ''} ${isStable ? 'event-card--stable' : ''}">
        <div class="event-card__icon" aria-hidden="true">${isStable ? Icons.flag : Icons.zap}</div>
        <div class="event-card__body">
          <p class="event-card__label">${o.label || t('events.label')}</p>
          <h3 class="event-card__title">${t(`events.${event.id}.title`)}</h3>
          ${o.compact ? '' : html`<p class="event-card__desc">${t(`events.${event.id}.desc`)}</p>`}
          <div class="event-card__chips">
            <span class="chip ${effectClass(event.demandMultiplier, true)}">
              ${t('events.demand')}: <strong>${multiplier(event.demandMultiplier)}</strong>
            </span>
            <span class="chip ${effectClass(event.costMultiplier, false)}">
              ${t('events.cost')}: <strong>${multiplier(event.costMultiplier)}</strong>
            </span>
          </div>
        </div>
      </section>
    `;
  }

  BizSim.EventCard = { render };
})(typeof window !== 'undefined' ? window : globalThis);
