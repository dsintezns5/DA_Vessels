import test from 'node:test';
import assert from 'node:assert/strict';

import { mergeConfig, DEFAULT_CONFIG, STYLES, BUILT_IN_DA_APP, LABEL_FONTS } from '../assets/js/core/config.js';
import { encodePayload, decodePayload, decodeHash, buildObsUrl } from '../assets/js/core/codec.js';
import { createAlertQueue } from '../assets/js/core/queue.js';
import { formatMoney, computeDonationPower, escapeHtml } from '../assets/js/core/format.js';
import { parseCentrifugoFrame } from '../assets/js/da/centrifugo.js';
import { buildAuthorizeUrl, parseAuthCallback, inspectJwtToken } from '../assets/js/da/oauth.js';
import { createDAApiClient } from '../assets/js/da/api.js';
import { VESSEL_PROFILES, buildProfileLUT, sampleInnerRadius } from '../assets/js/gfx/profiles.js';
import { Spring1D, SloshPendulum2D, MultiModeJiggle } from '../assets/js/gfx/physics.js';
import relayWorker from '../worker/da-relay.js';

test('config: mergeConfig validates and merges partial configs safely', () => {
  const widgetMeta = {
    id: 'apple',
    defaultPalette: { liquid: '#d91e36', glow: '#ff6b8b', glass: '#fff2f4', accent: '#34d399' },
    schema: {
      fill: { type: 'range', min: 0.1, max: 0.9, def: 0.54 },
      dipper: { type: 'toggle', def: true },
    },
  };
  const cfg = mergeConfig(
    {
      widget: 'apple',
      style: 'pixel',
      palette: { liquid: 'not-a-color', accent: '#AABBCC' },
      params: { fill: 99, dipper: false },
      fx: { bloom: -5, pixelScale: 10 },
      labels: { font: 'bold', goalFont: 'unbounded', goalTitleSize: 44, goalNumbersSize: 24 },
      behavior: { autoRotate: true, donateSpin: false, rotateSpeed: 9.5 },
    },
    widgetMeta
  );

  assert.equal(cfg.widget, 'apple');
  assert.equal(cfg.style, 'pixel');
  assert.equal(cfg.palette.liquid, '#d91e36'); // rejected invalid hex -> widget default
  assert.equal(cfg.palette.accent, '#aabbcc');
  assert.equal(cfg.params.fill, 0.9); // clamped to schema max
  assert.equal(cfg.params.dipper, false);
  assert.equal(cfg.fx.bloom, 0);
  assert.equal(cfg.fx.pixelScale, 10);
  assert.equal(cfg.labels.font, 'bold');
  assert.equal(cfg.labels.goalFont, 'unbounded');
  assert.equal(cfg.labels.goalTitleSize, 44);
  assert.equal(cfg.labels.goalNumbersSize, 24);
  assert.equal(cfg.behavior.autoRotate, true);
  assert.equal(cfg.behavior.donateSpin, false);
  assert.equal(cfg.behavior.rotateSpeed, 3.0); // clamped to max
  assert.equal(cfg.source.clientId, BUILT_IN_DA_APP.clientId);
  assert.equal(cfg.source.relay, BUILT_IN_DA_APP.relay);
  assert.equal(STYLES.length, 6);
  assert.ok(LABEL_FONTS.length >= 10);
});

test('codec: round-trips config via deflate-raw + base64url and strips clientId from OBS URL', async () => {
  const cfg = mergeConfig({
    widget: 'flame',
    style: 'neon',
    mode: 'goal',
    palette: { liquid: '#ff4500', glow: '#ffee88', glass: '#ffffff', accent: '#ff0077' },
    params: { height: 0.85, sparks: 0.9 },
    behavior: {
      goalTarget: 25000,
      goalTitle: 'Новый микрофон',
      minAmount: 50,
      autoRotate: true,
      donateSpin: true,
      rotateSpeed: 1.8,
    },
    source: { kind: 'da', relay: 'https://relay.example.workers.dev', clientId: '99999' },
  });

  const encoded = await encodePayload(cfg, DEFAULT_CONFIG);
  assert.ok(encoded.startsWith('z.') || encoded.startsWith('j.'));
  assert.ok(encoded.length < 400, `Expected compact payload, got ${encoded.length}`);

  const decoded = await decodePayload(encoded);
  assert.equal(decoded.widget, 'flame');
  assert.equal(decoded.style, 'neon');
  assert.equal(decoded.behavior.goalTitle, 'Новый микрофон');
  assert.equal(decoded.behavior.autoRotate, true);
  assert.equal(decoded.behavior.rotateSpeed, 1.8);
  assert.equal(decoded.source.clientId, undefined); // clientId must never leak into OBS hash

  const obsUrl = await buildObsUrl('https://user.github.io/DA_Vessels/index.html', cfg, {
    token: 'secret_live_token_123',
    includeToken: true,
  });
  const parsed = new URL(obsUrl);
  assert.equal(parsed.pathname, '/DA_Vessels/widget.html');
  assert.equal(parsed.search, ''); // token never in query string!
  const hashRes = await decodeHash(parsed.hash);
  assert.equal(hashRes.error, null);
  assert.equal(hashRes.token, 'secret_live_token_123');
  assert.equal(hashRes.config.widget, 'flame');
  assert.equal(hashRes.config.source.relay, 'https://relay.example.workers.dev');
});

test('queue: deduplicates by id, filters by minAmount/currency, prioritizes and collapses bursts', () => {
  const dispatched = [];
  let idleCount = 0;
  const q = createAlertQueue({
    minAmount: 50,
    currency: 'RUB',
    durationSec: 3,
    collapseAtLength: 4,
    onDispatch: (evt, power) => dispatched.push({ evt, power }),
    onIdle: () => idleCount++,
  });

  const t0 = 10000;
  // Below minAmount -> ignored
  assert.equal(q.push({ id: 1, username: 'Low', amount: 10, currency: 'RUB' }, t0), false);
  // Wrong currency -> ignored
  assert.equal(q.push({ id: 2, username: 'Usd', amount: 100, currency: 'USD' }, t0), false);
  // Valid first donation -> dispatches immediately
  assert.equal(q.push({ id: 3, username: 'First', amount: 200, currency: 'RUB' }, t0), true);
  // Duplicate id -> ignored
  assert.equal(q.push({ id: 3, username: 'First', amount: 200, currency: 'RUB' }, t0 + 100), false);
  assert.equal(dispatched.length, 1);

  // Queue burst while first is active: 3 small + 1 big
  q.push({ id: 4, username: 'A', amount: 50, currency: 'RUB' }, t0 + 200);
  q.push({ id: 5, username: 'B', amount: 50, currency: 'RUB' }, t0 + 210);
  q.push({ id: 6, username: 'C', amount: 50, currency: 'RUB' }, t0 + 220);
  q.push({ id: 7, username: 'Whale', amount: 5000, currency: 'RUB' }, t0 + 230);

  // Advance past first alert -> Whale (highest priority) dispatches next!
  q.tick(t0 + 4000);
  assert.equal(dispatched.length, 2);
  assert.equal(dispatched[1].evt.username, 'Whale');

  // Advance past Whale -> collapsed combo of the 3 small tips dispatches!
  q.tick(t0 + 9500);
  assert.equal(dispatched.length, 3);
  assert.equal(dispatched[2].evt.isCombo, true);
  assert.equal(dispatched[2].evt.amount, 150);

  // Advance past combo -> transitions cleanly to idle
  q.tick(t0 + 14000);
  assert.equal(idleCount, 1);
});

test('centrifugo parser: handles v2/v3 NDJSON frames, join meta, v4 pushes, and pings', () => {
  const ndjson = [
    JSON.stringify({ id: 1, result: { client: 'uuid-1234', version: '2.2.1' } }),
    JSON.stringify({ result: { type: 1, channel: '$alerts:donation_3', data: { info: { user: '3' } } } }),
    JSON.stringify({
      result: {
        channel: '$alerts:donation_3',
        data: { seq: 1, data: { id: 30530030, username: 'Ivan', amount: 500, currency: 'RUB', message: 'Hi!' } },
      },
    }),
    '{}',
    JSON.stringify({
      push: { channel: '$goals:goal_3', pub: { data: { id: 9, raised_amount: 4500, goal_amount: 10000 } } },
    }),
  ].join('\n');

  const events = parseCentrifugoFrame(ndjson);
  assert.equal(events.length, 5);
  assert.equal(events[0].kind, 'connect_ok');
  assert.equal(events[0].client, 'uuid-1234');
  assert.equal(events[1].kind, 'channel_meta');
  assert.equal(events[2].kind, 'publication');
  assert.equal(events[2].data.username, 'Ivan');
  assert.equal(events[3].kind, 'ping');
  assert.equal(events[4].kind, 'publication');
  assert.equal(events[4].version, 4);
  assert.equal(events[4].data.raised_amount, 4500);
});

test('profiles & physics: LUT radius sampling and springs stay bounded and finite', () => {
  for (const [id, profile] of Object.entries(VESSEL_PROFILES)) {
    const lut = buildProfileLUT(profile, 64);
    assert.equal(lut.length, 64);
    for (const r of lut) {
      assert.ok(Number.isFinite(r) && r > 0 && r < 1.5, `Invalid LUT radius in ${id}: ${r}`);
    }
    const midY = (profile.liquidYMin + profile.liquidYMax) * 0.5;
    assert.ok(sampleInnerRadius(profile, midY) > 0.01);
  }

  const s = new Spring1D(0.2, { min: 0, max: 1 });
  s.setTarget(0.8);
  for (let i = 0; i < 200; i++) s.step(1 / 60);
  assert.ok(Math.abs(s.value - 0.8) < 0.01);

  const slosh = new SloshPendulum2D();
  slosh.impulse(1.5, 0.5);
  for (let i = 0; i < 60; i++) slosh.step(1 / 60, false, i / 60);
  assert.ok(Number.isFinite(slosh.x) && Math.abs(slosh.x) <= slosh.maxTilt);

  const jig = new MultiModeJiggle();
  jig.impulse(1.2);
  for (let i = 0; i < 60; i++) jig.step(1 / 60, true, i / 60);
  assert.ok(Number.isFinite(jig.squash.value));
});

test('format helpers: money formatting, donation power scaling, HTML escaping', () => {
  assert.ok(formatMoney(500, 'RUB').includes('₽'));
  assert.equal(formatMoney(10, 'USD'), '$10');
  assert.ok(computeDonationPower(5000, 'RUB') > computeDonationPower(100, 'RUB'));
  assert.equal(escapeHtml('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});

test('oauth: encodes scopes with %20, parses fragment without corrupting +, inspects JWT scopes', () => {
  const authUrl = buildAuthorizeUrl({
    clientId: '23558',
    redirectUri: 'https://dsintezns5.github.io/DA_Vessels/auth.html',
    state: 'abc123',
  });
  assert.ok(authUrl.includes('scope=oauth-user-show%20oauth-donation-subscribe'), 'Expected %20 scope encoding');
  assert.ok(!authUrl.includes('scope=oauth-user-show+'), 'Must not encode scope spaces as +');

  const parsed = parseAuthCallback('#access_token=tok+with+plus&token_type=Bearer&expires_in=31536000&state=abc123', '');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.accessToken, 'tok+with+plus');

  const payloadB64 = Buffer.from(
    JSON.stringify({ scopes: ['oauth-user-show', 'oauth-donation-subscribe'], exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  const jwtInfo = inspectJwtToken(`eyJhbGciOiJSUzI1NiJ9.${payloadB64}.sig`);
  assert.equal(jwtInfo.isJwt, true);
  assert.equal(jwtInfo.isExpired, false);
  assert.deepEqual(jwtInfo.scopes, ['oauth-user-show', 'oauth-donation-subscribe']);
  assert.equal(inspectJwtToken('short_api_key').isJwt, false);
});

test('worker/da-relay.js: enforces route allowlist, OPTIONS preflight, X-DA-Token, trailing slash origin, and Bearer auth', async () => {
  const preflight = await relayWorker.fetch(
    new Request('https://relay.test/api/v1/user/oauth', { method: 'OPTIONS', headers: { Origin: 'https://me.github.io' } }),
    { ALLOWED_ORIGIN: 'https://me.github.io/' }
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://me.github.io');
  assert.ok((preflight.headers.get('Access-Control-Allow-Headers') || '').includes('X-DA-Token'));

  const health = await relayWorker.fetch(new Request('https://relay.test/health', { method: 'GET' }), {});
  assert.equal(health.status, 200);

  const forbidden = await relayWorker.fetch(
    new Request('https://relay.test/api/v1/custom_alert', { method: 'POST', headers: { Authorization: 'Bearer abc' } }),
    {}
  );
  assert.equal(forbidden.status, 403);

  const noAuth = await relayWorker.fetch(
    new Request('https://relay.test/api/v1/user/oauth', { method: 'GET' }),
    {}
  );
  assert.equal(noAuth.status, 401);
});

test('api: uses X-DA-Token immediately for built-in relay and falls back on stripped Authorization', async () => {
  const seenHeaders = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    seenHeaders.push(init.headers);
    if (init.headers['X-DA-Token'] === 'tok_123') {
      return new Response(JSON.stringify({ data: { id: 1, name: 'Test', socket_connection_token: 'sock' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'No token' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    // 1) Built-in relay -> X-DA-Token on first try (1 request, zero 401!)
    const builtInClient = createDAApiClient({ token: 'tok_123', relay: BUILT_IN_DA_APP.relay });
    const u1 = await builtInClient.getUserOAuth();
    assert.equal(u1.id, 1);
    assert.equal(seenHeaders.length, 1);
    assert.equal(seenHeaders[0]['X-DA-Token'], 'tok_123');

    // 2) Custom relay where AdGuard strips Authorization -> retries with X-DA-Token and remembers it!
    seenHeaders.length = 0;
    const customClient = createDAApiClient({ token: 'tok_123', relay: 'https://custom-relay.workers.dev' });
    const u2 = await customClient.getUserOAuth();
    assert.equal(u2.id, 1);
    assert.equal(seenHeaders.length, 2);
    assert.equal(seenHeaders[0].Authorization, 'Bearer tok_123');
    assert.equal(seenHeaders[1]['X-DA-Token'], 'tok_123');
  } finally {
    globalThis.fetch = origFetch;
  }
});
