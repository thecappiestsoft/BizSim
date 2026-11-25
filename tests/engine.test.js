/**
 * Testy jednostkowe silnika i warstwy zapisu (Node.js ≥ 18, bez zależności).
 * Uruchomienie:  node --test tests/
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const js = (p) => path.join(__dirname, '..', 'js', p);
['core/sha256.js', 'engine/events.js', 'data/presets.js', 'engine/engine.js', 'engine/factory.js', 'services/storage.js']
  .forEach((f) => require(js(f)));

const { sha256, Engine, Factory, Storage, Events } = globalThis.BizSim;

function newGame(teams = 4, presetId = 'bakery') {
  return Factory.createInitialState({
    className: 'Test',
    presetId,
    teamNames: Array.from({ length: teams }, (_, i) => `T${i + 1}`),
    maxTurns: 3,
    seed: 12345,
    createdAt: '2026-11-12T10:00:00Z',
  });
}
const submitAll = (state, patch = {}) => {
  state.teams.forEach((t) => Object.assign(t.currentDecisions, patch, { submitted: true }));
  return state;
};

test('sha256 — wektory testowe', () => {
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256('zażółć gęślą jaźń').length, 64);
});

test('processTurn — jest czystą funkcją (nie modyfikuje wejścia)', () => {
  const s = submitAll(newGame());
  const before = JSON.stringify(s);
  Engine.processTurn(s);
  assert.equal(JSON.stringify(s), before);
});

test('processTurn — deterministyczny wynik', () => {
  const a = Engine.processTurn(submitAll(newGame()));
  const b = Engine.processTurn(submitAll(newGame()));
  assert.deepEqual(a, b);
});

test('identyczne oferty dzielą popyt po równo', () => {
  const s = Engine.processTurn(submitAll(newGame(4)));
  const demands = s.teams.map((t) => t.history[0].demand);
  assert.ok(demands.every((d) => d === demands[0]));
  // D_total = 1500*4 * 1.0 * (1 + 0.05*4) = 7200 → 1800 na zespół
  assert.equal(demands[0], 1800);
});

test('rachunek P&L zgodny ze wzorami', () => {
  const s = Engine.processTurn(submitAll(newGame(4)));
  const r = s.teams[0].history[0];
  // produkcja 1800, kadra 2*1000, maszyny 3000 → MaxCap 1800, sprzedaż 1800
  assert.equal(r.maxCap, 1800);
  assert.equal(r.sold, 1800);
  assert.equal(r.revenue, 22500);
  assert.equal(r.costs, 1800 * 4.2 + 2 * 4800 + 1500);
  assert.equal(r.ebit, 22500 - 18660);
  assert.equal(r.tax, Engine.round2(3840 * 0.09));
  assert.equal(s.teams[0].cash, Engine.round2(25000 + 3840 - 345.6));
});

test('niższa cena zdobywa większy popyt', () => {
  const s = submitAll(newGame(3));
  s.teams[0].currentDecisions.unitPrice = 10;
  const n = Engine.processTurn(s);
  assert.ok(n.teams[0].history[0].demand > n.teams[1].history[0].demand);
});

test('brak towaru obniża reputację o 3', () => {
  const s = submitAll(newGame(2));
  s.teams[0].currentDecisions.productionVolume = 100;
  const n = Engine.processTurn(s);
  assert.equal(n.teams[0].history[0].stockout, true);
  assert.equal(n.teams[0].reputation, 47);
  assert.equal(n.teams[1].reputation, 51);
});

test('zerowa suma atrakcyjności nie powoduje dzielenia przez zero', () => {
  const s = submitAll(newGame(2));
  s.teams.forEach((t) => { t.reputation = 0; });
  const n = Engine.processTurn(s);
  n.teams.forEach((t) => {
    assert.equal(t.history[0].demand, 0);
    assert.ok(Number.isFinite(t.cash));
  });
});

test('debet: odsetki 15% i bankructwo poniżej −5000', () => {
  const s = submitAll(newGame(2));
  s.teams[0].cash = -4000;
  s.teams[0].currentDecisions.productionVolume = 0;
  const n = Engine.processTurn(s);
  const r = n.teams[0].history[0];
  assert.equal(r.interest, 600);
  assert.equal(r.tax, 0);
  assert.equal(n.teams[0].bankrupt, true);
  // zbankrutowany zespół nie bierze udziału w kolejnej turze
  const n2 = Engine.processTurn(submitAll(n));
  assert.equal(n2.teams[0].history.length, 1);
  assert.equal(n2.marketHistory[1].activeTeams, 1);
});

test('koniec gry po maxTurns', () => {
  let s = newGame(2);
  for (let i = 0; i < 3; i++) s = Engine.processTurn(submitAll(s));
  assert.equal(s.finished, true);
  assert.equal(s.teams[0].history.length, 3);
});

test('zdarzenia są deterministyczne, tura 1 stabilna', () => {
  assert.equal(Events.pickEventForTurn(1, 1).id, 'EVT_STABLE');
  assert.deepEqual(Events.pickEventForTurn(99, 5), Events.pickEventForTurn(99, 5));
});

test('plik .bizsim — poprawny przechodzi, edytowany ręcznie jest odrzucany', () => {
  const s = Engine.processTurn(submitAll(newGame()));
  const text = Storage.serialize(s);
  const loaded = Storage.parseAndValidate(text);
  assert.equal(loaded.teams[0].cash, s.teams[0].cash);

  const hacked = JSON.parse(text);
  hacked.teams[0].cash = 999999;
  assert.throws(() => Storage.parseAndValidate(JSON.stringify(hacked)), (e) => e.i18nKey === 'storage.errChecksum');
  assert.throws(() => Storage.parseAndValidate('{nie json'), (e) => e.i18nKey === 'storage.errJson');
  const broken = JSON.parse(text);
  delete broken.config.maxTurns;
  assert.throws(() => Storage.parseAndValidate(JSON.stringify(broken)), (e) => e.i18nKey === 'storage.errStructure');
});

test('scenariusze są grywalne (domyślne decyzje dają dodatni EBIT)', () => {
  for (const id of ['bakery', 'softwareHouse', 'cafe']) {
    for (const n of [2, 4, 8]) {
      const s = Engine.processTurn(submitAll(newGame(n, id)));
      assert.ok(s.teams[0].history[0].ebit > 0, `${id} / ${n} zespołów`);
    }
  }
});

test('wyłączone zdarzenia (panel nauczyciela) → zawsze stabilny rynek', () => {
  let s = newGame(2);
  s.config.options.eventsMode = 'off';
  s.config.maxTurns = 5;
  for (let i = 0; i < 4; i++) {
    s = Engine.processTurn(submitAll(s));
    assert.equal(s.config.activeMarketEvent.id, 'EVT_STABLE');
  }
});

test('zmienione parametry rynku są używane przez silnik', () => {
  const s = submitAll(newGame(2));
  s.config.taxRateCIT = 0.19;
  s.config.unitProductionCost = 1;
  const n = Engine.processTurn(s);
  const r = n.teams[0].history[0];
  assert.equal(r.productionCost, r.maxCap * 1);
  assert.equal(r.tax, Engine.round2(r.ebit * 0.19));
});
