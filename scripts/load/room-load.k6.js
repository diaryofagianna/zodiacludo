/**
 * k6 load test for Zodiac Ludo v1.1 online backend (docs/32, docs/50).
 * Target: 100 concurrent rooms, command round-trip p95 <= 300 ms (closes exempt-001).
 *
 * Run against a deployed staging Worker:
 *   k6 run -e WS_BASE=wss://<worker-host> -e RULES_VERSION=1.0.0 scripts/load/room-load.k6.js
 */
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const WS_BASE = __ENV.WS_BASE || 'ws://127.0.0.1:8787';
const RULES_VERSION = __ENV.RULES_VERSION || '1.0.0';
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const cmdLatencyMs = new Trend('zodiac_cmd_latency_ms', true);

export const options = {
  scenarios: {
    hundred_rooms: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 100 },
        { duration: '2m', target: 100 },
        { duration: '15s', target: 0 },
      ],
    },
  },
  thresholds: {
    zodiac_cmd_latency_ms: ['p(95)<=300'],
    checks: ['rate>0.99'],
  },
};

function roomCodeForVu(vu, iter) {
  let seed = vu * 997 + iter * 31 + 17;
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ALPHABET[seed % ALPHABET.length];
    seed = Math.floor(seed / ALPHABET.length) + 7;
  }
  return code;
}

export default function () {
  const roomCode = roomCodeForVu(__VU, __ITER);
  const url = `${WS_BASE.replace(/\/+$/, '')}/room/${roomCode}`;

  // Workers enforce an Origin allowlist (req-sec-002). For local/dev targets the
  // worker accepts http://localhost and 127.0.0.1; prod should set ORIGIN to the
  // deployed client origin via `-e ORIGIN=https://...`.
  const origin = __ENV.ORIGIN || WS_BASE.replace(/^ws/, 'http').replace(/\/+$/, '');
  const res = ws.connect(url, {
    headers: {
      'Sec-WebSocket-Protocol': 'zodiac-ludo.v2',
      Origin: origin,
    },
  }, (socket) => {
    let sentPingAt = 0;

    socket.on('open', () => {
      socket.send(
        JSON.stringify({
          v: 2,
          type: 'hello',
          roomCode,
          intent: 'create',
          guestId: `k6-vu-${__VU}`,
          clientVersion: '1.1.0-load',
          rulesVersion: RULES_VERSION,
          displayName: `Load${__VU}`,
        }),
      );
    });

    socket.on('message', (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === 'welcome') {
        sentPingAt = Date.now();
        socket.send(JSON.stringify({ v: 2, type: 'ping', t: sentPingAt }));
      } else if (msg.type === 'pong' && sentPingAt > 0) {
        cmdLatencyMs.add(Date.now() - sentPingAt);
        socket.close();
      }
    });

    socket.setTimeout(() => socket.close(), 10_000);
  });

  check(res, {
    'ws upgraded (101)': (r) => r && r.status === 101,
  });

  sleep(1);
}
