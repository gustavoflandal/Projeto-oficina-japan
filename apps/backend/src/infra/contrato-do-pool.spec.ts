/**
 * Contrato do pool (RG-001 [INVIOLÁVEL]).
 *
 * O InfraModule é global e exporta POOL_BANCO: tecnicamente, qualquer módulo novo consegue injetar
 * o pool e consultar por fora da unidade de trabalho — definindo o contexto de oficina por conta
 * própria, ou esquecendo de definir. A política estrita faz a consulta sem contexto falhar; isto
 * aqui é a trava que impede o desvio de nascer.
 *
 * É uma leitura do código, sem banco: falha na hora em que alguém importa o que não deve.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';

const RAIZ = join(__dirname, '..');

/** Quem pode receber o pool, e por quê. Acrescentar um nome aqui é decisão de arquitetura. */
const PODEM_RECEBER_O_POOL = [
  // Onde o pool é criado e verificado.
  'infra/infra.module.ts',
  // O caminho de toda leitura e escrita de dado de oficina: abre a transação com o contexto.
  'banco/unidade-de-trabalho.ts',
  // O único uso global (USOS_GLOBAIS): executa plataforma.localizar_login sem contexto.
  'banco/leitura-de-autenticacao.ts',
  // Sondagem de prontidão: `select 1`, sem tabela nenhuma.
  'saude/saude.module.ts',
];

/** Quem pode criar conexão: o pool verificado da API e o migrador, que é outro processo. */
const PODEM_CRIAR_CONEXAO = ['banco/migrar.ts', 'infra/infra.module.ts'];

/** Só a unidade de trabalho define o contexto de oficina. */
const PODEM_DEFINIR_CONTEXTO = ['banco/unidade-de-trabalho.ts'];

function arquivosDeProducao(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return arquivosDeProducao(caminho);
    return item.name.endsWith('.ts') && !item.name.endsWith('.spec.ts') ? [caminho] : [];
  });
}

interface Usos {
  usaOPool: boolean;
  criaConexao: boolean;
  defineContexto: boolean;
  preparaComNome: boolean;
}

/** Lê a árvore do código: comentário que cita o nome não conta, código conta. */
function usosDe(nome: string, fonte: string): Usos {
  const arvore = ts.createSourceFile(nome, fonte, ts.ScriptTarget.Latest, true);
  const usos: Usos = {
    usaOPool: false,
    criaConexao: false,
    defineContexto: false,
    preparaComNome: false,
  };
  const visitar = (no: ts.Node): void => {
    if (ts.isIdentifier(no) && no.text === 'POOL_BANCO') usos.usaOPool = true;
    if (
      ts.isNewExpression(no) &&
      ts.isIdentifier(no.expression) &&
      ['Pool', 'Client'].includes(no.expression.text)
    ) {
      usos.criaConexao = true;
    }
    if (
      (ts.isStringLiteralLike(no) || ts.isTemplateHead(no) || ts.isTemplateMiddle(no)) &&
      /\bset_config\s*\(|\bset\s+(local\s+|session\s+)?app\./i.test(no.text)
    ) {
      usos.defineContexto = true;
    }
    // Instrução preparada com nome: `.query({ name: ..., text: ... })`. O plano fica guardado na
    // conexão e pode devolver vazio, sem erro, quando reexecutado sem contexto de oficina.
    if (
      ts.isCallExpression(no) &&
      ts.isPropertyAccessExpression(no.expression) &&
      no.expression.name.text === 'query'
    ) {
      const config = no.arguments[0];
      if (
        config !== undefined &&
        ts.isObjectLiteralExpression(config) &&
        config.properties.some(
          (p) => p.name !== undefined && ts.isIdentifier(p.name) && p.name.text === 'name',
        )
      ) {
        usos.preparaComNome = true;
      }
    }
    ts.forEachChild(no, visitar);
  };
  visitar(arvore);
  return usos;
}

const producao = arquivosDeProducao(RAIZ).map((caminho) => ({
  nome: relative(RAIZ, caminho).split(sep).join('/'),
  usos: usosDe(caminho, readFileSync(caminho, 'utf8')),
}));

const quem = (uso: keyof Usos): string[] =>
  producao
    .filter((arquivo) => arquivo.usos[uso])
    .map((arquivo) => arquivo.nome)
    .sort();

describe('o leitor de código enxerga o que precisa', () => {
  it.each([
    ['importar o símbolo', "import { POOL_BANCO } from '../infra/infra.module';", 'usaOPool'],
    ['injetar o símbolo', 'class X { constructor(@Inject(POOL_BANCO) p: Pool) {} }', 'usaOPool'],
    ['pedir o símbolo ao contêiner', 'const p = app.get(POOL_BANCO);', 'usaOPool'],
    ['criar um pool', 'const p = new Pool({ connectionString });', 'criaConexao'],
    ['criar um cliente', 'const c = new Client(url);', 'criaConexao'],
    ['set_config', "c.query(`select set_config('app.empresa_id', $1, true)`);", 'defineContexto'],
    ['SET LOCAL', 'c.query("set local app.empresa_id = \'x\'");', 'defineContexto'],
    [
      'set_config com interpolação',
      'c.query(`select set_config(${v}, $1, true)`);',
      'defineContexto',
    ],
    ['instrução com nome', "c.query({ name: 'q', text: 'select 1' });", 'preparaComNome'],
  ] as const)('vê %s', (_caso, fonte, uso) => {
    expect(usosDe('ensaio.ts', fonte)[uso]).toBe(true);
  });

  it('não acusa comentário, tipo importado nem consulta comum', () => {
    const fonte = `
      // POOL_BANCO, new Pool( e set_config( citados em comentário não contam.
      import type { Pool } from 'pg';
      export const f = (p: Pool) => p.query('select 1 where $1::text is not null', ['name']);
      export const g = (p: Pool) => p.query({ text: 'select 1', values: [] });
    `;
    expect(usosDe('ensaio.ts', fonte)).toEqual({
      usaOPool: false,
      criaConexao: false,
      defineContexto: false,
      preparaComNome: false,
    });
  });
});

describe('contrato do pool', () => {
  it('há código de produção para conferir', () => {
    expect(producao.length).toBeGreaterThan(10);
  });

  it('só a infraestrutura, a unidade de trabalho, a leitura de autenticação e a saúde recebem o pool', () => {
    expect(quem('usaOPool')).toEqual([...PODEM_RECEBER_O_POOL].sort());
  });

  it('só o pool verificado da API e o migrador criam conexão', () => {
    expect(quem('criaConexao')).toEqual([...PODEM_CRIAR_CONEXAO].sort());
  });

  it('só a unidade de trabalho define o contexto de oficina', () => {
    expect(quem('defineContexto')).toEqual(PODEM_DEFINIR_CONTEXTO);
  });

  it('ninguém usa instrução preparada com nome', () => {
    expect(quem('preparaComNome')).toEqual([]);
  });
});
