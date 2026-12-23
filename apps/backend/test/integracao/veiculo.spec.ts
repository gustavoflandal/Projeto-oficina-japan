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
 * "Vencido" depende do dia: todo teste que o afirma fixa o relógio (só o `Date`), e as sessões são
 * emitidas já dentro dele.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import request from 'supertest';
import { AplicacaoModule } from '../../src/aplicacao.module';
import { montarAplicacao } from '../../src/aplicacao';
import { VeiculoRepositorio } from '../../src/cadastro/veiculo.repositorio';
import { carregarConfiguracao, Configuracao } from '../../src/config/configuracao';
import { POOL_BANCO } from '../../src/infra/infra.module';
import type { Papel } from '../../src/seguranca/declaracoes';
import { emitirTokenDeAcesso } from '../../src/seguranca/token';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { cabecalhoDaMarca } from './apoio/marca-de-sessao';
import { derrubarPapeisDescartaveis, nomeDePapelDescartavel } from './apoio/papeis-de-teste';
import { HASH_DE_TESTE, semearOficina } from './apoio/semeadura';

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
  modelo: string;
  cliente: { id: string; nome: string; arquivado: boolean };
  ano: number | null;
  quilometragem: number | null;
  vencimentoShaken: string | null;
  vencido: boolean;
  observacao: string | null;
  arquivado: boolean;
}
type Gravado = Ficha & { avisos: string[] };
type Item = Pick<Ficha, 'id' | 'placa' | 'modelo' | 'cliente' | 'vencimentoShaken' | 'vencido'>;

async function clienteNovo(oficina: Oficina, nome = 'Gustavo Silva'): Promise<string> {
  const resposta = await chamar('post', '/clientes', oficina.dono, { nome });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
  return (resposta.body as { id: string }).id;
}

/** Cadastra pela rota e exige o 201: semeadura que falha calada estragaria o cenário seguinte. */
async function cadastrar(sessao: string, corpo: Corpo): Promise<Gravado> {
  const resposta = await chamar('post', '/veiculos', sessao, {
    modelo: 'Toyota Corolla',
    ...corpo,
  });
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

/** A tabela inteira, por fora da RLS: o que um pedido recusado não pode mudar. */
async function retrato(): Promise<unknown> {
  const { rows } = await admin.query(
    `select (select json_agg(v order by v.id) from oficina.veiculo v) as veiculos,
            (select count(*)::int from plataforma.auditoria) as auditoria`,
  );
  return rows[0];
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

/**
 * Dispara os pedidos com a tabela travada contra escrita (e livre para leitura e `for update`), e
 * só solta quando TODOS estão parados na trava. Assim não há sorte: quem confere em aplicação e
 * depois grava já fez a conferência, todos juntos, antes de qualquer um gravar.
 */
async function aoMesmoTempo(pedidos: (() => request.Test)[]): Promise<request.Response[]> {
  const travador = await admin.connect();
  let respostas: Promise<request.Response>[] = [];
  try {
    await travador.query('begin');
    await travador.query('lock table oficina.veiculo in share row exclusive mode');
    // `then` é o que dispara o pedido do supertest.
    respostas = pedidos.map((pedido) => pedido().then((resposta) => resposta));
    let parados = 0;
    for (let tentativa = 0; tentativa < 400 && parados < pedidos.length; tentativa += 1) {
      await new Promise((resolver) => setTimeout(resolver, 10));
      const { rows } = await admin.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where datname = current_database() and usename = $1 and wait_event_type = 'Lock'`,
        [papelDaApi],
      );
      parados = rows[0]!.n;
    }
    expect(parados, 'os pedidos não chegaram juntos à gravação').toBe(pedidos.length);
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
      modelo: 'Honda Fit',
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
      modelo: 'Toyota Corolla',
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
        modelo: 'Toyota Corolla',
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
        modelo: 'Toyota Corolla',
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
    const respostas = await aoMesmoTempo(
      O_MESMO_CARRO.map(
        (placa, i) => () =>
          chamar('post', '/veiculos', oficina.dono, {
            placa,
            clienteId: clientes[i],
            modelo: 'Toyota Corolla',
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
    modelo: 'Toyota Corolla',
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
          modelo: 'Toyota Corolla',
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
          modelo: 'Toyota Corolla',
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
        modelo: 'Toyota Corolla',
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
        modelo: 'Toyota Corolla',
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
      modelo: 'Toyota Corolla',
      clienteId: gustavo,
    });
    await cadastrar(oficina.dono, {
      placa: '横浜 500 さ 56-78',
      modelo: 'ホンダ　フィット',
      clienteId: yamada,
    });
    const achados = async (busca: string) => placas(await listar(oficina.dono, busca));
    expect(await achados('300あ12')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('１２３４')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('corolla')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('silva')).toEqual(['品川 300 あ 12-34']);
    expect(await achados('ふぃっと')).toEqual(['横浜 500 さ 56-78']);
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
    await editar(oficina.dono, veiculo.id, { modelo: 'Aqua' });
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
    await admin.query(
      `insert into oficina.veiculo
         (empresa_id, cliente_id, placa, placa_normalizada, modelo, modelo_normalizado)
       select $1, $2, 'L' || lpad(n::text, 4, '0'), 'L' || lpad(n::text, 4, '0'), 'Fit', 'FIT'
         from generate_series(1, 201) as n`,
      [oficina.id, clienteId],
    );
    const resposta = await chamar('get', '/veiculos', oficina.dono);
    const corpo = resposta.body as { veiculos: Item[]; cortada: boolean };
    expect(corpo.cortada).toBe(true);
    expect(corpo.veiculos).toHaveLength(200);
    expect(corpo.veiculos[0]!.placa).toBe('L0001');
    expect(Object.keys(corpo.veiculos[0]!).sort()).toEqual(
      ['arquivado', 'cliente', 'id', 'modelo', 'placa', 'vencido', 'vencimentoShaken'].sort(),
    );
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
      modelo: 'Fit',
      clienteId: clienteDaA,
    });
    expect(cruzado.body).toEqual(erro('VEI_CLIENTE_NAO_ENCONTRADO', 'clienteId'));
    const transferido = await chamar('patch', `/veiculos/${daA.id}`, a.dono, {
      clienteId: clienteDaB,
    });
    expect(transferido.body).toEqual(erro('VEI_CLIENTE_NAO_ENCONTRADO', 'clienteId'));
    expect((await abrir(a.dono, daA.id)).cliente.id).toBe(clienteDaA);
    expect((await chamar('get', '/veiculos/nao-e-uuid', a.dono)).status).toBe(404);
  });
});

describe('Obrigatórios, limites e auditoria', () => {
  test('placa, modelo e cliente não se apagam na edição; texto grande demais é recusado', async () => {
    const oficina = await oficinaNova();
    const clienteId = await clienteNovo(oficina);
    const veiculo = await cadastrar(oficina.dono, { placa: 'B 1', clienteId });
    const antes = await retrato();
    for (const [corpo, codigo] of [
      [{ placa: null }, 'VEI_PLACA_OBRIGATORIA'],
      [{ placa: '・・' }, 'VEI_PLACA_SO_SEPARADOR'],
      [{ modelo: '\u3000' }, 'VEI_MODELO_OBRIGATORIO'],
      [{ modelo: null }, 'VEI_MODELO_OBRIGATORIO'],
      [{ clienteId: null }, 'VEI_CLIENTE_OBRIGATORIO'],
      [{ clienteId: 'x' }, 'VEI_CLIENTE_NAO_ENCONTRADO'],
    ] as const) {
      const resposta = await chamar('patch', `/veiculos/${veiculo.id}`, oficina.dono, corpo);
      expect((resposta.body as { codigo: string }).codigo, JSON.stringify(corpo)).toBe(codigo);
    }
    for (const corpo of [
      { placa: 'A'.repeat(51) },
      { placa: '\uFDFA'.repeat(20) },
      { modelo: 'm'.repeat(201) },
      { observacao: 'o'.repeat(2001) },
      { placa: 'B\u00002' },
    ]) {
      const resposta = await chamar('patch', `/veiculos/${veiculo.id}`, oficina.dono, corpo);
      expect(resposta.status, Object.keys(corpo)[0]).toBe(400);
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
