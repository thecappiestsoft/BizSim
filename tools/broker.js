#!/usr/bin/env node
/* Malutki broker MQTT 3.1.1 przez WebSocket, tylko do testów i pokazów na jednym komputerze (QoS 0, niczego nie zapisuje).
   node tools/broker.js [port]   → ws://127.0.0.1:18883 */
'use strict';
const http = require('http'), crypto = require('crypto');
const vlen = n => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return Buffer.from(o); };
function start(port = 0, opt = {}) {
  const subs = new Map(), socks = new Set(), stats = { conns: 0, in: 0, out: 0, bytesIn: 0, bytesOut: 0, max: 0 }, log = opt.log || null;
  const srv = http.createServer((q, r) => { r.writeHead(200); r.end('CappyRoom broker'); });
  srv.on('upgrade', (req, s) => {
    s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Protocol: mqtt\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    s.setNoDelay(true); socks.add(s); stats.conns++; let wb = Buffer.alloc(0), mb = Buffer.alloc(0); const mine = new Set();
    s.tx = d => { if (s.destroyed) return; const n = d.length, h = n < 126 ? Buffer.from([0x82, n]) : n < 65536 ? Buffer.from([0x82, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x82; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })(); s.write(Buffer.concat([h, d])); };
    const bye = () => { socks.delete(s); for (const t of mine) { const x = subs.get(t); if (x) { x.delete(s); if (!x.size) subs.delete(t); } } }; s.on('close', bye); s.on('error', bye);
    s.on('data', d => {
      wb = Buffer.concat([wb, d]);
      while (wb.length >= 2) {
        const op = wb[0] & 15; let n = wb[1] & 127, o = 2; if (n === 126) { if (wb.length < 4) return; n = wb.readUInt16BE(2); o = 4; } else if (n === 127) { if (wb.length < 10) return; n = Number(wb.readBigUInt64BE(2)); o = 10; }
        if (wb.length < o + 4 + n) return; const m = wb.subarray(o, o + 4), p = Buffer.from(wb.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= m[i & 3]; wb = wb.subarray(o + 4 + n); if (op === 8) { s.end(); return; } if (op > 2) continue; mb = Buffer.concat([mb, p]);
        while (mb.length >= 2) {
          let len = 0, mul = 1, i = 1, c, part = false; do { if (i >= mb.length) { part = true; break; } c = mb[i++]; len += (c & 127) * mul; mul *= 128; } while (c & 128); if (part || mb.length < i + len) break;
          const type = mb[0] >> 4, b = mb.subarray(i, i + len); mb = mb.subarray(i + len);
          if (type === 1) s.tx(Buffer.from([0x20, 2, 0, 0]));
          else if (type === 8) { let q = 2; const ok = []; while (q < b.length) { const l = b.readUInt16BE(q), t = b.toString('utf8', q + 2, q + 2 + l); q += 3 + l; if (!subs.has(t)) subs.set(t, new Set()); subs.get(t).add(s); mine.add(t); ok.push(0); } s.tx(Buffer.concat([Buffer.from([0x90, 2 + ok.length, b[0], b[1]]), Buffer.from(ok)])); }
          else if (type === 3) {
            const l = b.readUInt16BE(0), t = b.toString('utf8', 2, 2 + l); stats.in++; stats.bytesIn += b.length; stats.max = Math.max(stats.max, b.length); if (log) log(t, Buffer.from(b.subarray(2 + l))); if (api.drop && Math.random() < api.drop) continue;
            const f = Buffer.concat([Buffer.from([0x30]), vlen(b.length), b]); for (const x of subs.get(t) || []) { stats.out++; stats.bytesOut += f.length; if (api.delay) setTimeout(() => x.tx(f), api.delay * (0.5 + Math.random())); else x.tx(f); }
          } else if (type === 12) s.tx(Buffer.from([0xd0, 0])); else if (type === 14) { s.end(); return; }
        }
      }
    });
  });
  const api = { stats, drop: 0, delay: 0, cut: () => { for (const s of socks) s.destroy(); }, close: () => { api.cut(); return new Promise(r => srv.close(r)); } };
  return new Promise(r => srv.listen(port, '127.0.0.1', () => { api.port = srv.address().port; api.url = 'ws://127.0.0.1:' + api.port; r(api); }));
}
module.exports = { start };
if (require.main === module) start(Number(process.argv[2]) || 18883).then(b => console.log('Broker testowy: ' + b.url));
