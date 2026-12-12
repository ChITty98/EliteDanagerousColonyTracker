// 1.65.0 — the add-on game is built to leave the app one day. Its two folders import nothing from outside themselves:
// the server side only Node's own modules and its own files, the page only React and its own files. The app reaches
// in (one handler, one route); the module never reaches out.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filesIn = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const importsOf = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  const found = [];
  for (const re of [/\bfrom\s+['"]([^'"]+)['"]/g, /\bimport\s+['"]([^'"]+)['"]/g, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const m of text.matchAll(re)) found.push(m[1]);
  }
  return found;
};
const staysInside = (file, spec, dir) => spec.startsWith('.') && path.resolve(path.dirname(file), spec).startsWith(dir + path.sep);

describe('the add-on game keeps to its own folders', () => {
  const serverDir = path.join(ROOT, 'server', 'lepus');
  const pageDir = path.join(ROOT, 'src', 'features', 'lepus');

  it('the server side imports only Node and itself', () => {
    const files = filesIn(serverDir);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      for (const spec of importsOf(file)) {
        const ok = spec.startsWith('node:') || staysInside(file, spec, serverDir);
        expect(ok, `${path.relative(ROOT, file)} imports "${spec}"`).toBe(true);
      }
    }
  });

  it('the page imports only React and itself', () => {
    const files = filesIn(pageDir);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      for (const spec of importsOf(file)) {
        const ok = spec === 'react' || staysInside(file, spec, pageDir);
        expect(ok, `${path.relative(ROOT, file)} imports "${spec}"`).toBe(true);
      }
    }
  });

  it('neither side names the app\'s own data file or its store', () => {
    for (const file of [...filesIn(serverDir), ...filesIn(pageDir)]) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text.includes('colony-data'), `${path.relative(ROOT, file)} names colony-data`).toBe(false);
      expect(/useAppStore|sessionStorage|localStorage/.test(text), `${path.relative(ROOT, file)} reaches for the app's store or the browser's storage`).toBe(false);
    }
  });
});
