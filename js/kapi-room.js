/* CappyRoom 1.1 – pokoje klasowe bez kont i bez własnego serwera, w jednym pliku bez zależności.
   Prowadzący (rzutnik) jest źródłem prawdy; uczestnicy dołączają kodem, linkiem albo kodem QR.
   Treść jest szyfrowana między przeglądarkami. Publiczne brokery MQTT widzą tylko szyfrogramy, a gdy sieć pozwala,
   dane idą bezpośrednio (WebRTC). Opis API, modelu bezpieczeństwa i ograniczeń: README.md.
   Klient MQTT i pomysł z przekaźnikiem: CappyPlanner; generator QR: CappyCad (oba CappySoft.pl, MIT).
   Licencja MIT. © 2026 CappySoft.pl */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.CappyRoom = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
'use strict';
const VERSION = '1.1.1';
/** wersje z tym samym numerem protokołu mogą być w jednym pokoju; ramki WHO i HOST mają stały układ, żeby niezgodność dało się rozpoznać */
const PROTO = 1;
const DEFAULTS = {
  app: 'kapi',                 // osobna przestrzeń pokoi dla każdej aplikacji
  lang: 'pl',
  brokers: ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'],
  ice: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
  rtc: true,                   // próbuj połączenia bezpośredniego; false = tylko przekaźnik
  local: false,                // true = pokój tylko między kartami tej przeglądarki (pokaz bez internetu)
  joinPage: '',                // wspólna strona dołączania (np. https://app.cappysoft.pl/dolacz/), gdy jest opublikowana; '' = pokazuj adres aplikacji
  joinUrl: '',                 // publiczny adres aplikacji; potrzebny, gdy prowadzący otworzył plik z dysku
  storage: undefined,          // własny magazyn { getItem, setItem, removeItem }; null = nic nie zapisuj
  max: 60,                     // najwięcej uczestników
  nicks: 'approve',            // 'generated' | 'approve' (własny dopiero po zgodzie) | 'free'
  roster: 'count',             // co o innych widzi uczestnik: 'count' (tylko liczba) | 'full' (pseudonimy i drużyny)
  role: 'view',                // domyślna rola przy wspólnym dokumencie: 'view' (tylko ogląda) | 'edit' (może zmieniać)
  casts: 'host',               // ulotne sygnały (kursory): 'host' = tylko do prowadzącego | 'all' = prowadzący podaje je dalej od osób z rolą 'edit'
  saveDoc: true,               // zapisuj wspólny dokument w karcie prowadzącego (false, gdy aplikacja ma własny zapis)
  maxMessage: 64000,           // najdłuższa wiadomość od uczestnika (znaki JSON)
  maxEdit: 4e6,                // najdłuższa pojedyncza zmiana dokumentu, np. obraz
  maxDoc: 16e6,                // największy wspólny dokument
  minResults: 1,               // przy głosowaniu anonimowym: poniżej tylu głosów wyniku nie pokazujemy
  timeout: 14000,              // ile czekać na pokój przy dołączaniu
};
const ITER = 400000;           // koszt jednego zgadnięcia kodu (PBKDF2-SHA-256)
const ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // bez 0/O i 1/I
const UGLY = /KUR|HUJ|DUP|CIP|PIZ|JEB|PED|SEX|FUK|FUC|KKK|CWEL|NIG|FAG|SHT|WTF|ASS|TWAT|CUNT/;
const T = { WHO: 1, HOST: 2, DIRECT: 3, PUB: 4, BOOT: 5, END: 6, CHUNK: 7 };
const BIG = 30000, PIECE = 12000, INFLIGHT = 6; // większe wiadomości idą w kawałkach, każdy z własnym potwierdzeniem
const CHUNK = 15000, BEAT = 5000, PING = 10000, GONE = 25000, HOST_LOST = 16000, GRACE = 700, KEEP = 12 * 3600e3;

/* ============ drobiazgi ============ */
const enc = new TextEncoder(), dec = new TextDecoder();
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = a => { let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const hex = a => Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
const cat = (...L) => { const o = new Uint8Array(L.reduce((n, a) => n + a.length, 0)); let p = 0; for (const a of L) { o.set(a, p); p += a.length; } return o; };
const u64 = n => { const o = new Uint8Array(8); new DataView(o.buffer).setFloat64(0, n); return o; };
const rd64 = a => new DataView(a.buffer, a.byteOffset, 8).getFloat64(0);
const clone = o => (o === undefined ? null : JSON.parse(JSON.stringify(o)));
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return !d; };
/** tekst od uczestnika: bez znaków sterujących i odwracających kierunek, bez nadmiaru spacji i znaków łączących */
const cleanText = (s, max = 200) => Array.from(String(s == null ? '' : s).normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim()).slice(0, max).join('').trim();

class RoomError extends Error { constructor(code, extra) { super(errorText(code)); this.name = 'RoomError'; this.code = code; if (extra !== undefined) this.detail = extra; } }
const ERR = {
  offline: ['Brak internetu. Pokój potrzebuje sieci, ale aplikacja działa dalej bez pokoju.', 'No internet. A room needs a network, but the app still works without one.'],
  blocked: ['Nie udało się połączyć z serwerem pośredniczącym. Sieć szkolna może go blokować. Spróbuj innej sieci, np. danych komórkowych, albo pracujcie bez pokoju.', 'Could not reach the relay server. A school network may be blocking it. Try another network, such as mobile data, or work without a room.'],
  insecure: ['Ta strona nie działa w bezpiecznym trybie (https), więc przeglądarka nie pozwala szyfrować. Otwórz aplikację przez https albo z pliku.', 'This page is not in a secure context (https), so the browser will not allow encryption. Open the app over https or from a file.'],
  unsupported: ['Ta przeglądarka jest za stara na pokoje. Zaktualizuj ją albo użyj innej.', 'This browser is too old for rooms. Update it or use another one.'],
  'bad-code': ['To nie wygląda na kod pokoju. Kod ma 8 znaków i nigdy nie zawiera 0, O, 1 ani I.', 'This does not look like a room code. A code has 8 characters and never contains 0, O, 1 or I.'],
  'not-found': ['Nie ma takiego pokoju. Sprawdź kod i to, czy pokój jest nadal otwarty na ekranie prowadzącym.', 'Room not found. Check the code and make sure the room is still open on the host screen.'],
  'other-app': ['Ten kod należy do innej aplikacji.', 'This code belongs to a different app.'],
  version: ['Prowadzący i Ty macie niezgodne wersje aplikacji. Odświeżcie stronę po obu stronach (Ctrl+F5) albo pobierzcie najnowszy plik.', 'You and the host have incompatible versions of the app. Reload the page on both sides (Ctrl+F5) or get the latest file.'],
  locked: ['Dołączanie do pokoju jest zamknięte. Poproś o otwarcie osobę prowadzącą.', 'The room is closed to new people. Ask the host to open it.'],
  full: ['Pokój jest pełny.', 'The room is full.'],
  kicked: ['Nie jesteś już w tym pokoju. Prowadzący usunął to urządzenie z listy.', 'You are no longer in this room. The host removed this device from the list.'],
  replaced: ['Ten pokój jest otwarty w innej karcie. Wróć do niej albo odśwież tę stronę.', 'This room is open in another tab. Go back to it or reload this page.'],
  ended: ['Pokój został zakończony.', 'The room has ended.'],
  left: ['Pokój opuszczony.', 'You left the room.'],
  closed: ['Głosowanie jest już zamknięte.', 'Voting is already closed.'],
  voted: ['Ten głos jest już oddany i nie można go zmienić.', 'Your vote is in and cannot be changed.'],
  invalid: ['Nieprawidłowa odpowiedź.', 'Invalid answer.'],
  readonly: ['Możesz tylko oglądać. O prawo do zmian poproś osobę prowadzącą.', 'You can only view. Ask the host for permission to edit.'],
  'doc-full': ['Wspólny dokument jest już pełny.', 'The shared document is full.'],
  'too-big': ['Wiadomość jest za długa.', 'The message is too long.'],
  timeout: ['Brak odpowiedzi. Sprawdź połączenie i spróbuj ponownie.', 'No response. Check the connection and try again.'],
};
/** zrozumiały komunikat dla błędu albo jego kodu */
function errorText(e, lang) { const c = typeof e === 'string' ? e : (e && e.code) || ''; const L = ERR[c]; const en = (lang || DEFAULTS.lang) === 'en'; return L ? L[en ? 1 : 0] : (e && e.message) || (en ? 'Something went wrong.' : 'Coś poszło nie tak.'); }

class Emitter {
  constructor() { this._l = new Map(); }
  /** nasłuch; zwraca funkcję, która go wyłącza */
  on(ev, fn) { for (const e of ev.split(' ')) { if (!this._l.has(e)) this._l.set(e, new Set()); this._l.get(e).add(fn); } return () => this.off(ev, fn); }
  off(ev, fn) { for (const e of ev.split(' ')) { const s = this._l.get(e); if (s) s.delete(fn); } }
  emit(ev, arg) { const s = this._l.get(ev); if (s) for (const fn of [...s]) { try { fn(arg); } catch (e) { console.error('CappyRoom:', ev, e); } } }
}
/** zegar, który nie zwalnia w karcie schowanej w tle (Worker); gdy Worker niedostępny – zwykły interwał */
function ticker(ms, fn) {
  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof document !== 'undefined') {
    try {
      const u = URL.createObjectURL(new Blob([`setInterval(function(){postMessage(0)},${ms})`], { type: 'text/javascript' })); const w = new Worker(u);
      let iv = 0; w.onmessage = fn; w.onerror = () => { if (!iv) iv = setInterval(fn, ms); };
      return () => { w.terminate(); clearInterval(iv); URL.revokeObjectURL(u); };
    } catch (e) { }
  }
  const iv = setInterval(fn, ms); return () => clearInterval(iv);
}
/** zadania asynchroniczne po kolei, żeby wiadomości się nie wyprzedzały */
const serial = () => { let p = Promise.resolve(); return fn => (p = p.then(fn).catch(e => { if (!e || !/^(Operation|Data|Syntax)Error$/.test(e.name)) console.warn('CappyRoom:', e); })); };

/* ============ kryptografia ============ */
const EC = { name: 'ECDH', namedCurve: 'P-256' }, DS = { name: 'ECDSA', namedCurve: 'P-256' }, SG = { name: 'ECDSA', hash: 'SHA-256' };
const S = () => crypto.subtle;
const sha = async (...L) => new Uint8Array(await S().digest('SHA-256', cat(...L)));
async function slow(input, salt, n) { const k = await S().importKey('raw', input, 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await S().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ITER }, k, n * 8)); }
/** kod = pierwsze 40 bitów powolnego skrótu klucza publicznego prowadzącego */
async function codeOf(signPub) { const h = await slow(signPub, 'KapiRoom/1/code', 5); let v = 0n; for (const x of h) v = (v << 8n) | BigInt(x); let s = ''; for (let i = 0; i < 8; i++) { s = ALPHA[Number(v & 31n)] + s; v >>= 5n; } return s; }
/** temat na brokerze też liczony powoli: z podsłuchanego tematu nie da się tanio odgadnąć kodu */
const topicOf = async code => 'kapiroom/' + hex(await slow(enc.encode(code), 'KapiRoom/topic', 16));
const fpOf = async signPub => b64((await sha(signPub)).slice(0, 16));
const aes = raw => S().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const rawPub = async k => new Uint8Array(await S().exportKey('raw', k));
const impPub = (raw, alg) => S().importKey('raw', raw, alg, true, alg === DS ? ['verify'] : []);
/** klucze pary uczestnik–prowadzący: osobny na każdy kierunek i każde połączenie (sid) */
async function pairKeys(priv, peerRaw, sid, sPub, hPub) {
  const bits = await S().deriveBits({ name: 'ECDH', public: await impPub(peerRaw, EC) }, priv, 256); const k = await S().importKey('raw', bits, 'HKDF', false, ['deriveBits']);
  const o = new Uint8Array(await S().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sid, info: cat(enc.encode('KapiRoom/1/pair'), sPub, hPub) }, k, 512));
  return { up: await aes(o.slice(0, 32)), down: await aes(o.slice(32)) };
}
async function seal(key, aad, bytes) { const iv = rnd(12); return cat(iv, new Uint8Array(await S().encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, bytes))); }
async function unseal(key, aad, b) { try { return new Uint8Array(await S().decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: aad }, key, b.slice(12))); } catch (e) { return null; } }
function support() {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues || typeof WebSocket === 'undefined' || typeof BigInt === 'undefined') return 'unsupported';
  if (!crypto.subtle) return typeof isSecureContext !== 'undefined' && !isSecureContext ? 'insecure' : 'unsupported'; return '';
}

/* ============ minimalny klient MQTT 3.1.1 przez WebSocket (QoS 0, bez zatrzymywania wiadomości) ============ */
const vlen = n => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return o; };
const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
const pkt = (h, body) => cat(Uint8Array.from([h, ...vlen(body.length)]), body);
class Mqtt {
  constructor(url, topics, onMsg, onState) { Object.assign(this, { url, topics, onMsg, onState, ok: false, closed: false, tries: 0, fails: 0 }); this.connect(); }
  connect() {
    if (this.closed) return; clearTimeout(this.rt); let ws; try { ws = new WebSocket(this.url, 'mqtt'); } catch (e) { this.fails++; return this.retry(); }
    ws.binaryType = 'arraybuffer'; this.ws = ws; this.buf = new Uint8Array(0); this.last = Date.now();
    clearTimeout(this.ct); this.ct = setTimeout(() => { if (!this.ok) this.lost(ws); }, 9000);
    ws.onopen = () => ws.send(pkt(0x10, Uint8Array.from([...str('MQTT'), 4, 2, 0, 60, ...str('kr' + hex(rnd(9)))])));
    ws.onmessage = e => { if (this.ws === ws) { this.last = Date.now(); this.data(new Uint8Array(e.data)); } };
    ws.onclose = () => this.lost(ws); ws.onerror = () => { };
  }
  lost(ws) { if (this.ws !== ws) return; this.ws = null; try { ws.close(); } catch (e) { } clearInterval(this.ping); clearTimeout(this.ct); this.ok = false; this.fails++; this.onState(); this.retry(); }
  retry() { if (this.closed) return; clearTimeout(this.rt); this.rt = setTimeout(() => this.connect(), Math.min(15000, 800 * 1.8 ** this.tries++) * (0.7 + Math.random() * 0.6)); }
  /** po obudzeniu telefonu albo powrocie sieci: nie czekaj na kolejną próbę */
  wake() { if (this.closed) return; if (!this.ws) { this.tries = 0; this.connect(); } else if (this.ok) { const ws = this.ws, t = Date.now(); try { ws.send(Uint8Array.from([0xc0, 0])); } catch (e) { } setTimeout(() => { if (this.ws === ws && this.last < t) this.lost(ws); }, 4000); } }
  data(chunk) {
    this.buf = this.buf.length ? cat(this.buf, chunk) : chunk;
    for (;;) {
      const B = this.buf; if (B.length < 2) return; let n = 0, mul = 1, i = 1, c; do { if (i >= B.length) return; c = B[i++]; n += (c & 127) * mul; mul *= 128; } while (c & 128);
      if (B.length < i + n) return; const type = B[0] >> 4, body = B.slice(i, i + n); this.buf = B.slice(i + n);
      if (type === 2) { if (body[1] === 0) this.ws.send(pkt(0x82, Uint8Array.from([0, 1, ...this.topics.flatMap(t => [...str(t), 0])]))); else this.lost(this.ws); }
      else if (type === 9) { // dopiero po potwierdzeniu subskrypcji kanał naprawdę działa
        clearTimeout(this.ct); this.ok = true; this.tries = 0; const ws = this.ws; clearInterval(this.ping);
        this.ping = setInterval(() => { if (Date.now() - this.last > 50000) return this.lost(ws); try { ws.send(Uint8Array.from([0xc0, 0])); } catch (e) { } }, 20000); this.onState();
      } else if (type === 3) { const tl = (body[0] << 8) | body[1]; this.onMsg(dec.decode(body.subarray(2, 2 + tl)), body.slice(2 + tl + ((B[0] >> 1) & 3 ? 2 : 0))); }
      if (!this.ws) return;
    }
  }
  pub(topic, bytes) { if (!this.ok) return false; try { this.ws.send(pkt(0x30, cat(Uint8Array.from(str(topic)), bytes))); return true; } catch (e) { return false; } }
  close() { this.closed = true; clearTimeout(this.rt); clearTimeout(this.ct); clearInterval(this.ping); const ws = this.ws; this.ws = null; this.ok = false; if (ws) try { ws.send(Uint8Array.from([0xe0, 0])); ws.close(); } catch (e) { } }
}
/** wszystkie drogi pośrednie naraz: brokery (nadajemy na każdym, duplikaty odrzuca odbiorca) albo karty tej przeglądarki */
class Net {
  constructor(o, topics, onFrame, onState) {
    this.stats = { tx: 0, txBytes: 0, rx: 0, rxBytes: 0 };
    const got = (t, b) => { this.stats.rx++; this.stats.rxBytes += b.length; onFrame(t, b); };
    if (o.local) { this.mq = []; if (typeof BroadcastChannel === 'undefined') throw new RoomError('unsupported'); this.bc = new BroadcastChannel('kapiroom'); this.bc.onmessage = e => { if (topics.includes(e.data.t)) got(e.data.t, new Uint8Array(e.data.b)); }; setTimeout(onState, 0); }
    else this.mq = o.brokers.map(u => new Mqtt(u, topics, got, onState));
    this.onWake = () => this.mq.forEach(m => m.wake());
    if (typeof window !== 'undefined') window.addEventListener('online', this.onWake);
  }
  get up() { return this.bc ? 1 : this.mq.filter(m => m.ok).length; }
  get failed() { return !this.bc && this.mq.every(m => !m.ok && m.fails > 0); }
  pub(topic, bytes) { this.stats.tx++; this.stats.txBytes += bytes.length; if (this.bc) { this.bc.postMessage({ t: topic, b: bytes }); return true; } let ok = false; for (const m of this.mq) ok = m.pub(topic, bytes) || ok; return ok; }
  close() { if (typeof window !== 'undefined') window.removeEventListener('online', this.onWake); this.mq.forEach(m => m.close()); if (this.bc) this.bc.close(); }
}
/** czeka na pierwszy działający kanał; błąd mówi, czy brakuje internetu, czy sieć blokuje brokery */
async function netReady(net, ms = 12000) {
  if (!net.bc && typeof navigator !== 'undefined' && navigator.onLine === false) throw new RoomError('offline');
  const t0 = Date.now(); while (!net.up) { const w = Date.now() - t0; if (w > ms || (net.failed && w > 5000)) throw new RoomError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'blocked'); await new Promise(r => setTimeout(r, 40)); }
}

/* ============ dzielenie dużych ramek ============ */
function* split(frame) { if (frame.length <= CHUNK) { yield frame; return; } const id = rnd(8), n = Math.ceil(frame.length / CHUNK); for (let k = 0; k < n; k++) yield cat(Uint8Array.from([T.CHUNK]), id, Uint8Array.from([k >> 8, k & 255, n >> 8, n & 255]), frame.subarray(k * CHUNK, (k + 1) * CHUNK)); }
class Joiner {
  constructor(maxParts) { this.m = new Map(); this.max = maxParts; }
  put(b) {
    if (b[0] !== T.CHUNK) return b; if (b.length < 14) return null; const id = hex(b.subarray(1, 9)), k = (b[9] << 8) | b[10], n = (b[11] << 8) | b[12]; if (n < 2 || n > this.max || k >= n) return null;
    this.last = Date.now(); let e = this.m.get(id); if (!e) { for (const [i, x] of this.m) if (Date.now() - x.at > 30000 || this.m.size >= 24) this.m.delete(i); e = { at: Date.now(), n, left: n, p: [] }; this.m.set(id, e); }
    if (e.n !== n || e.p[k]) return null; e.p[k] = b.subarray(13); if (--e.left) return null; this.m.delete(id); const f = cat(...e.p); return f[0] === T.CHUNK ? null : f;
  }
}
/** pamięć ostatnich ramek: dwa brokery i kanał bezpośredni dostarczają to samo po kilka razy */
class Seen { constructor(n) { this.n = n; this.a = new Set(); this.b = new Set(); } has(k) { if (this.a.has(k) || this.b.has(k)) return true; this.a.add(k); if (this.a.size > this.n) { this.b = this.a; this.a = new Set(); } return false; } }
/** ochrona przed powtórzeniem nagranej wiadomości: numery w oknie */
class Window { constructor() { this.max = 0; this.s = new Set(); } ok(n) { if (!Number.isInteger(n) || n <= this.max - 1000 || this.s.has(n)) return false; this.s.add(n); if (n > this.max) this.max = n; if (this.s.size > 3000) for (const x of this.s) if (x <= this.max - 1000) this.s.delete(x); return true; } }

/* ============ niezawodne wysyłanie: ponawiaj, aż druga strona potwierdzi ============ */
class Outbox {
  constructor(send) { this.m = new Map(); this.send = send; }
  /** raw: gotowy JSON tej samej wiadomości (oszczędza pracę, gdy to samo idzie do wielu osób); step(k, n): postęp */
  add(msg, ttl, raw, step) {
    const u = b64(rnd(9)); return new Promise((res, rej) => {
      const e = { u, msg: Object.assign({ u }, msg), res, rej, tries: 0, next: 0, ttl, end: ttl ? Date.now() + ttl : Infinity, hold: false }; this.m.set(u, e);
      const j = raw || (msg.t === 'pc' ? '' : JSON.stringify(msg)); if (j.length > BIG) { e.raw = j; e.step = step; this.big(e); } else this.fire(e);
    });
  }
  /** duża wiadomość: kawałki po kolei, kilka naraz, a na końcu prośba o złożenie */
  big(e) {
    const { u, raw } = e, n = Math.ceil(raw.length / PIECE); let k = 0, done = 0; e.hold = true; const run = (e.run = {});
    const next = () => { if (e.run !== run || !this.m.has(u) || k >= n) return; const i = k++; this.add({ t: 'pc', a: u, k: i, of: n, s: raw.slice(i * PIECE, (i + 1) * PIECE) }, e.ttl).then(() => { if (e.run !== run) return; done++; if (e.ttl) e.end = Date.now() + e.ttl; if (e.step) e.step(done, n); if (done === n) { e.msg = { t: 'asm', u }; e.hold = false; e.tries = 0; this.fire(e); } else next(); }, x => { if (e.run === run && this.m.delete(u)) e.rej(x); }); };
    for (let i = 0; i < INFLIGHT; i++) next();
  }
  fire(e) { e.tries++; e.next = Date.now() + Math.min(2500, 1000 * 1.35 ** (e.tries - 1)) * (0.85 + Math.random() * 0.3); this.send(e.msg, e.tries > 1); }
  tick(ready) { const now = Date.now(); for (const [u, e] of this.m) { if (now > e.end) { this.m.delete(u); e.rej(new RoomError('timeout')); } else if (ready && !e.hold && now >= e.next) this.fire(e); } }
  again() { for (const e of this.m.values()) e.next = 0; }
  ack(a) { const e = this.m.get(a.u); if (!e) return; if (a.e === 'again' && e.raw) return e.hold ? undefined : this.big(e); this.m.delete(a.u); if (a.e) e.rej(new RoomError(a.e, a.v)); else e.res(a.v); }
  fail(code) { const L = [...this.m.values()]; this.m.clear(); for (const e of L) e.rej(new RoomError(code)); }
}
/** składanie dużych wiadomości po stronie odbiorcy */
class Pieces {
  constructor(max) { this.m = new Map(); this.max = max; }
  /** zwraca kod błędu albo '' */
  put(m) {
    if (typeof m.a !== 'string' || typeof m.s !== 'string' || !Number.isInteger(m.k) || !Number.isInteger(m.of) || m.k < 0 || m.k >= m.of || m.s.length > PIECE) return 'invalid'; if (m.of * PIECE > this.max + BIG) return 'too-big';
    let e = this.m.get(m.a); if (!e) { while (this.m.size >= 3) this.m.delete(this.m.keys().next().value); e = { n: m.of, left: m.of, p: [] }; this.m.set(m.a, e); } if (e.n !== m.of) return 'invalid'; if (e.p[m.k] === undefined) { e.p[m.k] = m.s; e.left--; } return '';
  }
  take(id) { const e = this.m.get(id); if (!e || e.left) return null; this.m.delete(id); return e.p.join(''); }
}

/* ============ wspólny dokument: słownik klucz → wartość JSON ============
   Prowadzący nadaje zmianom kolejność i numer. Uczestnik widzi własną zmianę od razu, a gdy prowadzący ją odrzuci, wraca stan prawdziwy.
   Zmiana: [rodzaj, klucz, wartość, pole, autor, partia]; rodzaje: s – ustaw, d – usuń, a – dopisz do listy, c – wyczyść, n – nic (zastąpiona późniejszą) */
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function docApply(m, op) {
  const [t, k, v, f] = op; if (t === 's') m.set(k, v); else if (t === 'd') m.delete(k); else if (t === 'c') m.clear();
  else if (t === 'a') { const o = m.get(k); if (f == null) { if (!Array.isArray(o)) return false; m.set(k, o.concat(v)); } else { if (!o || typeof o !== 'object' || !own(o, f) || !Array.isArray(o[f])) return false; m.set(k, Object.assign({}, o, { [f]: o[f].concat(v) })); } } return true;
}
const docOpOk = o => Array.isArray(o) && ['s', 'd', 'a', 'c'].includes(o[0]) && (o[0] === 'c' || (typeof o[1] === 'string' && o[1].length > 0 && o[1].length <= 200)) && (o[0] !== 's' || (o[2] !== undefined && o[2] !== null)) && (o[0] !== 'a' || (Array.isArray(o[2]) && (o[3] == null || typeof o[3] === 'string')));
class Doc {
  constructor(room) { this.room = room; this.m = new Map(); this.id = ''; this.d = 0; }
  get size() { return this.m.size; } has(k) { return this.m.has(String(k)); } get(k) { return this.m.get(String(k)); } keys() { return [...this.m.keys()]; } entries() { return [...this.m]; }
  /** wartości traktuj jak tylko do odczytu; zmieniaj je przez set, append i delete */
  set(k, v) { return this._do([v == null ? ['d', String(k)] : ['s', String(k), clone(v)]]); }
  delete(k) { return this._do([['d', String(k)]]); }
  /** dopisuje elementy do listy (np. punkty do rysowanej kreski) bez wysyłania całości; field: nazwa pola z listą */
  append(k, items, field) { return this._do([['a', String(k), clone(items), field == null ? null : String(field)]]); }
  /** kilka zmian naraz: { klucz: wartość, inny: null (usuwa) } */
  update(o) { return this._do(Object.entries(o).map(([k, v]) => (v == null ? ['d', k] : ['s', k, clone(v)]))); }
  clear() { return this._do([['c', '']]); }
}
class HostDoc extends Doc {
  constructor(room) { super(room); this.id = b64(rnd(6)); this.log = []; this.logLen = 0; this.out = []; this.len = new Map(); this.total = 0; this.ready = true; this.guard = null; }
  get bytes() { return this.total; }
  _do(ops) { for (const o of ops) if (!docOpOk(o)) throw new RoomError('invalid'); this.commit(ops, 'host'); return true; }
  /** zastępuje cały dokument, np. po wczytaniu pliku */
  load(o) { this.commit([['c', ''], ...(o instanceof Map ? [...o] : Array.isArray(o) ? o : Object.entries(o)).map(([k, v]) => ['s', String(k), clone(v)])], 'host'); }
  commit(ops, by, batch, p) {
    const ch = []; let refused = ''; for (const o of ops) {
      const len = o[2] === undefined ? 0 : JSON.stringify(o[2]).length; if (p && this.guard) { let v; try { v = this.guard(this.room._view(p), { key: o[1], type: { s: 'set', d: 'delete', a: 'append', c: 'clear' }[o[0]], value: o[2], old: this.m.get(o[1]) }); } catch (e) { v = false; } if (v !== true) { refused = refused || (typeof v === 'string' ? v : 'readonly'); continue; } }
      const was = this.len.get(o[1]) || 0; if (p && this.total + len - (o[0] === 's' ? was : 0) > this.room.opts.maxDoc) { refused = 'doc-full'; continue; } if (!docApply(this.m, o)) { refused = refused || 'invalid'; continue; }
      if (o[0] === 'c') { this.len.clear(); this.total = 0; } else { const now = o[0] === 'd' ? 0 : o[0] === 'a' ? was + len : len; this.total += now - was; if (now) this.len.set(o[1], now); else this.len.delete(o[1]); }
      const op = [o[0], o[1], o[2] === undefined ? null : o[2], o[3] == null ? null : o[3], by, batch || 0]; op.len = len + 60; this.d++; this.log.push(op); this.logLen += op.len; this.out.push(op); ch.push(docChange(this.m, op));
    }
    while (this.log.length > 4000 || (this.logLen > 3e6 && this.log.length > 1)) this.logLen -= this.log.shift().len; if (ch.length) { this.room._docDirty = true; if (!this.t) this.t = setTimeout(() => this.flush(), 30); this.room.emit('doc', { changes: ch, by, local: by === 'host', initial: false }); } return refused;
  }
  flush() {
    clearTimeout(this.t); this.t = 0; const L = this.out; this.out = []; if (!L.length || this.room._over) return; const later = new Set(); let all = false;
    for (let i = L.length - 1; i >= 0; i--) { const o = L[i], k = o[1]; if (all || later.has(k)) { if (o[0] !== 'n') { o[0] = 'n'; o[1] = ''; o[2] = o[3] = null; this.logLen -= o.len - 60; o.len = 60; } } else if (o[0] === 'c') all = true; else if (o[0] !== 'a') later.add(k); }
    this.room._pub({ t: 'doc', di: this.id, from: this.d - L.length + 1, ops: L });
  }
  /** osoba dołączyła albo coś jej umknęło: brakujące zmiany, a gdy to za dużo – cały dokument */
  sync(p, di, d) {
    if (p.syncing) return; this.flush(); const from = d + 1, start = this.d - this.log.length + 1; let q;
    if (di === this.id && from >= start) { if (d >= this.d) return; q = p.out.add({ t: 'doc', di, from, ops: this.log.slice(from - start) }, 60000); }
    else { if (!this.snap || this.snap.id !== this.id || this.snap.d + 1 < start) this.snap = { id: this.id, d: this.d, raw: JSON.stringify({ t: 'snap', di: this.id, d: this.d, e: [...this.m] }) }; const x = this.snap; q = p.out.add(x.raw.length > BIG ? { t: 'snap' } : JSON.parse(x.raw), 60000, x.raw); }
    const mark = (p.syncing = {}), end = () => { if (p.syncing === mark) p.syncing = null; }; q.then(end, end);
  }
}
const docChange = (m, op) => { const c = { key: op[1], value: m.get(op[1]), by: op[4] }; if (op[0] === 'a') { c.append = op[2]; c.field = op[3]; } if (op[0] === 'c') c.clear = true; return c; };
class GuestDoc extends Doc {
  constructor(room) { super(room); this.base = new Map(); this.hold = new Map(); this.pend = []; this.queue = []; this.ready = false; this.gapAt = 0; this.want = 0; }
  get canEdit() { return !!(this.room.me && this.room.me.role === 'edit'); }
  /** zmiany jeszcze niepotwierdzone przez prowadzącego */
  get unsaved() { return this.queue.length + this.pend.reduce((n, b) => n + b.ops.length, 0); }
  _do(ops) {
    if (this.room._over || !this.canEdit) { this.room.emit('refused', { code: this.room._over ? this.room.status : 'readonly' }); return false; } for (const o of ops) if (!docOpOk(o)) throw new RoomError('invalid'); const ch = [];
    for (const o of ops) { if (!docApply(this.m, o)) continue; ch.push(docChange(this.m, [...o.slice(0, 2), o[2], o[3], this.room.id])); this.merge(o); } if (ch.length) { this.room.emit('doc', { changes: ch, by: this.room.id, local: true, initial: false }); this.pump(); } return true;
  }
  /** łączy zmiany czekające na wysłanie: z serii ruchów zostaje ostatni, dopisywane punkty idą razem */
  merge(o) {
    const Q = this.queue, [t, k] = o; if (t === 'c') { this.queue = [o]; return; } if (t !== 'a') { this.queue = Q.filter(x => x[0] === 'c' || x[1] !== k); this.queue.push(o); return; }
    for (let i = Q.length - 1; i >= 0; i--) { const x = Q[i]; if (x[0] !== 'c' && x[1] === k) { if (x[0] === 'a' && x[3] === o[3]) { Q[i] = ['a', k, x[2].concat(o[2]), o[3]]; return; } if (x[0] === 's') { const m = new Map([[k, x[2]]]); if (docApply(m, o)) { Q[i] = ['s', k, m.get(k)]; return; } } break; } } Q.push(o);
  }
  /** jedna partia w drodze naraz: zachowuje kolejność, a przy wolnej sieci sama zwalnia */
  pump() {
    if (this.fly || this.pt || !this.queue.length || this.room._over) return; const wait = 40 - (Date.now() - (this.sentAt || 0)); if (wait > 0) { this.pt = setTimeout(() => { this.pt = 0; this.pump(); }, wait); return; }
    const b = { id: b64(rnd(6)), ops: this.queue, till: Infinity }; this.queue = []; this.pend.push(b); this.fly = b; this.sentAt = Date.now();
    this.room._out.add({ t: 'edit', b: b.id, ops: b.ops }).then(v => { this.fly = null; b.till = v.d; if (v.no) this.room.emit('refused', { code: ERR[v.no] ? v.no : 'invalid', detail: v.no }); if (this.d >= b.till) this.settle(b); this.pump(); }, e => { this.fly = null; if (e.code === 'readonly') { const q = { ops: this.queue }; this.queue = []; this.settle(b, q); } else this.settle(b); if (!this.room._over) this.room.emit('refused', { code: e.code, detail: e.detail }); this.pump(); });
  }
  settle(...B) { const K = new Set(); let all = false; for (const b of B) { const i = this.pend.indexOf(b); if (i >= 0) this.pend.splice(i, 1); else if (b.id) continue; for (const o of b.ops) { if (o[0] === 'c') all = true; K.add(o[1]); } } this.redraw(all ? null : K, 'host'); }
  /** widok = stan prowadzącego + własne niepotwierdzone zmiany */
  view(k) { const m = new Map(); if (this.base.has(k)) m.set(k, this.base.get(k)); for (const L of [...this.pend.map(b => b.ops), this.queue]) for (const o of L) if (o[0] === 'c' || o[1] === k) docApply(m, o); return m.get(k); }
  redraw(K, by) { const ch = []; if (!K) { K = new Set([...this.m.keys(), ...this.base.keys()]); for (const b of this.pend) for (const o of b.ops) K.add(o[1]); } for (const k of K) { if (!k) continue; const v = this.view(k), o = this.m.get(k); if (v === o || (v !== undefined && o !== undefined && JSON.stringify(v) === JSON.stringify(o))) continue; if (v === undefined) this.m.delete(k); else this.m.set(k, v); ch.push({ key: k, value: v, by }); } if (ch.length) this.room.emit('doc', { changes: ch, by, local: false, initial: false }); }
  /** co ma prowadzący (z każdej jego wiadomości); po krótkiej chwili bez uzupełnienia prosimy o brakujące zmiany */
  head(di, d) { if (di !== this.id) { if (!d) { this.id = di; this.d = 0; this.base.clear(); this.hold.clear(); this.ready = true; this.redraw(null, 'host'); } else { this.want = 1; this.ready = false; } } else if (d > this.d) { if (!this.gapAt) this.gapAt = Date.now(); } else { this.gapAt = 0; this.want = 0; this.ready = true; } }
  tick(now, busyAt) { if (!this.want && this.gapAt && now - this.gapAt > 600 && now - busyAt > 1200) this.want = 1; if (this.want && now - (this.askAt || 0) > 2500 && now - (this.partAt || 0) > 2500) { this.askAt = now; this.room._ping(true); } }
  got(m) {
    if (m.t === 'snap') {
      if (m.di === this.id && m.d <= this.d) return; const first = !this.ready; this.id = m.di; this.d = m.d; this.base = new Map(m.e); for (const k of this.hold.keys()) if (k <= m.d) this.hold.delete(k); this.want = this.gapAt = 0; this.ready = true; for (const b of [...this.pend]) if (b.till <= m.d) this.pend.splice(this.pend.indexOf(b), 1);
      if (first) { this.m = new Map(); const K = new Set(this.base.keys()); for (const L of [...this.pend.map(b => b.ops), this.queue]) for (const o of L) K.add(o[1]); for (const k of K) { const v = k && this.view(k); if (v) this.m.set(k, v); } this.room.emit('doc', { changes: [...this.m].map(([key, value]) => ({ key, value, by: 'host' })), by: 'host', local: false, initial: true }); } else this.redraw(null, 'host'); return this.drain();
    }
    if (m.di !== this.id) return this.head(m.di, m.from + m.ops.length - 1); m.ops.forEach((o, i) => { const n = m.from + i; if (n > this.d && this.hold.size < 20000) this.hold.set(n, o); }); this.drain();
  }
  drain() {
    const ch = [], K = new Set(); let all = false, o; while ((o = this.hold.get(this.d + 1))) {
      this.hold.delete(++this.d); docApply(this.base, o); let mine = false; if (o[5]) { const b = this.pend.find(x => x.id === o[5]); if (b) { this.pend.splice(this.pend.indexOf(b), 1); for (const x of b.ops) { K.add(x[1]); if (x[0] === 'c') all = true; } } mine = o[4] === this.room.id; } if (o[0] === 'n') continue; if (o[0] === 'c') all = true;
      if (!mine && !all && !K.has(o[1]) && !this.pend.length && !this.queue.length) { docApply(this.m, o); ch.push(docChange(this.m, o)); } else K.add(o[1]);
    }
    for (const b of [...this.pend]) if (b.till <= this.d) { this.pend.splice(this.pend.indexOf(b), 1); for (const x of b.ops) { K.add(x[1]); if (x[0] === 'c') all = true; } }
    this.gapAt = this.hold.size ? this.gapAt || Date.now() : 0; if (ch.length) this.room.emit('doc', { changes: ch, by: ch.every(c => c.by === ch[0].by) ? ch[0].by : '', local: false, initial: false }); if (K.size || all) this.redraw(all ? null : K, 'host');
  }
}

/* ============ WebRTC: jedna oferta i jedna odpowiedź, bez dosyłania kandydatów ============ */
function gather(pc, ms = 1500) { return new Promise(r => { if (pc.iceGatheringState === 'complete') return r(); const t = setTimeout(r, ms); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }); }); }
const hasRtc = () => typeof RTCPeerConnection !== 'undefined';
const dcOpen = p => !!(p.dc && p.dc.readyState === 'open' && p.pc && p.pc.connectionState === 'connected' && p.dc.bufferedAmount < 1 << 20);
function dcSend(p, frame) { try { for (const c of split(frame)) p.dc.send(c); return true; } catch (e) { return false; } }
function rtcClose(p) { const { pc, dc } = p; p.pc = p.dc = null; try { dc && dc.close(); } catch (e) { } try { pc && pc.close(); } catch (e) { } }

/* ============ pamięć przeglądarki ============ */
function stores(o) {
  if (o.storage === null) return { tab: null, dev: null }; if (o.storage) return { tab: o.storage, dev: o.storage };
  const g = n => { try { const s = globalThis[n]; s.getItem('x'); return s; } catch (e) { return null; } }; if (typeof window === 'undefined') return { tab: null, dev: null };
  return { tab: g('sessionStorage'), dev: g('localStorage') };
}
const load = (s, k) => { try { const v = s && JSON.parse(s.getItem(k)); if (v && v.exp > Date.now()) return v; if (v) s.removeItem(k); } catch (e) { } return null; };
const save = (s, k, v) => { if (!s) return false; try { s.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const drop = (s, k) => { try { s && s.removeItem(k); } catch (e) { } };

/* ============ pseudonimy ============ */
const ADJ = {
  pl: 'Turkusowa Bursztynowa Malinowa Miętowa Cytrynowa Błękitna Szmaragdowa Koralowa Liliowa Złota Srebrna Rubinowa Waniliowa Kakaowa Morelowa Szafirowa Zamyślona Wesoła Spokojna Dzielna Bystra Ciekawska Uważna Pogodna Gwiezdna Księżycowa Słoneczna Leśna Górska Morska Wodna Śnieżna Wiosenna Jesienna Poranna Wieczorna Muzykalna Kosmiczna Polarna Tropikalna Aksamitna Piegowata Kudłata Zwinna Cicha Odważna Pomysłowa Rozważna'.split(' '),
  en: 'Turquoise Amber Raspberry Minty Lemon Azure Emerald Coral Lilac Golden Silver Ruby Vanilla Cocoa Apricot Sapphire Thoughtful Merry Calm Brave Bright Curious Attentive Cheerful Starry Lunar Sunny Forest Mountain Marine River Snowy Spring Autumn Morning Evening Musical Cosmic Polar Tropical Velvet Freckled Fluffy Nimble Quiet Bold Inventive Careful'.split(' '),
};
function makeNick(taken, lang) { const L = ADJ[lang === 'en' ? 'en' : 'pl'], f = a => (lang === 'en' ? a + ' Capybara' : 'Kapibara ' + a); const free = L.map(f).filter(n => !taken.has(n)); if (free.length) return free[Math.floor(Math.random() * free.length)]; for (let i = 2; ; i++) { const n = f(L[Math.floor(Math.random() * L.length)]) + ' ' + i; if (!taken.has(n)) return n; } }

/* ============ kod QR (z CappyCad) ============ */
const QR = (() => {
const ECL = { L: 0, M: 1, Q: 2, H: 3 };
const FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
// [poziom][wersja] — liczba bajtów korekcji na blok i liczba bloków
const ECC_PER_BLOCK = [
  [
    -1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  [
    -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  ],
  [
    -1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  [
    -1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
];
const NUM_BLOCKS = [
  [
    -1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19,
    19, 20, 21, 22, 24, 25,
  ],
  [
    -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31,
    33, 35, 37, 38, 40, 43, 45, 47, 49,
  ],
  [
    -1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43,
    45, 48, 51, 53, 56, 59, 62, 65, 68,
  ],
  [
    -1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48,
    51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
  ],
];

function rawModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}
const dataCodewords = (ver, e) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[e][ver] * NUM_BLOCKS[e][ver];

// --- Reed-Solomon w GF(256), wielomian 0x11d
function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}
function rsDivisor(deg) {
  const r = new Array(deg).fill(0);
  r[deg - 1] = 1;
  let root = 1;
  for (let i = 0; i < deg; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMul(r[j], root);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    root = gfMul(root, 2);
  }
  return r;
}
function rsRemainder(data, div) {
  const r = new Array(div.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    div.forEach((c, i) => (r[i] ^= gfMul(c, f)));
  }
  return r;
}

function alignmentPositions(ver) {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let p = ver * 4 + 10; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function qrMatrix(text, level = 'M') {
  const lv = ECL[level] !== undefined ? level : 'M';
  const e = ECL[lv];
  const bytes = [...new TextEncoder().encode(String(text ?? ''))];
  // najmniejsza wersja, która mieści dane
  let ver = 1;
  for (; ver <= 40; ver++) {
    const cc = ver < 10 ? 8 : 16;
    if (4 + cc + bytes.length * 8 <= dataCodewords(ver, e) * 8) break;
  }
  if (ver > 40) throw new Error('Za dużo tekstu na kod QR (maks. ok. 2900 znaków)');
  const cap = dataCodewords(ver, e) * 8;
  // strumień bitów
  const bits = [];
  const put = (v, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
  };
  put(4, 4); // tryb bajtowy
  put(bytes.length, ver < 10 ? 8 : 16);
  bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // bloki + korekcja błędów, przeplatanie
  const nb = NUM_BLOCKS[e][ver],
    eccLen = ECC_PER_BLOCK[e][ver];
  const raw = Math.floor(rawModules(ver) / 8);
  const nShort = nb - (raw % nb),
    shortLen = Math.floor(raw / nb);
  const div = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const len = shortLen - eccLen + (i < nShort ? 0 : 1);
    const dat = data.slice(k, k + len);
    k += len;
    const ecc = rsRemainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const final = [];
  for (let i = 0; i < blocks[0].length; i++)
    blocks.forEach((b, j) => {
      if (i !== shortLen - eccLen || j >= nShort) final.push(b[i]);
    });

  // matryca
  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, d) => {
    mod[y][x] = d;
    fn[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)),
          x = cx + dx,
          y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
      }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  const al = alignmentPositions(ver);
  al.forEach((ax, i) =>
    al.forEach((ay, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  const drawFormat = mask => {
    const d = (FORMAT_BITS[lv] << 3) | mask;
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412;
    const bit = i => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0); // rezerwacja miejsc
  if (ver >= 7) {
    let r = ver;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (ver << 12) | r;
    for (let i = 0; i < 18; i++) {
      const v = ((b >>> i) & 1) === 1,
        a = size - 11 + (i % 3),
        c = Math.floor(i / 3);
      set(a, c, v);
      set(c, a, v);
    }
  }
  // dane zygzakiem
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? size - 1 - vert : vert;
        if (!fn[y][x] && i < final.length * 8) {
          mod[y][x] = ((final[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
  }
  // wybór maski o najmniejszej karze
  const applyMask = m => {
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[m](x, y)) mod[y][x] = !mod[y][x];
  };
  let best = 0,
    bestPen = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(m);
    drawFormat(m);
    const p = penalty(mod, size);
    if (p < bestPen) {
      bestPen = p;
      best = m;
    }
    applyMask(m);
  }
  applyMask(best);
  drawFormat(best);
  return { size, version: ver, mask: best, get: (x, y) => x >= 0 && y >= 0 && x < size && y < size && mod[y][x] };
}

function penalty(mod, size) {
  let p = 0,
    dark = 0;
  const line = get => {
    let run = 1,
      s = 0,
      seq = '';
    for (let i = 0; i < size; i++) {
      const v = get(i);
      seq += v ? '1' : '0';
      if (i > 0) {
        if (v === get(i - 1)) {
          run++;
          if (run === 5) s += 3;
          else if (run > 5) s++;
        } else run = 1;
      }
    }
    const pad = '0000' + seq + '0000';
    for (let k = pad.indexOf('1011101'); k >= 0; k = pad.indexOf('1011101', k + 1)) {
      if (pad.slice(k - 4, k) === '0000' || pad.slice(k + 7, k + 11) === '0000') s += 40;
    }
    return s;
  };
  for (let y = 0; y < size; y++) p += line(x => mod[y][x]);
  for (let x = 0; x < size; x++) p += line(y => mod[y][x]);
  for (let y = 0; y < size - 1; y++)
    for (let x = 0; x < size - 1; x++) {
      const c = mod[y][x];
      if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
    }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (mod[y][x]) dark++;
  p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  return p;
}

return { qrMatrix };
})();

/* ============ adresowanie i dołączanie ============ */
const formatCode = c => (c ? c.slice(0, 4) + '-' + c.slice(4) : '');
/** z linku, treści kodu QR albo wpisanego kodu robi { code, fp }; null, gdy to nie kod */
function parseJoin(text) {
  const s = String(text || '').trim(), m = /[#&?]kr=([0-9A-Za-z]{8})(?:\.([\w-]{22}))?(?![\w-])/.exec(s); const code = (m ? m[1] : s.replace(/[\s\-–—_.·]/g, '')).toUpperCase();
  return code.length === 8 && [...code].every(c => ALPHA.includes(c)) ? { code, fp: (m && m[2]) || '' } : null;
}
const directAad = (dir, tag, topic) => cat(Uint8Array.from([T.DIRECT, dir]), tag, enc.encode(topic));
const pubAad = (ep, topic) => cat(Uint8Array.from([T.PUB, ep]), enc.encode(topic));
const stampMsg = (type, topic, body) => cat(Uint8Array.from([type]), enc.encode(topic), body);
const jbytes = o => enc.encode(JSON.stringify(o));
const options = o => { const r = Object.assign({}, DEFAULTS, o || {}); if (o && o.storage !== undefined) r.storage = o.storage; if (!r.brokers || !r.brokers.length) r.brokers = DEFAULTS.brokers; return r; };

/* =====================================================================================================
   PROWADZĄCY
   ===================================================================================================== */
class Host extends Emitter {
  constructor(o) {
    super(); this.role = 'host'; this.opts = o; this.status = 'connecting'; this._q = serial(); this._people = new Map(); this._byTag = new Map(); this._pend = new Map(); this._banned = new Set();
    this._state = null; this._teams = []; this._teamMode = 'host'; this._locked = false; this._rev = { s: 0, r: 0, v: 0 }; this._dirty = new Set(); this._round = null; this._next = 1; this._hostData = null;
    this._seen = new Seen(6000); this._join = new Joiner(300); this._boot = rnd(8); this._bootAt = Date.now(); this._beatAt = 0; this._n = 0; this.persisted = true; this._role = o.role; this._casts = new Map(); this.doc = new HostDoc(this);
  }
  static async create(opts) {
    const bad = support(); if (bad) throw new RoomError(bad); const h = new Host(options(opts));
    do { h._sign = await S().generateKey(DS, true, ['sign', 'verify']); h._signPub = await rawPub(h._sign.publicKey); h.code = await codeOf(h._signPub); } while (UGLY.test(h.code));
    h._dh = await S().generateKey(EC, true, ['deriveBits']); h._gk = rnd(32); h._ep = 1; await h._start(); return h;
  }
  /** pokój założony wcześniej w tej karcie (po odświeżeniu); null, gdy go nie ma */
  static async resume(opts) {
    const o = options(opts), s = load(stores(o).tab, 'kapiroom.host.' + o.app); if (!s) return null; const bad = support(); if (bad) throw new RoomError(bad); const h = new Host(o);
    const imp = async (j, alg, a, b) => ({ privateKey: await S().importKey('jwk', j[0], alg, true, a), publicKey: await S().importKey('jwk', j[1], alg, true, b) });
    h._sign = await imp(s.sign, DS, ['sign'], ['verify']); h._dh = await imp(s.dh, EC, ['deriveBits'], []); h._signPub = await rawPub(h._sign.publicKey); h._gk = unb64(s.gk); h._ep = s.ep; h.code = s.code;
    h._state = s.state; h._teams = s.teams; h._teamMode = s.teamMode; h._locked = s.locked; h._next = s.next; h._hostData = s.hostData; h._banned = new Set(s.banned); for (const k of 'srv') h._rev[k] = s.rev[k] + 1;
    for (const x of s.people) { const p = h._mk(x); h._people.set(p.id, p); h._byTag.set(p.tag, p); }
    if (s.round) h._round = Object.assign({}, s.round, { votes: new Map(s.round.votes), voted: new Set(s.round.voted), validate: null });
    h._role = s.role || o.role; const d = o.saveDoc && load(stores(o).tab, 'kapiroom.doc.' + o.app); if (d && d.code === s.code) { h.doc.m = new Map(d.e); for (const [k, v] of d.e) { const n = JSON.stringify(v).length; h.doc.len.set(k, n); h.doc.total += n; } h.doc.d = 1; } // nowy identyfikator dokumentu: wszyscy pobiorą go od nowa
    await h._start(); return h;
  }
  async _start() {
    const o = this.opts; this._topic = await topicOf(this.code); this._dhPub = await rawPub(this._dh.publicKey); this._gkey = await aes(this._gk); this._fp = await fpOf(this._signPub); this._store = stores(o).tab;
    this.net = new Net(o, [this._topic + '/h'], (t, b) => this._in(b), () => this._netState());
    try { await netReady(this.net); } catch (e) { this.net.close(); throw e; }
    this.status = 'connected'; this._stop = ticker(200, () => this._tick()); this._onHide = () => { if (this._docDirty) this._saveDoc(); this._persist(); }; if (typeof window !== 'undefined') window.addEventListener('pagehide', this._onHide);
    await this._stamp(T.BOOT, 0); setTimeout(() => this._stamp(T.BOOT, 0), 1500); setTimeout(() => this._stamp(T.BOOT, 0), 4500); this._persist();
  }
  _netState() { if (this._over) return; const s = this.net.up ? 'connected' : 'reconnecting'; if (this.status === 'connecting') return; if (s !== this.status) { this.status = s; this.emit('status', s); } if (this.net.up) { this._stamp(T.BOOT, 0); this._beatAt = 0; } }

  /* ---- wysyłanie ---- */
  /** podpisany znacznik: „prowadzący wrócił” (BOOT) albo „koniec pokoju” (END) */
  _stamp(type) {
    if (this._over && type !== T.END) return; const at = u64(type === T.END ? Date.now() : this._bootAt), body = cat(this._boot, at);
    return this._q(async () => { const sig = new Uint8Array(await S().sign(SG, this._sign.privateKey, stampMsg(type, this._topic, body))); const f = cat(Uint8Array.from([type]), body, sig); this.net.pub(this._topic + '/a', f); if (type === T.BOOT) this.net.pub(this._topic + '/h', f); else for (const p of this._people.values()) if (dcOpen(p)) dcSend(p, f); });
  }
  _direct(p, msg, both, sess = p.sess, relay) {
    if (!sess) return; this._q(async () => { // bez return: czekanie na tę samą kolejkę z jej wnętrza zablokowałoby pokój
      msg = Object.assign({ n: ++sess.n }, msg); const tag = unhex(p.tag), frame = cat(Uint8Array.from([T.DIRECT]), tag, await seal(sess.keys.down, directAad(1, tag, this._topic), jbytes(msg)));
      if (!relay && dcOpen(p) && p.sess === sess && dcSend(p, frame) && !both) return; this._spread(this._topic + '/' + p.tag, frame);
    });
  }
  /** duże ramki przez przekaźnik rozkładamy w czasie, żeby nie zapchać brokera ani głosów czekających za nimi */
  _spread(topic, frame) { const L = [...split(frame)]; const go = () => { if (this._over) return; for (const c of L.splice(0, 8)) this.net.pub(topic, c); if (L.length) setTimeout(go, 25); }; go(); }
  get _head() { return Object.assign({ d: this.doc.d, di: this.doc.id }, this._rev); }
  /** do wszystkich jedną wiadomością: szyfrowaną kluczem grupy i podpisaną, więc nikt z uczestników jej nie podrobi */
  _pub(msg) {
    if (!this._people.size) return; this._q(async () => {
      const body = jbytes(Object.assign({ b: b64(this._boot), now: Date.now(), h: this._head }, msg)), aad = pubAad(this._ep, this._topic); const sig = new Uint8Array(await S().sign(SG, this._sign.privateKey, cat(aad, body)));
      const frame = cat(Uint8Array.from([T.PUB, this._ep]), await seal(this._gkey, aad, cat(sig, body))); let relay = false; for (const p of this._people.values()) if (!(p.on && dcOpen(p) && dcSend(p, frame))) relay = true;
      if (relay) this._spread(this._topic + '/a', frame);
    });
  }
  _touch(k) { if (k.length === 1) this._rev[k]++; this._dirty.add(k); if (!this._ft) this._ft = setTimeout(() => this._flush(), k === 'r' ? 150 : 25); this._dirtySave = true; }
  _touchP(p) { p.rev++; this._touch('p:' + p.id); }
  _part(k) { return [this._rev[k], k === 's' ? this._state : k === 'r' ? this._rosterPub() : this._roundPub()]; }
  _partP(p) { return [p.rev, { me: { id: p.id, nick: p.nick, want: p.want, team: p.team, pilot: p.pilot, role: this._roleOf(p) }, data: p.data, vote: p.vote }]; }
  _roleOf(p) { return p.role || this._role; }
  _flush() {
    clearTimeout(this._ft); this._ft = 0; if (this._over) return; const pub = {}; let any = false;
    for (const k of this._dirty) { if (k.length === 1) { pub[k] = this._part(k); any = true; } else { const p = this._people.get(k.slice(2)); if (p && p.sess) this._direct(p, { t: 'parts', p: { p: this._partP(p) } }); } }
    this._dirty.clear(); if (any) this._pub({ t: 'pub', p: pub });
  }
  _rosterPub() {
    const L = [...this._people.values()].filter(p => !p.pilot), o = { n: L.filter(p => p.on).length, locked: this._locked, choose: this._teamMode === 'choose', teams: this._teams.map(t => Object.assign({}, t, { n: L.filter(p => p.team === t.id).length })) };
    if (this.opts.roster === 'full') o.people = L.map(p => ({ id: p.id, nick: p.nick, team: p.team, on: p.on })); return o;
  }

  /* ---- odbieranie ---- */
  _in(b, from) { if (this._over || (this._load = (this._load || 0)) > 4000) return; this._load++; this._q(async () => { this._load--; await this._frame(b, from); }); }
  async _frame(b, from) {
    b = this._join.put(b); if (!b || this._over) return;
    if (b[0] === T.WHO && b.length === 67) return this._who(b.slice(2)); // b[1] to protokół pytającego; niezgodność rozpozna on sam
    if (b[0] === T.BOOT && b.length === 81) { const at = rd64(b.slice(9, 17)); if (same(b.subarray(1, 9), this._boot) || at < this._bootAt) return; if (await S().verify(SG, this._sign.publicKey, b.slice(17), stampMsg(T.BOOT, this._topic, b.slice(1, 17)))) this._finish('replaced'); return; }
    if (b[0] !== T.DIRECT || b.length < 40) return; const tb = b.slice(1, 9), tag = hex(tb); if (from && from.tag !== tag) return; if (this._seen.has(b64(b.subarray(9, 21)))) return;
    const p = this._byTag.get(tag), pend = this._pend.get(tag), aad = directAad(0, tb, this._topic);
    for (const sess of [p && p.sess, pend]) {
      if (!sess) continue; const pt = await unseal(sess.keys.up, aad, b.slice(9)); if (!pt) continue; let m; try { m = JSON.parse(dec.decode(pt)); } catch (e) { return; }
      if (m.t === 'join') return this._admit(tag, sess, m, sess === pend); if (sess === pend) return; if (m.t !== 'bye' && !sess.win.ok(m.n)) return; return this._recv(p, m, pt.length);
    }
  }
  /** ktoś pyta o pokój: odpowiadamy kluczami podpisanymi kluczem, którego skrótem jest kod pokoju */
  async _who(pub) {
    const tb = (await sha(pub)).slice(0, 8), tag = hex(tb); let e = this._pend.get(tag);
    if (!e || Date.now() - e.at > 15000) {
      const sid = rnd(16), keys = await pairKeys(this._dh.privateKey, pub, sid, pub, this._dhPub); const sig = new Uint8Array(await S().sign(SG, this._sign.privateKey, cat(enc.encode('KapiRoom/host' + this._topic), Uint8Array.from([PROTO]), this._dhPub, sid, pub))), info = await seal(keys.down, enc.encode('info'), jbytes({ a: this.opts.app, v: VERSION }));
      e = { at: Date.now(), sid, keys, pub, n: 0, win: new Window(), frame: cat(Uint8Array.from([T.HOST, PROTO]), this._signPub, this._dhPub, sid, sig, info) }; if (this._pend.size > 300) this._pend.delete(this._pend.keys().next().value); this._pend.set(tag, e);
    }
    this.net.pub(this._topic + '/' + tag, e.frame);
  }
  _mk(x) { return Object.assign({ role: '', pilot: false, team: null, want: '', data: null, vote: null, on: false, rev: 1, uids: [], rate: 60, rateAt: Date.now(), out: null, via: 'relay' }, x); }
  _admit(tag, sess, m, fresh) {
    const no = why => this._direct({ tag }, { t: 'no', why }, false, sess, true); if (this._banned.has(b64(sess.pub))) return no('kicked'); let p = this._byTag.get(tag), known = !!p;
    if (!p) {
      if (this._locked) return no('locked'); if (this._people.size >= this.opts.max) return no('full');
      p = this._mk({ id: 'p' + this._next++, pub: b64(sess.pub), tag }); this._people.set(p.id, p); this._byTag.set(tag, p); const want = cleanText(m.nick, 24);
      p.nick = this.opts.nicks === 'free' && want ? this._unique(want) : makeNick(this._nicks(), this.opts.lang); if (this.opts.nicks === 'approve' && want) p.want = want;
      if (this._teamMode === 'auto' && this._teams.length) p.team = this._smallest();
    }
    if (fresh) { if (p.sess && p.inst !== m.inst) this._direct(p, { t: 'replaced' }, true, p.sess); rtcClose(p); p.sess = sess; p.inst = m.inst; p.ver = String(m.v || '').slice(0, 12); p.asm = null; this._pend.delete(tag); p.rtcTry = 0; p.rtcOk = !!m.rtc; }
    if (!p.out) p.out = new Outbox((msg, again) => this._direct(p, msg, again)); const was = p.on; p.on = true; p.seen = Date.now(); this._touch('r');
    this._direct(p, { t: 'welcome', id: p.id, gk: b64(this._gk), ep: this._ep, b: b64(this._boot), at: this._bootAt, now: Date.now(), h: this._head, max: this.opts.maxMessage, p: { s: this._part('s'), r: this._part('r'), v: this._part('v'), p: this._partP(p) } }, false, sess, true);
    p.out.again(); if (fresh && p.rtcOk) this._rtc(p); if (!known) this.emit('join', this._view(p)); else if (!was) this.emit('back', this._view(p)); this.emit('people', this.people);
  }
  _recv(p, m, size) {
    p.seen = Date.now(); if (m.t === 'bye') { rtcClose(p); return this._off(p); } if (!p.on) { p.on = true; this._touch('r'); this.emit('back', this._view(p)); this.emit('people', this.people); }
    if (m.t === 'ping') { const o = {}, h = m.h || {}; for (const k of 'srv') if (h[k] !== this._rev[k]) o[k] = this._part(k); if (h.p !== p.rev) o.p = this._partP(p); if (m.w && p.out) this.doc.sync(p, m.w[0], m.w[1]); const r = { t: 'parts', p: o, now: Date.now(), h: this._head }; if (m.e !== this._ep) { r.gk = b64(this._gk); r.ep = this._ep; } return this._direct(p, r, m.x); }
    if (m.t === 'rtc') { if (p.pc && p.pc.signalingState === 'have-local-offer' && m.d && m.d.type === 'answer') return p.pc.setRemoteDescription(m.d).catch(() => { }); return; }
    if (m.t === 'ack') return p.out.ack(m); if (m.t === 'cast') return this._gotCast(p, m, size); if (!m.u) return; if (m.t === 'pc') { p.asm = p.asm || new Pieces(this.opts.maxEdit); const e = p.asm.put(m); return this._direct(p, Object.assign({ t: 'ack', u: m.u }, e && { e })); }
    const old = p.uids.find(x => x[0] === m.u); if (old) return this._direct(p, Object.assign({ t: 'ack', u: m.u }, old[1]), true); // powtórka: odpowiedź ta sama, skutek tylko raz
    const now = Date.now(); p.rate = Math.min(60, p.rate + (now - p.rateAt) / 40); p.rateAt = now; if (p.rate < 1) return; p.rate--; // zalewanie wiadomościami
    let a; try { if (m.t === 'asm') { const j = p.asm && p.asm.take(m.u); if (j == null) return this._direct(p, { t: 'ack', u: m.u, e: 'again' }); size = j.length; m = Object.assign(JSON.parse(j), { u: m.u }); } if (size > (m.t === 'edit' ? this.opts.maxEdit : this.opts.maxMessage) + 1000) throw new RoomError('too-big'); const v = this._handle(p, m); a = v === undefined ? {} : { v: clone(v) }; } catch (e) { a = { e: ERR[e.code] ? e.code : 'invalid', v: e.code ? e.detail : String((e && e.message) || '') }; }
    p.uids.push([m.u, a]); if (p.uids.length > 30) p.uids.shift(); this._dirtySave = true; this._direct(p, Object.assign({ t: 'ack', u: m.u }, a));
  }
  _handle(p, m) {
    if (m.t === 'vote') return this._vote(p, m);
    if (m.t === 'nick') { const want = cleanText(m.v, 24); if (m.v === null || !want) { p.want = ''; if (m.v === null) p.nick = makeNick(this._nicks(), this.opts.lang); } else if (this.opts.nicks === 'free') p.nick = this._unique(want, p); else if (this.opts.nicks === 'approve') p.want = want; else throw new RoomError('invalid'); this._touchP(p); this._touch('r'); this.emit('people', this.people); return p.nick; }
    if (m.t === 'team') { if (this._teamMode !== 'choose' || !this._teams.some(t => t.id === m.v)) throw new RoomError('invalid'); this.setTeam(p.id, m.v); return; }
    if (m.t === 'msg') { let out, err; this.emit('message', { from: p.id, person: this._view(p), type: String(m.k), data: m.d, reply: v => { out = v; }, reject: v => { err = v || 'invalid'; } }); if (err) throw new RoomError(ERR[err] ? err : 'invalid', ERR[err] ? undefined : err); return out; }
    if (m.t === 'edit') { if (this._roleOf(p) !== 'edit') throw new RoomError('readonly'); if (!Array.isArray(m.ops) || m.ops.length > 5000 || !m.ops.every(docOpOk)) throw new RoomError('invalid'); const no = this.doc.commit(m.ops.map(o => o.slice(0, 4)), p.id, String(m.b).slice(0, 12), p); return no ? { d: this.doc.d, no } : { d: this.doc.d }; }
    throw new RoomError('invalid');
  }
  /** ulotny sygnał (np. kursor): bez potwierdzeń, liczy się tylko ostatni */
  _gotCast(p, m, size) { const now = Date.now(); if (size > 4000 || now - (p.castAt || 0) < 25) return; p.castAt = now; const k = String(m.k).slice(0, 40); this.emit('cast', { from: p.id, person: this._view(p), type: k, data: m.d }); if (this.opts.casts === 'all' && this._roleOf(p) === 'edit') this._castOut(p.id, k, m.d); }
  _castOut(from, k, d) { this._casts.set(from + ' ' + k, [from, k, d]); if (!this._ct) this._ct = setTimeout(() => { this._ct = 0; const c = [...this._casts.values()]; this._casts.clear(); if (!this._over) this._pub({ t: 'cast', c }); }, 60); }
  _off(p) { if (!p.on) return; p.on = false; p.via = 'relay'; this._touch('r'); this.emit('gone', this._view(p)); this.emit('people', this.people); }
  async _rtc(p) {
    if (!this.opts.rtc || !hasRtc() || this.opts.local || this._over) return; rtcClose(p); p.rtcTry++; p.rtcAt = Date.now(); const sess = p.sess;
    try {
      const pc = p.pc = new RTCPeerConnection({ iceServers: this.opts.ice }), dc = p.dc = pc.createDataChannel('kr', { ordered: true }); dc.binaryType = 'arraybuffer';
      dc.onopen = () => { if (p.dc !== dc) return; p.via = 'p2p'; p.rtcTry = 0; this.emit('people', this.people); }; dc.onmessage = e => { if (e.data instanceof ArrayBuffer) this._in(new Uint8Array(e.data), p); };
      const down = () => { if (p.pc !== pc) return; rtcClose(p); p.via = 'relay'; p.rtcAt = Date.now(); this.emit('people', this.people); }; dc.onclose = down; pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') down(); };
      await pc.setLocalDescription(await pc.createOffer()); await gather(pc); if (p.pc === pc && p.sess === sess) this._direct(p, { t: 'rtc', d: { type: 'offer', sdp: pc.localDescription.sdp } }, false, sess, true);
    } catch (e) { rtcClose(p); }
  }
  _tick() {
    if (this._over) return; const now = Date.now(); const r = this._round; if (r && r.open && r.endsAt && now >= r.endsAt + GRACE) this.closeRound('time');
    for (const p of this._people.values()) { if (p.out) p.out.tick(p.on); if (p.on && now - p.seen > GONE) this._off(p); if (p.on && p.rtcOk && p.sess && !dcOpen(p) && p.rtcTry < 3 && now - (p.rtcAt || 0) > 20000) this._rtc(p); }
    if (now - this._beatAt >= BEAT) { this._beatAt = now; this._pub({ t: 'beat' }); } if (this._dirtySave && now - (this._saveAt || 0) > 700) this._persist(); if (this._docDirty && now - (this._docAt || 0) > Math.max(1500, this.doc.bytes / 100)) this._saveDoc();
  }
  _saveDoc() { this._docDirty = false; this._docAt = Date.now(); if (this._over || !this._store || !this.opts.saveDoc) return; this.docSaved = save(this._store, 'kapiroom.doc.' + this.opts.app, { exp: Date.now() + KEEP, code: this.code, e: this.doc.entries() }); if (!this.docSaved) drop(this._store, 'kapiroom.doc.' + this.opts.app); }
  async _persist() {
    if (this._over) return; this._dirtySave = false; this._saveAt = Date.now(); if (!this._store) return; if (!this._jwk) { const x = k => S().exportKey('jwk', k); this._jwk = { sign: [await x(this._sign.privateKey), await x(this._sign.publicKey)], dh: [await x(this._dh.privateKey), await x(this._dh.publicKey)] }; if (this._over) return; } const r = this._round;
    this.persisted = save(this._store, 'kapiroom.host.' + this.opts.app, Object.assign({
      exp: Date.now() + KEEP, code: this.code, gk: b64(this._gk), ep: this._ep, state: this._state, teams: this._teams, teamMode: this._teamMode, locked: this._locked, next: this._next, hostData: this._hostData, role: this._role, banned: [...this._banned], rev: this._rev,
      people: [...this._people.values()].map(p => ({ id: p.id, pub: p.pub, tag: p.tag, nick: p.nick, want: p.want, team: p.team, pilot: p.pilot, role: p.role, data: p.data, vote: p.vote, rev: p.rev, uids: p.uids })),
      round: r && Object.assign({}, r, { votes: [...r.votes], voted: [...r.voted], validate: undefined }),
    }, this._jwk));
  }
  _finish(why) {
    if (this._over) return; this._over = true; this.status = why; clearTimeout(this._ft); this._stop(); if (typeof window !== 'undefined') window.removeEventListener('pagehide', this._onHide); clearTimeout(this.doc.t); if (why === 'ended') { drop(this._store, 'kapiroom.host.' + this.opts.app); drop(this._store, 'kapiroom.doc.' + this.opts.app); }
    setTimeout(() => { for (const p of this._people.values()) { rtcClose(p); if (p.out) p.out.fail(why); } this.net.close(); }, why === 'ended' ? 1300 : 0); this.emit('status', why); this.emit('end', why);
  }
  _nicks() { return new Set([...this._people.values()].map(p => p.nick)); }
  _unique(n, me) { const t = new Set([...this._people.values()].filter(p => p !== me).map(p => p.nick && p.nick.toLowerCase())); let k = n; for (let i = 2; t.has(k.toLowerCase()); i++) k = n + ' ' + i; return k; }
  _smallest() { const c = new Map(this._teams.map(t => [t.id, 0])); for (const p of this._people.values()) if (c.has(p.team)) c.set(p.team, c.get(p.team) + 1); return [...c].sort((a, b) => a[1] - b[1])[0][0]; }
  _view(p) { return { id: p.id, nick: p.nick, want: p.want, team: p.team, pilot: p.pilot, role: this._roleOf(p), online: p.on, version: p.ver || '', via: dcOpen(p) ? 'p2p' : 'relay', data: p.data }; }
  _need(id) { const p = this._people.get(id); if (!p) throw new Error('CappyRoom: nie ma uczestnika ' + id); return p; }

  /* ---- API: pokój ---- */
  /** kod do pokazania na rzutniku, np. K7MX-4QTR */
  get displayCode() { return formatCode(this.code); }
  /** link do dołączenia (z odciskiem klucza prowadzącego); '' gdy aplikacja jest otwarta z dysku i nie podano joinUrl */
  get joinUrl() { const b = this.opts.joinUrl || (typeof location !== 'undefined' && /^https?:/.test(location.protocol) ? location.href.split('#')[0] : ''); return b ? b.split('#')[0] + '#kr=' + this.code + '.' + this._fp : ''; }
  /** adres do przepisania z rzutnika, bez https://; '' gdy nieznany */
  get joinAddress() { return (this.opts.joinPage || this.joinUrl).split(/[?#]/)[0].replace(/^https?:\/\//, '').replace(/\/(index\.html)?$/, ''); }
  /** kod QR z linkiem jako tekst SVG; '' gdy nie ma linku */
  qrSvg(o) { const u = this.joinUrl; return u ? qrSvg(u, o) : ''; }
  get people() { return [...this._people.values()].map(p => this._view(p)); }
  get online() { let n = 0; for (const p of this._people.values()) if (p.on && !p.pilot) n++; return n; }
  get locked() { return this._locked; }
  setLocked(v) { this._locked = !!v; this._touch('r'); }
  kick(id) {
    const p = this._need(id); this._direct(p, { t: 'kick' }, true); this._banned.add(p.pub); this._people.delete(id); this._byTag.delete(p.tag); this._pend.delete(p.tag); if (p.out) p.out.fail('kicked'); setTimeout(() => rtcClose(p), 500);
    const r = this._round; if (r && r.open && r.votes.delete(id)) r.voted.delete(id);
    this._q(async () => { this._gk = rnd(32); this._ep = (this._ep % 255) + 1; this._gkey = await aes(this._gk); }); for (const x of this._people.values()) if (x.sess) this._q(() => { this._direct(x, { t: 'parts', p: {}, gk: b64(this._gk), ep: this._ep }); }); // nowy klucz grupy: usunięte urządzenie nie odczyta dalszych wiadomości
    this._touch('r'); this.emit('people', this.people);
  }
  /** kończy pokój u wszystkich i kasuje zapis */
  async end() { if (this._over) return; await this._stamp(T.END); setTimeout(() => this._stamp(T.END), 400); setTimeout(() => this._stamp(T.END), 1000); this._finish('ended'); }

  /* ---- API: pseudonimy i drużyny ---- */
  /** zgoda na własny pseudonim uczestnika (tryb 'approve') */
  acceptNick(id) { const p = this._need(id); if (p.want) { p.nick = this._unique(p.want, p); p.want = ''; this._touchP(p); this._touch('r'); this.emit('people', this.people); } }
  rejectNick(id) { const p = this._need(id); p.want = ''; this._touchP(p); this.emit('people', this.people); }
  setNick(id, nick) { const p = this._need(id), n = cleanText(nick, 24); p.nick = n ? this._unique(n, p) : makeNick(this._nicks(), this.opts.lang); p.want = ''; this._touchP(p); this._touch('r'); this.emit('people', this.people); }
  /** telefon osoby prowadzącej: nie głosuje, nie liczy się do obecnych ani do drużyn; w zdarzeniu 'message' ma person.pilot === true */
  setPilot(id, on = true) { const p = this._need(id); p.pilot = !!on; if (on) { p.team = null; const r = this._round; if (r && r.open && r.votes.delete(id)) r.voted.delete(id); } this._touchP(p); this._touch('r'); this.emit('people', this.people); }
  get teams() { return this._rosterPub().teams; }
  /** drużyny [{ id, name, color }]; mode: 'auto' – po równo, 'choose' – uczestnik wybiera, 'host' – przydziela prowadzący */
  setTeams(teams, mode = 'auto') {
    this._teams = (teams || []).map((t, i) => ({ id: String(t.id || 't' + (i + 1)), name: cleanText(t.name, 40), color: t.color || '' })); this._teamMode = mode;
    for (const p of this._people.values()) { const old = p.team; if (!this._teams.some(t => t.id === p.team)) p.team = null; if (!p.team && !p.pilot && mode === 'auto' && this._teams.length) p.team = this._smallest(); if (old !== p.team) this._touchP(p); } this._touch('r'); this.emit('people', this.people);
  }
  setTeam(id, team) { const p = this._need(id); p.team = this._teams.some(t => t.id === team) ? team : null; this._touchP(p); this._touch('r'); this.emit('people', this.people); }
  /** losuje drużyny od nowa, po równo */
  shuffleTeams() { const L = [...this._people.values()].filter(p => !p.pilot); for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } L.forEach((p, i) => { p.team = this._teams.length ? this._teams[i % this._teams.length].id : null; this._touchP(p); }); this._touch('r'); this.emit('people', this.people); }

  /* ---- API: stan i wiadomości ---- */
  get state() { return this._state; }
  /** stan widoczny dla wszystkich; zastępuje poprzedni. Nie wkładaj tu niczego, czego uczestnik nie powinien zobaczyć. */
  setState(v) { this._state = clone(v); this._touch('s'); }
  patchState(v) { this.setState(Object.assign({}, this._state, v)); }
  /** trwałe dane jednej osoby (np. jej wynik); wracają po odświeżeniu */
  setData(id, v) { const p = this._need(id); p.data = clone(v); this._touchP(p); }
  /** jednorazowa wiadomość do jednej osoby; Promise spełnia się po potwierdzeniu odbioru */
  sendTo(id, type, data, ttl = 30000) { const p = this._need(id); if (!p.out) p.out = new Outbox((m, again) => this._direct(p, m, again)); return p.out.add({ t: 'msg', k: String(type), d: clone(data) }, ttl); }
  /** prywatne dane prowadzącego, zapisywane razem z pokojem; nie są nigdzie wysyłane */
  get hostData() { return this._hostData; }
  setHostData(v) { this._hostData = clone(v); this._dirtySave = true; }

  /* ---- API: wspólny dokument i role ---- */
  /** 'edit' albo 'view' dla jednej osoby; null przywraca rolę domyślną. Pilnuje tego prowadzący, nie przeglądarka uczestnika. */
  setRole(id, role) { const p = this._need(id); p.role = role === 'edit' || role === 'view' ? role : ''; this._touchP(p); this._dirtySave = true; this.emit('people', this.people); }
  get defaultRole() { return this._role; }
  setDefaultRole(role) { this._role = role === 'edit' ? 'edit' : 'view'; for (const p of this._people.values()) this._touchP(p); this._dirtySave = true; this.emit('people', this.people); }
  /** dodatkowa reguła dla zmian uczestników: fn(osoba, { key, type, value, old }) → true albo powód odmowy */
  setEditGuard(fn) { this.doc.guard = fn || null; }
  /** ulotny sygnał do wszystkich, np. położenie wskaźnika */
  cast(type, data) { this._castOut('host', String(type), clone(data)); }

  /* ---- API: głosowanie ---- */
  /** { question, options: [{ id, text, ... }], seconds, anonymous, pick, allowChange, autoClose, meta, validate(osoba, wybór) } */
  openRound(o) {
    if (this._round && this._round.open) this.closeRound('replaced'); const opts = (o.options || []).map((x, i) => (typeof x === 'object' ? Object.assign({}, clone(x), { id: String(x.id != null ? x.id : i) }) : { id: String(i), text: String(x) })); if (opts.length < 2 || new Set(opts.map(x => x.id)).size !== opts.length) throw new Error('CappyRoom: runda potrzebuje co najmniej dwóch odpowiedzi o różnych id');
    this._round = { id: b64(rnd(6)), question: o.question == null ? '' : clone(o.question), options: opts, open: true, startedAt: Date.now(), endsAt: o.seconds ? Date.now() + o.seconds * 1000 : 0, anonymous: !!o.anonymous, pick: Math.max(1, Math.min(opts.length, o.pick || 1)), allowChange: !o.anonymous && o.allowChange !== false, autoClose: !!o.autoClose, meta: clone(o.meta), result: null, votes: new Map(), voted: new Set(), tally: {}, why: '', validate: o.validate || null };
    this._touch('v'); this.emit('round', this.round); return this.round;
  }
  _roundPub() { const r = this._round; return r && { id: r.id, question: r.question, options: r.options, open: r.open, startedAt: r.startedAt, endsAt: r.endsAt, anonymous: r.anonymous, pick: r.pick, allowChange: r.allowChange, meta: r.meta, result: r.result }; }
  _vote(p, m) {
    const r = this._round; if (!r || r.id !== m.r || !r.open) throw new RoomError('closed'); if (p.pilot) throw new RoomError('invalid'); const L = Array.isArray(m.c) ? m.c.map(String) : [String(m.c)]; if (!L.length || L.length > r.pick || new Set(L).size !== L.length || !L.every(c => r.options.some(x => x.id === c))) throw new RoomError('invalid');
    if (r.voted.has(p.id) && !r.allowChange) throw new RoomError('voted'); if (r.validate) { const v = r.validate(this._view(p), r.pick > 1 ? L : L[0]); if (v !== true && v !== undefined) throw new RoomError('invalid', typeof v === 'string' ? v : undefined); }
    if (r.anonymous) { for (const c of L) r.tally[c] = (r.tally[c] || 0) + 1; p.vote = { r: r.id, c: null }; } else { r.votes.set(p.id, L); p.vote = { r: r.id, c: r.pick > 1 ? L : L[0] }; } // przy anonimowym nie zostaje żaden ślad: kto co wybrał
    r.voted.add(p.id); p.rev++; this._dirtySave = true; this.emit('vote', { count: r.voted.size, online: this.online }); if (r.autoClose && [...this._people.values()].every(x => !x.on || x.pilot || r.voted.has(x.id))) setTimeout(() => { if (this._round === r && r.open) this.closeRound('all'); }, 0);
  }
  /** bieżąca runda oczami prowadzącego; w anonimowej wyniki są dopiero po zamknięciu, a lista głosów nigdy */
  get round() {
    const r = this._round; if (!r) return null; let tally = null; const few = r.anonymous && r.voted.size < this.opts.minResults;
    if (!r.anonymous) { tally = Object.fromEntries(r.options.map(x => [x.id, 0])); for (const L of r.votes.values()) for (const c of L) tally[c]++; } else if (!r.open && !few) tally = Object.fromEntries(r.options.map(x => [x.id, r.tally[x.id] || 0]));
    return Object.assign(this._roundPub(), { count: r.voted.size, tally, tooFew: !r.open && few, votes: r.anonymous ? null : Object.fromEntries([...r.votes].map(([k, L]) => [k, r.pick > 1 ? L : L[0]])), closedBy: r.why });
  }
  /** ile milisekund zostało; null bez limitu czasu */
  get timeLeft() { const r = this._round; return !r || !r.endsAt ? null : r.open ? Math.max(0, r.endsAt - Date.now()) : 0; }
  addTime(sec) { const r = this._round; if (r && r.open && r.endsAt) { r.endsAt = Math.max(Date.now(), r.endsAt) + sec * 1000; this._touch('v'); this.emit('round', this.round); } }
  closeRound(why = 'host') { const r = this._round; if (!r || !r.open) return this.round; r.open = false; r.why = why; this._touch('v'); const v = this.round; this.emit('closed', v); this.emit('round', v); return v; }
  /** pokazuje wynik uczestnikom: { correct, note, ... } plus liczby głosów (tally: false je ukrywa) */
  showResults(o = {}) { if (!this._round) return null; if (this._round.open) this.closeRound(); const v = this.round, x = Object.assign({}, clone(o)); if (o.tally === false) delete x.tally; else { x.tally = v.tally; x.count = v.count; } this._round.result = x; this._touch('v'); this.emit('round', this.round); return this.round; }
  clearRound() { if (!this._round) return; if (this._round.open) this.closeRound('replaced'); this._round = null; this._touch('v'); this.emit('round', null); }
  get stats() { return Object.assign({ brokers: this.net.up, p2p: this.people.filter(p => p.via === 'p2p').length, persisted: this.persisted }, this.net.stats); }
}
const unhex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));

/* =====================================================================================================
   UCZESTNIK
   ===================================================================================================== */
class Guest extends Emitter {
  constructor(o) {
    super(); this.role = 'guest'; this.opts = o; this.status = 'connecting'; this.state = null; this.me = null; this.data = null; this.count = 0; this.people = null; this.teams = []; this.canChooseTeam = false; this.locked = false; this._round = null; this._vote = null;
    this._rev = { s: -1, r: -1, v: -1, p: -1 }; this._q = serial(); this._seen = new Seen(3000); this._join = new Joiner(3000); this._inst = b64(rnd(6)); this._gkeys = new Map(); this._off = Infinity; this._hs = 0; this._bootAt = 0; this._tries = 0; this.doc = new GuestDoc(this); this._asm = new Pieces(64e6); this._castQ = new Map(); this._out = new Outbox((m, again) => this._send(m, again));
  }
  static async join(input, opts) {
    const o = options(opts), w = parseJoin(input); if (!w) throw new RoomError('bad-code'); const bad = support(); if (bad) throw new RoomError(bad); const g = new Guest(o); g.code = w.code; g._fp = w.fp; g._nick = cleanText(o.nick, 24); await g._ident();
    g._topic = await topicOf(w.code); g._base = enc.encode(g._topic); g.net = new Net(o, [g._topic + '/a', g._topic + '/' + hex(g._tag)], (t, b) => g._in(b), () => g._netState());
    try {
      await netReady(g.net, o.timeout); g._stop = ticker(250, () => g._tick());
      const found = await new Promise((res, rej) => { g._res = res; g._rej = rej; if (o.find) g._find = res; g._jt = setTimeout(() => rej(new RoomError(g.net.up ? 'not-found' : 'blocked')), o.timeout); g._shake(); });
      if (o.find) { g._over = true; clearTimeout(g._jt); g._stop(); g.net.close(); return found; }
    } catch (e) { g._res = g._rej = null; clearTimeout(g._jt); g._over = true; if (g._stop) g._stop(); g.net.close(); if (e.code === 'kicked') g._forget(); throw e; }
    clearTimeout(g._jt); g._res = g._rej = null; g._hooks(true); g._remember(); return g;
  }
  /** powrót po odświeżeniu; null, gdy ta karta nie była w pokoju. Błąd 'not-found', gdy pokoju już nie ma. */
  static async resume(opts) { const o = options(opts), s = load(stores(o).tab, 'kapiroom.me.' + o.app); return s ? Guest.join('#kr=' + s.code + (s.fp ? '.' + s.fp : ''), opts) : null; }
  /** ta sama osoba po odświeżeniu, a także po zamknięciu karty i ponownym zeskanowaniu kodu */
  async _ident() {
    const st = stores(this.opts), k = 'kapiroom.me.' + this.opts.app; this._st = st; let s = load(st.tab, k), d = load(st.dev, k); if (s && s.code !== this.code) s = null; if (!s && d && d.code === this.code && Date.now() - (d.alive || 0) > 7000) s = d;
    this._own = !d || d.code !== this.code || (s && d.jwk[1].x === s.jwk[1].x) || Date.now() - (d.alive || 0) > 7000; // druga karta obok pierwszej to druga osoba i nie nadpisuje pamięci pierwszej
    if (s) { this._priv = await S().importKey('jwk', s.jwk[0], EC, false, ['deriveBits']); this._pub = await rawPub(await S().importKey('jwk', s.jwk[1], EC, true, [])); this._jwk = s.jwk; if (!this._fp) this._fp = s.fp || ''; }
    else { const kp = await S().generateKey(EC, true, ['deriveBits']); this._priv = kp.privateKey; this._pub = await rawPub(kp.publicKey); this._jwk = [await S().exportKey('jwk', kp.privateKey), await S().exportKey('jwk', kp.publicKey)]; }
    this._tag = (await sha(this._pub)).slice(0, 8);
  }
  _remember(alive = Date.now()) { if (this._over) return; const k = 'kapiroom.me.' + this.opts.app, v = { exp: Date.now() + KEEP, code: this.code, fp: this._fp, jwk: this._jwk, alive }; save(this._st.tab, k, v); if (this._own && this._st.dev !== this._st.tab) save(this._st.dev, k, v); this._savedAt = Date.now(); }
  _forget() { const k = 'kapiroom.me.' + this.opts.app; drop(this._st.tab, k); if (this._own) drop(this._st.dev, k); }
  _hooks(on) {
    if (typeof window === 'undefined') return; const f = on ? 'addEventListener' : 'removeEventListener';
    if (on) { this._onHide = () => { this._remember(0); if (this._bye) this._raw(this._bye, true); }; this._onShow = () => { if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return; this._remember(); this.net.onWake(); this._ping(true); }; }
    window[f]('pagehide', this._onHide); window[f]('pageshow', this._onShow); document[f]('visibilitychange', this._onShow);
  }
  _set(s) { if (s === this.status) return; this.status = s; this.emit('status', s); }
  _netState() { if (this._over || !this._sess || !this.net.up) return; if (this._hs) this._shake(); else this._ping(true); }

  /* ---- uzgadnianie kluczy ---- */
  _shake() { if (this._over) return; if (!this._hs) { this._hs = 1; this._tries = 0; } this._hsAt = Date.now(); this._tries++; this.net.pub(this._topic + '/h', cat(Uint8Array.from([T.WHO, PROTO]), this._pub)); }
  async _host(b) {
    if (!this._hs || b.length < 212) return; const sp = b.slice(2, 67), dp = b.slice(67, 132), sid = b.slice(132, 148), sig = b.slice(148, 212); const hs = hex(sp);
    if (this._signPub) { if (!same(sp, this._signPub)) return; }
    else { if (this._badHost === hs) return; const ok = this._fp ? (await fpOf(sp)) === this._fp : (await codeOf(sp)) === this.code; if (!ok) { this._badHost = hs; return; } this._signPub = sp; this._verify = await impPub(sp, DS); this._fp = await fpOf(sp); } // podszywający się pod prowadzącego nie przejdzie
    if (!(await S().verify(SG, this._verify, sig, cat(enc.encode('KapiRoom/host' + this._topic), Uint8Array.from([b[1]]), dp, sid, this._pub)))) return;
    if (b[1] !== PROTO) { if (this._rej) this._rej(new RoomError('version', { host: b[1], me: PROTO })); return; }
    if (!this._cand || !same(this._cand.sid, sid)) this._cand = { sid, keys: await pairKeys(this._priv, dp, sid, this._pub, dp), n: 0, win: new Window() };
    const info = await unseal(this._cand.keys.down, enc.encode('info'), b.slice(212)); if (!info) return; const { a, v } = JSON.parse(dec.decode(info)); this.hostVersion = v;
    if (this._find) return this._find({ app: a, version: v, code: this.code, fp: this._fp }); if (a !== this.opts.app) { if (this._rej) this._rej(new RoomError('other-app', a)); return; }
    this._send({ t: 'join', nick: this._nick, inst: this._inst, v: VERSION, rtc: this.opts.rtc && hasRtc() ? 1 : 0 }, true, this._cand);
  }
  async _welcome(m, sess) {
    this._sess = sess; this._cand = null; this._hs = 0; rtcClose(this); this._boot = m.b; this._bootAt = m.at; this._off = Date.now() - m.now; this._rev = { s: -1, r: -1, v: -1, p: -1 }; this._gkeys.clear(); this._gkeys.set(m.ep, await aes(unb64(m.gk))); this._ep = m.ep; this._heard = this._pingAt = Date.now(); this.id = m.id; this._maxMsg = m.max || 60000;
    const tag = this._tag; this._bye = cat(Uint8Array.from([T.DIRECT]), tag, await seal(sess.keys.up, directAad(0, tag, this._topic), jbytes({ t: 'bye' }))); this._apply(m.p); if (m.h) { this.doc.head(m.h.di, m.h.d); this.doc.askAt = this.doc.partAt = 0; } this._set('connected'); this._out.again(); if (this._res) this._res(); this.doc.tick(Date.now(), 0);
  }

  /* ---- wysyłanie i odbieranie ---- */
  _raw(frame, both) { if (dcOpen(this) && dcSend(this, frame) && !both) return; for (const c of split(frame)) this.net.pub(this._topic + '/h', c); }
  _send(m, both, sess = this._sess) { if (!sess || this._over) return; this._q(async () => { m = Object.assign({ n: ++sess.n }, m); this._raw(cat(Uint8Array.from([T.DIRECT]), this._tag, await seal(sess.keys.up, directAad(0, this._tag, this._topic), jbytes(m))), both); }); }
  _in(b) { if (!this._over) this._q(() => this._frame(b)); }
  async _frame(b) {
    b = this._join.put(b); if (!b || this._over) return; const t = b[0]; if (t === T.HOST) return this._host(b);
    if ((t === T.BOOT || t === T.END) && b.length === 81) {
      if (!this._verify) return; const at = rd64(b.slice(9, 17)); if (t === T.BOOT && (b64(b.slice(1, 9)) === this._boot || at <= this._bootAt)) return;
      if (!(await S().verify(SG, this._verify, b.slice(17), stampMsg(t, this._topic, b.slice(1, 17))))) return; if (t === T.END) return this._finish('ended'); if (!this._hs) this._shake(); return;
    }
    if (t === T.PUB && b.length > 94) {
      if (this._seen.has(b64(b.subarray(2, 14))) || !this._sess) return; const key = this._gkeys.get(b[1]); if (!key) return this._ping(); const aad = pubAad(b[1], this._topic), pt = await unseal(key, aad, b.slice(2)); if (!pt) return;
      if (!(await S().verify(SG, this._verify, pt.slice(0, 64), cat(aad, pt.slice(64))))) return; const m = JSON.parse(dec.decode(pt.subarray(64))); if (m.b !== this._boot) return; if (m.t === 'doc') this.doc.got(m); if (m.t === 'cast') { for (const [from, type, data] of m.c) if (from !== this.id) this.emit('cast', { from, type, data }); } if (m.p) this._apply(m.p); if (m.t !== 'doc') this.doc.head(m.h.di, m.h.d);
      if (m.h.s < this._rev.s || m.h.v < this._rev.v || m.h.r < this._rev.r) return; this._alive(m.now); for (const k of 'srv') if (this._rev[k] < m.h[k]) return this._ping(); return; // coś zginęło po drodze – poproś o brakującą część
    }
    if (t !== T.DIRECT || b.length < 40 || !same(b.subarray(1, 9), this._tag) || this._seen.has(b64(b.subarray(9, 21)))) return;
    for (const sess of [this._cand, this._sess]) { if (!sess) continue; const pt = await unseal(sess.keys.down, directAad(1, this._tag, this._topic), b.slice(9)); if (!pt) continue; const m = JSON.parse(dec.decode(pt)); if (!sess.win.ok(m.n)) return; return this._recv(m, sess); }
  }
  _alive(now) { this._heard = Date.now(); if (now) this._off = Math.min(this._off, Date.now() - now); if (this._sess && !this._hs) this._set('connected'); }
  async _recv(m, sess) {
    if (m.t === 'welcome') { if (sess === this._cand) return this._welcome(m, sess); return; } if (m.t === 'no') { if (this._rej) return this._rej(new RoomError(m.why)); if (m.why === 'kicked') return this._finish('kicked'); return; } if (sess !== this._sess) return; this._alive(m.now);
    if (m.t === 'parts') { if (m.gk) { this._gkeys.set(m.ep, await aes(unb64(m.gk))); this._ep = m.ep; if (this._gkeys.size > 2) this._gkeys.delete(this._gkeys.keys().next().value); } if (m.h) this.doc.head(m.h.di, m.h.d); return this._apply(m.p); }
    if (m.t === 'ack') return this._out.ack(m); if (m.t === 'kick') return this._finish('kicked'); if (m.t === 'replaced') { if (!this._hs) this._finish('replaced'); return; }
    if (m.t === 'rtc') return this._rtc(m.d); if (!m.u) return;
    if (m.t === 'pc') { const e = this._asm.put(m); this.doc.partAt = Date.now(); this.emit('progress', { part: m.of - (this._asm.m.get(m.a) || { left: 0 }).left, parts: m.of }); return this._send(Object.assign({ t: 'ack', u: m.u }, e && { e })); }
    this._got = this._got || new Seen(200); if (this._got.a.has(m.u) || this._got.b.has(m.u)) return this._send({ t: 'ack', u: m.u });
    if (m.t === 'asm') { const j = this._asm.take(m.u); if (j == null) return this._send({ t: 'ack', u: m.u, e: 'again' }); m = Object.assign(JSON.parse(j), { u: m.u }); } this._got.has(m.u); this._send({ t: 'ack', u: m.u });
    if (m.t === 'doc' || m.t === 'snap') return this.doc.got(m); if (m.t === 'msg') this.emit('message', { type: m.k, data: m.d });
  }
  _apply(p) {
    const ev = []; for (const k of 'psrv') { const x = p && p[k]; if (!x || x[0] <= this._rev[k]) continue; this._rev[k] = x[0]; const v = x[1];
      if (k === 's') { this.state = v; ev.push(['state', v]); } if (k === 'v') { this._round = v; ev.push(['round', 0]); }
      if (k === 'r') { this.count = v.n; this.locked = v.locked; this.teams = v.teams; this.canChooseTeam = v.choose; this.people = v.people || null; ev.push(['people', this.people]); }
      if (k === 'p') { const d = JSON.stringify(this.data) !== JSON.stringify(v.data); this.me = v.me; this.data = v.data; this._vote = v.vote; ev.push(['me', v.me]); if (d) ev.push(['data', v.data]); } }
    for (const [e, v] of ev) this.emit(e, e === 'round' ? this.round : v);
  }
  _ping(force) { if (!this._sess || this._hs || this._over) return; const now = Date.now(); if (!force && now - (this._askAt || 0) < 700) { this._again = true; return; } this._again = false; this._askAt = this._pingAt = now; const x = now - this._heard > BEAT * 2 ? 1 : 0; this._send(Object.assign({ t: 'ping', h: this._rev, e: this._ep, x }, this.doc.want && { w: [this.doc.id, this.doc.d] }), x); }
  async _rtc(d) {
    if (!this.opts.rtc || !hasRtc() || !d || d.type !== 'offer') return; rtcClose(this); const pc = this.pc = new RTCPeerConnection({ iceServers: this.opts.ice });
    pc.ondatachannel = e => { const dc = this.dc = e.channel; dc.binaryType = 'arraybuffer'; dc.onmessage = x => { if (x.data instanceof ArrayBuffer) this._in(new Uint8Array(x.data)); }; dc.onclose = () => { if (this.dc === dc) { rtcClose(this); this._ping(true); } }; };
    (async () => { try { await pc.setRemoteDescription(d); await pc.setLocalDescription(await pc.createAnswer()); await gather(pc); if (this.pc === pc) this._send({ t: 'rtc', d: { type: 'answer', sdp: pc.localDescription.sdp } }, true); } catch (e) { if (this.pc === pc) rtcClose(this); } })();
  }
  _tick() {
    if (this._over) return; const now = Date.now(); this._out.tick(this.status === 'connected'); if (this.status === 'connected') this.doc.tick(now, this._join.last || 0);
    if (this._hs) { if (now - this._hsAt > Math.min(6000, 1200 * 1.3 ** this._tries)) this._shake(); }
    else if (this._sess) { if (now - this._heard > HOST_LOST) { this._set('reconnecting'); this._shake(); } else if (this._again) this._ping(); else if (now - this._pingAt > PING * (0.85 + Math.random() * 0.15)) this._ping(true); }
    if (this._savedAt && now - this._savedAt > 3000) this._remember();
  }
  _finish(why) { if (this._over) return; if (why !== 'replaced') this._forget(); this._over = true; if (this._stop) this._stop(); this._hooks(false); rtcClose(this); this.net.close(); this._out.fail(why); if (this._rej) this._rej(new RoomError(why)); this.status = why; this.emit('status', why); this.emit('end', why); }

  /* ---- API ---- */
  get via() { return dcOpen(this) ? 'p2p' : 'relay'; }
  /** wiadomość tylko do prowadzącego; Promise zwraca jego odpowiedź. Wysyłka czeka na powrót połączenia. */
  send(type, data) { if (this._over) return Promise.reject(new RoomError(this.status)); if (JSON.stringify(data === undefined ? null : data).length > this._maxMsg) return Promise.reject(new RoomError('too-big')); return this._out.add({ t: 'msg', k: String(type), d: clone(data) }); }
  /** bieżąca runda; pole mine to własny głos (przy anonimowym tylko voted: true) */
  get round() { const r = this._round; if (!r) return null; const v = this._vote && this._vote.r === r.id ? this._vote : null; return Object.assign({}, r, { voted: !!v, mine: v ? v.c : null }); }
  get timeLeft() { const r = this._round; return !r || !r.endsAt ? null : r.open ? Math.max(0, Math.min(r.endsAt - r.startedAt, r.endsAt - (Date.now() - this._off))) : 0; }
  /** głos: id odpowiedzi albo lista id, gdy pick > 1 */
  vote(choice) { const r = this._round; if (this._over) return Promise.reject(new RoomError(this.status)); if (!r || !r.open) return Promise.reject(new RoomError('closed')); return this._out.add({ t: 'vote', r: r.id, c: choice }).then(() => { this._vote = { r: r.id, c: r.anonymous ? null : choice }; this.emit('round', this.round); }); }
  /** ulotny sygnał, np. położenie wskaźnika: bez potwierdzenia, z serii idzie ostatni */
  cast(type, data) { this._castQ.set(String(type), clone(data)); if (!this._ct) this._ct = setTimeout(() => { this._ct = 0; for (const [k, d] of this._castQ) this._send({ t: 'cast', k, d }); this._castQ.clear(); }, 60); }
  /** prośba o pseudonim; null losuje nowy */
  setNick(v) { return this._out.add({ t: 'nick', v }); }
  chooseTeam(id) { return this._out.add({ t: 'team', v: id }); }
  leave() { if (this._over) return; if (this._bye) this._raw(this._bye, true); const n = this.net; const close = n.close.bind(n); n.close = () => setTimeout(close, 200); this._finish('left'); }
}

function qrSvg(text, o) { const { level = 'M', border = 4, dark = '#000', light = '#fff', title = '' } = o || {}, q = QR.qrMatrix(text, level), n = q.size + border * 2, x = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';'); let d = ''; for (let y = 0; y < q.size; y++) for (let i = 0; i < q.size; i++) if (q.get(i, y)) { let w = 1; while (q.get(i + w, y)) w++; d += `M${i + border},${y + border}h${w}v1h-${w}z`; i += w; } return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="${x(title || 'QR')}"><rect width="${n}" height="${n}" fill="${x(light)}"/><path d="${d}" fill="${x(dark)}"/></svg>`; }

/* =====================================================================================================
   GOTOWE ELEMENTY EKRANU (Shadow DOM: style aplikacji ich nie psują i odwrotnie). Wygląd: zmienne CSS --kr-…
   ===================================================================================================== */
const TXT = {
  pl: { go: 'Wejdź na', code: 'Kod pokoju', scan: 'albo zeskanuj kod QR', only: 'Wpisz ten kod w aplikacji', copy: 'Kopiuj link', copied: 'Skopiowano', big: 'Powiększ', close: 'Zamknij', lock: 'Zamknij dołączanie', unlock: 'Otwórz dołączanie', locked: 'Dołączanie zamknięte', end: 'Zakończ pokój', sure: 'Na pewno zakończyć?', here: n => `W pokoju: ${n}`, lost: 'Brak połączenia, próbuję ponownie…', nick: 'Pseudonim', nickHint: 'Nie podawaj nazwiska.', join: 'Dołącz', joining: 'Łączę…', bad: 'Kod ma 8 znaków, bez 0, O, 1 i I.', accept: 'Zgoda', reject: 'Odrzuć', wants: 'chce się nazywać', kick: 'Usuń', kickSure: 'Usunąć?', edit: 'Może edytować', view: 'Tylko ogląda', off: 'rozłączone', none: 'Jeszcze nikogo nie ma.', pilot: 'To mój telefon', team: 'Drużyna' },
  en: { go: 'Go to', code: 'Room code', scan: 'or scan the QR code', only: 'Enter this code in the app', copy: 'Copy link', copied: 'Copied', big: 'Enlarge', close: 'Close', lock: 'Close joining', unlock: 'Open joining', locked: 'Joining is closed', end: 'End room', sure: 'End it for everyone?', here: n => `In the room: ${n}`, lost: 'No connection, retrying…', nick: 'Nickname', nickHint: 'Do not use your surname.', join: 'Join', joining: 'Connecting…', bad: 'A code has 8 characters, without 0, O, 1 or I.', accept: 'Accept', reject: 'Reject', wants: 'wants to be called', kick: 'Remove', kickSure: 'Remove?', edit: 'Can edit', view: 'View only', off: 'offline', none: 'Nobody here yet.', pilot: 'This is my phone', team: 'Team' },
};
const CSS = `:host{display:block;font:var(--kr-font,16px/1.45 system-ui,sans-serif);color:var(--kr-fg,#1d2a30)}*{box-sizing:border-box}[hidden]{display:none!important}
.box{background:var(--kr-bg,#fff);border:var(--kr-border,1px solid #cfd8dc);border-radius:var(--kr-radius,14px);padding:clamp(14px,3vw,24px);container-type:inline-size}
button,input,select{font:inherit;color:inherit;min-height:44px;border-radius:calc(var(--kr-radius,14px)*.6);border:2px solid var(--kr-accent,#14586b);background:transparent;padding:8px 14px}button{cursor:pointer;font-weight:600}button.go{background:var(--kr-accent,#14586b);color:var(--kr-accent-fg,#fff)}button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:3px solid var(--kr-focus,#9a5300);outline-offset:2px}.muted{color:var(--kr-muted,#51626b)}.err{color:var(--kr-error,#a3201d);font-weight:600;min-height:1.45em;margin:8px 0 0}
.host{display:flex;gap:clamp(14px,4cqi,36px);align-items:center;flex-wrap:wrap}.qr{border:0;padding:0;background:none;line-height:0;flex:0 0 auto}.qr svg{width:min(var(--kr-qr,220px),70vw);height:auto;border-radius:8px}.txt{flex:1 1 220px;min-width:0}
.code{font:700 clamp(30px,11cqi,72px)/1.1 ui-monospace,Consolas,monospace;letter-spacing:.03em;white-space:nowrap}.addr{font-size:1.25em;font-weight:700;overflow-wrap:anywhere}.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center}
form{display:grid;gap:12px}label{display:grid;gap:4px;font-weight:600}input{width:100%;font-size:18px}input.c{font:700 clamp(24px,10cqi,40px)/1.2 ui-monospace,Consolas,monospace;letter-spacing:.06em;text-align:center;text-transform:uppercase;padding:12px 6px}label small{font-weight:400}
ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}li{display:flex;gap:8px;flex-wrap:wrap;align-items:center;border-bottom:1px solid var(--kr-line,#dde5e8);padding-bottom:8px}li b{flex:1 1 150px;overflow-wrap:anywhere}li.off b{opacity:.8;font-style:italic}li .ask{flex-basis:100%;display:flex;gap:8px;flex-wrap:wrap;align-items:center}li button,li select{min-height:40px;padding:4px 10px;font-size:.92em}
dialog{border:0;border-radius:18px;padding:clamp(14px,3vmin,32px);background:#fff;color:#111;text-align:center;max-width:96vw;max-height:96vh}dialog::backdrop{background:rgba(0,0,0,.75)}dialog svg{width:min(68vmin,90vw);height:auto;display:block;margin:auto}dialog .code{font-size:clamp(34px,11vmin,120px)}`;
const h = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f); else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v); } e.append(...kids.filter(x => x != null && x !== false)); return e; };
function shell(el) { const w = document.createElement('div'), root = w.attachShadow({ mode: 'open' }), st = document.createElement('style'), box = h('div', { class: 'box', part: 'box' }); st.textContent = CSS; root.append(st, box); el.replaceChildren(w); return { w, root, box }; }
/** przycisk z potwierdzeniem drugim kliknięciem */
const twice = (txt, ask, fn, cls) => { let t = 0; const b = h('button', { type: 'button', class: cls, on: { click: () => { if (t) { clearTimeout(t); t = 0; fn(); return; } b.textContent = ask; t = setTimeout(() => { t = 0; b.textContent = txt; }, 3500); } } }, txt); return b; };
const UI = {
  texts: TXT,
  /** panel z kodem, adresem i QR na ekran prowadzącego; opcje: lang, controls (true), end (true) */
  host(el, room, o = {}) {
    const L = Object.assign({}, TXT[o.lang || room.opts.lang] || TXT.pl, o.texts), { w, root, box } = shell(el), qr = room.qrSvg({ title: L.scan }), off = []; const code = () => h('div', { class: 'code', part: 'code' }, room.displayCode); let dlg = null;
    const enlarge = () => { if (dlg) dlg.remove(); const x = h('button', { type: 'button', on: { click: () => dlg.close() } }, L.close); dlg = h('dialog', { 'aria-label': L.code }); const d = h('div'); d.innerHTML = qr; dlg.append(d, room.joinAddress && h('div', { class: 'addr' }, room.joinAddress), code(), x); root.append(dlg); dlg.showModal(); };
    const n = h('strong', { role: 'status' }), warn = h('p', { class: 'err', role: 'alert' }), lock = h('button', { type: 'button', on: { click: () => { room.setLocked(!room.locked); draw(); } } }), row = h('div', { class: 'row' }); const box2 = h('div', { class: 'host' });
    if (qr) { const b = h('button', { type: 'button', class: 'qr', 'aria-label': L.big, title: L.big, on: { click: enlarge } }); b.innerHTML = qr; box2.append(b); }
    box2.append(h('div', { class: 'txt' }, room.joinAddress ? h('div', {}, h('span', { class: 'muted' }, L.go), h('div', { class: 'addr', part: 'address' }, room.joinAddress)) : null, h('div', { class: 'muted' }, room.joinAddress ? L.code : L.only), code(), qr ? h('div', { class: 'muted' }, L.scan) : null, row)); row.append(n); box.append(box2, warn);
    if (o.controls !== false) { if (room.joinUrl) { const c = h('button', { type: 'button', on: { click: async () => { try { await navigator.clipboard.writeText(room.joinUrl); c.textContent = L.copied; } catch (e) { prompt(L.copy, room.joinUrl); } setTimeout(() => { c.textContent = L.copy; }, 2000); } } }, L.copy); row.append(c); } row.append(lock); if (o.end !== false) row.append(twice(L.end, L.sure, () => room.end())); }
    const draw = () => { n.textContent = L.here(room.online) + (room.locked ? ' · ' + L.locked : ''); lock.textContent = room.locked ? L.unlock : L.lock; warn.textContent = room.status === 'connected' ? '' : room.status === 'reconnecting' ? L.lost : errorText(room.status, o.lang || room.opts.lang); warn.hidden = !warn.textContent; };
    off.push(room.on('people status', draw)); draw(); return { enlarge, update: draw, destroy() { off.forEach(f => f()); w.remove(); } };
  },
  /** lista osób ze zgodami na pseudonimy, rolami i usuwaniem. NIE pokazuj jej na rzutniku: widać prośby o pseudonimy. Opcje: lang, roles, pilot, teams */
  people(el, room, o = {}) {
    const L = Object.assign({}, TXT[o.lang || room.opts.lang] || TXT.pl, o.texts), { w, box } = shell(el), ul = h('ul'), none = h('p', { class: 'muted' }, L.none); box.append(none, ul);
    const btn = (t, f, c) => h('button', { type: 'button', class: c, on: { click: f } }, t); let last = '';
    const draw = () => {
      const P = room.people, sig = JSON.stringify([P.map(p => [p.id, p.nick, p.want, p.team, p.role, p.pilot, p.online]), room.teams.map(t => [t.id, t.name])]); if (sig === last) return; last = sig; none.hidden = !!P.length;
      ul.replaceChildren(...P.map(p => { let role = null, team = null;
        if (o.roles && !p.pilot) role = btn(p.role === 'edit' ? L.edit : L.view, () => room.setRole(p.id, p.role === 'edit' ? 'view' : 'edit'), p.role === 'edit' ? 'go' : ''); if (role) role.setAttribute('aria-pressed', p.role === 'edit');
        if (o.teams && room.teams.length && !p.pilot) { team = h('select', { 'aria-label': L.team, on: { change: e => room.setTeam(p.id, e.target.value) } }, h('option', { value: '' }, '–'), ...room.teams.map(t => h('option', { value: t.id }, t.name))); team.value = p.team || ''; }
        return h('li', { class: p.online ? '' : 'off' }, h('b', {}, p.nick + (p.online ? '' : ` (${L.off})`)), team, role, o.pilot ? (() => { const b = btn(L.pilot, () => room.setPilot(p.id, !p.pilot), p.pilot ? 'go' : ''); b.setAttribute('aria-pressed', !!p.pilot); return b; })() : null, twice(L.kick, L.kickSure, () => room.kick(p.id)), p.want ? h('span', { class: 'ask' }, `${L.wants}: „${p.want}”`, btn(L.accept, () => room.acceptNick(p.id), 'go'), btn(L.reject, () => room.rejectNick(p.id))) : null); }));
    };
    const off = room.on('people', draw); draw(); return { update: draw, destroy() { off(); w.remove(); } };
  },
  /** formularz dołączania. cfg: ustawienia jak dla join; opcje: lang, nick (true), hash (true: bierze kod z adresu), onJoin(room), onCode(text) zamiast dołączania */
  join(el, cfg, o = {}) {
    const lang = o.lang || (cfg && cfg.lang) || DEFAULTS.lang, L = Object.assign({}, TXT[lang] || TXT.pl, o.texts), { w, box } = shell(el); let link = o.hash === false || typeof location === 'undefined' ? null : parseJoin(location.hash) && location.hash, busy = false;
    const code = h('input', { class: 'c', 'aria-invalid': 'false', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go', maxlength: 400, placeholder: 'XXXX-XXXX', 'aria-describedby': 'e' }), nick = h('input', { maxlength: 24, autocomplete: 'off', enterkeyhint: 'go' }), err = h('p', { class: 'err', role: 'alert', id: 'e' }), go = h('button', { class: 'go' }, o.button || L.join); if (link) code.value = formatCode(parseJoin(link).code);
    code.addEventListener('input', () => { err.textContent = ''; const v = code.value; if (/kr=/.test(v)) { const p = parseJoin(v); if (p) { link = v; code.value = formatCode(p.code); } return; } link = null; const c = v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8); if (/[01OI]/.test(c)) err.textContent = L.bad; if (code.selectionStart === v.length) code.value = c.length > 4 ? formatCode(c) : c; });
    const submit = async () => {
      if (busy) return; const p = parseJoin(code.value); if (!p) { err.textContent = L.bad; code.focus(); return; } const l = link && parseJoin(link), text = l && l.code === p.code ? link : code.value; busy = go.disabled = true; go.textContent = L.joining; err.textContent = '';
      try { if (o.onCode) await o.onCode(text); else { const r = await Guest.join(text, Object.assign({}, cfg, o.nick === false ? {} : { nick: nick.value })); if (o.onJoin) o.onJoin(r); } } catch (e) { err.textContent = errorText(e, lang); if (!(e && e.code)) console.error(e); } busy = go.disabled = false; go.textContent = o.button || L.join;
    };
    box.append(h('form', { novalidate: true, on: { submit: e => { e.preventDefault(); submit(); } } }, h('label', {}, L.code, code), o.nick === false ? null : h('label', {}, L.nick, nick, h('small', { class: 'muted' }, L.nickHint)), go, err)); if (o.focus !== false) (link && o.nick !== false ? nick : code).focus({ preventScroll: true });
    new MutationObserver(() => code.setAttribute('aria-invalid', String(!!err.textContent))).observe(err, { childList: true, characterData: true, subtree: true }); // błąd w polu kodu słyszy też czytnik ekranu
    return { submit, error: t => { err.textContent = t || ''; }, destroy() { w.remove(); } };
  },
};

return {
  version: VERSION, protocol: PROTO, defaults: DEFAULTS, RoomError, ui: UI,
  /** do jakiej aplikacji należy kod → { app, version, code, fp }; nie dołącza do pokoju */
  find: (code, o) => Guest.join(code, Object.assign({}, o, { find: true, storage: null })),
  create: o => Host.create(o), resumeHost: o => Host.resume(o), join: (code, o) => Guest.join(code, o), resumeJoin: o => Guest.resume(o),
  parseJoin, formatCode, errorText, cleanText, support, qrSvg, qrMatrix: QR.qrMatrix, Emitter,
  _test: { T, topicOf, codeOf, cat, enc, S, DS, EC, rawPub, seal, sha, hex, SG, Mqtt },
};
});
