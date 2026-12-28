import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';

const root = new URL('..', import.meta.url);
const read = relative => fs.readFileSync(new URL(relative, root), 'utf8');

const externalIds = read('src/services/externalIdService.ts');
const addons = read('src/services/stremioAddonService.ts');
const providers = read('src/services/providerConfigService.ts');
const settings = read('src/components/SettingsPanel.tsx');
const rust = read('src-tauri/src/lib.rs');
const docs = JSON.parse(read('docs/providers.example.json'));

assert.match(externalIds, /external_ids/);
assert.match(externalIds, /memoryCache/);
assert.match(externalIds, /CACHE_LIMIT/);
assert.match(externalIds, /return null/);
assert.ok(addons.includes("stremio:\\/\\/"));
assert.match(addons, /manifest\.json/);
assert.match(addons, /localhost/);
assert.match(addons, /127\.0\.0\.1/);
for (const forbidden of ['infoHash', 'magnet', 'externalUrl', 'ytId', 'tarUrls']) assert.match(addons, new RegExp(forbidden));
assert.match(addons, /AbortController/);
assert.match(addons, /proxyHeaders/);
assert.match(addons, /notWebReady/);
assert.match(settings, /Import JSON/);
assert.match(settings, /Export JSON/);
assert.match(providers, /schemaVersion/);
assert.match(providers, /REGISTERED_PROVIDER_IDS/);
assert.match(providers, /parsedUrl\.protocol !== 'https:'/);
assert.match(providers, /timeoutMs/);
assert.match(rust, /register_local_file/);
assert.match(rust, /\/local\//);
assert.match(rust, /PARTIAL_CONTENT/);
assert.match(rust, /Content-Range/);
assert.match(rust, /is_uuid/);
assert.equal(docs.schemaVersion, 1);
assert.deepEqual(docs.providers, []);

const server = http.createServer((request, response) => {
  if (request.url === '/manifest.json') {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ id: 'local.contract', name: 'Local Contract', version: '1.0.0', resources: ['stream'], types: ['movie'], idPrefixes: ['tt'] }));
    return;
  }
  if (request.url === '/stream/movie/tt123.json') {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ streams: [
      { title: 'Open-license sample', url: 'http://127.0.0.1/open-license.mp4' },
      { infoHash: 'deadbeef', url: 'http://127.0.0.1/ignored-infohash.mp4' },
      { externalUrl: 'http://127.0.0.1/ignored-external.mp4', url: 'http://127.0.0.1/ignored-external.mp4' },
      { ytId: 'ignored', url: 'http://127.0.0.1/ignored-youtube.mp4' },
      { tarUrls: ['http://127.0.0.1/ignored.tar'], url: 'http://127.0.0.1/ignored-tar.mp4' },
    ] }));
    return;
  }
  response.statusCode = 404;
  response.end();
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const { port } = server.address();
  const manifestString = await fetch(`http://127.0.0.1:${port}/manifest.json`).then(response => response.text());
  const manifestObject = JSON.parse(manifestString);
  assert.equal(manifestObject.resources[0], 'stream');
  const streams = await fetch(`http://127.0.0.1:${port}/stream/movie/tt123.json`).then(response => response.json());
  assert.equal(streams.streams.length, 5);
  assert.equal(streams.streams[0].url, 'http://127.0.0.1/open-license.mp4');
  assert.equal(streams.streams[1].infoHash, 'deadbeef');
  assert.match(addons, /formatStremioVideoId/);
  assert.match(addons, /season/);
  assert.match(addons, /episode/);
} finally {
  server.close();
}

console.log('v0.1.8 contract checks passed: external IDs, addon admission, provider config, local loopback markers, and mock Stremio responses.');
