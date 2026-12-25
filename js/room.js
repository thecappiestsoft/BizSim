/**
 * BizSim Hot-Seat — Pokój: decyzje zespołów z własnych urządzeń (dodatek)
 * ----------------------------------------------------------------------
 * Każdy zespół dołącza kodem albo QR i wypełnia swój formularz u siebie, równocześnie z innymi.
 * Dane firmy (gotówka, reputacja, poprzedni kwartał) dostają tylko urządzenia tego zespołu.
 * Bez pokoju gra działa jak dotąd, a oba sposoby można łączyć.
 * Połączenie: js/kapi-room.js (kopia modułu CappyRoom — nie zmieniać tutaj).
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});
  const KR = root.CappyRoom;
  const { html, mount, $ } = BizSim.Dom;
  const { t, money, num, pct } = BizSim.I18n;
  const { Engine, Charts, Toast, Views, I18n } = BizSim;
  const Icons = BizSim.Icons;

  let host = null;
  let guest = null;
  let app = null;
  let opening = false;
  const sent = new Map(); // ostatnio wysłane dane osoby: bez powtórek

  function options() {
    const q = new URLSearchParams(location.search);
    const o = { app: 'bizsim', lang: I18n.getLang(), nicks: 'generated' };
    if (!/^https?:$/.test(location.protocol)) o.joinUrl = 'https://app.cappysoft.pl/BizSim/';
    if (/^\d+$/.test(q.get('broker') || '')) { o.brokers = [`ws://127.0.0.1:${q.get('broker')}`]; o.rtc = false; } // testy: tools/room-test.js
    if (q.has('local')) o.local = true; // karty jednej przeglądarki, bez internetu
    return o;
  }
  const problem = () => (KR ? KR.support() : 'unsupported');
  const problemText = () => (KR ? KR.errorText(problem(), I18n.getLang()) : 'CappyRoom');
  const showError = (e) => Toast.show(KR.errorText(e, I18n.getLang()), 'error');
  const online = () => (host ? host.people.filter((p) => p.online && !p.pilot) : []);

  // ------------------------------------------------------------- prowadzący
  function phase() {
    const g = app.game;
    if (!g) return 'wait';
    if (app.busy) return 'tick';
    if (g.finished) return 'final';
    return g.phase === 'DECISION_PHASE' ? 'decide' : 'report';
  }

  /** Wycinek gry dla jednego zespołu: bez decyzji i finansów rywali, bez ziarna losowania i PIN-u. */
  function sliceFor(team) {
    const g = app.game;
    const { seed, teacherPinHash, ...config } = g.config; // eslint-disable-line no-unused-vars
    return {
      ph: phase(),
      teamId: team.id,
      done: Boolean(team.currentDecisions.submitted),
      mine: team.currentDecisions.submitted ? team.currentDecisions : null,
      game: {
        meta: { presetId: g.meta.presetId, className: g.meta.className },
        config,
        defaultDecisions: g.defaultDecisions,
        teams: g.teams.map((tm) =>
          tm === team
            ? { ...tm, currentDecisions: undefined, history: tm.history.slice(-1) }
            : { id: tm.id, name: tm.name, bankrupt: tm.bankrupt, history: [] }
        ),
      },
    };
  }

  function publish() {
    if (!host) return;
    const g = app.game;
    host.setState({ lang: I18n.getLang(), ph: phase(), teams: g ? g.teams.map((tm, i) => ({ id: tm.id, name: tm.name, i })) : [] });
    if (g) {
      const sig = JSON.stringify(g.teams.map((tm) => [tm.id, tm.name]));
      if (sig !== publish.sig) { publish.sig = sig; host.setTeams(g.teams.map((tm) => ({ id: tm.id, name: tm.name })), 'host'); }
    }
    for (const p of host.people) {
      const team = g && g.teams.find((tm) => tm.id === p.team);
      const data = team ? sliceFor(team) : null;
      const s = JSON.stringify(data);
      if (sent.get(p.id) === s || (!data && !sent.has(p.id))) continue;
      sent.set(p.id, s);
      host.setData(p.id, data);
    }
    counts();
  }

  function useHost(room) {
    host = room;
    sent.clear();
    publish.sig = '';
    room.on('people status', publish);
    room.on('end', () => { host = null; BizSim.App.refresh(); });
    room.on('message', (m) => {
      const g = app.game;
      const no = () => m.reject(t('room.late'));
      if (m.type === 'team') {
        // Zespół wybiera się raz. Potem zmienia go tylko osoba prowadząca, żeby nikt nie zajrzał do cudzej teczki.
        if (!g || m.person.team || !g.teams.some((tm) => tm.id === m.data)) return no();
        host.setTeam(m.from, m.data);
        return m.reply(true);
      }
      if (m.type !== 'decide' || !g || phase() !== 'decide' || !m.data || m.data.turn !== g.config.currentTurn || !m.person.team) return no();
      if (!BizSim.App.submitRemote(m.person.team, m.data.d)) return no();
      return m.reply(true);
    });
    publish();
  }

  async function open() {
    if (host) return showCode();
    if (opening) return undefined;
    if (problem()) return Toast.show(problemText(), 'error');
    opening = true;
    try {
      useHost(await KR.create(options()));
      BizSim.App.refresh();
      showCode();
    } catch (e) { showError(e); }
    opening = false;
    return undefined;
  }

  function dialog(title, fill) {
    const d = document.createElement('dialog');
    d.className = 'modal room-dialog';
    mount(d, html`<form method="dialog" class="modal__form"><h2 class="modal__title">${title}</h2></form><div class="room-kr"></div><form method="dialog" class="modal__actions"><button class="btn btn--primary">${t('room.close')}</button></form>`);
    document.body.appendChild(d);
    const parts = fill($('.room-kr', d), d);
    d.addEventListener('close', () => { parts.forEach((x) => x && x.destroy && x.destroy()); d.remove(); });
    d.showModal();
  }
  function showCode() {
    if (!host) return;
    dialog(t('room.title'), (el) => {
      const a = document.createElement('div');
      const b = document.createElement('details');
      const list = document.createElement('div');
      b.innerHTML = `<summary>${BizSim.Dom.escapeHtml(t('room.people'))}</summary>`;
      b.append(list);
      el.append(a, b);
      const lang = I18n.getLang();
      return [KR.ui.host(a, host, { lang }), KR.ui.people(list, host, { lang, teams: true })];
    });
  }
  function showJoin() {
    if (problem()) { Toast.show(problemText(), 'error'); return; }
    dialog(t('room.have'), (el, d) => [KR.ui.join(el, options(), { lang: I18n.getLang(), onJoin: (r) => { d.close(); useGuest(r); } })]);
  }

  /** Dopisuje pokój do ekranu startowego i do lobby. */
  function decorate(container) {
    const { view, sub } = app.ui;
    const lobby = view === 'DECISION_PHASE' && sub === 'lobby';
    if (view !== 'SETUP' && !lobby) return;
    const box = document.createElement('section');
    box.className = 'card room-bar';
    mount(box, html`
      <div class="room-bar__text"><strong>${t('room.title')}</strong><span>${host ? t('room.codeInfo', { code: host.displayCode }) : t('room.lead')} ${host ? html`<b data-devices></b>` : ''}</span></div>
      <div class="room-bar__actions">
        ${lobby || host ? '' : html`<button type="button" class="btn btn--ghost" data-room="join">${t('room.have')}</button>`}
        <button type="button" class="btn ${host ? 'btn--ghost' : 'btn--primary'}" data-room="open">${host ? t('room.show') : t('room.open')}</button>
      </div>`);
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-room]');
      if (b) (b.dataset.room === 'join' ? showJoin : open)();
    });
    if (lobby) $('.lobby__top', container).after(box);
    else container.firstElementChild.append(box);
    if (lobby && host) {
      container.querySelectorAll('.team-name').forEach((td, i) => {
        const s = document.createElement('span');
        s.className = 'room-count';
        s.dataset.team = app.game.teams[i].id;
        td.append(s);
      });
    }
    counts();
  }
  function counts() {
    const list = online();
    document.querySelectorAll('.room-count').forEach((el) => {
      const n = list.filter((p) => p.team === el.dataset.team).length;
      el.textContent = n ? t('room.devices', { n }) : t('room.noDevice');
    });
    const all = document.querySelector('[data-devices]');
    if (all) all.textContent = t('room.devices', { n: list.length });
  }

  // --------------------------------------------------------- urządzenie zespołu
  function useGuest(room) {
    guest = room;
    document.body.classList.add('is-guest');
    const el = document.createElement('div');
    el.id = 'guest';
    document.body.appendChild(el);
    let sig = '';
    let msg = '';
    let editing = false;
    let last = null; // własne ostatnie decyzje: punkt wyjścia w kolejnym kwartale

    const result = (team) => {
      const h = team.history[team.history.length - 1];
      if (!h) return '';
      const row = (l, v, c) => html`<div class="stat ${c || ''}"><span class="stat__label">${l}</span><span class="stat__value">${v}</span></div>`;
      return html`<section class="card card--sub"><h2 class="card__title">${t('decision.lastQuarter')} (${t('report.quarterShort', { n: h.turn })})</h2><div class="stats stats--2">
        ${row(t('decision.lastDemand'), num(h.demand))}${row(t('decision.lastSold'), num(h.sold))}
        ${row(t('decision.lastNet'), money(h.netProfit), h.netProfit >= 0 ? 'is-good' : 'is-bad')}${row(t('decision.lastShare'), pct(h.marketShare))}
        ${row(t('decision.cash'), money(team.cash), team.cash < 0 ? 'is-bad' : '')}${row(t('decision.reputation'), `${num(team.reputation)} / 100`)}</div></section>`;
    };

    function draw() {
      const s = room.state || {};
      const d = room.data;
      const me = room.me || {};
      const st = room.status;
      const now = JSON.stringify([s, d, me.team, st, msg, editing]);
      if (now === sig) return;
      sig = now;
      if (s.lang && s.lang !== I18n.getLang()) I18n.setLang(s.lang);
      const over = ['ended', 'kicked', 'left', 'replaced'].includes(st);
      const mineTeam = d && d.teamId === me.team && d.game.teams.find((x) => x.id === d.teamId);
      const info = (s.teams || []).find((x) => x.id === me.team);
      const body = document.createElement('main');
      const text = (h, p, extra) => mount(body, html`<h1 class="view-title">${h}</h1>${p ? html`<p class="view-intro">${p}</p>` : ''}${extra || ''}`);
      if (over) text(st === 'replaced' ? KR.errorText('replaced', I18n.getLang()) : t('room.over'));
      else if (!(s.teams || []).length) text(t('room.inTitle'), t('room.waitStart'));
      else if (!me.team) text(t('room.pick'), t('room.pickNote'), html`<div class="g-teams">${s.teams.map((x) => html`<button type="button" class="btn btn--ghost btn--lg" data-team="${x.id}" style="--team-color:${Charts.teamColor(x.i)}"><span class="team-dot">${x.i + 1}</span>${x.name}</button>`)}</div>`);
      else if (!mineTeam) text(t('room.inTitle'), '…');
      else if (mineTeam.bankrupt) text(t('room.bankrupt'), t('room.look'), result(mineTeam));
      else if (d.ph === 'decide' && (!d.done || editing)) {
        const start = d.mine || (last ? { ...last, hireDelta: 0 } : d.game.defaultDecisions);
        Views.Decision.render(body, {
          game: { ...d.game, defaultDecisions: { ...d.game.defaultDecisions, ...start } },
          ui: { teamId: d.teamId },
          actions: {
            backToLobby: () => { editing = false; draw(); },
            submitDecisions: async (id, x) => {
              msg = '';
              try { await room.send('decide', { turn: d.game.config.currentTurn, d: x }); last = x; editing = false; } catch (e) { msg = KR.errorText(e, I18n.getLang()); }
              sig = '';
              draw();
            },
          },
        });
        const submit = body.querySelector('[type=submit]');
        submit.textContent = t('room.submit');
        if (!d.done) body.querySelector('[data-action=cancel]').remove();
      } else if (d.ph === 'decide') text(t('room.sent'), t('room.sentNote'), html`<button type="button" class="btn btn--ghost btn--lg" data-edit>${t('lobby.edit')}</button>`);
      else if (d.ph === 'tick') text(t('room.tick'), t('room.look'));
      else text(d.ph === 'final' ? t('room.final') : t('room.report'), t('room.look'), result(mineTeam));

      const head = document.createElement('header');
      mount(head, html`${info ? html`<span class="team-dot" style="--team-color:${Charts.teamColor(info.i)}">${info.i + 1}</span><strong>${info.name}</strong>` : html`<strong>${t('app.title')}</strong>`}<span class="g-nick">${me.nick || ''}</span>`);
      const foot = document.createElement('footer');
      mount(foot, html`<button type="button" class="btn btn--ghost btn--sm" data-leave>${over ? t('room.back') : t('room.leave')}</button><a href="https://cappysoft.pl" target="_blank" rel="noopener">© 2026 CappySoft.pl</a>`);
      const notes = document.createElement('div');
      mount(notes, html`${st === 'reconnecting' ? html`<p class="g-note" role="status">${t('room.lost')}</p>` : ''}${msg ? html`<p class="g-note" role="alert">${msg}</p>` : ''}`);
      el.replaceChildren(head, notes, body, foot);
    }

    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-team]');
      if (b) {
        el.querySelectorAll('[data-team]').forEach((x) => { x.disabled = true; });
        msg = '';
        try { await room.send('team', b.dataset.team); } catch (err) { msg = KR.errorText(err, I18n.getLang()); }
        sig = '';
        draw();
      } else if (e.target.closest('[data-edit]')) { editing = true; draw(); root.scrollTo(0, 0); }
      else if (e.target.closest('[data-leave]')) {
        try { room.leave(); } catch (err) { /* pokój już zamknięty */ }
        history.replaceState(null, '', location.pathname + location.search);
        location.reload();
      }
    });
    let turn = 0;
    room.on('state me data status end', () => {
      const n = room.data && room.data.game ? room.data.game.config.currentTurn : 0;
      if (n !== turn) { turn = n; editing = false; msg = ''; }
      draw();
    });
    draw();
  }

  async function boot(state) {
    app = state;
    if (problem()) return;
    try {
      const h = await KR.resumeHost(options());
      if (h) { useHost(h); BizSim.App.refresh(); return; }
      const g = await KR.resumeJoin(options());
      if (g) { useGuest(g); return; }
    } catch (e) { showError(e); }
    if (KR.parseJoin(location.hash)) showJoin();
  }

  BizSim.Room = {
    boot,
    /** Wywołuje kontroler po każdym narysowaniu ekranu. */
    afterRender(container) { if (app) { decorate(container); publish(); } },
    publish: () => { if (app) publish(); },
    get host() { return host; },
    get guest() { return guest; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
