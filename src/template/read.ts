import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FileMap } from './render.js';

const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage']);
const MAX_FILE_SIZE = 1_000_000;

/** Lit les fichiers texte d'un projet généré (hors node_modules, dist…), chemins relatifs en « / ». */
export async function readProjectFiles(dir: string): Promise<FileMap> {
  const files: FileMap = {};
  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) await walk(full);
      } else if (entry.isFile() && entry.name !== 'package-lock.json') {
        const content = await readFile(full);
        if (content.length <= MAX_FILE_SIZE) files[path.relative(dir, full).split(path.sep).join('/')] = content.toString('utf8');
      }
    }
  }
  await walk(dir);
  return files;
}
