/**
 * Backend do veículo (DOC-03), contra PostgreSQL real e pela mesma montagem do processo: a guarda
 * global, o filtro de erro e as rotas são os de produção. Nenhuma rota de ensaio.
 *
 * Os cenários do DOC-03 §5 estão transcritos com o nome que têm lá (skill testes-gherkin), cada um
 * com o ID da regra. Depois deles vêm as coisas em que esta parte pode errar feio:
 * 1. placa repetida por concorrência (RN-03-003): só o índice sobre a forma normalizada segura;
 * 2. rota que grava sem a marca da sessão (ADR-0026) ou que arquiva sem ser o dono (ADR-0020) —
 *    medido sobre as rotas que o Express atende, e não sobre uma lista escrita à mão;
 * 3. ano e quilometragem com fração (RG-002);
 * 4. arquivado voltando pela porta dos fundos (foco de revisão 4).
 *
 * CAD-2A (DOC-10): o veículo aponta para marca, modelo e motorização cadastrados. Os cenários do
 * DOC-10 §5 que passam pelo cadastro de veículo estão no fim, com o nome que têm lá, seguidos de:
 * 5. trocar o modelo de um veículo que já tem motorização (foco de revisão 1 do plano da CAD-2A);
 * 6. a corrida de ponta a ponta por um nome novo, com dois veículos e disputa real: quem perde
 *    espera a transação inteira de quem ganhou, e cria a linha se quem ganhou cair.
 *
 * "Vencido" depende do dia: todo teste que o afirma fixa o relógio (só o `Date`), e as sessões são
 * emitidas já dentro dele.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import request from 'supertest';
import { AplicacaoModule } from '../../src/aplicacao.module';
import { montarAplicacao } from '../../src/aplicacao';
import { ClienteRepositorio } from '../../src/cadastro/cliente.repositorio';
import { MarcasEModelosRepositorio } from '../../src/cadastro/marcas-e-modelos.repositorio';
import {
  MarcasEModelosService,
  TENTATIVAS_DE_ACHAR_OU_CRIAR,
} from '../../src/cadastro/marcas-e-modelos.service';
import { Transacao } from '../../src/banco/unidade-de-trabalho';
import { VeiculoRepositorio } from '../../src/cadastro/veiculo.repositorio';
import { carregarConfiguracao, Configuracao } from '../../src/config/configuracao';
import { POOL_BANCO } from '../../src/infra/infra.module';
import type { Papel } from '../../src/seguranca/declaracoes';
import { emitirTokenDeAcesso } from '../../src/seguranca/token';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { cabecalhoDaMarca } from './apoio/marca-de-sessao';
import { derrubarPapeisDescartaveis, nomeDePapelDescartavel } from './apoio/papeis-de-teste';
import { HASH_DE_TESTE, semearModelo, semearOficina } from './apoio/semeadura';

const NOME_DO_BANCO = 'oficina_teste_veiculo';

/** Sorteados a cada execução: nenhuma credencial fixa no repositório (RG-015). */
const SEGREDO_DO_TOKEN = randomBytes(32).toString('hex');
const SENHA_DO_BANCO = randomBytes(24).toString('hex');

let banco: BancoMigrado;
let admin: Pool;
let aplicacao: INestApplication;
let configuracao: Configuracao;
let papelDaApi: string;
/** As linhas do registro de execução: é só nele que aparece o requisito de cada recusa. */
const registroDeExecucao: string[] = [];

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

type Corpo = Record<string, unknown>;
type Verbo = 'get' | 'post' | 'patch' | 'put' | 'delete';

function chamar(verbo: Verbo, trilha: string, sessao: string, corpo?: unknown) {
  const pedido = request(aplicacao.getHttpServer())[verbo](trilha).set('Cookie', sessao);
  if (verbo !== 'get') void pedido.set(cabecalhoDaMarca(sessao, SEGREDO_DO_TOKEN));
  return corpo === undefined ? pedido : pedido.send(corpo as object);
}

interface Ficha {
  id: string;
  placa: string;
  marca: string;
  modelo: string;
  motorizacao: string | null;
  cliente: { id: string; nome: string; arquivado: boolean };
  ano: number | null;
  quilometragem: number | null;
  vencimentoShaken: string | null;
  vencido: boolean;
  observacao: string | null;
  arquivado: boolean;
}
type Gravado = Ficha & { avisos: string[] };
type Item = Pick<
  Ficha,
  'id' | 'placa' | 'marca' | 'modelo' | 'cliente' | 'vencimentoShaken' | 'vencido'
>;

/** A marca e o modelo de quem não diz outro. */
const TOYOTA_COROLLA = { marca: 'Toyota', modelo: 'Corolla' } as const;
/**
 * O mesmo, para o `PATCH`: na edição os três andam juntos, e a motorização vem dita, ainda que
 * nula. É o que o formulário manda quando regrava a ficha inteira.
 */
const TRIO_COROLLA = { ...TOYOTA_COROLLA, motorizacao: null } as const;

async function clienteNovo(oficina: Oficina, nome = 'Gustavo Silva'): Promise<string> {
  const resposta = await chamar('post', '/clientes', oficina.dono, { nome });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
  return (resposta.body as { id: string }).id;
}

/** Cadastra pela rota e exige o 201: semeadura que falha calada estragaria o cenário seguinte. */
async function cadastrar(sessao: string, corpo: Corpo): Promise<Gravado> {
  const resposta = await chamar('post', '/veiculos', sessao, { ...TOYOTA_COROLLA, ...corpo });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
  return resposta.body as Gravado;
}

async function editar(sessao: string, id: string, corpo: Corpo): Promise<Gravado> {
  const resposta = await chamar('patch', `/veiculos/${id}`, sessao, corpo);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as Gravado;
}

async function abrir(sessao: string, id: string): Promise<Ficha> {
  const resposta = await chamar('get', `/veiculos/${id}`, sessao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return resposta.body as Ficha;
}

async function listar(sessao: string, busca?: string): Promise<Item[]> {
  const trilha = busca === undefined ? '/veiculos' : `/veiculos?busca=${encodeURIComponent(busca)}`;
  const resposta = await chamar('get', trilha, sessao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return (resposta.body as { veiculos: Item[] }).veiculos;
}

const placas = (itens: readonly { placa: string }[]): string[] => itens.map((i) => i.placa);

async function arquivar(sessao: string, tipo: 'veiculos' | 'clientes', id: string): Promise<void> {
  const resposta = await chamar('post', `/${tipo}/${id}/arquivar`, sessao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
}

async function contar(empresaId: string): Promise<number> {
  const { rows } = await admin.query<{ n: number }>(
    'select count(*)::int as n from oficina.veiculo where empresa_id = $1',
    [empresaId],
  );
  return rows[0]!.n;
}

/**
 * As tabelas inteiras, por fora da RLS: o que um pedido recusado não pode mudar. O catálogo entra
 * porque a gravação do veículo cria marca, modelo e motorização na mesma transação: pedido
 * recusado que deixasse uma dessas linhas para trás apareceria aqui.
 */
async function retrato(): Promise<unknown> {
  const { rows } = await admin.query(
    `select (select json_agg(v order by v.id) from oficina.veiculo v) as veiculos,
            (select json_agg(m order by m.id) from oficina.marca m) as marcas,
            (select json_agg(m order by m.id) from oficina.modelo m) as modelos,
            (select json_agg(m order by m.id) from oficina.motorizacao m) as motorizacoes,
            (select count(*)::int from plataforma.auditoria) as auditoria`,
  );
  return rows[0];
}

/** O catálogo da oficina, por fora da RLS, em texto: "Marca", "Marca/Modelo", "Marca/Modelo/Motor". */
async function catalogoDe(
  empresaId: string,
): Promise<{ marcas: string[]; modelos: string[]; motorizacoes: string[] }> {
  const { rows } = await admin.query<{
    marcas: string[];
    modelos: string[];
    motorizacoes: string[];
  }>(
    `select
       coalesce((select array_agg(ma.nome order by ma.nome_normalizado, ma.id)
                   from oficina.marca ma where ma.empresa_id = $1), '{}') as marcas,
       coalesce((select array_agg(ma.nome || '/' || mo.nome
                                  order by ma.nome_normalizado, mo.nome_normalizado, mo.id)
                   from oficina.modelo mo join oficina.marca ma on ma.id = mo.marca_id
                  where mo.empresa_id = $1), '{}') as modelos,
       coalesce((select array_agg(ma.nome || '/' || mo.nome || '/' || mt.nome
                                  order by ma.nome_normalizado, mo.nome_normalizado,
                                           mt.nome_normalizado, mt.id)
                   from oficina.motorizacao mt
                   join oficina.modelo mo on mo.id = mt.modelo_id
                   join oficina.marca ma on ma.id = mo.marca_id
                  where mt.empresa_id = $1), '{}') as motorizacoes`,
    [empresaId],
  );
  return rows[0]!;
}

/** Para onde o veículo aponta, lido por fora da RLS. */
async function vinculoDe(veiculoId: string): Promise<{
  modeloId: string;
  motorizacaoId: string | null;
  marcaId: string;
  daOficina: string;
}> {
  const { rows } = await admin.query<{
    modeloId: string;
    motorizacaoId: string | null;
    marcaId: string;
    daOficina: string;
  }>(
    `select v.modelo_id as "modeloId", v.motorizacao_id as "motorizacaoId",
            mo.marca_id as "marcaId", mo.empresa_id::text as "daOficina"
       from oficina.veiculo v join oficina.modelo mo on mo.id = v.modelo_id
      where v.id = $1`,
    [veiculoId],
  );
  return rows[0]!;
}

/** A auditoria da oficina desde a linha dada, por fora da RLS. */
async function auditoriaDe(empresaId: string, depoisDe = 0): Promise<AuditoriaLida[]> {
  const { rows } = await admin.query<AuditoriaLida>(
    `select id::int as id, entidade, entidade_id as "entidadeId", acao, requisito,
            autor_id as "autorId", antes, depois
       from plataforma.auditoria where empresa_id = $1 and id > $2 order by id`,
    [empresaId, depoisDe],
  );
  return rows;
}
interface AuditoriaLida {
  id: number;
  entidade: string;
  entidadeId: string;
  acao: string;
  requisito: string;
  autorId: string | null;
  antes: unknown;
  depois: unknown;
}
const ultimaAuditoria = async (empresaId: string): Promise<number> =>
  (await auditoriaDe(empresaId)).at(-1)?.id ?? 0;

async function sugestoes(sessao: string, consulta: string): Promise<string[]> {
  const resposta = await chamar('get', `/marcas-e-modelos/sugestoes?${consulta}`, sessao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  return (resposta.body as { sugestoes: { nome: string }[] }).sugestoes.map((s) => s.nome);
}

const erro = (codigo: string, campo?: string, detalhes?: Record<string, unknown>) => ({
  codigo,
  ...(campo === undefined ? {} : { campo }),
  ...(detalhes === undefined ? {} : { detalhes }),
  correlacao: expect.any(String),
});

function requisitoDaRecusa(corpo: unknown): string | undefined {
  const { correlacao } = corpo as { correlacao: string };
  const linhas = registroDeExecucao.filter((linha) => linha.includes(correlacao));
  return /requisito=(\S+)/.exec(linhas.join('\n'))?.[1];
}

/** Meio-dia de 10/03/2026 em Tóquio. */
const MEIO_DIA = '2026-03-10T12:00:00+09:00';

/** Fixa só o `Date`: temporizador de verdade continua, para a rede e o banco andarem. */
function fixarRelogio(instante: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instante));
}

/** As rotas de veículo que o Express atende. É daqui que as varreduras saem. */
function rotasDeVeiculo(): { verbo: Verbo; trilha: string }[] {
  interface Camada {
    route?: { path: string; methods: Record<string, boolean> };
  }
  const express = aplicacao.getHttpAdapter().getInstance() as { _router: { stack: Camada[] } };
  return express._router.stack
    .filter((camada) => camada.route?.path.toLowerCase().startsWith('/veiculos'))
    .flatMap((camada) =>
      Object.keys(camada.route!.methods).map((metodo) => ({
        verbo: metodo as Verbo,
        trilha: camada.route!.path,
      })),
    );
}

/** Uma sessão da API parada numa trava: em que tipo de trava, e por causa de quem. */
interface Espera {
  pid: number;
  /** `relation`: a trava da tabela. `transactionid`: o fim da transação de outra sessão. */
  tipo: string;
  /** A tabela esperada, quando a trava é de tabela. */
  tabela: string | null;
  /** As sessões que seguram o que esta espera (`pg_blocking_pids`). */
  bloqueadores: number[];
}

/** As sessões da API que estão esperando trava, lidas do servidor — não se conta tempo. */
async function esperasDaApi(): Promise<Espera[]> {
  const { rows } = await admin.query<Espera>(
    `select a.pid, l.locktype as tipo,
            case when l.locktype = 'relation' then l.relation::regclass::text end as tabela,
            pg_blocking_pids(a.pid) as bloqueadores
       from pg_stat_activity a
       join pg_locks l on l.pid = a.pid and not l.granted
      where a.datname = current_database() and a.usename = $1
      order by a.pid`,
    [papelDaApi],
  );
  return rows;
}

/** Espera o servidor chegar ao estado pedido, ou falha dizendo em que estado ele ficou. */
async function ateQue(
  descricao: string,
  chegou: (esperas: Espera[]) => boolean,
): Promise<Espera[]> {
  let esperas: Espera[] = [];
  for (let tentativa = 0; tentativa < 800; tentativa += 1) {
    esperas = await esperasDaApi();
    if (chegou(esperas)) return esperas;
    await new Promise((resolver) => setTimeout(resolver, 10));
  }
  throw new Error(`${descricao}: o servidor ficou em ${JSON.stringify(esperas)}`);
}

const naTabelaDoVeiculo = (e: Espera): boolean =>
  e.tipo === 'relation' && e.tabela === 'oficina.veiculo';
const naTransacaoDeOutro = (e: Espera): boolean => e.tipo === 'transactionid';

/**
 * Dispara os pedidos com a tabela travada contra escrita (e livre para leitura e `for update`), e
 * só solta quando TODOS estão parados. Assim não há sorte: quem confere em aplicação e depois
 * grava já fez a conferência, todos juntos, antes de qualquer um gravar.
 *
 * `esperado` diz ONDE cada um tem de estar parado, e não só quantos: `naTabela` é quem chegou à
 * gravação do veículo; `naTransacao` é quem está dentro de `resolverTrio`, esperando o fim da
 * transação de quem criou primeiro a marca, o modelo ou a motorização. Sem dizer, todos têm de
 * estar na gravação do veículo — é o que o caso da placa repetida precisa.
 */
async function aoMesmoTempo(
  pedidos: (() => request.Test)[],
  esperado: { naTabela: number; naTransacao: number } = {
    naTabela: pedidos.length,
    naTransacao: 0,
  },
): Promise<request.Response[]> {
  const travador = await admin.connect();
  let respostas: Promise<request.Response>[] = [];
  try {
    await travador.query('begin');
    await travador.query('lock table oficina.veiculo in share row exclusive mode');
    // `then` é o que dispara o pedido do supertest.
    respostas = pedidos.map((pedido) => pedido().then((resposta) => resposta));
    const contagem = (esperas: Espera[]) => ({
      naTabela: esperas.filter(naTabelaDoVeiculo).length,
      naTransacao: esperas.filter(naTransacaoDeOutro).length,
    });
    const esperas = await ateQue('os pedidos não chegaram juntos à gravação', (lidas) => {
      const { naTabela, naTransacao } = contagem(lidas);
      return naTabela === esperado.naTabela && naTransacao === esperado.naTransacao;
    });
    expect(contagem(esperas)).toEqual(esperado);
  } finally {
    await travador.query('rollback');
    travador.release();
  }
  return Promise.all(respostas);
}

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
  const guardar = (mensagem: unknown): void => void registroDeExecucao.push(String(mensagem));
  aplicacao = await montarAplicacao(AplicacaoModule.com(configuracao), configuracao, {
    log: guardar,
    warn: guardar,
    error: guardar,
  });
  await aplicacao.listen(0, '127.0.0.1');
});

afterAll(async () => {
  vi.useRealTimers();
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

afterEach(() => {
  vi.useRealTimers();
});

describe('Premissas do teste', () => {
  test('a API conecta com papel comum: a RLS vale para ela', async () => {
    const { rows } = await aplicacao.get<Pool>(POOL_BANCO).query(
      `select session_user::text as papel, rolsuper, rolbypassrls
           from pg_roles where rolname = session_user`,
    );
    expect(rows).toEqual([{ papel: papelDaApi, rolsuper: false, rolbypassrls: false }]);
  });
});

// ---------------------------------------------------------------------------
// Os cenários do DOC-03 §5, com o nome que têm lá
// ---------------------------------------------------------------------------

describe('DOC-03 §5 — cenários', () => {
  /** Cadastra a primeira e exige que a segunda, escrita de outro jeito, seja recusada. */
  async function recusaSegunda(primeira: string, segunda: string): Promise<void> {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const existente = await cadastrar(oficina.dono, { placa: primeira, clienteId });
    const resposta = await chamar('post', '/veiculos', oficina.dono, {
      placa: segunda,
      clienteId,
      marca: 'Honda',
      modelo: 'Fit',
    });
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(409);
    expect(resposta.body).toEqual(erro('VEI_PLACA_REPETIDA', 'placa', { veiculo: existente.id }));
    expect(requisitoDaRecusa(resposta.body)).toBe('RN-03-003');
    expect(await contar(oficina.id)).toBe(1);
  }

  /** Grava e devolve os avisos. */
  async function avisosDe(placa: string): Promise<string[]> {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    return (await cadastrar(oficina.dono, { placa, clienteId })).avisos;
  }

  // RN-03-003
  test('recusar placa repetida escrita de outro jeito', async () => {
    await recusaSegunda('品川 300 あ 12-34', '品川300あ1234');
  });

  // RN-03-003
  test('placa de veículo arquivado continua ocupada', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const antigo = await cadastrar(oficina.dono, { placa: '品川 300 あ 12-34', clienteId });
    await arquivar(oficina.dono, 'veiculos', antigo.id);
    const resposta = await chamar('post', '/veiculos', oficina.mecanico, {
      placa: '品川 300 あ 12-34',
      clienteId,
      ...TOYOTA_COROLLA,
    });
    expect(resposta.status).toBe(409);
    // Código próprio, e o identificador para a tela levar até quem desarquivar.
    expect(resposta.body).toEqual(erro('VEI_PLACA_DE_ARQUIVADO', 'placa', { veiculo: antigo.id }));
    expect(await contar(oficina.id)).toBe(1);
  });

  // RN-03-005
  test('aceitar placa de região em hiragana sem avisar', async () => {
    expect(await avisosDe('なにわ 500 た 12-34')).toEqual([]);
  });

  // RN-03-005
  test('aceitar classificação com letra sem avisar', async () => {
    expect(await avisosDe('品川 3A0 さ 1234')).toEqual([]);
  });

  // RN-03-003
  test('número preenchido com ponto é a mesma placa', async () => {
    await recusaSegunda('品川 300 あ 12', '品川 300 あ ・・12');
  });

  // RN-03-002
  test('recusar placa que é só separador', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    for (const placa of ['・・', '-', '\u3000', '', '\u200B']) {
      const resposta = await chamar('post', '/veiculos', oficina.dono, {
        placa,
        clienteId,
        ...TOYOTA_COROLLA,
      });
      expect(resposta.status, JSON.stringify(placa)).toBe(422);
      expect((resposta.body as { campo: string }).campo).toBe('placa');
      expect(requisitoDaRecusa(resposta.body)).toBe('RN-03-002');
    }
    expect(await contar(oficina.id)).toBe(0);
  });

  // RN-03-003
  test('as duas grafias de 袖ケ浦 são a mesma placa', async () => {
    await recusaSegunda('袖ヶ浦 300 さ 12-34', '袖ケ浦 300 さ 12-34');
  });

  // RN-03-003
  test('travessão do teclado japonês não cria placa nova', async () => {
    await recusaSegunda('品川 300 あ 12-34', '品川300あ12―34');
  });

  // RN-03-005
  test('aceitar região com katakana no meio sem avisar', async () => {
    expect(await avisosDe('袖ヶ浦 300 さ 12-34')).toEqual([]);
  });

  // RN-03-005
  test('aceitar letra latina na posição do uso sem avisar', async () => {
    expect(await avisosDe('横浜 300 Y 12-34')).toEqual([]);
  });

  // RN-03-005 [INVIOLÁVEL]: avisa e grava.
  test('aceitar placa provisória com aviso', async () => {
    expect(await avisosDe('仮 12345')).toEqual(['VEI_PLACA_NAO_PARECE_JAPONESA']);
  });

  // RN-03-004
  test('exibir a placa como foi digitada', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    for (const placa of ['品川 300 あ 12-34', 'abc-ｄｅｆ　１２']) {
      const gravado = await cadastrar(oficina.dono, { placa, clienteId });
      expect((await abrir(oficina.dono, gravado.id)).placa).toBe(placa);
    }
  });

  // RN-03-002
  test('recusar veículo sem cliente', async () => {
    const oficina = await oficinaNova();
    for (const extra of [{}, { clienteId: null }, { clienteId: '  ' }]) {
      const resposta = await chamar('post', '/veiculos', oficina.dono, {
        placa: '品川 300 あ 12-34',
        ...TOYOTA_COROLLA,
        ...extra,
      });
      expect(resposta.status).toBe(422);
      expect(resposta.body).toEqual(erro('VEI_CLIENTE_OBRIGATORIO', 'clienteId'));
    }
    expect(await contar(oficina.id)).toBe(0);
  });

  // RN-03-008
  test('shaken que vence hoje não está vencido', async () => {
    fixarRelogio(MEIO_DIA);
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    await cadastrar(oficina.dono, { placa: 'H 1', clienteId, vencimentoShaken: '2026-03-10' });
    const [item] = await listar(oficina.dono);
    expect(item).toMatchObject({ vencimentoShaken: '2026-03-10', vencido: false });
  });

  // RN-03-008
  test('aceitar shaken já vencido', async () => {
    fixarRelogio(MEIO_DIA);
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    await cadastrar(oficina.dono, { placa: 'V 1', clienteId, vencimentoShaken: '2026-01-15' });
    const [item] = await listar(oficina.dono);
    expect(item).toMatchObject({ vencimentoShaken: '2026-01-15', vencido: true });
  });

  // RN-03-009
  test('avisar quilometragem que andou para trás', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, {
      placa: 'K 1',
      clienteId,
      quilometragem: 82000,
    });
    const gravado = await editar(oficina.mecanico, veiculo.id, { quilometragem: 8200 });
    expect(gravado.avisos).toEqual(['VEI_QUILOMETRAGEM_MENOR']);
    expect((await abrir(oficina.dono, veiculo.id)).quilometragem).toBe(8200);
  });

  // RN-03-006 [INVIOLÁVEL]
  test('recusar quilometragem fracionada', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, {
      placa: 'F 1',
      clienteId,
      quilometragem: 82000,
    });
    const resposta = await chamar('patch', `/veiculos/${veiculo.id}`, oficina.dono, {
      quilometragem: '82000,5',
    });
    expect(resposta.status).toBe(422);
    expect(resposta.body).toEqual(erro('VEI_QUILOMETRAGEM_INVALIDA', 'quilometragem'));
    expect((await abrir(oficina.dono, veiculo.id)).quilometragem).toBe(82000);
  });

  // RN-03-013 [INVIOLÁVEL]. O histórico (ordem de serviço) ainda não existe: o que se afirma é
  // que trocar o dono mantém o MESMO registro de veículo, que é onde o histórico vai se pendurar.
  test('trocar o dono do carro sem perder o histórico', async () => {
    const oficina = await oficinaNova();
    const gustavo = await clienteNovo(oficina, 'Gustavo Silva');
    const yamada = await clienteNovo(oficina, '山田太郎');
    const veiculo = await cadastrar(oficina.dono, {
      placa: 'T 1',
      clienteId: gustavo,
      quilometragem: 100,
    });
    const gravado = await editar(oficina.mecanico, veiculo.id, { clienteId: yamada });
    expect(gravado).toMatchObject({
      id: veiculo.id,
      placa: 'T 1',
      quilometragem: 100,
      cliente: { id: yamada, nome: '山田太郎', arquivado: false },
    });
    expect(await contar(oficina.id)).toBe(1);
  });

  // RN-03-010 [INVIOLÁVEL]
  test('não existe apagar veículo', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'D 1', clienteId });
    expect(rotasDeVeiculo().filter((rota) => rota.verbo === 'delete')).toEqual([]);
    const resposta = await chamar('delete', `/veiculos/${veiculo.id}`, oficina.dono);
    expect(resposta.status).toBe(404);
    expect(await contar(oficina.id)).toBe(1);
    // O banco também não deixa: o papel da aplicação não tem o privilégio.
    const { rows } = await aplicacao
      .get<Pool>(POOL_BANCO)
      .query(`select has_table_privilege('oficina.veiculo', 'delete') as pode`);
    expect(rows).toEqual([{ pode: false }]);
  });

  // RN-03-011 [INVIOLÁVEL]
  test('mecânico não arquiva veículo', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.mecanico, { placa: 'M 1', clienteId });
    const resposta = await chamar('post', `/veiculos/${veiculo.id}/arquivar`, oficina.mecanico);
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual(erro('SEG_SEM_PERMISSAO'));
    expect((await abrir(oficina.dono, veiculo.id)).arquivado).toBe(false);
  });

  // RN-03-001 [INVIOLÁVEL]
  test('consulta sem contexto de oficina falha', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'S 1', clienteId });
    const repositorio = aplicacao.get(VeiculoRepositorio);
    const semContexto = aplicacao.get<Pool>(POOL_BANCO);
    const falha = /unrecognized configuration parameter|invalid input syntax for type uuid: ""/;
    await expect(
      repositorio.buscar(semContexto, oficina.id, veiculo.id, '2026-01-01'),
    ).rejects.toThrow(falha);
    await expect(
      repositorio.listar(
        semContexto,
        oficina.id,
        {},
        {
          hoje: '2026-01-01',
          limite: 10,
          incluirClientesArquivados: false,
          mostrarClienteArquivado: false,
          incluirArquivados: false,
        },
      ),
    ).rejects.toThrow(falha);
  });
});

// ---------------------------------------------------------------------------
// 1. RN-03-003 [INVIOLÁVEL]: placa única sob concorrência, pela forma normalizada
// ---------------------------------------------------------------------------

/** Oito jeitos de escrever o mesmo carro. */
const O_MESMO_CARRO = [
  '品川 300 あ ・・12',
  '品川300あ12',
  '品川３００あ１２',
  '品川　300　あ　12',
  '品川 300 あ -12',
  '品川300あ―12',
  '品川300あ\u200B12',
  '品川300あ1ー2',
];

describe('Placa repetida por concorrência (foco de revisão 5)', () => {
  test('o índice é único, inteiro (não parcial) e sobre a forma normalizada', async () => {
    const { rows } = await admin.query<{ indexdef: string }>(
      `select indexdef from pg_indexes
        where schemaname = 'oficina' and indexname = 'veiculo_placa_unica_por_oficina'`,
    );
    expect(rows.map((linha) => linha.indexdef)).toEqual([
      'CREATE UNIQUE INDEX veiculo_placa_unica_por_oficina ON oficina.veiculo ' +
        'USING btree (empresa_id, placa_normalizada)',
    ]);
  });

  test('oito cadastros do mesmo carro ao mesmo tempo, cada um escrito de um jeito: grava um', async () => {
    const oficina = await oficinaNova();
    // Um cliente por pedido: a trava do cliente não pode ser o que os põe em fila.
    const clientes: string[] = [];
    for (let i = 0; i < O_MESMO_CARRO.length; i += 1) clientes.push(await clienteNovo(oficina));
    // E a marca e o modelo já no catálogo, pelo mesmo motivo: se fossem novos, o primeiro pedido
    // os criaria e os outros sete ficariam em fila dentro de `resolverTrio`, um atrás do outro —
    // e não seria o índice da placa a segurar. Com o catálogo pronto, os oito chegam juntos à
    // gravação do veículo, e `aoMesmoTempo` exige exatamente isso: oito parados na tabela.
    await semearModelo(admin, oficina.id, TOYOTA_COROLLA.marca, TOYOTA_COROLLA.modelo);
    const respostas = await aoMesmoTempo(
      O_MESMO_CARRO.map(
        (placa, i) => () =>
          chamar('post', '/veiculos', oficina.dono, {
            placa,
            clienteId: clientes[i],
            ...TOYOTA_COROLLA,
          }),
      ),
    );
    expect(respostas.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
    const gravado = respostas.find((r) => r.status === 201)!.body as { id: string };
    for (const recusada of respostas.filter((r) => r.status === 409)) {
      expect(recusada.body).toEqual(erro('VEI_PLACA_REPETIDA', 'placa', { veiculo: gravado.id }));
    }
    expect(await contar(oficina.id)).toBe(1);
  });

  test('duas edições ao mesmo tempo para a mesma placa: uma passa, a outra é recusada', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const um = await cadastrar(oficina.dono, { placa: 'E 1', clienteId });
    const dois = await cadastrar(oficina.dono, { placa: 'E 2', clienteId });
    const respostas = await aoMesmoTempo([
      () => chamar('patch', `/veiculos/${um.id}`, oficina.dono, { placa: '品川 300 あ 99-99' }),
      () => chamar('patch', `/veiculos/${dois.id}`, oficina.dono, { placa: '品川300あ9999' }),
    ]);
    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
    const { rows } = await admin.query(
      `select count(*)::int as n from oficina.veiculo
        where empresa_id = $1 and placa_normalizada = '品川300あ9999'`,
      [oficina.id],
    );
    expect(rows).toEqual([{ n: 1 }]);
  });

  test('outra oficina cadastra a mesma placa, e regravar a própria placa não é repetição', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    const clienteDaA = await clienteNovo(a);
    const daA = await cadastrar(a.dono, { placa: '品川 300 あ 12-34', clienteId: clienteDaA });
    await cadastrar(b.dono, { placa: '品川 300 あ 12-34', clienteId: await clienteNovo(b) });
    const regravado = await editar(a.dono, daA.id, { placa: '品川300あ1234' });
    expect(regravado.placa).toBe('品川300あ1234');
  });
});

// ---------------------------------------------------------------------------
// 2. Nenhuma rota de veículo escapa da marca da sessão nem do papel
// ---------------------------------------------------------------------------

describe('Toda rota de veículo, lida do Express', () => {
  const corpoValido = (clienteId: string) => ({
    placa: `Z ${randomUUID().slice(0, 8)}`,
    ...TRIO_COROLLA,
    clienteId,
  });

  async function montar() {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const { id } = await cadastrar(oficina.dono, { placa: 'R 1', clienteId });
    const queGravam = rotasDeVeiculo().filter((r) => r.verbo !== 'get');
    // Guarda contra varredura que não acha nada: criar, editar, arquivar e desarquivar.
    expect(queGravam.length).toBeGreaterThanOrEqual(4);
    return { oficina, clienteId, id, queGravam };
  }

  test('toda rota que grava recusa sem a marca (401), e nada muda', async () => {
    const { oficina, clienteId, id, queGravam } = await montar();
    const antes = await retrato();
    for (const { verbo, trilha } of queGravam) {
      const resposta = await request(aplicacao.getHttpServer())
        [verbo](trilha.replace(':id', id))
        .set('Cookie', oficina.dono)
        .send(corpoValido(clienteId));
      expect(resposta.status, `${verbo} ${trilha}`).toBe(401);
      expect(resposta.body, `${verbo} ${trilha}`).toEqual(erro('SEG_SESSAO_NAO_CONFERE'));
    }
    expect(await retrato()).toEqual(antes);
  });

  test('o mecânico é recusado em arquivar e desarquivar, e só nelas', async () => {
    const { oficina, clienteId, id, queGravam } = await montar();
    const recusadas: string[] = [];
    for (const { verbo, trilha } of queGravam) {
      const antes = await retrato();
      const resposta = await chamar(
        verbo,
        trilha.replace(':id', id),
        oficina.mecanico,
        corpoValido(clienteId),
      );
      if (resposta.status !== 403) {
        expect([200, 201], `${verbo} ${trilha}`).toContain(resposta.status);
        continue;
      }
      expect(resposta.body).toEqual(erro('SEG_SEM_PERMISSAO'));
      expect(await retrato()).toEqual(antes);
      recusadas.push(`${verbo} ${trilha}`);
    }
    expect(recusadas.sort()).toEqual([
      'post /veiculos/:id/arquivar',
      'post /veiculos/:id/desarquivar',
    ]);
  });

  test('sem sessão, toda rota responde 401', async () => {
    for (const { verbo, trilha } of rotasDeVeiculo()) {
      const resposta = await request(aplicacao.getHttpServer())[verbo](
        trilha.replace(':id', randomUUID()),
      );
      expect(resposta.status, `${verbo} ${trilha}`).toBe(401);
    }
  });

  test('corpo que não é JSON é recusado, e campo que não é do cadastro também', async () => {
    const { oficina, clienteId } = await montar();
    const formulario = await chamar('post', '/veiculos', oficina.dono).type('form').send('a=1');
    expect(formulario.status).toBe(415);
    for (const extra of [
      { arquivado: true },
      { empresaId: oficina.id },
      { placaNormalizada: 'X' },
      // Marca, modelo e motorização entram por NOME: identificador e forma normalizada não.
      { modeloId: randomUUID() },
      { marcaId: randomUUID() },
      { motorizacaoId: randomUUID() },
      { modeloNormalizado: 'COROLLA' },
    ]) {
      const resposta = await chamar('post', '/veiculos', oficina.dono, {
        ...corpoValido(clienteId),
        ...extra,
      });
      expect(resposta.status, JSON.stringify(extra)).toBe(400);
    }
    expect(await contar(oficina.id)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 3. RG-002 [INVIOLÁVEL]: inteiros. Recusado, nunca arredondado
// ---------------------------------------------------------------------------

describe('Ano e quilometragem são inteiros (RG-002)', () => {
  const RECUSADOS = [82000.5, 2019.9, 0.1, -1, '82000', '2019', true, [1], {}, 1e10, 1e300];

  test.each([
    ['ano', 'VEI_ANO_INVALIDO'],
    ['quilometragem', 'VEI_QUILOMETRAGEM_INVALIDA'],
  ])('%s: fração, texto e exagero são recusados no cadastro e na edição', async (campo, codigo) => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, {
      placa: 'I 1',
      clienteId,
      ano: 2019,
      quilometragem: 82000,
    });
    const antes = await retrato();
    for (const valor of RECUSADOS) {
      for (const [verbo, trilha] of [
        ['post', '/veiculos'],
        ['patch', `/veiculos/${veiculo.id}`],
      ] as const) {
        const resposta = await chamar(verbo, trilha, oficina.dono, {
          placa: 'I 2',
          ...TRIO_COROLLA,
          clienteId,
          [campo]: valor,
        });
        expect(resposta.status, `${verbo} ${campo}=${JSON.stringify(valor)}`).toBe(422);
        expect(resposta.body).toEqual(erro(codigo, campo));
        expect(requisitoDaRecusa(resposta.body)).toBe('RN-03-006');
      }
    }
    expect(await retrato()).toEqual(antes);
  });

  test('zero quilômetro e campo limpo com nulo são aceitos', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'I 3', clienteId, quilometragem: 0 });
    expect(veiculo.quilometragem).toBe(0);
    const limpo = await editar(oficina.dono, veiculo.id, { quilometragem: null, ano: null });
    expect(limpo).toMatchObject({ quilometragem: null, ano: null, avisos: [] });
  });
});

// ---------------------------------------------------------------------------
// 4. Arquivado não volta pela porta dos fundos (foco de revisão 4)
// ---------------------------------------------------------------------------

describe('Arquivado não volta pela porta dos fundos', () => {
  test('veículo arquivado sai da lista, da busca e da contagem do cliente; desarquivado, volta', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'P 1', clienteId });
    const contagem = async (): Promise<number> =>
      ((await chamar('get', `/clientes/${clienteId}`, oficina.dono)).body as { veiculos: number })
        .veiculos;
    expect(await contagem()).toBe(1);

    await arquivar(oficina.dono, 'veiculos', veiculo.id);
    expect(await contagem()).toBe(0);
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      for (const busca of [undefined, 'P 1', 'corolla', 'gustavo']) {
        expect(await listar(sessao, busca)).toEqual([]);
      }
    }
    // Pelo identificador abre, marcado, e a edição não desarquiva.
    expect((await abrir(oficina.mecanico, veiculo.id)).arquivado).toBe(true);
    expect((await editar(oficina.mecanico, veiculo.id, { ano: 2020 })).arquivado).toBe(true);

    const volta = await chamar('post', `/veiculos/${veiculo.id}/desarquivar`, oficina.dono);
    expect(volta.status).toBe(200);
    expect(await contagem()).toBe(1);
    expect(placas(await listar(oficina.dono))).toEqual(['P 1']);
  });

  test('cliente arquivado não recebe veículo, nem novo nem transferido', async () => {
    const oficina = await oficinaNova();
    const ativo = await clienteNovo(oficina, 'Ativo');
    const arquivado = await clienteNovo(oficina, 'Arquivado');
    const veiculo = await cadastrar(oficina.dono, { placa: 'C 1', clienteId: ativo });
    await arquivar(oficina.dono, 'clientes', arquivado);
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      for (const [verbo, trilha] of [
        ['post', '/veiculos'],
        ['patch', `/veiculos/${veiculo.id}`],
      ] as const) {
        const resposta = await chamar(verbo, trilha, sessao, {
          placa: 'C 2',
          ...TRIO_COROLLA,
          clienteId: arquivado,
        });
        expect(resposta.status, verbo).toBe(422);
        expect(resposta.body).toEqual(erro('VEI_CLIENTE_ARQUIVADO', 'clienteId'));
      }
    }
    expect(await contar(oficina.id)).toBe(1);
    expect((await abrir(oficina.dono, veiculo.id)).cliente.id).toBe(ativo);
  });

  test('o carro de cliente que foi arquivado depois continua editável, e vem marcado', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'C 3', clienteId });
    await arquivar(oficina.dono, 'clientes', clienteId);
    // O formulário manda o cliente de volta junto: não é vínculo novo.
    const gravado = await editar(oficina.mecanico, veiculo.id, {
      clienteId: clienteId.toUpperCase(),
      quilometragem: 10,
    });
    expect(gravado.cliente).toEqual({ id: clienteId, nome: 'Gustavo Silva', arquivado: true });
    expect((await listar(oficina.mecanico))[0]!.cliente.arquivado).toBe(true);
  });

  test('o arquivamento do cliente em andamento é esperado, e não atropelado', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const arquivando = await admin.connect();
    let resposta: Promise<request.Response>;
    try {
      await arquivando.query('begin');
      await arquivando.query('update oficina.cliente set arquivado = true where id = $1', [
        clienteId,
      ]);
      resposta = chamar('post', '/veiculos', oficina.dono, {
        placa: 'C 4',
        ...TOYOTA_COROLLA,
        clienteId,
      }).then((r) => r);
      await new Promise((resolver) => setTimeout(resolver, 300));
      await arquivando.query('commit');
    } finally {
      arquivando.release();
    }
    expect((await resposta).body).toEqual(erro('VEI_CLIENTE_ARQUIVADO', 'clienteId'));
    expect(await contar(oficina.id)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Vencido em JST, busca, isolamento, textos tortos, auditoria
// ---------------------------------------------------------------------------

describe('Vencido se apura em JST (RN-03-007 e RN-03-008)', () => {
  test.each([
    // Um segundo antes da meia-noite de Tóquio ainda é dia 9.
    ['2026-03-09T23:59:59+09:00', false],
    // Meia-noite e um segundo já é dia 10, embora em UTC ainda seja 9.
    ['2026-03-10T00:00:01+09:00', true],
  ])('vencimento em 09/03, relógio em %s: vencido = %s', async (instante, vencido) => {
    fixarRelogio(instante);
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, {
      placa: 'J 1',
      clienteId,
      vencimentoShaken: '2026-03-09',
    });
    expect(veiculo.vencido).toBe(vencido);
    expect((await listar(oficina.dono))[0]!.vencido).toBe(vencido);
  });

  test('data que não existe ou fora do formato é recusada, e nada é gravado', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    for (const vencimentoShaken of [
      '2026-02-30',
      '2026-13-01',
      '0000-01-01',
      '10/03/2026',
      '2026-3-9',
      '2026-03-09T00:00:00+09:00',
      20260309,
    ]) {
      const resposta = await chamar('post', '/veiculos', oficina.dono, {
        placa: 'J 2',
        ...TOYOTA_COROLLA,
        clienteId,
        vencimentoShaken,
      });
      expect(resposta.status, String(vencimentoShaken)).toBe(422);
      expect(resposta.body).toEqual(erro('VEI_VENCIMENTO_INVALIDO', 'vencimentoShaken'));
    }
    expect(await contar(oficina.id)).toBe(0);
  });
});

describe('Lista e busca (DOC-03 §6)', () => {
  test('procura por placa, modelo e cliente, pela forma normalizada', async () => {
    const oficina = await oficinaNova();
    const gustavo = await clienteNovo(oficina, 'Gustavo Silva');
    const yamada = await clienteNovo(oficina, 'ヤマダ');
    await cadastrar(oficina.dono, {
      placa: '品川 300 あ 12-34',
      ...TOYOTA_COROLLA,
      clienteId: gustavo,
    });
    await cadastrar(oficina.dono, {
      placa: '横浜 500 さ 56-78',
      marca: 'ホンダ',
      modelo: 'フィット',
      clienteId: yamada,
    });
    const achados = async (busca: string) => placas(await listar(oficina.dono, busca));
    expect(await achados('300あ12')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('１２３４')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('corolla')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('silva')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('ふぃっと')).toEqual(['横浜 500 さ 56-78']);
    // Marca e modelo juntos, como eram no texto livre "ホンダ　フィット" (RN-10-036).
    expect(await achados('ほんだ　ふぃっと')).toEqual(['横浜 500 さ 56-78']);
    expect(await achados('やまだ')).toEqual(['横浜 500 さ 56-78']);
    // Curinga é caractere comum; termo que normaliza para vazio é busca ausente.
    expect(await achados('%')).toEqual([]);
    expect(await achados('_')).toEqual([]);
    expect(await achados('ー')).toHaveLength(2);
    expect(await achados('\u3000')).toHaveLength(2);
    expect(await achados('a'.repeat(10000))).toEqual([]);
  });

  test('o modelo editado é achado pelo nome novo, e não pelo antigo', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'N 1', clienteId, modelo: 'Prius' });
    await editar(oficina.dono, veiculo.id, { marca: 'Toyota', modelo: 'Aqua', motorizacao: null });
    expect(await listar(oficina.dono, 'prius')).toEqual([]);
    expect(await listar(oficina.dono, 'aqua')).toHaveLength(1);
  });

  test('parâmetro repetido é recusado', async () => {
    const oficina = await oficinaNova();
    const resposta = await chamar('get', '/veiculos?busca=a&busca=b', oficina.dono);
    expect(resposta.status).toBe(400);
  });

  test('corta em 200 e avisa, e a resposta só leva o que a tela usa', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const modeloId = await semearModelo(admin, oficina.id, 'Honda', 'Fit');
    await admin.query(
      `insert into oficina.veiculo
         (empresa_id, cliente_id, placa, placa_normalizada, modelo_id)
       select $1, $2, 'L' || lpad(n::text, 4, '0'), 'L' || lpad(n::text, 4, '0'), $3
         from generate_series(1, 201) as n`,
      [oficina.id, clienteId, modeloId],
    );
    const resposta = await chamar('get', '/veiculos', oficina.dono);
    const corpo = resposta.body as { veiculos: Item[]; cortada: boolean };
    expect(corpo.cortada).toBe(true);
    expect(corpo.veiculos).toHaveLength(200);
    expect(corpo.veiculos[0]!.placa).toBe('L0001');
    // Marca e modelo em campos separados, e nenhum identificador de catálogo (RG-010).
    expect(Object.keys(corpo.veiculos[0]!).sort()).toEqual(
      [
        'arquivado',
        'cliente',
        'id',
        'marca',
        'modelo',
        'placa',
        'vencido',
        'vencimentoShaken',
      ].sort(),
    );
    expect(corpo.veiculos[0]).toMatchObject({ marca: 'Honda', modelo: 'Fit' });
    expect(resposta.text).not.toContain(modeloId);
  });
});

describe('Isolamento entre oficinas (RN-03-001)', () => {
  test('não vê, não edita, não arquiva nem liga veículo a cliente de outra oficina', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    const clienteDaA = await clienteNovo(a);
    const clienteDaB = await clienteNovo(b);
    const daA = await cadastrar(a.dono, { placa: 'O 1', clienteId: clienteDaA });
    expect(await listar(b.dono)).toEqual([]);
    for (const [verbo, sufixo] of [
      ['get', ''],
      ['patch', ''],
      ['post', '/arquivar'],
      ['post', '/desarquivar'],
    ] as const) {
      const resposta = await chamar(
        verbo,
        `/veiculos/${daA.id}${sufixo}`,
        b.dono,
        verbo === 'patch' ? { ano: 2000 } : undefined,
      );
      expect(resposta.status, `${verbo}${sufixo}`).toBe(404);
      expect(resposta.body).toEqual(erro('VEI_NAO_ENCONTRADO'));
    }
    const cruzado = await chamar('post', '/veiculos', b.dono, {
      placa: 'O 2',
      marca: 'Honda',
      modelo: 'Fit',
      clienteId: clienteDaA,
    });
    expect(cruzado.body).toEqual(erro('VEI_CLIENTE_NAO_ENCONTRADO', 'clienteId'));
    // O pedido recusado não deixou marca nem modelo no catálogo da B.
    expect(await catalogoDe(b.id)).toEqual({ marcas: [], modelos: [], motorizacoes: [] });
    const transferido = await chamar('patch', `/veiculos/${daA.id}`, a.dono, {
      clienteId: clienteDaB,
    });
    expect(transferido.body).toEqual(erro('VEI_CLIENTE_NAO_ENCONTRADO', 'clienteId'));
    expect((await abrir(a.dono, daA.id)).cliente.id).toBe(clienteDaA);
    expect((await chamar('get', '/veiculos/nao-e-uuid', a.dono)).status).toBe(404);
  });
});

describe('Obrigatórios, limites e auditoria', () => {
  test('placa, marca, modelo e cliente não se apagam na edição; texto grande demais é recusado', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'B 1', clienteId });
    const antes = await retrato();
    for (const [corpo, codigo] of [
      [{ placa: null }, 'VEI_PLACA_OBRIGATORIA'],
      [{ placa: '・・' }, 'VEI_PLACA_SO_SEPARADOR'],
      // RN-10-014: os códigos são os do catálogo; VEI_MODELO_OBRIGATORIO deixou de existir.
      [{ ...TRIO_COROLLA, modelo: '\u3000' }, 'MMO_MODELO_OBRIGATORIO'],
      [{ ...TRIO_COROLLA, modelo: null }, 'MMO_MODELO_OBRIGATORIO'],
      [{ ...TRIO_COROLLA, marca: '\u3000' }, 'MMO_MARCA_OBRIGATORIA'],
      [{ ...TRIO_COROLLA, marca: null }, 'MMO_MARCA_OBRIGATORIA'],
      [{ ...TRIO_COROLLA, modelo: '・・' }, 'MMO_NOME_SO_SEPARADOR'],
      [{ ...TRIO_COROLLA, motorizacao: '-' }, 'MMO_NOME_SO_SEPARADOR'],
      [{ clienteId: null }, 'VEI_CLIENTE_OBRIGATORIO'],
      [{ clienteId: 'x' }, 'VEI_CLIENTE_NAO_ENCONTRADO'],
    ] as const) {
      const resposta = await chamar('patch', `/veiculos/${veiculo.id}`, oficina.dono, corpo);
      expect((resposta.body as { codigo: string }).codigo, JSON.stringify(corpo)).toBe(codigo);
    }
    for (const corpo of [
      { placa: 'A'.repeat(51) },
      { placa: '\uFDFA'.repeat(20) },
      // RN-10-007: 60 caracteres para marca e modelo, 40 para motorização.
      { ...TRIO_COROLLA, modelo: 'm'.repeat(61) },
      { ...TRIO_COROLLA, marca: 'm'.repeat(61) },
      { ...TRIO_COROLLA, motorizacao: 'm'.repeat(41) },
      { ...TRIO_COROLLA, modelo: 'Coro\u0000lla' },
      { observacao: 'o'.repeat(2001) },
      { placa: 'B\u00002' },
    ]) {
      const resposta = await chamar('patch', `/veiculos/${veiculo.id}`, oficina.dono, corpo);
      expect(resposta.status, JSON.stringify(corpo).slice(0, 80)).toBe(400);
    }
    expect(await retrato()).toEqual(antes);
  });

  test('a auditoria diz o que mudou e nunca a placa nem o texto (LACUNA-001)', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.mecanico, { placa: '品川 300 あ 77-77', clienteId });
    await editar(oficina.mecanico, veiculo.id, { observacao: 'reservada', ano: 2001 });
    // Regravar igual não é mudança.
    await editar(oficina.mecanico, veiculo.id, { ano: 2001 });
    await arquivar(oficina.dono, 'veiculos', veiculo.id);
    await arquivar(oficina.dono, 'veiculos', veiculo.id);
    await chamar('post', `/veiculos/${veiculo.id}/desarquivar`, oficina.dono);
    const { rows } = await admin.query(
      `select acao, requisito, autor_id, entidade, antes, depois
         from plataforma.auditoria where entidade_id = $1 order by id`,
      [veiculo.id],
    );
    const linha = (
      acao: string,
      requisito: string,
      autor: string,
      antes: unknown,
      depois: unknown,
    ) => ({
      acao,
      requisito,
      autor_id: autor,
      entidade: 'oficina.veiculo',
      antes,
      depois,
    });
    const { mecanicoId, donoId } = oficina;
    expect(rows).toEqual([
      linha('CRIAR', 'RN-03-012', mecanicoId, null, { arquivado: false }),
      linha('EDITAR', 'RN-03-012', mecanicoId, null, { campos: ['ano', 'observacao'] }),
      linha('ARQUIVAR', 'RN-03-011', donoId, { arquivado: false }, { arquivado: true }),
      linha('DESARQUIVAR', 'RN-03-011', donoId, { arquivado: true }, { arquivado: false }),
    ]);
  });
});

// ---------------------------------------------------------------------------
// Cliente arquivado visto pelo veículo: o nome aparece, a busca pelo nome não acha
// ---------------------------------------------------------------------------

describe('Busca de veículo pelo nome de cliente arquivado (RN-02-013 e RN-02-014)', () => {
  async function montar() {
    const oficina = await oficinaNova();
    const arquivado = await clienteNovo(oficina, 'Zulmira Arquivada');
    const ativo = await clienteNovo(oficina, 'Bruno Souza');
    const doArquivado = await cadastrar(oficina.dono, {
      placa: 'Q 1',
      modelo: 'Fit',
      clienteId: arquivado,
    });
    await cadastrar(oficina.dono, { placa: 'Q 2', modelo: 'Aqua', clienteId: ativo });
    await arquivar(oficina.dono, 'clientes', arquivado);
    return { oficina, arquivado, ativo, doArquivado };
  }

  const pedir = async (sessao: string, consulta: string): Promise<string[]> => {
    const resposta = await chamar('get', `/veiculos?${consulta}`, sessao);
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
    return placas((resposta.body as { veiculos: Item[] }).veiculos);
  };

  // RN-02-013 [INVIOLÁVEL]: nem pedindo.
  test('o mecânico não acha o veículo pelo nome do cliente arquivado, nem pedindo', async () => {
    const { oficina } = await montar();
    for (const consulta of [
      'busca=zulmira',
      'busca=Arquivada',
      'busca=zulmira&cliente_arquivado=incluir',
    ]) {
      expect(await pedir(oficina.mecanico, consulta), consulta).toEqual([]);
    }
    // O controle: o nome de cliente ativo acha.
    expect(await pedir(oficina.mecanico, 'busca=bruno')).toEqual(['Q 2']);
  });

  test('o dono, incluindo arquivados, acha; sem pedir, não', async () => {
    const { oficina } = await montar();
    expect(await pedir(oficina.dono, 'busca=zulmira&cliente_arquivado=incluir')).toEqual(['Q 1']);
    expect(await pedir(oficina.dono, 'busca=zulmira')).toEqual([]);
  });

  test('o papel do pedido é o do banco: dono rebaixado deixa de achar com o mesmo cookie', async () => {
    const { oficina } = await montar();
    await admin.query(`update plataforma.usuario set papel = 'mecanico' where id = $1`, [
      oficina.donoId,
    ]);
    expect(await pedir(oficina.dono, 'busca=zulmira&cliente_arquivado=incluir')).toEqual([]);
  });

  /** O que a lista traz no lugar do cliente arquivado, para o mecânico (ADR-0027). */
  const OCULTO = { id: null, nome: null, arquivado: true };

  /** Os itens e o texto cru da resposta: o nome não pode estar em lugar nenhum dele. */
  async function lista(sessao: string, consulta: string) {
    const resposta = await chamar('get', `/veiculos?${consulta}`, sessao);
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
    return { itens: (resposta.body as { veiculos: Item[] }).veiculos, cru: resposta.text };
  }

  const consultasDaLista = (arquivado: string): string[] => [
    '',
    'busca=Q1',
    'busca=fit',
    `cliente=${arquivado}`,
    'cliente_arquivado=incluir',
    'busca=Q1&cliente_arquivado=incluir',
  ];

  // ADR-0027 e RN-02-013 [INVIOLÁVEL].
  test('nenhuma lista entrega ao mecânico o nome do cliente arquivado, e o carro continua lá', async () => {
    const { oficina, arquivado, doArquivado } = await montar();
    for (const consulta of consultasDaLista(arquivado)) {
      const { itens, cru } = await lista(oficina.mecanico, consulta);
      expect(itens.find((i) => i.id === doArquivado.id)?.cliente, consulta).toEqual(OCULTO);
      expect(cru, consulta).not.toMatch(/zulmira/i);
      expect(cru, consulta).not.toContain(arquivado);
    }
    // O controle: cliente ativo, na mesma lista, vem com nome.
    const { itens } = await lista(oficina.mecanico, '');
    expect(itens).toHaveLength(2);
    expect(itens[1]!.cliente).toMatchObject({ nome: 'Bruno Souza', arquivado: false });
  });

  // ADR-0027: para o dono nada muda.
  test('a mesma lista entrega o nome ao dono', async () => {
    const { oficina, arquivado, doArquivado } = await montar();
    const cliente = { id: arquivado, nome: 'Zulmira Arquivada', arquivado: true };
    for (const consulta of consultasDaLista(arquivado)) {
      const { itens } = await lista(oficina.dono, consulta);
      expect(itens.find((i) => i.id === doArquivado.id)?.cliente, consulta).toEqual(cliente);
    }
  });

  test('a forma da lista segue o papel do banco: dono rebaixado deixa de receber o nome', async () => {
    const { oficina } = await montar();
    await admin.query(`update plataforma.usuario set papel = 'mecanico' where id = $1`, [
      oficina.donoId,
    ]);
    const { itens, cru } = await lista(oficina.dono, '');
    expect(itens[0]!.cliente).toEqual(OCULTO);
    expect(cru).not.toMatch(/zulmira/i);
  });

  // RN-02-014: pelo identificador, quem chega pelo carro descobre de quem ele é.
  test('abrir o veículo devolve o nome, marcado, para os dois papéis', async () => {
    const { oficina, arquivado, doArquivado } = await montar();
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      expect((await abrir(sessao, doArquivado.id)).cliente).toEqual({
        id: arquivado,
        nome: 'Zulmira Arquivada',
        arquivado: true,
      });
    }
  });

  test('cliente_arquivado=incluir não traz veículo arquivado, e outro valor é recusado', async () => {
    const { oficina, doArquivado } = await montar();
    await arquivar(oficina.dono, 'veiculos', doArquivado.id);
    expect(await pedir(oficina.dono, 'cliente_arquivado=incluir')).toEqual(['Q 2']);
    expect(await pedir(oficina.dono, 'busca=zulmira&cliente_arquivado=incluir')).toEqual([]);
    for (const consulta of [
      'cliente_arquivado=1',
      'cliente_arquivado=',
      'cliente_arquivado=incluir&cliente_arquivado=incluir',
    ]) {
      const resposta = await chamar('get', `/veiculos?${consulta}`, oficina.dono);
      expect(resposta.status, consulta).toBe(400);
    }
  });
});

describe('Veículo arquivado na lista (ADR-0028): só o dono, pedindo', () => {
  async function montar() {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina, 'Carla Dias');
    await cadastrar(oficina.dono, { placa: 'R 1', modelo: 'Fit', clienteId });
    const guardado = await cadastrar(oficina.dono, { placa: 'R 2', modelo: 'Aqua', clienteId });
    await arquivar(oficina.dono, 'veiculos', guardado.id);
    return { oficina, clienteId, guardado };
  }

  const itens = async (sessao: string, consulta: string) => {
    const resposta = await chamar('get', `/veiculos?${consulta}`, sessao);
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
    return resposta.body as { veiculos: (Item & { arquivado: boolean })[]; cortada: boolean };
  };
  const resumo = async (sessao: string, consulta: string) =>
    (await itens(sessao, consulta)).veiculos.map((v) => `${v.placa}:${String(v.arquivado)}`);

  test('o dono pedindo recebe o arquivado, marcado; sem pedir, não', async () => {
    const { oficina, clienteId } = await montar();
    expect(await resumo(oficina.dono, 'arquivados=incluir')).toEqual(['R 1:false', 'R 2:true']);
    expect(await resumo(oficina.dono, 'arquivados=incluir&busca=aqua')).toEqual(['R 2:true']);
    expect(await resumo(oficina.dono, `arquivados=incluir&cliente=${clienteId}`)).toHaveLength(2);
    expect(await resumo(oficina.dono, '')).toEqual(['R 1:false']);
    expect(await resumo(oficina.dono, 'busca=aqua')).toEqual([]);
  });

  // RN-02-013 [INVIOLÁVEL]: nem pedindo, e sem resposta que confirme que existe.
  test('o mecânico pedindo recebe exatamente o que recebe quem não pede', async () => {
    const { oficina, clienteId } = await montar();
    for (const consulta of ['', 'busca=aqua', 'busca=R2', `cliente=${clienteId}`]) {
      const sem = await chamar('get', `/veiculos?${consulta}`, oficina.mecanico);
      const pedindo = await chamar(
        'get',
        `/veiculos?${consulta}&arquivados=incluir`,
        oficina.mecanico,
      );
      expect(pedindo.status, consulta).toBe(200);
      expect(pedindo.body, consulta).toEqual(sem.body);
      expect(pedindo.text, consulta).not.toContain('R 2');
    }
  });

  test('o papel é o do banco: dono rebaixado deixa de receber com o mesmo cookie', async () => {
    const { oficina } = await montar();
    await admin.query(`update plataforma.usuario set papel = 'mecanico' where id = $1`, [
      oficina.donoId,
    ]);
    expect(await resumo(oficina.dono, 'arquivados=incluir')).toEqual(['R 1:false']);
  });

  test('desarquivado, volta à lista, e a placa continua sendo dele', async () => {
    const { oficina, guardado } = await montar();
    const resposta = await chamar('post', `/veiculos/${guardado.id}/desarquivar`, oficina.dono);
    expect(resposta.status).toBe(200);
    expect(await resumo(oficina.mecanico, '')).toEqual(['R 1:false', 'R 2:false']);
  });

  test('outra oficina não vê o arquivado desta, e valor diferente é recusado', async () => {
    await montar();
    const outra = await oficinaNova();
    expect(await resumo(outra.dono, 'arquivados=incluir')).toEqual([]);
    for (const consulta of [
      'arquivados=1',
      'arquivados=',
      'arquivados=incluir&arquivados=incluir',
    ]) {
      const resposta = await chamar('get', `/veiculos?${consulta}`, outra.dono);
      expect(resposta.status, consulta).toBe(400);
    }
  });
});

describe('Os veículos de um cliente (GET /veiculos?cliente=, DOC-02 §6)', () => {
  const doCliente = async (sessao: string, consulta: string) => {
    const resposta = await chamar('get', `/veiculos?${consulta}`, sessao);
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
    return resposta.body as { veiculos: Item[]; cortada: boolean };
  };

  test('traz só os dele, mesmo com homônimo, sem os arquivados, e combina com a busca', async () => {
    const oficina = await oficinaNova();
    const um = await clienteNovo(oficina, 'João Silva');
    const homonimo = await clienteNovo(oficina, 'João Silva');
    await cadastrar(oficina.dono, { placa: 'A 1', modelo: 'Fit', clienteId: um });
    await cadastrar(oficina.dono, { placa: 'A 2', modelo: 'Aqua', clienteId: um });
    const saiu = await cadastrar(oficina.dono, { placa: 'A 3', clienteId: um });
    await cadastrar(oficina.dono, { placa: 'H 1', clienteId: homonimo });
    await arquivar(oficina.dono, 'veiculos', saiu.id);
    for (const sessao of [oficina.dono, oficina.mecanico]) {
      expect(placas((await doCliente(sessao, `cliente=${um}`)).veiculos)).toEqual(['A 1', 'A 2']);
    }
    expect(placas((await doCliente(oficina.dono, `cliente=${um}&busca=aqua`)).veiculos)).toEqual([
      'A 2',
    ]);
    expect(
      placas((await doCliente(oficina.dono, `cliente=${um.toUpperCase()}`)).veiculos),
    ).toHaveLength(2);
  });

  // RN-02-014: pelo identificador, o cliente arquivado abre para qualquer papel.
  test('o mecânico recebe os veículos do cliente arquivado pedido pelo identificador', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    await cadastrar(oficina.dono, { placa: 'A 4', clienteId });
    await arquivar(oficina.dono, 'clientes', clienteId);
    const { veiculos } = await doCliente(oficina.mecanico, `cliente=${clienteId}`);
    expect(placas(veiculos)).toEqual(['A 4']);
  });

  test('cliente de outra oficina ou inexistente não traz nada; valor torto é recusado', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    const clienteId = await clienteNovo(a);
    await cadastrar(a.dono, { placa: 'A 5', clienteId });
    await cadastrar(b.dono, { placa: 'B 5', clienteId: await clienteNovo(b) });
    for (const id of [clienteId, randomUUID()]) {
      expect(await doCliente(b.dono, `cliente=${id}`)).toEqual({ veiculos: [], cortada: false });
    }
    for (const consulta of [
      'cliente=',
      'cliente=x',
      `cliente=${clienteId}&cliente=${clienteId}`,
      `cliente[a]=${clienteId}`,
      `clienteId=${clienteId}`,
    ]) {
      const resposta = await chamar('get', `/veiculos?${consulta}`, a.dono);
      expect(resposta.status, consulta).toBe(400);
    }
  });
});

// ---------------------------------------------------------------------------
// CAD-2A — os cenários do DOC-10 §5 que passam pelo cadastro de veículo, com o nome que têm lá
// ---------------------------------------------------------------------------

describe('DOC-10 §5 — cenários que passam pelo cadastro de veículo', () => {
  async function montar() {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    let placa = 0;
    /** Um veículo novo, com placa própria. */
    const novo = (sessao: string, corpo: Corpo): Promise<Gravado> =>
      cadastrar(sessao, { placa: `D10 ${(placa += 1)}`, clienteId, ...corpo });
    /** O mesmo pedido, sem exigir o 201: para afirmar a recusa. */
    const pedir = (sessao: string, corpo: Corpo) =>
      chamar('post', '/veiculos', sessao, { placa: `D10 ${(placa += 1)}`, clienteId, ...corpo });
    return { oficina, clienteId, novo, pedir };
  }

  // RN-10-005 [INVIOLÁVEL], RN-10-006, RN-10-009
  test('o mesmo modelo escrito de três jeitos é um só', async () => {
    const { oficina, novo } = await montar();
    // Dado a marca "Toyota" com o modelo "Corolla" nesta oficina
    const primeiro = await novo(oficina.dono, { marca: 'Toyota', modelo: 'Corolla' });
    // Quando o balcão cadastra um veículo com marca "TOYOTA" e modelo "ｃｏｒｏｌｌａ"
    const segundo = await novo(oficina.dono, { marca: 'TOYOTA', modelo: 'ｃｏｒｏｌｌａ' });
    const terceiro = await novo(oficina.mecanico, { marca: 'toyota', modelo: 'COROLLA' });
    // Então o veículo é gravado; e continua existindo um único modelo "Corolla" na marca "Toyota"
    expect(await catalogoDe(oficina.id)).toEqual({
      marcas: ['Toyota'],
      modelos: ['Toyota/Corolla'],
      motorizacoes: [],
    });
    const alvo = await vinculoDe(primeiro.id);
    expect(await vinculoDe(segundo.id)).toEqual(alvo);
    expect(await vinculoDe(terceiro.id)).toEqual(alvo);
    // E a ficha do veículo mostra "Toyota Corolla" — como estava gravado, e não como foi pedido.
    for (const ficha of [segundo, terceiro, await abrir(oficina.mecanico, segundo.id)]) {
      expect(ficha).toMatchObject({ marca: 'Toyota', modelo: 'Corolla', motorizacao: null });
    }
    expect((await listar(oficina.dono)).map((i) => `${i.marca} ${i.modelo}`)).toEqual([
      'Toyota Corolla',
      'Toyota Corolla',
      'Toyota Corolla',
    ]);
  });

  // RN-10-006
  test('hífen e espaço não criam modelo novo', async () => {
    const { oficina, novo } = await montar();
    // Dado a marca "Honda" com o modelo "N-BOX" nesta oficina
    await novo(oficina.dono, { marca: 'Honda', modelo: 'N-BOX' });
    // Quando o balcão cadastra um veículo com marca "Honda" e modelo "N BOX"
    for (const modelo of ['N BOX', 'NBOX', 'Ｎ－ＢＯＸ', 'n‐box']) {
      expect((await novo(oficina.dono, { marca: 'Honda', modelo })).modelo, modelo).toBe('N-BOX');
    }
    // Então o veículo é gravado; e continua existindo um único modelo na marca "Honda"
    expect((await catalogoDe(oficina.id)).modelos).toEqual(['Honda/N-BOX']);
    expect(await contar(oficina.id)).toBe(5);
  });

  // RN-10-008 [INVIOLÁVEL], RN-10-016
  test('o balcão não trava por modelo que não está no catálogo', async () => {
    const { oficina, novo } = await montar();
    // Dado que não existe o modelo "Hijet Jumbo" na base nem nesta oficina
    const { rows } = await admin.query(
      `select count(*)::int as n from plataforma.modelo_base where nome_normalizado = 'HIJETJUMBO'`,
    );
    expect(rows).toEqual([{ n: 0 }]);
    expect(await sugestoes(oficina.mecanico, 'nivel=modelo&marca=Daihatsu&termo=hijet')).toEqual(
      [],
    );
    // Quando o mecânico cadastra um veículo com marca "Daihatsu" e modelo "Hijet Jumbo"
    const gravado = await novo(oficina.mecanico, { marca: 'Daihatsu', modelo: 'Hijet Jumbo' });
    // Então o veículo é gravado
    expect(gravado).toMatchObject({ marca: 'Daihatsu', modelo: 'Hijet Jumbo' });
    // E o modelo "Hijet Jumbo" passa a ser sugerido nesta oficina
    for (const sessao of [oficina.mecanico, oficina.dono]) {
      expect(await sugestoes(sessao, 'nivel=modelo&marca=Daihatsu&termo=hijet')).toEqual([
        'Hijet Jumbo',
      ]);
      expect(await sugestoes(sessao, 'nivel=marca&termo=daih')).toEqual(['Daihatsu']);
    }
  });

  // RN-10-003 [INVIOLÁVEL], ADR-0033
  test('escolher sugestão da base cria a linha na oficina', async () => {
    // Dado que a base tem a marca "Suzuki" com o modelo "Jimny"
    await admin.query(
      `with ma as (
         insert into plataforma.marca_base (nome, nome_normalizado) values ('Suzuki', 'SUZUKI')
         on conflict (nome_normalizado) do update set nome = plataforma.marca_base.nome
         returning id
       )
       insert into plataforma.modelo_base (marca_base_id, nome, nome_normalizado)
       select ma.id, 'Jimny', 'JIMNY' from ma
       on conflict (marca_base_id, nome_normalizado) do nothing`,
    );
    const base = async (): Promise<unknown> =>
      (
        await admin.query(
          `select (select json_agg(b order by b.id) from plataforma.marca_base b) as marcas,
                  (select json_agg(b order by b.id) from plataforma.modelo_base b) as modelos`,
        )
      ).rows[0];
    const baseAntes = await base();
    // E que esta oficina ainda não tem a marca "Suzuki"
    const { oficina, novo } = await montar();
    expect((await catalogoDe(oficina.id)).marcas).toEqual([]);
    expect(await sugestoes(oficina.dono, 'nivel=marca&termo=suz')).toEqual(['Suzuki']);
    // Quando o balcão cadastra um veículo escolhendo a sugestão "Suzuki" e "Jimny"
    const gravado = await novo(oficina.dono, { marca: 'Suzuki', modelo: 'Jimny' });
    // Então a oficina passa a ter a marca "Suzuki" e o modelo "Jimny"
    expect(await catalogoDe(oficina.id)).toEqual({
      marcas: ['Suzuki'],
      modelos: ['Suzuki/Jimny'],
      motorizacoes: [],
    });
    // E o veículo fica ligado ao modelo da oficina
    const vinculo = await vinculoDe(gravado.id);
    expect(vinculo.daOficina).toBe(oficina.id);
    const { rows: naBase } = await admin.query(
      `select (select count(*)::int from plataforma.modelo_base where id = $1) as modelo,
              (select count(*)::int from plataforma.marca_base where id = $2) as marca`,
      [vinculo.modeloId, vinculo.marcaId],
    );
    expect(naBase).toEqual([{ modelo: 0, marca: 0 }]);
    // E nenhuma linha da base é alterada
    expect(await base()).toEqual(baseAntes);

    // ADR-0033: a adoção é silenciosa. Em outra oficina, quem DIGITA "suzuki" e "JIMNY" recebe a
    // grafia da base, e a base continua como estava.
    const outra = await montar();
    const digitado = await outra.novo(outra.oficina.mecanico, { marca: 'suzuki', modelo: 'JIMNY' });
    expect(digitado).toMatchObject({ marca: 'Suzuki', modelo: 'Jimny' });
    expect((await catalogoDe(outra.oficina.id)).modelos).toEqual(['Suzuki/Jimny']);
    expect(await base()).toEqual(baseAntes);
  });

  // RN-10-010, RN-10-005 [INVIOLÁVEL]
  test('dois balcões cadastram o mesmo modelo novo ao mesmo tempo', async () => {
    const oficina = await oficinaNova();
    // Um cliente por pedido: a trava do cliente não pode ser o que os põe em fila.
    const clientes: string[] = [];
    for (let i = 0; i < 8; i += 1) clientes.push(await clienteNovo(oficina));
    // Dado que esta oficina não tem o modelo "Every" na marca "Suzuki" — a marca, tem.
    await semearModelo(admin, oficina.id, 'Suzuki', 'Alto');
    // Quando dois cadastros de veículo com modelo "Every" são gravados simultaneamente — oito,
    // de placas diferentes. Um cria o modelo e chega à gravação do veículo; os outros sete ficam
    // parados DENTRO de `resolverTrio`, esperando a transação dele.
    const respostas = await aoMesmoTempo(
      clientes.map(
        (clienteId, i) => () =>
          chamar('post', '/veiculos', i % 2 === 0 ? oficina.dono : oficina.mecanico, {
            placa: `EV ${i}`,
            clienteId,
            marca: 'Suzuki',
            modelo: i % 2 === 0 ? 'Every' : 'ＥＶＥＲＹ',
          }),
      ),
      { naTabela: 1, naTransacao: 7 },
    );
    // Então os dois veículos são gravados
    expect(respostas.map((r) => r.status)).toEqual(Array(8).fill(201));
    expect(await contar(oficina.id)).toBe(8);
    // E existe um único modelo "Every" na marca "Suzuki"
    const catalogo = await catalogoDe(oficina.id);
    expect(catalogo.modelos.map((m) => m.normalize('NFKC').toUpperCase())).toEqual([
      'SUZUKI/ALTO',
      'SUZUKI/EVERY',
    ]);
    const vinculos = await Promise.all(
      respostas.map((r) => vinculoDe((r.body as Gravado).id).then((v) => v.modeloId)),
    );
    expect(new Set(vinculos).size).toBe(1);
    // Todos mostram a grafia de quem criou, e a criação foi auditada uma vez só.
    expect(new Set(respostas.map((r) => (r.body as Gravado).modelo)).size).toBe(1);
    const criacoes = (await auditoriaDe(oficina.id)).filter(
      (linha) => linha.entidade === 'oficina.modelo' && linha.acao === 'CRIAR',
    );
    expect(criacoes.map((linha) => linha.entidadeId)).toEqual([vinculos[0]]);
  });

  // RN-10-007
  test('recusar modelo que é só separador', async () => {
    const { oficina, pedir } = await montar();
    const antes = await retrato();
    // Quando o balcão cadastra um veículo com marca "Toyota" e modelo "・・"
    for (const modelo of ['・・', '-', 'ー', '\u200B']) {
      const resposta = await pedir(oficina.dono, { marca: 'Toyota', modelo });
      // Então o cadastro é recusado
      expect(resposta.status, JSON.stringify(modelo)).toBe(422);
      expect(resposta.body).toEqual(erro('MMO_NOME_SO_SEPARADOR', 'modelo'));
      expect(requisitoDaRecusa(resposta.body)).toBe('RN-10-007');
    }
    // E a marca "Toyota", que vinha certa no mesmo pedido, não ficou no catálogo.
    expect(await retrato()).toEqual(antes);
    expect((await catalogoDe(oficina.id)).marcas).toEqual([]);
  });

  // RN-10-014
  test('recusar veículo sem modelo', async () => {
    const { oficina, pedir } = await montar();
    const antes = await retrato();
    // Quando o balcão cadastra um veículo com marca "Toyota" e sem modelo
    for (const extra of [{}, { modelo: null }, { modelo: '  ' }, { modelo: '\u3000' }]) {
      const resposta = await pedir(oficina.dono, { marca: 'Toyota', ...extra });
      // Então o cadastro é recusado
      expect(resposta.status, JSON.stringify(extra)).toBe(422);
      expect(resposta.body).toEqual(erro('MMO_MODELO_OBRIGATORIO', 'modelo'));
      expect(requisitoDaRecusa(resposta.body)).toBe('RN-10-014');
    }
    // A marca também é obrigatória.
    for (const extra of [{}, { marca: null }, { marca: ' ' }]) {
      const resposta = await pedir(oficina.dono, { modelo: 'Corolla', ...extra });
      expect(resposta.status, JSON.stringify(extra)).toBe(422);
      expect(resposta.body).toEqual(erro('MMO_MARCA_OBRIGATORIA', 'marca'));
    }
    expect(await retrato()).toEqual(antes);
  });

  // RN-10-006
  test('motorização com vírgula e com ponto é a mesma', async () => {
    const { oficina, novo } = await montar();
    // Dado o modelo "Fit" com a motorização "1.5"
    const primeiro = await novo(oficina.dono, {
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: '1.5',
    });
    expect(primeiro.motorizacao).toBe('1.5');
    // Quando o balcão cadastra um veículo "Honda Fit" com motorização "1,5"
    const segundo = await novo(oficina.dono, { marca: 'Honda', modelo: 'Fit', motorizacao: '1,5' });
    const terceiro = await novo(oficina.dono, {
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: '１，５',
    });
    // Então o veículo é gravado; e continua existindo uma única motorização no modelo "Fit"
    expect((await catalogoDe(oficina.id)).motorizacoes).toEqual(['Honda/Fit/1.5']);
    expect(segundo.motorizacao).toBe('1.5');
    expect(terceiro.motorizacao).toBe('1.5');
    const alvo = (await vinculoDe(primeiro.id)).motorizacaoId;
    expect(alvo).not.toBeNull();
    expect((await vinculoDe(segundo.id)).motorizacaoId).toBe(alvo);
    expect((await vinculoDe(terceiro.id)).motorizacaoId).toBe(alvo);
    // Limite conhecido do DOC-10 §4.1, dito e não consertado: unidade não é dobrada.
    await novo(oficina.dono, { marca: 'Honda', modelo: 'Fit', motorizacao: '1.5L' });
    expect((await catalogoDe(oficina.id)).motorizacoes).toEqual([
      'Honda/Fit/1.5',
      'Honda/Fit/1.5L',
    ]);
  });

  // RN-10-014
  test('cadastrar veículo sem motorização e sem ano', async () => {
    const { oficina, novo } = await montar();
    // Quando o balcão cadastra um veículo com marca "Nissan" e modelo "Note", sem motorização e
    // sem ano
    const gravado = await novo(oficina.dono, { marca: 'Nissan', modelo: 'Note' });
    // Então o veículo é gravado
    expect(gravado).toMatchObject({
      marca: 'Nissan',
      modelo: 'Note',
      motorizacao: null,
      ano: null,
    });
    expect(await vinculoDe(gravado.id)).toMatchObject({ motorizacaoId: null });
    // Motorização nula ou em branco é "sem motorização", e não nome vazio no catálogo.
    for (const motorizacao of [null, '  ', '\u3000']) {
      expect(
        (await novo(oficina.dono, { marca: 'Nissan', modelo: 'Note', motorizacao })).motorizacao,
      ).toBeNull();
    }
    expect((await catalogoDe(oficina.id)).motorizacoes).toEqual([]);
  });

  // RG-002 [INVIOLÁVEL], RN-03-006, RN-10-014
  test('recusar ano fracionado', async () => {
    const { oficina, pedir } = await montar();
    const antes = await retrato();
    // Quando o balcão grava o ano "2015,5" num veículo
    for (const ano of ['2015,5', 2015.5, '2015.5']) {
      const resposta = await pedir(oficina.dono, { marca: 'Toyota', modelo: 'Corolla', ano });
      // Então a gravação é recusada
      expect(resposta.status, String(ano)).toBe(422);
      expect(resposta.body).toEqual(erro('VEI_ANO_INVALIDO', 'ano'));
    }
    // Recusado, e não arredondado: nem veículo, nem marca, nem modelo ficaram.
    expect(await retrato()).toEqual(antes);
  });

  // RN-10-011 [INVIOLÁVEL]
  test('as duas oficinas podem ter o mesmo nome sem se enxergarem', async () => {
    const [a, b] = [await montar(), await montar()];
    // Dado que a oficina A criou o modelo "Hijet Jumbo" na marca "Daihatsu"
    const daA = await a.novo(a.oficina.dono, {
      marca: 'Daihatsu',
      modelo: 'Hijet Jumbo',
      motorizacao: '660',
    });
    const vinculoDaA = await vinculoDe(daA.id);
    const catalogoDaA = await catalogoDe(a.oficina.id);
    // Quando o balcão da oficina B cadastra um veículo com o modelo "Hijet Jumbo"
    const jaExistiaNaA = await chamar('post', '/veiculos', b.oficina.dono, {
      placa: 'MM 1',
      clienteId: b.clienteId,
      marca: 'Daihatsu',
      modelo: 'Hijet Jumbo',
      motorizacao: '660',
    });
    // Então o veículo é gravado
    expect(jaExistiaNaA.status, JSON.stringify(jaExistiaNaA.body)).toBe(201);
    // E a resposta não diz que o nome já existia: é igual, campo a campo, à de um cadastro com
    // nomes que ninguém tinha, feito na mesma oficina B.
    const inedito = await chamar('post', '/veiculos', b.oficina.dono, {
      placa: 'MM 2',
      clienteId: b.clienteId,
      marca: 'Marca Que Ninguém Tinha',
      modelo: 'Modelo Que Ninguém Tinha',
      motorizacao: 'motor inédito',
    });
    expect(inedito.status, JSON.stringify(inedito.body)).toBe(201);
    const semOQueFoiPedido = (corpo: Gravado) => ({
      ...corpo,
      id: 'id',
      placa: 'placa',
      marca: 'marca',
      modelo: 'modelo',
      motorizacao: 'motorizacao',
    });
    expect(semOQueFoiPedido(jaExistiaNaA.body as Gravado)).toEqual(
      semOQueFoiPedido(inedito.body as Gravado),
    );
    expect(Object.keys(jaExistiaNaA.body as object).sort()).toEqual(
      Object.keys(inedito.body as object).sort(),
    );
    expect(jaExistiaNaA.body).toMatchObject({
      marca: 'Daihatsu',
      modelo: 'Hijet Jumbo',
      motorizacao: '660',
      avisos: (inedito.body as Gravado).avisos,
    });
    // Nada da A na resposta, e a linha da B é da B.
    for (const idDaA of [vinculoDaA.modeloId, vinculoDaA.marcaId, vinculoDaA.motorizacaoId!]) {
      expect(jaExistiaNaA.text).not.toContain(idDaA);
    }
    const vinculoDaB = await vinculoDe((jaExistiaNaA.body as Gravado).id);
    expect(vinculoDaB.daOficina).toBe(b.oficina.id);
    expect(vinculoDaB.modeloId).not.toBe(vinculoDaA.modeloId);
    expect(vinculoDaB.marcaId).not.toBe(vinculoDaA.marcaId);
    expect(vinculoDaB.motorizacaoId).not.toBe(vinculoDaA.motorizacaoId);
    // E o catálogo da A não mudou.
    expect(await catalogoDe(a.oficina.id)).toEqual(catalogoDaA);
    // A B não acha o carro da A pela marca e pelo modelo que as duas têm.
    expect(placas(await listar(b.oficina.dono, 'hijet jumbo'))).toEqual(['MM 1']);
  });

  // RN-10-019 [INVIOLÁVEL], RN-10-009
  test('nome de modelo arquivado não trava o balcão nem duplica', async () => {
    const { oficina, novo } = await montar();
    // Dado o modelo "Probox" arquivado na marca "Toyota" — arquivado por fora: a rota em que o
    // dono arquiva é da tela de marcas e modelos (Task 6).
    const antigo = await novo(oficina.dono, { marca: 'Toyota', modelo: 'Probox' });
    const { modeloId } = await vinculoDe(antigo.id);
    await admin.query('update oficina.modelo set arquivado = true where id = $1', [modeloId]);
    const arquivado = async (): Promise<boolean> =>
      (await admin.query('select arquivado from oficina.modelo where id = $1', [modeloId])).rows[0]
        .arquivado as boolean;
    // Quando o mecânico cadastra um veículo com marca "Toyota" e modelo "probox"
    const gravado = await novo(oficina.mecanico, { marca: 'Toyota', modelo: 'probox' });
    // Então o veículo é gravado, ligado ao modelo que já existia
    expect((await vinculoDe(gravado.id)).modeloId).toBe(modeloId);
    expect(gravado).toMatchObject({ marca: 'Toyota', modelo: 'Probox' });
    expect((await catalogoDe(oficina.id)).modelos).toEqual(['Toyota/Probox']);
    // E o modelo "Probox" continua arquivado
    expect(await arquivado()).toBe(true);
    // E ele continua fora da sugestão
    for (const sessao of [oficina.mecanico, oficina.dono]) {
      expect(await sugestoes(sessao, 'nivel=modelo&marca=Toyota&termo=pro')).toEqual([]);
      expect(await sugestoes(sessao, 'nivel=modelo&marca=Toyota')).toEqual([]);
    }
    // O carro de modelo arquivado aparece na lista e é achado pelo nome do modelo: o arquivado
    // sai da SUGESTÃO, e o veículo continua mostrando o nome (RN-10-019).
    expect(placas(await listar(oficina.mecanico, 'probox'))).toHaveLength(2);
    // O mesmo com a marca arquivada.
    const { marcaId } = await vinculoDe(antigo.id);
    await admin.query('update oficina.marca set arquivado = true where id = $1', [marcaId]);
    const outro = await novo(oficina.mecanico, { marca: 'TOYOTA', modelo: 'Probox' });
    expect((await vinculoDe(outro.id)).marcaId).toBe(marcaId);
    expect((await catalogoDe(oficina.id)).marcas).toEqual(['Toyota']);
    const { rows } = await admin.query('select arquivado from oficina.marca where id = $1', [
      marcaId,
    ]);
    expect(rows).toEqual([{ arquivado: true }]);
  });

  // RN-10-036
  test('a busca de veículo acha por marca e modelo juntos', async () => {
    const { oficina, clienteId } = await montar();
    // Dado um veículo "Toyota Corolla"
    await cadastrar(oficina.dono, { placa: 'BU 1', clienteId, marca: 'Toyota', modelo: 'Corolla' });
    // O controle: outro carro, que nenhum dos termos abaixo pode trazer junto.
    await cadastrar(oficina.dono, { placa: 'BU 2', clienteId, marca: 'Honda', modelo: 'Fit' });
    const achados = async (busca: string) => placas(await listar(oficina.mecanico, busca));
    // Quando o balcão procura por "toyota corolla" na lista de veículos; então o veículo aparece
    for (const busca of ['toyota corolla', 'corolla', 'toyota', 'ＣＯＲＯＬＬＡ', 'yotacor']) {
      expect(await achados(busca), busca).toEqual(['BU 1']);
    }
    // O termo é comparado com a marca SEGUIDA do modelo, nessa ordem.
    expect(await achados('corolla toyota')).toEqual([]);
    expect(await achados('fit')).toEqual(['BU 2']);
    expect(await achados('honda fit')).toEqual(['BU 2']);
    // A motorização não entra na busca: a lista não tem coluna dela (DOC-10 §6).
    await cadastrar(oficina.dono, {
      placa: 'BU 3',
      clienteId,
      marca: 'Mazda',
      modelo: 'Demio',
      motorizacao: 'skyactiv',
    });
    expect(await achados('skyactiv')).toEqual([]);
  });
});

describe('Marca, modelo e motorização no cadastro: o que a resposta leva e o que a auditoria guarda', () => {
  // RN-10-016, RN-10-008 [INVIOLÁVEL]
  test('o mecânico cadastra veículo com marca, modelo e motorização novos, e a ficha os devolve', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const gravado = await cadastrar(oficina.mecanico, {
      placa: 'MC 1',
      clienteId,
      marca: 'Mitsuoka',
      modelo: 'Viewt',
      motorizacao: '1.3 especial',
      ano: 2015,
    });
    expect(gravado).toMatchObject({
      marca: 'Mitsuoka',
      modelo: 'Viewt',
      motorizacao: '1.3 especial',
      ano: 2015,
    });
    expect(await catalogoDe(oficina.id)).toEqual({
      marcas: ['Mitsuoka'],
      modelos: ['Mitsuoka/Viewt'],
      motorizacoes: ['Mitsuoka/Viewt/1.3 especial'],
    });
    // A ficha: os campos, e nenhum identificador de catálogo em lugar nenhum do texto (RG-010).
    const resposta = await chamar('get', `/veiculos/${gravado.id}`, oficina.mecanico);
    expect(Object.keys(resposta.body as object).sort()).toEqual(
      [
        'ano',
        'arquivado',
        'cliente',
        'id',
        'marca',
        'modelo',
        'motorizacao',
        'observacao',
        'placa',
        'quilometragem',
        'vencido',
        'vencimentoShaken',
      ].sort(),
    );
    const vinculo = await vinculoDe(gravado.id);
    for (const id of [vinculo.modeloId, vinculo.marcaId, vinculo.motorizacaoId!]) {
      expect(resposta.text).not.toContain(id);
      expect(JSON.stringify(gravado)).not.toContain(id);
    }
  });

  // RN-10-035 [INVIOLÁVEL], LACUNA-001
  test('a auditoria do cadastro tem CRIAR do veículo e de cada linha de catálogo criada, e nenhuma traz nome nem placa', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const desde = await ultimaAuditoria(oficina.id);
    const gravado = await cadastrar(oficina.mecanico, {
      placa: '品川 300 あ 77-78',
      clienteId,
      marca: 'Mitsuoka',
      modelo: 'Viewt',
      motorizacao: '1.3 especial',
      observacao: 'reservada',
    });
    const vinculo = await vinculoDe(gravado.id);
    const linhas = await auditoriaDe(oficina.id, desde);
    const linha = (entidade: string, entidadeId: string | null, requisito: string) => ({
      id: expect.any(Number),
      entidade,
      entidadeId,
      acao: 'CRIAR',
      requisito,
      autorId: oficina.mecanicoId,
      antes: null,
      depois: { arquivado: false },
    });
    // Na ordem em que foram gravadas: de cima para baixo no catálogo, e o veículo por último.
    expect(linhas).toEqual([
      linha('oficina.marca', vinculo.marcaId, 'RN-10-008'),
      linha('oficina.modelo', vinculo.modeloId, 'RN-10-008'),
      linha('oficina.motorizacao', vinculo.motorizacaoId, 'RN-10-008'),
      linha('oficina.veiculo', gravado.id, 'RN-03-012'),
    ]);
    const { rows } = await admin.query<{ texto: string }>(
      `select a::text as texto from plataforma.auditoria a where a.empresa_id = $1 and a.id > $2`,
      [oficina.id, desde],
    );
    const tudo = rows.map((r) => r.texto).join('\n');
    expect(rows).toHaveLength(4);
    // Só texto que identificador, data e hora não formam por acaso: nada de algarismo solto.
    for (const proibido of [
      'Mitsuoka',
      'MITSUOKA',
      'Viewt',
      'VIEWT',
      'especial',
      'ESPECIAL',
      '品川',
      'あ',
      'reservada',
    ]) {
      expect(tudo, proibido).not.toContain(proibido);
    }
    // O controle: o texto lido é mesmo o das quatro linhas, com a entidade de cada uma.
    expect(tudo).toContain('oficina.motorizacao');
    // O segundo carro do mesmo modelo não cria nada no catálogo: só o veículo é auditado.
    const marco = await ultimaAuditoria(oficina.id);
    await cadastrar(oficina.dono, {
      placa: 'AU 2',
      clienteId,
      marca: 'mitsuoka',
      modelo: 'VIEWT',
      motorizacao: '1,3 Especial',
    });
    expect((await auditoriaDe(oficina.id, marco)).map((l) => `${l.acao} ${l.entidade}`)).toEqual([
      'CRIAR oficina.veiculo',
    ]);
  });

  /**
   * A obrigação nomeada da Task 3: o desfazer funciona QUANDO A EXCEÇÃO SOBE até a unidade de
   * trabalho. Aqui a gravação do veículo falha depois de `resolverTrio` ter criado três linhas, e
   * nenhuma delas pode ficar — nem a auditoria delas.
   */
  test('veículo recusado pela placa repetida não deixa marca, modelo, motorização nem auditoria para trás', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const existente = await cadastrar(oficina.dono, { placa: 'RB 1', clienteId });
    const editavel = await cadastrar(oficina.dono, { placa: 'RB 2', clienteId });
    const antes = await retrato();
    const novos = { marca: 'Mitsuoka', modelo: 'Viewt', motorizacao: '1.3 especial' };
    // No cadastro e na edição: os dois resolvem o trio antes de gravar o veículo.
    for (const [verbo, trilha] of [
      ['post', '/veiculos'],
      ['patch', `/veiculos/${editavel.id}`],
    ] as const) {
      const resposta = await chamar(verbo, trilha, oficina.mecanico, {
        placa: 'rb-1',
        clienteId,
        ...novos,
      });
      expect(resposta.status, verbo).toBe(409);
      expect(resposta.body).toEqual(erro('VEI_PLACA_REPETIDA', 'placa', { veiculo: existente.id }));
      expect(await retrato(), verbo).toEqual(antes);
    }
    expect(await catalogoDe(oficina.id)).toEqual({
      marcas: ['Toyota'],
      modelos: ['Toyota/Corolla'],
      motorizacoes: [],
    });
    // O controle: o mesmo pedido, com a placa livre, grava os três.
    await cadastrar(oficina.mecanico, { placa: 'RB 3', clienteId, ...novos });
    expect((await catalogoDe(oficina.id)).motorizacoes).toEqual(['Mitsuoka/Viewt/1.3 especial']);
  });

  test('cliente arquivado ou inexistente recusa o cadastro antes de qualquer linha de catálogo', async () => {
    const oficina = await oficinaNova();
    const arquivado = await clienteNovo(oficina, 'Arquivado');
    await arquivar(oficina.dono, 'clientes', arquivado);
    const antes = await retrato();
    for (const [clienteId, codigo] of [
      [arquivado, 'VEI_CLIENTE_ARQUIVADO'],
      [randomUUID(), 'VEI_CLIENTE_NAO_ENCONTRADO'],
    ] as const) {
      const resposta = await chamar('post', '/veiculos', oficina.dono, {
        placa: 'CA 1',
        clienteId,
        marca: 'Mitsuoka',
        modelo: 'Viewt',
      });
      expect(resposta.body).toEqual(erro(codigo, 'clienteId'));
    }
    expect(await retrato()).toEqual(antes);
  });
});

/**
 * O teto do laço de `acharOuCriar` estourando NO MEIO de uma gravação de veículo, pela rota.
 *
 * É o caso em que "nenhum `catch` entre `resolverTrio` e a unidade de trabalho" carrega a garantia
 * SOZINHO. Na placa repetida quem desfaz é o PostgreSQL: a transação fica abortada pelo `23505`, e
 * nada dela confirmaria nem com a exceção engolida. Aqui o que sobe é um erro do próprio código,
 * com a transação SÃ e a marca e a auditoria dela já gravadas — se algo o engolir, a unidade de
 * trabalho confirma, e a marca fica no catálogo sem veículo nenhum.
 *
 * O adversário é o da Task 3 (marcas-e-modelos.spec.ts): o banco, o índice e o SQL são os reais, e
 * o que se injeta é só o MOMENTO. Antes de cada gravação de modelo, um ocupante toma a forma "VIEWT"
 * na própria conexão do pedido; antes da releitura seguinte, ele é renomeado e a libera — o que o
 * renomear da Task 6 vai poder fazer. Repetido a cada volta, o laço esgota as voltas.
 */
describe('Teto do laço de achar-ou-criar estourando no meio da gravação do veículo', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Devolve quantas gravações de modelo foram tentadas e o que foi auditado no caminho. */
  function adversarioDoModelo(): { gravacoes: () => number; auditadas: () => string[] } {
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
           values ($1, $2, 'Viewt do vencedor', 'VIEWT') returning id`,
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
    return {
      gravacoes: () => gravacoes,
      auditadas: () => auditar.mock.calls.map(([registro]) => registro.entidade),
    };
  }

  test.each([
    ['no cadastro', 'post'],
    ['na edição', 'patch'],
  ] as const)(
    '%s: a rota responde 500 com o código genérico, e nada fica — nem veículo, nem marca, nem modelo, nem motorização, nem auditoria',
    async (_onde, verbo) => {
      const oficina = await oficinaNova();
      const clienteId = await clienteNovo(oficina);
      const existente = await cadastrar(oficina.dono, { placa: 'TT 1', clienteId, ano: 2010 });
      const antes = await retrato();
      const errosAntes = registroDeExecucao.length;

      const espia = adversarioDoModelo();
      const resposta = await chamar(
        verbo,
        verbo === 'post' ? '/veiculos' : `/veiculos/${existente.id}`,
        oficina.mecanico,
        {
          placa: 'TT 2',
          clienteId,
          marca: 'Mitsuoka',
          modelo: 'Viewt',
          motorizacao: '1.3',
          ano: 2015,
        },
      );
      vi.restoreAllMocks();

      // O laço deu as cinco voltas, e ANTES de estourar a marca tinha sido criada e auditada na
      // mesma transação: havia o que desfazer, e a transação não estava abortada pelo banco.
      expect(espia.gravacoes()).toBe(TENTATIVAS_DE_ACHAR_OU_CRIAR);
      expect(espia.auditadas()).toEqual(['oficina.marca']);

      // Nada foi gravado: as quatro tabelas inteiras e a contagem da auditoria, como antes. Vem
      // antes da resposta de propósito: se algo engolir o erro, o que este caso mostra é a marca
      // que ficou no catálogo sem veículo, e não só um código de resposta trocado.
      expect(await retrato()).toEqual(antes);
      expect(await catalogoDe(oficina.id)).toEqual({
        marcas: ['Toyota'],
        modelos: ['Toyota/Corolla'],
        motorizacoes: [],
      });
      // O que a rota devolve: falha de servidor, com o código genérico e a correlação. Sem o texto
      // do erro, sem nome de marca ou de modelo, sem nome de tabela.
      expect(resposta.status).toBe(500);
      expect(resposta.body).toEqual(erro('API_ERRO_INTERNO'));
      expect(resposta.text).not.toMatch(/voltas|índice|Mitsuoka|Viewt|oficina\./);
      // E a falha é barulhenta onde tem de ser: o registro de execução diz o que foi.
      expect(registroDeExecucao.slice(errosAntes).join('\n')).toMatch(
        /modelo: em 5 voltas o índice único recusou a gravação/,
      );

      expect(await contar(oficina.id)).toBe(1);
      expect(await abrir(oficina.dono, existente.id)).toMatchObject({
        placa: 'TT 1',
        marca: 'Toyota',
        modelo: 'Corolla',
        ano: 2010,
      });

      // O controle: sem o adversário, o mesmo pedido grava — a falha era do teto, e não do pedido.
      const depois = await chamar(
        verbo,
        verbo === 'post' ? '/veiculos' : `/veiculos/${existente.id}`,
        oficina.mecanico,
        { placa: 'TT 2', clienteId, marca: 'Mitsuoka', modelo: 'Viewt', motorizacao: '1.3' },
      );
      expect([200, 201]).toContain(depois.status);
      expect((await catalogoDe(oficina.id)).motorizacoes).toEqual(['Mitsuoka/Viewt/1.3']);
    },
  );
});

/**
 * A obrigação nomeada da Task 3, presa aqui: `resolverTrio` é chamado UMA vez por transação e
 * sempre na mesma posição — depois das travas de linha, imediatamente antes de gravar o veículo.
 * Dois trios numa transação, ou o trio antes da trava do veículo numa rota e depois na outra,
 * abrem espera em cruz entre duas gravações.
 *
 * Os espiões só anotam a ordem e deixam a chamada seguir: quem responde é o PostgreSQL.
 */
describe('resolverTrio: uma vez por transação, na mesma posição', () => {
  async function ordemDasChamadas(pedido: () => request.Test): Promise<string[]> {
    const ordem: string[] = [];
    const anotar = (alvo: object, metodo: string, nome: string): { mockRestore(): void } => {
      const metodos = alvo as Record<string, (...args: unknown[]) => unknown>;
      const original = metodos[metodo]!;
      return vi.spyOn(metodos, metodo).mockImplementation((...args) => {
        ordem.push(nome);
        return original.apply(alvo, args);
      });
    };
    const veiculos = aplicacao.get(VeiculoRepositorio);
    const espioes = [
      anotar(veiculos, 'travar', 'trava do veículo'),
      anotar(aplicacao.get(ClienteRepositorio), 'travarParaVinculo', 'trava do cliente'),
      anotar(aplicacao.get(MarcasEModelosService), 'resolverTrio', 'resolverTrio'),
      anotar(veiculos, 'inserir', 'grava o veículo'),
      anotar(veiculos, 'atualizar', 'grava o veículo'),
    ];
    try {
      const resposta = await pedido();
      expect([200, 201], JSON.stringify(resposta.body)).toContain(resposta.status);
    } finally {
      for (const espiao of espioes) espiao.mockRestore();
    }
    return ordem;
  }

  test('no cadastro e em cada forma de edição, a ordem é a mesma e o trio é resolvido no máximo uma vez', async () => {
    const oficina = await oficinaNova();
    const [um, outro] = [await clienteNovo(oficina), await clienteNovo(oficina)];
    const novos = { marca: 'Mitsuoka', modelo: 'Viewt', motorizacao: '1.3' };
    expect(
      await ordemDasChamadas(() =>
        chamar('post', '/veiculos', oficina.dono, { placa: 'OR 1', clienteId: um, ...novos }),
      ),
    ).toEqual(['trava do cliente', 'resolverTrio', 'grava o veículo']);
    const { veiculos } = (await chamar('get', '/veiculos', oficina.dono)).body as {
      veiculos: Item[];
    };
    const trilha = `/veiculos/${veiculos[0]!.id}`;
    // Trio novo, com e sem troca de cliente.
    expect(
      await ordemDasChamadas(() =>
        chamar('patch', trilha, oficina.dono, { marca: 'Honda', modelo: 'Fit', motorizacao: null }),
      ),
    ).toEqual(['trava do veículo', 'resolverTrio', 'grava o veículo']);
    expect(
      await ordemDasChamadas(() =>
        chamar('patch', trilha, oficina.dono, { clienteId: outro, ...novos }),
      ),
    ).toEqual(['trava do veículo', 'trava do cliente', 'resolverTrio', 'grava o veículo']);
    // O mesmo trio de volta: resolve uma vez, e não há o que gravar.
    expect(await ordemDasChamadas(() => chamar('patch', trilha, oficina.dono, novos))).toEqual([
      'trava do veículo',
      'resolverTrio',
    ]);
    // Sem o trio no pedido, o catálogo não é chamado.
    expect(
      await ordemDasChamadas(() => chamar('patch', trilha, oficina.dono, { ano: 2015 })),
    ).toEqual(['trava do veículo', 'grava o veículo']);
  });

  test('editar veículo que não existe, ou de outra oficina, com marca e modelo novos: 404, e nada fica no catálogo de ninguém', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    const daA = await cadastrar(a.dono, { placa: 'NE 1', clienteId: await clienteNovo(a) });
    const antes = await retrato();
    for (const id of [randomUUID(), daA.id]) {
      const resposta = await chamar('patch', `/veiculos/${id}`, b.mecanico, {
        marca: 'Mitsuoka',
        modelo: 'Viewt',
        motorizacao: '1.3',
      });
      expect(resposta.status).toBe(404);
      expect(resposta.body).toEqual(erro('VEI_NAO_ENCONTRADO'));
    }
    expect(await retrato()).toEqual(antes);
    expect(await catalogoDe(b.id)).toEqual({ marcas: [], modelos: [], motorizacoes: [] });
  });
});

// ---------------------------------------------------------------------------
// 5. Trocar o modelo de um veículo que já tem motorização (foco de revisão 1 da CAD-2A)
// ---------------------------------------------------------------------------

/**
 * A chave do veículo para a motorização carrega o modelo (RN-10-004 [INVIOLÁVEL]): a motorização
 * do Fit não acompanha o veículo para o N-BOX. "Não era Fit, era N-BOX" é a edição mais comum do
 * balcão, e tem de gravar — nunca 500, nunca `23503` chegando à tela.
 */
describe('Trocar o modelo de um veículo que já tem motorização (foco de revisão 1)', () => {
  async function hondaFit15() {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, {
      placa: 'TM 1',
      clienteId,
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: '1.5',
      quilometragem: 80000,
    });
    return { oficina, clienteId, veiculo, antes: await vinculoDe(veiculo.id) };
  }

  test('do Fit 1.5 para o N-BOX, sem motorização: grava, e a ficha volta com o modelo novo e sem motorização', async () => {
    const { oficina, veiculo, antes } = await hondaFit15();
    const desde = await ultimaAuditoria(oficina.id);
    // O N-BOX ainda não existe na oficina: nasce nesta edição, pelo mecânico (RN-10-016).
    const resposta = await chamar('patch', `/veiculos/${veiculo.id}`, oficina.mecanico, {
      marca: 'Honda',
      modelo: 'N-BOX',
      motorizacao: null,
    });
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
    expect(resposta.body).toMatchObject({
      id: veiculo.id,
      marca: 'Honda',
      modelo: 'N-BOX',
      motorizacao: null,
      quilometragem: 80000,
    });
    expect(await abrir(oficina.dono, veiculo.id)).toMatchObject({
      marca: 'Honda',
      modelo: 'N-BOX',
      motorizacao: null,
    });
    const depois = await vinculoDe(veiculo.id);
    expect(depois.modeloId).not.toBe(antes.modeloId);
    expect(depois.marcaId).toBe(antes.marcaId);
    expect(depois.motorizacaoId).toBeNull();
    // A "1.5" continua existindo, intacta, no Fit.
    expect(await catalogoDe(oficina.id)).toEqual({
      marcas: ['Honda'],
      modelos: ['Honda/Fit', 'Honda/N-BOX'],
      motorizacoes: ['Honda/Fit/1.5'],
    });
    // A auditoria: o modelo criado, e a edição dizendo QUE campos mudaram, sem conteúdo.
    expect(
      (await auditoriaDe(oficina.id, desde)).map((l) => [l.acao, l.entidade, l.depois]),
    ).toEqual([
      ['CRIAR', 'oficina.modelo', { arquivado: false }],
      ['EDITAR', 'oficina.veiculo', { campos: ['modelo', 'motorizacao'] }],
    ]);
  });

  test('do Fit 1.5 para o N-BOX 660 turbo: a motorização passa a ser a do N-BOX, e a 1.5 fica no Fit', async () => {
    const { oficina, clienteId, veiculo, antes } = await hondaFit15();
    // O N-BOX já existe, com a motorização dele, em outro carro.
    const outro = await cadastrar(oficina.dono, {
      placa: 'TM 2',
      clienteId,
      marca: 'Honda',
      modelo: 'N-BOX',
      motorizacao: '660 turbo',
    });
    const doNBox = await vinculoDe(outro.id);
    const gravado = await editar(oficina.dono, veiculo.id, {
      marca: 'honda',
      modelo: 'n box',
      motorizacao: '６６０　ｔｕｒｂｏ',
    });
    expect(gravado).toMatchObject({ marca: 'Honda', modelo: 'N-BOX', motorizacao: '660 turbo' });
    expect(await vinculoDe(veiculo.id)).toEqual(doNBox);
    const catalogo = await catalogoDe(oficina.id);
    expect(catalogo.motorizacoes).toEqual(['Honda/Fit/1.5', 'Honda/N-BOX/660 turbo']);
    // A "1.5" do Fit é a mesma linha de antes, ligada ao mesmo modelo.
    const { rows } = await admin.query(
      'select modelo_id, nome, arquivado from oficina.motorizacao where id = $1',
      [antes.motorizacaoId],
    );
    expect(rows).toEqual([{ modelo_id: antes.modeloId, nome: '1.5', arquivado: false }]);

    // O mesmo NOME de motorização em outro modelo é outra linha: "1.5" no N-BOX não é a do Fit.
    const comUmCinco = await editar(oficina.dono, veiculo.id, {
      marca: 'Honda',
      modelo: 'N-BOX',
      motorizacao: '1.5',
    });
    expect(comUmCinco.motorizacao).toBe('1.5');
    const agora = await vinculoDe(veiculo.id);
    expect(agora.modeloId).toBe(doNBox.modeloId);
    expect(agora.motorizacaoId).not.toBe(antes.motorizacaoId);
    expect((await catalogoDe(oficina.id)).motorizacoes).toEqual([
      'Honda/Fit/1.5',
      'Honda/N-BOX/1.5',
      'Honda/N-BOX/660 turbo',
    ]);
  });

  test('trocar a marca leva o modelo junto: o mesmo nome de modelo em outra marca é outra linha', async () => {
    const { oficina, veiculo, antes } = await hondaFit15();
    const gravado = await editar(oficina.dono, veiculo.id, {
      marca: 'Toyota',
      modelo: 'Fit',
      motorizacao: '1.5',
    });
    expect(gravado).toMatchObject({ marca: 'Toyota', modelo: 'Fit', motorizacao: '1.5' });
    const depois = await vinculoDe(veiculo.id);
    expect(depois.marcaId).not.toBe(antes.marcaId);
    expect(depois.modeloId).not.toBe(antes.modeloId);
    expect(depois.motorizacaoId).not.toBe(antes.motorizacaoId);
    expect((await catalogoDe(oficina.id)).motorizacoes).toEqual([
      'Honda/Fit/1.5',
      'Toyota/Fit/1.5',
    ]);
  });

  test('marca, modelo e motorização andam juntos na edição: uma ou duas das três chaves é 400, e o veículo não muda', async () => {
    const { oficina, veiculo } = await hondaFit15();
    const antes = await retrato();
    for (const corpo of [
      // O primeiro é o que morde: marca e modelo novos, e a motorização antiga ficando por não
      // ter sido dita. Gravado assim, o banco recusa com `23503` e o balcão recebe 500.
      { marca: 'Honda', modelo: 'N-BOX' },
      { modelo: 'N-BOX' },
      { marca: 'Honda' },
      { motorizacao: '660 turbo' },
      { motorizacao: null },
      { marca: 'Honda', motorizacao: null },
      { modelo: 'N-BOX', motorizacao: null },
      // Com outro campo junto, a recusa é do pedido inteiro: a quilometragem não é gravada.
      { marca: 'Honda', modelo: 'N-BOX', quilometragem: 90000 },
    ]) {
      for (const sessao of [oficina.dono, oficina.mecanico]) {
        const resposta = await chamar('patch', `/veiculos/${veiculo.id}`, sessao, corpo);
        // 400, e nunca 500: nenhum `23503` chega ao balcão.
        expect(resposta.status, JSON.stringify(corpo)).toBe(400);
        expect(resposta.text, JSON.stringify(corpo)).not.toMatch(/23503|foreign key|violates/i);
      }
    }
    expect(await retrato()).toEqual(antes);
    expect(await abrir(oficina.dono, veiculo.id)).toMatchObject({
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: '1.5',
      quilometragem: 80000,
    });
    // Nenhuma falha de servidor ficou registrada por causa desses pedidos.
    expect(registroDeExecucao.join('\n')).not.toMatch(/veiculo_motorizacao_do_mesmo_modelo/);
  });

  test('editar só a quilometragem de um veículo cujo modelo está arquivado: grava, e marca, modelo e motorização não mudam', async () => {
    const { oficina, veiculo, antes } = await hondaFit15();
    await admin.query('update oficina.modelo set arquivado = true where id = $1', [antes.modeloId]);
    const desde = await ultimaAuditoria(oficina.id);
    const gravado = await editar(oficina.mecanico, veiculo.id, { quilometragem: 90000 });
    expect(gravado).toMatchObject({
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: '1.5',
      quilometragem: 90000,
    });
    expect(await vinculoDe(veiculo.id)).toEqual(antes);
    const { rows } = await admin.query('select arquivado from oficina.modelo where id = $1', [
      antes.modeloId,
    ]);
    expect(rows).toEqual([{ arquivado: true }]);
    expect(
      (await auditoriaDe(oficina.id, desde)).map((l) => [l.acao, l.entidade, l.depois]),
    ).toEqual([['EDITAR', 'oficina.veiculo', { campos: ['quilometragem'] }]]);
    // E o formulário que regrava a ficha inteira, com o trio de volta, também grava: o nome do
    // modelo arquivado liga à linha que existe, e ela continua arquivada (RN-10-019).
    const inteiro = await editar(oficina.mecanico, veiculo.id, {
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: '1.5',
      quilometragem: 91000,
    });
    expect(inteiro.quilometragem).toBe(91000);
    expect(await vinculoDe(veiculo.id)).toEqual(antes);
    expect(
      (await admin.query('select arquivado from oficina.modelo where id = $1', [antes.modeloId]))
        .rows,
    ).toEqual([{ arquivado: true }]);
  });

  test('o mesmo trio que já estava gravado, escrito de outro jeito: 200, nada muda e a auditoria não registra edição', async () => {
    const { oficina, veiculo, antes } = await hondaFit15();
    const retratoAntes = await retrato();
    const gravado = await editar(oficina.mecanico, veiculo.id, {
      marca: 'HONDA',
      modelo: 'ｆｉｔ',
      motorizacao: '1,5',
    });
    expect(gravado).toMatchObject({ marca: 'Honda', modelo: 'Fit', motorizacao: '1.5' });
    expect(await vinculoDe(veiculo.id)).toEqual(antes);
    // Nem linha de catálogo nova, nem linha de auditoria, nem `alterado_em` mexido.
    expect(await retrato()).toEqual(retratoAntes);
  });

  test('tirar a motorização de um veículo, e pôr de volta, sem trocar o modelo', async () => {
    const { oficina, veiculo, antes } = await hondaFit15();
    const sem = await editar(oficina.dono, veiculo.id, {
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: null,
    });
    expect(sem.motorizacao).toBeNull();
    expect(await vinculoDe(veiculo.id)).toEqual({ ...antes, motorizacaoId: null });
    const desde = await ultimaAuditoria(oficina.id);
    const com = await editar(oficina.dono, veiculo.id, {
      marca: 'Honda',
      modelo: 'Fit',
      motorizacao: '1.5',
    });
    expect(com.motorizacao).toBe('1.5');
    expect(await vinculoDe(veiculo.id)).toEqual(antes);
    expect((await auditoriaDe(oficina.id, desde)).map((l) => [l.acao, l.depois])).toEqual([
      ['EDITAR', { campos: ['motorizacao'] }],
    ]);
  });
});

// ---------------------------------------------------------------------------
// 6. A corrida por um nome novo, de ponta a ponta, com dois veículos
// ---------------------------------------------------------------------------

/**
 * A Task 3 provou o laço de `acharOuCriar` com a disputa injetada. Aqui a disputa é real: dois
 * pedidos HTTP, duas transações do papel da API, o mesmo nome novo.
 *
 * O primeiro pedido é segurado DEPOIS de `resolverTrio` — parado na trava da tabela do veículo,
 * com a marca e o modelo já gravados e não confirmados. Só então o segundo é disparado, e o caso
 * exige vê-lo parado numa trava de transação cujo bloqueador é o primeiro: ele espera o FIM da
 * transação de quem ganhou, e não só a instrução que criou a marca. Nada disso é medido por tempo.
 */
describe('Corrida por marca e modelo novos, de ponta a ponta (RN-10-010)', () => {
  const NOVOS = { marca: 'Mitsuoka', modelo: 'Viewt' } as const;

  /**
   * Dispara `primeiro` e espera vê-lo parado na gravação do veículo; dispara `segundo` e espera
   * vê-lo parado na transação do primeiro; lê o que está confirmado no banco nesse instante; solta.
   */
  async function emFila(
    oficinaId: string,
    primeiro: () => request.Test,
    segundo: () => request.Test,
  ) {
    const travador = await admin.connect();
    let aResposta: Promise<request.Response>;
    let bResposta: Promise<request.Response>;
    let confirmadoDuranteAEspera: unknown;
    try {
      await travador.query('begin');
      await travador.query('lock table oficina.veiculo in share row exclusive mode');
      aResposta = primeiro().then((r) => r);
      const [a] = await ateQue(
        'o primeiro pedido não chegou à gravação do veículo',
        (esperas) => esperas.length === 1 && naTabelaDoVeiculo(esperas[0]!),
      );
      bResposta = segundo().then((r) => r);
      const esperas = await ateQue(
        'o segundo pedido não ficou esperando a transação do primeiro',
        (lidas) => lidas.length === 2 && lidas.some(naTransacaoDeOutro),
      );
      const b = esperas.find(naTransacaoDeOutro)!;
      // O segundo espera a TRANSAÇÃO do primeiro, que continua aberta e parada no veículo.
      expect(b.bloqueadores).toEqual([a!.pid]);
      expect(esperas.find((e) => e.pid === a!.pid)).toMatchObject({
        tipo: 'relation',
        tabela: 'oficina.veiculo',
      });
      // Enquanto isso, nada do primeiro está confirmado: quem lê de fora não vê marca nem modelo.
      confirmadoDuranteAEspera = await catalogoDe(oficinaId);
    } finally {
      await travador.query('rollback');
      travador.release();
    }
    return {
      a: await aResposta,
      b: await bResposta,
      confirmadoDuranteAEspera,
    };
  }

  test('quem perde espera a transação inteira de quem ganhou, e pendura o veículo na marca e no modelo dela', async () => {
    const oficina = await oficinaNova();
    const [clienteA, clienteB] = [await clienteNovo(oficina), await clienteNovo(oficina)];
    const { a, b, confirmadoDuranteAEspera } = await emFila(
      oficina.id,
      () =>
        chamar('post', '/veiculos', oficina.dono, { placa: 'CR 1', clienteId: clienteA, ...NOVOS }),
      () =>
        chamar('post', '/veiculos', oficina.mecanico, {
          placa: 'CR 2',
          clienteId: clienteB,
          marca: 'ＭＩＴＳＵＯＫＡ',
          modelo: 'viewt',
        }),
    );
    expect(confirmadoDuranteAEspera).toEqual({ marcas: [], modelos: [], motorizacoes: [] });
    expect([a.status, b.status]).toEqual([201, 201]);
    // Uma marca e um modelo, com a grafia de quem ganhou; os dois veículos no mesmo modelo.
    expect(await catalogoDe(oficina.id)).toEqual({
      marcas: ['Mitsuoka'],
      modelos: ['Mitsuoka/Viewt'],
      motorizacoes: [],
    });
    expect(b.body).toMatchObject({ marca: 'Mitsuoka', modelo: 'Viewt' });
    const [doA, doB] = [
      await vinculoDe((a.body as Gravado).id),
      await vinculoDe((b.body as Gravado).id),
    ];
    expect(doB).toEqual(doA);
    // Quem criou as duas linhas foi o primeiro — o dono —, e o segundo não criou nada.
    const criacoes = (await auditoriaDe(oficina.id)).filter(
      (l) => l.acao === 'CRIAR' && l.entidade !== 'oficina.cliente',
    );
    expect(criacoes.map((l) => [l.entidade, l.autorId])).toEqual([
      ['oficina.marca', oficina.donoId],
      ['oficina.modelo', oficina.donoId],
      ['oficina.veiculo', oficina.donoId],
      ['oficina.veiculo', oficina.mecanicoId],
    ]);
  });

  test('se quem ganhou cai por placa repetida, quem esperava cria a marca e o modelo', async () => {
    const oficina = await oficinaNova();
    const [clienteA, clienteB] = [await clienteNovo(oficina), await clienteNovo(oficina)];
    const ocupada = await cadastrar(oficina.dono, { placa: 'CR 9', clienteId: clienteA });
    const desde = await ultimaAuditoria(oficina.id);
    const { a, b, confirmadoDuranteAEspera } = await emFila(
      oficina.id,
      // O primeiro cria a marca, o modelo e uma motorização — e vai cair na placa, que já existe.
      () =>
        chamar('post', '/veiculos', oficina.dono, {
          placa: 'cr-9',
          clienteId: clienteA,
          ...NOVOS,
          motorizacao: '1.3 do que caiu',
        }),
      () =>
        chamar('post', '/veiculos', oficina.mecanico, {
          placa: 'CR 10',
          clienteId: clienteB,
          ...NOVOS,
        }),
    );
    expect(confirmadoDuranteAEspera).toEqual({
      marcas: ['Toyota'],
      modelos: ['Toyota/Corolla'],
      motorizacoes: [],
    });
    expect(a.status).toBe(409);
    expect(a.body).toEqual(erro('VEI_PLACA_REPETIDA', 'placa', { veiculo: ocupada.id }));
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    expect(b.body).toMatchObject({ marca: 'Mitsuoka', modelo: 'Viewt', motorizacao: null });
    // A marca e o modelo existem, uma vez cada; a motorização de quem caiu foi desfeita com ele.
    expect(await catalogoDe(oficina.id)).toEqual({
      marcas: ['Mitsuoka', 'Toyota'],
      modelos: ['Mitsuoka/Viewt', 'Toyota/Corolla'],
      motorizacoes: [],
    });
    expect(await contar(oficina.id)).toBe(2);
    // Quem criou foi quem esperava — o mecânico. De quem caiu não ficou linha nenhuma de auditoria.
    const linhas = await auditoriaDe(oficina.id, desde);
    expect(linhas.map((l) => [l.acao, l.entidade, l.autorId])).toEqual([
      ['CRIAR', 'oficina.marca', oficina.mecanicoId],
      ['CRIAR', 'oficina.modelo', oficina.mecanicoId],
      ['CRIAR', 'oficina.veiculo', oficina.mecanicoId],
    ]);
    const doB = await vinculoDe((b.body as Gravado).id);
    expect(linhas.map((l) => l.entidadeId)).toEqual([
      doB.marcaId,
      doB.modeloId,
      (b.body as Gravado).id,
    ]);
  });

  test('a corrida entre uma edição e um cadastro pelo mesmo modelo novo termina com as duas gravações e um modelo só', async () => {
    const oficina = await oficinaNova();
    const [clienteA, clienteB] = [await clienteNovo(oficina), await clienteNovo(oficina)];
    const editado = await cadastrar(oficina.dono, { placa: 'CR 20', clienteId: clienteA });
    const { a, b } = await emFila(
      oficina.id,
      () =>
        chamar('post', '/veiculos', oficina.dono, {
          placa: 'CR 21',
          clienteId: clienteB,
          marca: 'Toyota',
          modelo: 'Sienta',
        }),
      () =>
        chamar('patch', `/veiculos/${editado.id}`, oficina.mecanico, {
          marca: 'toyota',
          modelo: 'SIENTA',
          motorizacao: null,
        }),
    );
    expect([a.status, b.status]).toEqual([201, 200]);
    expect((await catalogoDe(oficina.id)).modelos).toEqual(['Toyota/Corolla', 'Toyota/Sienta']);
    expect(await vinculoDe(editado.id)).toEqual(await vinculoDe((a.body as Gravado).id));
    expect(b.body).toMatchObject({ marca: 'Toyota', modelo: 'Sienta' });
  });
});
