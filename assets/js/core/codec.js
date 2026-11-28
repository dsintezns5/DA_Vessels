import { CONFIG_VERSION, DEFAULT_CONFIG, extractDiff } from './config.js';

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function compressDeflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const res = new Response(cs.readable);
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function decompressDeflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not supported in this browser.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const res = new Response(ds.readable);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Encodes config diff into a compact URL-safe token (`z.<b64url>` or `j.<b64url>`).
 */
export async function encodePayload(cfg, baseConfig = DEFAULT_CONFIG) {
  const diff = extractDiff(cfg, baseConfig) || {};
  // Always keep version and widget id so decode is self-describing
  diff.v = CONFIG_VERSION;
  diff.widget = cfg.widget;
  // Never encode clientId in OBS link (it's only needed for OAuth in configurator)
  if (diff.source && 'clientId' in diff.source) {
    const { clientId: _ignored, ...rest } = diff.source;
    if (Object.keys(rest).length > 0) diff.source = rest;
    else delete diff.source;
  }

  const json = JSON.stringify(diff);
  const utf8 = new TextEncoder().encode(json);
  const compressed = await compressDeflateRaw(utf8);

  if (compressed && compressed.length < utf8.length) {
    return 'z.' + bytesToBase64Url(compressed);
  }
  return 'j.' + bytesToBase64Url(utf8);
}

/**
 * Decodes payload created by `encodePayload`.
 */
export async function decodePayload(encoded) {
  if (!encoded || typeof encoded !== 'string') return {};
  const prefix = encoded.slice(0, 2);
  const body = prefix === 'z.' || prefix === 'j.' ? encoded.slice(2) : encoded;
  const rawBytes = base64UrlToBytes(body);

  let jsonBytes = rawBytes;
  if (prefix === 'z.') {
    jsonBytes = await decompressDeflateRaw(rawBytes);
  }
  const text = new TextDecoder().decode(jsonBytes);
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') return {};
  return parsed;
}

/**
 * Parses `location.hash` (e.g. `#c=z.xxx&k=token`).
 */
export async function decodeHash(hashStr) {
  const clean = (hashStr || '').replace(/^#/, '');
  if (!clean) return { config: {}, token: '', error: null };

  const params = new URLSearchParams(clean);
  const c = params.get('c') || '';
  const k = params.get('k') || '';

  if (!c) return { config: {}, token: k, error: null };

  try {
    const config = await decodePayload(c);
    return { config, token: k, error: null };
  } catch (err) {
    return { config: {}, token: k, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Builds the complete OBS widget URL with config (and optional token) strictly in #hash.
 */
export async function buildObsUrl(pageHref, cfg, options = {}) {
  const { token = '', includeToken = false, demo = false, debug = false } = options;
  const url = new URL('widget.html', pageHref);
  if (demo) url.searchParams.set('demo', '1');
  if (debug) url.searchParams.set('debug', '1');

  const payload = await encodePayload(cfg);
  const hashParams = new URLSearchParams();
  hashParams.set('c', payload);
  if (includeToken && token && cfg.source && cfg.source.kind === 'da') {
    hashParams.set('k', token);
  }
  url.hash = hashParams.toString();
  return url.toString();
}
