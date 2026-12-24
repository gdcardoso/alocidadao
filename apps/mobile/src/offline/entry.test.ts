import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// A tarefa em segundo plano tem de ser definida na partida do JS, antes das rotas: sem tela,
// o expo-router não lê o `_layout`, e a biblioteca cancela a tarefa sem definição (#22).
describe('ponto de entrada do app', () => {
  const root = resolve(__dirname, '../..');

  it('o main é o index.ts, que importa a tarefa antes do expo-router', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      main: string;
    };
    expect(pkg.main).toBe('./index.ts');
    const imports = readFileSync(resolve(root, 'index.ts'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('import '));
    expect(imports).toEqual([
      "import './src/offline/background-sync';",
      "import 'expo-router/entry';",
    ]);
  });
});
