/**
 * A marca da sessão (ADR-0026), contra PostgreSQL real e pela aplicação de produção, sem rota de
 * ensaio: a guarda global, o filtro de erro, a entrada com senha e as rotas de cliente são as que
 * sobem em produção.
 *
 * O furo que isto fecha é ENTRE OFICINAS, e a RLS não o vê. A aba deixada aberta não lê o cookie —
 * ele é `HttpOnly` — e não fica sabendo que a sessão do navegador mudou. Ao gravar, o navegador
 * manda o cookie novo: o cadastro digitado na oficina A chega com credencial válida da oficina B e
 * é gravado na B. O banco faz tudo certo; é o trabalho que foi atribuído à sessão errada.
 *
 * Como o teste imita o balcão:
 * - um NAVEGADOR é um agente que guarda os cookies que recebe e os manda sozinho, como um de
 *   verdade — o teste não escolhe que cookie vai em cada pedido;
 * - uma ABA é o que a página guardou na memória ao abrir: a marca que leu de `GET
 *   /autenticacao/sessao`, pelo caminho da página, e o que foi digitado.
 * A marca nunca é calculada aqui: vem sempre da API. Só a derivação tem teste de unidade.
 *
 * O superusuário do teste (`admin`) só semeia e CONFERE por fora da RLS: é ele que afirma que nada
 * foi gravado em oficina nenhuma, olhando a tabela inteira.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import request from 'supertest';
import { AplicacaoModule } from '../../src/aplicacao.module';
import { montarAplicacao } from '../../src/aplicacao';
import { ContextoDeEmpresa, UnidadeDeTrabalho } from '../../src/banco/unidade-de-trabalho';
import { carregarConfiguracao, Configuracao } from '../../src/config/configuracao';
import { POOL_BANCO } from '../../src/infra/infra.module';
import { CadastroDeUsuario } from '../../src/seguranca/cadastro-de-usuario';
import type { Papel } from '../../src/seguranca/declaracoes';
import { CABECALHO_DA_MARCA_DE_SESSAO } from '../../src/seguranca/marca-de-sessao';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { derrubarPapeisDescartaveis, nomeDePapelDescartavel } from './apoio/papeis-de-teste';
import { semearOficina } from './apoio/semeadura';

const NOME_DO_BANCO = 'oficina_teste_marca_de_sessao';
const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';

/** Sorteados a cada execução: nenhuma credencial fixa no repositório (RG-015). */
const SEGREDO_DO_TOKEN = randomBytes(32).toString('hex');
const SENHA_DO_BANCO = randomBytes(24).toString('hex');
const SENHA = `balcao-${randomBytes(12).toString('hex')}`;

const DONO_DA_A = 'dono@oficina-a.jp';
const MECANICO_DA_A = 'mecanico@oficina-a.jp';
const DONO_DA_B = 'dono@oficina-b.jp';
const MECANICO_DA_B = 'mecanico@oficina-b.jp';

const NAO_CONFERE = { codigo: 'SEG_SESSAO_NAO_CONFERE', correlacao: expect.any(String) };
const NAO_AUTENTICADO = { codigo: 'SEG_NAO_AUTENTICADO', correlacao: expect.any(String) };
const SEM_PERMISSAO = { codigo: 'SEG_SEM_PERMISSAO', correlacao: expect.any(String) };

let banco: BancoMigrado;
let admin: Pool;
let aplicacao: INestApplication;
let configuracao: Configuracao;
let papelDaApi: string;
/** As linhas do registro de execução: é só nele que aparece o requisito de cada recusa. */
const registroDeExecucao: string[] = [];

const servidor = () => aplicacao.getHttpServer();

type Navegador = ReturnType<typeof request.agent>;
type Resposta = request.Response;

/** O que a aba guardou na memória ao abrir. Ela não lê o cookie, e não sabe quando ele muda. */
interface Aba {
  readonly marca: string;
}

const contextoDa = (empresaId: string): ContextoDeEmpresa => ({
  empresaId,
  autor: { tipo: 'SISTEMA', nome: 'teste-da-marca-de-sessao' },
  origem: 'TAREFA',
});

/** Entra pelo caminho real, com email e senha. O cookie fica no navegador, por cima do anterior. */
async function entrar(navegador: Navegador, email: string): Promise<void> {
  const resposta = await navegador.post('/autenticacao/entrar').send({ email, senha: SENHA });
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
}

/** A página abrindo: lê a sessão do navegador e guarda a marca que veio. */
async function abrirAba(navegador: Navegador): Promise<Aba> {
  const resposta = await navegador.get('/autenticacao/sessao').send();
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200);
  const { marca } = resposta.body as { marca: unknown };
  expect(marca).toEqual(expect.stringMatching(/^[A-Za-z0-9_-]{43}$/));
  return { marca: marca as string };
}

/** A marca que o navegador tem AGORA, como a aba que confere ao voltar o foco. */
async function marcaDoNavegador(navegador: Navegador): Promise<string> {
  return (await abrirAba(navegador)).marca;
}

/** A aba grava: manda a marca que ELA guardou. O cookie é o que o navegador tiver na hora. */
function gravar(navegador: Navegador, aba: Aba | null, corpo: Record<string, unknown>) {
  const pedido = navegador.post('/clientes');
  if (aba !== null) void pedido.set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca);
  return pedido.send(corpo);
}

/**
 * O cookie de sessão que saiu DE FATO num pedido — o que o navegador escolheu mandar. Lido do
 * pedido HTTP do Node (`request.req`), e não do pedido do cliente de teste: o agente põe o cookie
 * do pote direto no pedido do Node, e o `getHeader` do cliente não o enxerga — responderia
 * "nenhum" para todo pedido, com cookie ou sem.
 */
function cookieEnviado(resposta: Resposta): string | undefined {
  const valor = (
    resposta as unknown as { request: { req: { getHeader(nome: string): unknown } } }
  ).request.req.getHeader('cookie');
  return typeof valor === 'string' ? valor : undefined;
}

/** O que há gravado, visto por fora da RLS: a tabela inteira, oficina por oficina. */
async function retrato(): Promise<{
  clientesDaA: number;
  clientesDaB: number;
  clientes: number;
  auditoria: number;
}> {
  const { rows } = await admin.query<{
    clientes_da_a: number;
    clientes_da_b: number;
    clientes: number;
    auditoria: number;
  }>(
    `select
       (select count(*)::int from oficina.cliente where empresa_id = $1) as clientes_da_a,
       (select count(*)::int from oficina.cliente where empresa_id = $2) as clientes_da_b,
       (select count(*)::int from oficina.cliente) as clientes,
       (select count(*)::int from plataforma.auditoria) as auditoria`,
    [OFICINA_A, OFICINA_B],
  );
  const linha = rows[0]!;
  return {
    clientesDaA: linha.clientes_da_a,
    clientesDaB: linha.clientes_da_b,
    clientes: linha.clientes,
    auditoria: linha.auditoria,
  };
}

/** Em que oficinas há cliente com este nome, por fora da RLS. */
async function oficinasComONome(nome: string): Promise<string[]> {
  const { rows } = await admin.query<{ empresa_id: string }>(
    'select empresa_id from oficina.cliente where nome = $1 order by empresa_id',
    [nome],
  );
  return rows.map((linha) => linha.empresa_id);
}

const nomeNovo = (): string => `Cliente ${randomUUID()}`;

/** O requisito citado na recusa de um pedido, lido do registro de execução pela correlação. */
function linhasDaRecusa(resposta: Resposta): string {
  const { correlacao } = resposta.body as { correlacao: string };
  return registroDeExecucao.filter((linha) => linha.includes(correlacao)).join('\n');
}

beforeAll(async () => {
  banco = await criarBancoMigrado(NOME_DO_BANCO);
  admin = banco.admin;
  await semearOficina(admin, { id: OFICINA_A, nome: 'Oficina A' });
  await semearOficina(admin, { id: OFICINA_B, nome: 'Oficina B' });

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
  await aplicacao.init();

  // Usuários pelo caminho real, com senha de verdade: a entrada do teste é a do balcão.
  const cadastro = aplicacao.get(CadastroDeUsuario);
  const novo = (empresaId: string, email: string, papel: Papel) =>
    cadastro.criar(contextoDa(empresaId), { email, senha: SENHA, papel });
  await novo(OFICINA_A, DONO_DA_A, 'dono');
  await novo(OFICINA_A, MECANICO_DA_A, 'mecanico');
  await novo(OFICINA_B, DONO_DA_B, 'dono');
  await novo(OFICINA_B, MECANICO_DA_B, 'mecanico');
});

afterAll(async () => {
  vi.useRealTimers();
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
  vi.useRealTimers();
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

  test('há duas oficinas, cada uma com dono e mecânico, e nenhuma com cliente', async () => {
    const { rows } = await admin.query(
      `select e.nome, u.email, u.papel from plataforma.usuario u
         join plataforma.empresa e on e.id = u.empresa_id order by u.email`,
    );
    expect(rows).toEqual([
      { nome: 'Oficina A', email: DONO_DA_A, papel: 'dono' },
      { nome: 'Oficina B', email: DONO_DA_B, papel: 'dono' },
      { nome: 'Oficina A', email: MECANICO_DA_A, papel: 'mecanico' },
      { nome: 'Oficina B', email: MECANICO_DA_B, papel: 'mecanico' },
    ]);
    expect((await retrato()).clientes).toBe(0);
  });

  test('o navegador do teste se comporta como navegador: a entrada seguinte troca o cookie', async () => {
    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    const daA = cookieEnviado(await navegador.get('/autenticacao/sessao').send());
    await entrar(navegador, DONO_DA_B);
    const daB = cookieEnviado(await navegador.get('/autenticacao/sessao').send());
    expect(daA).toMatch(/^oficina_sessao=eyJ/);
    expect(daB).toMatch(/^oficina_sessao=eyJ/);
    expect(daB).not.toBe(daA);
    // Um cookie só: o novo ficou no lugar do antigo, não ao lado.
    expect(daB!.split(';')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 1. O caso inteiro: a aba esquecida da oficina A, e o navegador que passou a ser da oficina B
// ---------------------------------------------------------------------------

describe('A aba esquecida não grava na oficina de quem entrou depois (ADR-0026)', () => {
  /**
   * Monta o balcão: o dono da A abre uma aba e deixa um cadastro pela metade. Por fora dessa aba,
   * a sessão do navegador é trocada pela de alguém da oficina B, do jeito que `trocar` fizer.
   */
  async function abaEsquecida(trocar: (navegador: Navegador, daA: Aba) => Promise<void>) {
    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    const aba = await abrirAba(navegador);
    const cookieDaA = cookieEnviado(await navegador.get('/clientes').send())!;
    const rascunho = { nome: nomeNovo(), telefone: '090-1234-5678', observacao: 'pela metade' };
    await trocar(navegador, aba);
    return { navegador, aba, rascunho, cookieDaA };
  }

  test.each([
    [
      'o dono sai em outra aba e o dono da oficina B entra',
      async (navegador: Navegador, daA: Aba) => {
        const saida = await navegador
          .post('/autenticacao/sair')
          .set(CABECALHO_DA_MARCA_DE_SESSAO, daA.marca)
          .send();
        expect(saida.status).toBe(204);
        await entrar(navegador, DONO_DA_B);
      },
    ],
    [
      'ninguém sai: o mecânico da oficina B entra por cima, em outra aba',
      async (navegador: Navegador) => entrar(navegador, MECANICO_DA_B),
    ],
  ])(
    '%s: a gravação da aba esquecida é RECUSADA, e nada é gravado em oficina nenhuma',
    async (_caso, trocar) => {
      const { navegador, aba, rascunho, cookieDaA } = await abaEsquecida(trocar);
      const antes = await retrato();

      // A aba esquecida toca em Gravar. Ela manda o que guardou; o cookie, quem escolhe é o
      // navegador.
      const resposta = await gravar(navegador, aba, rascunho);

      // O pedido saiu com o cookie NOVO — o da oficina B —, e não com o da sessão em que o cadastro
      // foi digitado. É exatamente o pedido que, sem a marca, seria gravado na oficina B.
      const cookieDoPedido = cookieEnviado(resposta);
      expect(cookieDoPedido).toMatch(/^oficina_sessao=eyJ/);
      expect(cookieDoPedido).not.toBe(cookieDaA);
      const quemEstaNoNavegador = await navegador.get('/clientes').send();
      expect(quemEstaNoNavegador.status).toBe(200);
      expect(cookieEnviado(quemEstaNoNavegador)).toBe(cookieDoPedido);

      expect(resposta.status).toBe(401);
      expect(resposta.body).toEqual(NAO_CONFERE);

      // NADA foi gravado, em oficina NENHUMA: nem na B, de quem é o cookie, nem na A, de quem é o
      // rascunho. Conferido por fora da RLS, na tabela inteira, e na auditoria.
      expect(await retrato()).toEqual(antes);
      expect(await oficinasComONome(rascunho.nome)).toEqual([]);
    },
  );

  test('a recusa vem DA MARCA: o mesmo pedido, do mesmo navegador, com a marca da sessão que está nele, grava — e na oficina certa', async () => {
    const { navegador, aba, rascunho } = await abaEsquecida((n) => entrar(n, DONO_DA_B));
    const antes = await retrato();

    const recusada = await gravar(navegador, aba, rascunho);
    expect(recusada.status).toBe(401);
    expect(recusada.body).toEqual(NAO_CONFERE);
    expect(await retrato()).toEqual(antes);

    // Uma aba aberta DEPOIS da troca é da sessão que está no navegador: tem a marca dela.
    const abaNova = await abrirAba(navegador);
    expect(abaNova.marca).not.toBe(aba.marca);
    const aceita = await gravar(navegador, abaNova, rascunho);
    // O MESMO cookie nos dois pedidos: a única diferença entre o recusado e o aceito é a marca.
    expect(cookieEnviado(aceita)).toBe(cookieEnviado(recusada));
    expect(aceita.status, JSON.stringify(aceita.body)).toBe(201);

    // Gravou onde a sessão do navegador manda, e só ali.
    expect(await oficinasComONome(rascunho.nome)).toEqual([OFICINA_B]);
    expect(await retrato()).toMatchObject({
      clientesDaA: antes.clientesDaA,
      clientesDaB: antes.clientesDaB + 1,
      clientes: antes.clientes + 1,
    });
  });

  test('a edição pela metade também: a aba esquecida não altera nada, nem com o identificador de um cliente da oficina que entrou', async () => {
    const daB = request.agent(servidor());
    await entrar(daB, DONO_DA_B);
    const clienteDaB = (await gravar(daB, await abrirAba(daB), { nome: nomeNovo() })).body as {
      id: string;
      nome: string;
    };

    const { navegador, aba } = await abaEsquecida((n) => entrar(n, DONO_DA_B));
    const antes = await retrato();
    for (const [verbo, trilha] of [
      ['patch', `/clientes/${clienteDaB.id}`],
      ['post', `/clientes/${clienteDaB.id}/arquivar`],
    ] as const) {
      const resposta = await navegador[verbo](trilha)
        .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
        .send(verbo === 'patch' ? { nome: 'Digitado na oficina A' } : undefined);
      expect(resposta.status, trilha).toBe(401);
      expect(resposta.body, trilha).toEqual(NAO_CONFERE);
    }
    expect(await retrato()).toEqual(antes);
    const { rows } = await admin.query(
      'select nome, arquivado from oficina.cliente where id = $1',
      [clienteDaB.id],
    );
    expect(rows).toEqual([{ nome: clienteDaB.nome, arquivado: false }]);
  });

  test('a aba esquecida não renova o cookie de quem entrou, nem o desloga', async () => {
    const { navegador, aba } = await abaEsquecida((n) => entrar(n, DONO_DA_B));
    const cookieDaB = cookieEnviado(await navegador.get('/clientes').send());

    const renovacao = await navegador
      .post('/autenticacao/renovar')
      .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
      .send();
    expect(renovacao.status).toBe(401);
    expect(renovacao.body).toEqual(NAO_CONFERE);
    expect(renovacao.headers['set-cookie']).toBeUndefined();

    const saida = await navegador
      .post('/autenticacao/sair')
      .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
      .send();
    expect(saida.status).toBe(401);
    expect(saida.body).toEqual(NAO_CONFERE);
    expect(saida.headers['set-cookie']).toBeUndefined();

    // Quem entrou continua dentro, com o mesmo cookie.
    const depois = await navegador.get('/clientes').send();
    expect(depois.status).toBe(200);
    expect(cookieEnviado(depois)).toBe(cookieDaB);
  });

  test('a mesma pessoa que sai e entra de novo é SESSÃO NOVA: a aba esquecida dela também é recusada (decidido no ADR-0026)', async () => {
    const navegador = request.agent(servidor());
    // O início da sessão é contado em segundos: o relógio do processo anda para a segunda entrada
    // não cair no mesmo segundo da primeira. Só o `Date`; banco e rede seguem de verdade.
    const agora = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: agora });
    await entrar(navegador, DONO_DA_A);
    const aba = await abrirAba(navegador);
    vi.setSystemTime(agora + 5000);
    await entrar(navegador, DONO_DA_A);

    const antes = await retrato();
    const rascunho = { nome: nomeNovo() };
    const resposta = await gravar(navegador, aba, rascunho);
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual(NAO_CONFERE);
    expect(await retrato()).toEqual(antes);

    // E a aba que abrir agora grava: a sessão nova funciona.
    const aceita = await gravar(navegador, await abrirAba(navegador), rascunho);
    expect(aceita.status).toBe(201);
    expect(await oficinasComONome(rascunho.nome)).toEqual([OFICINA_A]);
  });

  test('a recusa fica no registro com o código e o requisito, e sem a marca nem o cookie', async () => {
    const { navegador, aba, rascunho } = await abaEsquecida((n) => entrar(n, DONO_DA_B));
    const resposta = await gravar(navegador, aba, rascunho);
    expect(resposta.status).toBe(401);
    const linhas = linhasDaRecusa(resposta);
    expect(linhas).toContain('SEG_SESSAO_NAO_CONFERE');
    expect(linhas).toMatch(/requisito=RG-001/);
    const tudo = registroDeExecucao.join('\n');
    expect(tudo).not.toContain(aba.marca);
    expect(tudo).not.toContain(await marcaDoNavegador(navegador));
    expect(tudo).not.toContain(cookieEnviado(resposta)!.replace('oficina_sessao=', ''));
    // O que foi digitado também não: nome de cliente não vai para o registro.
    expect(tudo).not.toContain(rascunho.nome);
  });
});

// ---------------------------------------------------------------------------
// 2. Negar por omissão
// ---------------------------------------------------------------------------

describe('Negar por omissão: pedido que grava sem a marca certa não é atendido', () => {
  let navegador: Navegador;
  let aba: Aba;

  beforeAll(async () => {
    navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    aba = await abrirAba(navegador);
  });

  test('SEM o cabeçalho: recusado, com sessão válida e de dono, e nada é gravado', async () => {
    const antes = await retrato();
    const nome = nomeNovo();
    const resposta = await gravar(navegador, null, { nome });
    expect(cookieEnviado(resposta)).toMatch(/^oficina_sessao=eyJ/);
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual(NAO_CONFERE);
    expect(await retrato()).toEqual(antes);
    expect(await oficinasComONome(nome)).toEqual([]);
  });

  const trocarUmaLetra = (marca: string): string =>
    (marca.startsWith('A') ? 'B' : 'A') + marca.slice(1);

  test.each<[string, (certa: string) => string]>([
    ['vazio', () => ''],
    ['só espaço', () => ' '],
    ['com uma letra trocada', trocarUmaLetra],
    ['com a caixa trocada', (certa) => certa.toUpperCase()],
    ['cortado', (certa) => certa.slice(0, 42)],
    ['com uma letra a mais', (certa) => `${certa}A`],
    ['a marca certa duas vezes, separadas por vírgula', (certa) => `${certa}, ${certa}`],
    ['a marca certa entre aspas', (certa) => `"${certa}"`],
    ['com a forma de marca e outro valor', () => randomBytes(32).toString('base64url')],
    ['as palavras que um valor padrão descuidado aceitaria', () => 'undefined'],
    ['null', () => 'null'],
    ['curinga', () => '*'],
  ])('cabeçalho %s: recusado, e nada é gravado', async (_caso, montar) => {
    const antes = await retrato();
    const nome = nomeNovo();
    const valor = montar(aba.marca);
    expect(valor).not.toBe(aba.marca);
    const resposta = await navegador
      .post('/clientes')
      .set(CABECALHO_DA_MARCA_DE_SESSAO, valor)
      .send({ nome });
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual(NAO_CONFERE);
    expect(await retrato()).toEqual(antes);
  });

  test('a marca em outro lugar do pedido não conta: nem no corpo, nem na consulta, nem em cabeçalho de outro nome', async () => {
    const antes = await retrato();
    const resposta = await navegador
      .post('/clientes')
      .query({ marca: aba.marca, [CABECALHO_DA_MARCA_DE_SESSAO]: aba.marca })
      .set('x-marca-da-sessao', aba.marca)
      .set('x-oficina-sessao-marca', aba.marca)
      .send({ nome: nomeNovo() });
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual(NAO_CONFERE);
    expect(await retrato()).toEqual(antes);
  });

  test('o controle: com a marca certa o mesmo pedido grava — as recusas acima são da marca', async () => {
    const nome = nomeNovo();
    const resposta = await gravar(navegador, aba, { nome });
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201);
    expect(await oficinasComONome(nome)).toEqual([OFICINA_A]);
  });

  test('ler não exige a marca: é pela leitura que a aba aprende a sua e descobre que a sessão mudou', async () => {
    expect((await navegador.get('/autenticacao/sessao').send()).status).toBe(200);
    expect((await navegador.get('/clientes').send()).status).toBe(200);
    // E marca errada numa leitura não a derruba: a leitura não olha a marca.
    const comMarcaErrada = await navegador
      .get('/clientes')
      .set(CABECALHO_DA_MARCA_DE_SESSAO, randomBytes(32).toString('base64url'));
    expect(comMarcaErrada.status).toBe(200);
  });

  /**
   * Por construção, e não por lembrança de quem escreve a rota: a guarda decide pelo método. A
   * lista vem do que o Express atende de fato, então rota nova que grave entra aqui sozinha.
   */
  test('TODA rota que grava e não é pública recusa sem a marca — a lista vem do Express, não de uma tabela', async () => {
    interface Camada {
      route?: { path: string; methods: Record<string, boolean> };
    }
    const express = aplicacao.getHttpAdapter().getInstance() as { _router: { stack: Camada[] } };
    const rotas = express._router.stack
      .filter((camada) => camada.route !== undefined)
      .flatMap((camada) =>
        Object.keys(camada.route!.methods).map((metodo) => ({
          metodo: metodo.toLowerCase(),
          trilha: camada.route!.path,
        })),
      );
    const queGravam = rotas.filter(({ metodo }) => metodo !== 'get' && metodo !== 'head');
    // A única rota que grava sem sessão é a entrada: não há sessão cuja marca conferir.
    const PUBLICAS = ['post /autenticacao/entrar'];
    const protegidas = queGravam.filter(
      ({ metodo, trilha }) => !PUBLICAS.includes(`${metodo} ${trilha}`),
    );
    expect(protegidas.map(({ metodo, trilha }) => `${metodo} ${trilha}`).sort()).toEqual([
      'patch /clientes/:id',
      'patch /marcas-e-modelos/:nivel/:id',
      'patch /veiculos/:id',
      'post /autenticacao/renovar',
      'post /autenticacao/sair',
      'post /clientes',
      'post /clientes/:id/arquivar',
      'post /clientes/:id/desarquivar',
      'post /clientes/parecidos',
      'post /marcas-e-modelos/:nivel/:id/arquivar',
      'post /marcas-e-modelos/:nivel/:id/desarquivar',
      'post /veiculos',
      'post /veiculos/:id/arquivar',
      'post /veiculos/:id/desarquivar',
    ]);

    const antes = await retrato();
    for (const { metodo, trilha } of protegidas) {
      const caminho = trilha.replace(':id', randomUUID());
      const pedido = navegador[metodo as 'post' | 'patch'](caminho);
      const resposta = await pedido.send({ nome: nomeNovo() });
      expect(resposta.status, `${metodo} ${trilha}`).toBe(401);
      expect(resposta.body, `${metodo} ${trilha}`).toEqual(NAO_CONFERE);
      expect(resposta.headers['set-cookie'], `${metodo} ${trilha}`).toBeUndefined();
    }
    expect(await retrato()).toEqual(antes);
    // O navegador continua dentro: nem a saída sem marca o deslogou.
    expect((await navegador.get('/clientes').send()).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// 3. Nenhuma janela entre conferir e gravar
// ---------------------------------------------------------------------------

describe('Nenhuma janela: a decisão que vale é a do pedido que grava, não a da conferência anterior', () => {
  test('a aba confere, a marca bate — e a sessão é trocada antes de gravar: a gravação é recusada', async () => {
    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    const aba = await abrirAba(navegador);

    // A conferência da aba (ao voltar o foco, ou no passo do relógio): bate.
    expect(await marcaDoNavegador(navegador)).toBe(aba.marca);

    // Entre a conferência e o toque em Gravar, alguém entra em outra aba.
    await entrar(navegador, DONO_DA_B);

    const antes = await retrato();
    const nome = nomeNovo();
    const resposta = await gravar(navegador, aba, { nome });
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual(NAO_CONFERE);
    expect(await retrato()).toEqual(antes);
    expect(await oficinasComONome(nome)).toEqual([]);
  });

  test('a conferência disse que NÃO bate — e a sessão da aba voltou ao navegador: a gravação passa, porque quem decide é o pedido', async () => {
    const daAba = request.agent(servidor());
    await entrar(daAba, DONO_DA_A);
    const aba = await abrirAba(daAba);

    const outro = request.agent(servidor());
    await entrar(outro, DONO_DA_B);
    expect(await marcaDoNavegador(outro)).not.toBe(aba.marca);

    const nome = nomeNovo();
    const resposta = await gravar(daAba, aba, { nome });
    expect(resposta.status).toBe(201);
    expect(await oficinasComONome(nome)).toEqual([OFICINA_A]);
  });

  test('cem gravações da mesma aba, com o cookie alternando entre as duas oficinas, todas no ar ao mesmo tempo: grava exatamente as que saíram com o cookie da aba, e todas na oficina dela', async () => {
    const daA = request.agent(servidor());
    await entrar(daA, DONO_DA_A);
    const aba = await abrirAba(daA);
    const daB = request.agent(servidor());
    await entrar(daB, DONO_DA_B);

    const antes = await retrato();
    const prefixo = `Corrida ${randomUUID()}`;
    const respostas = await Promise.all(
      Array.from({ length: 100 }, (_, indice) =>
        gravar(indice % 2 === 0 ? daA : daB, aba, { nome: `${prefixo} ${String(indice)}` }).then(
          (resposta) => ({ indice, status: resposta.status }),
        ),
      ),
    );
    for (const { indice, status } of respostas) {
      expect(status, `pedido ${String(indice)}`).toBe(indice % 2 === 0 ? 201 : 401);
    }
    const { rows } = await admin.query<{ empresa_id: string; n: number }>(
      `select empresa_id, count(*)::int as n from oficina.cliente
        where nome like $1 group by empresa_id`,
      [`${prefixo} %`],
    );
    expect(rows).toEqual([{ empresa_id: OFICINA_A, n: 50 }]);
    expect((await retrato()).clientesDaB).toBe(antes.clientesDaB);
  });
});

// ---------------------------------------------------------------------------
// 4. A marca não é credencial, e o papel continua saindo do banco
// ---------------------------------------------------------------------------

describe('A marca não autoriza nada: quem autoriza é o cookie, e o papel sai do banco a cada pedido (RG-016)', () => {
  test('a marca certa SEM cookie não abre nada', async () => {
    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    const aba = await abrirAba(navegador);
    const antes = await retrato();

    const semCookie = await request(servidor())
      .post('/clientes')
      .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
      .send({ nome: nomeNovo() });
    expect(cookieEnviado(semCookie)).toBeUndefined();
    expect(semCookie.status).toBe(401);
    expect(semCookie.body).toEqual(NAO_AUTENTICADO);

    const comCookieRuim = await request(servidor())
      .post('/clientes')
      .set('Cookie', 'oficina_sessao=nao.e.token')
      .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
      .send({ nome: nomeNovo() });
    expect(comCookieRuim.status).toBe(401);
    expect(comCookieRuim.body).toEqual(NAO_AUTENTICADO);

    // Nem numa leitura: a marca não é sessão.
    const leitura = await request(servidor())
      .get('/clientes')
      .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca);
    expect(leitura.status).toBe(401);
    expect(await retrato()).toEqual(antes);
  });

  test('a marca do dono não empresta o papel dele: com o cookie do mecânico da MESMA oficina, não confere', async () => {
    const doDono = request.agent(servidor());
    await entrar(doDono, DONO_DA_A);
    const abaDoDono = await abrirAba(doDono);
    const cliente = (await gravar(doDono, abaDoDono, { nome: nomeNovo() })).body as { id: string };

    const doMecanico = request.agent(servidor());
    await entrar(doMecanico, MECANICO_DA_A);
    const comAMarcaDoDono = await doMecanico
      .post(`/clientes/${cliente.id}/arquivar`)
      .set(CABECALHO_DA_MARCA_DE_SESSAO, abaDoDono.marca)
      .send();
    expect(comAMarcaDoDono.status).toBe(401);
    expect(comAMarcaDoDono.body).toEqual(NAO_CONFERE);

    // E com a marca DELE o mecânico é recusado pelo papel, como sempre foi: marca certa não é
    // permissão.
    const comAPropria = await doMecanico
      .post(`/clientes/${cliente.id}/arquivar`)
      .set(CABECALHO_DA_MARCA_DE_SESSAO, (await abrirAba(doMecanico)).marca)
      .send();
    expect(comAPropria.status).toBe(403);
    expect(comAPropria.body).toEqual(SEM_PERMISSAO);
    expect(linhasDaRecusa(comAPropria)).toMatch(/requisito=RG-016/);

    const { rows } = await admin.query('select arquivado from oficina.cliente where id = $1', [
      cliente.id,
    ]);
    expect(rows).toEqual([{ arquivado: false }]);
  });

  test('o papel é lido no banco a cada pedido que grava, com a marca certa: rebaixado, o dono perde a rota no pedido seguinte, com o mesmo cookie e a mesma marca', async () => {
    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_B);
    const aba = await abrirAba(navegador);
    const cliente = (await gravar(navegador, aba, { nome: nomeNovo() })).body as { id: string };
    const arquivar = () =>
      navegador
        .post(`/clientes/${cliente.id}/arquivar`)
        .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
        .send();
    const desarquivar = () =>
      navegador
        .post(`/clientes/${cliente.id}/desarquivar`)
        .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
        .send();

    expect((await arquivar()).status).toBe(200);
    await admin.query(`update plataforma.usuario set papel = 'mecanico' where email = $1`, [
      DONO_DA_B,
    ]);
    try {
      const rebaixado = await desarquivar();
      expect(rebaixado.status).toBe(403);
      expect(rebaixado.body).toEqual(SEM_PERMISSAO);
      // A marca não mudou com o papel: ela não leva papel nenhum.
      expect(await marcaDoNavegador(navegador)).toBe(aba.marca);
    } finally {
      await admin.query(`update plataforma.usuario set papel = 'dono' where email = $1`, [
        DONO_DA_B,
      ]);
    }
    expect((await desarquivar()).status).toBe(200);
  });

  test('a leitura do papel acontece em TODO pedido aceito pela marca, dentro da unidade de trabalho', async () => {
    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    const aba = await abrirAba(navegador);
    const espiao = vi.spyOn(aplicacao.get(UnidadeDeTrabalho), 'emTransacao');

    // Recusado pela marca: a guarda nega antes de qualquer consulta, e o corpo da rota não roda.
    expect((await gravar(navegador, null, { nome: nomeNovo() })).status).toBe(401);
    expect(espiao).not.toHaveBeenCalled();

    // Aceito pela marca: a primeira transação é a da guarda, lendo o papel na oficina do cookie.
    expect((await gravar(navegador, aba, { nome: nomeNovo() })).status).toBe(201);
    expect(espiao.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(espiao.mock.calls[0]![0]).toMatchObject({ empresaId: OFICINA_A, origem: 'TELA' });
  });

  test('usuário que saiu da oficina não grava, com cookie e marca ainda certos', async () => {
    const email = `temporario-${randomUUID()}@oficina-a.jp`;
    await aplicacao
      .get(CadastroDeUsuario)
      .criar(contextoDa(OFICINA_A), { email, senha: SENHA, papel: 'mecanico' });
    const navegador = request.agent(servidor());
    await entrar(navegador, email);
    const aba = await abrirAba(navegador);
    // Por fora da RLS, como a retirada de um usuário: a linha de login cai antes, pela chave.
    await admin.query('delete from plataforma.usuario_login where email = $1', [email]);
    await admin.query('delete from plataforma.usuario where email = $1', [email]);

    const antes = await retrato();
    const resposta = await gravar(navegador, aba, { nome: nomeNovo() });
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual(NAO_AUTENTICADO);
    expect((await retrato()).clientes).toBe(antes.clientes);
  });
});

// ---------------------------------------------------------------------------
// 5. Derivada, não guardada
// ---------------------------------------------------------------------------

describe('A marca é derivada do token: usuário, oficina e início da sessão — nada é guardado', () => {
  test('a renovação não muda a marca: a aba continua gravando depois de o cookie ser trocado', async () => {
    const navegador = request.agent(servidor());
    const agora = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: agora });
    await entrar(navegador, DONO_DA_A);
    const aba = await abrirAba(navegador);
    const antes = cookieEnviado(await navegador.get('/clientes').send());

    // Dez minutos depois a página renova, como faz sozinha, três vezes seguidas.
    for (const minutos of [10, 20, 30]) {
      vi.setSystemTime(agora + minutos * 60_000);
      const renovacao = await navegador
        .post('/autenticacao/renovar')
        .set(CABECALHO_DA_MARCA_DE_SESSAO, aba.marca)
        .send();
      expect(renovacao.status, JSON.stringify(renovacao.body)).toBe(200);
    }
    const depois = cookieEnviado(await navegador.get('/clientes').send());
    expect(depois).not.toBe(antes);
    expect(await marcaDoNavegador(navegador)).toBe(aba.marca);

    const nome = nomeNovo();
    expect((await gravar(navegador, aba, { nome })).status).toBe(201);
    expect(await oficinasComONome(nome)).toEqual([OFICINA_A]);
  });

  test('cada sessão tem a sua: muda com o usuário, com a oficina e com o início', async () => {
    const agora = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: agora });
    const marcaDe = async (email: string): Promise<string> => {
      const navegador = request.agent(servidor());
      await entrar(navegador, email);
      return marcaDoNavegador(navegador);
    };
    // No mesmo segundo: o que as distingue é só quem entrou e onde.
    const donoDaA = await marcaDe(DONO_DA_A);
    const mecanicoDaA = await marcaDe(MECANICO_DA_A);
    const donoDaB = await marcaDe(DONO_DA_B);
    // A mesma pessoa, outra entrada.
    vi.setSystemTime(agora + 1000);
    const donoDaADeNovo = await marcaDe(DONO_DA_A);
    expect(new Set([donoDaA, mecanicoDaA, donoDaB, donoDaADeNovo]).size).toBe(4);
  });

  test('a marca não revela usuário nem oficina, e não é token (RG-010)', async () => {
    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    const resposta = await navegador.get('/autenticacao/sessao').send();
    const { marca } = resposta.body as { marca: string };
    const { rows } = await admin.query<{ id: string }>(
      'select id from plataforma.usuario where email = $1',
      [DONO_DA_A],
    );
    const decodificada = Buffer.from(marca, 'base64url').toString('latin1');
    for (const interno of [OFICINA_A, rows[0]!.id]) {
      expect(resposta.text).not.toContain(interno);
      expect(decodificada).not.toContain(interno);
    }
    expect(marca).not.toMatch(/^eyJ/);
    expect(marca).not.toContain('.');
    // Não é pedaço do cookie: quem tiver só a marca não tem nada do token.
    expect(cookieEnviado(resposta)).not.toContain(marca);
  });

  test('não existe onde guardar: nenhuma tabela de sessão, e ler e gravar com a marca não escreve nada além do cliente e da auditoria dele', async () => {
    const { rows: tabelas } = await admin.query<{ nome: string }>(
      `select table_schema || '.' || table_name as nome from information_schema.tables
        where table_schema in ('plataforma', 'oficina') and table_name ~ '(sessao|sessão|marca)'
        order by 1`,
    );
    // "Marca" é também a do carro: as duas tabelas abaixo são o catálogo de marcas de veículo da
    // migração 0008 (DOC-10), e nenhuma guarda sessão. A lista é literal de propósito: tabela
    // nova com "marca" ou "sessao" no nome quebra este caso, e quem mexer confere o que ela é.
    expect(tabelas).toEqual([{ nome: 'oficina.marca' }, { nome: 'plataforma.marca_base' }]);

    const navegador = request.agent(servidor());
    await entrar(navegador, DONO_DA_A);
    const antes = await retrato();
    const aba = await abrirAba(navegador);
    await marcaDoNavegador(navegador);
    // Ler a sessão, quantas vezes for, não grava nada.
    expect(await retrato()).toEqual(antes);
    expect((await gravar(navegador, aba, { nome: nomeNovo() })).status).toBe(201);
    expect(await retrato()).toEqual({
      clientesDaA: antes.clientesDaA + 1,
      clientesDaB: antes.clientesDaB,
      clientes: antes.clientes + 1,
      auditoria: antes.auditoria + 1,
    });
  });
});
