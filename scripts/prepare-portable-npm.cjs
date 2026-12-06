'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const zlib = require('node:zlib');

const NPM_VERSION = '10.9.8';
const NPM_URL = `https://registry.npmjs.org/npm/-/npm-${NPM_VERSION}.tgz`;
const NPM_SHA512 = 'fYwb6ODSmHkqrJQQaCxY3M2lPf/mpgC7ik0HSzzIwG5CGtabRp4bNqikatvCoT42b5INQSqudVH0R7yVmC9hVg==';
const MAX_DOWNLOAD_SIZE = 20 * 1024 * 1024;

function download(url, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: { 'User-Agent': `DUS-desktop-builder/npm-${NPM_VERSION}` },
    }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location && redirectsLeft > 0) {
        response.resume();
        resolve(download(new URL(response.headers.location, url).toString(), redirectsLeft - 1));
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error(`Сервер вернул HTTP ${status}`));
        return;
      }

      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_DOWNLOAD_SIZE) {
          request.destroy(new Error('Загружаемый файл слишком большой'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    });
    request.setTimeout(60_000, () => request.destroy(new Error('Превышено время ожидания загрузки')));
    request.on('error', reject);
  });
}

function tarText(buffer, start, length) {
  return buffer.subarray(start, start + length).toString('utf8').replace(/\0.*$/s, '').trim();
}

function tarSize(header) {
  const value = tarText(header, 124, 12).replace(/\s/g, '');
  return value ? Number.parseInt(value, 8) : 0;
}

function safeOutputPath(root, archivePath) {
  const withoutRoot = archivePath.replace(/^\.\//, '').replace(/^package\//, '');
  if (!withoutRoot || withoutRoot.endsWith('/')) return null;
  const normalized = withoutRoot.replaceAll('/', path.sep);
  const destination = path.resolve(root, normalized);
  const relative = path.relative(root, destination);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Недопустимый путь в архиве npm: ${archivePath}`);
  }
  return destination;
}

function extractTarGz(archive, destination) {
  const tar = zlib.gunzipSync(archive);
  let offset = 0;
  let extractedFiles = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;

    const name = tarText(header, 0, 100);
    const prefix = tarText(header, 345, 155);
    const archivePath = prefix ? `${prefix}/${name}` : name;
    const size = tarSize(header);
    if (!Number.isFinite(size) || size < 0) throw new Error('Повреждён заголовок архива npm');
    const type = String.fromCharCode(header[156] || 48);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.length) throw new Error('Архив npm обрывается раньше ожидаемого');

    if (type === '0' || type === '\0') {
      const outputPath = safeOutputPath(destination, archivePath);
      if (outputPath) {
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(outputPath, tar.subarray(dataStart, dataEnd));
        extractedFiles += 1;
      }
    } else if (type !== '5') {
      throw new Error(`Неподдерживаемый элемент архива npm: ${archivePath}`);
    }

    offset = dataStart + Math.ceil(size / 512) * 512;
  }

  if (extractedFiles < 100) throw new Error('В архиве npm недостаточно файлов');
}

async function main() {
  const destination = path.resolve(process.argv[2] || path.join('.desktop-tools', `npm-${NPM_VERSION}`));
  const npmCli = path.join(destination, 'bin', 'npm-cli.js');
  if (fs.existsSync(npmCli)) {
    console.log(`Переносной npm ${NPM_VERSION} уже подготовлен.`);
    return;
  }

  console.log(`Загрузка переносного npm ${NPM_VERSION}...`);
  const archive = await download(NPM_URL);
  const checksum = crypto.createHash('sha512').update(archive).digest('base64');
  if (checksum !== NPM_SHA512) {
    throw new Error('Контрольная сумма загруженного npm не совпадает');
  }

  const temporary = `${destination}.tmp-${process.pid}`;
  fs.rmSync(temporary, { recursive: true, force: true });
  fs.mkdirSync(temporary, { recursive: true });
  try {
    extractTarGz(archive, temporary);
    const temporaryCli = path.join(temporary, 'bin', 'npm-cli.js');
    if (!fs.existsSync(temporaryCli)) throw new Error('В архиве отсутствует bin\\npm-cli.js');
    fs.rmSync(destination, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.renameSync(temporary, destination);
  } catch (error) {
    fs.rmSync(temporary, { recursive: true, force: true });
    throw error;
  }

  console.log(`Переносной npm ${NPM_VERSION} готов: ${destination}`);
}

main().catch((error) => {
  console.error(`ОШИБКА: не удалось подготовить npm: ${error.message}`);
  process.exitCode = 1;
});
