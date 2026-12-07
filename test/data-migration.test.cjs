'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  applyMigration,
  createMigrationPlan,
  findLegacyStatePath,
} = require('../desktop/data-migration.cjs');
const {
  STORAGE_KEYS,
  readState,
  writeState,
} = require('../server/dus-server.cjs');

test('перенос находит site-data, объединяет разделы и создаёт резервную копию', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dus-migration-test-'));
  try {
    const oldSite = path.join(directory, 'old', 'site');
    const sourcePath = path.join(oldSite, 'site-data', 'dus-data.json');
    const currentStatePath = path.join(directory, 'new', 'site-data', 'dus-data.json');
    const oldItems = JSON.stringify([{ id: 'old-point' }, { id: 'old-car' }]);
    const currentItems = JSON.stringify([{ id: 'current-point' }]);
    const currentFrontline = JSON.stringify({ visible: true, segments: [] });

    writeState(sourcePath, {
      entries: {
        'lokus-map-items-v1': oldItems,
        'dus-map-layer-mode-v1': 'maximum',
        'dus-map-base-layer-v1': 'satellite',
        'dus-color-theme-v1': 'dark',
      },
    });
    writeState(currentStatePath, {
      entries: {
        'lokus-map-items-v1': currentItems,
        'dus-frontline-layer-v1': currentFrontline,
      },
    });
    const sourceBefore = fs.readFileSync(sourcePath, 'utf8');
    const currentBefore = fs.readFileSync(currentStatePath, 'utf8');
    const currentEntries = readState(currentStatePath).state.entries;

    const plan = createMigrationPlan({
      selectedDirectory: oldSite,
      currentStatePath,
      currentEntries,
      allowedKeys: STORAGE_KEYS,
    });
    assert.equal(plan.sourcePath, sourcePath);
    assert.deepEqual(plan.replacedKeys, ['lokus-map-items-v1']);
    assert.match(plan.descriptions.join(' | '), /объекты карты — 2/);
    assert.equal(plan.mergedEntries['lokus-map-items-v1'], oldItems);
    assert.equal(plan.mergedEntries['dus-frontline-layer-v1'], currentFrontline);
    assert.equal(plan.mergedEntries['dus-map-base-layer-v1'], 'satellite');
    assert.equal(plan.mergedEntries['dus-color-theme-v1'], 'dark');

    const backupPath = applyMigration({
      plan,
      currentStatePath,
      writeState,
      now: new Date('2026-10-03T12:34:56.000Z'),
    });
    assert.ok(backupPath);
    assert.equal(fs.readFileSync(backupPath, 'utf8'), currentBefore);
    assert.equal(fs.readFileSync(sourcePath, 'utf8'), sourceBefore);
    const migrated = readState(currentStatePath).state.entries;
    assert.equal(migrated['lokus-map-items-v1'], oldItems);
    assert.equal(migrated['dus-frontline-layer-v1'], currentFrontline);
    assert.equal(migrated['dus-map-base-layer-v1'], 'satellite');
    assert.equal(migrated['dus-color-theme-v1'], 'dark');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('перенос пропускает повреждённый раздел, не отбрасывая исправные настройки', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dus-migration-partial-'));
  try {
    const oldSite = path.join(directory, 'old-site');
    const sourcePath = path.join(oldSite, 'site-data', 'dus-data.json');
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.writeFileSync(sourcePath, JSON.stringify({
      format: 1,
      entries: {
        'lokus-map-items-v1': '{not-json',
        'dus-color-theme-v1': 'dark',
      },
    }), 'utf8');

    const plan = createMigrationPlan({
      selectedDirectory: oldSite,
      currentStatePath: path.join(directory, 'current', 'dus-data.json'),
      currentEntries: { 'lokus-map-items-v1': '[]' },
      allowedKeys: STORAGE_KEYS,
    });
    assert.deepEqual(plan.skippedKeys, ['lokus-map-items-v1']);
    assert.equal(plan.importedEntries['dus-color-theme-v1'], 'dark');
    assert.equal(plan.mergedEntries['lokus-map-items-v1'], '[]');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('перенос не принимает текущую папку и файлы неизвестного формата', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dus-migration-invalid-'));
  try {
    const currentStatePath = path.join(directory, 'site-data', 'dus-data.json');
    writeState(currentStatePath, { entries: { 'dus-color-theme-v1': 'light' } });
    assert.throws(
      () => findLegacyStatePath(directory, currentStatePath),
      /текущей версии/,
    );

    const oldSite = path.join(directory, 'old-site');
    const malformedPath = path.join(oldSite, 'site-data', 'dus-data.json');
    fs.mkdirSync(path.dirname(malformedPath), { recursive: true });
    fs.writeFileSync(malformedPath, JSON.stringify({ unsupported: true }), 'utf8');
    assert.throws(
      () => createMigrationPlan({
        selectedDirectory: oldSite,
        currentStatePath,
        currentEntries: {},
        allowedKeys: STORAGE_KEYS,
      }),
      /неизвестный формат/,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
