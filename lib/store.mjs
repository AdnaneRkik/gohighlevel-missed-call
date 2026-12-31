// Remembers every conversation in one file. The file is written next to the old one first, so a crash never leaves half a file.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
export function fileStore(path) {
  let file = { started: Date.now(), conversations: {} }; try { file = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const all = file.conversations, save = () => { writeFileSync(`${path}.new`, JSON.stringify(file), { mode: 0o600 }); renameSync(`${path}.new`, path); };
  save();
  return { started: file.started, get: async (k) => structuredClone(all[k]), all: async () => Object.entries(structuredClone(all)), put: async (k, v) => { all[k] = structuredClone(v); save(); } };
}
