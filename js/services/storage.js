/**
 * BizSim Hot-Seat — Trwałość danych (.bizsim, SHA-256, localStorage)
 * ------------------------------------------------------------------
 *  • serialize / parseAndValidate — format pliku .bizsim (JSON + suma SHA-256)
 *  • autosave / loadAutosave      — kopia awaryjna w localStorage ('bizsim_autosave')
 *  • exportToFile / pickFileText  — File System Access API z fallbackiem
 *                                   (<a download> + Blob / <input type="file">)
 *
 * Suma kontrolna liczona jest z kanonicznego JSON-a (posortowane klucze)
 * z polem meta.checksum ustawionym na "". Ręczna edycja pliku (np. gotówki
 * w Notatniku) zmienia hash i plik zostaje odrzucony przy imporcie.
 */
(function (root) {
  'use strict';
  const BizSim = (root.BizSim = root.BizSim || {});

  const AUTOSAVE_KEY = 'bizsim_autosave';
  const FILE_EXT = '.bizsim';

  /** Validation error with an i18n key (message shown to user is translated by UI). */
  class StorageError extends Error {
    constructor(i18nKey, detail) {
      super(i18nKey);
      this.i18nKey = i18nKey;
      this.detail = detail || '';
    }
  }

  // --------------------------------------------------------------- checksum
  function canonicalStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']';
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}';
  }

  function computeChecksum(state) {
    const copy = JSON.parse(JSON.stringify(state));
    copy.meta = { ...copy.meta, checksum: '' };
    return BizSim.sha256(canonicalStringify(copy));
  }

  function serialize(state) {
    const copy = JSON.parse(JSON.stringify(state));
    copy.meta.checksum = computeChecksum(copy);
    return JSON.stringify(copy, null, 2);
  }

  // ------------------------------------------------------------- validation
  const REQUIRED = {
    meta: ['version', 'createdAt', 'className', 'checksum'],
    config: [
      'maxTurns', 'currentTurn', 'baseMarketDemand', 'priceElasticity', 'fixedCostPerEmployee',
      'unitProductionCost', 'unitsPerEmployee', 'taxRateCIT', 'seed', 'rules',
    ],
    team: ['id', 'name', 'cash', 'employees', 'machineCapacity', 'reputation', 'currentDecisions', 'history'],
    decisions: ['unitPrice', 'productionVolume', 'marketingBudget', 'hireDelta', 'submitted'],
  };

  function assertKeys(obj, keys, where) {
    if (!obj || typeof obj !== 'object') throw new StorageError('storage.errStructure', where);
    const missing = keys.filter((k) => !(k in obj));
    if (missing.length) throw new StorageError('storage.errStructure', `${where}: ${missing.join(', ')}`);
  }

  function validateStructure(state) {
    assertKeys(state, ['meta', 'config', 'teams'], 'root');
    assertKeys(state.meta, REQUIRED.meta, 'meta');
    assertKeys(state.config, REQUIRED.config, 'config');
    if (!Array.isArray(state.teams) || state.teams.length === 0) {
      throw new StorageError('storage.errStructure', 'teams');
    }
    state.teams.forEach((t, i) => {
      assertKeys(t, REQUIRED.team, `teams[${i}]`);
      assertKeys(t.currentDecisions, REQUIRED.decisions, `teams[${i}].currentDecisions`);
      if (!Array.isArray(t.history)) throw new StorageError('storage.errStructure', `teams[${i}].history`);
    });
  }

  /**
   * Parsuje tekst pliku i weryfikuje strukturę oraz sumę SHA-256.
   * @returns {object} poprawny GameState
   * @throws {StorageError}
   */
  function parseAndValidate(text) {
    let state;
    try {
      state = JSON.parse(text);
    } catch (e) {
      throw new StorageError('storage.errJson');
    }
    validateStructure(state);
    const expected = computeChecksum(state);
    if (state.meta.checksum !== expected) throw new StorageError('storage.errChecksum');
    // Pola dodane w kolejnych wersjach — uzupełnienie wartości domyślnych
    state.marketHistory = state.marketHistory || [];
    state.defaultDecisions = state.defaultDecisions || { ...state.teams[0].currentDecisions, submitted: false };
    state.phase = state.phase || 'DECISION_PHASE';
    state.teams.forEach((t) => { t.bankrupt = Boolean(t.bankrupt); });
    return state;
  }

  // ------------------------------------------------------------ localStorage
  function safeLocalStorage() {
    try {
      const ls = root.localStorage;
      const probe = '__bizsim_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    } catch (e) {
      return null;
    }
  }

  function autosave(state) {
    const ls = safeLocalStorage();
    if (!ls) return false;
    try {
      ls.setItem(AUTOSAVE_KEY, serialize(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  function loadAutosave() {
    const ls = safeLocalStorage();
    if (!ls) return null;
    const raw = ls.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    try {
      return parseAndValidate(raw);
    } catch (e) {
      return null;
    }
  }

  function clearAutosave() {
    const ls = safeLocalStorage();
    if (ls) ls.removeItem(AUTOSAVE_KEY);
  }

  // ------------------------------------------------------------------ files
  function suggestedFileName(state) {
    const base = (state.meta.className || 'bizsim')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l').replace(/Ł/g, 'L')
      .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'bizsim';
    return `${base}_Q${state.config.currentTurn}${FILE_EXT}`;
  }

  /** Zapis pliku: File System Access API, a w razie braku — pobranie przez Blob. */
  async function exportToFile(state) {
    const text = serialize(state);
    const fileName = suggestedFileName(state);
    if (typeof root.showSaveFilePicker === 'function') {
      try {
        const handle = await root.showSaveFilePicker({
          suggestedName: fileName,
          types: [{ description: 'BizSim save', accept: { 'application/json': [FILE_EXT] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
        return { ok: true, fileName: handle.name };
      } catch (e) {
        if (e && e.name === 'AbortError') return { ok: false, cancelled: true };
        // inny błąd (np. brak uprawnień w file://) → fallback poniżej
      }
    }
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, fileName };
  }

  /** Odczyt pliku: File System Access API, a w razie braku — <input type="file">. */
  async function pickFileText() {
    if (typeof root.showOpenFilePicker === 'function') {
      try {
        const [handle] = await root.showOpenFilePicker({
          multiple: false,
          types: [{ description: 'BizSim save', accept: { 'application/json': [FILE_EXT, '.json'] } }],
        });
        const file = await handle.getFile();
        return await file.text();
      } catch (e) {
        if (e && e.name === 'AbortError') return null;
      }
    }
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = `${FILE_EXT},.json,application/json`;
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        if (!file) return resolve(null);
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve(null);
        reader.readAsText(file);
      });
      input.click();
    });
  }

  BizSim.Storage = {
    AUTOSAVE_KEY,
    StorageError,
    canonicalStringify,
    computeChecksum,
    serialize,
    parseAndValidate,
    autosave,
    loadAutosave,
    clearAutosave,
    exportToFile,
    pickFileText,
    safeLocalStorage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
