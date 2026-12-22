/**
 * Nenhum arquivo do repositório é executável.
 *
 * O bit de execução entra sem ninguém pedir — arquivo criado em volume montado, cópia vinda de
 * outro sistema — e vira diferença de modo no commit. Foi corrigido à mão duas vezes e voltou;
 * por isso é teste. Nada aqui roda por ser executável: tudo é chamado pelo node ou pelo pnpm.
 *
 * Lê o índice do git, e não o disco: o que importa é o modo que vai no commit. Sem git, ou fora
 * de um repositório, o teste FALHA — não há como conferir, e conferência pulada não é aprovação.
 *
 * Para corrigir: git update-index --chmod=-x <arquivo>
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const RAIZ = join(__dirname, '../../..');

/** Arquivo que precisa do bit de execução, com o motivo. Hoje, nenhum. */
const EXECUTAVEIS_PERMITIDOS: readonly string[] = [];

/** Os caminhos com modo 100755 numa saída de `git ls-files -s -z`. */
function executaveisEm(saida: string): string[] {
  return saida
    .split('\0')
    .filter((linha) => linha.startsWith('100755 '))
    .map((linha) => linha.slice(linha.indexOf('\t') + 1))
    .sort();
}

test('o leitor do índice separa o executável do comum, do link e do submódulo', () => {
  const saida = [
    '100644 8f07420a5d6ff34d599a8dd521f4449fdd00c54e 0\tapps/comum.ts',
    '100755 1e1edb07ab7b036e7b2e84012e87bb7f824ba71b 0\tapps/com espaço/executavel.sh',
    '120000 cc41a51effabef2fd51d24839687fde7fca87027 0\tlink',
    '160000 99417eb5a5d1ed54b838b9a5260bf0e9d6c6e07a 0\tsubmodulo',
    '',
  ].join('\0');
  expect(executaveisEm(saida)).toEqual(['apps/com espaço/executavel.sh']);
});

test('nenhum arquivo do índice do git tem o bit de execução', () => {
  const saida = execFileSync('git', ['ls-files', '-s', '-z'], {
    cwd: RAIZ,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  // Índice vazio seria sinal de que o comando não olhou para este repositório.
  expect(saida.split('\0').length).toBeGreaterThan(50);
  expect(
    executaveisEm(saida).filter((arquivo) => !EXECUTAVEIS_PERMITIDOS.includes(arquivo)),
  ).toEqual([]);
});
