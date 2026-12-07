'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_STATE_SIZE = 32 * 1024 * 1024;

const ENTRY_LABELS = Object.freeze({
  'lokus-admin-credentials-v1': 'доступ администратора',
  'lokus-map-items-v1': 'объекты карты',
  'dus-map-coordinate-version': 'версия координат',
  'dus-map-view-link-v1': 'синхронизация окон карты',
  'dus-map-layer-mode-v1': 'режим детализации карты',
  'dus-map-base-layer-v1': 'основа карты или спутник',
  'dus-frontline-layer-v1': 'линия боевого соприкосновения',
  'dus-color-theme-v1': 'цветовая тема',
});

function samePath(first, second) {
  const normalize = (value) => {
    let resolved = path.resolve(value);
    try {
      resolved = fs.realpathSync.native(resolved);
    } catch {
      // The destination file may not exist yet; the resolved path is sufficient.
    }
    return process.platform === 'win32' ? resolved.toLocaleLowerCase() : resolved;
  };
  return normalize(first) === normalize(second);
}

function stateCandidates(selectedDirectory) {
  const selected = path.resolve(selectedDirectory);
  return [
    path.join(selected, 'site-data', 'dus-data.json'),
    path.join(selected, 'dus-data.json'),
  ];
}

function findLegacyStatePath(selectedDirectory, currentStatePath) {
  const selected = path.resolve(selectedDirectory);
  const stats = fs.statSync(selected);
  if (!stats.isDirectory()) throw new Error('Выбранный путь не является папкой.');

  const candidates = stateCandidates(selected).filter(
    (candidate, index, values) => values.indexOf(candidate) === index,
  );
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate) || samePath(candidate, currentStatePath)) continue;
    if (fs.statSync(candidate).isFile()) return candidate;
  }

  if (candidates.some((candidate) => samePath(candidate, currentStatePath))) {
    throw new Error('Выбрана папка текущей версии ДУС. Укажите старую папку site.');
  }
  throw new Error('В выбранной папке не найден файл site-data\\dus-data.json.');
}

function parsedJsonMatches(value, predicate) {
  try {
    return predicate(JSON.parse(value));
  } catch {
    return false;
  }
}

function entryIsCompatible(key, value) {
  if (key === 'lokus-map-items-v1') {
    return parsedJsonMatches(value, Array.isArray);
  }
  if (key === 'lokus-admin-credentials-v1') {
    return parsedJsonMatches(value, (parsed) => Boolean(
      parsed
      && typeof parsed === 'object'
      && typeof parsed.username === 'string'
      && typeof parsed.pinHash === 'string',
    ));
  }
  if (key === 'dus-map-coordinate-version') {
    return Number.isFinite(Number(value)) && Number(value) >= 0;
  }
  if (key === 'dus-map-view-link-v1') return value === 'true' || value === 'false';
  if (key === 'dus-map-layer-mode-v1') {
    return ['auto', 'overview', 'detail', 'maximum'].includes(value);
  }
  if (key === 'dus-map-base-layer-v1') return value === 'scheme' || value === 'satellite';
  if (key === 'dus-frontline-layer-v1') {
    return parsedJsonMatches(value, (parsed) => Boolean(parsed && typeof parsed === 'object'));
  }
  if (key === 'dus-color-theme-v1') return value === 'light' || value === 'dark';
  return false;
}

function readCompatibleData(statePath, allowedKeys) {
  const stats = fs.statSync(statePath);
  if (!stats.isFile()) throw new Error('Файл данных старой версии не найден.');
  if (stats.size > MAX_STATE_SIZE) throw new Error('Файл данных старой версии слишком большой.');

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch (error) {
    throw new Error(`Файл данных старой версии повреждён: ${error.message}`);
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.entries || typeof parsed.entries !== 'object') {
    throw new Error('Файл старой версии имеет неизвестный формат.');
  }

  const entries = {};
  const skippedKeys = [];
  let totalSize = 0;
  for (const key of allowedKeys) {
    const value = parsed.entries[key];
    if (typeof value !== 'string') continue;
    totalSize += Buffer.byteLength(key) + Buffer.byteLength(value);
    if (totalSize > MAX_STATE_SIZE) throw new Error('В старой версии слишком много данных.');
    if (entryIsCompatible(key, value)) entries[key] = value;
    else skippedKeys.push(key);
  }
  if (Object.keys(entries).length === 0) {
    throw new Error('В выбранной папке нет исправных совместимых данных ДУС для переноса.');
  }
  return { entries, skippedKeys };
}

function readCompatibleEntries(statePath, allowedKeys) {
  return readCompatibleData(statePath, allowedKeys).entries;
}

function mapObjectCount(value) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.length : null;
  } catch {
    return null;
  }
}

function describeEntries(entries) {
  const descriptions = [];
  for (const key of Object.keys(ENTRY_LABELS)) {
    if (!(key in entries)) continue;
    if (key === 'lokus-map-items-v1') {
      const count = mapObjectCount(entries[key]);
      descriptions.push(count === null ? ENTRY_LABELS[key] : `${ENTRY_LABELS[key]} — ${count}`);
    } else {
      descriptions.push(ENTRY_LABELS[key]);
    }
  }
  return descriptions;
}

function createMigrationPlan({ selectedDirectory, currentStatePath, currentEntries, allowedKeys }) {
  const sourcePath = findLegacyStatePath(selectedDirectory, currentStatePath);
  const compatibleData = readCompatibleData(sourcePath, allowedKeys);
  const importedEntries = compatibleData.entries;
  const existingEntries = currentEntries && typeof currentEntries === 'object' ? currentEntries : {};
  const replacedKeys = Object.keys(importedEntries).filter(
    (key) => typeof existingEntries[key] === 'string' && existingEntries[key] !== importedEntries[key],
  );
  const unchangedKeys = Object.keys(importedEntries).filter(
    (key) => existingEntries[key] === importedEntries[key],
  );
  return {
    sourcePath,
    importedEntries,
    mergedEntries: { ...existingEntries, ...importedEntries },
    replacedKeys,
    unchangedKeys,
    descriptions: describeEntries(importedEntries),
    skippedKeys: compatibleData.skippedKeys,
    skippedDescriptions: compatibleData.skippedKeys.map((key) => ENTRY_LABELS[key] || key),
  };
}

function backupName(date = new Date()) {
  const stamp = date.toISOString().replaceAll(':', '-').replaceAll('.', '-');
  return `dus-data-before-transfer-${stamp}.json`;
}

function applyMigration({ plan, currentStatePath, writeState, now = new Date() }) {
  let backupPath = null;
  if (fs.existsSync(currentStatePath)) {
    const backupDirectory = path.join(path.dirname(currentStatePath), 'backups');
    fs.mkdirSync(backupDirectory, { recursive: true });
    backupPath = path.join(backupDirectory, backupName(now));
    fs.copyFileSync(currentStatePath, backupPath, fs.constants.COPYFILE_EXCL);
  }
  writeState(currentStatePath, { entries: plan.mergedEntries });
  return backupPath;
}

module.exports = {
  ENTRY_LABELS,
  MAX_STATE_SIZE,
  applyMigration,
  backupName,
  createMigrationPlan,
  describeEntries,
  entryIsCompatible,
  findLegacyStatePath,
  readCompatibleData,
  readCompatibleEntries,
  samePath,
  stateCandidates,
};
