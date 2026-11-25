/**
 * BizSim Hot-Seat — Nagłówek aplikacji
 * ------------------------------------
 * Logo, wskaźnik kwartału, przyciski zapisu/odczytu/nowej gry,
 * przełącznik języka PL|EN oraz przełącznik motywu (tylko ikony).
 *
 * ctx = { game, theme, lang, showTeacher, actions: { save, load, newGame, openTeacher, toggleTheme, setLang } }
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const { html, mount, delegate } = BizSim.Dom;
  const { t } = BizSim.I18n;
  const Icons = BizSim.Icons;

  let unbind = null;

  function statusPill(game) {
    if (!game) return '';
    const label = game.finished
      ? t('app.finished')
      : t('app.quarterOf', { n: game.config.currentTurn, max: game.config.maxTurns });
    return html`
      <div class="header__status">
        ${game.meta.className
          ? html`<span class="header__topic">${t('app.topic')}</span><span class="header__class">${game.meta.className}</span>`
          : ''}
        <span class="highlight">${label}</span>
      </div>
    `;
  }

  function render(el, ctx) {
    const { game, theme, lang } = ctx;
    const isDark = theme === 'dark';
    mount(
      el,
      html`
        <div class="header__inner">
          <div class="brand">
            <span class="brand__mark" aria-hidden="true">${Icons.chart}</span>
            <span class="brand__text">
              <strong class="brand__name">${t('app.title')}</strong>
              <span class="brand__tagline">${t('app.tagline')}</span>
            </span>
          </div>

          ${statusPill(game)}

          <nav class="toolbar" aria-label="toolbar">
            ${game
              ? html`
                  <button class="btn btn--ghost btn--sm" data-action="save" title="${t('toolbar.saveTitle')}">
                    ${Icons.save}<span class="btn__label">${t('toolbar.save')}</span>
                  </button>
                `
              : ''}
            <button class="btn btn--ghost btn--sm" data-action="load" title="${t('toolbar.loadTitle')}">
              ${Icons.open}<span class="btn__label">${t('toolbar.load')}</span>
            </button>
            ${game
              ? html`
                  <button class="btn btn--ghost btn--sm" data-action="newGame" title="${t('toolbar.newGameTitle')}">
                    ${Icons.plus}<span class="btn__label">${t('toolbar.newGame')}</span>
                  </button>
                `
              : ''}

            ${ctx.showTeacher
              ? html`
                  <button class="btn btn--ghost btn--sm" data-action="teacher" title="${t('toolbar.teacherTitle')}">
                    ${Icons.cap}<span class="btn__label">${t('toolbar.teacher')}</span>
                  </button>
                `
              : ''}
            <span class="toolbar__sep" aria-hidden="true"></span>

            <div class="lang-switch" role="group" aria-label="${t('toolbar.language')}">
              <button class="lang-switch__btn" data-action="setLang" data-lang="pl" aria-pressed="${lang === 'pl'}">PL</button>
              <span class="lang-switch__sep" aria-hidden="true">|</span>
              <button class="lang-switch__btn" data-action="setLang" data-lang="en" aria-pressed="${lang === 'en'}">EN</button>
            </div>

            <button
              class="theme-toggle"
              data-action="toggleTheme"
              aria-label="${isDark ? t('toolbar.themeToLight') : t('toolbar.themeToDark')}"
              title="${isDark ? t('toolbar.themeToLight') : t('toolbar.themeToDark')}"
            >
              <span class="theme-toggle__icon theme-toggle__icon--sun">${Icons.sun}</span>
              <span class="theme-toggle__icon theme-toggle__icon--moon">${Icons.moon}</span>
            </button>
          </nav>
        </div>
      `
    );

    if (unbind) unbind();
    unbind = delegate(el, 'click', {
      save: () => ctx.actions.save(),
      load: () => ctx.actions.load(),
      newGame: () => ctx.actions.newGame(),
      teacher: () => ctx.actions.openTeacher(),
      toggleTheme: () => ctx.actions.toggleTheme(),
      setLang: (e, btn) => ctx.actions.setLang(btn.getAttribute('data-lang')),
    });
  }

  BizSim.Header = { render };
})(typeof window !== 'undefined' ? window : globalThis);
