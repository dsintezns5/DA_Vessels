import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import * as THREE from '../assets/vendor/three/three.module.min.js';
import {
  mergeConfig,
  DEFAULT_CONFIG,
  STYLES,
  BUILT_IN_DA_APP,
  LABEL_FONTS,
  FPS_MIN,
  FPS_MAX,
  FPS_DEFAULT,
} from '../assets/js/core/config.js';
import { clampFrameRate, createFramePacer, describeFrameRate } from '../assets/js/core/fps.js';
import { encodePayload, decodePayload, decodeHash, buildObsUrl } from '../assets/js/core/codec.js';
import { createAlertQueue } from '../assets/js/core/queue.js';
import { formatMoney, computeDonationPower, escapeHtml } from '../assets/js/core/format.js';
import { parseCentrifugoFrame } from '../assets/js/da/centrifugo.js';
import { buildAuthorizeUrl, parseAuthCallback, inspectJwtToken } from '../assets/js/da/oauth.js';
import { createDAApiClient } from '../assets/js/da/api.js';
import * as profiles from '../assets/js/gfx/profiles.js';
import { radiusAtHeight } from '../assets/js/gfx/geometry.js';
import * as physics from '../assets/js/gfx/physics.js';
import * as particles from '../assets/js/gfx/particles.js';
import * as liquid from '../assets/js/gfx/liquid.js';
import * as volume from '../assets/js/gfx/volume.js';
import { WIDGETS, WIDGET_MAP, WIDGET_CATEGORIES, getWidgetMeta } from '../assets/js/widgets/registry.js';
import relayWorker from '../worker/da-relay.js';

const { VESSEL_PROFILES, buildProfileLUT, sampleInnerRadius } = profiles;
const { Spring1D, SloshPendulum2D, MultiModeJiggle } = physics;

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
  assert.equal(cfg.fx.fps, FPS_DEFAULT); // frame-rate limit defaults to 60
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

test('widgets registry: all 27 widgets have unique ids/icons, valid categories, palettes, schemas, and codec round-trip', async () => {
  assert.equal(WIDGETS.length, 27);
  const validCats = new Set(WIDGET_CATEGORIES.map((c) => c.id).filter((id) => id !== 'all'));
  const seenIds = new Set();
  const seenIcons = new Set();
  const hexRe = /^#[0-9a-f]{6}$/i;

  for (const w of WIDGETS) {
    assert.ok(!seenIds.has(w.id), `Duplicate widget id: ${w.id}`);
    seenIds.add(w.id);
    assert.ok(!seenIcons.has(w.icon), `Duplicate widget icon: ${w.icon} on ${w.id}`);
    seenIcons.add(w.icon);
    assert.equal(WIDGET_MAP[w.id], w);
    assert.equal(getWidgetMeta(w.id), w);
    assert.ok(validCats.has(w.category), `Invalid category ${w.category} on ${w.id}`);
    assert.equal(typeof w.create, 'function');
    for (const k of ['liquid', 'glow', 'glass', 'accent']) {
      assert.match(w.defaultPalette[k], hexRe, `Invalid defaultPalette.${k} on ${w.id}`);
    }
    for (const [pk, spec] of Object.entries(w.schema)) {
      if (spec.type === 'range') {
        assert.ok(spec.def >= spec.min && spec.def <= spec.max, `Out-of-range default for ${w.id}.${pk}`);
      } else if (spec.type === 'toggle') {
        assert.equal(typeof spec.def, 'boolean', `Non-boolean toggle default for ${w.id}.${pk}`);
      }
    }

    const cfg = mergeConfig({ widget: w.id, palette: { ...w.defaultPalette } }, w);
    const enc = await encodePayload(cfg, DEFAULT_CONFIG);
    const dec = await decodePayload(enc);
    assert.equal(dec.widget, w.id);
  }
});

test('widgets headless Three.js smoke test: all 27 widgets mount, update, handle donations, and dispose cleanly', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const mockCtx2D = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    shadowColor: '',
    shadowBlur: 0,
    fillRect: noop,
    clearRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    stroke: noop,
    fill: noop,
    arc: noop,
    fillText: noop,
    strokeText: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  globalThis.document = {
    createElement: () => ({ width: 512, height: 512, getContext: () => mockCtx2D }),
  };

  const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const mockMaterials = {
    getBokehTexture: () => dummyTex,
    getBubbleTexture: () => dummyTex,
    getStarTexture: () => dummyTex,
    getSnowflakeTexture: () => dummyTex,
    getCorkTextures: () => ({ map: dummyTex, bumpMap: dummyTex }),
    getWoodTextures: () => ({ map: dummyTex, bumpMap: dummyTex }),
    getHammeredBumpTexture: () => dummyTex,
    createOpticalGlassMaterial: (tint = '#ffffff', opts = {}) =>
      new THREE.MeshPhysicalMaterial({ color: new THREE.Color(tint), attenuationColor: new THREE.Color(tint), ...opts }),
    createCorkMaterial: (tint = '#c79b6b') => new THREE.MeshStandardMaterial({ color: new THREE.Color(tint) }),
    createWoodMaterial: (tint = '#a96c3a') => new THREE.MeshStandardMaterial({ color: new THREE.Color(tint) }),
    createBrassMaterial: (tint = '#e6b85c') => new THREE.MeshStandardMaterial({ color: new THREE.Color(tint) }),
    createCastIronMaterial: (tint = '#272a34') => new THREE.MeshStandardMaterial({ color: new THREE.Color(tint) }),
    createWaxMaterial: (tint = '#b91c1c') => new THREE.MeshPhysicalMaterial({ color: new THREE.Color(tint) }),
    dispose: () => {},
  };

  const mockStudio = {
    setCoreLight: () => {},
  };

  const ctx = {
    THREE,
    materials: mockMaterials,
    liquid,
    particles,
    volume,
    physics,
    profiles,
    studio: mockStudio,
    camera: new THREE.PerspectiveCamera(34, 1, 0.1, 40),
    getRaymarchSteps: () => 24,
    getPixelRatio: () => 1,
  };

  try {
    for (const meta of WIDGETS) {
      const cfg = mergeConfig({ widget: meta.id, palette: { ...meta.defaultPalette } }, meta);
      const inst = meta.create(ctx, cfg);
      assert.ok(inst && inst.object3d instanceof THREE.Object3D, `${meta.id}: missing object3d`);
      assert.equal(typeof inst.applyConfig, 'function', `${meta.id}: missing applyConfig`);
      assert.equal(typeof inst.setLevel, 'function', `${meta.id}: missing setLevel`);
      assert.equal(typeof inst.donate, 'function', `${meta.id}: missing donate`);
      assert.equal(typeof inst.update, 'function', `${meta.id}: missing update`);
      assert.equal(typeof inst.dispose, 'function', `${meta.id}: missing dispose`);

      inst.applyConfig(cfg);
      inst.setLevel(0.25);
      for (let f = 0; f < 8; f++) inst.update(1 / 60, f / 60);
      inst.donate({ id: 99, username: 'Tester', amount: 1000, currency: 'RUB', message: 'GG!' }, 1.25);
      inst.setLevel(0.85);
      for (let f = 8; f < 30; f++) inst.update(1 / 60, f / 60);

      // Verify finite transforms and GLSL ES 1.00 sanity across every mesh in the widget
      inst.object3d.traverse((obj) => {
        for (const v of [obj.position.x, obj.position.y, obj.position.z, obj.scale.x, obj.scale.y, obj.scale.z]) {
          assert.ok(Number.isFinite(v), `${meta.id}: non-finite transform on ${obj.type}`);
        }
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        for (const m of mats) {
          if (m.isShaderMaterial) {
            assert.ok(!/\binverse\s*\(/.test(m.vertexShader), `${meta.id}: GLSL ES 1.00 forbids inverse() in vertex shader!`);
            assert.ok(!/\binverse\s*\(/.test(m.fragmentShader), `${meta.id}: GLSL ES 1.00 forbids inverse() in fragment shader!`);
          }
        }
      });

      // Specific Hourglass regression check: opaque sand stream + uFlipSign uniform present
      if (meta.id === 'hourglass') {
        let foundFlipUniform = false;
        let foundOpaqueStream = false;
        inst.object3d.traverse((obj) => {
          if (obj.material?.uniforms?.uFlipSign) foundFlipUniform = true;
          if (obj.geometry?.type === 'CylinderGeometry' && obj.material?.transparent === false && obj.material?.emissive) {
            foundOpaqueStream = true;
          }
        });
        assert.ok(foundFlipUniform, 'hourglass: missing uFlipSign gravity uniform');
        assert.ok(foundOpaqueStream, 'hourglass: falling sand stream must be opaque (transparent: false)');
      }

      inst.dispose();
    }
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('fps: frame-rate limit is clamped to 30…60, defaults to 60, and survives codec round-trip', async () => {
  // Defaults: "standard" 60 FPS
  assert.equal(FPS_DEFAULT, 60);
  assert.equal(FPS_MIN, 30);
  assert.equal(FPS_MAX, 60);
  assert.equal(mergeConfig({}).fx.fps, 60);

  // Clamping / sanitising
  assert.equal(clampFrameRate(1000), 60);
  assert.equal(clampFrameRate(1), 30);
  assert.equal(clampFrameRate(29.4), 30);
  assert.equal(clampFrameRate(44.6), 45);
  assert.equal(clampFrameRate('30'), 30);
  assert.equal(clampFrameRate('abc'), 60);
  assert.equal(clampFrameRate(undefined), 60);
  assert.equal(clampFrameRate(null, 45), 45);
  assert.equal(clampFrameRate('', 45), 45, 'empty URL param (?fps=) must not clamp to 30');
  assert.equal(clampFrameRate(false, 45), 45);
  assert.equal(describeFrameRate(60), '60 FPS');
  assert.equal(describeFrameRate(30), '30 / 60 FPS');

  assert.equal(mergeConfig({ fx: { fps: 30 } }).fx.fps, 30);
  assert.equal(mergeConfig({ fx: { fps: 45 } }).fx.fps, 45);
  assert.equal(mergeConfig({ fx: { fps: 5 } }).fx.fps, 30, 'below minimum must clamp to 30');
  assert.equal(mergeConfig({ fx: { fps: 240 } }).fx.fps, 60, 'above maximum must clamp to 60');

  // Persists through the OBS link, so the overlay renders at the chosen rate
  const cfg = mergeConfig({ widget: 'slime', fx: { fps: 30 } });
  const enc = await encodePayload(cfg, DEFAULT_CONFIG);
  const dec = await decodePayload(enc);
  assert.equal(dec.fx.fps, 30);
  const url = new URL(await buildObsUrl('https://user.github.io/DA_Vessels/index.html', cfg, { token: 't', includeToken: true }));
  const hashCfg = await decodeHash(url.hash);
  assert.equal(hashCfg.config.fx.fps, 30);
});

test('fx.dof: bokeh-blur toggle defaults on, sanitises to boolean, and survives codec round-trip', async () => {
  assert.equal(mergeConfig({}).fx.dof, true);
  assert.equal(mergeConfig({ fx: { dof: false } }).fx.dof, false);
  assert.equal(mergeConfig({ fx: { dof: 'yes' } }).fx.dof, true, 'non-boolean truthy must sanitise to true');
  assert.equal(mergeConfig({ fx: { dof: 0 } }).fx.dof, false, 'falsy must sanitise to false');

  const cfg = mergeConfig({ widget: 'slime', fx: { dof: false } });
  const enc = await encodePayload(cfg, DEFAULT_CONFIG);
  const dec = await decodePayload(enc);
  assert.equal(dec.fx.dof, false, 'OFF state must persist through the OBS link codec');
  const url = new URL(await buildObsUrl('https://user.github.io/DA_Vessels/index.html', cfg, { token: 't', includeToken: true }));
  const hashCfg = await decodeHash(url.hash);
  assert.equal(hashCfg.config.fx.dof, false);
});

test('fps: frame pacer hits the exact target rate and never drifts', () => {
  // 60 Hz display, no limit -> every frame is rendered
  const p60 = createFramePacer(60);
  let rendered = 0;
  for (let i = 0; i < 600; i++) if (p60.shouldRender(i * (1000 / 60))) rendered++;
  assert.ok(rendered >= 595, `60 FPS target should render ~600 frames, got ${rendered}`);

  // 60 Hz display, 30 FPS cap -> every 2nd frame, and exactly half the frames
  const p30 = createFramePacer(30);
  rendered = 0;
  for (let i = 0; i < 600; i++) if (p30.shouldRender(i * (1000 / 60))) rendered++;
  assert.ok(rendered >= 298 && rendered <= 302, `30 FPS cap should render ~300 frames, got ${rendered}`);

  // 120 Hz display, 60 FPS cap -> still exactly ~60 frames per second (no drift)
  const p60on120 = createFramePacer(60);
  rendered = 0;
  for (let i = 0; i < 1200; i++) if (p60on120.shouldRender(i * (1000 / 120))) rendered++;
  assert.ok(rendered >= 595 && rendered <= 605, `60 FPS cap on 120 Hz should render ~600, got ${rendered}`);

  // 45 FPS cap on a 60 Hz display -> 45 frames per second on average
  const p45 = createFramePacer(45);
  rendered = 0;
  for (let i = 0; i < 600; i++) if (p45.shouldRender(i * (1000 / 60))) rendered++;
  assert.ok(rendered >= 440 && rendered <= 460, `45 FPS cap should render ~450 frames, got ${rendered}`);

  // Retargeting is live: 60 -> 30 takes effect immediately and clamps garbage input
  const live = createFramePacer(60);
  live.shouldRender(0);
  assert.equal(live.setFps(30), 30);
  assert.equal(live.fps, 30);
  assert.equal(live.setFps(999), 60);
  assert.equal(live.setFps(-5), 30);

  // Long stall (throttled tab / heavy hitch) resyncs instead of bursting catch-up frames
  const stall = createFramePacer(30);
  stall.shouldRender(0);
  assert.equal(stall.shouldRender(5000), true, 'must render after a long stall');
  assert.equal(stall.shouldRender(5000.5), false, 'must not render twice in one instant');
});

test('fps: a capped widget keeps real-time animation speed on 60/120/144 Hz displays', () => {
  // Mirrors engine.js: dt is measured from the last *rendered* frame, so capping the
  // frame rate must never slow the animation down (a 30 FPS cap on a 120 Hz screen
  // would otherwise play 2× slower).
  function simulate(targetFps, displayHz, seconds = 3) {
    const pacer = createFramePacer(targetFps);
    let lastRender = 0;
    let animSeconds = 0;
    let frames = 0;
    for (let i = 0; i < displayHz * seconds; i++) {
      const now = i * (1000 / displayHz);
      if (!pacer.shouldRender(now)) continue;
      animSeconds += Math.min(Math.max((now - lastRender) / 1000, 0.001), 0.05);
      lastRender = now;
      frames++;
    }
    return { animSeconds, frames, avgFps: frames / seconds };
  }

  for (const hz of [60, 120, 144]) {
    for (const target of [60, 45, 30]) {
      const r = simulate(target, hz);
      assert.ok(
        Math.abs(r.animSeconds - 3) < 0.1,
        `${target} FPS on ${hz} Hz: animation ran for ${r.animSeconds.toFixed(2)}s instead of 3s`
      );
      const tolerance = target === 45 ? 6 : 3; // 45 on 144 Hz alternates by design
      assert.ok(
        Math.abs(r.avgFps - target) < tolerance + 1,
        `${target} FPS on ${hz} Hz: rendered ${r.avgFps.toFixed(1)} FPS`
      );
    }
  }
});

test('fps: real engine module imports the pacer and exposes get/setTargetFps', async () => {
  const src = await readFile(new URL('../assets/js/gfx/engine.js', import.meta.url), 'utf8');
  assert.ok(src.includes("from '../core/fps.js'"), 'engine must use the shared frame pacer');
  assert.ok(src.includes('pacer.shouldRender(now)'), 'render loop must gate frames through the pacer');
  assert.ok(src.includes('setTargetFps'), 'engine must expose a live FPS setter');
  assert.ok(!/const dt = clamp\(\(now - lastNow\)/.test(src), 'dt must be measured from the last rendered frame');
});

test('material library: glass factory honours both call shapes and keys programs per material', async () => {
  // Two bugs this locks down, both of which made widgets look "flat but not broken":
  //
  // 1. Calling createOpticalGlassMaterial(colorHex, opts) against the object-only
  //    signature silently dropped EVERY option: the hex landed in `color` and the
  //    options object went in the bin, so `transmission: 0.90` and friends were
  //    ignored. That call shape was live in cozy.js / fantasy.js / scifi.js.
  // 2. customProgramCacheKey returned one constant for all glass materials. Three.js
  //    caches programs by that string, so the second glass of a scene reused the first
  //    one's compiled program and its own uniforms were never uploaded.
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const c2 = new Proxy({}, {
    get: (t, k) => (String(k).startsWith('create') ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  globalThis.document = { createElement: () => ({ width: 8, height: 8, getContext: () => c2 }) };
  try {
    const { createMaterialLibrary } = await import('../assets/js/gfx/materials.js');
    const lib = createMaterialLibrary(THREE);

    const byObject = lib.createOpticalGlassMaterial({ color: '#ff0000', transmission: 0.9, ior: 1.6 });
    const byPair = lib.createOpticalGlassMaterial('#ff0000', { transmission: 0.9, ior: 1.6 });
    const bare = lib.createOpticalGlassMaterial('#00ff00');

    for (const [label, mat] of [['object', byObject], ['(color, opts)', byPair]]) {
      assert.equal(mat.color.getHexString(), 'ff0000', `${label}: colour argument ignored`);
      assert.equal(mat.transmission, 0.9, `${label}: transmission option ignored`);
      assert.equal(mat.ior, 1.6, `${label}: ior option ignored`);
    }
    assert.equal(bare.color.getHexString(), '00ff00');
    assert.equal(bare.transmission, 0.94, 'defaults still apply');

    // Every material must get its own program key, otherwise uniforms leak between them.
    const keys = new Set([byObject, byPair, bare].map((m) => m.customProgramCacheKey()));
    assert.equal(keys.size, 3, 'glass materials must not share a program cache key');
    assert.notEqual(byObject.userData.glassAlphaUniforms, bare.userData.glassAlphaUniforms);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('lathe construction: a closed section never produces a raw open rim', () => {
  // Cheap structural guard used by the three "shell" widgets (pearl, jelly, anemone):
  // a body of revolution built from a point list is only watertight if the list starts
  // and ends on the axis. This is the exact mistake that made the cocoa saucer
  // invisible and the cauldron rim torn, so it is checked at the source now.
  const { buildLathePoints: buildPts } = profiles;

  const closed = buildPts(THREE, profiles.VESSEL_PROFILES.potion, { segments: 40, closeTop: true });
  assert.ok(closed[0].x < 0.02, 'starts on the axis');
  assert.ok(closed[closed.length - 1].x < 0.02, 'ends on the axis');

  // A rimmed vessel is closed through the lip/inner-wall path instead of the top cap.
  const rimmed = buildPts(THREE, profiles.VESSEL_PROFILES.honey, { segments: 40, rim: { inset: 0.038 } });
  assert.ok(rimmed[rimmed.length - 1].x < 0.02, 'rim path closes on the axis');
});

test('geometry helpers: lathe profile sampling and polygon-inset math', () => {
  // Linear profile: r goes 0.2 -> 0.6 between y = 0 and y = 1
  const pts = [
    [0.2, 0],
    [0.6, 1],
  ];
  assert.ok(Math.abs(radiusAtHeight(pts, 0) - 0.2) < 1e-9);
  assert.ok(Math.abs(radiusAtHeight(pts, 0.5) - 0.4) < 1e-9);
  assert.ok(Math.abs(radiusAtHeight(pts, 1) - 0.6) < 1e-9);
  assert.equal(radiusAtHeight(pts, -1), 0, 'outside the profile the surface does not exist');
  assert.equal(radiusAtHeight(pts, 2), 0);

  // The lava lamp relies on this to derive its glass rim radius from the same profile
  // that builds the lathe, so geometry and seat ring can never drift apart.
  const lampProfile = [
    [0.51, -0.62],
    [0.62, -0.28],
  ];
  assert.ok(Math.abs(radiusAtHeight(lampProfile, -0.62) - 0.51) < 1e-9);
  assert.ok(radiusAtHeight(lampProfile, -0.45) > 0.51);
});

test('z-fighting: no widget draws coplanar horizontal faces from two different meshes', () => {
  // Regression for the lava-lamp floor: the metal base plate, the lava volume bottom
  // and the glass rim all sat on y = -0.62 with 48 / 44 / 52 lathe segments, so the
  // depth test flipped per pixel along the chords → shimmering "petals" on stream.
  // Any future coplanar stack (cocoa saucer/mug, coin pile, marshmallows, lantern rim)
  // fails this test instead of silently looking broken in OBS.
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const mockCtx2D = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'center', textBaseline: 'middle',
    shadowColor: '', shadowBlur: 0, fillRect: noop, clearRect: noop, beginPath: noop, moveTo: noop,
    lineTo: noop, closePath: noop, stroke: noop, fill: noop, arc: noop, fillText: noop, strokeText: noop,
    save: noop, restore: noop, translate: noop, rotate: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  globalThis.document = { createElement: () => ({ width: 8, height: 8, getContext: () => mockCtx2D }) };

  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const stdMat = (o) => new THREE.MeshStandardMaterial(o);
  const mockMaterials = {
    getBokehTexture: () => tex,
    getBubbleTexture: () => tex,
    getStarTexture: () => tex,
    getSnowflakeTexture: () => tex,
    getCorkTextures: () => ({ map: tex, bumpMap: tex }),
    getWoodTextures: () => ({ map: tex, bumpMap: tex }),
    getHammeredBumpTexture: () => tex,
    // Mirrors the REAL signature: a single options object (see gfx/materials.js).
    createOpticalGlassMaterial: (o = {}) =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(o.color ?? '#ffffff'),
        transmission: o.transmission ?? 0.94,
        ior: o.ior ?? 1.5,
        roughness: o.roughness ?? 0.04,
        thickness: o.thickness ?? 0.4,
      }),
    createCorkMaterial: () => stdMat(),
    createWoodMaterial: () => stdMat(),
    createBrassMaterial: () => stdMat(),
    createCastIronMaterial: () => stdMat(),
    createWaxMaterial: () => new THREE.MeshPhysicalMaterial(),
    dispose: noop,
  };
  const ctx = {
    THREE, materials: mockMaterials, liquid, particles, volume, physics, profiles,
    studio: { setCoreLight: noop },
    camera: new THREE.PerspectiveCamera(34, 1, 0.1, 40),
    getRaymarchSteps: () => 24,
    getPixelRatio: () => 1,
  };

  const PLANE_TOL = 0.004;
  function coplanarPairs(object3d) {
    object3d.updateMatrixWorld(true);
    const faces = [];
    object3d.traverse((obj) => {
      const g = obj.geometry;
      if (!obj.isMesh || obj.isInstancedMesh) return;
      // Effective visibility: a mesh hidden by an ancestor group (e.g. inactive
      // digits67 skins stacked in one pivot) is never rasterized, so its faces
      // cannot Z-fight with anything.
      let shown = true;
      for (let p = obj; p; p = p.parent) {
        if (p.visible === false) {
          shown = false;
          break;
        }
      }
      if (!shown) return;
      if (!g || !g.attributes?.position) return;
      const pos = g.attributes.position;
      const idx = g.index;
      const count = idx ? idx.count : pos.count;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
      for (let i = 0; i < count; i += 3) {
        const i0 = idx ? idx.getX(i) : i;
        const i1 = idx ? idx.getX(i + 1) : i + 1;
        const i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(obj.matrixWorld);
        b.fromBufferAttribute(pos, i1).applyMatrix4(obj.matrixWorld);
        c.fromBufferAttribute(pos, i2).applyMatrix4(obj.matrixWorld);
        n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
        const area = n.length() * 0.5;
        if (area < 0.0012) continue;
        n.normalize();
        if (Math.abs(n.y) < 0.97) continue; // only flat horizontal faces can fight like this
        const cx = (a.x + b.x + c.x) / 3;
        const cz = (a.z + b.z + c.z) / 3;
        faces.push({
          y: (a.y + b.y + c.y) / 3,
          sign: Math.sign(n.y),
          tag: `${obj.geometry.type}#${obj.id}`,
          area,
          cx,
          cz,
          inner: Math.min(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), Math.hypot(c.x, c.z)),
          outer: Math.max(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), Math.hypot(c.x, c.z)),
          half: Math.max(
            Math.hypot(a.x - cx, a.z - cz),
            Math.hypot(b.x - cx, b.z - cz),
            Math.hypot(c.x - cx, c.z - cz)
          ),
        });
      }
    });
    const hits = [];
    for (let i = 0; i < faces.length; i++) {
      for (let j = i + 1; j < faces.length; j++) {
        const A = faces[i];
        const B = faces[j];
        if (A.tag === B.tag) continue; // contiguous surface of one mesh
        if (Math.abs(A.y - B.y) > PLANE_TOL) continue;
        // Antiparallel (funnel vs mound) surfaces face away from each other and cannot fight
        if (A.sign !== B.sign && A.area < 0.3) continue;
        if (A.inner > B.outer + 0.01 || B.inner > A.outer + 0.01) continue;
        if (Math.hypot(A.cx - B.cx, A.cz - B.cz) > Math.max(A.half, B.half) * 0.75) continue;
        hits.push(`${A.tag} vs ${B.tag} at y=${A.y.toFixed(3)}`);
      }
    }
    return hits;
  }

  try {
    const failures = [];
    for (const meta of WIDGETS) {
      const cfg = mergeConfig({ widget: meta.id, palette: { ...meta.defaultPalette } }, meta);
      const inst = meta.create(ctx, cfg);
      // Check both the mount state and a few animated frames (idle sway changes overlaps)
      for (const frame of [null, 1, 30, 90]) {
        if (frame !== null) inst.update(1 / 60, frame / 60);
        for (const hit of coplanarPairs(inst.object3d)) {
          failures.push(`${meta.id}: ${hit}`);
        }
      }
      inst.dispose();
    }
    assert.deepEqual([...new Set(failures)], [], 'coplanar surfaces detected (Z-fighting risk)');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('lava lamp floor: the metal base, glass seat and lava volume never share a plane', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const c2 = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    shadowColor: '', shadowBlur: 0, fillRect: noop, clearRect: noop, beginPath: noop, moveTo: noop,
    lineTo: noop, closePath: noop, stroke: noop, fill: noop, arc: noop, fillText: noop, strokeText: noop,
    save: noop, restore: noop, translate: noop, rotate: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  globalThis.document = { createElement: () => ({ width: 8, height: 8, getContext: () => c2 }) };
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const stdMat = (o) => new THREE.MeshStandardMaterial(o);
  const materials = {
    getBokehTexture: () => tex, getBubbleTexture: () => tex, getStarTexture: () => tex,
    getSnowflakeTexture: () => tex,
    getCorkTextures: () => ({ map: tex, bumpMap: tex }),
    getWoodTextures: () => ({ map: tex, bumpMap: tex }),
    getHammeredBumpTexture: () => tex,
    // Mirrors the REAL signature: a single options object (see gfx/materials.js).
    createOpticalGlassMaterial: (o = {}) =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(o.color ?? '#ffffff'),
        transmission: o.transmission ?? 0.94,
        ior: o.ior ?? 1.5,
        roughness: o.roughness ?? 0.04,
        thickness: o.thickness ?? 0.4,
      }),
    createCorkMaterial: () => stdMat(), createWoodMaterial: () => stdMat(),
    createBrassMaterial: () => stdMat(), createCastIronMaterial: () => stdMat(),
    createWaxMaterial: () => new THREE.MeshPhysicalMaterial(), dispose: noop,
  };
  const ctx = {
    THREE, materials, liquid, particles, volume, physics, profiles,
    studio: { setCoreLight: noop },
    camera: new THREE.PerspectiveCamera(34, 1, 0.1, 40),
    getRaymarchSteps: () => 24, getPixelRatio: () => 1,
  };
  try {
    const meta = getWidgetMeta('lavalamp');
    const inst = meta.create(ctx, mergeConfig({ widget: 'lavalamp', palette: { ...meta.defaultPalette } }, meta));
    inst.object3d.updateMatrixWorld(true);

    let metalBase = null;
    let glass = null;
    let lava = null;
    inst.object3d.traverse((o) => {
      if (!o.isMesh || o.geometry.type !== 'LatheGeometry') return;
      const box = new THREE.Box3().setFromObject(o);
      if (o.material?.type === 'MeshStandardMaterial' && box.min.y < -1.0) metalBase = o; // chassis, not the top cap
      if (o.material?.type === 'MeshPhysicalMaterial') glass = o;
      if (o.material?.type === 'ShaderMaterial') lava = o;
    });
    assert.ok(metalBase && glass && lava, 'lava lamp parts must be identifiable');

    const lowY = (mesh) => {
      const box = new THREE.Box3().setFromObject(mesh);
      return box.min.y;
    };
    const glassBottom = lowY(glass);
    const lavaBottom = lowY(lava);
    const baseTop = new THREE.Box3().setFromObject(metalBase).max.y;

    // The metal chassis closes on a CONE now; its highest point must stay below the glass.
    assert.ok(baseTop < glassBottom, `metal base top (${baseTop}) must sit below the glass seat (${glassBottom})`);
    assert.ok(lavaBottom > glassBottom + 0.01, `lava floor (${lavaBottom}) must be above the glass seat (${glassBottom})`);
    // And every part keeps the same segment count, so no faceting mismatch can appear.
    for (const m of [metalBase, glass, lava]) {
      assert.equal(m.geometry.parameters.segments, 52, 'lava lamp lathes must share segment counts');
    }
    inst.dispose();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('glass mouths: potion & honey are closed double-walled vessels (no culled open ring)', async () => {
  // Regression for the "torn glass" seen around the cork / honey dipper when looking at
  // the vessel from above. The root cause was NOT flipped normals: the neck was a
  // zero-thickness lathe with an OPEN top and glass is FronmSide, so from above the far
  // half of the lip was back-facing and culled, while getVolumeTransmissionRay()
  // refracted along an outward-up normal and LEFT the bottle instead of entering it.
  const { buildLathePoints: buildPts } = await import('../assets/js/gfx/profiles.js');

  const inspect = (pts, mouthY) => {
    const ys = pts.map((p) => p.y);
    const yTop = Math.max(...ys);
    // Wall thickness at the mouth plane: the widest and the narrowest radius of the
    // section that the camera sees as the lip ring when it looks down the neck.
    const ring = pts.filter((p) => Math.abs(p.y - mouthY) < 1e-4 && p.x > 0.02);
    const below = pts.filter((p) => p.y < yTop - 2e-3 && p.x > 0.05);
    return {
      lipSpread: ring.length ? Math.max(...ring.map((p) => p.x)) - Math.min(...ring.map((p) => p.x)) : 0,
      innerSkin: below.length,
      closesOnAxis: pts[pts.length - 1].x < 0.02,
      maxY: yTop,
    };
  };

  // The old, rot-prone construction must stay reproducible so this test keeps proving
  // the difference rather than just re-asserting the current numbers.
  const legacy = inspect(buildPts(THREE, profiles.VESSEL_PROFILES.potion, { segments: 80, closeBottom: true }), profiles.VESSEL_PROFILES.potion.yMax);
  assert.equal(legacy.lipSpread, 0, 'a plain lathe neck has a zero-width lip (a raw open edge)');

  for (const [id, inset] of [['potion', 0.032], ['honey', 0.038]]) {
    const prof = profiles.VESSEL_PROFILES[id];
    const pts = buildPts(THREE, prof, { segments: 80, closeBottom: true, rim: { inset } });
    const r = inspect(pts, prof.yMax);

    // 1. A real lip the camera can see from above, with the wall's thickness.
    assert.ok(r.lipSpread > inset * 0.8, `${id}: lip is only ${r.lipSpread.toFixed(4)} wide`);

    // 2. A real inner skin, running from the mouth all the way down the vessel.
    const innerYs = pts.filter((p) => p.y < r.maxY - 2e-3 && p.x > 0.05).map((p) => p.y);
    assert.ok(Math.min(...innerYs) < prof.yMin + 0.12, `${id}: inner wall stops at y=${Math.min(...innerYs)}`);

    // 3. The wall is watertight: closed on the axis at the base, and the lip closes it at
    //    the top, so there is no open edge for FrontSide culling to tear open.
    assert.ok(r.closesOnAxis, `${id}: glass wall is not closed on the axis`);

    // 4. The inner skin must stay INSIDE the outer profile at every height, and never
    //    poke out — that would be a second, inverted skin inside the glass.
    for (const p of pts) {
      if (p.x < 0.02) continue;
      const outer = prof.radiusAt(Math.min(Math.max(p.y, prof.yMin), prof.yMax));
      assert.ok(p.x <= outer + 1e-6, `${id}: surface escapes the profile at y=${p.y.toFixed(3)} (r=${p.x.toFixed(3)} > ${outer.toFixed(3)})`);
    }

    // 5. No horizontal disc may sit anywhere above the base: an earlier version closed the
    //    neck with a flat floor, which cut through the honey dipper shaft and landed exactly
    //    on the cork's bottom cap (a coplanar-surface artefact, the same class as the
    //    lava-lamp shimmer). Only the base may span from the axis out to the wall.
    const levels = new Map();
    for (const p of pts) {
      const k = p.y.toFixed(4);
      const cur = levels.get(k) || { axis: false, wide: false };
      if (p.x < 0.02) cur.axis = true;
      if (p.x > 0.05) cur.wide = true;
      levels.set(k, cur);
    }
    for (const [y, lvl] of levels) {
      if (lvl.axis && lvl.wide) {
        assert.ok(Number(y) < prof.yMin + 0.03, `${id}: a flat disc sits inside the vessel at y=${y}`);
      }
    }
  }
});

test('glass mouths: potion & honey shells are closed, solid and render front-facing', async () => {
  // Verified on the real widget: the glass shell must be a watertight 2-manifold whose
  // mouth is a visible lip, not a hole the camera can look through.
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const c2 = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    shadowColor: '', shadowBlur: 0, fillRect: noop, clearRect: noop, beginPath: noop, moveTo: noop,
    lineTo: noop, closePath: noop, stroke: noop, fill: noop, arc: noop, fillText: noop, strokeText: noop,
    save: noop, restore: noop, translate: noop, rotate: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  globalThis.document = { createElement: () => ({ width: 8, height: 8, getContext: () => c2 }) };
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const stdMat = (o) => new THREE.MeshStandardMaterial(o);
  const materials = {
    getBokehTexture: () => tex, getBubbleTexture: () => tex, getStarTexture: () => tex,
    getSnowflakeTexture: () => tex,
    getCorkTextures: () => ({ map: tex, bumpMap: tex }),
    getWoodTextures: () => ({ map: tex, bumpMap: tex }),
    getHammeredBumpTexture: () => tex,
    // Mirrors the REAL signature: a single options object (see gfx/materials.js).
    createOpticalGlassMaterial: (o = {}) =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(o.color ?? '#ffffff'),
        transmission: o.transmission ?? 0.94,
        ior: o.ior ?? 1.5,
        roughness: o.roughness ?? 0.04,
        thickness: o.thickness ?? 0.4,
      }),
    createCorkMaterial: () => stdMat(), createWoodMaterial: () => stdMat(),
    createBrassMaterial: () => stdMat(), createCastIronMaterial: () => stdMat(),
    createWaxMaterial: () => new THREE.MeshPhysicalMaterial(), dispose: noop,
  };
  const ctx = {
    THREE, materials, liquid, particles, volume, physics, profiles,
    studio: { setCoreLight: noop },
    camera: new THREE.PerspectiveCamera(34, 1, 0.1, 40),
    getRaymarchSteps: () => 24, getPixelRatio: () => 1,
  };
  try {
    for (const id of ['potion', 'honey']) {
      const meta = getWidgetMeta(id);
      const inst = meta.create(ctx, mergeConfig({ widget: id, palette: { ...meta.defaultPalette } }, meta));
      inst.update(1 / 60, 0.5);
      inst.object3d.updateMatrixWorld(true);
      const shells = [];
      inst.object3d.traverse((o) => {
        if (o.isMesh && o.material?.transmission > 0.8 && o.geometry.type === 'LatheGeometry') shells.push(o);
      });
      assert.equal(shells.length, 1, `${id}: expected exactly one glass shell`);
      const shell = shells[0];
      assert.equal(shell.material.side, THREE.FrontSide, `${id}: a closed solid needs no DoubleSide`);

      const pos = shell.geometry.attributes.position;
      const v = new THREE.Vector3();
      let maxY = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(shell.matrixWorld);
        maxY = Math.max(maxY, v.y);
      }
      // The mouth section (crown of the rolled lip + both skins just below it) must be a
      // ring with real wall thickness, not a single radius.
      const lipRadii = [];
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(shell.matrixWorld);
        const r = Math.hypot(v.x, v.z);
        if (v.y > maxY - 0.035 && r > 0.02) lipRadii.push(r);
      }
      const spread = Math.max(...lipRadii) - Math.min(...lipRadii);
      assert.ok(spread > 0.01, `${id}: mouth lip has no width (spread ${spread.toFixed(4)})`);

      // Sanity: the shell must be watertight — every edge shared by exactly two faces —
      // apart from the intentional 0.5 mm axis pinholes that LatheGeometry always leaves
      // where the profile touches the rotation axis.
      const idx = shell.geometry.index;
      assert.ok(idx, `${id}: expected an indexed lathe geometry`);
      // Weld positions first: the lathe seam duplicates vertices that coincide to ~1e-7.
      const weld = new Map();
      const cid = new Int32Array(pos.count);
      const radiusOf = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        // Local space: the widget scales its pivots, so a world-space radius is misleading
        // when deciding whether an edge belongs to the 0.5 mm axis pinhole.
        radiusOf[i] = Math.hypot(v.x, v.z);
        const k = `${Math.round(v.x * 1e5)}_${Math.round(v.y * 1e5)}_${Math.round(v.z * 1e5)}`;
        if (!weld.has(k)) weld.set(k, i);
        cid[i] = weld.get(k);
      }
      const edgeCount = new Map();
      for (let f = 0; f < idx.count; f += 3) {
        const tri = [cid[idx.getX(f)], cid[idx.getX(f + 1)], cid[idx.getX(f + 2)]];
        for (let e = 0; e < 3; e++) {
          const a = tri[e];
          const b = tri[(e + 1) % 3];
          if (a === b) continue;
          const k = a < b ? `${a}|${b}` : `${b}|${a}`;
          const rec = edgeCount.get(k);
          if (rec) rec.n += 1;
          else edgeCount.set(k, { n: 1, a, b });
        }
      }
      let openEdges = 0;
      for (const rec of edgeCount.values()) {
        if (rec.n === 2) continue;
        if (Math.max(radiusOf[rec.a], radiusOf[rec.b]) < 0.005) continue; // axis pinholes
        openEdges += 1;
      }
      assert.equal(openEdges, 0, `${id}: glass shell has ${openEdges} open edges away from the axis`);
      inst.dispose();
    }
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('lathe solids: every closed body of revolution is watertight and lit on the right side', () => {
  // Regression for the cocoa saucer: its point list stopped at r = 0.86 instead of
  // returning to the axis. LatheGeometry treats the point list as a 2D CROSS-SECTION,
  // so an unclosed list is an open sheet: every surviving normal pointed DOWN
  // (outward = away from the body), and with FrontSide the whole dish top was
  // back-facing and culled. The plate under the mug was literally not drawn and the
  // checkerboard showed through it — it looked like a transparent saucer.
  //
  // A body of revolution that reads as solid must therefore
  //   (a) start AND end on the rotation axis (closed section), and
  //   (b) expose normals facing UP along its top silhouette and DOWN along its bottom,
  //       otherwise the camera above sees nothing.
  // Open sheets are still legitimate for glass shells (they are closed elsewhere) and
  // for the shader-driven inner liquid hulls, so those keep an explicit allow-list.
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const c2proxy = new Proxy({}, {
    get: (t, k) => (String(k).startsWith('create') ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  globalThis.document = { createElement: () => ({ width: 8, height: 8, getContext: () => c2proxy }) };
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const stdMat = (o) => new THREE.MeshStandardMaterial(o);
  const materials = {
    getBokehTexture: () => tex, getBubbleTexture: () => tex, getStarTexture: () => tex,
    getSnowflakeTexture: () => tex,
    getCorkTextures: () => ({ map: tex, bumpMap: tex }),
    getWoodTextures: () => ({ map: tex, bumpMap: tex }),
    getHammeredBumpTexture: () => tex,
    createOpticalGlassMaterial: (o = {}) =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(o.color ?? '#ffffff'),
        transmission: o.transmission ?? 0.94,
        ior: o.ior ?? 1.5,
        roughness: o.roughness ?? 0.04,
        thickness: o.thickness ?? 0.4,
      }),
    createCorkMaterial: () => stdMat(), createWoodMaterial: () => stdMat(),
    createBrassMaterial: () => stdMat(), createCastIronMaterial: () => stdMat(),
    createWaxMaterial: () => new THREE.MeshPhysicalMaterial(), dispose: noop,
  };
  const ctx = {
    THREE, materials, liquid, particles, volume, physics, profiles,
    studio: { setCoreLight: noop },
    camera: new THREE.PerspectiveCamera(34, 1, 0.1, 40),
    getRaymarchSteps: () => 24, getPixelRatio: () => 1,
  };

  // Meshes that are intentionally open sheets (glass shells closed by a lip elsewhere,
  // or raymarched liquid hulls drawn by a ShaderMaterial).
  const openSheetOk = (obj) => obj.material?.isShaderMaterial === true || obj.material?.transmission > 0.5;

  try {
    const failures = [];
    let checked = 0;
    for (const meta of WIDGETS) {
      const inst = meta.create(ctx, mergeConfig({ widget: meta.id, palette: { ...meta.defaultPalette } }, meta));
      for (let f = 0; f < 4; f++) inst.update(1 / 60, f / 60);
      inst.object3d.updateMatrixWorld(true);
      inst.object3d.traverse((obj) => {
        if (!obj.isMesh || obj.geometry.type !== 'LatheGeometry') return;
        if (openSheetOk(obj)) return;
        const pts = obj.geometry.parameters.points;
        const r0 = pts[0].x;
        const rN = pts[pts.length - 1].x;
        if (r0 > 0.02 || rN > 0.02) {
          failures.push(
            `${meta.id}: ${obj.geometry.type} section is open (starts r=${r0.toFixed(3)}, ends r=${rN.toFixed(3)}) — its upward faces will be culled`
          );
          return;
        }
        // Closed section: the top of the body must be front-facing from above.
        checked++;
        const pos = obj.geometry.attributes.position;
        const nor = obj.geometry.attributes.normal;
        const v = new THREE.Vector3();
        const n = new THREE.Vector3();
        let up = 0;
        let down = 0;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          n.fromBufferAttribute(nor, i);
          if (Math.hypot(v.x, v.z) < 0.02) continue;
          if (n.y > 0.35) up++;
          else if (n.y < -0.35) down++;
        }
        if (up === 0) failures.push(`${meta.id}: closed lathe has no upward-facing surface`);
        if (down === 0) failures.push(`${meta.id}: closed lathe has no downward-facing surface`);
      });
      inst.dispose();
    }
    assert.deepEqual([...new Set(failures)], [], 'open/inverted lathe sections detected');
    assert.ok(checked > 10, `expected to inspect the closed lathes of every widget, got ${checked}`);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('organic: scallop valve is fluted through its thickness and closed back to the axis', async () => {
  // The first valve was a plain surface of revolution: LatheGeometry can only revolve a
  // fixed radius profile, so the "ribs" it was given varied with height instead of with
  // angle, and the result was a smooth bowl with a perfectly round rim. The flutes have
  // to modulate radius *and* height with theta, which means a hand-swept skin.
  const { buildValveSection, buildValveGeometry } = await import('../assets/js/gfx/organic.js');
  const spec = buildValveSection({ radius: 0.95, ribs: 9, ribDepth: 0.05 });
  const geo = buildValveGeometry(THREE, spec, 72);
  const pos = geo.attributes.position;

  assert.ok(pos.count > 1000, 'valve must have a real skin, not a token quad strip');

  // Scan the rim ring: radius must vary with theta, otherwise there are no scallops.
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
  const rimR = [];
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > maxY - 0.02) rimR.push(Math.hypot(pos.getX(i), pos.getZ(i)));
  }
  const spread = Math.max(...rimR) - Math.min(...rimR);
  assert.ok(spread > 0.01, `rim must be scalloped, radius spread was ${spread.toFixed(4)}`);

  // Both skins must start on the axis (closed solid, no see-through gap at the hinge).
  const axisVerts = [];
  for (let i = 0; i < pos.count; i++) {
    if (Math.hypot(pos.getX(i), pos.getZ(i)) < 0.01) axisVerts.push(i);
  }
  assert.ok(axisVerts.length >= 2, 'both outer and inner skin must close onto the axis');

  // And it must have an interior: normals pointing back towards the axis exist.
  const nor = geo.attributes.normal;
  let inward = 0;
  const r = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    r.set(pos.getX(i), 0, pos.getZ(i));
    if (r.length() < 0.2) continue;
    n.fromBufferAttribute(nor, i);
    if (n.dot(r.normalize()) < -0.3) inward++;
  }
  assert.ok(inward > 50, `nacre lining missing: only ${inward} inward normals`);
});

test('organic: tentacles are closed solids that hang along -Y from the origin', async () => {
  // Tentacles are modelled hanging down and then rotated into place by the widgets. Two
  // bugs came from getting this wrong: arms buried in the base (rotated the wrong way) and
  // an open tube (a taper that never reaches zero radius) showing its hollow inside.
  const { closedTentacle } = await import('../assets/js/gfx/organic.js');
  const t = closedTentacle(THREE, { length: 1.2, baseRadius: 0.06, tipRadius: 0.012, segments: 16, radialSegments: 7 });

  assert.ok(Math.abs(t.spine[0].y) < 1e-6, 'tentacle must start at the origin');
  assert.ok(Math.abs(t.spine[t.spine.length - 1].y + 1.2) < 1e-6, 'tentacle must hang along -Y');
  assert.ok(t.caps.length === 2, 'both ends need caps');
  assert.ok(t.caps[0].radius > t.caps[1].radius, 'base cap must be wider than the tip cap');
  assert.ok(t.radiusAt(1) > 0, 'tip radius must stay positive so the tube never self-closes');
  assert.ok(t.geometry.attributes.position.count > 100, 'tube must be tessellated');
});

test('jelly: tentacles and oral arms are seated on the rim, and stay seated while squashing', async () => {
  // The bug this locks down: the bell is a closed lathe of radius ~0.79, but the tentacles
  // started at radius 0.42-0.56 and the oral arms at 0.42 — a visible gap of 0.12-0.19 where
  // the filaments hung in mid-air under the dome. Worse, the bell scales non-uniformly
  // (squash & stretch, sxz = 1/sqrt(sy)), so a rim fixed in space would detach again during
  // every donation. Everything that must touch the bell now hangs off one rim anchor that
  // copies the bell's live rotation, height and horizontal scale.
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const c2 = new Proxy({}, { get: (t, k) => (String(k).startsWith('create') ? () => ({ addColorStop: noop }) : noop), set: () => true });
  globalThis.document = { createElement: () => ({ width: 8, height: 8, getContext: () => c2 }) };
  try {
    const { createMaterialLibrary } = await import('../assets/js/gfx/materials.js');
    const { getWidgetMeta } = await import('../assets/js/widgets/registry.js');
    const liquid = await import('../assets/js/gfx/liquid.js');
    const particles = await import('../assets/js/gfx/particles.js');
    const volume = await import('../assets/js/gfx/volume.js');
    const physics = await import('../assets/js/gfx/physics.js');
    const profiles = await import('../assets/js/gfx/profiles.js');
    const materials = createMaterialLibrary(THREE);
    const ctx = {
      THREE, materials, liquid, particles, volume, physics, profiles,
      studio: { setCoreLight: noop },
      camera: new THREE.PerspectiveCamera(34, 1, 0.1, 40),
      getRaymarchSteps: () => 12, getPixelRatio: () => 1,
    };
    const meta = getWidgetMeta('jelly');
    const { mergeConfig } = await import('../assets/js/core/config.js');
    const inst = meta.create(ctx, mergeConfig({ widget: 'jelly', palette: { ...meta.defaultPalette } }, meta));

    // Reference point: the widest ring of the bell, i.e. its rim. Attach a probe to the bell
    // itself at one azimuth, and compare the tentacle start at the same azimuth.
    let bell = null;
    let tentacle = null;
    inst.update(1 / 60, 0);
    inst.object3d.updateMatrixWorld(true);
    inst.object3d.traverse((o) => {
      if (o.isMesh && o.geometry.type === 'LatheGeometry' && !bell) bell = o;
      if (o.isMesh && o.geometry.type === 'TubeGeometry' && o.renderOrder !== 5 && !tentacle) tentacle = o;
    });
    assert.ok(bell && tentacle, 'jelly must expose a bell and at least one tentacle');

    const pos = bell.geometry.attributes.position;
    let rimIdx = -1;
    let rimR = -1;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r > rimR) { rimR = r; rimIdx = i; }
    }
    const rimLocal = new THREE.Vector3().fromBufferAttribute(pos, rimIdx);
    const tw0 = new THREE.Vector3().setFromMatrixPosition(tentacle.matrixWorld);
    const azimuth = Math.atan2(tw0.z, tw0.x);
    const probe = new THREE.Object3D();
    probe.position.set(Math.cos(azimuth) * rimR, rimLocal.y, Math.sin(azimuth) * rimR);
    bell.add(probe);

    const gap = () => {
      inst.object3d.updateMatrixWorld(true);
      const t = new THREE.Vector3().setFromMatrixPosition(tentacle.matrixWorld);
      const r = new THREE.Vector3().setFromMatrixPosition(probe.matrixWorld);
      return t.distanceTo(r);
    };

    const rest = gap();
    assert.ok(rest < 0.03, `tentacle must start on the rim, gap was ${rest.toFixed(3)}`);

    inst.donate({}, 1);
    let worst = 0;
    let minBellScale = Infinity;
    for (let f = 0; f < 120; f++) {
      inst.update(1 / 60, 1 + f / 60);
      worst = Math.max(worst, gap());
      minBellScale = Math.min(minBellScale, bell.scale.x);
    }
    assert.ok(minBellScale < 0.99, 'the donation squash must actually deform the bell for this test to mean anything');
    assert.ok(worst < 0.05, `tentacle drifted off the rim during the squash: ${worst.toFixed(3)}`);

    inst.dispose();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('jelly: thick oral arms live in the CENTRE of the bell, separate from the rim filaments', async () => {
  // The arms kept getting lost in two opposite ways, and neither was caught by the rim test:
  //   * all four were parked at y = 0.42 on the axis, where the broad ribbons z-fought each
  //     other into invisibility;
  //   * then they were moved out to the rim to escape that, which made them a second ring of
  //     filaments (radius 0.695 vs 0.803) and they stopped being a distinct, heavy element.
  // What the widget must guarantee: a small number of genuinely THICK arms starting near the
  // axis, clearly separated from the thin tentacles that hang on the rim.
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = { devicePixelRatio: 1 };
  const noop = () => {};
  const c2 = new Proxy({}, { get: (t, k) => (String(k).startsWith('create') ? () => ({ addColorStop: noop }) : noop), set: () => true });
  globalThis.document = { createElement: () => ({ width: 8, height: 8, getContext: () => c2 }) };
  try {
    const { createMaterialLibrary } = await import('../assets/js/gfx/materials.js');
    const { getWidgetMeta } = await import('../assets/js/widgets/registry.js');
    const liquid = await import('../assets/js/gfx/liquid.js');
    const particles = await import('../assets/js/gfx/particles.js');
    const volume = await import('../assets/js/gfx/volume.js');
    const physics = await import('../assets/js/gfx/physics.js');
    const profiles = await import('../assets/js/gfx/profiles.js');
    const { mergeConfig } = await import('../assets/js/core/config.js');
    const materials = createMaterialLibrary(THREE);
    const ctx = {
      THREE, materials, liquid, particles, volume, physics, profiles,
      studio: { setCoreLight: noop },
      camera: new THREE.PerspectiveCamera(34, 1, 0.1, 40),
      getRaymarchSteps: () => 12, getPixelRatio: () => 1,
    };
    const meta = getWidgetMeta('jelly');
    const inst = meta.create(ctx, mergeConfig({ widget: 'jelly', palette: { ...meta.defaultPalette } }, meta));
    for (let f = 0; f < 30; f++) inst.update(1 / 60, f / 60);
    inst.object3d.updateMatrixWorld(true);

    const arms = [];
    const filaments = [];
    inst.object3d.traverse((o) => {
      if (!o.isMesh || o.geometry.type !== 'TubeGeometry') return;
      // The arms are the only transparent tubes; the filaments are opaque.
      if (o.material.transparent) arms.push(o); else filaments.push(o);
    });

    assert.ok(arms.length >= 2 && arms.length <= 3, `expected 2-3 oral arms, got ${arms.length}`);
    assert.ok(filaments.length >= 8, `expected the thin rim filaments to still exist, got ${filaments.length}`);

    const worldR = (o) => {
      const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
      return Math.hypot(p.x, p.z);
    };
    // True tube thickness: the radius of the FIRST ring of vertices (the base ring). Taking
    // the bounding spread instead measures how far the animated arm has swayed, not how
    // thick it is — a thin filament with a wide sweep would score thicker than a fat arm.
    const baseRadius = (o) => {
      const pos = o.geometry.attributes.position;
      // Ring 0 is the first rad + 1 vertices (laid out as s * (rad + 1) + k).
      const rad = o.material.transparent ? 12 : 6;
      const ring = Math.min(rad + 1, pos.count);
      let cx = 0, cz = 0;
      for (let i = 0; i < ring; i++) { cx += pos.getX(i); cz += pos.getZ(i); }
      cx /= ring; cz /= ring;
      let r = 0;
      for (let i = 0; i < ring; i++) r = Math.max(r, Math.hypot(pos.getX(i) - cx, pos.getZ(i) - cz));
      return r;
    };
    // A thin filament is ~0.02 wide; a base radius of the fat arms must be several times that.
    const thinnestFilament = Math.min(...filaments.map(baseRadius));
    const thinnestArm = Math.min(...arms.map(baseRadius));
    assert.ok(
      thinnestArm > thinnestFilament * 4,
      `arms must be clearly thicker than the filaments: ${thinnestArm.toFixed(3)} vs ${thinnestFilament.toFixed(3)}`
    );

    // Centre vs rim: every arm must start well inside the outermost filament ring.
    const innerFilament = Math.min(...filaments.map(worldR));
    for (const a of arms) {
      assert.ok(
        worldR(a) < innerFilament * 0.4,
        `oral arm must start near the axis, was at r=${worldR(a).toFixed(3)} vs filaments at ${innerFilament.toFixed(3)}`
      );
    }

    // They must emerge from the bell, not float below it: the top of each arm reaches up
    // past the bell's lowest point.
    let bell = null;
    inst.object3d.traverse((o) => { if (o.isMesh && o.geometry.type === 'LatheGeometry' && !bell) bell = o; });
    const bellBottom = new THREE.Box3().setFromObject(bell).min.y;
    for (const a of arms) {
      assert.ok(
        new THREE.Box3().setFromObject(a).max.y > bellBottom,
        'oral arm must start inside the bell, not hang below it'
      );
    }

    // And they must fork: the ribbon is markedly wider near the tip than in its middle.
    const arm = arms[0];
    const pos = arm.geometry.attributes.position;
    let mid = 0;
    let tip = 0;
    let minY = 0;
    let maxY = 0;
    for (let i = 0; i < pos.count; i++) { minY = Math.min(minY, pos.getY(i)); maxY = Math.max(maxY, pos.getY(i)); }
    const span = maxY - minY;
    for (let i = 0; i < pos.count; i++) {
      const u = (maxY - pos.getY(i)) / span; // 0 at base, 1 at tip
      if (u > 0.3 && u < 0.5) mid = Math.max(mid, Math.abs(pos.getX(i)));
      if (u > 0.9) tip = Math.max(tip, Math.abs(pos.getX(i)));
    }
    assert.ok(mid > 0, 'arm geometry must be non-empty');
    assert.ok(tip > mid * 1.25, `arms must fork towards the tip: ${mid.toFixed(3)} -> ${tip.toFixed(3)}`);

    inst.dispose();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});
