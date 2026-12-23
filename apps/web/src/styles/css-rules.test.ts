// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith('.css') ? [path] : [];
  });
}

describe('CSS rules', () => {
  const files = cssFiles(SRC);

  it('reads every stylesheet', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  // Um seletor solto antes de um comentário ("a,\n/* … */\n.b {") herda o corpo da regra
  // seguinte: foi assim que o foco da paginação virou uma barra de busca de 300 px.
  it('no selector list ends right before a comment', () => {
    const loose = files.filter((file) => /,\s*\/\*/.test(readFileSync(file, 'utf8')));
    expect(loose.map((file) => relative(SRC, file))).toEqual([]);
  });
});
