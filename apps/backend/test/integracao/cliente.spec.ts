/**
 * Backend do cliente (DOC-02), contra PostgreSQL real e pela mesma montagem do processo: a guarda
 * global, o filtro de erro e as rotas são os de produção. Nenhuma rota de ensaio.
 *
 * Os cenários do DOC-02 §5 estão transcritos com o nome que têm lá (skill testes-gherkin), cada um
 * com o ID da regra. Depois deles vêm os casos tortos e os limites de cada regra, e as quatro
 * coisas em que esta parte pode errar feio:
 * 1. o texto da busca nunca é lido como padrão: `%`, `_` e `\` são caracteres comuns;
 * 2. termo que normaliza para vazio é busca ausente (RN-02-004a), nunca "casa tudo";
 * 3. arquivado não reaparece: nem na lista, nem na busca, nem no aviso de duplicata, e veículo
 *    arquivado não entra na contagem;
 * 4. cada rota cobra o papel que declara, medido pedido a pedido (RN-02-009, RN-02-010).
 *
 * A API conecta com papel descartável comum, sem superusuário e sem BYPASSRLS. O superusuário do
 * teste (`admin`) só semeia e confere por fora da RLS; nunca afirma isolamento.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Client, escapeIdentifier, escapeLiteral, Pool } from 'pg';
import request from 'supertest';
import { AplicacaoModule } from '../../src/aplicacao.module';
import { montarAplicacao } from '../../src/aplicacao';
import { UnidadeDeTrabalho } from '../../src/banco/unidade-de-trabalho';
import { ClienteRepositorio } from '../../src/cadastro/cliente.repositorio';
import {
  normalizarTelefone,
  normalizarTexto,
  pareceLeitura,
} from '../../src/comum/forma-normalizada';
import { carregarConfiguracao, Configuracao } from '../../src/config/configuracao';
import { POOL_BANCO } from '../../src/infra/infra.module';
import type { Papel } from '../../src/seguranca/declaracoes';
import { emitirTokenDeAcesso } from '../../src/seguranca/token';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { derrubarPapeisDescartaveis, nomeDePapelDescartavel } from './apoio/papeis-de-teste';
import { HASH_DE_TESTE, semearOficina } from './apoio/semeadura';

const NOME_DO_BANCO = 'oficina_teste_cliente';

/** Sorteados a cada execução: nenhuma credencial fixa no repositório (RG-015). */
const SEGREDO_DO_TOKEN = randomBytes(32).toString('hex');
const SENHA_DO_BANCO = randomBytes(24).toString('hex');

let banco: BancoMigrado;
let admin: Pool;
let aplicacao: INestApplication;
let configuracao: Configuracao;
let papelDaApi: string;
let porta: number;
/** As linhas do registro de execução: é só nele que aparece o requisito de cada recusa. */
const registroDeExecucao: string[] = [];

/** Uma oficina só do teste que a criou: nenhum cenário enxerga cliente de outro. */
interface Oficina {
  readonly id: string;
  readonly donoId: string;
  readonly mecanicoId: string;
  /** Cabeçalho de cookie com a sessão de cada um. */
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

function chamar(
  verbo: 'get' | 'post' | 'patch' | 'delete' | 'put',
  trilha: string,
  sessao: string | undefined,
  opcoes: { corpo?: unknown; consulta?: Record<string, string> } = {},
) {
  const pedido = request(aplicacao.getHttpServer())[verbo](trilha);
  if (sessao !== undefined) void pedido.set('Cookie', sessao);
  if (opcoes.consulta !== undefined) void pedido.query(opcoes.consulta);
  if (opcoes.corpo !== undefined) return pedido.send(opcoes.corpo as object);
  return pedido;
}

interface Ficha {
  id: string;
  nome: string;
  leitura: string | null;
  telefone: string | null;
  observacao: string | null;
  arquivado: boolean;
  veiculos: number;
}
interface Item {
  id: string;
  nome: string;
  leitura: string | null;
  telefone: string | null;
  veiculos: number;
}

/** Cadastra pela rota e exige o 201: semeadura que falha calada estragaria o cenário seguinte. */
async function cadastrar(sessao: string, corpo: Corpo): Promise<Ficha> {
  const resposta = await chamar('post', '/clientes', sessao, { corpo });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
  return resposta.body as Ficha;
}

async function listar(sessao: string, busca?: string): Promise<Item[]> {
  const resposta = await chamar(
    'get',
    '/clientes',
    sessao,
    busca === undefined ? {} : { consulta: { busca } },
  );
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  expect(Object.keys(resposta.body as object)).toEqual(['clientes']);
  return (resposta.body as { clientes: Item[] }).clientes;
}

async function parecidos(sessao: string, digitado: Record<string, string>): Promise<Item[]> {
  const resposta = await chamar('get', '/clientes/parecidos', sessao, { consulta: digitado });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  expect(Object.keys(resposta.body as object)).toEqual(['clientes']);
  return (resposta.body as { clientes: Item[] }).clientes;
}

const nomes = (clientes: readonly { nome: string }[]): string[] => clientes.map((c) => c.nome);

async function arquivar(sessao: string, id: string): Promise<void> {
  const resposta = await chamar('post', `/clientes/${id}/arquivar`, sessao);
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
}

/** A linha gravada, lida por fora da RLS. */
async function linhaDe(id: string): Promise<Record<string, unknown>> {
  const { rows } = await admin.query('select * from oficina.cliente where id = $1', [id]);
  expect(rows).toHaveLength(1);
  return rows[0] as Record<string, unknown>;
}

async function contarClientes(empresaId: string): Promise<number> {
  const { rows } = await admin.query<{ n: number }>(
    'select count(*)::int as n from oficina.cliente where empresa_id = $1',
    [empresaId],
  );
  return rows[0]!.n;
}

/** Veículo semeado por fora: o backend do veículo é da Task 8. */
async function veiculoSemeado(
  empresaId: string,
  clienteId: string,
  opcoes: { arquivado?: boolean } = {},
): Promise<string> {
  const placa = `T${randomBytes(5).toString('hex').toUpperCase()}`;
  const { rows } = await admin.query<{ id: string }>(
    `insert into oficina.veiculo (empresa_id, cliente_id, placa, placa_normalizada, modelo, arquivado)
     values ($1, $2, $3, $3, 'Toyota Corolla', $4) returning id`,
    [empresaId, clienteId, placa, opcoes.arquivado ?? false],
  );
  return rows[0]!.id;
}

async function auditoriaDe(entidadeId: string): Promise<Record<string, unknown>[]> {
  const { rows } = await admin.query(
    `select acao, requisito, autor_id, origem, entidade, antes, depois
       from plataforma.auditoria where entidade_id = $1 order by id`,
    [entidadeId],
  );
  return rows as Record<string, unknown>[];
}

/**
 * Pedido cru, sem cliente HTTP que reescreva a trilha: o que está em `caminho` é o que vai para o
 * servidor, byte a byte. Herança da Task 4: teste cujo próprio cliente limpa o ataque é falso verde.
 */
function pedidoCru(caminho: string, sessao: string): Promise<{ status: number; corpo: string }> {
  return new Promise((resolver, rejeitar) => {
    const pedido = http.request(
      { host: '127.0.0.1', port: porta, method: 'GET', path: caminho, headers: { Cookie: sessao } },
      (resposta) => {
        const pedacos: Buffer[] = [];
        resposta.on('data', (pedaco: Buffer) => pedacos.push(pedaco));
        resposta.on('end', () =>
          resolver({
            status: resposta.statusCode ?? 0,
            corpo: Buffer.concat(pedacos).toString('utf8'),
          }),
        );
      },
    );
    pedido.on('error', rejeitar);
    pedido.end();
  });
}

const erro = (codigo: string, campo?: string) =>
  campo === undefined
    ? { codigo, correlacao: expect.any(String) }
    : { codigo, campo, correlacao: expect.any(String) };

const SEM_PERMISSAO = erro('SEG_SEM_PERMISSAO');
const NAO_AUTENTICADO = erro('SEG_NAO_AUTENTICADO');
const NAO_ENCONTRADO = erro('CLI_NAO_ENCONTRADO');
const DADO_INVALIDO = erro('API_DADO_INVALIDO');

/** O requisito citado na recusa de um pedido, lido do registro de execução pela correlação. */
function requisitoDaRecusa(correlacao: string): string | undefined {
  const linhas = registroDeExecucao.filter((linha) => linha.includes(correlacao));
  return /requisito=(\S+)/.exec(linhas.join('\n'))?.[1];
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
  // A aplicação de produção, sem nada acrescentado.
  aplicacao = await montarAplicacao(AplicacaoModule.com(configuracao), configuracao, {
    log: guardar,
    warn: guardar,
    error: guardar,
  });
  await aplicacao.listen(0, '127.0.0.1');
  porta = ((aplicacao.getHttpServer() as http.Server).address() as AddressInfo).port;
});

afterAll(async () => {
  vi.restoreAllMocks();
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
  vi.restoreAllMocks();
});

describe('Premissas do teste', () => {
  test('a API conecta com papel comum: a RLS vale para ela', async () => {
    const { rows } = await aplicacao.get<Pool>(POOL_BANCO).query(
      `select session_user::text as papel, rolsuper, rolbypassrls
           from pg_roles where rolname = session_user`,
    );
    expect(rows).toEqual([{ papel: papelDaApi, rolsuper: false, rolbypassrls: false }]);
  });

  test('a oficina semeada tem um dono e um mecânico', async () => {
    const oficina = await oficinaNova();
    const { rows } = await admin.query(
      'select id, papel from plataforma.usuario where empresa_id = $1 order by papel',
      [oficina.id],
    );
    expect(rows).toEqual([
      { id: oficina.donoId, papel: 'dono' },
      { id: oficina.mecanicoId, papel: 'mecanico' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Os cenários do DOC-02 §5, com o nome que têm lá
// ---------------------------------------------------------------------------

describe('DOC-02 §5 — cenários', () => {
  // RN-02-004
  test('achar cliente japonês digitando hiragana', async () => {
    const oficina = await oficinaNova();
    await cadastrar(oficina.dono, { nome: '山田太郎', leitura: 'ヤマダタロウ' });
    await cadastrar(oficina.dono, { nome: '鈴木一郎', leitura: 'スズキイチロウ' });
    expect(nomes(await listar(oficina.dono, 'やまだ'))).toEqual(['山田太郎']);
  });

  // RN-02-004
  test('achar cliente brasileiro por trecho do nome', async () => {
    const oficina = await oficinaNova();
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    await cadastrar(oficina.dono, { nome: 'Bruno Souza' });
    expect(nomes(await listar(oficina.dono, 'silva'))).toEqual(['Gustavo Silva']);
  });

  // RN-02-002
  test('recusar cadastro sem nome', async () => {
    const oficina = await oficinaNova();
    const resposta = await chamar('post', '/clientes', oficina.dono, { corpo: { nome: '\u3000' } });
    expect(resposta.status).toBe(422);
    // A mensagem é da interface (RG-008): o código diz que o nome é obrigatório, e em que campo.
    expect(resposta.body).toEqual(erro('CLI_NOME_OBRIGATORIO', 'nome'));
    expect(requisitoDaRecusa((resposta.body as { correlacao: string }).correlacao)).toBe(
      'RN-02-002',
    );
    expect(await contarClientes(oficina.id)).toBe(0);
  });

  // RN-02-002
  test('recusar nome que é só separador', async () => {
    const oficina = await oficinaNova();
    const resposta = await chamar('post', '/clientes', oficina.dono, { corpo: { nome: 'ー' } });
    expect(resposta.status).toBe(422);
    expect(resposta.body).toEqual(erro('CLI_NOME_SO_SEPARADOR', 'nome'));
    expect(await contarClientes(oficina.id)).toBe(0);
  });

  // RN-02-003
  test('recusar leitura escrita em kanji', async () => {
    const oficina = await oficinaNova();
    const resposta = await chamar('post', '/clientes', oficina.dono, {
      corpo: { nome: '山田太郎', leitura: '山田' },
    });
    expect(resposta.status).toBe(422);
    // O código diz o porquê: a leitura aceita só kana.
    expect(resposta.body).toEqual(erro('CLI_LEITURA_SO_KANA', 'leitura'));
    expect(requisitoDaRecusa((resposta.body as { correlacao: string }).correlacao)).toBe(
      'RN-02-003',
    );
    expect(await contarClientes(oficina.id)).toBe(0);
  });

  // RN-02-003
  test('recusar leitura que é só separador', async () => {
    const oficina = await oficinaNova();
    const resposta = await chamar('post', '/clientes', oficina.dono, {
      corpo: { nome: '山田太郎', leitura: 'ー' },
    });
    expect(resposta.status).toBe(422);
    expect(resposta.body).toEqual(erro('CLI_LEITURA_SO_SEPARADOR', 'leitura'));
    expect(await contarClientes(oficina.id)).toBe(0);
  });

  // RN-02-003
  test('aceitar leitura de nome estrangeiro com separador', async () => {
    const oficina = await oficinaNova();
    const resposta = await chamar('post', '/clientes', oficina.dono, {
      corpo: { nome: 'Gustavo Silva', leitura: 'グスタボ・シルバ' },
    });
    expect(resposta.status).toBe(201);
    expect(resposta.body).toEqual({
      id: expect.any(String),
      nome: 'Gustavo Silva',
      leitura: 'グスタボ・シルバ',
      telefone: null,
      observacao: null,
      arquivado: false,
      veiculos: 0,
    });
    const linha = await linhaDe((resposta.body as Ficha).id);
    expect(linha).toMatchObject({
      empresa_id: oficina.id,
      nome: 'Gustavo Silva',
      nome_normalizado: 'GUSTAVOSILVA',
      leitura: 'グスタボ・シルバ',
      leitura_normalizada: 'グスタボシルバ',
      telefone: null,
      telefone_normalizado: null,
      arquivado: false,
    });
  });

  // RN-02-005
  test('ordenar pela leitura quando ela existe', async () => {
    const oficina = await oficinaNova();
    await cadastrar(oficina.dono, { nome: '山田太郎', leitura: 'ヤマダタロウ' });
    await cadastrar(oficina.dono, { nome: '鈴木一郎', leitura: 'スズキイチロウ' });
    expect(nomes(await listar(oficina.dono))).toEqual(['鈴木一郎', '山田太郎']);
  });

  // RN-02-006
  test('achar cliente pelo telefone digitado de outro jeito', async () => {
    const oficina = await oficinaNova();
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva', telefone: '090-1234-5678' });
    await cadastrar(oficina.dono, { nome: 'Bruno Souza', telefone: '080-9999-0000' });
    expect(nomes(await listar(oficina.dono, '09012345678'))).toEqual(['Gustavo Silva']);
  });

  // RN-02-004a
  test('busca que vira vazia não casa a oficina inteira', async () => {
    const oficina = await oficinaNova();
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva', telefone: '090-1234-5678' });
    await cadastrar(oficina.dono, { nome: '山田太郎', leitura: 'ヤマダタロウ' });
    await cadastrar(oficina.dono, { nome: 'ユー・リー' });
    const semBusca = await listar(oficina.dono);
    expect(semBusca).toHaveLength(3);
    // A lista sai sem filtro, como se nada tivesse sido procurado: a mesma, na mesma ordem.
    expect(await listar(oficina.dono, 'ー')).toEqual(semBusca);
    // E nenhum aviso de duplicata aparece, em campo nenhum.
    expect(await parecidos(oficina.dono, { nome: 'ー' })).toEqual([]);
    expect(await parecidos(oficina.dono, { leitura: 'ー' })).toEqual([]);
    expect(await parecidos(oficina.dono, { telefone: 'ー' })).toEqual([]);
    expect(await parecidos(oficina.dono, { nome: 'ー', leitura: 'ー', telefone: 'ー' })).toEqual(
      [],
    );
  });

  // RN-02-011
  test('avisar de possível duplicata sem impedir', async () => {
    const oficina = await oficinaNova();
    const existente = await cadastrar(oficina.dono, {
      nome: 'Gustavo Silva',
      telefone: '090-1234-5678',
    });
    // O balcão começa a cadastrar outro cliente com o mesmo telefone, digitado de outro jeito.
    const aviso = await parecidos(oficina.dono, { nome: 'Gustavo S.', telefone: '090 1234 5678' });
    expect(aviso).toEqual([
      {
        id: existente.id,
        nome: 'Gustavo Silva',
        leitura: null,
        telefone: '090-1234-5678',
        veiculos: 0,
      },
    ]);
    // E o cadastro continua possível.
    const outro = await cadastrar(oficina.dono, { nome: 'Gustavo S.', telefone: '090 1234 5678' });
    expect(outro.id).not.toBe(existente.id);
    expect(await contarClientes(oficina.id)).toBe(2);
  });

  // RN-02-007 [INVIOLÁVEL]
  test('não existe apagar cliente', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    // O dono procura como apagar: nenhuma rota atende o verbo, em trilha nenhuma do cadastro.
    for (const trilha of [
      `/clientes/${cliente.id}`,
      '/clientes',
      `/clientes/${cliente.id}/apagar`,
      `/clientes/${cliente.id}/arquivar`,
    ]) {
      const resposta = await chamar('delete', trilha, oficina.dono);
      expect(resposta.status, trilha).toBe(404);
    }
    for (const trilha of [`/clientes/${cliente.id}/apagar`, `/clientes/${cliente.id}/excluir`]) {
      expect((await chamar('post', trilha, oficina.dono)).status, trilha).toBe(404);
    }
    expect((await linhaDe(cliente.id)).arquivado).toBe(false);
    // A única remoção oferecida é arquivar: a linha continua lá.
    await arquivar(oficina.dono, cliente.id);
    expect((await linhaDe(cliente.id)).arquivado).toBe(true);
    expect(await contarClientes(oficina.id)).toBe(1);
  });

  // RN-02-010
  test('mecânico cadastra e edita cliente', async () => {
    const oficina = await oficinaNova();
    const cadastro = await chamar('post', '/clientes', oficina.mecanico, {
      corpo: { nome: 'Gustavo Silva', telefone: '090-1234-5678' },
    });
    expect(cadastro.status).toBe(201);
    const id = (cadastro.body as Ficha).id;
    const correcao = await chamar('patch', `/clientes/${id}`, oficina.mecanico, {
      corpo: { telefone: '080-1111-2222' },
    });
    expect(correcao.status).toBe(200);
    expect(correcao.body).toMatchObject({ id, nome: 'Gustavo Silva', telefone: '080-1111-2222' });
    expect(await linhaDe(id)).toMatchObject({
      telefone: '080-1111-2222',
      telefone_normalizado: '08011112222',
    });
  });

  // RN-02-009 [INVIOLÁVEL]
  test('mecânico não arquiva cliente', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    const resposta = await chamar('post', `/clientes/${cliente.id}/arquivar`, oficina.mecanico);
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual(SEM_PERMISSAO);
    // E o cliente continua ativo: no banco e na lista.
    expect((await linhaDe(cliente.id)).arquivado).toBe(false);
    expect(nomes(await listar(oficina.mecanico))).toEqual(['Gustavo Silva']);
  });

  // RN-02-008 [INVIOLÁVEL]
  test('arquivar cliente que tem veículo', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, {
      nome: 'Gustavo Silva',
      telefone: '090-1234-5678',
    });
    const veiculoId = await veiculoSemeado(oficina.id, cliente.id);
    const resposta = await chamar('post', `/clientes/${cliente.id}/arquivar`, oficina.dono);
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ id: cliente.id, arquivado: true, veiculos: 1 });
    // O cliente sai da busca do balcão.
    expect(await listar(oficina.dono)).toEqual([]);
    expect(await listar(oficina.dono, 'silva')).toEqual([]);
    expect(await listar(oficina.dono, '09012345678')).toEqual([]);
    // E o veículo continua ligado a ele.
    const { rows } = await admin.query(
      'select cliente_id, arquivado from oficina.veiculo where id = $1',
      [veiculoId],
    );
    expect(rows).toEqual([{ cliente_id: cliente.id, arquivado: false }]);
  });

  // RN-02-001 [INVIOLÁVEL]
  test('consulta sem contexto de oficina falha', async () => {
    const oficina = await oficinaNova();
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    const repositorio = aplicacao.get(ClienteRepositorio);
    // Conexão nova, que nunca recebeu contexto: quem falha é a leitura da variável.
    const nova = new Client({ connectionString: configuracao.bancoUrl });
    await nova.connect();
    try {
      await expect(nova.query('select count(*) from oficina.cliente')).rejects.toThrow(
        /unrecognized configuration parameter "app\.empresa_id"/,
      );
    } finally {
      await nova.end();
    }
    // Conexão reaproveitada, que já teve contexto numa transação: quem falha é o cast. A conexão
    // é segurada com connect(): pool.query a descartaria na primeira falha.
    const pool = new Pool({ connectionString: configuracao.bancoUrl, max: 1 });
    const reaproveitada = await pool.connect();
    try {
      await reaproveitada.query('begin');
      await reaproveitada.query(`select set_config('app.empresa_id', $1, true)`, [oficina.id]);
      const dentro = await reaproveitada.query('select count(*)::int as n from oficina.cliente');
      expect(dentro.rows).toEqual([{ n: 1 }]);
      await reaproveitada.query('commit');
      await expect(reaproveitada.query('select count(*) from oficina.cliente')).rejects.toThrow(
        /invalid input syntax for type uuid: ""/,
      );
      // As consultas do próprio repositório, fora da unidade de trabalho: falham, não devolvem
      // zero linhas. Cada uma nesta mesma conexão, que continua sem contexto.
      await expect(repositorio.listar(reaproveitada, oficina.id, {})).rejects.toThrow(/uuid/);
      await expect(
        repositorio.listar(reaproveitada, oficina.id, { texto: 'GUSTAVO' }),
      ).rejects.toThrow(/uuid/);
      await expect(
        repositorio.parecidos(reaproveitada, oficina.id, { nome: 'GUSTAVOSILVA' }),
      ).rejects.toThrow(/uuid/);
      await expect(repositorio.buscar(reaproveitada, oficina.id, randomUUID())).rejects.toThrow(
        /uuid/,
      );
    } finally {
      reaproveitada.release();
      await pool.end();
    }
  });
});

// ---------------------------------------------------------------------------
// 1. O texto da busca nunca é padrão (RN-02-004, foco de revisão 2)
// ---------------------------------------------------------------------------

describe('Busca: curinga é caractere comum', () => {
  let oficina: Oficina;
  const NOMES = [
    'Algodão 100% puro',
    'Peça a_b',
    'Peça axb',
    'Caminho c\\d',
    'Tudo x%_\\y',
    'Barra e percentual z\\%w',
    'Gustavo Silva',
  ];
  /**
   * A busca olha três colunas, e o curinga tem de ser caractere comum nas três. Estes clientes têm
   * leitura e telefone e nenhum caractere especial no nome: se o termo virasse padrão em qualquer
   * das duas colunas, `%` os traria todos.
   */
  const COM_OUTROS_CAMPOS: Corpo[] = [
    { nome: 'Com Leitura', leitura: 'ヤマダ' },
    { nome: 'Fone Comum', telefone: '090-1234' },
    { nome: 'Fone P', telefone: '5%5' },
    { nome: 'Fone S', telefone: '5_5' },
    { nome: 'Fone B', telefone: '5\\5' },
  ];
  const TOTAL = NOMES.length + COM_OUTROS_CAMPOS.length;
  const COM_PERCENTUAL = ['Algodão 100% puro', 'Barra e percentual z\\%w', 'Tudo x%_\\y', 'Fone P'];
  const COM_SUBLINHADO = ['Peça a_b', 'Tudo x%_\\y', 'Fone S'];
  const COM_BARRA = ['Barra e percentual z\\%w', 'Caminho c\\d', 'Tudo x%_\\y', 'Fone B'];

  beforeAll(async () => {
    oficina = await oficinaNova();
    for (const nome of NOMES) await cadastrar(oficina.dono, { nome });
    for (const corpo of COM_OUTROS_CAMPOS) await cadastrar(oficina.dono, corpo);
  });

  test.each([
    ['%', COM_PERCENTUAL],
    ['_', COM_SUBLINHADO],
    ['\\', COM_BARRA],
    ['%_\\', ['Tudo x%_\\y']],
    ['\\%', ['Barra e percentual z\\%w']],
    ['a_b', ['Peça a_b']],
    ['a%b', []],
    ['%%', []],
    ['__', []],
    ['\\\\', []],
    ['%silva', []],
    ['silva%', []],
    ['s_lva', []],
    ['100%', ['Algodão 100% puro']],
    ['100_', []],
    // No telefone e na leitura também: cada um casa só o seu.
    ['5%5', ['Fone P']],
    ['5_5', ['Fone S']],
    ['5\\5', ['Fone B']],
    ['5%', ['Fone P']],
    ['_5', ['Fone S']],
    ['090%', []],
    ['0_0', []],
    ['ヤ%', []],
    ['ヤ_ダ', []],
    ['ヤマダ', ['Com Leitura']],
    // Largura total: o NFKC traz para a forma comum, e continua caractere, não curinga.
    ['％', COM_PERCENTUAL],
    ['＿', COM_SUBLINHADO],
    ['＼', COM_BARRA],
  ])('procurar %s acha só quem tem o caractere', async (busca, esperado) => {
    const achados = nomes(await listar(oficina.dono, busca));
    expect([...achados].sort()).toEqual([...esperado].sort());
    // Nunca a oficina inteira.
    expect(achados.length).toBeLessThan(TOTAL);
  });

  /**
   * O mesmo, sem cliente HTTP no caminho: a trilha vai escrita à mão. `%25` é o `%` codificado;
   * `%` solto é codificação inválida, que o servidor entrega como veio.
   */
  test.each([
    ['%25', COM_PERCENTUAL],
    ['%', COM_PERCENTUAL],
    ['_', COM_SUBLINHADO],
    ['%5C', COM_BARRA],
    ['%25_%5C', ['Tudo x%_\\y']],
    ['%25%25', []],
    ['5%255', ['Fone P']],
    ['5_5', ['Fone S']],
  ])('pedido cru com busca=%s', async (cru, esperado) => {
    const resposta = await pedidoCru(`/clientes?busca=${cru}`, oficina.dono);
    expect(resposta.status).toBe(200);
    const achados = nomes((JSON.parse(resposta.corpo) as { clientes: Item[] }).clientes);
    expect([...achados].sort()).toEqual([...esperado].sort());
  });

  test('o aviso de duplicata também não lê curinga', async () => {
    for (const digitado of ['%', '_', '%%', '\\', 'Gustavo Silv_', 'Gustavo%', '%Silva']) {
      expect(await parecidos(oficina.dono, { nome: digitado }), digitado).toEqual([]);
      expect(await parecidos(oficina.dono, { telefone: digitado }), digitado).toEqual([]);
    }
    for (const digitado of ['ヤ%', 'ヤ_ダ', '%', '_']) {
      expect(await parecidos(oficina.dono, { leitura: digitado }), digitado).toEqual([]);
    }
    // Igualdade exata: cada telefone casa só o seu.
    expect(nomes(await parecidos(oficina.dono, { telefone: '5_5' }))).toEqual(['Fone S']);
    expect(nomes(await parecidos(oficina.dono, { telefone: '5%5' }))).toEqual(['Fone P']);
    expect(nomes(await parecidos(oficina.dono, { telefone: '5\\5' }))).toEqual(['Fone B']);
  });

  test('busca de 10 000 caracteres responde, e não devolve ninguém', async () => {
    expect(await listar(oficina.dono, 'a'.repeat(10_000))).toEqual([]);
    expect(await listar(oficina.dono, '%'.repeat(3_000))).toEqual([]);
    // 10 000 kana não cabem na linha do pedido: quem recusa é o servidor HTTP, antes da rota.
    const resposta = await chamar('get', '/clientes', oficina.dono, {
      consulta: { busca: 'や'.repeat(10_000) },
    }).catch((falha: { status?: number; code?: string }) => ({
      status: falha.status ?? falha.code,
    }));
    expect([431, 'ECONNRESET']).toContain(resposta.status);
    // E a rota continua de pé.
    expect(await listar(oficina.dono)).toHaveLength(TOTAL);
  });

  test('busca com caractere de controle é recusada, e não vira erro do banco', async () => {
    for (const cru of ['%00', 'a%00b', '%01', '%7F']) {
      const resposta = await pedidoCru(`/clientes?busca=${cru}`, oficina.dono);
      expect(resposta.status, cru).toBe(400);
      expect(JSON.parse(resposta.corpo), cru).toEqual(DADO_INVALIDO);
    }
    const aviso = await pedidoCru('/clientes/parecidos?nome=%00', oficina.dono);
    expect(aviso.status).toBe(400);
  });

  test('busca repetida ou em forma de objeto é recusada, e não lida pela metade', async () => {
    for (const cru of ['busca=a&busca=b', 'busca%5Bx%5D=a', 'busca%5B%5D=a']) {
      const resposta = await pedidoCru(`/clientes?${cru}`, oficina.dono);
      expect(resposta.status, cru).toBe(400);
    }
    for (const cru of ['nome=a&nome=b', 'telefone%5Bx%5D=1', 'leitura%5B%5D=%E3%82%A2']) {
      const resposta = await pedidoCru(`/clientes/parecidos?${cru}`, oficina.dono);
      expect(resposta.status, cru).toBe(400);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Termo que normaliza para vazio é busca ausente (RN-02-004a)
// ---------------------------------------------------------------------------

describe('Busca: termo que normaliza para vazio (RN-02-004a)', () => {
  let oficina: Oficina;
  let semBusca: Item[];

  beforeAll(async () => {
    oficina = await oficinaNova();
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva', telefone: '090-1234-5678' });
    await cadastrar(oficina.dono, {
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '(080) 1',
    });
    await cadastrar(oficina.dono, { nome: 'Sem Telefone' });
    // Telefone só de separador: aceito como digitado, e a forma normalizada dele é vazia.
    await cadastrar(oficina.dono, { nome: 'Telefone Torto', telefone: 'ー' });
    semBusca = await listar(oficina.dono);
    expect(semBusca).toHaveLength(4);
  });

  test('a premissa: o telefone torto está gravado com forma normalizada vazia', async () => {
    const torto = semBusca.find((cliente) => cliente.nome === 'Telefone Torto')!;
    expect(await linhaDe(torto.id)).toMatchObject({ telefone: 'ー', telefone_normalizado: '' });
  });

  test.each([
    ['vazio', ''],
    ['espaço', ' '],
    ['espaços e tabulação', ' \t  '],
    ['espaço de largura total', '\u3000'],
    ['prolongador', 'ー'],
    ['hífen', '-'],
    ['pontos do meio', '・・'],
    ['travessão e menos', '\u2015\u2212'],
    ['separadores de meia largura', 'ｰ･'],
    ['mistura', ' ー\u3000- ・ '],
  ])('%s: a lista sai sem filtro e o aviso não mostra ninguém', async (_caso, termo) => {
    expect(normalizarTexto(termo)).toBe('');
    expect(await listar(oficina.dono, termo)).toEqual(semBusca);
    expect(await parecidos(oficina.dono, { nome: termo })).toEqual([]);
    expect(await parecidos(oficina.dono, { leitura: termo })).toEqual([]);
    expect(await parecidos(oficina.dono, { telefone: termo })).toEqual([]);
    expect(await parecidos(oficina.dono, { nome: termo, leitura: termo, telefone: termo })).toEqual(
      [],
    );
  });

  /**
   * A armadilha que a regra não nomeia: `()` tem forma de TEXTO não vazia e forma de TELEFONE
   * vazia. A metade do telefone não pode virar "contém vazio", que casaria todo cliente com
   * telefone — nem "igual a vazio", que casaria o telefone torto.
   */
  test.each([['()'], ['( )'], ['（）'], ['(-)']])(
    'procurar %s não casa todo cliente que tem telefone',
    async (termo) => {
      expect(normalizarTexto(termo)).not.toBe('');
      expect(normalizarTelefone(termo)).toBe('');
      expect(await listar(oficina.dono, termo)).toEqual([]);
      expect(await parecidos(oficina.dono, { telefone: termo })).toEqual([]);
      expect(await parecidos(oficina.dono, { nome: termo, telefone: termo })).toEqual([]);
    },
  );

  test('sem parâmetro nenhum, o aviso de duplicata não mostra ninguém', async () => {
    expect(await parecidos(oficina.dono, {})).toEqual([]);
  });

  test('campo vazio não apaga o filtro do campo preenchido', async () => {
    expect(
      nomes(await parecidos(oficina.dono, { nome: 'ー', leitura: '', telefone: '09012345678' })),
    ).toEqual(['Gustavo Silva']);
  });

  /** A segunda linha de defesa: o repositório não monta filtro com termo vazio, venha de onde vier. */
  test('o repositório recusa termo vazio em vez de consultar com ele', async () => {
    const repositorio = aplicacao.get(ClienteRepositorio);
    const unidade = aplicacao.get(UnidadeDeTrabalho);
    const contexto = {
      empresaId: oficina.id,
      autor: { tipo: 'SISTEMA', nome: 'teste-do-cliente' },
      origem: 'TAREFA',
    } as const;
    for (const filtro of [{ texto: '' }, { telefone: '' }, { texto: 'A', telefone: '' }]) {
      await expect(
        unidade.emTransacao(contexto, (conexao) => repositorio.listar(conexao, oficina.id, filtro)),
      ).rejects.toThrow(/termo vazio/);
    }
    for (const digitado of [{ nome: '' }, { leitura: '' }, { telefone: '' }]) {
      await expect(
        unidade.emTransacao(contexto, (conexao) =>
          repositorio.parecidos(conexao, oficina.id, digitado),
        ),
      ).rejects.toThrow(/termo vazio/);
    }
  });
});

// ---------------------------------------------------------------------------
// Busca e ordenação: o caminho certo além dos cenários (RN-02-004, 005, 006)
// ---------------------------------------------------------------------------

describe('Busca por nome, leitura e telefone', () => {
  let oficina: Oficina;

  beforeAll(async () => {
    oficina = await oficinaNova();
    await cadastrar(oficina.dono, {
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '(090) 1234-5678',
    });
    await cadastrar(oficina.dono, { nome: '鈴木一郎', leitura: 'すずき　いちろう' });
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva', leitura: 'ｸﾞｽﾀﾎﾞ･ｼﾙﾊﾞ' });
    await cadastrar(oficina.dono, { nome: 'ana', telefone: '０８０ー１１１１ー２２２２' });
    await cadastrar(oficina.dono, { nome: 'Bruno' });
    await cadastrar(oficina.dono, { nome: '阿部', leitura: 'あべ' });
  });

  test.each([
    // RN-02-004: trecho, no nome e na leitura, pela forma normalizada.
    ['やまだ', ['山田太郎']],
    ['ヤマダ', ['山田太郎']],
    ['ﾔﾏﾀﾞ', ['山田太郎']],
    ['たろう', ['山田太郎']],
    ['太郎', ['山田太郎']],
    ['スズキ', ['鈴木一郎']],
    ['すずきいち', ['鈴木一郎']],
    ['ぐすたぼ', ['Gustavo Silva']],
    ['グスタボシルバ', ['Gustavo Silva']],
    ['GUSTAVO', ['Gustavo Silva']],
    ['ｇｕｓｔａｖｏ　ｓｉｌｖａ', ['Gustavo Silva']],
    ['tavo sil', ['Gustavo Silva']],
    ['AN', ['ana']],
    ['n', ['ana', 'Bruno']],
    ['não existe', []],
    // RN-02-006: telefone pela forma normalizada, sem parênteses.
    ['09012345678', ['山田太郎']],
    ['090-1234-5678', ['山田太郎']],
    ['(090)1234', ['山田太郎']],
    ['０９０ー１２３４', ['山田太郎']],
    ['1234', ['山田太郎']],
    ['080-1111', ['ana']],
    ['08011112222', ['ana']],
    ['0', ['ana', '山田太郎']],
  ])('procurar %s', async (busca, esperado) => {
    expect(nomes(await listar(oficina.dono, busca)).sort()).toEqual([...esperado].sort());
  });

  // RN-02-005: leitura quando existe, nome quando não; binário sobre a forma normalizada.
  test('a lista ordena pela leitura normalizada, e pelo nome normalizado quando não há leitura', async () => {
    const lista = await listar(oficina.dono);
    // ANA < BRUNO < アベ < グスタボシルバ < スズキイチロウ < ヤマダタロウ
    expect(nomes(lista)).toEqual(['ana', 'Bruno', '阿部', 'Gustavo Silva', '鈴木一郎', '山田太郎']);
    // A resposta da lista: o que a tela mostra (DOC-02 §6) e o identificador para abrir a ficha.
    expect(lista[0]).toEqual({
      id: expect.any(String),
      nome: 'ana',
      leitura: null,
      telefone: '０８０ー１１１１ー２２２２',
      veiculos: 0,
    });
  });

  test('o resultado da busca sai na mesma ordem da lista', async () => {
    expect(nomes(await listar(oficina.dono, 'a'))).toEqual(['ana', 'Gustavo Silva']);
    expect(nomes(await listar(oficina.dono, '0'))).toEqual(['ana', '山田太郎']);
  });

  test('a ordem é a binária do banco, e não a da localidade', async () => {
    const outra = await oficinaNova();
    // Em ordenação de localidade "a" viria antes de "B"; em binário, sobre a forma normalizada,
    // "ABE" < "B" < "ZÉ" < "ÁLVARO" (Á é U+00C1, depois de todo o ASCII).
    for (const nome of ['Zé', 'Álvaro', 'b', 'abe']) await cadastrar(outra.dono, { nome });
    expect(nomes(await listar(outra.dono))).toEqual(['abe', 'b', 'Zé', 'Álvaro']);
  });

  test('nunca se ordena por texto vazio: toda linha tem chave de ordenação preenchida', async () => {
    const { rows } = await admin.query(
      `select count(*)::int as n from oficina.cliente
        where coalesce(leitura_normalizada, nome_normalizado) = ''`,
    );
    expect(rows).toEqual([{ n: 0 }]);
  });
});

// ---------------------------------------------------------------------------
// Aviso de duplicata (RN-02-011)
// ---------------------------------------------------------------------------

describe('Aviso de duplicata (RN-02-011)', () => {
  let oficina: Oficina;

  beforeAll(async () => {
    oficina = await oficinaNova();
    await cadastrar(oficina.dono, {
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '090-1234-5678',
    });
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva', telefone: '080-1111-2222' });
    await cadastrar(oficina.dono, { nome: 'Gustavo Silva Junior' });
  });

  test.each([
    [{ nome: 'gustavo  silva' }, ['Gustavo Silva']],
    [{ nome: 'ＧＵＳＴＡＶＯ ＳＩＬＶＡ' }, ['Gustavo Silva']],
    [{ nome: '山田太郎' }, ['山田太郎']],
    [{ leitura: 'やまだ たろう' }, ['山田太郎']],
    [{ telefone: '09012345678' }, ['山田太郎']],
    [{ telefone: '(090) 1234 5678' }, ['山田太郎']],
    // Nome digitado em kana casa a leitura de quem já existe, e vice-versa.
    [{ nome: 'やまだたろう' }, ['山田太郎']],
    // Um campo de cada cliente: aparecem os dois.
    [{ nome: 'Gustavo Silva', telefone: '090-1234-5678' }, ['Gustavo Silva', '山田太郎']],
    // É a forma inteira que casa, não um trecho: aviso de duplicata não é busca.
    [{ nome: 'Gustavo' }, []],
    [{ nome: 'Silva' }, []],
    [{ telefone: '090' }, []],
    [{ leitura: 'やまだ' }, []],
    // Telefone não casa nome, nem nome casa telefone.
    [{ nome: '09012345678' }, []],
    [{ telefone: 'Gustavo Silva' }, []],
  ])('digitado %j', async (digitado, esperado) => {
    expect(nomes(await parecidos(oficina.dono, digitado as Record<string, string>)).sort()).toEqual(
      [...esperado].sort(),
    );
  });

  test('é aviso, não bloqueio: o mesmo nome, a mesma leitura e o mesmo telefone entram de novo', async () => {
    const repetido = await cadastrar(oficina.mecanico, {
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '090-1234-5678',
    });
    expect(
      (await parecidos(oficina.dono, { telefone: '090-1234-5678' })).map((c) => c.id),
    ).toContain(repetido.id);
    expect(await parecidos(oficina.dono, { telefone: '090-1234-5678' })).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// 3. Arquivado não reaparece (RN-02-008 [INVIOLÁVEL], foco de revisão 4)
// ---------------------------------------------------------------------------

describe('Arquivado não reaparece pela porta dos fundos (RN-02-008)', () => {
  let oficina: Oficina;
  let arquivado: Ficha;
  let ativo: Ficha;

  beforeAll(async () => {
    oficina = await oficinaNova();
    arquivado = await cadastrar(oficina.dono, {
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '090-1234-5678',
    });
    ativo = await cadastrar(oficina.dono, { nome: 'Gustavo Silva', telefone: '080-1111-2222' });
    await veiculoSemeado(oficina.id, arquivado.id);
    await veiculoSemeado(oficina.id, ativo.id);
    await veiculoSemeado(oficina.id, ativo.id);
    await veiculoSemeado(oficina.id, ativo.id, { arquivado: true });
    await arquivar(oficina.dono, arquivado.id);
  });

  test('não aparece na lista', async () => {
    expect(nomes(await listar(oficina.dono))).toEqual(['Gustavo Silva']);
    expect(nomes(await listar(oficina.mecanico))).toEqual(['Gustavo Silva']);
  });

  test.each([['山田'], ['やまだ'], ['ヤマダタロウ'], ['09012345678'], ['090'], ['太郎']])(
    'não aparece na busca por %s',
    async (busca) => {
      expect(await listar(oficina.dono, busca)).toEqual([]);
    },
  );

  test('busca que vira vazia continua sem ele', async () => {
    expect(nomes(await listar(oficina.dono, 'ー'))).toEqual(['Gustavo Silva']);
    expect(nomes(await listar(oficina.dono, ''))).toEqual(['Gustavo Silva']);
  });

  test.each([
    [{ nome: '山田太郎' }],
    [{ leitura: 'ヤマダタロウ' }],
    [{ nome: 'やまだたろう' }],
    [{ telefone: '090-1234-5678' }],
    [{ nome: '山田太郎', leitura: 'ヤマダタロウ', telefone: '09012345678' }],
  ])('não aparece no aviso de duplicata para %j', async (digitado) => {
    expect(await parecidos(oficina.dono, digitado as Record<string, string>)).toEqual([]);
  });

  test('veículo arquivado não entra na contagem: na lista, na ficha e no aviso', async () => {
    expect(await listar(oficina.dono)).toEqual([
      {
        id: ativo.id,
        nome: 'Gustavo Silva',
        leitura: null,
        telefone: '080-1111-2222',
        veiculos: 2,
      },
    ]);
    const ficha = await chamar('get', `/clientes/${ativo.id}`, oficina.dono);
    expect(ficha.body).toMatchObject({ veiculos: 2 });
    expect((await parecidos(oficina.dono, { nome: 'Gustavo Silva' }))[0]).toMatchObject({
      veiculos: 2,
    });
    // A premissa: os três veículos existem, e um está arquivado.
    const { rows } = await admin.query(
      `select arquivado, count(*)::int as n from oficina.veiculo
        where cliente_id = $1 group by arquivado order by arquivado`,
      [ativo.id],
    );
    expect(rows).toEqual([
      { arquivado: false, n: 2 },
      { arquivado: true, n: 1 },
    ]);
  });

  test('a contagem não soma veículo de outro cliente nem de outra oficina', async () => {
    const outra = await oficinaNova();
    const deLa = await cadastrar(outra.dono, { nome: 'Gustavo Silva' });
    await veiculoSemeado(outra.id, deLa.id);
    expect(await listar(outra.dono)).toMatchObject([{ id: deLa.id, veiculos: 1 }]);
    expect(await listar(oficina.dono)).toMatchObject([{ id: ativo.id, veiculos: 2 }]);
  });

  test('a ficha do arquivado continua abrindo pelo identificador, e diz que está arquivado', async () => {
    const resposta = await chamar('get', `/clientes/${arquivado.id}`, oficina.mecanico);
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({
      id: arquivado.id,
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '090-1234-5678',
      observacao: null,
      arquivado: true,
      veiculos: 1,
    });
  });

  test('editar o arquivado não o traz de volta', async () => {
    const resposta = await chamar('patch', `/clientes/${arquivado.id}`, oficina.mecanico, {
      corpo: { observacao: 'ligou perguntando do carro' },
    });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ arquivado: true });
    expect(nomes(await listar(oficina.dono))).toEqual(['Gustavo Silva']);
    expect(await parecidos(oficina.dono, { nome: '山田太郎' })).toEqual([]);
  });

  test('arquivar de novo não muda nada nem grava segunda auditoria', async () => {
    const antes = await auditoriaDe(arquivado.id);
    const resposta = await chamar('post', `/clientes/${arquivado.id}/arquivar`, oficina.dono);
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ arquivado: true });
    expect(await auditoriaDe(arquivado.id)).toEqual(antes);
  });

  test('desarquivado pelo dono, volta à lista, à busca e ao aviso', async () => {
    const outra = await oficinaNova();
    const cliente = await cadastrar(outra.dono, { nome: '山田太郎', telefone: '090-1234-5678' });
    await arquivar(outra.dono, cliente.id);
    expect(await listar(outra.dono)).toEqual([]);
    const resposta = await chamar('post', `/clientes/${cliente.id}/desarquivar`, outra.dono);
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ id: cliente.id, arquivado: false });
    expect(nomes(await listar(outra.dono))).toEqual(['山田太郎']);
    expect(nomes(await listar(outra.dono, '山田'))).toEqual(['山田太郎']);
    expect(nomes(await parecidos(outra.dono, { telefone: '09012345678' }))).toEqual(['山田太郎']);
    // Desarquivar o que não está arquivado não muda nada.
    const denovo = await chamar('post', `/clientes/${cliente.id}/desarquivar`, outra.dono);
    expect(denovo.status).toBe(200);
    expect((await auditoriaDe(cliente.id)).map((linha) => linha.acao)).toEqual([
      'CRIAR',
      'ARQUIVAR',
      'DESARQUIVAR',
    ]);
  });
});

// ---------------------------------------------------------------------------
// 4. Papel cobrado em cada rota (RN-02-009 [INVIOLÁVEL], RN-02-010, ADR-0020)
// ---------------------------------------------------------------------------

describe('Papel em cada rota do cliente', () => {
  type Verbo = 'get' | 'post' | 'patch';
  interface RotaDoCliente {
    readonly verbo: Verbo;
    /** Como o Express registra. */
    readonly trilha: string;
    readonly exige: 'dono' | 'qualquer';
    readonly sucesso: number;
    readonly corpo?: Corpo;
  }
  /**
   * TODAS as rotas do cadastro de cliente, com o papel que cada uma exige. A varredura de rotas da
   * guarda decide por nome de trilha e só conhece /arquivar e /desarquivar; esta tabela é conferida
   * contra o que o Express atende, então rota nova que não entrar aqui derruba o primeiro teste.
   */
  const ROTAS: readonly RotaDoCliente[] = [
    {
      verbo: 'post',
      trilha: '/clientes',
      exige: 'qualquer',
      sucesso: 201,
      corpo: { nome: 'Novo' },
    },
    { verbo: 'get', trilha: '/clientes', exige: 'qualquer', sucesso: 200 },
    { verbo: 'get', trilha: '/clientes/parecidos', exige: 'qualquer', sucesso: 200 },
    { verbo: 'get', trilha: '/clientes/:id', exige: 'qualquer', sucesso: 200 },
    {
      verbo: 'patch',
      trilha: '/clientes/:id',
      exige: 'qualquer',
      sucesso: 200,
      corpo: { observacao: 'x' },
    },
    { verbo: 'post', trilha: '/clientes/:id/arquivar', exige: 'dono', sucesso: 200 },
    { verbo: 'post', trilha: '/clientes/:id/desarquivar', exige: 'dono', sucesso: 200 },
  ];

  const pedir = (rota: RotaDoCliente, id: string, sessao: string | undefined) =>
    chamar(rota.verbo, rota.trilha.replace(':id', id), sessao, { corpo: rota.corpo });

  test('a tabela cobre toda rota de cliente que o Express atende, e nenhuma é de apagar', () => {
    interface Camada {
      route?: { path: string; methods: Record<string, boolean> };
    }
    const express = aplicacao.getHttpAdapter().getInstance() as { _router: { stack: Camada[] } };
    const atendidas = express._router.stack
      .filter((camada) => camada.route !== undefined)
      .flatMap((camada) =>
        Object.keys(camada.route!.methods).map((metodo) => `${metodo} ${camada.route!.path}`),
      )
      .filter((rota) => /\/clientes/i.test(rota))
      .sort();
    expect(atendidas).toEqual(ROTAS.map((rota) => `${rota.verbo} ${rota.trilha}`).sort());
    // RN-02-007: nenhuma rota de DELETE no sistema inteiro.
    expect(express._router.stack.filter((camada) => camada.route?.methods.delete === true)).toEqual(
      [],
    );
  });

  describe.each(ROTAS)('$verbo $trilha', (rota) => {
    let oficina: Oficina;
    let cliente: Ficha;

    beforeAll(async () => {
      oficina = await oficinaNova();
      cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    });

    test('sem sessão: 401, e nada muda', async () => {
      const antes = await linhaDe(cliente.id);
      const total = await contarClientes(oficina.id);
      const resposta = await pedir(rota, cliente.id, undefined);
      expect(resposta.status).toBe(401);
      expect(resposta.body).toEqual(NAO_AUTENTICADO);
      expect(await linhaDe(cliente.id)).toEqual(antes);
      expect(await contarClientes(oficina.id)).toBe(total);
    });

    test('sessão de usuário removido: 401, e nada muda', async () => {
      const fantasma = sessaoDe(oficina.id, randomUUID());
      const antes = await linhaDe(cliente.id);
      const resposta = await pedir(rota, cliente.id, fantasma);
      expect(resposta.status).toBe(401);
      expect(await linhaDe(cliente.id)).toEqual(antes);
    });

    if (rota.exige === 'dono') {
      test('mecânico: 403, nada muda e nada é auditado', async () => {
        // Para o desarquivar ter o que desfazer, e a recusa não passar por "já estava assim".
        const arquivadoAntes = rota.trilha.endsWith('/desarquivar');
        const alvo = await cadastrar(oficina.dono, { nome: 'Alvo' });
        if (arquivadoAntes) await arquivar(oficina.dono, alvo.id);
        const antes = await linhaDe(alvo.id);
        const auditoriaAntes = await auditoriaDe(alvo.id);
        const resposta = await pedir(rota, alvo.id, oficina.mecanico);
        expect(resposta.status).toBe(403);
        expect(resposta.body).toEqual(SEM_PERMISSAO);
        expect(await linhaDe(alvo.id)).toEqual(antes);
        expect(antes.arquivado).toBe(arquivadoAntes);
        expect(await auditoriaDe(alvo.id)).toEqual(auditoriaAntes);
      });

      test('mecânico é recusado também em cliente que não existe: a recusa vem antes da procura', async () => {
        const resposta = await pedir(rota, randomUUID(), oficina.mecanico);
        expect(resposta.status).toBe(403);
      });

      test('o papel vale no pedido seguinte: mecânico promovido passa, dono rebaixado não', async () => {
        const outra = await oficinaNova();
        const alvo = await cadastrar(outra.dono, { nome: 'Alvo' });
        await admin.query(`update plataforma.usuario set papel = 'dono' where id = $1`, [
          outra.mecanicoId,
        ]);
        expect((await pedir(rota, alvo.id, outra.mecanico)).status).toBe(rota.sucesso);
        await admin.query(`update plataforma.usuario set papel = 'mecanico' where id = $1`, [
          outra.donoId,
        ]);
        expect((await pedir(rota, alvo.id, outra.dono)).status).toBe(403);
      });
    } else {
      test('mecânico é aceito', async () => {
        const resposta = await pedir(rota, cliente.id, oficina.mecanico);
        expect(resposta.status, JSON.stringify(resposta.body)).toBe(rota.sucesso);
      });
    }

    test('dono é aceito', async () => {
      const resposta = await pedir(rota, cliente.id, oficina.dono);
      expect(resposta.status, JSON.stringify(resposta.body)).toBe(rota.sucesso);
    });

    if (rota.trilha.includes(':id')) {
      test('usuário de outra oficina: 404 igual ao de cliente que não existe, e nada muda', async () => {
        const outra = await oficinaNova();
        const antes = await linhaDe(cliente.id);
        const deFora = await pedir(rota, cliente.id, outra.dono);
        const inexistente = await pedir(rota, randomUUID(), outra.dono);
        expect(deFora.status).toBe(404);
        expect(deFora.body).toEqual(NAO_ENCONTRADO);
        expect(inexistente.status).toBe(404);
        expect(inexistente.body).toEqual(NAO_ENCONTRADO);
        expect(await linhaDe(cliente.id)).toEqual(antes);
        expect(await auditoriaDe(cliente.id)).toEqual(
          expect.not.arrayContaining([expect.objectContaining({ autor_id: outra.donoId })]),
        );
      });

      test.each([
        ['não-é-uuid'],
        ['123'],
        ['00000000-0000-0000-0000-00000000000g'],
        ["' or 1=1 --"],
      ])('identificador %s: 404, e não erro do banco', async (id) => {
        const resposta = await pedir(rota, encodeURIComponent(id), oficina.dono);
        expect(resposta.status).toBe(404);
        expect(resposta.body).toEqual(NAO_ENCONTRADO);
      });
    }
  });

  test('arquivar não entra pela edição: o campo não existe no corpo, para dono nem mecânico', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    for (const sessao of [oficina.mecanico, oficina.dono]) {
      const edicao = await chamar('patch', `/clientes/${cliente.id}`, sessao, {
        corpo: { arquivado: true },
      });
      expect(edicao.status).toBe(400);
      expect(edicao.body).toEqual(DADO_INVALIDO);
      const cadastro = await chamar('post', '/clientes', sessao, {
        corpo: { nome: 'Outro', arquivado: true },
      });
      expect(cadastro.status).toBe(400);
    }
    expect((await linhaDe(cliente.id)).arquivado).toBe(false);
    expect(await contarClientes(oficina.id)).toBe(1);
    // E o caminho inverso: mecânico não desarquiva editando.
    await arquivar(oficina.dono, cliente.id);
    const volta = await chamar('patch', `/clientes/${cliente.id}`, oficina.mecanico, {
      corpo: { arquivado: false },
    });
    expect(volta.status).toBe(400);
    expect((await linhaDe(cliente.id)).arquivado).toBe(true);
  });

  test('a recusa do mecânico cita a regra da guarda no registro, e nada vai para o corpo', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    const resposta = await chamar('post', `/clientes/${cliente.id}/arquivar`, oficina.mecanico);
    expect(Object.keys(resposta.body as object).sort()).toEqual(['codigo', 'correlacao']);
    expect(requisitoDaRecusa((resposta.body as { correlacao: string }).correlacao)).toBe('RG-016');
  });
});

// ---------------------------------------------------------------------------
// Isolamento entre oficinas pela rota (RN-02-001 [INVIOLÁVEL])
// ---------------------------------------------------------------------------

describe('Isolamento entre oficinas (RN-02-001)', () => {
  test('uma oficina não lista, não procura e não é avisada de cliente de outra', async () => {
    const a = await oficinaNova();
    const b = await oficinaNova();
    await cadastrar(a.dono, { nome: 'Gustavo Silva', leitura: 'グスタボ', telefone: '090-1' });
    await cadastrar(b.dono, { nome: '山田太郎' });
    expect(nomes(await listar(b.dono))).toEqual(['山田太郎']);
    expect(await listar(b.dono, 'silva')).toEqual([]);
    expect(await listar(b.dono, '0901')).toEqual([]);
    expect(await parecidos(b.dono, { nome: 'Gustavo Silva' })).toEqual([]);
    expect(await parecidos(b.dono, { leitura: 'グスタボ' })).toEqual([]);
    expect(await parecidos(b.dono, { telefone: '090-1' })).toEqual([]);
    expect(nomes(await listar(a.dono))).toEqual(['Gustavo Silva']);
  });

  test('a oficina do cliente novo é a da sessão: o corpo não a escolhe', async () => {
    const a = await oficinaNova();
    const b = await oficinaNova();
    for (const campo of ['empresa_id', 'empresaId', 'id']) {
      const resposta = await chamar('post', '/clientes', a.dono, {
        corpo: { nome: 'Gustavo Silva', [campo]: b.id },
      });
      expect(resposta.status, campo).toBe(400);
    }
    expect(await contarClientes(a.id)).toBe(0);
    expect(await contarClientes(b.id)).toBe(0);
    const gravado = await cadastrar(a.mecanico, { nome: 'Gustavo Silva' });
    expect((await linhaDe(gravado.id)).empresa_id).toBe(a.id);
  });

  test('sessão com a oficina trocada e o usuário de outra: 401', async () => {
    const a = await oficinaNova();
    const b = await oficinaNova();
    await cadastrar(a.dono, { nome: 'Gustavo Silva' });
    const cruzada = sessaoDe(a.id, b.donoId);
    expect((await chamar('get', '/clientes', cruzada)).status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// Proibição 13 do DOC-00 §7 [INVIOLÁVEL]: texto, sem nome, na unidade de trabalho
// ---------------------------------------------------------------------------

describe('Toda consulta de cliente vai como texto, dentro da unidade de trabalho', () => {
  test('nenhuma rota consulta por instrução nomeada, direto no pool, ou fora da transação com contexto', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva', telefone: '090-1' });
    const pedidos: (() => Promise<{ status: number }>)[] = [
      () => chamar('post', '/clientes', oficina.dono, { corpo: { nome: 'Outro' } }),
      () => chamar('get', '/clientes', oficina.dono),
      () => chamar('get', '/clientes', oficina.dono, { consulta: { busca: 'silva' } }),
      () => chamar('get', '/clientes/parecidos', oficina.dono, { consulta: { telefone: '0901' } }),
      () => chamar('get', `/clientes/${cliente.id}`, oficina.dono),
      () =>
        chamar('patch', `/clientes/${cliente.id}`, oficina.dono, { corpo: { telefone: '080-2' } }),
      () => chamar('post', `/clientes/${cliente.id}/arquivar`, oficina.dono),
      () => chamar('post', `/clientes/${cliente.id}/desarquivar`, oficina.dono),
    ];
    let tocaramCliente = 0;
    for (const [indice, pedir] of pedidos.entries()) {
      const espiaoDoCliente = vi.spyOn(Client.prototype, 'query');
      const espiaoDoPool = vi.spyOn(Pool.prototype, 'query');
      let chamadas: { conexao: unknown; argumentos: unknown[] }[];
      let diretoNoPool: number;
      try {
        const resposta = await pedir();
        expect(resposta.status, `pedido ${indice}`).toBeLessThan(300);
        chamadas = espiaoDoCliente.mock.calls.map((argumentos, i) => ({
          conexao: espiaoDoCliente.mock.contexts[i],
          argumentos,
        }));
        diretoNoPool = espiaoDoPool.mock.calls.length;
      } finally {
        espiaoDoCliente.mockRestore();
        espiaoDoPool.mockRestore();
      }
      expect(diretoNoPool, `pedido ${indice}`).toBe(0);
      // A forma de objeto é a única que aceita `name`: nenhuma chamada a usa.
      for (const { argumentos } of chamadas) expect(typeof argumentos[0]).toBe('string');
      // Conexão a conexão: só se toca dado de oficina entre o set_config e o commit.
      const porConexao = new Map<unknown, string[]>();
      for (const { conexao, argumentos } of chamadas) {
        porConexao.set(conexao, [...(porConexao.get(conexao) ?? []), String(argumentos[0])]);
      }
      for (const textos of porConexao.values()) {
        let estado: 'fora' | 'aberta' | 'com-contexto' = 'fora';
        for (const texto of textos) {
          if (texto === 'begin') estado = 'aberta';
          else if (/set_config\('app\.empresa_id', \$1, true\)/.test(texto)) {
            expect(estado).toBe('aberta');
            estado = 'com-contexto';
          } else if (texto === 'commit' || texto === 'rollback') estado = 'fora';
          else {
            expect(estado, texto).toBe('com-contexto');
            if (/oficina\.cliente/.test(texto)) tocaramCliente += 1;
          }
        }
        expect(estado).toBe('fora');
      }
    }
    // O espião enxergou as consultas de cliente: sem isto o teste passaria sem olhar nada.
    expect(tocaramCliente).toBeGreaterThanOrEqual(pedidos.length);
  });

  test('o texto digitado nunca entra no SQL: vai como parâmetro', async () => {
    const oficina = await oficinaNova();
    const marca = `MARCA${randomBytes(6).toString('hex').toUpperCase()}`;
    const espiao = vi.spyOn(Client.prototype, 'query');
    await cadastrar(oficina.dono, { nome: marca, telefone: marca, observacao: marca });
    await listar(oficina.dono, marca);
    await parecidos(oficina.dono, { nome: marca, leitura: 'ア', telefone: marca });
    const textos = espiao.mock.calls.map((argumentos) => String(argumentos[0]));
    espiao.mockRestore();
    expect(textos.some((texto) => /oficina\.cliente/.test(texto))).toBe(true);
    for (const texto of textos) expect(texto).not.toContain(marca);
  });
});

// ---------------------------------------------------------------------------
// Apagar não existe (RN-02-007 [INVIOLÁVEL])
// ---------------------------------------------------------------------------

describe('Apagar não existe (RN-02-007)', () => {
  test('o papel da API não tem o privilégio, e a tentativa falha dentro da unidade de trabalho', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    const pool = aplicacao.get<Pool>(POOL_BANCO);
    const { rows } = await pool.query(
      `select has_table_privilege(session_user, 'oficina.cliente', 'DELETE') as apaga,
              has_table_privilege(session_user, 'oficina.cliente', 'TRUNCATE') as trunca`,
    );
    expect(rows).toEqual([{ apaga: false, trunca: false }]);
    const unidade = aplicacao.get(UnidadeDeTrabalho);
    await expect(
      unidade.emTransacao(
        { empresaId: oficina.id, autor: { tipo: 'SISTEMA', nome: 'teste' }, origem: 'TAREFA' },
        (conexao) => conexao.query('delete from oficina.cliente where id = $1', [cliente.id]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await contarClientes(oficina.id)).toBe(1);
  });

  test('o código do cadastro não tem instrução nem rota de apagar', () => {
    const pasta = join(__dirname, '../../src/cadastro');
    const arquivos = readdirSync(pasta).filter((nome) => nome.endsWith('.ts'));
    expect(arquivos).toEqual(expect.arrayContaining(['cliente.repositorio.ts']));
    for (const arquivo of arquivos) {
      const texto = readFileSync(join(pasta, arquivo), 'utf8');
      expect(texto, arquivo).not.toMatch(/\bdelete\b|\btruncate\b|@Delete/i);
    }
  });
});

// ---------------------------------------------------------------------------
// Validação: caso torto e limite de RN-02-002 e RN-02-003
// ---------------------------------------------------------------------------

describe('Nome (RN-02-002)', () => {
  let oficina: Oficina;
  beforeAll(async () => {
    oficina = await oficinaNova();
  });

  test.each([
    ['ausente', {}],
    ['vazio', { nome: '' }],
    ['espaços', { nome: '   ' }],
    ['espaço de largura total', { nome: '\u3000\u3000' }],
    ['tabulação e espaço inquebrável', { nome: '\t\u00a0 ' }],
  ])('nome %s: obrigatório', async (_caso, corpo) => {
    const resposta = await chamar('post', '/clientes', oficina.dono, { corpo });
    expect(resposta.status).toBe(422);
    expect(resposta.body).toEqual(erro('CLI_NOME_OBRIGATORIO', 'nome'));
  });

  test.each([['ー'], ['-'], ['・・'], [' - ー ・ '], ['\u2015'], ['\u2212'], ['ｰ']])(
    'nome %s: só separador',
    async (nome) => {
      const resposta = await chamar('post', '/clientes', oficina.dono, { corpo: { nome } });
      expect(resposta.status).toBe(422);
      expect(resposta.body).toEqual(erro('CLI_NOME_SO_SEPARADOR', 'nome'));
      expect(requisitoDaRecusa((resposta.body as { correlacao: string }).correlacao)).toBe(
        'RN-02-002',
      );
    },
  );

  test.each([[null], [123], [true], [['Gustavo']], [{ texto: 'Gustavo' }]])(
    'nome que não é texto (%j): dado inválido',
    async (nome) => {
      const resposta = await chamar('post', '/clientes', oficina.dono, { corpo: { nome } });
      expect(resposta.status).toBe(400);
      expect(resposta.body).toEqual(DADO_INVALIDO);
    },
  );

  test('nenhum dos recusados foi gravado', async () => {
    expect(await contarClientes(oficina.id)).toBe(0);
  });

  test.each([
    ['latino', 'Gustavo Silva', 'GUSTAVOSILVA'],
    ['kanji', '山田太郎', '山田太郎'],
    ['hiragana', 'やまだ たろう', 'ヤマダタロウ'],
    ['katakana de meia largura', 'ﾔﾏﾀﾞ', 'ヤマダ'],
    ['largura total', 'Ｇｕｓｔａｖｏ', 'GUSTAVO'],
    ['com separador no meio', 'ユー・リー', 'ユリ'],
    ['com parênteses', '(株)山田', '(株)山田'],
    ['um caractere', 'A', 'A'],
    ['200 caracteres', 'あ'.repeat(200), 'ア'.repeat(200)],
  ])('aceita nome em qualquer escrita: %s', async (_caso, nome, normalizado) => {
    const gravado = await cadastrar(oficina.dono, { nome });
    expect(gravado.nome).toBe(nome);
    expect(await linhaDe(gravado.id)).toMatchObject({ nome, nome_normalizado: normalizado });
    expect(normalizarTexto(nome)).toBe(normalizado);
  });

  test('as pontas do nome saem; o meio fica como foi digitado', async () => {
    const gravado = await cadastrar(oficina.dono, { nome: '\u3000 Gustavo  Silva \t' });
    expect(gravado.nome).toBe('Gustavo  Silva');
  });

  /**
   * Limite. O índice de busca não guarda chave acima de um terço de página: sem teto, nome grande
   * demais sairia como erro cru do banco (500). E a forma normalizada pode ser MAIOR que o
   * digitado — U+FDFA vira 18 caracteres no NFKC —, então o teto vale para as duas.
   */
  test.each([
    ['201 caracteres', 'a'.repeat(201)],
    ['10 000 caracteres', '山'.repeat(10_000)],
    ['200 caracteres que normalizam em 3 600', '\uFDFA'.repeat(200)],
    ['byte nulo', 'Gustavo\u0000Silva'],
    ['quebra de linha', 'Gustavo\nSilva'],
    ['caractere de controle', 'Gustavo\u0007'],
  ])('recusa nome fora do limite: %s', async (_caso, nome) => {
    const antes = await contarClientes(oficina.id);
    const resposta = await chamar('post', '/clientes', oficina.dono, { corpo: { nome } });
    expect(resposta.status).toBe(400);
    expect(resposta.body).toEqual(DADO_INVALIDO);
    expect(await contarClientes(oficina.id)).toBe(antes);
  });
});

describe('Leitura (RN-02-003)', () => {
  let oficina: Oficina;
  beforeAll(async () => {
    oficina = await oficinaNova();
  });

  test.each([
    ['hiragana', 'やまだ たろう', 'ヤマダタロウ'],
    ['katakana', 'ヤマダタロウ', 'ヤマダタロウ'],
    ['katakana de meia largura', 'ﾔﾏﾀﾞ･ﾀﾛｰ', 'ヤマダタロ'],
    ['prolongador e ponto', 'ユー・リー', 'ユリ'],
    ['espaço de largura total no meio', 'やまだ\u3000たろう', 'ヤマダタロウ'],
  ])('aceita %s e grava como foi digitada', async (_caso, leitura, normalizada) => {
    const gravado = await cadastrar(oficina.dono, { nome: '山田太郎', leitura });
    expect(gravado.leitura).toBe(leitura);
    expect(await linhaDe(gravado.id)).toMatchObject({ leitura, leitura_normalizada: normalizada });
  });

  test.each([
    ['kanji', '山田'],
    ['kana com kanji', 'ヤマダ太郎'],
    ['latino', 'Yamada'],
    ['latino de largura total', 'Ｙａｍａｄａ'],
    ['algarismo', 'ヤマダ1'],
    ['hífen latino, que não é o prolongador', 'ユ-リ-'],
    ['pontuação', 'ヤマダ、タロウ'],
  ])('recusa %s: só kana', async (_caso, leitura) => {
    expect(pareceLeitura(leitura)).toBe(false);
    const resposta = await chamar('post', '/clientes', oficina.dono, {
      corpo: { nome: '山田太郎', leitura },
    });
    expect(resposta.status).toBe(422);
    expect(resposta.body).toEqual(erro('CLI_LEITURA_SO_KANA', 'leitura'));
  });

  test.each([['ー'], ['・・'], ['ー ・　ー'], ['ｰ'], ['･']])(
    'recusa leitura %s: só separador',
    async (leitura) => {
      const resposta = await chamar('post', '/clientes', oficina.dono, {
        corpo: { nome: '山田太郎', leitura },
      });
      expect(resposta.status).toBe(422);
      expect(resposta.body).toEqual(erro('CLI_LEITURA_SO_SEPARADOR', 'leitura'));
      expect(requisitoDaRecusa((resposta.body as { correlacao: string }).correlacao)).toBe(
        'RN-02-003',
      );
    },
  );

  test.each([
    ['ausente', {}],
    ['nula', { leitura: null }],
    ['vazia', { leitura: '' }],
    ['só espaço', { leitura: ' \u3000 ' }],
  ])(
    'leitura %s é leitura não informada: grava nula, com a forma normalizada nula',
    async (_c, parte) => {
      const gravado = await cadastrar(oficina.dono, { nome: 'Gustavo Silva', ...parte });
      expect(gravado.leitura).toBeNull();
      expect(await linhaDe(gravado.id)).toMatchObject({ leitura: null, leitura_normalizada: null });
    },
  );

  test.each([
    ['201 caracteres', 'あ'.repeat(201)],
    ['byte nulo', 'やま\u0000だ'],
    ['não é texto', 123],
  ])('recusa leitura fora do limite: %s', async (_caso, leitura) => {
    const resposta = await chamar('post', '/clientes', oficina.dono, {
      corpo: { nome: '山田太郎', leitura },
    });
    expect(resposta.status).toBe(400);
  });
});

describe('Telefone e observação', () => {
  let oficina: Oficina;
  beforeAll(async () => {
    oficina = await oficinaNova();
  });

  // RN-02-006 e DOC-02 §3: guardado como digitado; a forma normalizada é só para comparar.
  test.each([
    ['090-1234-5678', '09012345678'],
    ['(090) 1234-5678', '09012345678'],
    ['０９０ー１２３４ー５６７８', '09012345678'],
    ['+81 90 1234 5678', '+819012345678'],
    ['090.1234.5678 (esposa)', '090.1234.5678ESPOSA'],
  ])('telefone %s é guardado como digitado', async (telefone, normalizado) => {
    const gravado = await cadastrar(oficina.dono, { nome: 'Gustavo Silva', telefone });
    expect(gravado.telefone).toBe(telefone);
    expect(await linhaDe(gravado.id)).toMatchObject({
      telefone,
      telefone_normalizado: normalizado,
    });
    expect(normalizarTelefone(telefone)).toBe(normalizado);
  });

  test.each([
    ['ausente', {}],
    ['nulo', { telefone: null }],
    ['vazio', { telefone: '' }],
    ['só espaço', { telefone: ' \u3000' }],
  ])('telefone %s grava nulo, com a forma normalizada nula', async (_caso, parte) => {
    const gravado = await cadastrar(oficina.dono, { nome: 'Gustavo Silva', ...parte });
    expect(await linhaDe(gravado.id)).toMatchObject({ telefone: null, telefone_normalizado: null });
  });

  test.each([
    ['51 caracteres', '0'.repeat(51)],
    ['50 caracteres que normalizam em 900', '\uFDFA'.repeat(50)],
    ['byte nulo', '090\u00001'],
    ['quebra de linha', '090\n1'],
    ['não é texto', 9012345678],
  ])('recusa telefone fora do limite: %s', async (_caso, telefone) => {
    const resposta = await chamar('post', '/clientes', oficina.dono, {
      corpo: { nome: 'Gustavo Silva', telefone },
    });
    expect(resposta.status).toBe(400);
    expect(resposta.body).toEqual(DADO_INVALIDO);
  });

  test('observação é texto livre, com quebra de linha', async () => {
    const observacao = 'Prefere ligação à tarde.\nCarro da esposa: 軽自動車\t(branco) 100% _ \\';
    const gravado = await cadastrar(oficina.dono, { nome: 'Gustavo Silva', observacao });
    expect(gravado.observacao).toBe(observacao);
    const semTexto = await cadastrar(oficina.dono, { nome: 'Gustavo Silva', observacao: '  ' });
    expect(semTexto.observacao).toBeNull();
  });

  test.each([
    ['2 001 caracteres', 'a'.repeat(2_001)],
    ['byte nulo', 'a\u0000b'],
    ['não é texto', ['a']],
  ])('recusa observação fora do limite: %s', async (_caso, observacao) => {
    const resposta = await chamar('post', '/clientes', oficina.dono, {
      corpo: { nome: 'Gustavo Silva', observacao },
    });
    expect(resposta.status).toBe(400);
  });
});

describe('Corpo do pedido', () => {
  let oficina: Oficina;
  let cliente: Ficha;
  beforeAll(async () => {
    oficina = await oficinaNova();
    cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
  });

  test.each([
    ['lista', '[{"nome":"Gustavo"}]'],
    ['texto', '"Gustavo"'],
    ['nulo', 'null'],
    ['campo desconhecido', '{"nome":"Gustavo","endereco":"Nagoya"}'],
    ['protótipo', '{"nome":"Gustavo","__proto__":{"arquivado":true}}'],
  ])('corpo que não é o do cadastro (%s): 400 no cadastro e na edição', async (_caso, cru) => {
    for (const [verbo, trilha] of [
      ['post', '/clientes'],
      ['patch', `/clientes/${cliente.id}`],
    ] as const) {
      const resposta = await request(aplicacao.getHttpServer())
        [verbo](trilha)
        .set('Cookie', oficina.dono)
        .set('Content-Type', 'application/json')
        .send(cru);
      expect(resposta.status, verbo).toBe(400);
    }
    expect(await contarClientes(oficina.id)).toBe(1);
  });

  // ADR-0021: escrita só em JSON. Formulário de outra página só manda os tipos simples.
  test.each([
    ['formulário', 'application/x-www-form-urlencoded', 'nome=Gustavo'],
    ['texto', 'text/plain', '{"nome":"Gustavo"}'],
    ['sem tipo', undefined, '{"nome":"Gustavo"}'],
  ])('cadastro e edição só aceitam JSON: %s é 415', async (_caso, tipo, cru) => {
    for (const [verbo, trilha] of [
      ['post', '/clientes'],
      ['patch', `/clientes/${cliente.id}`],
    ] as const) {
      const pedido = request(aplicacao.getHttpServer())[verbo](trilha).set('Cookie', oficina.dono);
      if (tipo !== undefined) void pedido.set('Content-Type', tipo);
      else void pedido.unset('Content-Type');
      const resposta = await pedido.send(cru);
      expect(resposta.status, verbo).toBe(415);
    }
    expect(await contarClientes(oficina.id)).toBe(1);
    expect((await linhaDe(cliente.id)).nome).toBe('Gustavo Silva');
  });

  test('pedido de outra origem é recusado antes de chegar à rota', async () => {
    const resposta = await request(aplicacao.getHttpServer())
      .post(`/clientes/${cliente.id}/arquivar`)
      .set('Cookie', oficina.dono)
      .set('Origin', 'https://outra-pagina.example');
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual(erro('SEG_ORIGEM_RECUSADA'));
    expect((await linhaDe(cliente.id)).arquivado).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Edição (RN-02-010) com as mesmas regras do cadastro
// ---------------------------------------------------------------------------

describe('Edição', () => {
  let oficina: Oficina;
  beforeAll(async () => {
    oficina = await oficinaNova();
  });

  const novo = () =>
    cadastrar(oficina.dono, {
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '090-1234-5678',
      observacao: 'cliente antigo',
    });
  const editar = (id: string, corpo: Corpo, sessao = oficina.mecanico) =>
    chamar('patch', `/clientes/${id}`, sessao, { corpo });

  test('muda só o que veio, e regrava a forma normalizada do que mudou', async () => {
    const cliente = await novo();
    const resposta = await editar(cliente.id, { nome: 'Yamada Tarō', telefone: '080 1111 2222' });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({
      id: cliente.id,
      nome: 'Yamada Tarō',
      leitura: 'ヤマダタロウ',
      telefone: '080 1111 2222',
      observacao: 'cliente antigo',
      arquivado: false,
      veiculos: 0,
    });
    expect(await linhaDe(cliente.id)).toMatchObject({
      nome: 'Yamada Tarō',
      nome_normalizado: normalizarTexto('Yamada Tarō'),
      leitura_normalizada: 'ヤマダタロウ',
      telefone_normalizado: '08011112222',
    });
    // A busca passa a achar pelo novo, e não mais pelo antigo.
    expect(nomes(await listar(oficina.dono, 'yamada'))).toContain('Yamada Tarō');
    expect(await listar(oficina.dono, '09012345678')).toEqual([]);
  });

  test.each([
    ['nulo', null],
    ['vazio', ''],
    ['só espaço', ' \u3000'],
  ])(
    'leitura, telefone e observação %s limpam o campo e a forma normalizada',
    async (_c, valor) => {
      const cliente = await novo();
      const resposta = await editar(cliente.id, {
        leitura: valor,
        telefone: valor,
        observacao: valor,
      });
      expect(resposta.status).toBe(200);
      expect(await linhaDe(cliente.id)).toMatchObject({
        nome: '山田太郎',
        leitura: null,
        leitura_normalizada: null,
        telefone: null,
        telefone_normalizado: null,
        observacao: null,
      });
    },
  );

  test.each([
    [{ nome: '\u3000' }, 422, 'CLI_NOME_OBRIGATORIO', 'nome'],
    [{ nome: '' }, 422, 'CLI_NOME_OBRIGATORIO', 'nome'],
    [{ nome: 'ー' }, 422, 'CLI_NOME_SO_SEPARADOR', 'nome'],
    [{ leitura: '山田' }, 422, 'CLI_LEITURA_SO_KANA', 'leitura'],
    [{ leitura: 'ー' }, 422, 'CLI_LEITURA_SO_SEPARADOR', 'leitura'],
    [{ nome: null }, 400, 'API_DADO_INVALIDO', undefined],
    [{ nome: 'a'.repeat(201) }, 400, 'API_DADO_INVALIDO', undefined],
    [{ telefone: '090\u0000' }, 400, 'API_DADO_INVALIDO', undefined],
    // Um campo certo não carrega o errado: nada é gravado.
    [{ telefone: '080-1', leitura: 'Yamada' }, 422, 'CLI_LEITURA_SO_KANA', 'leitura'],
  ])(
    'a edição %j é recusada como no cadastro, e nada muda',
    async (corpo, status, codigo, campo) => {
      const cliente = await novo();
      const antes = await linhaDe(cliente.id);
      const resposta = await editar(cliente.id, corpo as Corpo);
      expect(resposta.status).toBe(status);
      expect(resposta.body).toEqual(erro(codigo, campo));
      expect(await linhaDe(cliente.id)).toEqual(antes);
    },
  );

  test('edição vazia, ou que repete o que já está gravado, não muda nem audita', async () => {
    const cliente = await novo();
    const antes = await linhaDe(cliente.id);
    const auditoria = await auditoriaDe(cliente.id);
    for (const corpo of [{}, { nome: '山田太郎' }, { telefone: ' 090-1234-5678 ' }]) {
      const resposta = await editar(cliente.id, corpo);
      expect(resposta.status).toBe(200);
      expect(resposta.body).toMatchObject({ id: cliente.id, nome: '山田太郎' });
    }
    expect(await linhaDe(cliente.id)).toEqual(antes);
    expect(await auditoriaDe(cliente.id)).toEqual(auditoria);
  });

  test('duas edições simultâneas de campos diferentes ficam as duas', async () => {
    const cliente = await novo();
    const respostas = await Promise.all([
      editar(cliente.id, { telefone: '080-1' }),
      editar(cliente.id, { observacao: 'nova' }, oficina.dono),
      editar(cliente.id, { leitura: 'やまだ' }),
    ]);
    expect(respostas.map((resposta) => resposta.status)).toEqual([200, 200, 200]);
    expect(await linhaDe(cliente.id)).toMatchObject({
      telefone: '080-1',
      observacao: 'nova',
      leitura: 'やまだ',
      leitura_normalizada: 'ヤマダ',
    });
  });
});

// ---------------------------------------------------------------------------
// Auditoria e o que a resposta mostra
// ---------------------------------------------------------------------------

describe('Auditoria do cadastro de cliente', () => {
  test('cadastro, edição, arquivamento e desarquivamento ficam registrados, sem dado pessoal', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.mecanico, {
      nome: 'Gustavo Silva',
      leitura: 'グスタボ',
      telefone: '090-1234-5678',
      observacao: 'observação reservada',
    });
    await chamar('patch', `/clientes/${cliente.id}`, oficina.mecanico, {
      corpo: { telefone: '080-9999-0000', observacao: 'outra reservada' },
    });
    await arquivar(oficina.dono, cliente.id);
    await chamar('post', `/clientes/${cliente.id}/desarquivar`, oficina.dono);
    const linhas = await auditoriaDe(cliente.id);
    expect(linhas).toEqual([
      {
        acao: 'CRIAR',
        requisito: 'RN-02-010',
        autor_id: oficina.mecanicoId,
        origem: 'TELA',
        entidade: 'oficina.cliente',
        antes: null,
        depois: { arquivado: false },
      },
      {
        acao: 'EDITAR',
        requisito: 'RN-02-010',
        autor_id: oficina.mecanicoId,
        origem: 'TELA',
        entidade: 'oficina.cliente',
        antes: null,
        depois: { campos: ['telefone', 'observacao'] },
      },
      {
        acao: 'ARQUIVAR',
        requisito: 'RN-02-009',
        autor_id: oficina.donoId,
        origem: 'TELA',
        entidade: 'oficina.cliente',
        antes: { arquivado: false },
        depois: { arquivado: true },
      },
      {
        acao: 'DESARQUIVAR',
        requisito: 'RN-02-009',
        autor_id: oficina.donoId,
        origem: 'TELA',
        entidade: 'oficina.cliente',
        antes: { arquivado: true },
        depois: { arquivado: false },
      },
    ]);
    // LACUNA-001: a auditoria é só de inclusão; dado pessoal gravado nela não sai mais.
    const { rows } = await admin.query(
      'select row_to_json(a)::text as tudo from plataforma.auditoria a where entidade_id = $1',
      [cliente.id],
    );
    for (const { tudo } of rows as { tudo: string }[]) {
      for (const pessoal of ['Gustavo', 'グスタボ', '090', '080', '9999', 'reservada']) {
        expect(tudo).not.toContain(pessoal);
      }
    }
  });

  test('cadastro recusado não deixa auditoria nem linha', async () => {
    const oficina = await oficinaNova();
    await chamar('post', '/clientes', oficina.dono, { corpo: { nome: 'ー' } });
    const { rows } = await admin.query(
      'select count(*)::int as n from plataforma.auditoria where empresa_id = $1',
      [oficina.id],
    );
    expect(rows).toEqual([{ n: 0 }]);
  });

  test('a resposta não leva oficina, forma normalizada nem carimbo: só o que a tela usa', async () => {
    const oficina = await oficinaNova();
    const cliente = await cadastrar(oficina.dono, { nome: 'Gustavo Silva' });
    const ficha = await chamar('get', `/clientes/${cliente.id}`, oficina.dono);
    expect(Object.keys(ficha.body as object).sort()).toEqual(
      ['arquivado', 'id', 'leitura', 'nome', 'observacao', 'telefone', 'veiculos'].sort(),
    );
    const lista = await listar(oficina.dono);
    expect(Object.keys(lista[0]!).sort()).toEqual(
      ['id', 'leitura', 'nome', 'telefone', 'veiculos'].sort(),
    );
    // RG-002: a contagem é inteiro, e não texto do bigint.
    expect(lista[0]!.veiculos).toBe(0);
  });
});
