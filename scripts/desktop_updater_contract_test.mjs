import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const calls = { check: 0, install: 0, relaunch: 0 };
const mock = {
  native: false,
  async check() { calls.check++; return null; },
  async relaunch() { calls.relaunch++; },
};
globalThis.__viewmaxxingUpdaterTest = mock;

try {
  const bundle = await build({
    absWorkingDir: root,
    entryPoints: ['src/services/desktopUpdater.ts'],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    plugins: [{
      name: 'mock-native-updater',
      setup(plugin) {
        plugin.onResolve({ filter: /^(\.\/desktopBridge|@tauri-apps\/plugin-(updater|process))$/ }, args => ({
          path: args.path,
          namespace: 'mock',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({
          contents: args.path === './desktopBridge'
            ? 'export const isTauriRuntime = () => globalThis.__viewmaxxingUpdaterTest.native;'
            : args.path.endsWith('updater')
              ? 'export const check = (...args) => globalThis.__viewmaxxingUpdaterTest.check(...args);'
              : 'export const relaunch = () => globalThis.__viewmaxxingUpdaterTest.relaunch();',
          loader: 'js',
        }));
      },
    }],
  });
  const updater = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(updater.DESKTOP_RELEASE_VERSION, pkg.version);
  assert.equal((await updater.checkForDesktopUpdate()).status, 'unavailable');
  assert.equal(calls.check, 0, 'web must not contact the updater');

  mock.native = true;
  assert.equal((await updater.checkForDesktopUpdate()).status, 'current');
  mock.check = async () => { calls.check++; throw new Error('offline'); };
  assert.equal((await updater.checkForDesktopUpdate()).status, 'unavailable');

  mock.check = async options => {
    calls.check++;
    assert.equal(options.timeout, 15000);
    return {
      version: '9.0.0',
      body: 'Test release',
      async downloadAndInstall() { calls.install++; },
    };
  };
  const before = calls.check;
  const first = updater.checkForDesktopUpdate();
  const second = updater.checkForDesktopUpdate();
  assert.equal(first, second, 'concurrent startup/manual checks must share a request');
  const result = await first;
  assert.equal(calls.check, before + 1);
  assert.equal(result.status, 'ready');
  assert.equal(result.update.version, '9.0.0');
  await result.update.install();
  assert.deepEqual({ install: calls.install, relaunch: calls.relaunch }, { install: 1, relaunch: 1 });
  console.log('Desktop updater contract passed: runtime-only checks, current/offline status, shared check, and install/relaunch.');
} finally {
  delete globalThis.__viewmaxxingUpdaterTest;
}
