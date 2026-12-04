import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const [operation, from, to] = process.argv.slice(2);
if (!['backup','restore'].includes(operation) || !from || !to || !existsSync(from) || resolve(from) === resolve(to)) {
  throw new Error('Dùng backup|restore <nguồn.sqlite> <tệp đích mới.sqlite>.');
}
const destination = resolve(to);
const source = new DatabaseSync(resolve(from), { readOnly: true });
let reserved = false;
try {
  if (source.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || source.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('Tệp nguồn không qua kiểm tra toàn vẹn.');
  }
  await mkdir(dirname(destination), { recursive: true });
  const handle = await open(destination, 'wx', 0o600);
  reserved = true;
  await handle.close();
  await backup(source, destination);
  if (operation === 'restore') {
    const restored = new DatabaseSync(destination);
    try {
      restored.exec('BEGIN');
      for (const table of ['sessions','pending_login']) if (restored.prepare('SELECT 1 FROM sqlite_master WHERE type=? AND name=?').get('table', table)) {
        restored.exec(`DELETE FROM ${table}`);
      }
      restored.exec('COMMIT');
      if (restored.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || restored.prepare('PRAGMA foreign_key_check').get()) {
        throw new Error('Tệp phục hồi không qua kiểm tra toàn vẹn.');
      }
    } finally { restored.close(); }
  }
  console.log(`Đã tạo ${destination}`);
} catch (error) {
  if (reserved) await unlink(destination);
  throw error;
} finally { source.close(); }
