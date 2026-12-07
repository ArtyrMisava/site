'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

function text(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('настольная оболочка использует изолированный мост и только объявленные IPC-каналы', () => {
  const main = text('desktop/main.cjs');
  const preload = text('desktop/preload.cjs');
  const server = text('server/dus-server.cjs');
  const invoked = [...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((match) => match[1]).sort();
  const handled = [...main.matchAll(/ipcMain\.handle\('([^']+)'/g)].map((match) => match[1]).sort();

  assert.deepEqual(invoked, ['dus:data:migrate', 'dus:excel:pick', 'dus:excel:read', 'dus:excel:write']);
  assert.deepEqual(handled, invoked);
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(server, /server\.listen\(port, '127\.0\.0\.1'\)/);
  assert.doesNotMatch(preload, /require\(['"]node:/);
});

test('конфигурация создаёт Windows-установщик и переносную версию без прав администратора', () => {
  const packageJson = JSON.parse(text('package.json'));
  const builder = text('BUILD_DESKTOP_WINDOWS.bat');
  const npmBootstrap = text('scripts/prepare-portable-npm.cjs');
  const winTargets = packageJson.build.win.target;
  assert.equal(packageJson.main, 'desktop/main.cjs');
  assert.equal(packageJson.build.appId, 'ru.dus.offlinemap');
  assert.equal(packageJson.build.win.requestedExecutionLevel, 'asInvoker');
  assert.deepEqual(winTargets.map(({ target }) => target), ['nsis', 'portable']);
  assert.ok(winTargets.every(({ arch }) => JSON.stringify(arch) === JSON.stringify(['x64'])));
  assert.equal(packageJson.build.nsis.oneClick, false);
  assert.equal(packageJson.build.nsis.perMachine, false);
  assert.equal(packageJson.build.nsis.allowElevation, false);
  assert.equal(packageJson.build.nsis.allowToChangeInstallationDirectory, true);
  assert.equal(packageJson.build.nsis.createDesktopShortcut, 'always');
  assert.equal(packageJson.build.nsis.shortcutName, 'ДУС');
  assert.equal(packageJson.build.nsis.deleteAppDataOnUninstall, false);
  assert.match(packageJson.build.nsis.artifactName, /setup/);
  assert.match(packageJson.build.portable.artifactName, /portable/);
  assert.ok(fs.existsSync(path.join(root, 'desktop/assets/icon.ico')));
  assert.ok(fs.existsSync(path.join(root, 'desktop/assets/installer-sidebar.bmp')));
  assert.match(builder, /runtime\\node\.exe/);
  assert.match(builder, /prepare-portable-npm\.cjs/);
  assert.match(builder, /DUS-\*-setup\.exe/);
  assert.match(builder, /DUS-\*-portable\.exe/);
  assert.match(builder, /Node\.js, npm и PowerShell вручную устанавливать не требуется/);
  assert.match(npmBootstrap, /registry\.npmjs\.org/);
  assert.match(npmBootstrap, /createHash\('sha512'\)/);
});

test('установленная версия хранит рабочие данные вне удаляемого каталога приложения', () => {
  const main = text('desktop/main.cjs');
  assert.match(main, /const isPortableBuild =/);
  assert.match(main, /app\.getPath\('documents'\), 'ДУС', 'site-data'/);
  assert.match(main, /adjacentState/);
});

test('локальная карта содержит детальную схему, спутниковую подложку и атрибуцию', () => {
  const layers = text('src/mapLayers.ts');
  const mapView = text('src/components/MapView.tsx');
  const satelliteDirectory = path.join(root, 'public/maps/satellite/tiles');
  const satelliteManifest = JSON.parse(text('public/maps/satellite/tiles/manifest.json'));
  const schemeManifest = JSON.parse(text('public/maps/tiles/manifest.json'));
  assert.match(layers, /MapBaseLayer = 'scheme' \| 'satellite'/);
  assert.match(mapView, /maps\/satellite\/tiles/);
  assert.match(mapView, /FreeTiler\.com/);
  assert.match(mapView, /NASA Earth Observatory/);
  assert.equal(satelliteManifest.tileCount, 540);
  assert.equal(satelliteManifest.maxNativeZoom, 3);
  assert.equal(satelliteManifest.sourceZoom, 8);
  assert.equal(satelliteManifest.sourceRevision, '6b7cca5fb077a4b23c418effa50ee20b2a686b9c');
  assert.deepEqual(satelliteManifest.sourcePixels, { width: 8374, height: 6617 });
  assert.match(mapView, /SatelliteDetailLayer/);
  assert.match(mapView, /satellite-detail-map-tiles/);
  assert.match(mapView, /minNativeZoom=\{2\}/);
  assert.match(mapView, /maxNativeZoom=\{4\}/);
  assert.equal(schemeManifest.tileCount, 2140);
  assert.equal(schemeManifest.maxNativeZoom, 4);
  assert.ok(fs.existsSync(path.join(satelliteDirectory, '3/0/-16.webp')));
  assert.ok(fs.existsSync(path.join(root, 'public/maps/tiles/4/0/-32.webp')));
  assert.ok(fs.existsSync(path.join(root, 'public/maps/SATELLITE_DATA_RU.txt')));
  assert.ok(fs.existsSync(path.join(root, 'scripts/generate-satellite-tiles.py')));
});
