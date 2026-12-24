/**
 * Backend do catálogo de marcas e modelos (DOC-10, sessão CAD-2A), contra PostgreSQL real e pela
 * mesma montagem do processo: a guarda global, o filtro de erro e as rotas são os de produção.
 *
 * `resolverTrio` é exercitado direto, dentro de `unidade.emTransacao`, porque o veículo ainda não
 * o chama (é a Task 5). A sugestão é exercitada pela rota.
 *
 * A BASE É SEMEADA AQUI, pelo superusuário, e só aqui: ela nasce vazia (LACUNA-024) e nenhuma
 * migração traz lista de marcas. A base é uma só para o arquivo inteiro; o catálogo de oficina é
 * novo a cada teste, porque cada teste abre a própria oficina.
 *
 * O que este arquivo tem de provar, além dos cenários do DOC-10 §5:
 * 1. adoção em corrida, nos dois sentidos (foco de revisão 3) — com gravação concorrente de
 *    verdade: os pedidos são segurados numa trava DEPOIS de todos terem lido e não achado, e só
 *    então soltos. Quem conferisse em aplicação e gravasse cairia aqui;
 * 2. o que uma oficina fez não muda o que a outra recebe (foco de revisão 4, RN-10-011);
 * 3. arquivado não volta pela porta dos fundos da sugestão (foco de revisão 5).
 *
 * A tela do dono (Task 6) é exercitada pelas rotas, e os veículos que ela conta são cadastrados
 * pela rota do veículo. Dela este arquivo tem de provar:
 * 4. só o dono renomeia, arquiva e desarquiva, e o arquivado não sai do banco para o mecânico —
 *    nem na lista, nem pelo identificador, nem pela contagem (foco de revisão 5);
 * 5. renomear repetido é recusado pelo índice, com dois renomeares ao mesmo tempo;
 * 6. o laço de `acharOuCriar` contra o renomear da rota do dono, nos três níveis, com a espera
 *    vista no servidor (`pg_blocking_pids`), e o que acontece com a base quando a marca muda de
 *    nome.
 *
 * Da rodada de correção da Task 6 (ADR-0035, com a correção de 24/12/2026):
 * 7. linha arquivada não é renomeada, e o nome arquivado não volta pela base (RN-10-012);
 * 8. o renomear avisa o que a mudança de forma faz com a base, e o aviso não impede nada;
 * 9. nome ocupado por linha arquivada tem código próprio, com a dona do nome (ADR-0028);
 * 10. o renomear espera, no índice único, o balcão que gravou o nome novo sem confirmar;
 * 11. o impasse a três existe, e o desfecho dele não perde dado — medido, não eliminado.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { escapeIdentifier, escapeLiteral, Pool, PoolClient } from 'pg';
import request from 'supertest';
import { AplicacaoModule } from '../../src/aplicacao.module';
import { montarAplicacao } from '../../src/aplicacao';
import {
  ContextoDeEmpresa,
  Transacao,
  UnidadeDeTrabalho,
} from '../../src/banco/unidade-de-trabalho';
import {
  LIMITE_DA_LISTA_DE_MODELOS,
  LIMITES_DE_NOME,
  MarcasEModelosService,
  TENTATIVAS_DE_ACHAR_OU_CRIAR,
  Nivel,
  TETO_DA_EXCLUSAO,
  TETO_DE_SUGESTOES,
  TrioResolvido,
  validarNomeDoCatalogo,
} from '../../src/cadastro/marcas-e-modelos.service';
import { MarcasEModelosRepositorio } from '../../src/cadastro/marcas-e-modelos.repositorio';
import { normalizarMotorizacao, normalizarTexto } from '../../src/comum/forma-normalizada';
import { carregarConfiguracao, Configuracao } from '../../src/config/configuracao';
import { POOL_BANCO } from '../../src/infra/infra.module';
import type { Papel } from '../../src/seguranca/declaracoes';
import { emitirTokenDeAcesso } from '../../src/seguranca/token';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { cabecalhoDaMarca } from './apoio/marca-de-sessao';
import { derrubarPapeisDescartaveis, nomeDePapelDescartavel } from './apoio/papeis-de-teste';
import { HASH_DE_TESTE, semearOficina } from './apoio/semeadura';

const NOME_DO_BANCO = 'oficina_teste_marcas_e_modelos';

/** Sorteados a cada execução: nenhuma credencial fixa no repositório (RG-015). */
const SEGREDO_DO_TOKEN = randomBytes(32).toString('hex');
const SENHA_DO_BANCO = randomBytes(24).toString('hex');

let banco: BancoMigrado;
let admin: Pool;
let aplicacao: INestApplication;
let configuracao: Configuracao;
let papelDaApi: string;
let servico: MarcasEModelosService;
let unidade: UnidadeDeTrabalho;

/**
 * A base do teste. Doze marcas "Zeta Base" existem para os testes de teto: com as três de
 * verdade, a base tem quinze marcas, menos que o teto, e cada teste de corte completa com linhas
 * da oficina.
 */
const ZETAS_DA_BASE = Array.from(
  { length: 12 },
  (_, i) => `Zeta Base ${String(i + 1).padStart(2, '0')}`,
);
const BASE: Readonly<Record<string, readonly string[]>> = {
  Suzuki: ['Jimny', 'Every'],
  Daihatsu: [],
  Mitsuoka: [],
  ...Object.fromEntries(ZETAS_DA_BASE.map((nome) => [nome, []])),
};
/** As marcas da base na ordem em que a função as devolve: pela forma normalizada, em "C". */
const MARCAS_DA_BASE = Object.keys(BASE).sort((a, b) =>
  normalizarTexto(a) < normalizarTexto(b) ? -1 : 1,
);

interface Oficina {
  readonly id: string;
  readonly donoId: string;
  readonly mecanicoId: string;
  readonly dono: string;
  readonly mecanico: string;
}

async function usuarioSemeado(empresaId: string, papel: Papel): Promise<string> {
  const { rows } = await admin.query<{ id: string }>(
    `insert into plataforma.usuario (empresa_id, email, senha_hash, papel)
     values ($1, $2, $3, $4) returning id`,
    [empresaId, `u-${randomUUID()}@oficina.jp`, HASH_DE_TESTE, papel],
  );
  return rows[0]!.id;
}

const sessaoDe = (empresaId: string, usuarioId: string): string =>
  `oficina_sessao=${emitirTokenDeAcesso({ empresaId, usuarioId }, SEGREDO_DO_TOKEN)}`;

async function oficinaNova(): Promise<Oficina> {
  const id = randomUUID();
  await semearOficina(admin, { id, nome: `Oficina ${id.slice(0, 8)}` });
  const donoId = await usuarioSemeado(id, 'dono');
  const mecanicoId = await usuarioSemeado(id, 'mecanico');
  return { id, donoId, mecanicoId, dono: sessaoDe(id, donoId), mecanico: sessaoDe(id, mecanicoId) };
}

const contextoDe = (oficina: Oficina, papel: Papel = 'mecanico'): ContextoDeEmpresa => ({
  empresaId: oficina.id,
  autor: { tipo: 'USUARIO', usuarioId: papel === 'dono' ? oficina.donoId : oficina.mecanicoId },
  origem: 'TELA',
});

/**
 * Valida e resolve, como o veículo vai fazer: uma transação por chamada. Por omissão quem grava é
 * o MECÂNICO (RN-10-016).
 */
function resolver(
  oficina: Oficina,
  marca: string | null,
  modelo: string | null,
  motorizacao: string | null = null,
  papel: Papel = 'mecanico',
): Promise<TrioResolvido> {
  const trio = {
    marca: validarNomeDoCatalogo('marca', marca)!,
    modelo: validarNomeDoCatalogo('modelo', modelo)!,
    motorizacao: validarNomeDoCatalogo('motorizacao', motorizacao),
  };
  return unidade.emTransacao(contextoDe(oficina, papel), (conexao, transacao) =>
    servico.resolverTrio(conexao, transacao, trio),
  );
}

interface Linha {
  id: string;
  nome: string;
  forma: string;
  pai: string | null;
  arquivado: boolean;
}
type Catalogo = Record<Nivel, Linha[]>;

/** O catálogo da oficina, por fora da RLS, na ordem do nome. */
async function catalogoDe(oficina: Oficina): Promise<Catalogo> {
  const ler = async (tabela: string, pai: string): Promise<Linha[]> =>
    (
      await admin.query<Linha>(
        `select id, nome, nome_normalizado as forma, ${pai} as pai, arquivado
           from ${tabela} where empresa_id = $1 order by nome_normalizado, id`,
        [oficina.id],
      )
    ).rows;
  return {
    marca: await ler('oficina.marca', 'null::uuid'),
    modelo: await ler('oficina.modelo', 'marca_id'),
    motorizacao: await ler('oficina.motorizacao', 'modelo_id'),
  };
}

const nomes = (linhas: readonly { nome: string }[]): string[] => linhas.map((l) => l.nome);

async function arquivar(nivel: Nivel, id: string): Promise<void> {
  const { rowCount } = await admin.query(
    `update oficina.${nivel} set arquivado = true where id = $1`,
    [id],
  );
  expect(rowCount).toBe(1);
}

/** As duas tabelas da base, inteiras, por fora de tudo: o que a adoção não pode mudar. */
async function retratoDaBase(): Promise<string> {
  const { rows } = await admin.query(
    `select (select json_agg(b order by b.id) from plataforma.marca_base b) as marcas,
            (select json_agg(m order by m.id) from plataforma.modelo_base m) as modelos`,
  );
  return JSON.stringify(rows[0]);
}

async function auditoriaDe(oficina: Oficina): Promise<Record<string, unknown>[]> {
  const { rows } = await admin.query(
    `select autor_id, origem, requisito, entidade, entidade_id, acao, antes, depois
       from plataforma.auditoria where empresa_id = $1 order by entidade`,
    [oficina.id],
  );
  return rows;
}

type Consulta = Record<string, string>;
interface CorpoDeSugestoes {
  sugestoes: { nome: string }[];
  cortada: boolean;
}

function pedir(sessao: string | null, consulta: Consulta) {
  const pedido = request(aplicacao.getHttpServer())
    .get('/marcas-e-modelos/sugestoes')
    .query(consulta);
  return sessao === null ? pedido : pedido.set('Cookie', sessao);
}

async function sugerir(sessao: string, consulta: Consulta): Promise<CorpoDeSugestoes> {
  const resposta = await pedir(sessao, consulta);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as CorpoDeSugestoes;
}

async function sugeridos(sessao: string, consulta: Consulta): Promise<string[]> {
  return nomes((await sugerir(sessao, consulta)).sugestoes);
}

const DADO_INVALIDO = { codigo: 'API_DADO_INVALIDO', correlacao: expect.any(String) };

/** Quantas sessões da API estão paradas numa trava, agora. */
async function paradosNaTrava(): Promise<number> {
  const { rows } = await admin.query<{ n: number }>(
    `select count(*)::int as n from pg_stat_activity
      where datname = current_database() and usename = $1 and wait_event_type = 'Lock'`,
    [papelDaApi],
  );
  return rows[0]!.n;
}

/** Espera o servidor mostrar `quantos` parados. Observa o evento; não conta tempo. */
async function esperarParados(quantos: number): Promise<void> {
  const limite = Date.now() + 20_000;
  for (;;) {
    const parados = await paradosNaTrava();
    if (parados === quantos) return;
    if (Date.now() > limite) {
      throw new Error(`Esperava ${quantos} gravações paradas na trava e há ${parados}`);
    }
    await new Promise((resolver) => setTimeout(resolver, 10));
  }
}

/**
 * Dispara as gravações com a tabela travada contra escrita (e livre para leitura), e só solta
 * quando TODAS estão paradas na trava. Assim não há sorte: todas já leram, nenhuma achou a linha,
 * e todas vão gravar. Quem confiasse na leitura cairia aqui com `23505`.
 */
async function aoMesmoTempo<T>(tabela: string, trabalhos: (() => Promise<T>)[]): Promise<T[]> {
  const travador = await admin.connect();
  let resultados: Promise<T>[] = [];
  try {
    await travador.query('begin');
    await travador.query(`lock table ${tabela} in share row exclusive mode`);
    resultados = trabalhos.map((trabalho) => trabalho());
    // Nenhuma rejeição fica sem dono enquanto a trava está fechada.
    for (const resultado of resultados) resultado.catch(() => undefined);
    await esperarParados(trabalhos.length);
  } finally {
    await travador.query('rollback');
    travador.release();
  }
  return Promise.all(resultados);
}

/** Uma transação crua do papel da aplicação, no contexto da oficina, que o teste segura aberta. */
async function comTransacaoAberta<T>(
  oficina: Oficina,
  trabalho: (conexao: PoolClient) => Promise<T>,
): Promise<T> {
  const pool = banco.comoAplicacao(1);
  const conexao = await pool.connect();
  try {
    await conexao.query('begin');
    await conexao.query(`select set_config('app.empresa_id', $1, true)`, [oficina.id]);
    return await trabalho(conexao);
  } finally {
    await conexao.query('rollback').catch(() => undefined);
    conexao.release();
    await pool.end();
  }
}

const inserirMarcaCrua = (conexao: PoolClient, oficina: Oficina, nome: string) =>
  conexao.query<{ id: string }>(
    `insert into oficina.marca (empresa_id, nome, nome_normalizado) values ($1, $2, $3)
     returning id`,
    [oficina.id, nome, normalizarTexto(nome)],
  );

beforeAll(async () => {
  banco = await criarBancoMigrado(NOME_DO_BANCO);
  admin = banco.admin;
  papelDaApi = nomeDePapelDescartavel();
  await admin.query(
    `create role ${escapeIdentifier(papelDaApi)} login nosuperuser nobypassrls in role oficina_app
       password ${escapeLiteral(SENHA_DO_BANCO)}`,
  );
  const url = new URL(process.env.TESTE_BANCO_URL_ADMIN!);
  url.pathname = `/${NOME_DO_BANCO}`;
  url.username = papelDaApi;
  url.password = SENHA_DO_BANCO;
  configuracao = carregarConfiguracao({
    TZ: 'Asia/Tokyo',
    OFICINA_AMBIENTE: 'local',
    OFICINA_PORTA: '3100',
    BANCO_URL: url.toString(),
    SEGREDO_DO_TOKEN,
    OFICINA_ORIGEM_PUBLICA: 'http://localhost:3101',
    OFICINA_SESSAO_TETO_HORAS: '12',
  });
  const calar = (): void => undefined;
  aplicacao = await montarAplicacao(AplicacaoModule.com(configuracao), configuracao, {
    log: calar,
    warn: calar,
    error: calar,
  });
  await aplicacao.listen(0, '127.0.0.1');
  servico = aplicacao.get(MarcasEModelosService);
  unidade = aplicacao.get(UnidadeDeTrabalho);

  // A base, pelo superusuário, com a forma calculada pela mesma função da aplicação.
  for (const [marca, modelos] of Object.entries(BASE)) {
    const { rows } = await admin.query<{ id: string }>(
      `insert into plataforma.marca_base (nome, nome_normalizado) values ($1, $2) returning id`,
      [marca, normalizarTexto(marca)],
    );
    for (const modelo of modelos) {
      await admin.query(
        `insert into plataforma.modelo_base (marca_base_id, nome, nome_normalizado)
         values ($1, $2, $3)`,
        [rows[0]!.id, modelo, normalizarTexto(modelo)],
      );
    }
  }
});

afterAll(async () => {
  try {
    await aplicacao?.close();
  } finally {
    try {
      await banco?.derrubar();
    } finally {
      const cluster = new Pool({ connectionString: process.env.TESTE_BANCO_URL_ADMIN, max: 1 });
      try {
        if (papelDaApi !== undefined) await derrubarPapeisDescartaveis(cluster, [papelDaApi]);
      } finally {
        await cluster.end();
      }
    }
  }
});

describe('Premissas do teste', () => {
  test('a API conecta com papel comum: a RLS vale para ela', async () => {
    const { rows } = await aplicacao.get<Pool>(POOL_BANCO).query(
      `select session_user::text as papel, rolsuper, rolbypassrls
           from pg_roles where rolname = session_user`,
    );
    expect(rows).toEqual([{ papel: papelDaApi, rolsuper: false, rolbypassrls: false }]);
  });

  test('a API não lê a base direto: o que ela sabe da base vem das funções (ADR-0032)', async () => {
    const pool = aplicacao.get<Pool>(POOL_BANCO);
    await expect(pool.query('select 1 from plataforma.marca_base')).rejects.toMatchObject({
      code: '42501',
    });
    await expect(pool.query('select 1 from plataforma.modelo_base')).rejects.toMatchObject({
      code: '42501',
    });
  });

  test('a transação da unidade de trabalho é READ COMMITTED: é dela que o passo de reler depende', async () => {
    const oficina = await oficinaNova();
    const nivel = await unidade.emTransacao(contextoDe(oficina), async (conexao) => {
      const { rows } = await conexao.query<{ transaction_isolation: string }>(
        'show transaction_isolation',
      );
      return rows[0];
    });
    expect(nivel).toEqual({ transaction_isolation: 'read committed' });
  });
});

// ---------------------------------------------------------------------------
// Validar o nome (RN-10-007, RN-10-014)
// ---------------------------------------------------------------------------

describe('validarNomeDoCatalogo (RN-10-007, RN-10-014)', () => {
  const recusa = (codigo: string, requisito: string, campo: string) =>
    expect.objectContaining({ codigo, requisito, opcoes: { campo } });

  test('Cenário: recusar modelo que é só separador — e marca, e motorização', () => {
    expect(() => validarNomeDoCatalogo('modelo', '・・')).toThrow(
      recusa('MMO_NOME_SO_SEPARADOR', 'RN-10-007', 'modelo'),
    );
    expect(() => validarNomeDoCatalogo('marca', '-')).toThrow(
      recusa('MMO_NOME_SO_SEPARADOR', 'RN-10-007', 'marca'),
    );
    expect(() => validarNomeDoCatalogo('motorizacao', 'ー－')).toThrow(
      recusa('MMO_NOME_SO_SEPARADOR', 'RN-10-007', 'motorizacao'),
    );
    expect(() => validarNomeDoCatalogo('marca', '')).toThrow(
      recusa('MMO_NOME_SO_SEPARADOR', 'RN-10-007', 'marca'),
    );
  });

  test('Cenário: recusar veículo sem modelo — e sem marca; sem motorização passa', () => {
    expect(() => validarNomeDoCatalogo('modelo', null)).toThrow(
      recusa('MMO_MODELO_OBRIGATORIO', 'RN-10-014', 'modelo'),
    );
    expect(() => validarNomeDoCatalogo('marca', null)).toThrow(
      recusa('MMO_MARCA_OBRIGATORIA', 'RN-10-014', 'marca'),
    );
    expect(validarNomeDoCatalogo('motorizacao', null)).toBeNull();
  });

  test('o teto é 60, 60 e 40 caracteres: no teto passa, um a mais é 400', () => {
    expect(LIMITES_DE_NOME).toEqual({ marca: 60, modelo: 60, motorizacao: 40 });
    for (const nivel of ['marca', 'modelo', 'motorizacao'] as const) {
      const teto = LIMITES_DE_NOME[nivel];
      expect(validarNomeDoCatalogo(nivel, 'a'.repeat(teto))).toEqual({
        nome: 'a'.repeat(teto),
        normalizado: 'A'.repeat(teto),
      });
      expect(() => validarNomeDoCatalogo(nivel, 'a'.repeat(teto + 1))).toThrow(
        expect.objectContaining({ status: 400 }),
      );
    }
  });

  test('caractere de controle é 400, e forma normalizada que o NFKC estica além do dobro também', () => {
    expect(() => validarNomeDoCatalogo('modelo', 'Fit\u0000')).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => validarNomeDoCatalogo('modelo', 'Fit\u0007Aria')).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    // U+FDFA vira 18 caracteres no NFKC: 10 deles cabem no teto do nome e passam do dobro na forma.
    expect('\uFDFA'.normalize('NFKC')).toHaveLength(18);
    expect(() => validarNomeDoCatalogo('motorizacao', '\uFDFA'.repeat(10))).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });

  test('marca e modelo usam normalizarTexto; a motorização troca a vírgula depois dele', () => {
    expect(validarNomeDoCatalogo('modelo', 'ｃｏｒｏｌｌａ')).toEqual({
      nome: 'ｃｏｒｏｌｌａ',
      normalizado: 'COROLLA',
    });
    expect(validarNomeDoCatalogo('modelo', 'N BOX')?.normalizado).toBe('NBOX');
    expect(validarNomeDoCatalogo('motorizacao', '1,5')?.normalizado).toBe('1.5');
    expect(validarNomeDoCatalogo('motorizacao', '1︐5')?.normalizado).toBe('1.5');
    // No modelo a vírgula fica: a dobra é só da motorização.
    expect(validarNomeDoCatalogo('modelo', '1,5')?.normalizado).toBe('1,5');
  });
});

// ---------------------------------------------------------------------------
// Achar ou criar (RN-10-008, 009, 019)
// ---------------------------------------------------------------------------

describe('resolverTrio — achar ou criar (RN-10-008, RN-10-009, RN-10-019)', () => {
  test('Cenário: o balcão não trava por modelo que não está no catálogo — o mecânico cria', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Daihatsu', 'Hijet Jumbo', '660 turbo');
    const catalogo = await catalogoDe(oficina);
    expect(catalogo).toEqual({
      marca: [
        { id: trio.marcaId, nome: 'Daihatsu', forma: 'DAIHATSU', pai: null, arquivado: false },
      ],
      modelo: [
        {
          id: trio.modeloId,
          nome: 'Hijet Jumbo',
          forma: 'HIJETJUMBO',
          pai: trio.marcaId,
          arquivado: false,
        },
      ],
      motorizacao: [
        {
          id: trio.motorizacaoId,
          nome: '660 turbo',
          forma: '660TURBO',
          pai: trio.modeloId,
          arquivado: false,
        },
      ],
    });
    // E passa a ser sugerido nesta oficina.
    expect(
      await sugeridos(oficina.mecanico, { nivel: 'modelo', marca: 'Daihatsu', termo: 'hijet' }),
    ).toEqual(['Hijet Jumbo']);
  });

  test('a criação é auditada, uma linha por nível, pelo autor, sem o nome digitado (RN-10-035)', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Nomedamarca', 'Nomedomodelo', 'Nomedomotor');
    const auditoria = await auditoriaDe(oficina);
    const linha = (entidade: string, entidade_id: string | null) => ({
      autor_id: oficina.mecanicoId,
      origem: 'TELA',
      requisito: 'RN-10-008',
      entidade,
      entidade_id,
      acao: 'CRIAR',
      antes: null,
      depois: { arquivado: false },
    });
    expect(auditoria).toEqual([
      linha('oficina.marca', trio.marcaId),
      linha('oficina.modelo', trio.modeloId),
      linha('oficina.motorizacao', trio.motorizacaoId),
    ]);
    expect(JSON.stringify(auditoria).toLowerCase()).not.toMatch(/nomeda|nomedo/);
    // Achar o que já existe não cria nem audita.
    await resolver(oficina, 'NOMEDAMARCA', 'nomedomodelo', 'NOMEDOMOTOR', 'dono');
    expect(await auditoriaDe(oficina)).toHaveLength(3);
  });

  test('sem motorização: o identificador vem nulo e nenhuma motorização é criada', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Nissan', 'Note');
    expect(trio.motorizacaoId).toBeNull();
    expect((await catalogoDe(oficina)).motorizacao).toEqual([]);
  });

  test('Cenário: o mesmo modelo escrito de três jeitos é um só', async () => {
    const oficina = await oficinaNova();
    const primeiro = await resolver(oficina, 'Toyota', 'Corolla');
    const antes = await catalogoDe(oficina);
    expect(await resolver(oficina, 'TOYOTA', 'ｃｏｒｏｌｌａ')).toEqual(primeiro);
    expect(await resolver(oficina, 'toyota', 'COROLLA')).toEqual(primeiro);
    // Nem linha nova, nem o nome trocado pelo que se digitou depois (RN-10-009).
    expect(await catalogoDe(oficina)).toEqual(antes);
    expect(nomes(antes.marca)).toEqual(['Toyota']);
    expect(nomes(antes.modelo)).toEqual(['Corolla']);
  });

  test('Cenário: hífen e espaço não criam modelo novo', async () => {
    const oficina = await oficinaNova();
    const primeiro = await resolver(oficina, 'Honda', 'N-BOX');
    expect(await resolver(oficina, 'Honda', 'N BOX')).toEqual(primeiro);
    expect(await resolver(oficina, 'Honda', 'ｎｂｏｘ')).toEqual(primeiro);
    expect(nomes((await catalogoDe(oficina)).modelo)).toEqual(['N-BOX']);
  });

  test('Cenário: motorização com vírgula e com ponto é a mesma', async () => {
    const oficina = await oficinaNova();
    const primeiro = await resolver(oficina, 'Honda', 'Fit', '1.5');
    expect(await resolver(oficina, 'Honda', 'Fit', '1,5')).toEqual(primeiro);
    expect(await resolver(oficina, 'Honda', 'Fit', '１，５')).toEqual(primeiro);
    expect(nomes((await catalogoDe(oficina)).motorizacao)).toEqual(['1.5']);
  });

  test('o mesmo nome em pais diferentes são linhas diferentes: "Fit" de duas marcas, "1.5" de dois modelos', async () => {
    const oficina = await oficinaNova();
    const honda = await resolver(oficina, 'Honda', 'Fit', '1.5');
    const outra = await resolver(oficina, 'Outra', 'Fit', '1.5');
    const jazz = await resolver(oficina, 'Honda', 'Jazz', '1.5');
    expect(outra.modeloId).not.toBe(honda.modeloId);
    expect(outra.motorizacaoId).not.toBe(honda.motorizacaoId);
    expect(jazz.marcaId).toBe(honda.marcaId);
    expect(jazz.motorizacaoId).not.toBe(honda.motorizacaoId);
    const catalogo = await catalogoDe(oficina);
    expect(nomes(catalogo.modelo)).toEqual(['Fit', 'Fit', 'Jazz']);
    expect(catalogo.motorizacao).toHaveLength(3);
  });

  test('Cenário: nome de modelo arquivado não trava o balcão nem duplica', async () => {
    const oficina = await oficinaNova();
    const original = await resolver(oficina, 'Toyota', 'Probox', '1.5');
    await arquivar('modelo', original.modeloId);
    const antes = await catalogoDe(oficina);
    const depois = await resolver(oficina, 'Toyota', 'probox', '1.5');
    // Ligado ao modelo que já existia…
    expect(depois).toEqual(original);
    // …que continua arquivado, e nada mais mudou.
    expect(await catalogoDe(oficina)).toEqual(antes);
    expect(antes.modelo).toMatchObject([{ nome: 'Probox', arquivado: true }]);
    // E continua fora da sugestão.
    expect(
      await sugeridos(oficina.mecanico, { nivel: 'modelo', marca: 'Toyota', termo: 'pro' }),
    ).toEqual([]);
  });

  test('marca arquivada e motorização arquivada: o nome exato liga a elas, e continuam arquivadas (RN-10-019)', async () => {
    const oficina = await oficinaNova();
    const original = await resolver(oficina, 'Mitsuoka', 'Viewt', '1.2');
    await arquivar('marca', original.marcaId);
    await arquivar('motorizacao', original.motorizacaoId!);
    expect(await resolver(oficina, 'mitsuoka', 'viewt', '1,2')).toEqual(original);
    // Modelo novo dentro de marca arquivada: o balcão não trava, e a marca não é desarquivada.
    const novo = await resolver(oficina, 'MITSUOKA', 'Orochi');
    expect(novo.marcaId).toBe(original.marcaId);
    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca).toMatchObject([{ nome: 'Mitsuoka', arquivado: true }]);
    expect(catalogo.motorizacao).toMatchObject([{ nome: '1.2', arquivado: true }]);
    expect(nomes(catalogo.modelo)).toEqual(['Orochi', 'Viewt']);
  });

  test('a linha nasce na transação de quem chama: se o veículo falha, marca e modelo não ficam', async () => {
    const oficina = await oficinaNova();
    const trio = {
      marca: validarNomeDoCatalogo('marca', 'Mazda')!,
      modelo: validarNomeDoCatalogo('modelo', 'Demio')!,
      motorizacao: null,
    };
    await expect(
      unidade.emTransacao(contextoDe(oficina), async (conexao, transacao) => {
        await servico.resolverTrio(conexao, transacao, trio);
        throw new Error('o veículo falhou depois');
      }),
    ).rejects.toThrow('o veículo falhou depois');
    expect(await catalogoDe(oficina)).toEqual({ marca: [], modelo: [], motorizacao: [] });
    expect(await auditoriaDe(oficina)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Adoção (RN-10-003)
// ---------------------------------------------------------------------------

describe('resolverTrio — adoção da grafia da base (RN-10-003)', () => {
  test('Cenário: escolher sugestão da base cria a linha na oficina — com a grafia da base, e a base não muda', async () => {
    const oficina = await oficinaNova();
    const base = await retratoDaBase();
    const trio = await resolver(oficina, 'suzuki', 'jimny');
    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca).toEqual([
      { id: trio.marcaId, nome: 'Suzuki', forma: 'SUZUKI', pai: null, arquivado: false },
    ]);
    expect(catalogo.modelo).toEqual([
      { id: trio.modeloId, nome: 'Jimny', forma: 'JIMNY', pai: trio.marcaId, arquivado: false },
    ]);
    expect(await retratoDaBase()).toBe(base);
    // O que a oficina recebeu é linha DELA: o identificador não é de linha nenhuma da base.
    const { rows } = await admin.query(
      `select 1 from plataforma.marca_base where id = any($1)
       union all select 1 from plataforma.modelo_base where id = any($1)`,
      [[trio.marcaId, trio.modeloId]],
    );
    expect(rows).toEqual([]);
  });

  test('largura total e caixa alta também adotam: é a forma normalizada que casa', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'ＳＵＺＵＫＩ', 'ｅｖｅｒｙ');
    const catalogo = await catalogoDe(oficina);
    expect(nomes(catalogo.marca)).toEqual(['Suzuki']);
    expect(nomes(catalogo.modelo)).toEqual(['Every']);
  });

  test('o modelo da base é adotado dentro da marca dele: "jimny" em outra marca nasce como foi digitado', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'daihatsu', 'jimny');
    const catalogo = await catalogoDe(oficina);
    // A marca é da base e é adotada; o modelo não é da Daihatsu na base.
    expect(nomes(catalogo.marca)).toEqual(['Daihatsu']);
    expect(nomes(catalogo.modelo)).toEqual(['jimny']);
  });

  test('nome que só CONTÉM o da base não é adoção: nasce como foi digitado', async () => {
    const oficina = await oficinaNova();
    // "SUZUK" está contido em "SUZUKI", e "JIMN" em "JIMNY": a função devolve a linha, e ela não
    // é a do nome.
    await resolver(oficina, 'suzuk', 'x');
    await resolver(oficina, 'suzuki', 'jimn');
    const catalogo = await catalogoDe(oficina);
    expect(nomes(catalogo.marca)).toEqual(['suzuk', 'Suzuki']);
    expect(nomes(catalogo.modelo).sort()).toEqual(['jimn', 'x']);
  });

  test('marca que a oficina já tem com outra grafia NÃO é regravada pela da base (RN-10-009)', async () => {
    const oficina = await oficinaNova();
    // Semeada como a oficina a escreveria se a base ainda não a tivesse.
    await admin.query(
      `insert into oficina.marca (empresa_id, nome, nome_normalizado) values ($1, 'SUZUKI JP', 'SUZUKIJP'),
                                                                             ($1, 'suzuki', 'SUZUKI')`,
      [oficina.id],
    );
    await resolver(oficina, 'Suzuki', 'jimny');
    const catalogo = await catalogoDe(oficina);
    expect(nomes(catalogo.marca)).toEqual(['suzuki', 'SUZUKI JP']);
    // O modelo é novo na oficina, e a forma da marca casa com a da base: adota a grafia.
    expect(nomes(catalogo.modelo)).toEqual(['Jimny']);
  });

  test('motorização não tem base: nasce sempre como foi digitada', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'suzuki', 'jimny', '660 TURBO');
    expect(nomes((await catalogoDe(oficina)).motorizacao)).toEqual(['660 TURBO']);
  });
});

// ---------------------------------------------------------------------------
// Corrida (RN-10-010) e foco de revisão 3
// ---------------------------------------------------------------------------

describe('resolverTrio — gravação concorrente (RN-10-005, RN-10-010)', () => {
  test('quem perde a corrida da marca ESPERA a outra transação e usa a linha de quem ganhou', async () => {
    const oficina = await oficinaNova();
    await comTransacaoAberta(oficina, async (primeira) => {
      const { rows } = await inserirMarcaCrua(primeira, oficina, 'Suzuki');
      // A primeira gravou e NÃO confirmou: a segunda não a enxerga, lê "não existe" e vai gravar.
      let terminou = false;
      const segunda = resolver(oficina, 'suzuki', 'Every').finally(() => (terminou = true));
      segunda.catch(() => undefined);
      await esperarParados(1);
      expect(terminou).toBe(false);
      await primeira.query('commit');
      const trio = await segunda;
      expect(trio.marcaId).toBe(rows[0]!.id);
    });
    const catalogo = await catalogoDe(oficina);
    expect(nomes(catalogo.marca)).toEqual(['Suzuki']);
    expect(catalogo.modelo).toMatchObject([{ nome: 'Every', pai: catalogo.marca[0]!.id }]);
    // Só o modelo foi criado por ela: a marca é de quem ganhou, e não é auditada duas vezes.
    expect((await auditoriaDe(oficina)).map((a) => a.entidade)).toEqual(['oficina.modelo']);
  });

  test('o controle: a primeira desfaz, e a segunda cria a marca ela mesma', async () => {
    const oficina = await oficinaNova();
    let daPrimeira = '';
    const trio = await comTransacaoAberta(oficina, async (primeira) => {
      daPrimeira = (await inserirMarcaCrua(primeira, oficina, 'SUZUKI DA PRIMEIRA')).rows[0]!.id;
      await primeira.query(`update oficina.marca set nome_normalizado = 'SUZUKI' where id = $1`, [
        daPrimeira,
      ]);
      const segunda = resolver(oficina, 'suzuki', 'Every');
      segunda.catch(() => undefined);
      await esperarParados(1);
      await primeira.query('rollback');
      return segunda;
    });
    expect(trio.marcaId).not.toBe(daPrimeira);
    const catalogo = await catalogoDe(oficina);
    // Criada por ela, e por isso com a grafia da base.
    expect(catalogo.marca).toMatchObject([{ id: trio.marcaId, nome: 'Suzuki' }]);
    expect(nomes(catalogo.modelo)).toEqual(['Every']);
  });

  test('Cenário: dois balcões cadastram o mesmo modelo novo ao mesmo tempo — em cada um dos três níveis', async () => {
    for (const tabela of ['oficina.marca', 'oficina.modelo', 'oficina.motorizacao']) {
      const oficina = await oficinaNova();
      // O que fica ACIMA do nível disputado já existe; o disputado e os de baixo são novos.
      if (tabela !== 'oficina.marca') await resolver(oficina, 'Suzuki', 'Outro');
      if (tabela === 'oficina.motorizacao') await resolver(oficina, 'Suzuki', 'Every');
      const trios = await aoMesmoTempo(tabela, [
        () => resolver(oficina, 'Suzuki', 'Every', '660'),
        () => resolver(oficina, 'SUZUKI', 'every', '６６０'),
      ]);
      expect(trios[1], tabela).toEqual(trios[0]);
      const catalogo = await catalogoDe(oficina);
      expect(nomes(catalogo.marca), tabela).toEqual(['Suzuki']);
      expect(
        catalogo.modelo.filter((m) => m.forma === 'EVERY'),
        tabela,
      ).toHaveLength(1);
      expect(catalogo.motorizacao, tabela).toHaveLength(1);
    }
  });

  test('foco de revisão 3 — marca E modelo novos ao mesmo tempo: oito gravações, um trio só', async () => {
    const oficina = await oficinaNova();
    const grafias: [string, string, string][] = [
      ['Subaru', 'Sambar', '660'],
      ['SUBARU', 'SAMBAR', '660'],
      ['subaru', 'sambar', '６６０'],
      ['ＳＵＢＡＲＵ', 'ｓａｍｂａｒ', '660'],
      ['Su-baru', 'Sam bar', '6 6 0'],
      ['Subaru', 'Sambar', '660'],
      ['subaru', 'Sambar', '660'],
      ['Subaru', 'sambar', '660'],
    ];
    const trios = await aoMesmoTempo(
      'oficina.marca',
      grafias.map(
        ([marca, modelo, motor], i) =>
          () =>
            resolver(oficina, marca, modelo, motor, i % 2 === 0 ? 'dono' : 'mecanico'),
      ),
    );
    // As oito terminaram bem (Promise.all não rejeitou), com o MESMO trio.
    expect(new Set(trios.map((t) => JSON.stringify(t))).size).toBe(1);
    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca).toHaveLength(1);
    expect(catalogo.modelo).toHaveLength(1);
    expect(catalogo.motorizacao).toHaveLength(1);
    // Quem perdeu a corrida da marca pendurou o modelo na marca de quem ganhou.
    expect(catalogo.modelo[0]!.pai).toBe(catalogo.marca[0]!.id);
    expect(catalogo.motorizacao[0]!.pai).toBe(catalogo.modelo[0]!.id);
    expect(trios[0]).toEqual({
      marcaId: catalogo.marca[0]!.id,
      modeloId: catalogo.modelo[0]!.id,
      motorizacaoId: catalogo.motorizacao[0]!.id,
    });
    // Uma criação por nível: quem perdeu não auditou linha que não criou.
    expect((await auditoriaDe(oficina)).map((a) => a.entidade)).toEqual([
      'oficina.marca',
      'oficina.modelo',
      'oficina.motorizacao',
    ]);
  });

  test('quem perde a marca e depois disputa o modelo com outro perdedor: uma marca, dois modelos', async () => {
    const oficina = await oficinaNova();
    const modelos = [
      'Sambar',
      'Impreza',
      'sambar',
      'IMPREZA',
      'Sambar',
      'Impreza',
      'SAMBAR',
      'impreza',
    ];
    const trios = await aoMesmoTempo(
      'oficina.marca',
      modelos.map((modelo) => () => resolver(oficina, 'Subaru', modelo)),
    );
    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca).toHaveLength(1);
    expect(catalogo.modelo.map((m) => m.forma)).toEqual(['IMPREZA', 'SAMBAR']);
    expect(new Set(trios.map((t) => t.marcaId))).toEqual(new Set([catalogo.marca[0]!.id]));
    const idDe = (forma: string): string => catalogo.modelo.find((m) => m.forma === forma)!.id;
    expect(trios.map((t) => t.modeloId)).toEqual(
      modelos.map((modelo) => idDe(normalizarTexto(modelo))),
    );
  });

  test('foco de revisão 3 — duas oficinas adotam a mesma linha da base no mesmo instante: cada uma fica com a sua', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    const base = await retratoDaBase();
    const trios = await aoMesmoTempo('oficina.marca', [
      () => resolver(a, 'suzuki', 'jimny'),
      () => resolver(b, 'suzuki', 'jimny'),
      () => resolver(a, 'SUZUKI', 'JIMNY'),
      () => resolver(b, 'SUZUKI', 'JIMNY'),
      () => resolver(a, 'Suzuki', 'Jimny'),
      () => resolver(b, 'Suzuki', 'Jimny'),
    ]);
    const [daA, daB] = [await catalogoDe(a), await catalogoDe(b)];
    for (const catalogo of [daA, daB]) {
      expect(nomes(catalogo.marca)).toEqual(['Suzuki']);
      expect(nomes(catalogo.modelo)).toEqual(['Jimny']);
    }
    expect(daA.marca[0]!.id).not.toBe(daB.marca[0]!.id);
    expect(daA.modelo[0]!.id).not.toBe(daB.modelo[0]!.id);
    trios.forEach((trio, i) => {
      const catalogo = i % 2 === 0 ? daA : daB;
      expect(trio).toEqual({
        marcaId: catalogo.marca[0]!.id,
        modeloId: catalogo.modelo[0]!.id,
        motorizacaoId: null,
      });
    });
    expect(await retratoDaBase()).toBe(base);
  });

  test('uma oficina NÃO espera pela outra: com a adoção da A aberta e sem confirmar, a da B termina', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    await comTransacaoAberta(a, async (daA) => {
      await inserirMarcaCrua(daA, a, 'Suzuki');
      // Se a B dependesse da A, ficaria parada na trava e este await não voltaria.
      const trio = await resolver(b, 'suzuki', 'jimny');
      expect(await paradosNaTrava()).toBe(0);
      expect(nomes((await catalogoDe(b)).marca)).toEqual(['Suzuki']);
      // A da A ainda não existe para ninguém.
      expect((await catalogoDe(a)).marca).toEqual([]);
      await daA.query('commit');
      expect((await catalogoDe(a)).marca[0]!.id).not.toBe(trio.marcaId);
    });
  });
});

// ---------------------------------------------------------------------------
// A linha de quem ganhou some entre a gravação recusada e a releitura
// ---------------------------------------------------------------------------

/**
 * O banco é o de verdade e as instruções são as de produção; o que o teste injeta é só o
 * MOMENTO: entre duas chamadas do repositório, outra sessão (o superusuário, já confirmado) põe a
 * linha no índice ou muda a forma dela — o que o renomear da Task 6 vai poder fazer.
 */
describe('resolverTrio — a linha que ocupava o nome muda de forma antes da releitura (RN-10-010)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Antes de cada gravação de marca, um "vencedor" ocupa SUZUKI por fora; antes da releitura
   * seguinte, ele é renomeado e libera a forma. `vezes` é quantas vezes isso se repete.
   */
  function adversario(oficina: Oficina, vezes: number): { gravacoes: () => number } {
    const repositorio = aplicacao.get(MarcasEModelosRepositorio);
    const criar = repositorio.criarSeNaoExistir.bind(repositorio);
    const achar = repositorio.acharPelaForma.bind(repositorio);
    let gravacoes = 0;
    let ocupante: string | null = null;
    vi.spyOn(repositorio, 'criarSeNaoExistir').mockImplementation(async (...args) => {
      if (args[2] === 'marca' && gravacoes < vezes) {
        const { rows } = await admin.query<{ id: string }>(
          `insert into oficina.marca (empresa_id, nome, nome_normalizado)
           values ($1, 'Suzuki do vencedor', 'SUZUKI') returning id`,
          [oficina.id],
        );
        ocupante = rows[0]!.id;
      }
      if (args[2] === 'marca') gravacoes += 1;
      return criar(...args);
    });
    vi.spyOn(repositorio, 'acharPelaForma').mockImplementation(async (...args) => {
      if (args[2] === 'marca' && ocupante !== null) {
        await admin.query(
          `update oficina.marca set nome = 'Renomeada', nome_normalizado = $2 where id = $1`,
          [ocupante, `RENOMEADA${gravacoes}`],
        );
        ocupante = null;
      }
      return achar(...args);
    });
    return { gravacoes: () => gravacoes };
  }

  test('o laço resolve: a gravação é recusada, a releitura não acha, e a volta seguinte cria', async () => {
    const oficina = await oficinaNova();
    const espia = adversario(oficina, 1);
    const trio = await resolver(oficina, 'suzuki', 'jimny');
    // Duas gravações de marca: a recusada pelo índice e a que criou.
    expect(espia.gravacoes()).toBe(2);
    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca.map((m) => [m.nome, m.forma])).toEqual([
      ['Renomeada', 'RENOMEADA1'],
      ['Suzuki', 'SUZUKI'],
    ]);
    expect(catalogo.marca[1]!.id).toBe(trio.marcaId);
    expect(catalogo.modelo).toMatchObject([{ nome: 'Jimny', pai: trio.marcaId }]);
    // Uma criação de marca auditada, não duas.
    expect((await auditoriaDe(oficina)).map((a) => a.entidade)).toEqual([
      'oficina.marca',
      'oficina.modelo',
    ]);
  });

  test('resolve também na última volta do teto', async () => {
    const oficina = await oficinaNova();
    const espia = adversario(oficina, TENTATIVAS_DE_ACHAR_OU_CRIAR - 1);
    const trio = await resolver(oficina, 'suzuki', 'jimny');
    expect(espia.gravacoes()).toBe(TENTATIVAS_DE_ACHAR_OU_CRIAR);
    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca.filter((m) => m.forma === 'SUZUKI')).toMatchObject([
      { id: trio.marcaId, nome: 'Suzuki' },
    ]);
  });

  test('o teto é cinco, e esgotado ele a falha é barulhenta: lança, e nada de quem chamou é gravado', async () => {
    expect(TENTATIVAS_DE_ACHAR_OU_CRIAR).toBe(5);
    const oficina = await oficinaNova();
    const espia = adversario(oficina, TENTATIVAS_DE_ACHAR_OU_CRIAR);
    await expect(resolver(oficina, 'suzuki', 'jimny')).rejects.toThrow(
      /marca: em 5 voltas o índice único recusou a gravação/,
    );
    expect(espia.gravacoes()).toBe(TENTATIVAS_DE_ACHAR_OU_CRIAR);
    const catalogo = await catalogoDe(oficina);
    // Só as linhas do adversário: nenhuma marca "Suzuki" de quem chamou, nenhum modelo.
    expect(catalogo.marca.every((m) => m.nome !== 'Suzuki')).toBe(true);
    expect(catalogo.modelo).toEqual([]);
    expect(await auditoriaDe(oficina)).toEqual([]);
  });

  /**
   * O teto no segundo nível, quando já há o que desfazer. A marca nasce nesta transação e outra
   * sessão não a enxerga (nem consegue pendurar modelo nela): por isso o ocupante do modelo é
   * gravado e renomeado na PRÓPRIA conexão de quem chamou. O índice e o SQL são os reais.
   */
  test('teto esgotado no modelo, com a marca e a auditoria dela já gravadas: desfaz tudo', async () => {
    const oficina = await oficinaNova();
    const repositorio = aplicacao.get(MarcasEModelosRepositorio);
    const criar = repositorio.criarSeNaoExistir.bind(repositorio);
    const achar = repositorio.acharPelaForma.bind(repositorio);
    const auditar = vi.spyOn(Transacao.prototype, 'auditar');
    let gravacoes = 0;
    let ocupante: string | null = null;
    vi.spyOn(repositorio, 'criarSeNaoExistir').mockImplementation(async (...args) => {
      const [conexao, empresaId, nivel, marcaId] = args;
      if (nivel === 'modelo') {
        gravacoes += 1;
        const { rows } = await conexao.query<{ id: string }>(
          `insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado)
           values ($1, $2, 'Jimny do vencedor', 'JIMNY') returning id`,
          [empresaId, marcaId],
        );
        ocupante = rows[0]!.id;
      }
      return criar(...args);
    });
    vi.spyOn(repositorio, 'acharPelaForma').mockImplementation(async (...args) => {
      const [conexao, , nivel] = args;
      if (nivel === 'modelo' && ocupante !== null) {
        await conexao.query(
          `update oficina.modelo set nome = 'Renomeado', nome_normalizado = $2 where id = $1`,
          [ocupante, `RENOMEADO${gravacoes}`],
        );
        ocupante = null;
      }
      return achar(...args);
    });

    await expect(resolver(oficina, 'suzuki', 'jimny', '660')).rejects.toThrow(
      /modelo: em 5 voltas o índice único recusou a gravação/,
    );
    expect(gravacoes).toBe(TENTATIVAS_DE_ACHAR_OU_CRIAR);
    // Antes de estourar, a marca foi criada e auditada: havia o que desfazer.
    expect(auditar.mock.calls.map(([registro]) => registro.entidade)).toEqual(['oficina.marca']);
    expect(await catalogoDe(oficina)).toEqual({ marca: [], modelo: [], motorizacao: [] });
    expect(await auditoriaDe(oficina)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Sugestão (RN-10-011, 012, 013)
// ---------------------------------------------------------------------------

describe('GET /marcas-e-modelos/sugestoes — o que vem (RN-10-012, RN-10-013)', () => {
  test('a resposta leva só nomes: sem identificador, sem forma normalizada, sem a origem', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'Toyota', 'Corolla');
    const corpo = await sugerir(oficina.mecanico, { nivel: 'marca', termo: 'o' });
    // Uma da oficina e uma da base, e nada as distingue.
    expect(corpo).toEqual({
      sugestoes: [{ nome: 'Toyota' }, { nome: 'Mitsuoka' }],
      cortada: false,
    });
  });

  test('casa TRECHO da forma normalizada, e o termo é normalizado antes de ir ao banco e à base', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'Toyota', 'Corolla');
    for (const termo of ['oroll', 'OROLL', 'ｏｒｏｌｌ', 'o-ro ll', 'corolla', 'ｃｏｒｏｌｌａ']) {
      expect(
        await sugeridos(oficina.mecanico, { nivel: 'modelo', marca: 'ＴＯＹＯＴＡ', termo }),
        termo,
      ).toEqual(['Corolla']);
    }
    // A função da base não normaliza nada: 'suz' cru não acharia 'SUZUKI'.
    for (const termo of ['suz', 'ＳＵＺ', 'u-z u', 'UZU']) {
      expect(await sugeridos(oficina.mecanico, { nivel: 'marca', termo }), termo).toEqual([
        'Suzuki',
      ]);
    }
  });

  test('a oficina vem antes da base, cada uma na ordem do nome normalizado', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'Zeta Oficina 02', 'x');
    await resolver(oficina, 'zeta oficina 01', 'x');
    await resolver(oficina, 'Zeta Base 07', 'x');
    expect(await sugeridos(oficina.mecanico, { nivel: 'marca', termo: 'zeta' })).toEqual([
      // A adotada é da oficina agora: vem no bloco dela, e não repete no da base.
      'Zeta Base 07',
      'zeta oficina 01',
      'Zeta Oficina 02',
      ...ZETAS_DA_BASE.filter((nome) => nome !== 'Zeta Base 07'),
    ]);
  });

  test('o nome idêntico ao termo vem primeiro, na oficina como na base', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'A-Mini', 'x');
    await resolver(oficina, 'Mini', 'x');
    await resolver(oficina, 'Mini Clássico', 'x');
    expect(await sugeridos(oficina.mecanico, { nivel: 'marca', termo: 'mini' })).toEqual([
      'Mini',
      'A-Mini',
      'Mini Clássico',
    ]);
  });

  test('modelo só dentro da marca pedida; motorização só dentro do modelo, e só da oficina', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'Honda', 'Fit', '1.5');
    await resolver(oficina, 'Honda', 'Fit', '1.3');
    await resolver(oficina, 'Honda', 'N-BOX', '660 turbo');
    await resolver(oficina, 'Toyota', 'Fitz', '1.5 híbrido');
    const s = oficina.mecanico;
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'honda', termo: 'fit' })).toEqual(['Fit']);
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'toyota', termo: 'fit' })).toEqual([
      'Fitz',
    ]);
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'honda' })).toEqual(['Fit', 'N-BOX']);
    expect(await sugeridos(s, { nivel: 'motorizacao', marca: 'honda', modelo: 'fit' })).toEqual([
      '1.3',
      '1.5',
    ]);
    // A vírgula do termo vira ponto, como a do nome.
    expect(
      await sugeridos(s, { nivel: 'motorizacao', marca: 'HONDA', modelo: 'ＦＩＴ', termo: '1,5' }),
    ).toEqual(['1.5']);
    expect(
      await sugeridos(s, { nivel: 'motorizacao', marca: 'honda', modelo: 'n box', termo: '5' }),
    ).toEqual([]);
    // Modelo e marca que a oficina não tem: motorização não vem de lugar nenhum — nem para o
    // modelo que a base tem.
    expect(await sugeridos(s, { nivel: 'motorizacao', marca: 'honda', modelo: 'civic' })).toEqual(
      [],
    );
    expect(await sugeridos(s, { nivel: 'motorizacao', marca: 'suzuki', modelo: 'jimny' })).toEqual(
      [],
    );
    expect(await sugeridos(s, { nivel: 'motorizacao', marca: 'nada', modelo: 'nada' })).toEqual([]);
  });

  test('o primeiro Suzuki do balcão: a oficina não tem a marca, a base tem, e os modelos dela vêm', async () => {
    const oficina = await oficinaNova();
    expect((await catalogoDe(oficina)).marca).toEqual([]);
    const s = oficina.mecanico;
    expect(await sugerir(s, { nivel: 'modelo', marca: 'suzuki' })).toEqual({
      sugestoes: [{ nome: 'Every' }, { nome: 'Jimny' }],
      cortada: false,
    });
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'ＳＵＺＵＫＩ', termo: 'ｊｉｍ' })).toEqual(
      ['Jimny'],
    );
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Suzuki', termo: 'ver' })).toEqual([
      'Every',
    ]);
    // Marca que nem a oficina nem a base têm: lista vazia, e não recusa.
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Lada' })).toEqual([]);
    // Modelo é dentro da marca: os da Suzuki não vêm para a Daihatsu.
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Daihatsu' })).toEqual([]);
    // Pedir sugestão não cria nada.
    expect(await catalogoDe(oficina)).toEqual({ marca: [], modelo: [], motorizacao: [] });
  });

  test('depois de adotar um modelo, ele vem da oficina e o outro continua vindo da base, sem repetir', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'suzuki', 'jimny');
    await resolver(oficina, 'suzuki', 'Alto');
    expect(await sugeridos(oficina.mecanico, { nivel: 'modelo', marca: 'suzuki' })).toEqual([
      'Alto',
      'Jimny',
      'Every',
    ]);
    expect(await sugeridos(oficina.mecanico, { nivel: 'marca', termo: 'suz' })).toEqual(['Suzuki']);
  });

  test('25 marcas casando: vêm 20 e cortada — só da oficina, e da oficina com a base', async () => {
    expect(TETO_DE_SUGESTOES).toBe(20);
    const numeradas = (quantas: number): string[] =>
      Array.from({ length: quantas }, (_, i) => `Zeta Oficina ${String(i + 1).padStart(2, '0')}`);
    const semear = async (oficina: Oficina, marcas: string[]): Promise<void> => {
      for (const marca of marcas) await resolver(oficina, marca, 'x');
    };
    const pedido = { nivel: 'marca', termo: 'zeta' };

    // 25 da oficina: as 20 primeiras dela, e a base nem aparece.
    const cheia = await oficinaNova();
    await semear(cheia, numeradas(25));
    expect(await sugerir(cheia.mecanico, pedido)).toEqual({
      sugestoes: numeradas(20).map((nome) => ({ nome })),
      cortada: true,
    });

    // 13 da oficina e 12 da base: as 13, depois as 7 primeiras da base.
    const mista = await oficinaNova();
    await semear(mista, numeradas(13));
    expect(await sugerir(mista.mecanico, pedido)).toEqual({
      sugestoes: [...numeradas(13), ...ZETAS_DA_BASE.slice(0, 7)].map((nome) => ({ nome })),
      cortada: true,
    });

    // 8 da oficina e 12 da base: exatamente 20, e NÃO houve corte.
    const justa = await oficinaNova();
    await semear(justa, numeradas(8));
    expect(await sugerir(justa.mecanico, pedido)).toEqual({
      sugestoes: [...numeradas(8), ...ZETAS_DA_BASE].map((nome) => ({ nome })),
      cortada: false,
    });

    // 20 da oficina e 12 da base: as 20 dela, e houve corte — a 21ª é da base.
    const noTeto = await oficinaNova();
    await semear(noTeto, numeradas(20));
    expect(await sugerir(noTeto.mecanico, pedido)).toEqual({
      sugestoes: numeradas(20).map((nome) => ({ nome })),
      cortada: true,
    });
  });

  test('o corte é notícia da própria oficina também onde a base não tem nada a acrescentar: modelo e motorização', async () => {
    const oficina = await oficinaNova();
    const numerados = (quantos: number): string[] =>
      Array.from({ length: quantos }, (_, i) => `Série ${String(i + 1).padStart(2, '0')}`);
    // Marca que a base não tem: 21 modelos, todos da oficina.
    for (const modelo of numerados(21)) await resolver(oficina, 'Marca Própria', modelo);
    for (const motor of numerados(20)) await resolver(oficina, 'Marca Própria', 'Série 01', motor);
    const s = oficina.mecanico;
    const modelos = { nivel: 'modelo', marca: 'Marca Própria', termo: 'série' };
    expect(await sugerir(s, modelos)).toEqual({
      sugestoes: numerados(20).map((nome) => ({ nome })),
      cortada: true,
    });
    const motores = { nivel: 'motorizacao', marca: 'Marca Própria', modelo: 'Série 01' };
    // Vinte: cabem todas, e não houve corte.
    expect(await sugerir(s, motores)).toEqual({
      sugestoes: numerados(20).map((nome) => ({ nome })),
      cortada: false,
    });
    await resolver(oficina, 'Marca Própria', 'Série 01', 'Série 21');
    expect(await sugerir(s, motores)).toEqual({
      sugestoes: numerados(20).map((nome) => ({ nome })),
      cortada: true,
    });
  });

  test('termo ausente, vazio e só de separador: as primeiras 20 por nome normalizado, oficina antes da base (RN-10-013)', async () => {
    const oficina = await oficinaNova();
    // Sete da oficina — uma delas adotada da base — e as catorze que sobram na base: 21.
    const daOficina = ['Honda', 'Abarth', 'Toyota', 'Nissan', 'Mazda', 'Subaru', 'Zeta Base 03'];
    for (const marca of daOficina) await resolver(oficina, marca, 'x');
    const esperado = {
      sugestoes: [
        'Abarth',
        'Honda',
        'Mazda',
        'Nissan',
        'Subaru',
        'Toyota',
        'Zeta Base 03',
        ...MARCAS_DA_BASE.filter((nome) => nome !== 'Zeta Base 03'),
      ]
        .slice(0, 20)
        .map((nome) => ({ nome })),
      cortada: true,
    };
    expect(esperado.sugestoes.slice(7, 10)).toEqual(
      ['Daihatsu', 'Mitsuoka', 'Suzuki'].map((nome) => ({ nome })),
    );
    const s = oficina.mecanico;
    expect(await sugerir(s, { nivel: 'marca' })).toEqual(esperado);
    for (const termo of ['', '   ', '\u3000', '-', '・・', 'ー－', ' - ']) {
      expect(await sugerir(s, { nivel: 'marca', termo }), JSON.stringify(termo)).toEqual(esperado);
    }
  });

  test('termo com %, _ e de 10 000 caracteres: não derruba a rota nem lista tudo', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'Toyota', 'Corolla');
    const s = oficina.mecanico;
    for (const termo of [
      '%',
      '_',
      '%%',
      'T%',
      'T_YOTA',
      '%oyota',
      '\\',
      "'",
      '$1',
      'a'.repeat(10_000),
      '\uFDFA'.repeat(100),
    ]) {
      for (const consulta of <Consulta[]>[
        { nivel: 'marca', termo },
        { nivel: 'modelo', marca: 'Toyota', termo },
        { nivel: 'motorizacao', marca: 'Toyota', modelo: 'Corolla', termo },
      ]) {
        expect(await sugerir(s, consulta), termo.slice(0, 20)).toEqual({
          sugestoes: [],
          cortada: false,
        });
      }
    }
    // O curinga é TEXTO: marca com % no nome é achada pelo %, e só ela.
    await resolver(oficina, '100% Elétrico', 'x');
    expect(await sugeridos(s, { nivel: 'marca', termo: '%' })).toEqual(['100% Elétrico']);
    // Nome do nível de cima absurdo também não derruba: não nomeia nada, e a lista é vazia.
    for (const marca of ['%', '-', '・・', 'a'.repeat(10_000)]) {
      expect(await sugeridos(s, { nivel: 'modelo', marca })).toEqual([]);
      expect(await sugeridos(s, { nivel: 'motorizacao', marca, modelo: 'Corolla' })).toEqual([]);
      expect(await sugeridos(s, { nivel: 'motorizacao', marca: 'Toyota', modelo: marca })).toEqual(
        [],
      );
    }
  });

  test('acima do teto da exclusão a base não é consultada: a lista incompleta deixaria voltar o que a oficina tem', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'Zeta Oficina', 'x');
    const pedido = { nivel: 'marca', termo: 'zeta' };
    expect(await sugeridos(oficina.mecanico, pedido)).toHaveLength(13);
    // Mil e uma marcas arquivadas casando o termo, por fora: com a que já havia, 1002.
    await admin.query(
      `insert into oficina.marca (empresa_id, nome, nome_normalizado, arquivado)
       select $1, 'Zeta Arq ' || n, 'ZETAARQ' || n, true from generate_series(1, $2::int) n`,
      [oficina.id, TETO_DA_EXCLUSAO],
    );
    expect(await sugerir(oficina.mecanico, pedido)).toEqual({
      sugestoes: [{ nome: 'Zeta Oficina' }],
      cortada: false,
    });
    // No teto exato a base ainda vem.
    await admin.query(
      `update oficina.marca set nome_normalizado = 'FORA', nome = 'Fora'
        where empresa_id = $1 and nome_normalizado = 'ZETAARQ1'`,
      [oficina.id],
    );
    expect(await sugeridos(oficina.mecanico, pedido)).toHaveLength(13);
  });
});

// ---------------------------------------------------------------------------
// Arquivado não volta pela porta dos fundos (foco de revisão 5)
// ---------------------------------------------------------------------------

describe('Sugestão — arquivado (RN-10-012, RN-10-019, foco de revisão 5)', () => {
  test('Cenário: marca arquivada não volta pela base — nem como linha da oficina, nem como linha da base', async () => {
    const oficina = await oficinaNova();
    const { marcaId } = await resolver(oficina, 'mitsuoka', 'Viewt');
    expect(await sugeridos(oficina.dono, { nivel: 'marca', termo: 'mitsu' })).toEqual(['Mitsuoka']);
    await arquivar('marca', marcaId);
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      expect(await sugeridos(sessao, { nivel: 'marca', termo: 'mitsu' })).toEqual([]);
      expect(await sugeridos(sessao, { nivel: 'marca', termo: 'mitsuoka' })).toEqual([]);
      expect(await sugeridos(sessao, { nivel: 'marca' })).not.toContain('Mitsuoka');
    }
  });

  test('modelo adotado e arquivado não volta pela base; o outro modelo da base continua vindo', async () => {
    const oficina = await oficinaNova();
    const { modeloId } = await resolver(oficina, 'suzuki', 'jimny');
    await arquivar('modelo', modeloId);
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      expect(await sugeridos(sessao, { nivel: 'modelo', marca: 'suzuki' })).toEqual(['Every']);
      expect(await sugeridos(sessao, { nivel: 'modelo', marca: 'suzuki', termo: 'jim' })).toEqual(
        [],
      );
    }
  });

  test('modelo ativo de MARCA ARQUIVADA não é sugerido, nem os da base para ela, nem motorização', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'suzuki', 'Alto', '660');
    const s = oficina.dono;
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'suzuki' })).toEqual([
      'Alto',
      'Every',
      'Jimny',
    ]);
    await arquivar('marca', trio.marcaId);
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      for (const marca of ['suzuki', 'Suzuki', 'ＳＵＺＵＫＩ']) {
        expect(await sugeridos(sessao, { nivel: 'modelo', marca })).toEqual([]);
        expect(await sugeridos(sessao, { nivel: 'modelo', marca, termo: 'alto' })).toEqual([]);
        expect(await sugeridos(sessao, { nivel: 'modelo', marca, termo: 'jimny' })).toEqual([]);
        expect(await sugeridos(sessao, { nivel: 'motorizacao', marca, modelo: 'alto' })).toEqual(
          [],
        );
      }
    }
    // O modelo continua ativo no banco: foi a marca que o tirou da sugestão.
    expect((await catalogoDe(oficina)).modelo).toMatchObject([{ nome: 'Alto', arquivado: false }]);
    // Digitar o nome continua funcionando (RN-10-019), e nada é desarquivado.
    expect(await resolver(oficina, 'suzuki', 'alto', '660')).toEqual(trio);
    expect((await catalogoDe(oficina)).marca).toMatchObject([{ arquivado: true }]);
  });

  test('motorização de MODELO ARQUIVADO não é sugerida, e a arquivada também não', async () => {
    const oficina = await oficinaNova();
    const fit = await resolver(oficina, 'Honda', 'Fit', '1.5');
    const fit13 = await resolver(oficina, 'Honda', 'Fit', '1.3');
    const s = oficina.mecanico;
    const pedido = { nivel: 'motorizacao', marca: 'honda', modelo: 'fit' };
    await arquivar('motorizacao', fit13.motorizacaoId!);
    expect(await sugeridos(s, pedido)).toEqual(['1.5']);
    await arquivar('modelo', fit.modeloId);
    expect(await sugeridos(s, pedido)).toEqual([]);
    expect(await sugeridos(oficina.dono, pedido)).toEqual([]);
    expect(await resolver(oficina, 'honda', 'fit', '1,5')).toEqual(fit);
  });
});

// ---------------------------------------------------------------------------
// Isolamento entre oficinas (RN-10-011, RG-001, foco de revisão 4)
// ---------------------------------------------------------------------------

describe('O acréscimo de uma oficina nunca é visto por outra (RN-10-011 [INVIOLÁVEL])', () => {
  test('Cenário: o acréscimo de uma oficina não aparece para outra — e a resposta da B é byte a byte a mesma', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    // A B tem a marca, para o pedido dela chegar à consulta de modelo.
    await resolver(b, 'Daihatsu', 'Tanto');
    const pedidos: Consulta[] = [
      { nivel: 'modelo', marca: 'Daihatsu', termo: 'hijet' },
      { nivel: 'modelo', marca: 'Daihatsu' },
      { nivel: 'marca', termo: 'dai' },
      { nivel: 'marca' },
      { nivel: 'motorizacao', marca: 'Daihatsu', modelo: 'Hijet Jumbo' },
      { nivel: 'motorizacao', marca: 'Daihatsu', modelo: 'Tanto' },
      { nivel: 'marca', termo: 'exclusiva' },
    ];
    const respostas = async (): Promise<string[]> => {
      const textos: string[] = [];
      for (const pedido of pedidos) {
        for (const sessao of [b.dono, b.mecanico]) {
          const resposta = await pedir(sessao, pedido);
          expect(resposta.status).toBe(200);
          textos.push(resposta.text);
        }
      }
      return textos;
    };
    const antes = await respostas();
    await resolver(a, 'Daihatsu', 'Hijet Jumbo', '660 turbo');
    await resolver(a, 'Exclusiva da A', 'x');
    await resolver(a, 'Daihatsu', 'Tanto', '660 da A');
    expect(await respostas()).toEqual(antes);
    expect(antes[0]).toBe('{"sugestoes":[],"cortada":false}');
    // O controle: para a A, os mesmos pedidos trazem o que ela criou.
    expect(await sugeridos(a.mecanico, pedidos[0]!)).toEqual(['Hijet Jumbo']);
    expect(await sugeridos(a.mecanico, pedidos[6]!)).toEqual(['Exclusiva da A']);
    expect(await sugeridos(a.mecanico, pedidos[5]!)).toEqual(['660 da A']);
  });

  test('Cenário: as duas oficinas podem ter o mesmo nome sem se enxergarem', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    const daA = await resolver(a, 'Daihatsu', 'Hijet Jumbo', '660 turbo');
    // A B grava o mesmo trio, com outra grafia: cria as linhas DELA, com a grafia DELA.
    const daB = await resolver(b, 'daihatsu', 'HIJET JUMBO', '660 TURBO');
    expect(daB.marcaId).not.toBe(daA.marcaId);
    expect(daB.modeloId).not.toBe(daA.modeloId);
    expect(daB.motorizacaoId).not.toBe(daA.motorizacaoId);
    const catalogo = await catalogoDe(b);
    // "Daihatsu" é da base e vem com a grafia da base; o modelo e a motorização são como a B
    // digitou — se viessem como a A escreveu, a B teria lido a linha da A.
    expect(nomes(catalogo.marca)).toEqual(['Daihatsu']);
    expect(nomes(catalogo.modelo)).toEqual(['HIJET JUMBO']);
    expect(nomes(catalogo.motorizacao)).toEqual(['660 TURBO']);
    // As linhas da B foram criadas, e auditadas, como as de quem cria nome que não existe.
    expect(await auditoriaDe(b)).toHaveLength(3);
    // E as da A não mudaram.
    expect(nomes((await catalogoDe(a)).modelo)).toEqual(['Hijet Jumbo']);
  });

  test('foco de revisão 4 — a A adota e arquiva "Mitsuoka"; a B continua recebendo "Mitsuoka" da base', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    const pedido = { nivel: 'marca', termo: 'mitsu' };
    const antes = (await pedir(b.mecanico, pedido)).text;
    expect(antes).toBe('{"sugestoes":[{"nome":"Mitsuoka"}],"cortada":false}');
    const { marcaId } = await resolver(a, 'mitsuoka', 'Viewt');
    expect((await pedir(b.mecanico, pedido)).text).toBe(antes);
    await arquivar('marca', marcaId);
    expect(await sugeridos(a.mecanico, pedido)).toEqual([]);
    expect((await pedir(b.mecanico, pedido)).text).toBe(antes);
    // E a B adota a dela, ativa, sem saber da A.
    await resolver(b, 'MITSUOKA', 'Orochi');
    expect((await catalogoDe(b)).marca).toMatchObject([{ nome: 'Mitsuoka', arquivado: false }]);
    expect(await sugeridos(b.mecanico, pedido)).toEqual(['Mitsuoka']);
  });

  test('a sessão escolhe a oficina: a mesma consulta, com a sessão da outra, traz o catálogo da outra', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    await resolver(a, 'Só da A', 'x');
    await resolver(b, 'Só da B', 'x');
    const pedido = { nivel: 'marca', termo: 'só da' };
    expect(await sugeridos(a.dono, pedido)).toEqual(['Só da A']);
    expect(await sugeridos(b.dono, pedido)).toEqual(['Só da B']);
    // Não há parâmetro de oficina: tentar um é recusado, e não ignorado.
    const resposta = await pedir(b.dono, { ...pedido, empresa_id: a.id });
    expect(resposta.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// Papel, sessão e forma do pedido
// ---------------------------------------------------------------------------

describe('GET /marcas-e-modelos/sugestoes — papel, sessão e forma do pedido', () => {
  test('o mecânico recebe sugestão, e o dono a mesma (RN-10-016)', async () => {
    const oficina = await oficinaNova();
    await resolver(oficina, 'Toyota', 'Corolla');
    const pedido = { nivel: 'marca', termo: 'toy' };
    const doMecanico = await pedir(oficina.mecanico, pedido);
    const doDono = await pedir(oficina.dono, pedido);
    expect(doMecanico.status).toBe(200);
    expect(doMecanico.text).toBe('{"sugestoes":[{"nome":"Toyota"}],"cortada":false}');
    expect(doDono.text).toBe(doMecanico.text);
  });

  test('sem cookie é 401, e com sessão de usuário que não existe também', async () => {
    const semCookie = await pedir(null, { nivel: 'marca' });
    expect(semCookie.status).toBe(401);
    expect(semCookie.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
    const oficina = await oficinaNova();
    const fantasma = await pedir(sessaoDe(oficina.id, randomUUID()), { nivel: 'marca' });
    expect(fantasma.status).toBe(401);
  });

  test('pedido fora da forma é 400: nível, parâmetro desconhecido, o que o nível exige e o que ele não usa', async () => {
    const oficina = await oficinaNova();
    const s = oficina.mecanico;
    const recusados: Consulta[] = [
      {},
      { termo: 'a' },
      { nivel: '' },
      { nivel: 'ano' },
      { nivel: 'MARCA' },
      { nivel: 'marca', busca: 'a' },
      { nivel: 'marca', arquivados: 'incluir' },
      { nivel: 'marca', limite: '1000' },
      // O que o nível exige.
      { nivel: 'modelo' },
      { nivel: 'modelo', termo: 'a' },
      { nivel: 'motorizacao' },
      { nivel: 'motorizacao', marca: 'Honda' },
      { nivel: 'motorizacao', modelo: 'Fit' },
      // O que o nível não usa.
      { nivel: 'marca', marca: 'Honda' },
      { nivel: 'marca', modelo: 'Fit' },
      { nivel: 'modelo', marca: 'Honda', modelo: 'Fit' },
      // Caractere de controle não é termo nem nome.
      { nivel: 'marca', termo: 'a\u0000b' },
      { nivel: 'modelo', marca: 'Hon\u0007da' },
      { nivel: 'motorizacao', marca: 'Honda', modelo: 'F\u0000it' },
    ];
    for (const consulta of recusados) {
      const resposta = await pedir(s, consulta);
      expect(resposta.status, JSON.stringify(consulta)).toBe(400);
      expect(resposta.body, JSON.stringify(consulta)).toEqual(DADO_INVALIDO);
    }
    // Parâmetro repetido chega como lista, e lista não é termo.
    for (const trilha of [
      '?nivel=marca&termo=a&termo=b',
      '?nivel=marca&nivel=modelo',
      '?nivel=modelo&marca=a&marca=b',
      '?nivel=marca&termo[x]=a',
    ]) {
      const resposta = await request(aplicacao.getHttpServer())
        .get(`/marcas-e-modelos/sugestoes${trilha}`)
        .set('Cookie', s);
      expect(resposta.status, trilha).toBe(400);
    }
  });

  test('a rota só lê: nenhum pedido de sugestão cria linha nem audita', async () => {
    const oficina = await oficinaNova();
    for (const consulta of <Consulta[]>[
      { nivel: 'marca', termo: 'Nova Marca' },
      { nivel: 'modelo', marca: 'Nova Marca', termo: 'Novo Modelo' },
      { nivel: 'motorizacao', marca: 'Nova Marca', modelo: 'Novo Modelo', termo: '1.0' },
      { nivel: 'modelo', marca: 'suzuki', termo: 'jimny' },
    ]) {
      await sugerir(oficina.dono, consulta);
    }
    expect(await catalogoDe(oficina)).toEqual({ marca: [], modelo: [], motorizacao: [] });
    expect(await auditoriaDe(oficina)).toEqual([]);
  });

  test('não existe rota de apagar, de criar nem de "modelo não cadastrado" (RN-10-008, RN-10-019)', async () => {
    interface Camada {
      route?: { path: string; methods: Record<string, boolean> };
    }
    const express = aplicacao.getHttpAdapter().getInstance() as { _router: { stack: Camada[] } };
    const rotas = express._router.stack
      .filter((camada) => camada.route?.path.toLowerCase().startsWith('/marcas-e-modelos'))
      .flatMap((camada) =>
        Object.keys(camada.route!.methods).map((metodo) => `${metodo} ${camada.route!.path}`),
      );
    // Lista literal de propósito: rota nova neste controlador quebra este caso e pede o teste
    // de papel dela.
    expect(rotas.sort()).toEqual([
      'get /marcas-e-modelos',
      'get /marcas-e-modelos/modelos/:id',
      'get /marcas-e-modelos/sugestoes',
      'patch /marcas-e-modelos/:nivel/:id',
      'post /marcas-e-modelos/:nivel/:id/arquivar',
      'post /marcas-e-modelos/:nivel/:id/desarquivar',
    ]);
    // RN-10-019 [INVIOLÁVEL]: nenhum método de apagar, e nenhum caminho que soe como apagar.
    expect(rotas.filter((rota) => /^delete |apag|exclu|remov|delet/i.test(rota))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A tela do dono: listar, abrir modelo, renomear, arquivar (RN-10-017 a 019, Task 6)
// ---------------------------------------------------------------------------

type Verbo = 'get' | 'post' | 'patch' | 'delete';
type Corpo = Record<string, unknown>;

function chamar(verbo: Verbo, trilha: string, sessao: string, corpo?: unknown) {
  const pedido = request(aplicacao.getHttpServer())[verbo](trilha).set('Cookie', sessao);
  if (verbo !== 'get') void pedido.set(cabecalhoDaMarca(sessao, SEGREDO_DO_TOKEN));
  return corpo === undefined ? pedido : pedido.send(corpo as object);
}

/** O pedido do supertest só sai quando alguém o espera: isto o põe a caminho já. */
function disparar(pedido: ReturnType<typeof chamar>): Promise<request.Response> {
  const resposta = pedido.then((r) => r);
  resposta.catch(() => undefined);
  return resposta;
}

const ROTA: Record<Nivel, string> = {
  marca: 'marcas',
  modelo: 'modelos',
  motorizacao: 'motorizacoes',
};
const TRES_NIVEIS: readonly Nivel[] = ['marca', 'modelo', 'motorizacao'];
type Acao = 'arquivar' | 'desarquivar';

const renomear = (sessao: string, nivel: Nivel, id: string, nome: unknown) =>
  chamar('patch', `/marcas-e-modelos/${ROTA[nivel]}/${id}`, sessao, { nome });
const mudar = (sessao: string, nivel: Nivel, id: string, acao: Acao) =>
  chamar('post', `/marcas-e-modelos/${ROTA[nivel]}/${id}/${acao}`, sessao);

/** Renomeia pela rota do dono e exige o 200. */
async function renomeado(oficina: Oficina, nivel: Nivel, id: string, nome: string): Promise<Corpo> {
  const resposta = await renomear(oficina.dono, nivel, id, nome);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as Corpo;
}

/** Arquiva ou desarquiva pela rota do dono e exige o 200. */
async function mudado(oficina: Oficina, nivel: Nivel, id: string, acao: Acao): Promise<Corpo> {
  const resposta = await mudar(oficina.dono, nivel, id, acao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as Corpo;
}

interface ModeloNaLista {
  id: string;
  nome: string;
  arquivado: boolean;
  veiculos: number;
}
interface MarcaNaLista {
  id: string;
  nome: string;
  arquivado: boolean;
  modelos: ModeloNaLista[];
}
interface CorpoDaLista {
  marcas: MarcaNaLista[];
  cortada: boolean;
}
interface CorpoDoModelo extends ModeloNaLista {
  marca: { id: string; nome: string; arquivado: boolean };
  motorizacoes: { id: string; nome: string; arquivado: boolean }[];
}

const INCLUIR = '?arquivados=incluir';

async function listaDe(sessao: string, consulta = ''): Promise<CorpoDaLista> {
  const resposta = await chamar('get', `/marcas-e-modelos${consulta}`, sessao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as CorpoDaLista;
}

/** Marca e modelos como texto curto: "Toyota[Corolla:1, Probox(arq):0]". */
const resumo = (lista: CorpoDaLista): string[] =>
  lista.marcas.map(
    (marca) =>
      `${marca.nome}${marca.arquivado ? '(arq)' : ''}[${marca.modelos
        .map((m) => `${m.nome}${m.arquivado ? '(arq)' : ''}:${m.veiculos}`)
        .join(', ')}]`,
  );

const abrirModelo = (sessao: string, id: string, consulta = '') =>
  chamar('get', `/marcas-e-modelos/modelos/${id}${consulta}`, sessao);

async function modeloAberto(sessao: string, id: string, consulta = ''): Promise<CorpoDoModelo> {
  const resposta = await abrirModelo(sessao, id, consulta);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as CorpoDoModelo;
}

/** O corpo sem a correlação, que muda a cada pedido, como texto. */
const semCorrelacao = (corpo: unknown): string =>
  JSON.stringify({ ...(corpo as Corpo), correlacao: undefined });

const NAO_ENCONTRADO = { codigo: 'MMO_NAO_ENCONTRADO', correlacao: expect.any(String) };
const SEM_PERMISSAO = { codigo: 'SEG_SEM_PERMISSAO', correlacao: expect.any(String) };

async function clienteNovo(oficina: Oficina): Promise<string> {
  const resposta = await chamar('post', '/clientes', oficina.dono, { nome: 'Gustavo Silva' });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
  return (resposta.body as { id: string }).id;
}

interface FichaDoCarro {
  id: string;
  marca: string;
  modelo: string;
  motorizacao: string | null;
  arquivado: boolean;
}

let placas = 0;

/** Cadastra um veículo pela rota, como o balcão. Por omissão quem grava é o mecânico. */
async function carroNovo(
  oficina: Oficina,
  clienteId: string,
  trio: { marca: string; modelo: string; motorizacao?: string },
  sessao: string = oficina.mecanico,
): Promise<FichaDoCarro> {
  placas += 1;
  const resposta = await chamar('post', '/veiculos', sessao, {
    clienteId,
    placa: `品川 500 あ ${String(placas).padStart(4, '0')}`,
    ...trio,
  });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
  return resposta.body as FichaDoCarro;
}

async function fichaDoCarro(sessao: string, id: string): Promise<FichaDoCarro> {
  const resposta = await chamar('get', `/veiculos/${id}`, sessao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as FichaDoCarro;
}

/** A linha do catálogo com este nome exato, lida por fora da RLS. */
async function linhaDe(oficina: Oficina, nivel: Nivel, nome: string): Promise<Linha> {
  const achadas = (await catalogoDe(oficina))[nivel].filter((linha) => linha.nome === nome);
  expect(achadas, `${nivel} "${nome}"`).toHaveLength(1);
  return achadas[0]!;
}

/** Só as auditorias desta ação, na ordem em que foram gravadas. */
async function auditoriasDe(oficina: Oficina, acao: string): Promise<Record<string, unknown>[]> {
  const { rows } = await admin.query(
    `select autor_id, requisito, entidade, entidade_id, acao, antes, depois
       from plataforma.auditoria where empresa_id = $1 and acao = $2 order by id`,
    [oficina.id, acao],
  );
  return rows;
}

interface Parado {
  pid: number;
  consulta: string;
  bloqueadores: number[];
}

/** As sessões da API paradas numa trava, com a instrução em que pararam e quem as segura. */
async function paradosCom(): Promise<Parado[]> {
  const { rows } = await admin.query<Parado>(
    `select pid, query as consulta, pg_blocking_pids(pid) as bloqueadores
       from pg_stat_activity
      where datname = current_database() and usename = $1 and wait_event_type = 'Lock'
      order by pid`,
    [papelDaApi],
  );
  return rows;
}

/** O único parado cuja instrução casa o padrão. */
async function paradoEm(padrao: RegExp): Promise<Parado> {
  const achados = (await paradosCom()).filter((parado) => padrao.test(parado.consulta));
  expect(achados, String(padrao)).toHaveLength(1);
  return achados[0]!;
}

const NA_AUDITORIA = /insert into plataforma\.auditoria/;

/**
 * Segura a tabela de auditoria contra escrita enquanto o trabalho roda. Uma rota que grava e
 * audita fica PARADA na auditoria: já gravou, ainda não confirmou. É assim que o teste mantém um
 * renomear da rota do dono em curso, sem tocar no código dele. `travador` é o processo do
 * servidor que segura a trava.
 */
async function comAuditoriaTravada<T>(trabalho: (travador: number) => Promise<T>): Promise<T> {
  const conexao = await admin.connect();
  try {
    await conexao.query('begin');
    await conexao.query('lock table plataforma.auditoria in share row exclusive mode');
    const { rows } = await conexao.query<{ pid: number }>('select pg_backend_pid() as pid');
    return await trabalho(rows[0]!.pid);
  } finally {
    await conexao.query('rollback');
    conexao.release();
  }
}

async function processoDe(conexao: PoolClient): Promise<number> {
  const { rows } = await conexao.query<{ pid: number }>('select pg_backend_pid() as pid');
  return rows[0]!.pid;
}

/** Uma promessa que o teste cumpre quando quer. */
function adiada(): { promessa: Promise<void>; cumprir: () => void } {
  let cumprir: () => void = () => undefined;
  const promessa = new Promise<void>((resolver) => {
    cumprir = resolver;
  });
  return { promessa, cumprir };
}

/**
 * Uma oficina com o trio Suzuki / Jimny / 660 já gravado, e o que cada nível precisa para ser
 * atacado: o identificador do nível de cima e o trio que o balcão digitaria para disputar o nome.
 */
interface Alvo {
  readonly nivel: Nivel;
  readonly tabela: string;
  /** O nome em disputa, como o balcão o digita, e a forma dele. */
  readonly digitado: string;
  readonly forma: string;
  /** Como a linha criada pelo balcão fica gravada: com a grafia da base, onde a base tem. */
  readonly gravado: string;
  /** Insere, por esta conexão, uma linha com o nome em disputa. */
  ocupar(conexao: { query: Pool['query'] }, nome: string): Promise<string>;
  /** O balcão grava o trio que disputa o nome. */
  disputar(): Promise<TrioResolvido>;
  idDe(trio: TrioResolvido): string;
}

async function alvoEm(oficina: Oficina, nivel: Nivel): Promise<Alvo> {
  // Os níveis de cima do nível atacado já existem e estão confirmados.
  const base =
    nivel === 'marca'
      ? null
      : await resolver(oficina, 'Suzuki', nivel === 'modelo' ? 'Every' : 'Jimny');
  const forma = (nome: string): string =>
    nivel === 'motorizacao' ? normalizarMotorizacao(nome) : normalizarTexto(nome);
  if (nivel === 'marca') {
    return {
      nivel,
      tabela: 'oficina.marca',
      digitado: 'suzuki',
      forma: 'SUZUKI',
      gravado: 'Suzuki',
      ocupar: async (conexao, nome) =>
        (
          await conexao.query<{ id: string }>(
            `insert into oficina.marca (empresa_id, nome, nome_normalizado)
             values ($1, $2, $3) returning id`,
            [oficina.id, nome, forma(nome)],
          )
        ).rows[0]!.id,
      disputar: () => resolver(oficina, 'suzuki', 'jimny'),
      idDe: (trio) => trio.marcaId,
    };
  }
  if (nivel === 'modelo') {
    return {
      nivel,
      tabela: 'oficina.modelo',
      digitado: 'jimny',
      forma: 'JIMNY',
      gravado: 'Jimny',
      ocupar: async (conexao, nome) =>
        (
          await conexao.query<{ id: string }>(
            `insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado)
             values ($1, $2, $3, $4) returning id`,
            [oficina.id, base!.marcaId, nome, forma(nome)],
          )
        ).rows[0]!.id,
      disputar: () => resolver(oficina, 'suzuki', 'jimny'),
      idDe: (trio) => trio.modeloId,
    };
  }
  return {
    nivel,
    tabela: 'oficina.motorizacao',
    digitado: '660 turbo',
    forma: '660TURBO',
    // A base não tem motorização: nasce como foi digitada.
    gravado: '660 turbo',
    ocupar: async (conexao, nome) =>
      (
        await conexao.query<{ id: string }>(
          `insert into oficina.motorizacao (empresa_id, modelo_id, nome, nome_normalizado)
           values ($1, $2, $3, $4) returning id`,
          [oficina.id, base!.modeloId, nome, forma(nome)],
        )
      ).rows[0]!.id,
    disputar: () => resolver(oficina, 'suzuki', 'jimny', '660 turbo'),
    idDe: (trio) => trio.motorizacaoId!,
  };
}

describe('A tela do dono — só o dono muda (RN-10-017 [INVIOLÁVEL], ADR-0020)', () => {
  test('Cenário: mecânico não renomeia modelo', async () => {
    const oficina = await oficinaNova();
    const { modeloId } = await resolver(oficina, 'Toyota', 'Corola');
    const antes = await catalogoDe(oficina);
    const resposta = await renomear(oficina.mecanico, 'modelo', modeloId, 'Corolla');
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual(SEM_PERMISSAO);
    expect(await catalogoDe(oficina)).toEqual(antes);
    // O controle: o mesmo pedido, do dono, renomeia.
    expect(await renomeado(oficina, 'modelo', modeloId, 'Corolla')).toEqual({
      id: modeloId,
      nome: 'Corolla',
      arquivado: false,
      avisos: [],
    });
  });

  test('o mecânico é recusado com 403 em cada uma das nove combinações de nível e ação, e nada muda', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Toyota', 'Corolla', '1.5');
    const ids: Record<Nivel, string> = {
      marca: trio.marcaId,
      modelo: trio.modeloId,
      motorizacao: trio.motorizacaoId!,
    };
    const antes = JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)]);
    let pedidos = 0;
    for (const nivel of TRES_NIVEIS) {
      for (const pedido of [
        () => renomear(oficina.mecanico, nivel, ids[nivel], 'Outro Nome'),
        () => mudar(oficina.mecanico, nivel, ids[nivel], 'arquivar'),
        () => mudar(oficina.mecanico, nivel, ids[nivel], 'desarquivar'),
      ]) {
        const resposta = await pedido();
        expect(resposta.status, `${nivel} ${pedidos}`).toBe(403);
        expect(resposta.body, `${nivel} ${pedidos}`).toEqual(SEM_PERMISSAO);
        pedidos += 1;
      }
    }
    expect(pedidos).toBe(9);
    expect(JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)])).toBe(antes);
    // A recusa vem antes de qualquer leitura: linha que não existe e nível que não existe dão o
    // mesmo 403, e o mecânico não aprende nada por ela.
    for (const trilha of [
      `/marcas-e-modelos/modelos/${randomUUID()}`,
      `/marcas-e-modelos/nada/${ids.modelo}`,
    ]) {
      const resposta = await chamar('patch', trilha, oficina.mecanico, { nome: 'x' });
      expect(resposta.status, trilha).toBe(403);
      expect(resposta.body, trilha).toEqual(SEM_PERMISSAO);
    }
    // O controle: as nove, do dono, respondem 200.
    for (const nivel of TRES_NIVEIS) {
      await renomeado(oficina, nivel, ids[nivel], `Novo ${nivel}`);
      await mudado(oficina, nivel, ids[nivel], 'arquivar');
      await mudado(oficina, nivel, ids[nivel], 'desarquivar');
    }
  });

  test('sem cookie é 401 nas cinco rotas, e o dono sem a marca da sessão não grava (ADR-0026)', async () => {
    const oficina = await oficinaNova();
    const { modeloId } = await resolver(oficina, 'Toyota', 'Corolla');
    const servidor = request(aplicacao.getHttpServer());
    const trilha = `/marcas-e-modelos/modelos/${modeloId}`;
    for (const pedido of [
      servidor.get('/marcas-e-modelos'),
      servidor.get(trilha),
      servidor.patch(trilha).send({ nome: 'x' }),
      servidor.post(`${trilha}/arquivar`),
      servidor.post(`${trilha}/desarquivar`),
    ]) {
      expect((await pedido).status).toBe(401);
    }
    const semMarca = await servidor.patch(trilha).set('Cookie', oficina.dono).send({ nome: 'x' });
    expect(semMarca.status).toBe(401);
    expect(nomes((await catalogoDe(oficina)).modelo)).toEqual(['Corolla']);
  });

  test('Cenário: não existe apagar modelo — DELETE responde 404, do dono e do mecânico, e a linha fica', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Toyota', 'Corolla', '1.5');
    const antes = await catalogoDe(oficina);
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      for (const trilha of [
        `/marcas-e-modelos/marcas/${trio.marcaId}`,
        `/marcas-e-modelos/modelos/${trio.modeloId}`,
        `/marcas-e-modelos/motorizacoes/${trio.motorizacaoId}`,
      ]) {
        const resposta = await chamar('delete', trilha, sessao);
        expect(resposta.status, trilha).toBe(404);
        expect(resposta.body, trilha).toEqual({
          codigo: 'API_NAO_ENCONTRADO',
          correlacao: expect.any(String),
        });
      }
    }
    expect(await catalogoDe(oficina)).toEqual(antes);
    // O papel com que a API conecta também não tem o privilégio de apagar, em nenhuma das três.
    const pool = aplicacao.get<Pool>(POOL_BANCO);
    const { rows } = await pool.query(
      `select t as tabela, has_table_privilege(current_user, t, 'DELETE') as apaga,
              has_table_privilege(current_user, t, 'UPDATE') as altera
         from unnest(array['oficina.marca', 'oficina.modelo', 'oficina.motorizacao']) as t`,
    );
    expect(rows).toEqual([
      { tabela: 'oficina.marca', apaga: false, altera: true },
      { tabela: 'oficina.modelo', apaga: false, altera: true },
      { tabela: 'oficina.motorizacao', apaga: false, altera: true },
    ]);
  });
});

describe('A tela do dono — renomear (RN-10-018, RN-10-005 [INVIOLÁVEL])', () => {
  test('Cenário: renomear para nome que já existe é recusado — "Corola" para "COROLLA"', async () => {
    const oficina = await oficinaNova();
    const corola = (await resolver(oficina, 'Toyota', 'Corola')).modeloId;
    await resolver(oficina, 'Toyota', 'Corolla');
    const antes = JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)]);
    const resposta = await renomear(oficina.dono, 'modelo', corola, 'COROLLA');
    expect(resposta.status).toBe(409);
    expect(resposta.body).toEqual({
      codigo: 'MMO_NOME_REPETIDO',
      campo: 'nome',
      detalhes: { nivel: 'modelo' },
      correlacao: expect.any(String),
    });
    expect(JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)])).toBe(antes);
  });

  test('o nível da recusa é o da linha: marca, modelo e motorização — e a vírgula da motorização conta como ponto', async () => {
    const oficina = await oficinaNova();
    const a = await resolver(oficina, 'Toyota', 'Corolla', '1.5');
    const b = await resolver(oficina, 'Honda', 'Fit', '1.3');
    const outroModelo = (await resolver(oficina, 'Toyota', 'Probox')).modeloId;
    const outraMotorizacao = (await resolver(oficina, 'Toyota', 'Corolla', '1.8')).motorizacaoId!;
    for (const [nivel, id, nome] of [
      ['marca', b.marcaId, 'ＴＯＹＯＴＡ'],
      ['modelo', outroModelo, 'co-rolla'],
      ['motorizacao', outraMotorizacao, '1,5'],
    ] as const) {
      const resposta = await renomear(oficina.dono, nivel, id, nome);
      expect(resposta.status, nivel).toBe(409);
      expect(resposta.body, nivel).toMatchObject({
        codigo: 'MMO_NOME_REPETIDO',
        campo: 'nome',
        detalhes: { nivel },
      });
    }
    expect(a.motorizacaoId).not.toBe(outraMotorizacao);
  });

  test('renomear só a grafia é aceito: "toyota" vira "Toyota" na mesma linha, e todo veículo dela mostra o nome novo', async () => {
    const oficina = await oficinaNova();
    const cliente = await clienteNovo(oficina);
    const um = await carroNovo(oficina, cliente, { marca: 'toyota', modelo: 'corola' });
    const dois = await carroNovo(oficina, cliente, { marca: 'TOYOTA', modelo: 'Corola' });
    expect([um.marca, dois.marca, um.modelo, dois.modelo]).toEqual([
      'toyota',
      'toyota',
      'corola',
      'corola',
    ]);
    const marca = await linhaDe(oficina, 'marca', 'toyota');
    const modelo = await linhaDe(oficina, 'modelo', 'corola');

    expect(await renomeado(oficina, 'marca', marca.id, 'Toyota')).toEqual({
      id: marca.id,
      nome: 'Toyota',
      arquivado: false,
      avisos: [],
    });
    // A forma muda aqui: "corola" para "Corolla".
    await renomeado(oficina, 'modelo', modelo.id, 'Corolla');

    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca).toEqual([{ ...marca, nome: 'Toyota' }]);
    expect(catalogo.modelo).toEqual([{ ...modelo, nome: 'Corolla', forma: 'COROLLA' }]);
    for (const carro of [um, dois]) {
      for (const sessao of [oficina.dono, oficina.mecanico]) {
        expect(await fichaDoCarro(sessao, carro.id)).toMatchObject({
          marca: 'Toyota',
          modelo: 'Corolla',
        });
      }
    }
    expect(resumo(await listaDe(oficina.mecanico))).toEqual(['Toyota[Corolla:2]']);
  });

  test('a auditoria de renomear diz { campos: ["nome"] }, com o requisito e o autor, e não traz nome nenhum (RN-10-035)', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Zanzibar', 'Quimera', 'Xilofone');
    await renomeado(oficina, 'marca', trio.marcaId, 'Zimbro');
    await renomeado(oficina, 'modelo', trio.modeloId, 'Quasar');
    await renomeado(oficina, 'motorizacao', trio.motorizacaoId!, 'Xerox');
    expect(await auditoriasDe(oficina, 'EDITAR')).toEqual(
      [
        ['oficina.marca', trio.marcaId],
        ['oficina.modelo', trio.modeloId],
        ['oficina.motorizacao', trio.motorizacaoId],
      ].map(([entidade, id]) => ({
        autor_id: oficina.donoId,
        requisito: 'RN-10-017',
        entidade,
        entidade_id: id,
        acao: 'EDITAR',
        antes: null,
        depois: { campos: ['nome'] },
      })),
    );
    // A linha inteira da auditoria, de todas as ações: nem o nome antigo nem o novo.
    const { rows } = await admin.query<{ tudo: string }>(
      `select string_agg(a::text, ' ') as tudo from plataforma.auditoria a where empresa_id = $1`,
      [oficina.id],
    );
    expect(rows[0]!.tudo).not.toMatch(/zanzibar|quimera|xilofone|zimbro|quasar|xerox/i);
  });

  test('renomear para o nome que a linha já tem responde 200 e não grava nem audita', async () => {
    const oficina = await oficinaNova();
    const { marcaId } = await resolver(oficina, 'Toyota', 'Corolla');
    const antes = await admin.query(`select alterado_em from oficina.marca where id = $1`, [
      marcaId,
    ]);
    expect(await renomeado(oficina, 'marca', marcaId, '  Toyota　')).toEqual({
      id: marcaId,
      nome: 'Toyota',
      arquivado: false,
      avisos: [],
    });
    const depois = await admin.query(`select alterado_em from oficina.marca where id = $1`, [
      marcaId,
    ]);
    expect(depois.rows).toEqual(antes.rows);
    expect(await auditoriasDe(oficina, 'EDITAR')).toEqual([]);
  });

  test('renomear para o nome de uma linha ARQUIVADA do mesmo nível é 409 MMO_NOME_DE_ARQUIVADO, com a dona do nome em detalhes — nos três níveis; desarquivada, volta a ser MMO_NOME_REPETIDO (ADR-0028)', async () => {
    const oficina = await oficinaNova();
    const velho = await resolver(oficina, 'Toyota', 'Probox', '1.5');
    const novo = await resolver(oficina, 'Tojota', 'Pro', '1.3');
    // A motorização que disputa o nome mora no mesmo modelo da arquivada.
    const irma = (await resolver(oficina, 'Toyota', 'Probox', '1.8')).motorizacaoId!;
    const irmao = (await resolver(oficina, 'Toyota', 'Pro-bos')).modeloId;
    // De baixo para cima, e a disputa de cima para baixo: quando a motorização e o modelo são
    // disputados, os níveis de cima deles já estão arquivados — e isso não muda a recusa.
    await mudado(oficina, 'motorizacao', velho.motorizacaoId!, 'arquivar');
    await mudado(oficina, 'modelo', velho.modeloId, 'arquivar');
    await mudado(oficina, 'marca', velho.marcaId, 'arquivar');
    const casos = [
      ['marca', novo.marcaId, 'toyota', velho.marcaId],
      ['modelo', irmao, 'probox', velho.modeloId],
      ['motorizacao', irma, '1,5', velho.motorizacaoId!],
    ] as const;
    const antes = JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)]);
    for (const [nivel, id, nome, dona] of casos) {
      const resposta = await renomear(oficina.dono, nivel, id, nome);
      expect(resposta.status, nivel).toBe(409);
      // O identificador da dona do nome é para a tela levar até ela; é da própria oficina.
      expect(resposta.body, nivel).toEqual({
        codigo: 'MMO_NOME_DE_ARQUIVADO',
        campo: 'nome',
        detalhes: { nivel, linha: dona },
        correlacao: expect.any(String),
      });
    }
    // Nada foi gravado nem auditado, e o arquivado continua arquivado, com o nome dele.
    expect(JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)])).toBe(antes);
    expect((await catalogoDe(oficina)).marca.filter((m) => m.arquivado)).toMatchObject([
      { id: velho.marcaId, nome: 'Toyota' },
    ]);
    // O caminho que o código abre: o dono desarquiva a dona do nome pelo identificador recebido.
    // Aí o nome está ocupado por linha à vista, e a recusa volta a ser a de nome repetido.
    for (const [nivel, id, nome, dona] of casos) {
      await mudado(oficina, nivel, dona, 'desarquivar');
      const resposta = await renomear(oficina.dono, nivel, id, nome);
      expect(resposta.status, nivel).toBe(409);
      expect(resposta.body, nivel).toEqual({
        codigo: 'MMO_NOME_REPETIDO',
        campo: 'nome',
        detalhes: { nivel },
        correlacao: expect.any(String),
      });
    }
  });

  test('nome ocupado por linha arquivada de OUTRA marca, ou de OUTRA oficina, não é recusa nenhuma: a dona procurada é a do mesmo nível de cima (RG-001)', async () => {
    const a = await oficinaNova();
    const b = await oficinaNova();
    const naToyota = (await resolver(a, 'Toyota', 'Probox')).modeloId;
    const naHonda = (await resolver(a, 'Honda', 'Fit')).modeloId;
    await mudado(a, 'modelo', naToyota, 'arquivar');
    const daB = await resolver(b, 'Lancia', 'Delta');
    await mudado(b, 'marca', daB.marcaId, 'arquivar');
    const retratoDaB = JSON.stringify(await catalogoDe(b));
    expect((await renomear(a.dono, 'modelo', naHonda, 'probox')).status).toBe(200);
    const marcaDaA = (await linhaDe(a, 'marca', 'Honda')).id;
    const resposta = await renomear(a.dono, 'marca', marcaDaA, 'lancia');
    expect(resposta.status).toBe(200);
    expect(JSON.stringify(resposta.body)).not.toContain(daB.marcaId);
    expect(JSON.stringify(await catalogoDe(b))).toBe(retratoDaB);
  });

  test('o mesmo nome em OUTRA marca é aceito; nome que só existe em OUTRA OFICINA é aceito, e a resposta é a de um nome inédito', async () => {
    const a = await oficinaNova();
    const b = await oficinaNova();
    const fit = (await resolver(a, 'Honda', 'Fit')).modeloId;
    await resolver(a, 'Toyota', 'Vitz');
    // "Vitz" existe na Toyota; na Honda não.
    expect(await renomeado(a, 'modelo', fit, 'Vitz')).toEqual({
      id: fit,
      nome: 'Vitz',
      arquivado: false,
      avisos: [],
    });

    // A B tem a marca "Lancia" e o modelo "Ypsilon" na Honda dela; a A não tem nenhum dos dois.
    await resolver(b, 'Lancia', 'Delta');
    await resolver(b, 'Honda', 'Ypsilon');
    const daB = JSON.stringify(await catalogoDe(b));
    const marcaDaA = (await linhaDe(a, 'marca', 'Toyota')).id;
    const forma = (corpo: Corpo, nome: string): string =>
      JSON.stringify(corpo).replaceAll(nome, 'NOME');
    // O nome que existe na B e um nome que não existe em lugar nenhum: a mesma resposta.
    const ocupadoNaB = await renomear(a.dono, 'marca', marcaDaA, 'Lancia');
    expect(ocupadoNaB.status).toBe(200);
    const inedito = await renomear(a.dono, 'marca', marcaDaA, 'Inédita');
    expect(inedito.status).toBe(200);
    expect(forma(ocupadoNaB.body as Corpo, 'Lancia')).toBe(forma(inedito.body as Corpo, 'Inédita'));
    const modeloOcupadoNaB = await renomear(a.dono, 'modelo', fit, 'Ypsilon');
    expect(modeloOcupadoNaB.status).toBe(200);
    // RG-001: a B não foi tocada.
    expect(JSON.stringify(await catalogoDe(b))).toBe(daB);
  });

  test('nome ausente, vazio ou só de espaço é MMO_NOME_OBRIGATORIO; só separador é MMO_NOME_SO_SEPARADOR; o campo é "nome" (RN-10-007)', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Toyota', 'Corolla', '1.5');
    const ids: Record<Nivel, string> = {
      marca: trio.marcaId,
      modelo: trio.modeloId,
      motorizacao: trio.motorizacaoId!,
    };
    const antes = await catalogoDe(oficina);
    for (const nivel of TRES_NIVEIS) {
      const trilha = `/marcas-e-modelos/${ROTA[nivel]}/${ids[nivel]}`;
      for (const corpo of [{}, { nome: null }, { nome: '' }, { nome: ' 　 ' }]) {
        const resposta = await chamar('patch', trilha, oficina.dono, corpo);
        expect(resposta.status, `${nivel} ${JSON.stringify(corpo)}`).toBe(422);
        expect(resposta.body, nivel).toEqual({
          codigo: 'MMO_NOME_OBRIGATORIO',
          campo: 'nome',
          correlacao: expect.any(String),
        });
      }
      for (const nome of ['-', '・・', ' - ']) {
        const resposta = await renomear(oficina.dono, nivel, ids[nivel], nome);
        expect(resposta.status, `${nivel} ${nome}`).toBe(422);
        expect(resposta.body, nivel).toEqual({
          codigo: 'MMO_NOME_SO_SEPARADOR',
          campo: 'nome',
          correlacao: expect.any(String),
        });
      }
      // No teto passa; um a mais, controle e corpo fora da forma são 400.
      const teto = LIMITES_DE_NOME[nivel];
      for (const corpo of [
        { nome: 'x'.repeat(teto + 1) },
        { nome: 'a\u0000b' },
        { nome: 7 },
        { nome: 'Certo', arquivado: true },
        { nome: 'Certo', nomeNormalizado: 'OUTRO' },
        { nome: 'Certo', empresaId: randomUUID() },
      ]) {
        const resposta = await chamar('patch', trilha, oficina.dono, corpo);
        expect(resposta.status, `${nivel} ${JSON.stringify(corpo).slice(0, 40)}`).toBe(400);
        expect(resposta.body, nivel).toEqual(DADO_INVALIDO);
      }
      expect(await catalogoDe(oficina), nivel).toEqual(antes);
      expect((await renomeado(oficina, nivel, ids[nivel], 'y'.repeat(teto))).nome).toBe(
        'y'.repeat(teto),
      );
      await renomeado(oficina, nivel, ids[nivel], antes[nivel][0]!.nome);
    }
  });

  test('linha de outra oficina, linha que não existe, identificador torto e nível que não existe dão o MESMO 404 — nas três ações, e a outra oficina não muda (RG-001)', async () => {
    const a = await oficinaNova();
    const b = await oficinaNova();
    const daB = await resolver(b, 'Toyota', 'Corolla', '1.5');
    const idsDaB: Record<Nivel, string> = {
      marca: daB.marcaId,
      modelo: daB.modeloId,
      motorizacao: daB.motorizacaoId!,
    };
    await resolver(a, 'Honda', 'Fit', '1.3');
    const antes = JSON.stringify([await catalogoDe(a), await catalogoDe(b), await auditoriaDe(b)]);
    const corpos = new Set<string>();
    let pedidos = 0;
    for (const nivel of TRES_NIVEIS) {
      for (const id of [idsDaB[nivel], randomUUID(), 'nao-e-uuid']) {
        for (const resposta of [
          await renomear(a.dono, nivel, id, 'Tomada'),
          await mudar(a.dono, nivel, id, 'arquivar'),
          await mudar(a.dono, nivel, id, 'desarquivar'),
        ]) {
          expect(resposta.status, `${nivel} ${id}`).toBe(404);
          expect(resposta.body, `${nivel} ${id}`).toEqual(NAO_ENCONTRADO);
          corpos.add(semCorrelacao(resposta.body));
          pedidos += 1;
        }
      }
    }
    // Nível que não existe, com identificador de linha que existe NA PRÓPRIA oficina.
    const daA = (await catalogoDe(a)).modelo[0]!.id;
    for (const resposta of [
      await chamar('patch', `/marcas-e-modelos/veiculos/${daA}`, a.dono, { nome: 'x' }),
      await chamar('post', `/marcas-e-modelos/modelo/${daA}/arquivar`, a.dono),
      await chamar('post', `/marcas-e-modelos/__proto__/${daA}/desarquivar`, a.dono),
    ]) {
      expect(resposta.status).toBe(404);
      corpos.add(semCorrelacao(resposta.body));
      pedidos += 1;
    }
    expect(pedidos).toBe(30);
    expect([...corpos]).toEqual(['{"codigo":"MMO_NAO_ENCONTRADO"}']);
    expect(JSON.stringify([await catalogoDe(a), await catalogoDe(b), await auditoriaDe(b)])).toBe(
      antes,
    );
  });
});

describe('A tela do dono — renomear em gravação concorrente (RN-10-005 [INVIOLÁVEL])', () => {
  test.each(TRES_NIVEIS)(
    'dois renomeares de duas linhas para o MESMO nome novo, ao mesmo tempo: um 200 e um 409 — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const alvo = await alvoEm(oficina, nivel);
      const um = await alvo.ocupar(admin, 'Primeira Linha');
      const dois = await alvo.ocupar(admin, 'Segunda Linha');
      // A tabela fica travada contra escrita e livre para leitura: os dois pedidos passam pela
      // guarda, travam cada um a sua linha, e param JUNTOS na gravação do nome. Quem conferisse
      // "esse nome existe?" antes de gravar já teria conferido, e visto que não.
      const respostas = await aoMesmoTempo(alvo.tabela, [
        () => disparar(renomear(oficina.dono, nivel, um, 'Nome Disputado')),
        () => disparar(renomear(oficina.dono, nivel, dois, 'nome disputado')),
      ]);
      expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
      const recusada = respostas.find((r) => r.status === 409)!;
      expect(recusada.body).toEqual({
        codigo: 'MMO_NOME_REPETIDO',
        campo: 'nome',
        detalhes: { nivel },
        correlacao: expect.any(String),
      });
      const aceita = respostas.find((r) => r.status === 200)!.body as Corpo;
      // Uma linha só com a forma, e é a de quem recebeu 200, com a grafia que ele mandou.
      const comAForma = (await catalogoDe(oficina))[nivel].filter(
        (linha) => linha.forma === 'NOMEDISPUTADO',
      );
      expect(comAForma.map(({ id, nome }) => ({ id, nome }))).toEqual([
        { id: aceita.id, nome: aceita.nome },
      ]);
      // Uma auditoria: a recusada foi desfeita inteira.
      expect(await auditoriasDe(oficina, 'EDITAR')).toHaveLength(1);
    },
  );

  test.each(TRES_NIVEIS)(
    'renomear EM CURSO ocupando o nome: o balcão que grava o mesmo nome espera por ele e usa a linha renomeada — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const alvo = await alvoEm(oficina, nivel);
      const errada = await alvo.ocupar(admin, 'Nome Errado');
      let terminou = false;
      const { resposta, trio } = await comAuditoriaTravada(async () => {
        // O dono corrige o nome, pela rota. O pedido grava e fica parado na auditoria: o nome
        // novo está no índice e NÃO está confirmado.
        const resposta = disparar(renomear(oficina.dono, nivel, errada, alvo.digitado));
        await esperarParados(1);
        const renomeando = await paradoEm(NA_AUDITORIA);
        // O balcão digita o mesmo nome. Não enxerga a linha renomeada, lê "não existe" e grava.
        const trio = alvo.disputar().finally(() => (terminou = true));
        trio.catch(() => undefined);
        await esperarParados(2);
        const gravando = await paradoEm(new RegExp(`insert into ${alvo.tabela} `));
        // Está parado na gravação do nome, e quem o segura é o renomear.
        expect(gravando.bloqueadores).toEqual([renomeando.pid]);
        expect(terminou).toBe(false);
        return { resposta, trio };
      });
      expect((await resposta).status).toBe(200);
      expect(alvo.idDe(await trio)).toBe(errada);
      // Uma linha só com o nome, a renomeada, com a grafia que o DONO mandou.
      const comAForma = (await catalogoDe(oficina))[nivel].filter((l) => l.forma === alvo.forma);
      expect(comAForma).toMatchObject([{ id: errada, nome: alvo.digitado }]);
    },
  );

  test('o controle: o renomear em curso é DESFEITO, e o balcão que esperava cria a linha ele mesmo', async () => {
    const oficina = await oficinaNova();
    const alvo = await alvoEm(oficina, 'modelo');
    const errada = await alvo.ocupar(admin, 'Nome Errado');
    const trio = await comTransacaoAberta(oficina, async (dono) => {
      // O mesmo `update` do renomear, numa transação que o teste segura e desfaz.
      await dono.query(`update oficina.modelo set nome = $2, nome_normalizado = $3 where id = $1`, [
        errada,
        alvo.digitado,
        alvo.forma,
      ]);
      const disputa = alvo.disputar();
      disputa.catch(() => undefined);
      await esperarParados(1);
      expect((await paradoEm(/insert into oficina\.modelo /)).bloqueadores).toEqual([
        await processoDe(dono),
      ]);
      await dono.query('rollback');
      return disputa;
    });
    expect(trio.modeloId).not.toBe(errada);
    expect(nomes((await catalogoDe(oficina)).modelo).sort()).toEqual([
      'Every',
      'Jimny',
      'Nome Errado',
    ]);
  });

  /**
   * Renomear que MUDA A FORMA muda uma coluna de índice único, e o PostgreSQL o trata como
   * mudança de chave: ele e quem pendura linha naquela (a conferência de chave estrangeira) se
   * esperam. O balcão que já tinha lido a linha pelo nome antigo grava nela, e ela sai renomeada.
   */
  test.each(TRES_NIVEIS)(
    'renomear EM CURSO liberando o nome: o balcão que já achou a linha espera o renomear e fica ligado a ela, com o nome novo — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const cliente = await clienteNovo(oficina);
      const inicial = await resolver(oficina, 'Suzuki', 'Jimny', '660');
      const ids: Record<Nivel, string> = {
        marca: inicial.marcaId,
        modelo: inicial.modeloId,
        motorizacao: inicial.motorizacaoId!,
      };
      // O que o balcão grava pendurado na linha que está sendo renomeada: um modelo novo na
      // marca, uma motorização nova no modelo, um veículo na motorização.
      const filho = {
        marca: { marca: 'suzuki', modelo: 'Every' },
        modelo: { marca: 'suzuki', modelo: 'jimny', motorizacao: '1.3' },
        motorizacao: { marca: 'suzuki', modelo: 'jimny', motorizacao: '660' },
      }[nivel];
      const paraEm = {
        marca: /insert into oficina\.modelo /,
        modelo: /insert into oficina\.motorizacao /,
        motorizacao: /insert into oficina\.veiculo/,
      }[nivel];
      const { resposta, carro } = await comAuditoriaTravada(async () => {
        const resposta = disparar(renomear(oficina.dono, nivel, ids[nivel], 'Nome Novo'));
        await esperarParados(1);
        const renomeando = await paradoEm(NA_AUDITORIA);
        const carro = disparar(
          chamar('post', '/veiculos', oficina.mecanico, {
            clienteId: cliente,
            placa: `品川 300 さ ${nivel}`,
            ...filho,
          }),
        );
        await esperarParados(2);
        expect((await paradoEm(paraEm)).bloqueadores).toEqual([renomeando.pid]);
        return { resposta, carro };
      });
      expect((await resposta).status).toBe(200);
      const gravado = await carro;
      expect(gravado.status, JSON.stringify(gravado.body)).toBe(201);
      // O veículo ficou na linha renomeada, e mostra o nome novo.
      const campo = { marca: 'marca', modelo: 'modelo', motorizacao: 'motorizacao' }[nivel];
      expect((gravado.body as Corpo)[campo]).toBe('Nome Novo');
      const catalogo = await catalogoDe(oficina);
      expect(catalogo[nivel].map((l) => [l.id, l.nome])).toEqual([[ids[nivel], 'Nome Novo']]);
    },
  );

  test('renomear só a grafia NÃO é mudança de chave: o balcão pendura modelo na marca sem esperar por ele', async () => {
    const oficina = await oficinaNova();
    const { marcaId } = await resolver(oficina, 'suzuki do Zé', 'Jimny');
    const { resposta, trio } = await comAuditoriaTravada(async (travador) => {
      const resposta = disparar(renomear(oficina.dono, 'marca', marcaId, 'Suzuki do Zé'));
      await esperarParados(1);
      const renomeando = await paradoEm(NA_AUDITORIA);
      const trio = resolver(oficina, 'SUZUKI DO ZÉ', 'Every');
      trio.catch(() => undefined);
      await esperarParados(2);
      // Os dois estão parados na AUDITORIA, seguros pelo teste: o balcão já gravou o modelo, e
      // o renomear não aparece entre quem o segura.
      const parados = await paradosCom();
      expect(parados.map((p) => NA_AUDITORIA.test(p.consulta))).toEqual([true, true]);
      for (const parado of parados) expect(parado.bloqueadores).toContain(travador);
      const balcao = parados.find((p) => p.pid !== renomeando.pid)!;
      expect(balcao.bloqueadores).not.toContain(renomeando.pid);
      return { resposta, trio };
    });
    expect((await resposta).status).toBe(200);
    expect((await trio).marcaId).toBe(marcaId);
    expect(nomes((await catalogoDe(oficina)).marca)).toEqual(['Suzuki do Zé']);
    expect(nomes((await catalogoDe(oficina)).modelo).sort()).toEqual(['Every', 'Jimny']);
  });

  test('no outro sentido: com um veículo em gravação pendurando modelo na marca, o renomear que muda a forma espera por ele; o que só muda a grafia, não', async () => {
    const oficina = await oficinaNova();
    // "lancia" não é da base: nasce como foi digitada, e há grafia para corrigir.
    const { marcaId } = await resolver(oficina, 'lancia', 'Delta');
    expect(nomes((await catalogoDe(oficina)).marca)).toEqual(['lancia']);
    await comTransacaoAberta(oficina, async (balcao) => {
      await balcao.query(
        `insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado)
         values ($1, $2, 'Ypsilon', 'YPSILON')`,
        [oficina.id, marcaId],
      );
      // Só a grafia: termina com a gravação do balcão ainda aberta.
      await renomeado(oficina, 'marca', marcaId, 'Lancia');
      expect(nomes((await catalogoDe(oficina)).marca)).toEqual(['Lancia']);
      // A forma: fica parado, e quem o segura é a transação do balcão.
      let terminou = false;
      const resposta = disparar(renomear(oficina.dono, 'marca', marcaId, 'Lancia Motors')).finally(
        () => (terminou = true),
      );
      await esperarParados(1);
      expect((await paradoEm(/update oficina\.marca set nome/)).bloqueadores).toEqual([
        await processoDe(balcao),
      ]);
      expect(terminou).toBe(false);
      await balcao.query('commit');
      expect((await resposta).status).toBe(200);
    });
    const catalogo = await catalogoDe(oficina);
    expect(nomes(catalogo.marca)).toEqual(['Lancia Motors']);
    expect(catalogo.modelo.map((m) => [m.nome, m.pai]).sort()).toEqual([
      ['Delta', marcaId],
      ['Ypsilon', marcaId],
    ]);
  });
});

/**
 * O laço de `acharOuCriar` contra o renomear DE VERDADE: a linha que ocupava o nome é gravada por
 * outra transação, e renomeada pela rota do dono, na transação dela, com a auditoria dela.
 *
 * O que o espião faz aqui é só SEGURAR quem perdeu, entre a gravação recusada e a releitura, até
 * o teste soltar — não grava, não renomeia e não muda argumento nem resposta. Entre duas
 * instruções da mesma transação não há trava do banco em que o teste consiga pará-la.
 */
describe('acharOuCriar contra o renomear da rota do dono (RN-10-010, o laço com teto)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Segura a releitura que vem depois de uma gravação recusada neste nível. */
  function portaoNaReleitura(nivel: Nivel) {
    const repositorio = aplicacao.get(MarcasEModelosRepositorio);
    const criar = repositorio.criarSeNaoExistir.bind(repositorio);
    const achar = repositorio.acharPelaForma.bind(repositorio);
    const recusou = adiada();
    const portao = adiada();
    let gravacoes = 0;
    let segurar = false;
    vi.spyOn(repositorio, 'criarSeNaoExistir').mockImplementation(async (...args) => {
      const criado = await criar(...args);
      if (args[2] === nivel) {
        gravacoes += 1;
        if (criado === null && gravacoes === 1) {
          segurar = true;
          recusou.cumprir();
        }
      }
      return criado;
    });
    vi.spyOn(repositorio, 'acharPelaForma').mockImplementation(async (...args) => {
      if (args[2] === nivel && segurar) {
        segurar = false;
        await portao.promessa;
      }
      return achar(...args);
    });
    return { recusou: recusou.promessa, abrir: portao.cumprir, gravacoes: () => gravacoes };
  }

  /**
   * Quem ganha grava o nome e não confirma; quem perde fica parado na trava dele (visto no
   * servidor); quem ganha confirma; `entre` roda com quem perdeu seguro antes da releitura.
   */
  async function perderPara(
    oficina: Oficina,
    alvo: Alvo,
    entre: (vencedor: string) => Promise<void>,
  ): Promise<{ vencedor: string; trio: TrioResolvido; gravacoes: number }> {
    const espia = portaoNaReleitura(alvo.nivel);
    return comTransacaoAberta(oficina, async (ganhador) => {
      const vencedor = await alvo.ocupar(ganhador, alvo.digitado);
      const disputa = alvo.disputar();
      disputa.catch(() => undefined);
      await esperarParados(1);
      expect((await paradoEm(new RegExp(`insert into ${alvo.tabela} `))).bloqueadores).toEqual([
        await processoDe(ganhador),
      ]);
      await ganhador.query('commit');
      await espia.recusou;
      try {
        await entre(vencedor);
      } finally {
        espia.abrir();
      }
      return { vencedor, trio: await disputa, gravacoes: espia.gravacoes() };
    });
  }

  test.each(TRES_NIVEIS)(
    'gravação parada na trava do vencedor, DEPOIS o dono renomeia a linha do vencedor pela rota, DEPOIS a releitura: a volta seguinte cria — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const alvo = await alvoEm(oficina, nivel);
      const { vencedor, trio, gravacoes } = await perderPara(oficina, alvo, async (id) => {
        await renomeado(oficina, nivel, id, 'Renomeada Pelo Dono');
      });
      // Duas gravações de quem perdeu: a recusada pelo índice e a que criou.
      expect(gravacoes).toBe(2);
      expect(alvo.idDe(trio)).not.toBe(vencedor);
      const catalogo = (await catalogoDe(oficina))[nivel];
      expect(catalogo.find((l) => l.id === vencedor)).toMatchObject({
        nome: 'Renomeada Pelo Dono',
        forma: 'RENOMEADAPELODONO',
      });
      // A linha de quem perdeu nasceu com a forma disputada — e a grafia da base, onde há base.
      expect(catalogo.filter((l) => l.forma === alvo.forma)).toMatchObject([
        { id: alvo.idDe(trio), nome: alvo.gravado },
      ]);
      // A auditoria: o renomear do dono, e UMA criação neste nível por quem perdeu.
      expect(await auditoriasDe(oficina, 'EDITAR')).toMatchObject([
        { entidade: alvo.tabela, entidade_id: vencedor, autor_id: oficina.donoId },
      ]);
      const criacoes = (await auditoriasDe(oficina, 'CRIAR')).filter(
        (a) => a.entidade_id === alvo.idDe(trio),
      );
      expect(criacoes).toMatchObject([{ entidade: alvo.tabela, autor_id: oficina.mecanicoId }]);
    },
  );

  test.each(TRES_NIVEIS)(
    'o controle: sem o renomear no meio, quem perdeu relê e usa a linha do vencedor, com uma gravação só — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const alvo = await alvoEm(oficina, nivel);
      const { vencedor, trio, gravacoes } = await perderPara(oficina, alvo, async () => undefined);
      expect(gravacoes).toBe(1);
      expect(alvo.idDe(trio)).toBe(vencedor);
    },
  );

  test('o dono arquiva a linha do vencedor no meio: quem perdeu relê e usa a linha, e ela continua arquivada (RN-10-019)', async () => {
    const oficina = await oficinaNova();
    const alvo = await alvoEm(oficina, 'modelo');
    const { vencedor, trio, gravacoes } = await perderPara(oficina, alvo, async (id) => {
      await mudado(oficina, 'modelo', id, 'arquivar');
    });
    expect(gravacoes).toBe(1);
    expect(trio.modeloId).toBe(vencedor);
    expect((await catalogoDe(oficina)).modelo.find((l) => l.id === vencedor)!.arquivado).toBe(true);
  });

  /**
   * O teto, com o renomear de verdade. A cada volta: outra sessão confirma uma linha com o nome
   * (o que um segundo balcão faria), a gravação de quem chamou é recusada, e o dono renomeia a
   * linha PELA ROTA antes da releitura. Cinco vezes seguidas.
   */
  test.each(['modelo', 'motorizacao'] as const)(
    'o teto estoura com cinco renomeares do dono em sequência: lança, e nada de quem chamou fica — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const alvo = await alvoEm(oficina, nivel);
      const antes = await catalogoDe(oficina);
      const repositorio = aplicacao.get(MarcasEModelosRepositorio);
      const criar = repositorio.criarSeNaoExistir.bind(repositorio);
      const ocupantes: string[] = [];
      vi.spyOn(repositorio, 'criarSeNaoExistir').mockImplementation(async (...args) => {
        if (args[2] !== nivel) return criar(...args);
        const ocupante = await alvo.ocupar(admin, alvo.digitado);
        ocupantes.push(ocupante);
        const criado = await criar(...args);
        expect(criado).toBeNull();
        await renomeado(oficina, nivel, ocupante, `Ocupante ${ocupantes.length}`);
        return criado;
      });
      await expect(alvo.disputar()).rejects.toThrow(
        new RegExp(`${nivel}: em 5 voltas o índice único recusou a gravação`),
      );
      expect(ocupantes).toHaveLength(TENTATIVAS_DE_ACHAR_OU_CRIAR);
      // Ficaram as linhas dos outros, cada uma com o nome que o dono deu; nenhuma com a forma
      // disputada, e nenhuma criação de quem chamou.
      const depois = await catalogoDe(oficina);
      expect(depois[nivel].filter((l) => l.forma === alvo.forma)).toEqual([]);
      expect(
        nomes(depois[nivel])
          .filter((nome) => nome.startsWith('Ocupante'))
          .sort(),
      ).toEqual(['Ocupante 1', 'Ocupante 2', 'Ocupante 3', 'Ocupante 4', 'Ocupante 5']);
      expect(depois[nivel]).toHaveLength(antes[nivel].length + 5);
      expect(await auditoriasDe(oficina, 'EDITAR')).toHaveLength(5);
      const criadasAntes = antes.marca.length + antes.modelo.length + antes.motorizacao.length;
      expect(await auditoriasDe(oficina, 'CRIAR')).toHaveLength(criadasAntes);
    },
  );
});

describe('A tela do dono — renomear e a base (o caso que o ADR-0033 deixou em aberto)', () => {
  test('renomear a marca para LONGE da base: os modelos da base deixam de ser sugeridos nela, e o nome antigo volta a ser sugerido pela base', async () => {
    const oficina = await oficinaNova();
    const cliente = await clienteNovo(oficina);
    const carro = await carroNovo(oficina, cliente, { marca: 'suzuki', modelo: 'jimny' });
    expect([carro.marca, carro.modelo]).toEqual(['Suzuki', 'Jimny']);
    const marca = await linhaDe(oficina, 'marca', 'Suzuki');
    const s = oficina.mecanico;
    // Antes: o modelo adotado vem da oficina, e o outro vem da base.
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Suzuki' })).toEqual(['Jimny', 'Every']);
    expect(await sugeridos(s, { nivel: 'marca', termo: 'suz' })).toEqual(['Suzuki']);
    const baseAntes = await retratoDaBase();

    // ADR-0035: a resposta avisa que o nome que a linha deixou é da base. Não impede nada.
    expect(await renomeado(oficina, 'marca', marca.id, 'Suzuki Motors')).toEqual({
      id: marca.id,
      nome: 'Suzuki Motors',
      arquivado: false,
      avisos: ['MMO_NOME_ANTIGO_NA_BASE'],
    });

    // O veículo continua na mesma linha, e mostra o nome novo.
    expect(await fichaDoCarro(s, carro.id)).toMatchObject({
      marca: 'Suzuki Motors',
      modelo: 'Jimny',
    });
    // Dentro da renomeada só há o que a oficina tem: "Every", da base, não vem mais.
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Suzuki Motors' })).toEqual(['Jimny']);
    // Modelo digitado nela nasce como foi digitado, sem a grafia da base.
    const every = await resolver(oficina, 'suzuki motors', 'every');
    expect(every.marcaId).toBe(marca.id);
    expect(nomes((await catalogoDe(oficina)).modelo)).toEqual(['every', 'Jimny']);
    // O nome antigo ficou livre na oficina, e a base o sugere de novo, ao lado da renomeada.
    expect(await sugeridos(s, { nivel: 'marca', termo: 'suz' })).toEqual([
      'Suzuki Motors',
      'Suzuki',
    ]);
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Suzuki' })).toEqual(['Every', 'Jimny']);
    // Quem o escolhe cria uma SEGUNDA marca, com a grafia da base; o veículo fica onde estava.
    const segunda = await resolver(oficina, 'suzuki', 'jimny');
    expect(segunda.marcaId).not.toBe(marca.id);
    const catalogo = await catalogoDe(oficina);
    expect(catalogo.marca.map((m) => [m.id, m.nome])).toEqual([
      [segunda.marcaId, 'Suzuki'],
      [marca.id, 'Suzuki Motors'],
    ]);
    expect(resumo(await listaDe(oficina.dono))).toEqual([
      'Suzuki[Jimny:0]',
      'Suzuki Motors[every:0, Jimny:1]',
    ]);
    expect(await retratoDaBase()).toBe(baseAntes);
  });

  test('renomear a marca para PERTO da base: ela passa a receber os modelos da base, e fica com a grafia que o dono digitou', async () => {
    const oficina = await oficinaNova();
    const { marcaId } = await resolver(oficina, 'Suzuky', 'jimny');
    const s = oficina.mecanico;
    // "Suzuky" não é da base: o modelo nasceu como foi digitado, e a base não sugere nada nela.
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Suzuky' })).toEqual(['jimny']);
    expect(await sugeridos(s, { nivel: 'marca', termo: 'suzuk' })).toEqual(['Suzuky', 'Suzuki']);

    // O dono corrige, e escreve em minúsculas. Renomear não adota a grafia da base.
    // ADR-0035: a resposta avisa que o nome novo é da base — e aqui os modelos da base PASSAM a
    // aparecer, que é o contrário do que acontece no caso acima.
    expect(await renomeado(oficina, 'marca', marcaId, 'suzuki')).toEqual({
      id: marcaId,
      nome: 'suzuki',
      arquivado: false,
      avisos: ['MMO_NOME_NOVO_NA_BASE'],
    });

    expect(await sugeridos(s, { nivel: 'marca', termo: 'suzuk' })).toEqual(['suzuki']);
    // O modelo da oficina primeiro; o que falta, da base; "Jimny" da base não repete o "jimny".
    expect(await sugeridos(s, { nivel: 'modelo', marca: 'Suzuki' })).toEqual(['jimny', 'Every']);
    // E a adoção volta a valer nela: "every" nasce com a grafia da base.
    await resolver(oficina, 'SUZUKI', 'every');
    expect(nomes((await catalogoDe(oficina)).modelo)).toEqual(['Every', 'jimny']);
  });

  test('renomear um modelo adotado: o nome antigo volta pela base dentro da marca, como segunda linha', async () => {
    const oficina = await oficinaNova();
    const { marcaId, modeloId } = await resolver(oficina, 'Suzuki', 'Jimny');
    expect((await renomeado(oficina, 'modelo', modeloId, 'Jimny Sierra')).avisos).toEqual([
      'MMO_NOME_ANTIGO_NA_BASE',
    ]);
    expect(await sugeridos(oficina.mecanico, { nivel: 'modelo', marca: 'Suzuki' })).toEqual([
      'Jimny Sierra',
      'Every',
      'Jimny',
    ]);
    const outro = await resolver(oficina, 'suzuki', 'jimny');
    expect(outro.marcaId).toBe(marcaId);
    expect(outro.modeloId).not.toBe(modeloId);
  });

  test('os avisos sobre a base, caso a caso: só quando a FORMA muda, só onde a base alcança, e o renomear acontece do mesmo jeito (ADR-0035)', async () => {
    const oficina = await oficinaNova();
    const suzuki = await resolver(oficina, 'Suzuki', 'Jimny', '660');
    const lancia = await resolver(oficina, 'Lancia', 'Jimny', '660');
    const jimni = (await resolver(oficina, 'Suzuki', 'Jimni')).modeloId;
    const avisosDe = async (nivel: Nivel, id: string, nome: string): Promise<unknown> => {
      const corpo = await renomeado(oficina, nivel, id, nome);
      // O aviso não impede: o nome pedido é o gravado.
      expect((await catalogoDe(oficina))[nivel].find((l) => l.id === id)!.nome).toBe(nome);
      return corpo.avisos;
    };
    // Marca: só a grafia, e o mesmo nome — a forma é a mesma, e nada muda em relação à base.
    expect(await avisosDe('marca', suzuki.marcaId, 'SUZUKI')).toEqual([]);
    expect(await avisosDe('marca', suzuki.marcaId, 'SUZUKI')).toEqual([]);
    // De um nome da base para OUTRO nome da base: os dois fatos, cada um com o seu código.
    expect(await avisosDe('marca', suzuki.marcaId, 'Daihatsu')).toEqual([
      'MMO_NOME_ANTIGO_NA_BASE',
      'MMO_NOME_NOVO_NA_BASE',
    ]);
    expect(await avisosDe('marca', suzuki.marcaId, 'suzuki')).toEqual([
      'MMO_NOME_ANTIGO_NA_BASE',
      'MMO_NOME_NOVO_NA_BASE',
    ]);
    // Nenhum dos dois nomes é da base.
    expect(await avisosDe('marca', lancia.marcaId, 'Lancia Motors')).toEqual([]);
    // Nome que CONTÉM o da base, e nome que é só um TRECHO do da base ("Suzu" está em
    // "Suzuki", e a função da base casa por trecho): nenhum dos dois é o nome da base, nem
    // chegando nem saindo. A base é perguntada pela forma inteira.
    expect(await avisosDe('marca', lancia.marcaId, 'Suzuki do Zé')).toEqual([]);
    expect(await avisosDe('marca', lancia.marcaId, 'Suzu')).toEqual([]);
    expect(await avisosDe('marca', lancia.marcaId, 'Lancia')).toEqual([]);

    // Modelo: o da base é de uma MARCA da base. "Jimny" na Lancia não é da base.
    expect(await avisosDe('modelo', lancia.modeloId, 'Jimny Longo')).toEqual([]);
    // Renomeado PARA um nome da base: nada muda no que o balcão vê, e não há aviso.
    expect(await avisosDe('modelo', jimni, 'every')).toEqual([]);
    // Renomeado a partir de um nome da base (o "every" acima é a forma de "Every"): avisa.
    expect(await avisosDe('modelo', jimni, 'Jimni')).toEqual(['MMO_NOME_ANTIGO_NA_BASE']);
    // Trecho do nome de um modelo da base ("Jim" está em "Jimny"), saindo: não é o da base.
    expect(await avisosDe('modelo', jimni, 'Jim')).toEqual([]);
    expect(await avisosDe('modelo', jimni, 'Jimni')).toEqual([]);
    // Só a grafia do modelo adotado: a forma é a mesma.
    expect(await avisosDe('modelo', suzuki.modeloId, 'JIMNY')).toEqual([]);

    // Motorização: a base não tem (P2).
    expect(await avisosDe('motorizacao', suzuki.motorizacaoId!, '0.66')).toEqual([]);
  });

  test('o aviso é do renomear que foi GRAVADO: a recusa do índice não traz aviso, e a base não é tocada', async () => {
    const oficina = await oficinaNova();
    const { marcaId } = await resolver(oficina, 'Suzuki', 'Jimny');
    await resolver(oficina, 'Daihatsu', 'Mira');
    const baseAntes = await retratoDaBase();
    const resposta = await renomear(oficina.dono, 'marca', marcaId, 'daihatsu');
    expect(resposta.status).toBe(409);
    expect(resposta.body).toEqual({
      codigo: 'MMO_NOME_REPETIDO',
      campo: 'nome',
      detalhes: { nivel: 'marca' },
      correlacao: expect.any(String),
    });
    await renomeado(oficina, 'marca', marcaId, 'Suzuki Motors');
    expect(await retratoDaBase()).toBe(baseAntes);
  });

  test('Cenário: marca arquivada não volta pela base — nem renomeando: linha arquivada não é renomeada (RN-10-012, ADR-0035)', async () => {
    const oficina = await oficinaNova();
    const { marcaId } = await resolver(oficina, 'Mitsuoka', 'Viewt');
    await mudado(oficina, 'marca', marcaId, 'arquivar');
    const s = oficina.mecanico;
    expect(await sugeridos(s, { nivel: 'marca', termo: 'mitsu' })).toEqual([]);
    const antes = JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)]);
    const resposta = await renomear(oficina.dono, 'marca', marcaId, 'Mitsuoka Antiga');
    expect(resposta.status).toBe(409);
    expect(resposta.body).toEqual({
      codigo: 'MMO_LINHA_ARQUIVADA',
      detalhes: { nivel: 'marca' },
      correlacao: expect.any(String),
    });
    // O caminho arquivar → renomear → reaparecer pela base não existe mais.
    expect(JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)])).toBe(antes);
    expect(await sugeridos(s, { nivel: 'marca', termo: 'mitsu' })).toEqual([]);
    expect(await sugeridos(oficina.dono, { nivel: 'marca', termo: 'mitsu' })).toEqual([]);
  });

  test.each(TRES_NIVEIS)(
    'linha arquivada não é renomeada, sem exceção: nem nome novo, nem só a grafia, nem o mesmo nome; desarquivada, renomeia — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      // "lancia", "delta" e "v6" não são da base: nascem como digitados, e há grafia a corrigir.
      const trio = await resolver(oficina, 'lancia', 'delta', 'v6');
      const id = { marca: trio.marcaId, modelo: trio.modeloId, motorizacao: trio.motorizacaoId! }[
        nivel
      ];
      const gravado = { marca: 'lancia', modelo: 'delta', motorizacao: 'v6' }[nivel];
      await mudado(oficina, nivel, id, 'arquivar');
      const antes = JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)]);
      for (const nome of ['Nome Novo', gravado.toUpperCase(), gravado]) {
        const resposta = await renomear(oficina.dono, nivel, id, nome);
        expect(resposta.status, nome).toBe(409);
        expect(resposta.body, nome).toEqual({
          codigo: 'MMO_LINHA_ARQUIVADA',
          detalhes: { nivel },
          correlacao: expect.any(String),
        });
      }
      expect(JSON.stringify([await catalogoDe(oficina), await auditoriaDe(oficina)])).toBe(antes);
      // Nome que não passa na validação é recusado pelo nome, antes de a linha ser lida.
      expect((await renomear(oficina.dono, nivel, id, '-')).body).toMatchObject({
        codigo: 'MMO_NOME_SO_SEPARADOR',
      });
      // Os três passos que o dono tem: desarquiva, renomeia, arquiva de novo.
      await mudado(oficina, nivel, id, 'desarquivar');
      expect(await renomeado(oficina, nivel, id, 'Nome Novo')).toMatchObject({
        nome: 'Nome Novo',
        arquivado: false,
      });
      expect(await mudado(oficina, nivel, id, 'arquivar')).toEqual({
        id,
        nome: 'Nome Novo',
        arquivado: true,
      });
    },
  );

  test('modelo e motorização ATIVOS de marca arquivada continuam renomeáveis, e nada volta pela base por aí', async () => {
    const oficina = await oficinaNova();
    const trio = await resolver(oficina, 'Suzuki', 'Jimny', '660');
    await mudado(oficina, 'marca', trio.marcaId, 'arquivar');
    expect(await renomeado(oficina, 'modelo', trio.modeloId, 'Jimny Sierra')).toMatchObject({
      nome: 'Jimny Sierra',
      arquivado: false,
    });
    expect(await renomeado(oficina, 'motorizacao', trio.motorizacaoId!, '0.66')).toMatchObject({
      nome: '0.66',
    });
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      expect(await sugeridos(sessao, { nivel: 'marca', termo: 'suz' })).toEqual([]);
      expect(await sugeridos(sessao, { nivel: 'modelo', marca: 'Suzuki' })).toEqual([]);
    }
  });

  test.each(TRES_NIVEIS)(
    'arquivar EM CURSO, ainda não confirmado: o renomear da mesma linha espera por ele na trava da linha, e sai recusado — a conferência lê a linha travada — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const alvo = await alvoEm(oficina, nivel);
      const id = await alvo.ocupar(admin, 'Nome Velho');
      let terminou = false;
      const { arquivando, renomeando } = await comAuditoriaTravada(async () => {
        // O arquivar gravou e está parado na auditoria: `arquivado` é verdadeiro e NÃO está
        // confirmado. Quem lesse a linha sem trava ainda a veria ativa.
        const arquivando = disparar(mudar(oficina.dono, nivel, id, 'arquivar'));
        await esperarParados(1);
        const parado = await paradoEm(NA_AUDITORIA);
        const renomeando = disparar(renomear(oficina.dono, nivel, id, 'Nome Trocado')).finally(
          () => (terminou = true),
        );
        await esperarParados(2);
        expect((await paradoEm(/for no key update/)).bloqueadores).toEqual([parado.pid]);
        expect(terminou).toBe(false);
        return { arquivando, renomeando };
      });
      expect((await arquivando).status).toBe(200);
      const recusada = await renomeando;
      expect(recusada.status).toBe(409);
      expect(recusada.body).toEqual({
        codigo: 'MMO_LINHA_ARQUIVADA',
        detalhes: { nivel },
        correlacao: expect.any(String),
      });
      expect((await catalogoDe(oficina))[nivel].find((l) => l.id === id)).toMatchObject({
        nome: 'Nome Velho',
        arquivado: true,
      });
      expect(await auditoriasDe(oficina, 'EDITAR')).toHaveLength(0);
    },
  );
});

describe('A tela do dono — arquivar e desarquivar (RN-10-019 [INVIOLÁVEL])', () => {
  test.each(TRES_NIVEIS)(
    'arquivar tira da sugestão e não solta nada; repetir é 200 e uma auditoria só; desarquivar devolve à sugestão — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const cliente = await clienteNovo(oficina);
      const carro = await carroNovo(oficina, cliente, {
        marca: 'Lancia',
        modelo: 'Delta',
        motorizacao: '2.0 turbo',
      });
      const nome = { marca: 'Lancia', modelo: 'Delta', motorizacao: '2.0 turbo' }[nivel];
      const linha = await linhaDe(oficina, nivel, nome);
      const consultas: Record<Nivel, Consulta> = {
        marca: { nivel },
        modelo: { nivel, marca: 'Lancia' },
        motorizacao: { nivel, marca: 'Lancia', modelo: 'Delta' },
      };
      const consulta = consultas[nivel];
      expect(await sugeridos(oficina.mecanico, consulta)).toEqual(
        nivel === 'marca' ? [nome, ...MARCAS_DA_BASE] : [nome],
      );
      const veiculoAntes = await admin.query(
        `select modelo_id, motorizacao_id, arquivado from oficina.veiculo where id = $1`,
        [carro.id],
      );

      const arquivada = { id: linha.id, nome, arquivado: true };
      expect(await mudado(oficina, nivel, linha.id, 'arquivar')).toEqual(arquivada);
      expect(await mudado(oficina, nivel, linha.id, 'arquivar')).toEqual(arquivada);

      // Saiu da sugestão, para os dois papéis.
      for (const sessao of [oficina.dono, oficina.mecanico]) {
        expect(await sugeridos(sessao, consulta)).not.toContain(nome);
      }
      // Não soltou nada: o veículo aponta para as mesmas linhas e mostra os mesmos nomes; os
      // outros níveis não foram arquivados junto.
      const veiculoDepois = await admin.query(
        `select modelo_id, motorizacao_id, arquivado from oficina.veiculo where id = $1`,
        [carro.id],
      );
      expect(veiculoDepois.rows).toEqual(veiculoAntes.rows);
      for (const sessao of [oficina.dono, oficina.mecanico]) {
        expect(await fichaDoCarro(sessao, carro.id)).toMatchObject({
          marca: 'Lancia',
          modelo: 'Delta',
          motorizacao: '2.0 turbo',
          arquivado: false,
        });
      }
      const catalogo = await catalogoDe(oficina);
      expect(TRES_NIVEIS.map((n) => catalogo[n].map((l) => l.arquivado))).toEqual(
        TRES_NIVEIS.map((n) => [n === nivel]),
      );

      expect(await mudado(oficina, nivel, linha.id, 'desarquivar')).toEqual({
        ...arquivada,
        arquivado: false,
      });
      expect(await mudado(oficina, nivel, linha.id, 'desarquivar')).toMatchObject({
        arquivado: false,
      });
      expect(await sugeridos(oficina.mecanico, consulta)).toContain(nome);

      const entidade = `oficina.${nivel}`;
      expect(await auditoriasDe(oficina, 'ARQUIVAR')).toEqual([
        {
          autor_id: oficina.donoId,
          requisito: 'RN-10-019',
          entidade,
          entidade_id: linha.id,
          acao: 'ARQUIVAR',
          antes: { arquivado: false },
          depois: { arquivado: true },
        },
      ]);
      expect(await auditoriasDe(oficina, 'DESARQUIVAR')).toEqual([
        {
          autor_id: oficina.donoId,
          requisito: 'RN-10-019',
          entidade,
          entidade_id: linha.id,
          acao: 'DESARQUIVAR',
          antes: { arquivado: true },
          depois: { arquivado: false },
        },
      ]);
    },
  );

  test.each(TRES_NIVEIS)(
    'dois pedidos de arquivar a MESMA linha ao mesmo tempo: os dois 200, e uma auditoria só — %s',
    async (nivel) => {
      const oficina = await oficinaNova();
      const alvo = await alvoEm(oficina, nivel);
      const id = await alvo.ocupar(admin, 'Linha Disputada');
      // Um trava a linha e para na gravação, seguro pela trava da tabela; o outro para na linha,
      // seguro pelo primeiro. Solta a tabela: o segundo lê a linha JÁ arquivada, e não regrava.
      const respostas = await aoMesmoTempo(alvo.tabela, [
        () => disparar(mudar(oficina.dono, nivel, id, 'arquivar')),
        () => disparar(mudar(oficina.dono, nivel, id, 'arquivar')),
      ]);
      expect(respostas.map((r) => [r.status, r.body])).toEqual(
        [1, 2].map(() => [200, { id, nome: 'Linha Disputada', arquivado: true }]),
      );
      expect(await auditoriasDe(oficina, 'ARQUIVAR')).toHaveLength(1);
    },
  );

  test('arquivar a marca não arquiva os modelos dela: desarquivar devolve a marca e os modelos como estavam', async () => {
    const oficina = await oficinaNova();
    const corolla = await resolver(oficina, 'Toyota', 'Corolla');
    const probox = await resolver(oficina, 'Toyota', 'Probox');
    await mudado(oficina, 'modelo', probox.modeloId, 'arquivar');
    const antes = resumo(await listaDe(oficina.dono, INCLUIR));
    expect(antes).toEqual(['Toyota[Corolla:0, Probox(arq):0]']);

    await mudado(oficina, 'marca', corolla.marcaId, 'arquivar');
    expect((await catalogoDe(oficina)).modelo.map((m) => [m.nome, m.arquivado])).toEqual([
      ['Corolla', false],
      ['Probox', true],
    ]);
    expect(resumo(await listaDe(oficina.dono, INCLUIR))).toEqual([
      'Toyota(arq)[Corolla:0, Probox(arq):0]',
    ]);
    await mudado(oficina, 'marca', corolla.marcaId, 'desarquivar');
    expect(resumo(await listaDe(oficina.dono, INCLUIR))).toEqual(antes);
    expect(await sugeridos(oficina.mecanico, { nivel: 'modelo', marca: 'Toyota' })).toEqual([
      'Corolla',
    ]);
  });
});

describe('A tela do dono — a lista e o modelo aberto (foco de revisão 5, ADR-0028)', () => {
  /**
   * Toyota (ativa): Corolla com dois veículos, um deles arquivado; Probox arquivado, com um
   * veículo. Daihatsu ARQUIVADA: Hijet ativo, com um veículo. Honda (ativa): Fit, sem veículo.
   * No Corolla, a motorização "1.5" ativa e a "1.8" arquivada; no Probox, a "1.3".
   */
  async function cenario() {
    const oficina = await oficinaNova();
    const cliente = await clienteNovo(oficina);
    await carroNovo(oficina, cliente, { marca: 'Toyota', modelo: 'Corolla', motorizacao: '1.5' });
    const baixado = await carroNovo(oficina, cliente, {
      marca: 'Toyota',
      modelo: 'Corolla',
      motorizacao: '1.8',
    });
    await carroNovo(oficina, cliente, { marca: 'Toyota', modelo: 'Probox', motorizacao: '1.3' });
    await carroNovo(oficina, cliente, { marca: 'Daihatsu', modelo: 'Hijet' });
    await resolver(oficina, 'Honda', 'Fit');
    const arquivarCarro = await chamar('post', `/veiculos/${baixado.id}/arquivar`, oficina.dono);
    expect(arquivarCarro.status).toBe(200);
    const ids = {
      corolla: (await linhaDe(oficina, 'modelo', 'Corolla')).id,
      probox: (await linhaDe(oficina, 'modelo', 'Probox')).id,
      hijet: (await linhaDe(oficina, 'modelo', 'Hijet')).id,
      daihatsu: (await linhaDe(oficina, 'marca', 'Daihatsu')).id,
      toyota: (await linhaDe(oficina, 'marca', 'Toyota')).id,
      m18: (await linhaDe(oficina, 'motorizacao', '1.8')).id,
      m15: (await linhaDe(oficina, 'motorizacao', '1.5')).id,
    };
    await mudado(oficina, 'modelo', ids.probox, 'arquivar');
    await mudado(oficina, 'marca', ids.daihatsu, 'arquivar');
    await mudado(oficina, 'motorizacao', ids.m18, 'arquivar');
    return { oficina, ids };
  }

  test('a resposta da lista tem a forma do contrato, e nada além: sem forma normalizada, sem oficina, sem datas', async () => {
    const { oficina, ids } = await cenario();
    const resposta = await chamar('get', '/marcas-e-modelos', oficina.dono);
    expect(resposta.status).toBe(200);
    const honda = await linhaDe(oficina, 'marca', 'Honda');
    const fit = await linhaDe(oficina, 'modelo', 'Fit');
    expect(resposta.text).toBe(
      JSON.stringify({
        marcas: [
          {
            id: honda.id,
            nome: 'Honda',
            arquivado: false,
            modelos: [{ id: fit.id, nome: 'Fit', arquivado: false, veiculos: 0 }],
          },
          {
            id: ids.toyota,
            nome: 'Toyota',
            arquivado: false,
            modelos: [{ id: ids.corolla, nome: 'Corolla', arquivado: false, veiculos: 1 }],
          },
        ],
        cortada: false,
      }),
    );
  });

  test('a lista do mecânico não traz marca nem modelo arquivados, com ou sem arquivados=incluir, e as duas respostas são iguais; a do dono só os traz quando pede, marcados', async () => {
    const { oficina } = await cenario();
    const semArquivados = ['Honda[Fit:0]', 'Toyota[Corolla:1]'];
    const mecanico = await chamar('get', '/marcas-e-modelos', oficina.mecanico);
    const mecanicoPedindo = await chamar('get', `/marcas-e-modelos${INCLUIR}`, oficina.mecanico);
    expect(mecanico.status).toBe(200);
    expect(mecanicoPedindo.status).toBe(200);
    expect(mecanicoPedindo.text).toBe(mecanico.text);
    expect(resumo(mecanico.body as CorpoDaLista)).toEqual(semArquivados);
    expect(mecanico.text).not.toMatch(/Probox|Daihatsu|Hijet|"arquivado":true/);

    const dono = await chamar('get', '/marcas-e-modelos', oficina.dono);
    expect(dono.text).toBe(mecanico.text);
    // O dono que pede: a marca arquivada com o modelo ativo dela, e o modelo arquivado, marcados.
    expect(resumo(await listaDe(oficina.dono, INCLUIR))).toEqual([
      'Daihatsu(arq)[Hijet:1]',
      'Honda[Fit:0]',
      'Toyota[Corolla:1, Probox(arq):1]',
    ]);
  });

  test('"veiculos" conta só veículo NÃO arquivado, para os dois papéis: dois veículos no modelo, um arquivado, mostra 1 — na lista e no modelo aberto', async () => {
    const { oficina, ids } = await cenario();
    const { rows } = await admin.query<{ total: number; ativos: number }>(
      `select count(*)::int as total, (count(*) filter (where not arquivado))::int as ativos
         from oficina.veiculo where modelo_id = $1`,
      [ids.corolla],
    );
    expect(rows).toEqual([{ total: 2, ativos: 1 }]);
    for (const [sessao, consulta] of [
      [oficina.mecanico, ''],
      [oficina.mecanico, INCLUIR],
      [oficina.dono, ''],
      [oficina.dono, INCLUIR],
    ] as const) {
      const lista = await listaDe(sessao, consulta);
      const corolla = lista.marcas.flatMap((m) => m.modelos).find((m) => m.id === ids.corolla);
      expect(corolla?.veiculos).toBe(1);
      expect((await modeloAberto(sessao, ids.corolla, consulta)).veiculos).toBe(1);
    }
  });

  test('o modelo aberto: a forma do contrato; motorização arquivada não vem para o mecânico, nem pedindo, e para o dono só quando pede', async () => {
    const { oficina, ids } = await cenario();
    const ativo = {
      id: ids.corolla,
      nome: 'Corolla',
      arquivado: false,
      veiculos: 1,
      marca: { id: ids.toyota, nome: 'Toyota', arquivado: false },
      motorizacoes: [{ id: ids.m15, nome: '1.5', arquivado: false }],
    };
    const mecanico = await abrirModelo(oficina.mecanico, ids.corolla);
    expect(mecanico.text).toBe(JSON.stringify(ativo));
    expect((await abrirModelo(oficina.mecanico, ids.corolla, INCLUIR)).text).toBe(mecanico.text);
    expect((await abrirModelo(oficina.dono, ids.corolla)).text).toBe(mecanico.text);
    expect((await abrirModelo(oficina.dono, ids.corolla, INCLUIR)).text).toBe(
      JSON.stringify({
        ...ativo,
        motorizacoes: [...ativo.motorizacoes, { id: ids.m18, nome: '1.8', arquivado: true }],
      }),
    );
  });

  test('o mecânico que abre modelo arquivado pelo identificador recebe o mesmo 404 de modelo que não existe — e o de marca arquivada também; o dono abre os dois', async () => {
    const { oficina, ids } = await cenario();
    const inexistente = await abrirModelo(oficina.mecanico, randomUUID());
    expect(inexistente.status).toBe(404);
    expect(inexistente.body).toEqual(NAO_ENCONTRADO);
    for (const id of [ids.probox, ids.hijet, 'nao-e-uuid']) {
      for (const consulta of ['', INCLUIR]) {
        const resposta = await abrirModelo(oficina.mecanico, id, consulta);
        expect(resposta.status, id).toBe(404);
        expect(semCorrelacao(resposta.body), id).toBe(semCorrelacao(inexistente.body));
      }
    }
    expect(await modeloAberto(oficina.dono, ids.probox)).toMatchObject({
      nome: 'Probox',
      arquivado: true,
      veiculos: 1,
      marca: { nome: 'Toyota', arquivado: false },
      // Só as motorizações DESTE modelo.
      motorizacoes: [{ nome: '1.3', arquivado: false }],
    });
    expect(await modeloAberto(oficina.dono, ids.hijet)).toMatchObject({
      nome: 'Hijet',
      arquivado: false,
      marca: { nome: 'Daihatsu', arquivado: true },
    });
    // Desarquivado, o mecânico abre: o 404 era do arquivamento, e não de outra coisa.
    await mudado(oficina, 'modelo', ids.probox, 'desarquivar');
    expect((await modeloAberto(oficina.mecanico, ids.probox)).nome).toBe('Probox');
  });

  test('o papel é lido no banco a cada pedido: o dono rebaixado a mecânico deixa de receber arquivado com o mesmo cookie', async () => {
    const { oficina, ids } = await cenario();
    expect(resumo(await listaDe(oficina.dono, INCLUIR))).toContain('Daihatsu(arq)[Hijet:1]');
    await admin.query(`update plataforma.usuario set papel = 'mecanico' where id = $1`, [
      oficina.donoId,
    ]);
    expect(resumo(await listaDe(oficina.dono, INCLUIR))).toEqual([
      'Honda[Fit:0]',
      'Toyota[Corolla:1]',
    ]);
    expect((await abrirModelo(oficina.dono, ids.probox, INCLUIR)).status).toBe(404);
    expect((await modeloAberto(oficina.dono, ids.corolla, INCLUIR)).motorizacoes).toEqual([
      { id: ids.m15, nome: '1.5', arquivado: false },
    ]);
  });

  test('oficina sem catálogo recebe lista vazia; a ordem é a do nome normalizado; a base não aparece', async () => {
    const oficina = await oficinaNova();
    expect(await listaDe(oficina.mecanico)).toEqual({ marcas: [], cortada: false });
    await resolver(oficina, 'toyota', 'vitz');
    await resolver(oficina, 'Honda', 'N-BOX');
    await resolver(oficina, 'Toyota', 'Aqua');
    await resolver(oficina, 'Suzuki', 'Jimny');
    // "Every", "Daihatsu", "Mitsuoka" e as "Zeta Base" são da base e a oficina não as tem.
    expect(resumo(await listaDe(oficina.mecanico))).toEqual([
      'Honda[N-BOX:0]',
      'Suzuki[Jimny:0]',
      'toyota[Aqua:0, vitz:0]',
    ]);
  });

  test(`o teto é de ${LIMITE_DA_LISTA_DE_MODELOS} linhas: com ${LIMITE_DA_LISTA_DE_MODELOS} modelos vêm todos e não cortada; com um a mais, vêm ${LIMITE_DA_LISTA_DE_MODELOS} e cortada`, async () => {
    expect(LIMITE_DA_LISTA_DE_MODELOS).toBe(500);
    const oficina = await oficinaNova();
    const { marcaId } = await resolver(oficina, 'Toyota', 'Serie 000');
    const semear = async (de: number, ate: number): Promise<void> => {
      const novos = Array.from(
        { length: ate - de },
        (_, i) => `Serie ${String(de + i).padStart(3, '0')}`,
      );
      await admin.query(
        `insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado)
         select $1, $2, n, f from unnest($3::text[], $4::text[]) as t (n, f)`,
        [oficina.id, marcaId, novos, novos.map(normalizarTexto)],
      );
    };
    await semear(1, 500);
    const noTeto = await listaDe(oficina.mecanico);
    expect(noTeto.cortada).toBe(false);
    expect(noTeto.marcas).toHaveLength(1);
    expect(noTeto.marcas[0]!.modelos).toHaveLength(500);
    await semear(500, 501);
    const acima = await listaDe(oficina.mecanico);
    expect(acima.cortada).toBe(true);
    expect(nomes(acima.marcas[0]!.modelos)).toEqual(nomes(noTeto.marcas[0]!.modelos));
  });

  test('pedido fora da forma é 400: valor que não é "incluir", parâmetro desconhecido e parâmetro repetido, nas duas leituras', async () => {
    const { oficina, ids } = await cenario();
    for (const trilha of ['/marcas-e-modelos', `/marcas-e-modelos/modelos/${ids.corolla}`]) {
      for (const consulta of [
        '?arquivados=sim',
        '?arquivados=',
        '?arquivados=incluir&arquivados=incluir',
        '?arquivados[x]=incluir',
        '?empresa_id=' + randomUUID(),
        '?termo=x',
      ]) {
        for (const sessao of [oficina.dono, oficina.mecanico]) {
          const resposta = await chamar('get', trilha + consulta, sessao);
          expect(resposta.status, trilha + consulta).toBe(400);
          expect(resposta.body, trilha + consulta).toEqual(DADO_INVALIDO);
        }
      }
    }
  });

  test('RG-001: o que a A cria, renomeia e arquiva não muda a lista da B, byte a byte; a B não abre modelo da A, e a contagem da B não soma veículo da A', async () => {
    const a = await oficinaNova();
    const b = await oficinaNova();
    const clienteDaB = await clienteNovo(b);
    await carroNovo(b, clienteDaB, { marca: 'Toyota', modelo: 'Corolla' });
    const listasDaB = async (): Promise<string[]> =>
      Promise.all(
        [
          [b.dono, ''],
          [b.dono, INCLUIR],
          [b.mecanico, ''],
        ].map(
          async ([sessao, consulta]) =>
            (await chamar('get', `/marcas-e-modelos${consulta}`, sessao!)).text,
        ),
      );
    const antes = await listasDaB();
    expect(resumo(JSON.parse(antes[0]!) as CorpoDaLista)).toEqual(['Toyota[Corolla:1]']);

    const clienteDaA = await clienteNovo(a);
    await carroNovo(a, clienteDaA, { marca: 'Toyota', modelo: 'Corolla' });
    await carroNovo(a, clienteDaA, { marca: 'Toyota', modelo: 'Corolla' });
    await carroNovo(a, clienteDaA, { marca: 'Lancia', modelo: 'Delta' });
    const daA = {
      toyota: (await linhaDe(a, 'marca', 'Toyota')).id,
      corolla: (await linhaDe(a, 'modelo', 'Corolla')).id,
      lancia: (await linhaDe(a, 'marca', 'Lancia')).id,
    };
    await renomeado(a, 'marca', daA.toyota, 'Toyota da A');
    await mudado(a, 'marca', daA.lancia, 'arquivar');
    await mudado(a, 'modelo', daA.corolla, 'arquivar');

    expect(await listasDaB()).toEqual(antes);
    for (const sessao of [b.dono, b.mecanico]) {
      const resposta = await abrirModelo(sessao, daA.corolla, INCLUIR);
      expect(resposta.status).toBe(404);
      expect(resposta.body).toEqual(NAO_ENCONTRADO);
    }
    // O controle: a A vê o que fez.
    expect(resumo(await listaDe(a.dono, INCLUIR))).toEqual([
      'Lancia(arq)[Delta:1]',
      'Toyota da A[Corolla(arq):2]',
    ]);
  });
});

test('a forma normalizada gravada é a da aplicação, em toda linha que este arquivo criou', async () => {
  for (const [tabela, normalizar] of [
    ['oficina.marca', normalizarTexto],
    ['oficina.modelo', normalizarTexto],
    ['oficina.motorizacao', normalizarMotorizacao],
  ] as const) {
    const { rows } = await admin.query<{ nome: string; forma: string }>(
      // As linhas semeadas por fora, com forma escolhida pelo teste, não contam.
      `select nome, nome_normalizado as forma from ${tabela}
        where nome not like 'Zeta Arq %' and nome not in ('Fora', 'SUZUKI JP', 'Renomeada', 'Suzuki do vencedor')`,
    );
    expect(rows.length).toBeGreaterThan(10);
    const erradas = rows.filter((linha) => normalizar(linha.nome) !== linha.forma);
    expect(erradas, tabela).toEqual([]);
  }
});

// ---------------------------------------------------------------------------
// Rodada de correção da Task 6: a segunda espera do renomear e o impasse a três
// ---------------------------------------------------------------------------

/**
 * O que cada nível precisa para pôr o balcão e o dono disputando um nome novo: a oficina já tem
 * Toyta / Corola / 1.5, o balcão cadastra um veículo cujo trio CRIA uma linha com o nome novo
 * naquele nível, e o dono renomeia a linha velha para esse mesmo nome.
 */
interface Disputa {
  readonly oficina: Oficina;
  readonly cliente: string;
  readonly nivel: Nivel;
  /** A linha velha, que o dono renomeia. */
  readonly velha: string;
  readonly nomeVelho: string;
  /** O nome novo como o dono o digita, e a forma dele. */
  readonly nomeNovo: string;
  readonly forma: string;
  /** O trio do balcão que cria a linha com o nome novo. */
  readonly trioNovo: { marca: string; modelo: string; motorizacao?: string };
  /** O trio do balcão que grava na linha velha, que já existe. */
  readonly trioVelho: { marca: string; modelo: string; motorizacao?: string };
  readonly atualiza: RegExp;
}

async function disputaEm(nivel: Nivel): Promise<Disputa> {
  const oficina = await oficinaNova();
  const cliente = await clienteNovo(oficina);
  const trio = await resolver(oficina, 'Toyta', 'Corola', '1.5');
  const comum = { oficina, cliente, nivel };
  if (nivel === 'marca') {
    return {
      ...comum,
      velha: trio.marcaId,
      nomeVelho: 'Toyta',
      nomeNovo: 'TOYOTA',
      forma: 'TOYOTA',
      trioNovo: { marca: 'Toyota', modelo: 'Corola' },
      trioVelho: { marca: 'Toyta', modelo: 'Corola' },
      atualiza: /update oficina\.marca set nome/,
    };
  }
  if (nivel === 'modelo') {
    return {
      ...comum,
      velha: trio.modeloId,
      nomeVelho: 'Corola',
      nomeNovo: 'COROLLA',
      forma: 'COROLLA',
      trioNovo: { marca: 'Toyta', modelo: 'Corolla' },
      trioVelho: { marca: 'Toyta', modelo: 'Corola' },
      atualiza: /update oficina\.modelo set nome/,
    };
  }
  return {
    ...comum,
    velha: trio.motorizacaoId!,
    nomeVelho: '1.5',
    nomeNovo: '1,6',
    forma: '1.6',
    trioNovo: { marca: 'Toyta', modelo: 'Corola', motorizacao: '1.6' },
    trioVelho: { marca: 'Toyta', modelo: 'Corola', motorizacao: '1.5' },
    atualiza: /update oficina\.motorizacao set nome/,
  };
}

const placaNova = (): string => {
  placas += 1;
  return `品川 500 あ ${String(placas).padStart(4, '0')}`;
};

const cadastrar = (
  disputa: Disputa,
  trio: Disputa['trioNovo'],
  placa: string,
): Promise<request.Response> =>
  disparar(
    chamar('post', '/veiculos', disputa.oficina.mecanico, {
      clienteId: disputa.cliente,
      placa,
      ...trio,
    }),
  );

interface Carro {
  id: string;
  modelo_id: string;
  motorizacao_id: string | null;
}

async function carrosDe(oficina: Oficina): Promise<Carro[]> {
  const { rows } = await admin.query<Carro>(
    `select id, modelo_id, motorizacao_id from oficina.veiculo where empresa_id = $1 order by id`,
    [oficina.id],
  );
  return rows;
}

/**
 * O relatório da Task 6 dizia que o renomear "trava uma linha só e não espera por mais nada". Não
 * é verdade, e este é o sentido da espera que faltava em teste: com a linha travada, a gravação do
 * nome novo entra no índice único e ESPERA o balcão que gravou, sem confirmar, uma linha com esse
 * nome. Os casos de "renomear EM CURSO ocupando o nome", acima, provam o sentido inverso.
 *
 * O balcão é a rota do veículo, parada na auditoria da linha que ela acabou de criar: gravou a
 * linha, ainda não gravou o veículo, não confirmou nada.
 */
describe('A tela do dono — o renomear espera, no índice único, o balcão que gravou o nome novo sem confirmar (RN-10-005 [INVIOLÁVEL])', () => {
  test.each(TRES_NIVEIS)(
    'o balcão CONFIRMA: o renomear, que estava parado na gravação do nome e seguro pelo balcão, sai 409 e não grava nada — %s',
    async (nivel) => {
      const disputa = await disputaEm(nivel);
      const { oficina } = disputa;
      let terminou = false;
      const { carro, resposta } = await comAuditoriaTravada(async () => {
        const carro = cadastrar(disputa, disputa.trioNovo, placaNova());
        await esperarParados(1);
        const balcao = await paradoEm(NA_AUDITORIA);
        const resposta = disparar(
          renomear(oficina.dono, nivel, disputa.velha, disputa.nomeNovo),
        ).finally(() => (terminou = true));
        await esperarParados(2);
        // Parado na gravação do nome — não na trava da linha, que ele já tem —, e quem o segura
        // é a transação do balcão.
        expect((await paradoEm(disputa.atualiza)).bloqueadores).toEqual([balcao.pid]);
        expect(terminou).toBe(false);
        return { carro, resposta };
      });
      const gravado = await carro;
      expect(gravado.status, JSON.stringify(gravado.body)).toBe(201);
      const recusada = await resposta;
      expect(recusada.status).toBe(409);
      expect(recusada.body).toEqual({
        codigo: 'MMO_NOME_REPETIDO',
        campo: 'nome',
        detalhes: { nivel },
        correlacao: expect.any(String),
      });
      // A linha velha ficou como estava, a do balcão é a única com a forma, e o veículo é dela.
      const linhas = (await catalogoDe(oficina))[nivel];
      expect(linhas.find((l) => l.id === disputa.velha)!.nome).toBe(disputa.nomeVelho);
      const nova = linhas.filter((l) => l.forma === disputa.forma);
      expect(nova).toHaveLength(1);
      expect(nova[0]!.id).not.toBe(disputa.velha);
      expect(await auditoriasDe(oficina, 'EDITAR')).toEqual([]);
      expect(await carrosDe(oficina)).toHaveLength(1);
    },
  );

  test.each(TRES_NIVEIS)(
    'o balcão DESFAZ (a placa dele já existe): o renomear que esperava segue, sai 200, e a linha renomeada é a única com o nome — %s',
    async (nivel) => {
      const disputa = await disputaEm(nivel);
      const { oficina } = disputa;
      // Um veículo já confirmado com a placa que o balcão vai repetir.
      const placa = placaNova();
      const primeiro = await cadastrar(disputa, disputa.trioVelho, placa);
      expect(primeiro.status, JSON.stringify(primeiro.body)).toBe(201);
      const { carro, resposta } = await comAuditoriaTravada(async () => {
        // O balcão cria a linha com o nome novo e para na auditoria dela; a recusa da placa só
        // vem depois, na gravação do veículo, e desfaz a linha junto.
        const carro = cadastrar(disputa, disputa.trioNovo, placa);
        await esperarParados(1);
        const balcao = await paradoEm(NA_AUDITORIA);
        const resposta = disparar(renomear(oficina.dono, nivel, disputa.velha, disputa.nomeNovo));
        await esperarParados(2);
        expect((await paradoEm(disputa.atualiza)).bloqueadores).toEqual([balcao.pid]);
        return { carro, resposta };
      });
      const recusado = await carro;
      expect(recusado.status).toBe(409);
      expect(recusado.body).toMatchObject({ codigo: 'VEI_PLACA_REPETIDA' });
      const aceita = await resposta;
      expect(aceita.status, JSON.stringify(aceita.body)).toBe(200);
      expect(aceita.body).toEqual({
        id: disputa.velha,
        nome: disputa.nomeNovo,
        arquivado: false,
        avisos: [],
      });
      const comAForma = (await catalogoDe(oficina))[nivel].filter((l) => l.forma === disputa.forma);
      expect(comAForma.map((l) => [l.id, l.nome])).toEqual([[disputa.velha, disputa.nomeNovo]]);
      expect(await auditoriasDe(oficina, 'EDITAR')).toHaveLength(1);
      expect(await carrosDe(oficina)).toHaveLength(1);
    },
  );
});

/**
 * O IMPASSE A TRÊS. Medido pela revisão da Task 6 com SQL cru, e aqui pelas rotas:
 *
 *   dono     renomeia a linha velha para o nome novo  → espera o balcão 2 (índice único do nome)
 *   balcão 1 grava veículo com a placa P na linha velha → espera o dono (chave estrangeira)
 *   balcão 2 criou a linha com o nome novo, e grava veículo com a MESMA placa P
 *                                                      → espera o balcão 1 (índice da placa)
 *
 * O PostgreSQL desfaz uma das três com `40P01`. Quem é a vítima depende de qual delas confere o
 * impasse primeiro (cada sessão confere uma vez, `deadlock_timeout` depois de começar a esperar):
 * na ordem deste teste é o dono, mas o teste não depende disso — trava o desfecho para as três.
 *
 * O que fica travado: uma das três recebe o erro genérico e não deixa nada; as outras duas
 * terminam como terminariam sem ela; e fica UM veículo com a placa, ligado a uma linha que existe.
 * Nenhum dado se perde. O impasse não é eliminado, de propósito (ver
 * docs/05-arquitetura/seguranca-e-multiempresa.md).
 */
describe('A tela do dono — o impasse a três entre o renomear e dois balcões com a mesma placa (medido, não eliminado)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Só observa: registra o código de erro do banco de cada transação que falha. */
  function errosDoBanco(): string[] {
    const codigos: string[] = [];
    const original = unidade.emTransacao.bind(unidade);
    vi.spyOn(unidade, 'emTransacao').mockImplementation(async (contexto, trabalho) => {
      try {
        return await original(contexto, trabalho);
      } catch (erro) {
        const codigo = (erro as { code?: unknown }).code;
        if (typeof codigo === 'string') codigos.push(codigo);
        throw erro;
      }
    });
    return codigos;
  }

  const INTERNO = { codigo: 'API_ERRO_INTERNO', correlacao: expect.any(String) };

  test.each(['modelo', 'motorizacao'] as const)(
    'fecha em %s: uma das três transações é desfeita com 40P01, as outras duas terminam, e fica um veículo só com a placa',
    async (nivel) => {
      const disputa = await disputaEm(nivel);
      const { oficina } = disputa;
      const placa = placaNova();
      const codigos = errosDoBanco();
      const pedidos = await comAuditoriaTravada(async () => {
        // Balcão 2: criou a linha com o nome novo e está parado na auditoria dela.
        const balcao2 = cadastrar(disputa, disputa.trioNovo, placa);
        await esperarParados(1);
        const segundo = await paradoEm(NA_AUDITORIA);
        // Dono: travou a linha velha e espera o balcão 2 no índice do nome.
        const dono = disparar(renomear(oficina.dono, nivel, disputa.velha, disputa.nomeNovo));
        await esperarParados(2);
        const renomeando = await paradoEm(disputa.atualiza);
        expect(renomeando.bloqueadores).toEqual([segundo.pid]);
        // Balcão 1: gravou o veículo com a placa P na linha velha, e a conferência da chave
        // estrangeira espera o dono.
        const balcao1 = cadastrar(disputa, disputa.trioVelho, placa);
        await esperarParados(3);
        expect((await paradoEm(/insert into oficina\.veiculo/)).bloqueadores).toEqual([
          renomeando.pid,
        ]);
        return { balcao1, balcao2, dono };
      });
      // Solta a auditoria: o balcão 2 vai gravar o veículo, esbarra na placa do balcão 1, e o
      // ciclo fecha.
      const balcao1 = await pedidos.balcao1;
      const balcao2 = await pedidos.balcao2;
      const dono = await pedidos.dono;

      // Houve impasse, um só, e nenhum outro erro de banco fora a recusa de índice que ele deixa.
      expect(codigos.filter((codigo) => codigo === '40P01')).toHaveLength(1);
      const situacoes = [balcao1.status, balcao2.status, dono.status];
      expect(situacoes.filter((s) => s === 500)).toHaveLength(1);

      const linhas = (await catalogoDe(oficina))[nivel];
      const velha = linhas.find((l) => l.id === disputa.velha)!;
      const carros = await carrosDe(oficina);
      const linhaDoCarro = (carro: Carro): string =>
        nivel === 'modelo' ? carro.modelo_id : carro.motorizacao_id!;
      // Um veículo só com a placa, sempre, e ligado a uma linha que existe.
      expect(carros).toHaveLength(1);
      expect(linhas.map((l) => l.id)).toContain(linhaDoCarro(carros[0]!));
      expect(await auditoriasDe(oficina, 'CRIAR')).toHaveLength(
        // cliente, e o trio inicial (três linhas), o veículo, e as linhas que ficaram a mais.
        1 + 3 + 1 + (linhas.length - 1),
      );

      if (dono.status === 500) {
        // A vítima é o renomear: nada dele ficou. O balcão 1 gravou na linha velha; o balcão 2
        // recebeu a recusa da placa, e a linha que ele tinha criado foi desfeita com ele.
        expect(dono.body).toEqual(INTERNO);
        expect(balcao1.status).toBe(201);
        expect(balcao2.status).toBe(409);
        expect(balcao2.body).toMatchObject({ codigo: 'VEI_PLACA_REPETIDA' });
        expect(linhas.map((l) => [l.id, l.nome])).toEqual([[disputa.velha, disputa.nomeVelho]]);
        expect(carros[0]!.id).toBe((balcao1.body as Corpo).id);
        expect(linhaDoCarro(carros[0]!)).toBe(disputa.velha);
        expect(await auditoriasDe(oficina, 'EDITAR')).toEqual([]);
      } else if (balcao1.status === 500) {
        // A vítima é o balcão 1: o balcão 2 gravou na linha nova, e o renomear foi recusado pelo
        // índice, porque o nome agora existe.
        expect(balcao1.body).toEqual(INTERNO);
        expect(balcao2.status).toBe(201);
        expect(dono.status).toBe(409);
        expect(dono.body).toMatchObject({ codigo: 'MMO_NOME_REPETIDO' });
        expect(velha.nome).toBe(disputa.nomeVelho);
        expect(linhas).toHaveLength(2);
        expect(carros[0]!.id).toBe((balcao2.body as Corpo).id);
        expect(linhaDoCarro(carros[0]!)).not.toBe(disputa.velha);
        expect(await auditoriasDe(oficina, 'EDITAR')).toEqual([]);
      } else {
        // A vítima é o balcão 2: a linha dele foi desfeita, o renomear passou, e o balcão 1
        // gravou na linha renomeada.
        expect(balcao2.body).toEqual(INTERNO);
        expect(balcao1.status).toBe(201);
        expect(dono.status).toBe(200);
        expect(linhas.map((l) => [l.id, l.nome])).toEqual([[disputa.velha, disputa.nomeNovo]]);
        expect(carros[0]!.id).toBe((balcao1.body as Corpo).id);
        expect(linhaDoCarro(carros[0]!)).toBe(disputa.velha);
        expect(await auditoriasDe(oficina, 'EDITAR')).toHaveLength(1);
      }
    },
  );

  test.each([
    ['o modelo dele já existe', 'Corola', /insert into plataforma\.auditoria/],
    ['o modelo dele é novo', 'Yaris', /insert into oficina\.modelo /],
  ] as const)(
    'NÃO fecha em marca, porque o veículo não tem chave para a marca: os mesmos três, com a mesma placa, e nenhum 40P01 — %s',
    async (_caso, modeloDoBalcao1, paraEm) => {
      const disputa = await disputaEm('marca');
      const { oficina } = disputa;
      const placa = placaNova();
      const codigos = errosDoBanco();
      const pedidos = await comAuditoriaTravada(async () => {
        const balcao2 = cadastrar(disputa, disputa.trioNovo, placa);
        await esperarParados(1);
        const segundo = await paradoEm(NA_AUDITORIA);
        const dono = disparar(renomear(oficina.dono, 'marca', disputa.velha, disputa.nomeNovo));
        await esperarParados(2);
        const renomeando = await paradoEm(disputa.atualiza);
        expect(renomeando.bloqueadores).toEqual([segundo.pid]);
        const balcao1 = cadastrar(disputa, { marca: 'Toyta', modelo: modeloDoBalcao1 }, placa);
        await esperarParados(3);
        const terceiro = (await paradosCom()).filter(
          (p) => p.pid !== segundo.pid && p.pid !== renomeando.pid,
        );
        expect(terceiro).toHaveLength(1);
        expect(terceiro[0]!.consulta).toMatch(paraEm);
        return { balcao1, balcao2, dono };
      });
      const balcao1 = await pedidos.balcao1;
      const balcao2 = await pedidos.balcao2;
      const dono = await pedidos.dono;
      expect(codigos).not.toContain('40P01');
      const situacoes = [balcao1.status, balcao2.status, dono.status];
      expect(situacoes).not.toContain(500);
      // Um balcão grava, o outro recebe a recusa da placa; o dono recebe 200 ou a recusa do nome.
      expect([balcao1.status, balcao2.status].sort()).toEqual([201, 409]);
      expect(await carrosDe(oficina)).toHaveLength(1);
      const marcas = (await catalogoDe(oficina)).marca;
      if (balcao2.status === 201) {
        expect(dono.status).toBe(409);
        expect(marcas.map((m) => m.nome).sort()).toEqual(['Toyota', 'Toyta']);
      } else {
        expect(dono.status).toBe(200);
        expect(marcas.map((m) => [m.id, m.nome])).toEqual([[disputa.velha, disputa.nomeNovo]]);
      }
    },
  );
});
