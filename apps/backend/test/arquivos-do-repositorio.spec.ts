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
import { readFileSync } from 'node:fs';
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

/**
 * RG-016 [INVIOLÁVEL]: declaração de acesso só nasce em @Autenticada e @Publica.
 *
 * A chave do metadado de acesso só pode aparecer em seguranca/declaracoes.ts e em arquivo de
 * teste. Quem gravar ou ler metadado de acesso por fora — SetMetadata cru, Reflector, defineMetadata
 * — precisa escrever o nome da constante ou o texto da chave, e aparece aqui, na revisão, em vez
 * de em produção. É varredura de texto: pega o descuido, não quem monta a chave aos pedaços.
 */
const DONO_DA_CHAVE_DE_ACESSO = 'apps/backend/src/seguranca/declaracoes.ts';
const CHAVE_DE_ACESSO = /META_ACESSO|oficina:acesso/;

function usosDaChaveDeAcesso(arquivos: readonly { caminho: string; texto: string }[]): string[] {
  return arquivos
    .filter(({ caminho }) => caminho !== DONO_DA_CHAVE_DE_ACESSO && !caminho.endsWith('.spec.ts'))
    .flatMap(({ caminho, texto }) =>
      texto
        .split('\n')
        .map((linha, indice) => ({ linha, numero: indice + 1 }))
        .filter(({ linha }) => CHAVE_DE_ACESSO.test(linha))
        .map(({ numero }) => `${caminho}:${numero}`),
    );
}

test('o leitor de usos da chave de acesso acusa nome e texto, e poupa o dono e os testes', () => {
  const usos = usosDaChaveDeAcesso([
    { caminho: DONO_DA_CHAVE_DE_ACESSO, texto: "export const META_ACESSO = 'oficina:acesso';" },
    { caminho: 'apps/backend/src/x/rota.spec.ts', texto: 'SetMetadata(META_ACESSO, {})' },
    { caminho: 'apps/backend/src/x/rota.ts', texto: 'a\n@SetMetadata(META_ACESSO, {})\nb' },
    { caminho: 'apps/backend/src/y/outra.ts', texto: "Reflect.getMetadata('oficina:acesso', f)" },
    { caminho: 'apps/backend/src/z/limpa.ts', texto: 'const acesso = declaracaoDeAcesso(f);' },
  ]);
  expect(usos).toEqual(['apps/backend/src/x/rota.ts:2', 'apps/backend/src/y/outra.ts:1']);
});

test('a chave do metadado de acesso só aparece em declaracoes.ts e em arquivo de teste', () => {
  const caminhos = execFileSync('git', ['ls-files', '-z', '--', 'apps/backend/src'], {
    cwd: RAIZ,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter((caminho) => caminho.endsWith('.ts'));
  // Poucos arquivos seria sinal de que a varredura não olhou para o código da API.
  expect(caminhos.length).toBeGreaterThan(30);
  expect(caminhos).toContain(DONO_DA_CHAVE_DE_ACESSO);
  const arquivos = caminhos.map((caminho) => ({
    caminho,
    texto: readFileSync(join(RAIZ, caminho), 'utf8'),
  }));
  // A varredura enxerga a chave onde ela mora: se não achar nem ali, está cega.
  expect(arquivos.find((a) => a.caminho === DONO_DA_CHAVE_DE_ACESSO)!.texto).toMatch(
    CHAVE_DE_ACESSO,
  );
  expect(usosDaChaveDeAcesso(arquivos)).toEqual([]);
});
