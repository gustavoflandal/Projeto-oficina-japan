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
    expect(rotas).toEqual(['get /marcas-e-modelos/sugestoes']);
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
