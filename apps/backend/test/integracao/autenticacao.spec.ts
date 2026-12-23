/**
 * Autenticação contra PostgreSQL real, pela mesma montagem do processo.
 *
 * Três coisas são afirmadas aqui:
 * 1. O contexto de oficina de uma requisição vem do token, e só dele (RG-001 [INVIOLÁVEL]).
 * 2. Nada revela que um email existe: nem a resposta, nem o tempo, nem o erro de email repetido.
 * 3. Credencial nenhuma — senha, resumo, token, segredo, senha do banco — aparece em resposta ou
 *    em log, nem em erro não tratado (RG-015 [INVIOLÁVEL], foco de revisão 5).
 *
 * A API conecta com um papel descartável com senha de verdade no endereço, como em produção: é
 * essa senha que o log não pode mostrar. O log do processo inteiro é capturado na saída padrão.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Controller, Get, INestApplication, Inject, Module, Post } from '@nestjs/common';
import type { Response as RespostaHttp } from 'supertest';
import * as jwt from 'jsonwebtoken';
import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import request from 'supertest';
import { AplicacaoModule } from '../../src/aplicacao.module';
import { montarAplicacao } from '../../src/aplicacao';
import { LeituraDeAutenticacao } from '../../src/banco/leitura-de-autenticacao';
import { ContextoDeEmpresa, UnidadeDeTrabalho } from '../../src/banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../../src/comum/erro';
import { RegistroMascarado } from '../../src/comum/registro';
import { carregarConfiguracao, segredosDa } from '../../src/config/configuracao';
import { POOL_BANCO } from '../../src/infra/infra.module';
import { AutenticacaoService } from '../../src/seguranca/autenticacao.service';
import { CadastroDeUsuario } from '../../src/seguranca/cadastro-de-usuario';
import { lerCookieDeSessao } from '../../src/seguranca/cookie-de-sessao';
import { Autenticada, Contexto, Publica } from '../../src/seguranca/declaracoes';
import { gerarResumoDaSenha, senhaConfere } from '../../src/seguranca/senha';
import {
  emitirTokenDeAcesso,
  lerTokenDeAcesso,
  VALIDADE_DO_ACESSO_SEGUNDOS,
} from '../../src/seguranca/token';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { cabecalhoDaMarca, CABECALHO_DA_MARCA_DE_SESSAO } from './apoio/marca-de-sessao';
import { derrubarPapeisDescartaveis, nomeDePapelDescartavel } from './apoio/papeis-de-teste';
import { semearOficina } from './apoio/semeadura';

const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';

/** Sorteados a cada execução: nenhuma credencial fixa no repositório (RG-015). */
const SEGREDO_DO_TOKEN = randomBytes(32).toString('hex');
const SENHA_DO_BANCO = randomBytes(24).toString('hex');
const SENHA_DA_A = `oleo-${randomBytes(12).toString('hex')}`;
const SENHA_DA_B = `freio-${randomBytes(12).toString('hex')}`;
const SENHA_ERRADA = `errada-${randomBytes(12).toString('hex')}`;
const EMAIL_DA_A = 'dono@oficina-a.jp';
const EMAIL_DA_B = 'dono@oficina-b.jp';
const EMAIL_DE_NINGUEM = 'ninguem@oficina-c.jp';
const EMAIL_DO_MECANICO = 'mecanico@oficina-a.jp';
const SENHA_DO_MECANICO = `pneu-${randomBytes(12).toString('hex')}`;

/** O endereço em que o navegador vê o sistema: é a única origem de que a API aceita pedido. */
const ORIGEM = 'http://localhost:3101';
const ORIGEM_DE_PRODUCAO = 'https://balcao.oficina.example';

const RESUMO_NO_ERRO = '$argon2id$v=19$m=65536,t=3,p=4$c2FsZGV0ZXN0ZQ$aGFzaGRlZW5zYWlv';

const contextoDa = (empresaId: string): ContextoDeEmpresa => ({
  empresaId,
  autor: { tipo: 'SISTEMA', nome: 'teste-de-autenticacao' },
  origem: 'TAREFA',
});

/**
 * Rotas de ensaio, só deste teste, presas à mesma montagem do processo: a guarda global, o filtro
 * de erro e o registro são os de produção.
 */
@Controller('ensaio')
class ControladorDeEnsaio {
  constructor(@Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho) {}

  /** Devolve a oficina do contexto e o que a RLS deixa ver com ele. */
  @Post('protegida')
  @Autenticada()
  async protegida(@Contexto() contexto: ContextoDeEmpresa) {
    const oficinas = await this.unidade.emTransacao(contexto, async (cliente) => {
      const { rows } = await cliente.query<{ nome: string }>('select nome from plataforma.empresa');
      return rows.map((linha) => linha.nome);
    });
    return { empresaId: contexto.empresaId, autor: contexto.autor, oficinas };
  }

  @Get('sem-declaracao')
  semDeclaracao() {
    return { atendida: true };
  }

  @Get('erro-com-credencial')
  @Publica('Ensaio: erro não tratado com credencial na mensagem')
  erroComCredencial(): never {
    throw new Error(
      `connect falhou em postgres://oficina_app:${SENHA_DO_BANCO}@db:5432/oficina; ` +
        `linha (${RESUMO_NO_ERRO}); segredo ${SEGREDO_DO_TOKEN}`,
    );
  }
}

@Module({ controllers: [ControladorDeEnsaio] })
class EnsaioModule {}

let banco: BancoMigrado;
let admin: Pool;
let aplicacao: INestApplication;
let papelDaApi: string;
let cadastro: CadastroDeUsuario;
let usuarioDaA: string;
let usuarioDaB: string;
/** A mesma API em ambiente de produção, no mesmo banco: é nela que o cookie sai com Secure. */
let deProducao: INestApplication;

/** Tudo o que o processo escreveu na saída: é aqui que credencial não pode aparecer. */
const saida: string[] = [];
/** Todo token emitido durante a bateria, para procurar no log ao final. */
const tokensEmitidos: string[] = [];

const logCapturado = (): string => saida.join('');

function capturarSaida(): void {
  for (const fluxo of [process.stdout, process.stderr]) {
    const original = fluxo.write.bind(fluxo);
    vi.spyOn(fluxo, 'write').mockImplementation(((trecho: unknown, ...resto: unknown[]) => {
      saida.push(String(trecho));
      return (original as (...argumentos: unknown[]) => boolean)(trecho, ...resto);
    }) as typeof fluxo.write);
  }
}

const servidor = () => aplicacao.getHttpServer();

/**
 * A marca da sessão (ADR-0026) que acompanha um pedido com este cabeçalho `Cookie`: a da sessão
 * que a API leria nele, ou nenhuma se ela não leria sessão. É o que a página manda em todo pedido
 * que grava; o que afirma a marca em si está em `marca-de-sessao.spec.ts`.
 */
function marcaPara(cookie: unknown): Record<string, string> {
  const token = typeof cookie === 'string' ? lerCookieDeSessao(cookie) : null;
  return token === null ? {} : cabecalhoDaMarca(token, SEGREDO_DO_TOKEN);
}

function pedirRenovacao(cabecalhos: Record<string, string> = {}, em = servidor()) {
  const pedido = request(em).post('/autenticacao/renovar');
  for (const [nome, valor] of Object.entries(cabecalhos)) void pedido.set(nome, valor);
  void pedido.set(marcaPara(cabecalhos.Cookie));
  return pedido.send();
}

/**
 * Para o relógio do processo num instante, só o `Date` — temporizadores, banco e rede seguem de
 * verdade. A API roda neste mesmo processo, então ela e o teste leem o mesmo instante parado, e
 * "a 1 segundo de vencer" deixa de depender de quanto o pedido demora.
 */
async function comRelogioParado<T>(acao: (agora: number) => Promise<T>): Promise<T> {
  const agora = Math.floor(Date.now() / 1000);
  vi.useFakeTimers({ toFake: ['Date'], now: agora * 1000 });
  try {
    return await acao(agora);
  } finally {
    vi.useRealTimers();
  }
}

/**
 * Pedido HTTP montado à mão, com os cabeçalhos exatamente como dados — inclusive vazios, que
 * bibliotecas de cliente costumam descartar.
 */
async function pedidoCru(
  caminho: string,
  cabecalhos: http.OutgoingHttpHeaders,
  corpo = '',
): Promise<{ status: number; corpo: string; cookies: string[] }> {
  const servidorHttp = servidor() as http.Server;
  if (!servidorHttp.listening) {
    await new Promise<void>((pronto) => servidorHttp.listen(0, '127.0.0.1', pronto));
  }
  const { port } = servidorHttp.address() as AddressInfo;
  return new Promise((resolver, rejeitar) => {
    const pedido = http.request(
      {
        host: '127.0.0.1',
        port,
        path: caminho,
        method: 'POST',
        // Todo pedido cru daqui é POST: leva a marca da sessão que o cookie dele carrega.
        headers: { ...marcaPara(cabecalhos.cookie ?? cabecalhos.Cookie), ...cabecalhos },
        agent: false,
      },
      (resposta) => {
        let lido = '';
        resposta.setEncoding('utf8');
        resposta.on('data', (trecho: string) => (lido += trecho));
        resposta.on('end', () =>
          resolver({
            status: resposta.statusCode ?? 0,
            corpo: lido,
            cookies: resposta.headers['set-cookie'] ?? [],
          }),
        );
      },
    );
    pedido.on('error', rejeitar);
    pedido.end(corpo);
  });
}

const TETO_DA_SESSAO = 12 * 60 * 60;
const agoraEmSegundos = (): number => Math.floor(Date.now() / 1000);

/**
 * Token assinado com o segredo certo, com emissão, vencimento e início de sessão escolhidos, em
 * segundos contados de agora. Sem `iniciadaHa`, a sessão começou na emissão.
 */
function tokenAssinado(
  usuarioId: string,
  emitidoHa: number,
  venceEm: number,
  iniciadaHa = emitidoHa,
): string {
  const agora = agoraEmSegundos();
  const token = jwt.sign(
    { emp: OFICINA_A, ini: agora - iniciadaHa, iat: agora - emitidoHa, exp: agora + venceEm },
    SEGREDO_DO_TOKEN,
    { algorithm: 'HS256', subject: usuarioId, issuer: 'oficina' },
  );
  tokensEmitidos.push(token);
  return token;
}

function pedirEntrada(corpo: unknown, correlacao?: string) {
  const pedido = request(servidor()).post('/autenticacao/entrar');
  if (correlacao !== undefined) void pedido.set('x-correlacao', correlacao);
  return pedido.send(corpo as object);
}

/** Os cookies que a resposta manda gravar, cada um inteiro, com os atributos. */
function cookiesDa(resposta: RespostaHttp): string[] {
  const bruto = resposta.headers['set-cookie'] as string[] | string | undefined;
  if (bruto === undefined) return [];
  return Array.isArray(bruto) ? bruto : [bruto];
}

/** O token que a resposta entregou no cookie de sessão. Falha se não houver exatamente um. */
function tokenNoCookie(resposta: RespostaHttp): string {
  const cookies = cookiesDa(resposta);
  expect(cookies).toHaveLength(1);
  const achado = /^oficina_sessao=([^;]+);/.exec(cookies[0]!);
  expect(achado, 'a resposta não trouxe o cookie oficina_sessao').not.toBeNull();
  const token = achado![1]!;
  tokensEmitidos.push(token);
  return token;
}

const cookieCom = (token: string): string => `oficina_sessao=${token}`;

async function entrar(email: string, senha: string): Promise<string> {
  const resposta = await pedirEntrada({ email, senha });
  expect(resposta.status).toBe(200);
  return tokenNoCookie(resposta);
}

/** O token segue como o navegador o manda: no cookie de sessão. */
function chamarRotaProtegida(opcoes: { token?: string; corpo?: object; consulta?: object }) {
  const pedido = request(servidor()).post('/ensaio/protegida');
  if (opcoes.token !== undefined) {
    void pedido.set('Cookie', cookieCom(opcoes.token)).set(marcaPara(cookieCom(opcoes.token)));
  }
  if (opcoes.consulta !== undefined) void pedido.query(opcoes.consulta);
  return pedido.send(opcoes.corpo ?? {});
}

async function totalDe(tabela: string, empresaId: string): Promise<number> {
  const { rows } = await admin.query<{ total: number }>(
    `select count(*)::int as total from ${tabela} where empresa_id = $1`,
    [empresaId],
  );
  return rows[0]!.total;
}

beforeAll(async () => {
  capturarSaida();
  banco = await criarBancoMigrado('oficina_teste_autenticacao');
  admin = banco.admin;
  await semearOficina(admin, { id: OFICINA_A, nome: 'Oficina A', idiomaPadrao: 'pt-BR' });
  await semearOficina(admin, { id: OFICINA_B, nome: 'Oficina B', idiomaPadrao: 'ja' });

  // Papel de login com senha no endereço, como a API conecta em produção. O privilégio vem de ser
  // membro de oficina_app; oficina_app em si não é tocado.
  papelDaApi = nomeDePapelDescartavel();
  await admin.query(
    `create role ${escapeIdentifier(papelDaApi)} login nosuperuser nobypassrls in role oficina_app
       password ${escapeLiteral(SENHA_DO_BANCO)}`,
  );
  const url = new URL(process.env.TESTE_BANCO_URL_ADMIN!);
  url.pathname = '/oficina_teste_autenticacao';
  url.username = papelDaApi;
  url.password = SENHA_DO_BANCO;

  const ambiente = {
    TZ: 'Asia/Tokyo',
    OFICINA_AMBIENTE: 'local',
    OFICINA_PORTA: '3100',
    BANCO_URL: url.toString(),
    SEGREDO_DO_TOKEN,
    OFICINA_ORIGEM_PUBLICA: ORIGEM,
    OFICINA_SESSAO_TETO_HORAS: '12',
  };
  const configuracao = carregarConfiguracao(ambiente);
  @Module({ imports: [AplicacaoModule.com(configuracao), EnsaioModule] })
  class RaizDeEnsaio {}
  aplicacao = await montarAplicacao(
    RaizDeEnsaio,
    configuracao,
    new RegistroMascarado(segredosDa(configuracao)),
  );
  await aplicacao.init();

  const configuracaoDeProducao = carregarConfiguracao({
    ...ambiente,
    OFICINA_AMBIENTE: 'producao',
    OFICINA_ORIGEM_PUBLICA: ORIGEM_DE_PRODUCAO,
  });
  deProducao = await montarAplicacao(
    AplicacaoModule.com(configuracaoDeProducao),
    configuracaoDeProducao,
    new RegistroMascarado(segredosDa(configuracaoDeProducao)),
  );
  await deProducao.init();

  // Os usuários entram pelo caminho real: a aplicação, como oficina_app, debaixo da RLS.
  cadastro = aplicacao.get(CadastroDeUsuario);
  usuarioDaA = (
    await cadastro.criar(contextoDa(OFICINA_A), {
      email: EMAIL_DA_A,
      senha: SENHA_DA_A,
      idioma: 'ja',
      papel: 'dono',
    })
  ).usuarioId;
  usuarioDaB = (
    await cadastro.criar(contextoDa(OFICINA_B), {
      email: EMAIL_DA_B,
      senha: SENHA_DA_B,
      papel: 'dono',
    })
  ).usuarioId;
  await cadastro.criar(contextoDa(OFICINA_A), {
    email: EMAIL_DO_MECANICO,
    senha: SENHA_DO_MECANICO,
    papel: 'mecanico',
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  try {
    try {
      await deProducao?.close();
    } finally {
      await aplicacao?.close();
    }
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
  test('a API conecta com papel comum e com senha no endereço', async () => {
    const pool = aplicacao.get<Pool>(POOL_BANCO);
    const { rows } = await pool.query(
      `select session_user::text as papel, rolsuper, rolbypassrls
         from pg_roles where rolname = session_user`,
    );
    expect(rows).toEqual([{ papel: papelDaApi, rolsuper: false, rolbypassrls: false }]);
  });

  test('a captura de log está ligada: a subida da aplicação ficou registrada', () => {
    expect(logCapturado()).toContain('/autenticacao/entrar');
  });
});

describe('Cadastro de usuário', () => {
  test('grava só o resumo argon2id, na oficina do contexto', async () => {
    const { rows } = await admin.query<{ empresa_id: string; senha_hash: string }>(
      'select empresa_id, senha_hash from plataforma.usuario where id = $1',
      [usuarioDaA],
    );
    expect(rows[0]!.empresa_id).toBe(OFICINA_A);
    expect(rows[0]!.senha_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0]!.senha_hash).not.toContain(SENHA_DA_A);
    expect(await senhaConfere(rows[0]!.senha_hash, SENHA_DA_A)).toBe(true);
  });

  test('a auditoria do cadastro é incluída pela aplicação e não leva email, senha nem resumo', async () => {
    const { rows } = await admin.query(
      `select empresa_id, autor_sistema, entidade, acao, antes, depois
         from plataforma.auditoria where entidade_id = $1`,
      [usuarioDaA],
    );
    expect(rows).toEqual([
      {
        empresa_id: OFICINA_A,
        autor_sistema: 'teste-de-autenticacao',
        entidade: 'plataforma.usuario',
        acao: 'CRIAR',
        antes: null,
        depois: { idioma: 'ja', papel: 'dono' },
      },
    ]);
    const { rows: tudo } = await admin.query<{ linha: string }>(
      'select a::text as linha from plataforma.auditoria a',
    );
    const texto = tudo.map((linha) => linha.linha).join('\n');
    expect(texto).not.toContain(EMAIL_DA_A);
    expect(texto).not.toContain(SENHA_DA_A);
    expect(texto).not.toContain('$argon2');
  });

  test('a auditoria continua só de inclusão: a aplicação não altera nem apaga o que o cadastro gravou', async () => {
    const unidade = aplicacao.get(UnidadeDeTrabalho);
    for (const comando of [
      `update plataforma.auditoria set acao = 'OUTRA'`,
      'delete from plataforma.auditoria',
    ]) {
      await expect(
        unidade.emTransacao(contextoDa(OFICINA_A), (cliente) => cliente.query(comando)),
      ).rejects.toThrow(/permission denied/);
    }
  });

  test('senha curta é recusada antes de qualquer gravação', async () => {
    const antes = await totalDe('plataforma.usuario', OFICINA_A);
    const recusa = await cadastro
      .criar(contextoDa(OFICINA_A), {
        email: 'mecanico@oficina-a.jp',
        senha: 'curta',
        papel: 'mecanico',
      })
      .catch((erro: unknown) => erro);
    expect(recusa).toBeInstanceOf(ErroDeNegocio);
    expect((recusa as ErroDeNegocio).codigo).toBe('SEG_SENHA_CURTA');
    expect(await totalDe('plataforma.usuario', OFICINA_A)).toBe(antes);
  });
});

describe('Entrada', () => {
  test('email e senha certos devolvem no corpo a validade e o idioma — e mais nada', async () => {
    const resposta = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    expect(resposta.status).toBe(200);
    // O token não está mais aqui: a página não tem o que guardar, e script nenhum tem o que ler.
    expect(Object.keys(resposta.body as object).sort()).toEqual(['expiraEmSegundos', 'idioma']);
    expect((resposta.body as { expiraEmSegundos: number }).expiraEmSegundos).toBe(
      VALIDADE_DO_ACESSO_SEGUNDOS,
    );
    expect(lerTokenDeAcesso(tokenNoCookie(resposta), SEGREDO_DO_TOKEN)).toEqual({
      empresaId: OFICINA_A,
      usuarioId: usuarioDaA,
    });
  });

  test('a senha nunca volta em claro nem em hash na resposta', async () => {
    const r = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    tokenNoCookie(r);
    const tudo = JSON.stringify(r.body) + JSON.stringify(r.headers);
    expect(tudo).not.toContain(SENHA_DA_A);
    expect(tudo).not.toMatch(/\$argon2/);
    expect(tudo).not.toContain(SEGREDO_DO_TOKEN);
  });

  test('o token leva só os identificadores e os instantes: nem email, nem idioma, nem resumo', async () => {
    const conteudo = jwt.decode(await entrar(EMAIL_DA_A, SENHA_DA_A)) as Record<string, unknown>;
    expect(Object.keys(conteudo).sort()).toEqual(['emp', 'exp', 'iat', 'ini', 'iss', 'sub']);
  });

  test('o idioma é o do usuário ou, sem ele, o padrão da oficina', async () => {
    const daA = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    const daB = await pedirEntrada({ email: EMAIL_DA_B, senha: SENHA_DA_B });
    tokenNoCookie(daA);
    tokenNoCookie(daB);
    // A oficina A é pt-BR e o usuário dela escolheu ja; o da B herda o ja da oficina.
    expect((daA.body as { idioma: string }).idioma).toBe('ja');
    expect((daB.body as { idioma: string }).idioma).toBe('ja');
  });

  test('o email entra sem diferença de caixa e sem espaço nas pontas', async () => {
    const token = await entrar('  Dono@Oficina-A.JP ', SENHA_DA_A);
    expect(lerTokenDeAcesso(token, SEGREDO_DO_TOKEN)!.usuarioId).toBe(usuarioDaA);
  });

  test('a senha de uma oficina não abre o usuário de outra', async () => {
    const resposta = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_B });
    expect(resposta.status).toBe(401);
  });

  test.each([
    ['sem senha', { email: EMAIL_DA_A }],
    ['sem email', { senha: SENHA_DA_A }],
    ['senha vazia', { email: EMAIL_DA_A, senha: '' }],
    ['senha que não é texto', { email: EMAIL_DA_A, senha: 12345 }],
    ['senha longa demais', { email: EMAIL_DA_A, senha: 'x'.repeat(201) }],
    ['campo a mais', { email: EMAIL_DA_A, senha: SENHA_DA_A, empresaId: OFICINA_B }],
    ['corpo vazio', {}],
    ['email com byte nulo', { email: 'do\u0000no@oficina-a.jp', senha: SENHA_DA_A }],
    ['email com quebra de linha', { email: 'dono@oficina-a.jp\nx', senha: SENHA_DA_A }],
  ])('corpo malformado (%s) é 400 com código, sem repetir o que veio', async (_, corpo) => {
    const resposta = await pedirEntrada(corpo, 'corr-entrada-0001');
    expect(resposta.status).toBe(400);
    expect(resposta.body).toEqual({
      codigo: 'API_DADO_INVALIDO',
      correlacao: 'ext-corr-entrada-0001',
    });
  });
});

describe('Nada revela que um email existe', () => {
  test('usuário inexistente e senha errada dão exatamente a mesma resposta', async () => {
    const correlacao = 'corr-enumeracao-0001';
    const inexistente = await pedirEntrada(
      { email: EMAIL_DE_NINGUEM, senha: SENHA_ERRADA },
      correlacao,
    );
    const senhaErrada = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_ERRADA }, correlacao);

    expect(inexistente.status).toBe(401);
    expect(senhaErrada.status).toBe(401);
    expect(inexistente.text).toBe(senhaErrada.text);
    expect(inexistente.body).toEqual({
      codigo: 'SEG_CREDENCIAIS_INVALIDAS',
      correlacao: `ext-${correlacao}`,
    });

    // Os cabeçalhos também: mesmos nomes e mesmos valores, fora a data.
    const semData = (cabecalhos: Record<string, string>) => ({ ...cabecalhos, date: '' });
    expect(semData(inexistente.headers)).toEqual(semData(senhaErrada.headers));
  });

  test('o log das duas recusas também é igual: não dá para distinguir por ele', async () => {
    const linhasDa = async (email: string): Promise<string[]> => {
      const inicio = saida.length;
      await pedirEntrada({ email, senha: SENHA_ERRADA }, 'corr-enumeracao-0002');
      return saida
        .slice(inicio)
        .join('')
        .split('\n')
        .filter((linha) => linha.includes('corr-enumeracao-0002'))
        .map((linha) => linha.slice(linha.indexOf('status=')));
    };
    const inexistente = await linhasDa(EMAIL_DE_NINGUEM);
    const senhaErrada = await linhasDa(EMAIL_DA_A);
    expect(inexistente.length).toBeGreaterThan(0);
    expect(inexistente).toEqual(senhaErrada);
  });

  test('email desconhecido percorre no banco o mesmo caminho do conhecido', async () => {
    const pool = aplicacao.get<Pool>(POOL_BANCO);
    const leitura = aplicacao.get(LeituraDeAutenticacao);
    const idas = async (email: string) => {
      const consultas = vi.spyOn(pool, 'query');
      const conexoes = vi.spyOn(pool, 'connect');
      try {
        await leitura.porEmail(email);
        return { consultas: consultas.mock.calls.length, conexoes: conexoes.mock.calls.length };
      } finally {
        consultas.mockRestore();
        conexoes.mockRestore();
      }
    };
    const conhecido = await idas(EMAIL_DA_A);
    // Uma consulta avulsa (localizar_login), que o pool atende pegando uma conexão, e mais uma
    // conexão para a transação com contexto.
    expect(conhecido).toEqual({ consultas: 1, conexoes: 2 });
    expect(await idas(EMAIL_DE_NINGUEM)).toEqual(conhecido);
    expect(await leitura.porEmail(EMAIL_DE_NINGUEM)).toBeNull();
  });

  /**
   * A medição. Alterna os dois casos para a carga da máquina pesar igual nos dois e compara as
   * medianas. MEDICAO_AMOSTRAS aumenta a amostra para o relatório.
   */
  test('o tempo de resposta não distingue email inexistente de senha errada', async () => {
    const amostras = Number(process.env.MEDICAO_AMOSTRAS ?? '25');
    const cronometrar = async (email: string): Promise<number> => {
      const inicio = process.hrtime.bigint();
      const resposta = await pedirEntrada({ email, senha: SENHA_ERRADA });
      const fim = process.hrtime.bigint();
      expect(resposta.status).toBe(401);
      return Number(fim - inicio) / 1e6;
    };
    // Aquecimento: conexões do pool e compilação a quente não entram na conta.
    for (let i = 0; i < 3; i += 1) {
      await cronometrar(EMAIL_DE_NINGUEM);
      await cronometrar(EMAIL_DA_A);
    }
    const inexistente: number[] = [];
    const senhaErrada: number[] = [];
    for (let i = 0; i < amostras; i += 1) {
      // A ordem dentro do par alterna, para nenhum dos dois ser sempre o primeiro.
      if (i % 2 === 0) {
        inexistente.push(await cronometrar(EMAIL_DE_NINGUEM));
        senhaErrada.push(await cronometrar(EMAIL_DA_A));
      } else {
        senhaErrada.push(await cronometrar(EMAIL_DA_A));
        inexistente.push(await cronometrar(EMAIL_DE_NINGUEM));
      }
    }
    // Referência: quanto custa uma conferência argon2 sozinha nesta máquina.
    const resumo = await gerarResumoDaSenha(SENHA_DA_A);
    const conferencias: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      const inicio = process.hrtime.bigint();
      await senhaConfere(resumo, SENHA_ERRADA);
      conferencias.push(Number(process.hrtime.bigint() - inicio) / 1e6);
    }

    const ordenar = (valores: number[]) => [...valores].sort((a, b) => a - b);
    const quantil = (valores: number[], q: number) =>
      ordenar(valores)[Math.min(valores.length - 1, Math.floor(valores.length * q))]!;
    const media = (valores: number[]) => valores.reduce((a, b) => a + b, 0) / valores.length;
    const desvio = (valores: number[]) => {
      const m = media(valores);
      return Math.sqrt(valores.reduce((a, b) => a + (b - m) ** 2, 0) / (valores.length - 1));
    };
    const resumoDe = (valores: number[]) =>
      `mediana ${quantil(valores, 0.5).toFixed(2)} ms · média ${media(valores).toFixed(2)} ms · ` +
      `desvio ${desvio(valores).toFixed(2)} ms · p10 ${quantil(valores, 0.1).toFixed(2)} ms · ` +
      `p90 ${quantil(valores, 0.9).toFixed(2)} ms`;
    const medianaInexistente = quantil(inexistente, 0.5);
    const medianaSenhaErrada = quantil(senhaErrada, 0.5);
    const diferenca = medianaInexistente - medianaSenhaErrada;
    const erroPadrao = Math.sqrt(
      desvio(inexistente) ** 2 / inexistente.length + desvio(senhaErrada) ** 2 / senhaErrada.length,
    );
    const custoDoArgon2 = quantil(conferencias, 0.5);
    // Direto na saída do processo: é o número que vai para o relatório.
    process.stdout.write(
      `${[
        `MEDICAO amostras por caso: ${amostras}`,
        `MEDICAO email inexistente:        ${resumoDe(inexistente)}`,
        `MEDICAO email existente, s. errada: ${resumoDe(senhaErrada)}`,
        `MEDICAO diferença das medianas (inexistente - existente): ${diferenca.toFixed(2)} ms`,
        `MEDICAO diferença das médias: ${(media(inexistente) - media(senhaErrada)).toFixed(2)} ms ` +
          `(erro padrão ${erroPadrao.toFixed(2)} ms)`,
        `MEDICAO conferência argon2 sozinha: mediana ${custoDoArgon2.toFixed(2)} ms`,
      ].join('\n')}\n`,
    );

    // O caso inexistente paga o argon2: sem isso ele responderia em poucos milissegundos.
    expect(medianaInexistente).toBeGreaterThan(custoDoArgon2 * 0.7);
    // E as medianas ficam a menos de 15 % uma da outra.
    expect(Math.abs(diferenca)).toBeLessThan(Math.max(medianaSenhaErrada * 0.15, 2));
  }, 120_000);

  describe('email já usado em outra oficina', () => {
    const tentar = (empresaId: string, email: string): Promise<unknown> =>
      cadastro
        .criar(contextoDa(empresaId), { email, senha: SENHA_DA_B, papel: 'mecanico' })
        .then(() => 'CADASTROU')
        .catch((erro: unknown) => erro);

    test('a recusa não diz que o email existe, nem onde: é a mesma da própria oficina', async () => {
      const deOutraOficina = (await tentar(OFICINA_B, EMAIL_DA_A)) as ErroDeNegocio;
      const daPropria = (await tentar(OFICINA_B, EMAIL_DA_B)) as ErroDeNegocio;

      expect(deOutraOficina).toBeInstanceOf(ErroDeNegocio);
      expect(deOutraOficina.codigo).toBe('SEG_CADASTRO_RECUSADO');
      expect(daPropria).toBeInstanceOf(ErroDeNegocio);
      expect({ ...deOutraOficina, mensagem: deOutraOficina.message }).toEqual({
        ...daPropria,
        mensagem: daPropria.message,
      });
    });

    test('o erro traduzido não carrega o email, a restrição nem o texto do banco', async () => {
      const recusa = (await tentar(OFICINA_B, EMAIL_DA_A)) as ErroDeNegocio & { cause?: unknown };
      const tudo = [
        recusa.message,
        recusa.stack,
        JSON.stringify(recusa),
        JSON.stringify(recusa.opcoes),
        String(recusa.cause),
      ].join('\n');
      expect(tudo).not.toContain(EMAIL_DA_A);
      expect(tudo).not.toMatch(/duplicate|usuario_email_key|usuario_login|already exists/i);
      expect(recusa.cause).toBeUndefined();
    });

    test('email repetido com outra caixa e com espaço também é recusado igual', async () => {
      const recusa = (await tentar(OFICINA_B, '  DONO@Oficina-A.jp ')) as ErroDeNegocio;
      expect(recusa.codigo).toBe('SEG_CADASTRO_RECUSADO');
    });

    test('a tentativa recusada não grava nada: nem usuário, nem auditoria', async () => {
      const usuarios = await totalDe('plataforma.usuario', OFICINA_B);
      const auditorias = await totalDe('plataforma.auditoria', OFICINA_B);
      await tentar(OFICINA_B, EMAIL_DA_A);
      expect(await totalDe('plataforma.usuario', OFICINA_B)).toBe(usuarios);
      expect(await totalDe('plataforma.auditoria', OFICINA_B)).toBe(auditorias);
    });

    test('depois da recusa, o dono do email continua entrando com a senha dele', async () => {
      await tentar(OFICINA_B, EMAIL_DA_A);
      const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
      expect(lerTokenDeAcesso(token, SEGREDO_DO_TOKEN)!.empresaId).toBe(OFICINA_A);
      expect((await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_B })).status).toBe(401);
    });

    test('outro erro do banco não é confundido com email repetido', async () => {
      const recusa = await cadastro
        .criar(contextoDa(randomUUID()), {
          email: 'novo@oficina-d.jp',
          senha: SENHA_DA_B,
          papel: 'dono',
        })
        .catch((erro: unknown) => erro);
      // Oficina que não existe: violação de chave estrangeira, não de unicidade.
      expect(recusa).toBeInstanceOf(Error);
      expect(recusa).not.toBeInstanceOf(ErroDeNegocio);
    });
  });
});

describe('Sessão em cookie (LACUNA-018)', () => {
  const entrarEmProducao = () =>
    request(deProducao.getHttpServer())
      .post('/autenticacao/entrar')
      .send({ email: EMAIL_DA_A, senha: SENHA_DA_A });

  test('a entrada devolve o token em cookie, não no corpo', async () => {
    const resposta = await entrarEmProducao();
    expect(resposta.status).toBe(200);
    const token = tokenNoCookie(resposta);
    expect(lerTokenDeAcesso(token, SEGREDO_DO_TOKEN)).toEqual({
      empresaId: OFICINA_A,
      usuarioId: usuarioDaA,
    });
    // O cookie inteiro, atributo por atributo: nenhum a menos, e nenhum Domain a mais.
    expect(cookiesDa(resposta)[0]).toBe(
      `oficina_sessao=${token}; Max-Age=${VALIDADE_DO_ACESSO_SEGUNDOS}; Path=/; HttpOnly; ` +
        'SameSite=Strict; Secure',
    );
    // O corpo não contém o token: nem no campo antigo, nem em outro, nem em pedaço.
    expect(resposta.body).toEqual({
      expiraEmSegundos: VALIDADE_DO_ACESSO_SEGUNDOS,
      idioma: 'ja',
    });
    expect(resposta.body).not.toHaveProperty('tokenDeAcesso');
    expect(resposta.text).not.toContain(token);
    expect(resposta.text).not.toContain(token.split('.')[2]!);
    expect(resposta.text).not.toMatch(/eyJ/);
    // Resposta que cria sessão não fica guardada em cache nenhum pelo caminho.
    expect(resposta.headers['cache-control']).toBe('no-store');
  });

  test('só o ambiente local tira o Secure, e tira só ele', async () => {
    const resposta = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    const token = tokenNoCookie(resposta);
    expect(cookiesDa(resposta)[0]).toBe(
      `oficina_sessao=${token}; Max-Age=${VALIDADE_DO_ACESSO_SEGUNDOS}; Path=/; HttpOnly; ` +
        'SameSite=Strict',
    );
  });

  test('entrada recusada não cria cookie: nem por senha errada, nem por corpo malformado', async () => {
    const senhaErrada = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_ERRADA });
    expect(senhaErrada.status).toBe(401);
    expect(cookiesDa(senhaErrada)).toEqual([]);
    const malformado = await pedirEntrada({ email: EMAIL_DA_A });
    expect(malformado.status).toBe(400);
    expect(cookiesDa(malformado)).toEqual([]);
  });

  test('a guarda aceita o token vindo do cookie', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const resposta = await request(servidor())
      .post('/ensaio/protegida')
      .set('Cookie', `tema=escuro; ${cookieCom(token)}; outro=1`)
      .set(marcaPara(cookieCom(token)))
      .send({});
    expect(resposta.status).toBe(201);
    expect(resposta.body).toEqual({
      empresaId: OFICINA_A,
      autor: { tipo: 'USUARIO', usuarioId: usuarioDaA },
      oficinas: ['Oficina A'],
    });
  });

  test('token válido no cabeçalho de autorização não abre rota: o cookie é o único caminho', async () => {
    // O mesmo token, no cookie, abre. No cabeçalho ele poderia ser usado de qualquer origem, sem
    // cookie e sem SameSite no caminho: por isso o cabeçalho não autentica mais (ADR-0021).
    const token = await entrar(EMAIL_DA_B, SENHA_DA_B);
    const peloCabecalho = await request(servidor())
      .post('/ensaio/protegida')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(peloCabecalho.status).toBe(401);
    expect(peloCabecalho.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
    const peloCookie = await chamarRotaProtegida({ token });
    expect(peloCookie.status).toBe(201);
    expect((peloCookie.body as { empresaId: string }).empresaId).toBe(OFICINA_B);
  });

  test('o cabeçalho de autorização não é lido: com cookie, quem decide é o cookie, e só ele', async () => {
    const daA = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const daB = await entrar(EMAIL_DA_B, SENHA_DA_B);
    // Token de outra oficina no cabeçalho não troca a oficina do pedido.
    const comOsDois = await request(servidor())
      .post('/ensaio/protegida')
      .set('Cookie', cookieCom(daA))
      .set(marcaPara(cookieCom(daA)))
      .set('Authorization', `Bearer ${daB}`)
      .send({});
    expect(comOsDois.status).toBe(201);
    expect(comOsDois.body).toEqual({
      empresaId: OFICINA_A,
      autor: { tipo: 'USUARIO', usuarioId: usuarioDaA },
      oficinas: ['Oficina A'],
    });
    // E token bom no cabeçalho não salva cookie ruim.
    const cookieRuim = await request(servidor())
      .post('/ensaio/protegida')
      .set('Cookie', cookieCom('nao.e.token'))
      .set('Authorization', `Bearer ${daB}`)
      .send({});
    expect(cookieRuim.status).toBe(401);
  });

  test('cookie de sessão repetido no mesmo pedido é recusado, na ordem que for', async () => {
    const daA = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const daB = await entrar(EMAIL_DA_B, SENHA_DA_B);
    for (const cookie of [
      `${cookieCom(daA)}; ${cookieCom(daB)}`,
      `${cookieCom(daB)}; ${cookieCom(daA)}`,
      `${cookieCom(daA)}; ${cookieCom(daA)}`,
    ]) {
      const resposta = await request(servidor())
        .post('/ensaio/protegida')
        .set('Cookie', cookie)
        .send({});
      expect(resposta.status).toBe(401);
    }
  });

  test.each([
    ['cookie com outro nome', (token: string) => `sessao=${token}`],
    ['valor entre aspas', (token: string) => `oficina_sessao="${token}"`],
    [
      'token com esquema Bearer dentro do cookie',
      (token: string) => `oficina_sessao=Bearer ${token}`,
    ],
    ['valor vazio', () => 'oficina_sessao='],
  ])('cookie malformado (%s) é recusado', async (_caso, montar) => {
    const resposta = await request(servidor())
      .post('/ensaio/protegida')
      .set('Cookie', montar(await entrar(EMAIL_DA_A, SENHA_DA_A)))
      .send({});
    expect(resposta.status).toBe(401);
  });
});

describe('Cookie com nome quase igual ao da sessão', () => {
  // Pedido cru, byte a byte: o cliente de teste comum reescreve o caractere antes de mandar, e o
  // teste passaria sem nunca ter posto o NBSP na frente da API.
  const CASOS = [
    ['NBSP na frente do nome', (token: string) => `\u00a0oficina_sessao=${token}`],
    ['NBSP depois do nome', (token: string) => `oficina_sessao\u00a0=${token}`],
    ['NBSP na frente do valor', (token: string) => `oficina_sessao=\u00a0${token}`],
    ['NBSP depois de outro cookie', (token: string) => `tema=1;\u00a0oficina_sessao=${token}`],
    // Tabulação vertical e avanço de página não chegam por HTTP: o Node recusa o cabeçalho antes.
    // Estão no teste de unidade de `lerCookieDeSessao`.
  ] as const;

  test.each(CASOS)(
    '%s: não é a sessão, em rota protegida nem na renovação',
    async (_caso, montar) => {
      const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
      const cabecalhos = { cookie: montar(token), 'content-length': 0 };
      const protegida = await pedidoCru('/ensaio/protegida', cabecalhos);
      expect(protegida.status).toBe(401);
      const renovacao = await pedidoCru('/autenticacao/renovar', cabecalhos);
      expect(renovacao.status).toBe(401);
      expect(renovacao.cookies).toEqual([]);
    },
  );

  test('o pedido cru chega como foi escrito: o mesmo token no cookie certo abre a rota', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const resposta = await pedidoCru('/ensaio/protegida', {
      cookie: ` \t${cookieCom(token)}`,
      'content-length': 0,
    });
    expect(resposta.status).toBe(201);
  });

  test('cookie plantado com nome quase igual não derruba a sessão verdadeira', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const resposta = await pedidoCru('/ensaio/protegida', {
      cookie: `\u00a0oficina_sessao=plantado.x.y; ${cookieCom(token)}`,
      'content-length': 0,
    });
    expect(resposta.status).toBe(201);
    expect(JSON.parse(resposta.corpo)).toMatchObject({ empresaId: OFICINA_A });
  });
});

describe('Renovação da sessão (LACUNA-017, só a renovação)', () => {
  test('renovar devolve cookie novo e prazo novo', async () => {
    // Emitido há dez minutos: faltam cinco para vencer.
    const antigo = tokenAssinado(usuarioDaA, 600, 300);
    const resposta = await pedirRenovacao({ Cookie: cookieCom(antigo) });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({ expiraEmSegundos: VALIDADE_DO_ACESSO_SEGUNDOS });
    const novo = tokenNoCookie(resposta);
    expect(novo).not.toBe(antigo);
    expect(cookiesDa(resposta)[0]).toBe(
      `oficina_sessao=${novo}; Max-Age=${VALIDADE_DO_ACESSO_SEGUNDOS}; Path=/; HttpOnly; ` +
        'SameSite=Strict',
    );
    expect(lerTokenDeAcesso(novo, SEGREDO_DO_TOKEN)).toEqual({
      empresaId: OFICINA_A,
      usuarioId: usuarioDaA,
    });
    const vencimentoDe = (token: string) => (jwt.decode(token) as { exp: number }).exp;
    const agora = Math.floor(Date.now() / 1000);
    expect(vencimentoDe(novo) - vencimentoDe(antigo)).toBeGreaterThanOrEqual(595);
    expect(vencimentoDe(novo)).toBeGreaterThanOrEqual(agora + VALIDADE_DO_ACESSO_SEGUNDOS - 5);
    expect(vencimentoDe(novo)).toBeLessThanOrEqual(agora + VALIDADE_DO_ACESSO_SEGUNDOS);
    expect(resposta.text).not.toMatch(/eyJ/);
    expect(resposta.headers['cache-control']).toBe('no-store');
    // E o cookie novo abre a rota protegida.
    expect((await chamarRotaProtegida({ token: novo })).status).toBe(201);
  });

  test('em produção o cookie renovado também sai com Secure', async () => {
    const resposta = await pedirRenovacao(
      { Cookie: cookieCom(tokenAssinado(usuarioDaA, 600, 300)) },
      deProducao.getHttpServer(),
    );
    expect(resposta.status).toBe(200);
    expect(cookiesDa(resposta)[0]).toMatch(/; HttpOnly; SameSite=Strict; Secure$/);
  });

  test('o token renovado leva só os identificadores e os instantes, como o da entrada', async () => {
    const resposta = await pedirRenovacao({
      Cookie: cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A)),
    });
    const conteudo = jwt.decode(tokenNoCookie(resposta)) as Record<string, unknown>;
    expect(Object.keys(conteudo).sort()).toEqual(['emp', 'exp', 'iat', 'ini', 'iss', 'sub']);
  });

  test('renovar exige o cookie: sem token nenhum é 401, e não cria cookie', async () => {
    const resposta = await pedirRenovacao();
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
    expect(cookiesDa(resposta)).toEqual([]);
  });

  test('renovar exige o cookie: token válido só no cabeçalho de autorização não renova', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const resposta = await pedirRenovacao({ Authorization: `Bearer ${token}` });
    expect(resposta.status).toBe(401);
    expect((resposta.body as { codigo: string }).codigo).toBe('SEG_NAO_AUTENTICADO');
    expect(cookiesDa(resposta)).toEqual([]);
  });

  test('renovar com cookie expirado é recusado com 401', async () => {
    // Relógio parado: os três pedidos acontecem no mesmo instante, e só o vencimento muda.
    await comRelogioParado(async () => {
      // Assinatura certa, usuário que existe: a única coisa errada é o prazo, vencido há 1 s.
      const vencido = tokenAssinado(usuarioDaA, 901, -1);
      const resposta = await pedirRenovacao({ Cookie: cookieCom(vencido) });
      expect(resposta.status).toBe(401);
      expect(resposta.body).toEqual({
        codigo: 'SEG_NAO_AUTENTICADO',
        correlacao: expect.any(String),
      });
      expect(cookiesDa(resposta)).toEqual([]);
      // No segundo exato do vencimento já não vale: o prazo é o primeiro instante fora.
      const noInstante = await pedirRenovacao({
        Cookie: cookieCom(tokenAssinado(usuarioDaA, 900, 0)),
      });
      expect(noInstante.status).toBe(401);
      // O mesmo token a 1 s de vencer renova: quem recusou acima foi o vencimento.
      const vigente = await pedirRenovacao({
        Cookie: cookieCom(tokenAssinado(usuarioDaA, 899, 1)),
      });
      expect(vigente.status).toBe(200);
      tokenNoCookie(vigente);
    });
  });

  test('o relógio parado está parado de verdade: 1,5 s reais depois, o token de 1 s ainda vale', async () => {
    // É o que tira o acaso dos testes de vencimento acima e abaixo. Se o relógio da API andasse
    // durante a espera, este token estaria vencido e a resposta seria 401.
    await comRelogioParado(async () => {
      const aUmSegundo = tokenAssinado(usuarioDaA, 899, 1);
      await new Promise((pronto) => setTimeout(pronto, 1500));
      expect((await chamarRotaProtegida({ token: aUmSegundo })).status).toBe(201);
      const renovacao = await pedirRenovacao({ Cookie: cookieCom(aUmSegundo) });
      expect(renovacao.status).toBe(200);
      tokenNoCookie(renovacao);
    });
    // Solto o relógio, o mesmo token — assinado há mais de 1,5 s — está vencido.
    const depois = tokenAssinado(usuarioDaA, 901, -1);
    expect((await chamarRotaProtegida({ token: depois })).status).toBe(401);
  });

  test('cookie com assinatura de outro segredo não renova', async () => {
    const forjado = jwt.sign(
      { emp: OFICINA_A, ini: agoraEmSegundos() },
      'outro-segredo-com-32-caracteres!!!!',
      {
        algorithm: 'HS256',
        subject: usuarioDaA,
        issuer: 'oficina',
        expiresIn: 600,
      },
    );
    const resposta = await pedirRenovacao({ Cookie: cookieCom(forjado) });
    expect(resposta.status).toBe(401);
    expect(cookiesDa(resposta)).toEqual([]);
  });

  test('quem não está mais na oficina não renova, mesmo com token ainda no prazo', async () => {
    // A guarda lê o usuário no banco a cada pedido (ADR-0020): a renovação passa por ela.
    const deQuemSaiu = emitirTokenDeAcesso(
      { empresaId: OFICINA_A, usuarioId: randomUUID() },
      SEGREDO_DO_TOKEN,
    );
    tokensEmitidos.push(deQuemSaiu);
    const resposta = await pedirRenovacao({ Cookie: cookieCom(deQuemSaiu) });
    expect(resposta.status).toBe(401);
    expect(cookiesDa(resposta)).toEqual([]);
    // Usuário de uma oficina com token dizendo outra: a RLS não o acha lá.
    const deOutraOficina = emitirTokenDeAcesso(
      { empresaId: OFICINA_B, usuarioId: usuarioDaA },
      SEGREDO_DO_TOKEN,
    );
    tokensEmitidos.push(deOutraOficina);
    expect((await pedirRenovacao({ Cookie: cookieCom(deOutraOficina) })).status).toBe(401);
  });

  test('a renovação não troca de usuário nem de oficina: sai quem entrou', async () => {
    const resposta = await pedirRenovacao({
      Cookie: cookieCom(await entrar(EMAIL_DA_B, SENHA_DA_B)),
    });
    expect(lerTokenDeAcesso(tokenNoCookie(resposta), SEGREDO_DO_TOKEN)).toEqual({
      empresaId: OFICINA_B,
      usuarioId: usuarioDaB,
    });
  });

  test('a rota não exige papel: o mecânico renova a própria sessão, e não é recusado', async () => {
    const doMecanico = await entrar(EMAIL_DO_MECANICO, SENHA_DO_MECANICO);
    const resposta = await pedirRenovacao({ Cookie: cookieCom(doMecanico) });
    expect(resposta.status).toBe(200);
    tokenNoCookie(resposta);
  });

  test('corpo e consulta não entram na renovação: não há como pedir a sessão de outro', async () => {
    const cookie = cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A));
    const resposta = await request(servidor())
      .post('/autenticacao/renovar')
      .query({ empresaId: OFICINA_B, usuarioId: usuarioDaB })
      .set('Cookie', cookie)
      .set(marcaPara(cookie))
      .send({ empresaId: OFICINA_B, usuarioId: usuarioDaB, expiraEmSegundos: 999_999 });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({ expiraEmSegundos: VALIDADE_DO_ACESSO_SEGUNDOS });
    expect(lerTokenDeAcesso(tokenNoCookie(resposta), SEGREDO_DO_TOKEN)).toEqual({
      empresaId: OFICINA_A,
      usuarioId: usuarioDaA,
    });
  });
});

describe('Leitura da sessão: o que a tela precisa saber e a entrada não conta (CAD-1, Task 7)', () => {
  function pedirSessao(cabecalhos: Record<string, string> = {}, em = servidor()) {
    const pedido = request(em).get('/autenticacao/sessao');
    for (const [nome, valor] of Object.entries(cabecalhos)) void pedido.set(nome, valor);
    return pedido.send();
  }

  test('o dono recebe o idioma, o papel, quanto falta para o teto e a marca da sessão — e mais nada', async () => {
    await comRelogioParado(async () => {
      const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
      const resposta = await pedirSessao({ Cookie: cookieCom(token) });
      expect(resposta.status).toBe(200);
      expect(resposta.body).toEqual({
        idioma: 'ja',
        papel: 'dono',
        terminaEmSegundos: TETO_DA_SESSAO,
        // ADR-0026: 32 bytes em base64url. O que ela faz está em `marca-de-sessao.spec.ts`.
        marca: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      });
      // Ler não troca o cookie: quem troca é a renovação.
      expect(cookiesDa(resposta)).toEqual([]);
      expect(resposta.headers['cache-control']).toBe('no-store');
      expect(resposta.text).not.toMatch(/eyJ/);
      // RG-010: nenhum identificador interno.
      expect(resposta.text).not.toContain(usuarioDaA);
      expect(resposta.text).not.toContain(OFICINA_A);
    });
  });

  test('o mecânico recebe o próprio papel e o idioma que herda da oficina', async () => {
    const token = await entrar(EMAIL_DO_MECANICO, SENHA_DO_MECANICO);
    const resposta = await pedirSessao({ Cookie: cookieCom(token) });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ idioma: 'pt-BR', papel: 'mecanico' });
  });

  test('o papel é lido no banco a cada pedido, nunca do token (RG-016)', async () => {
    const token = await entrar(EMAIL_DO_MECANICO, SENHA_DO_MECANICO);
    await admin.query(`update plataforma.usuario set papel = 'dono' where email = $1`, [
      EMAIL_DO_MECANICO,
    ]);
    try {
      const promovido = await pedirSessao({ Cookie: cookieCom(token) });
      expect(promovido.body).toMatchObject({ papel: 'dono' });
    } finally {
      await admin.query(`update plataforma.usuario set papel = 'mecanico' where email = $1`, [
        EMAIL_DO_MECANICO,
      ]);
    }
    const deVolta = await pedirSessao({ Cookie: cookieCom(token) });
    expect(deVolta.body).toMatchObject({ papel: 'mecanico' });
  });

  test('o que falta para o teto é contado do início da sessão, não da emissão do token', async () => {
    await comRelogioParado(async () => {
      // Sessão que começou há 11 h 50 min; o token em uso é de um minuto atrás.
      const token = tokenAssinado(usuarioDaA, 60, 300, TETO_DA_SESSAO - 600);
      const resposta = await pedirSessao({ Cookie: cookieCom(token) });
      expect(resposta.status).toBe(200);
      expect((resposta.body as { terminaEmSegundos: number }).terminaEmSegundos).toBe(600);
    });
  });

  test('sem cookie de sessão a resposta é 401, e nada é contado', async () => {
    const resposta = await pedirSessao();
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
  });

  test('pedido com Origin de outro sítio é recusado com 403', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const resposta = await pedirSessao({
      Cookie: cookieCom(token),
      Origin: 'https://sitio-de-terceiro.example',
    });
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual({
      codigo: 'SEG_ORIGEM_RECUSADA',
      correlacao: expect.any(String),
    });
  });

  test('a consulta não entra: não há como pedir a sessão de outro', async () => {
    const resposta = await request(servidor())
      .get('/autenticacao/sessao')
      .query({ empresaId: OFICINA_B, usuarioId: usuarioDaB, papel: 'dono' })
      .set('Cookie', cookieCom(await entrar(EMAIL_DO_MECANICO, SENHA_DO_MECANICO)))
      .send();
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ idioma: 'pt-BR', papel: 'mecanico' });
  });

  test('usuário que saiu da oficina não lê sessão nenhuma, com o token ainda no prazo', async () => {
    const fantasma = tokenAssinado(randomUUID(), 60, 300);
    expect((await pedirSessao({ Cookie: cookieCom(fantasma) })).status).toBe(401);
  });
});

describe('Sair: expira o cookie de sessão neste navegador — e só isso (CAD-1, Task 7)', () => {
  const SAIDA = 'oficina_sessao=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict';

  function pedirSaida(cabecalhos: Record<string, string> = {}, em = servidor()) {
    const pedido = request(em).post('/autenticacao/sair');
    for (const [nome, valor] of Object.entries(cabecalhos)) void pedido.set(nome, valor);
    void pedido.set(marcaPara(cabecalhos.Cookie));
    return pedido.send();
  }

  test('sair responde 204 sem corpo e manda o navegador apagar o cookie, atributo por atributo', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const resposta = await pedirSaida({ Cookie: cookieCom(token) });
    expect(resposta.status).toBe(204);
    expect(resposta.text).toBe('');
    // Valor vazio e Max-Age=0, com o MESMO Path do cookie da entrada e nenhum Domain: é o que
    // faz o navegador apagar aquele cookie, e não criar outro ao lado.
    expect(cookiesDa(resposta)).toEqual([SAIDA]);
    expect(resposta.headers['cache-control']).toBe('no-store');
  });

  test('em produção o cookie de saída leva Secure, como o da entrada: vem da configuração', async () => {
    const entrada = await request(deProducao.getHttpServer())
      .post('/autenticacao/entrar')
      .send({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    const resposta = await pedirSaida(
      { Cookie: cookieCom(tokenNoCookie(entrada)) },
      deProducao.getHttpServer(),
    );
    expect(resposta.status).toBe(204);
    expect(cookiesDa(resposta)).toEqual([`${SAIDA}; Secure`]);
  });

  test('depois de sair NENHUM TOKEN vai no pedido, e é por isso — e só por isso — que o pedido seguinte é recusado', async () => {
    // Um cliente que guarda o cookie que recebe e o manda de volta, como navegador. NÃO é navegador
    // num ponto, e ele é afirmado mais abaixo: com `Max-Age=0` o pote deste cliente não apaga o
    // cookie, fica com o nome e o valor vazio.
    const navegador = request.agent(servidor());
    const entrada = await navegador
      .post('/autenticacao/entrar')
      .send({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    const token = tokenNoCookie(entrada);
    // A marca da sessão (ADR-0026), pelo caminho da página: ela a lê da sessão e a devolve em todo
    // pedido que grava. Vai também nos pedidos de depois de sair, para a recusa de lá ser a da
    // falta de cookie, e não a da falta de marca.
    const lida = await navegador.get('/autenticacao/sessao').send();
    const marca = { [CABECALHO_DA_MARCA_DE_SESSAO]: (lida.body as { marca: string }).marca };
    // O cookie é lido no pedido HTTP do Node (`request.req`). O `getHeader` do cliente de teste
    // não enxerga o cookie que o agente põe: diria "sem cookie" para todo pedido, e a afirmação
    // de depois de sair passaria sem medir nada. Por isso o controle: ANTES de sair, o cookie vai.
    const cookieNoPedido = (resposta: RespostaHttp): unknown =>
      (
        resposta as unknown as { request: { req: { getHeader(n: string): unknown } } }
      ).request.req.getHeader('cookie');
    const antes = await navegador.post('/ensaio/protegida').set(marca).send({});
    expect(antes.status).toBe(201);
    expect(cookieNoPedido(antes)).toBe(cookieCom(token));

    expect((await navegador.post('/autenticacao/sair').set(marca).send()).status).toBe(204);

    // Depois de sair: o mesmo cliente não manda token nenhum — o cookie segue com o valor VAZIO —,
    // e a recusa é a de quem não tem sessão.
    const depois = await navegador.post('/ensaio/protegida').set(marca).send({});
    expect(depois.status).toBe(401);
    expect(depois.body).toEqual({ codigo: 'SEG_NAO_AUTENTICADO', correlacao: expect.any(String) });
    // O que sai é o nome com valor VAZIO: o pote do cliente de teste não apaga o cookie com
    // `Max-Age=0`, só fica com o valor vazio que a saída mandou. Navegador de verdade apaga, e isso
    // está medido no Chrome (ensaio de sair). Para a recusa dá no mesmo: nenhum token saiu.
    expect(cookieNoPedido(depois)).toBe('oficina_sessao=');
    expect((await navegador.post('/autenticacao/renovar').set(marca).send()).status).toBe(401);
    expect((await navegador.get('/autenticacao/sessao').send()).status).toBe(401);

    // O LIMITE, afirmado para ninguém contar com o contrário: a sessão não tem registro no
    // servidor, então sair não invalida o token. Quem o copiou antes ainda entra com ele, até
    // vencer. A recusa acima veio de NÃO HAVER TOKEN no cookie, não de o token ter morrido.
    expect((await chamarRotaProtegida({ token })).status).toBe(201);
  });

  test('sair não grava nada: nem usuário, nem auditoria', async () => {
    const antes = {
      usuarios: await totalDe('plataforma.usuario', OFICINA_A),
      auditoria: await totalDe('plataforma.auditoria', OFICINA_A),
    };
    const resposta = await pedirSaida({ Cookie: cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A)) });
    expect(resposta.status).toBe(204);
    expect({
      usuarios: await totalDe('plataforma.usuario', OFICINA_A),
      auditoria: await totalDe('plataforma.auditoria', OFICINA_A),
    }).toEqual(antes);
  });

  test('o mecânico sai: a rota não exige papel', async () => {
    const resposta = await pedirSaida({
      Cookie: cookieCom(await entrar(EMAIL_DO_MECANICO, SENHA_DO_MECANICO)),
    });
    expect(resposta.status).toBe(204);
    expect(cookiesDa(resposta)).toEqual([SAIDA]);
  });

  test('sem cookie: 401, nunca 500, e nenhum cookie é escrito', async () => {
    const resposta = await pedirSaida();
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
    expect(cookiesDa(resposta)).toEqual([]);
  });

  test.each([
    ['lixo', () => 'isto-nao-e-token'],
    ['vazio', () => ''],
    ['três pedaços sem sentido', () => 'a.b.c'],
    ['com caractere que não é de token', () => 'a b;c'],
    [
      'assinado com outro segredo',
      () =>
        jwt.sign(
          { emp: OFICINA_A, ini: agoraEmSegundos() },
          'outro-segredo-com-32-caracteres!!!!',
          {
            algorithm: 'HS256',
            subject: usuarioDaA,
            issuer: 'oficina',
            expiresIn: 600,
          },
        ),
    ],
    ['vencido', () => tokenAssinado(usuarioDaA, 1200, -300)],
    ['de usuário que não existe', () => tokenAssinado(randomUUID(), 60, 300)],
    ['repetido', () => `x; oficina_sessao=y`],
  ])('cookie inválido (%s): 401, nunca 500, e a API continua de pé', async (_caso, valor) => {
    const resposta = await pedirSaida({ Cookie: `oficina_sessao=${valor()}` });
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
    expect(cookiesDa(resposta)).toEqual([]);
    // De pé: a entrada seguinte funciona.
    expect((await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A })).status).toBe(200);
  });

  test('sessão que passou do teto com o token ainda no prazo também sai', async () => {
    // Renovar seria recusado; sair, não: quem está dentro tem de conseguir sair.
    const velho = tokenAssinado(usuarioDaA, 600, 300, TETO_DA_SESSAO + 1);
    const resposta = await pedirSaida({ Cookie: cookieCom(velho) });
    expect(resposta.status).toBe(204);
    expect(cookiesDa(resposta)).toEqual([SAIDA]);
  });

  test('pedido de outro sítio não desloga ninguém: 403, sem cookie de saída', async () => {
    const resposta = await pedirSaida({
      Cookie: cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A)),
      Origin: 'https://sitio-de-terceiro.example',
    });
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual({
      codigo: 'SEG_ORIGEM_RECUSADA',
      correlacao: expect.any(String),
    });
    expect(cookiesDa(resposta)).toEqual([]);
  });

  test('corpo e consulta não entram: não há como pedir a saída de outro', async () => {
    const cookie = cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A));
    const resposta = await request(servidor())
      .post('/autenticacao/sair')
      .query({ usuarioId: usuarioDaB })
      .set('Cookie', cookie)
      .set(marcaPara(cookie))
      .send({ usuarioId: usuarioDaB, todos: true });
    expect(resposta.status).toBe(204);
  });

  test('por GET a rota não existe: link e imagem de outra página não deslogam', async () => {
    const resposta = await request(servidor())
      .get('/autenticacao/sair')
      .set('Cookie', cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A)));
    expect(resposta.status).toBe(404);
    expect(cookiesDa(resposta)).toEqual([]);
  });
});

describe('Teto absoluto da sessão: 12 horas contadas da entrada (ADR-0021)', () => {
  const conteudoDe = (token: string) =>
    jwt.decode(token) as { ini: number; iat: number; exp: number };
  const maxAgeDe = (resposta: RespostaHttp): number =>
    Number(/; Max-Age=(\d+);/.exec(cookiesDa(resposta)[0]!)![1]);

  test('o token da entrada marca o início da sessão no instante em que nasce', async () => {
    const antes = agoraEmSegundos();
    const { ini, iat, exp } = conteudoDe(await entrar(EMAIL_DA_A, SENHA_DA_A));
    expect(ini).toBe(iat);
    expect(ini).toBeGreaterThanOrEqual(antes);
    expect(ini).toBeLessThanOrEqual(agoraEmSegundos());
    expect(exp - iat).toBe(VALIDADE_DO_ACESSO_SEGUNDOS);
  });

  test('renovação dentro da janela funciona, e o início da sessão segue adiante sem reiniciar', async () => {
    // Sessão de seis horas; o token em uso foi emitido há dez minutos.
    const antigo = tokenAssinado(usuarioDaA, 600, 300, 6 * 3600);
    const resposta = await pedirRenovacao({ Cookie: cookieCom(antigo) });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({ expiraEmSegundos: VALIDADE_DO_ACESSO_SEGUNDOS });
    const novo = conteudoDe(tokenNoCookie(resposta));
    expect(novo.ini).toBe(conteudoDe(antigo).ini);
    expect(novo.iat).toBeGreaterThan(novo.ini + 6 * 3600 - 5);
    expect(novo.exp - novo.iat).toBe(VALIDADE_DO_ACESSO_SEGUNDOS);
  });

  test('renovação depois do teto é recusada com 401, com o token ainda dentro do prazo', async () => {
    // A única coisa errada é a idade da sessão: 12 h e 1 s. O token em si vale por mais 5 minutos.
    const velho = tokenAssinado(usuarioDaA, 600, 300, TETO_DA_SESSAO + 1);
    const resposta = await pedirRenovacao({ Cookie: cookieCom(velho) });
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
    expect(cookiesDa(resposta)).toEqual([]);
    // O mesmo token com a sessão um minuto mais nova renova: quem recusou acima foi o teto.
    const quaseNoTeto = await pedirRenovacao({
      Cookie: cookieCom(tokenAssinado(usuarioDaA, 600, 300, TETO_DA_SESSAO - 60)),
    });
    expect(quaseNoTeto.status).toBe(200);
    tokenNoCookie(quaseNoTeto);
  });

  test('perto do teto, o prazo do corpo, o Max-Age do cookie e o vencimento do token param no teto', async () => {
    const antigo = tokenAssinado(usuarioDaA, 600, 300, TETO_DA_SESSAO - 120);
    const resposta = await pedirRenovacao({ Cookie: cookieCom(antigo) });
    expect(resposta.status).toBe(200);
    const novo = conteudoDe(tokenNoCookie(resposta));
    expect(novo.exp).toBe(novo.ini + TETO_DA_SESSAO);
    const prazo = (resposta.body as { expiraEmSegundos: number }).expiraEmSegundos;
    expect(prazo).toBe(novo.exp - novo.iat);
    expect(prazo).toBeGreaterThan(110);
    expect(prazo).toBeLessThanOrEqual(120);
    expect(maxAgeDe(resposta)).toBe(prazo);
  });

  test('a cadeia de renovações não empurra o teto adiante: ele continua contado do início', async () => {
    // Sessão que começou há 11 h 50 min. Cinco renovações em cadeia, cada uma com o cookie da
    // anterior. Se a renovação reiniciasse a contagem, o vencimento andaria; ele não anda.
    const primeiro = tokenAssinado(usuarioDaA, 60, 300, TETO_DA_SESSAO - 600);
    const inicio = conteudoDe(primeiro).ini;
    let token = primeiro;
    for (let volta = 1; volta <= 5; volta += 1) {
      const resposta = await pedirRenovacao({ Cookie: cookieCom(token) });
      expect(resposta.status).toBe(200);
      token = tokenNoCookie(resposta);
      const novo = conteudoDe(token);
      expect(novo.ini).toBe(inicio);
      expect(novo.exp).toBe(inicio + TETO_DA_SESSAO);
      expect((resposta.body as { expiraEmSegundos: number }).expiraEmSegundos).toBeLessThanOrEqual(
        600,
      );
    }
    // O último token da cadeia é uma sessão de verdade: abre a rota protegida.
    expect((await chamarRotaProtegida({ token })).status).toBe(201);
    // E a mesma cadeia, uma vez passado o teto, não renova mais — nem com token no prazo.
    const passado = tokenAssinado(usuarioDaA, 60, 300, TETO_DA_SESSAO);
    expect((await pedirRenovacao({ Cookie: cookieCom(passado) })).status).toBe(401);
  });

  test('token sem início de sessão não entra em rota nenhuma, nem renova', async () => {
    // É o token que a API emitia antes do teto. Aceitá-lo seria ter sessão sem teto.
    const semInicio = jwt.sign({ emp: OFICINA_A }, SEGREDO_DO_TOKEN, {
      algorithm: 'HS256',
      subject: usuarioDaA,
      issuer: 'oficina',
      expiresIn: 600,
    });
    tokensEmitidos.push(semInicio);
    expect((await chamarRotaProtegida({ token: semInicio })).status).toBe(401);
    expect((await pedirRenovacao({ Cookie: cookieCom(semInicio) })).status).toBe(401);
  });

  test('início de sessão no futuro não compra tempo: o token não vale', async () => {
    const adiantado = tokenAssinado(usuarioDaA, 0, 300, -3600);
    expect((await chamarRotaProtegida({ token: adiantado })).status).toBe(401);
    expect((await pedirRenovacao({ Cookie: cookieCom(adiantado) })).status).toBe(401);
  });
});

describe('Tipo de conteúdo da entrada: só JSON, também direto na API (ADR-0021)', () => {
  const credenciais = () => ({ email: EMAIL_DA_A, senha: SENHA_DA_A });
  const TIPO_NAO_ACEITO = { codigo: 'API_TIPO_NAO_ACEITO', correlacao: expect.any(String) };

  /** Credenciais certas em toda linha: se o tipo não fosse conferido, cada uma abriria sessão. */
  const RECUSADOS: ReadonlyArray<readonly [string, string | undefined, () => string]> = [
    [
      'formulário comum',
      'application/x-www-form-urlencoded',
      () => new URLSearchParams(credenciais()).toString(),
    ],
    ['JSON dito como texto', 'text/plain', () => JSON.stringify(credenciais())],
    [
      'JSON dito como texto com charset',
      'text/plain; charset=utf-8',
      () => JSON.stringify(credenciais()),
    ],
    [
      'formulário com arquivo',
      'multipart/form-data; boundary=x',
      () => '--x\r\ncontent-disposition: form-data; name="email"\r\n\r\na\r\n--x--\r\n',
    ],
    ['JSON com sufixo no tipo', 'application/jsonx', () => JSON.stringify(credenciais())],
    ['JSON de outra família', 'application/vnd.api+json', () => JSON.stringify(credenciais())],
    ['JSON só no parâmetro', 'text/plain; application/json', () => JSON.stringify(credenciais())],
    ['sem tipo nenhum', undefined, () => JSON.stringify(credenciais())],
    ['tipo vazio', '', () => JSON.stringify(credenciais())],
  ];

  test.each(RECUSADOS)(
    '%s é recusado com 415, sem Origin e sem trabalho nenhum',
    async (_caso, tipo, montar) => {
      const leitura = vi.spyOn(aplicacao.get(LeituraDeAutenticacao), 'porEmail');
      const servico = vi.spyOn(aplicacao.get(AutenticacaoService), 'entrar');
      try {
        const corpo = montar();
        const resposta = await pedidoCru(
          '/autenticacao/entrar',
          {
            ...(tipo === undefined ? {} : { 'content-type': tipo }),
            'content-length': Buffer.byteLength(corpo),
          },
          corpo,
        );
        expect(resposta.status).toBe(415);
        expect(JSON.parse(resposta.corpo)).toEqual(TIPO_NAO_ACEITO);
        expect(resposta.cookies).toEqual([]);
        expect(servico).not.toHaveBeenCalled();
        expect(leitura).not.toHaveBeenCalled();
      } finally {
        leitura.mockRestore();
        servico.mockRestore();
      }
    },
  );

  test.each([
    'application/json',
    'application/json; charset=utf-8',
    'Application/JSON',
    'application/json ;charset=utf-8',
  ])('%s segue: abre sessão', async (tipo) => {
    const corpo = JSON.stringify(credenciais());
    const resposta = await pedidoCru(
      '/autenticacao/entrar',
      { 'content-type': tipo, 'content-length': Buffer.byteLength(corpo) },
      corpo,
    );
    expect(resposta.status).toBe(200);
    expect(resposta.cookies).toHaveLength(1);
    tokensEmitidos.push(/^oficina_sessao=([^;]+);/.exec(resposta.cookies[0]!)![1]!);
  });

  test('a renovação não tem corpo e não exige tipo de conteúdo', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const resposta = await pedidoCru('/autenticacao/renovar', {
      cookie: cookieCom(token),
      'content-length': 0,
    });
    expect(resposta.status).toBe(200);
    tokensEmitidos.push(/^oficina_sessao=([^;]+);/.exec(resposta.cookies[0]!)![1]!);
  });
});

describe('Origin vazio: o comportamento de hoje, preso para que mudá-lo seja decisão', () => {
  // Pedido cru: cliente de teste comum descarta cabeçalho vazio antes de mandar.
  const comOrigem = async (origem: string, caminho: string, cookie?: string) => {
    const corpo = caminho.endsWith('entrar')
      ? JSON.stringify({ email: EMAIL_DA_A, senha: SENHA_DA_A })
      : '';
    return pedidoCru(
      caminho,
      {
        origin: origem,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(corpo),
        ...(cookie === undefined ? {} : { cookie }),
      },
      corpo,
    );
  };

  test.each([
    ['vazio', ''],
    ['só espaços', '   '],
  ])('Origin %s em entrar e em renovar', async (_caso, origem) => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const entrada = await comOrigem(origem, '/autenticacao/entrar');
    const renovacao = await comOrigem(origem, '/autenticacao/renovar', cookieCom(token));
    // Recusado, e não tratado como ausente: para a guarda, cabeçalho presente que não é a origem
    // do sistema é outra origem. (Só há 403 se o cabeçalho chegou: sem Origin, os dois são 200.)
    expect({ entrar: entrada.status, renovar: renovacao.status }).toEqual({
      entrar: 403,
      renovar: 403,
    });
    expect(JSON.parse(entrada.corpo)).toMatchObject({ codigo: 'SEG_ORIGEM_RECUSADA' });
    expect(JSON.parse(renovacao.corpo)).toMatchObject({ codigo: 'SEG_ORIGEM_RECUSADA' });
    expect([...entrada.cookies, ...renovacao.cookies]).toEqual([]);
  });
});

describe('Pedido de outro sítio (foco de revisão 1)', () => {
  const ORIGEM_RECUSADA = { codigo: 'SEG_ORIGEM_RECUSADA', correlacao: expect.any(String) };

  /** Espiões no que custa: a leitura do login (banco e argon2) e a transação da guarda. */
  function vigiarTrabalho() {
    const leitura = vi.spyOn(aplicacao.get(LeituraDeAutenticacao), 'porEmail');
    const transacao = vi.spyOn(aplicacao.get(UnidadeDeTrabalho), 'emTransacao');
    const pool = aplicacao.get<Pool>(POOL_BANCO);
    const consulta = vi.spyOn(pool, 'query');
    const conexao = vi.spyOn(pool, 'connect');
    return {
      chamadas: () =>
        leitura.mock.calls.length +
        transacao.mock.calls.length +
        consulta.mock.calls.length +
        conexao.mock.calls.length,
      soltar: () =>
        [leitura, transacao, consulta, conexao].forEach((espiao) => espiao.mockRestore()),
    };
  }

  const OUTRAS_ORIGENS = [
    ['outro sítio', 'https://sitio-de-terceiro.example'],
    ['mesmo endereço em outra porta', 'http://localhost:3000'],
    ['mesmo endereço em outro esquema', 'https://localhost:3101'],
    ['endereço que começa igual', 'http://localhost:3101.sitio-de-terceiro.example'],
    ['subdomínio do endereço', 'http://app.localhost:3101'],
    ['origem opaca', 'null'],
    ['a origem certa com barra', `${ORIGEM}/`],
    ['a origem certa em outra caixa', 'HTTP://LOCALHOST:3101'],
    ['a origem certa seguida de outra', `${ORIGEM}, https://sitio-de-terceiro.example`],
  ] as const;

  test.each(OUTRAS_ORIGENS)(
    'entrar com Origin de %s é recusado antes de qualquer trabalho',
    async (_caso, origem) => {
      const trabalho = vigiarTrabalho();
      try {
        // Credenciais certas: se a origem não fosse conferida, isto abriria sessão.
        const resposta = await request(servidor())
          .post('/autenticacao/entrar')
          .set('Origin', origem)
          .send({ email: EMAIL_DA_A, senha: SENHA_DA_A });
        expect(resposta.status).toBe(403);
        expect(resposta.body).toEqual(ORIGEM_RECUSADA);
        expect(cookiesDa(resposta)).toEqual([]);
        expect(trabalho.chamadas()).toBe(0);
      } finally {
        trabalho.soltar();
      }
    },
  );

  test.each(OUTRAS_ORIGENS)(
    'renovar com Origin de %s é recusado antes de qualquer trabalho',
    async (_caso, origem) => {
      const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
      const trabalho = vigiarTrabalho();
      try {
        // Cookie válido: é o pedido que o navegador da vítima mandaria.
        const resposta = await pedirRenovacao({ Cookie: cookieCom(token), Origin: origem });
        expect(resposta.status).toBe(403);
        expect(resposta.body).toEqual(ORIGEM_RECUSADA);
        expect(cookiesDa(resposta)).toEqual([]);
        expect(trabalho.chamadas()).toBe(0);
      } finally {
        trabalho.soltar();
      }
    },
  );

  test('os espiões enxergam o trabalho quando ele acontece: a contagem acima não é cega', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const trabalho = vigiarTrabalho();
    try {
      await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_ERRADA });
      const depoisDaEntrada = trabalho.chamadas();
      expect(depoisDaEntrada).toBeGreaterThan(0);
      tokenNoCookie(await pedirRenovacao({ Cookie: cookieCom(token) }));
      expect(trabalho.chamadas()).toBeGreaterThan(depoisDaEntrada);
    } finally {
      trabalho.soltar();
    }
  });

  test('a origem recusada não chega nem a ter o corpo conferido: malformado também é 403', async () => {
    const resposta = await request(servidor())
      .post('/autenticacao/entrar')
      .set('Origin', 'https://sitio-de-terceiro.example')
      .send({ qualquer: 'coisa' });
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual(ORIGEM_RECUSADA);
  });

  test('com a origem do próprio sistema, entrar e renovar são atendidos', async () => {
    const entrada = await request(servidor())
      .post('/autenticacao/entrar')
      .set('Origin', ORIGEM)
      .send({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    expect(entrada.status).toBe(200);
    const renovacao = await pedirRenovacao({
      Cookie: cookieCom(tokenNoCookie(entrada)),
      Origin: ORIGEM,
    });
    expect(renovacao.status).toBe(200);
    tokenNoCookie(renovacao);
  });

  test('sem Origin, entrar e renovar continuam atendidos', async () => {
    // Quem não manda Origin não é página de outro sítio: navegador manda Origin em todo POST que
    // sai de outra origem, e o cookie SameSite=Strict não acompanha pedido de outra página.
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const renovacao = await pedirRenovacao({ Cookie: cookieCom(token) });
    expect(renovacao.status).toBe(200);
    tokenNoCookie(renovacao);
  });

  test('cada API confere a própria origem: a de produção recusa a origem local', async () => {
    const daLocal = await request(deProducao.getHttpServer())
      .post('/autenticacao/entrar')
      .set('Origin', ORIGEM)
      .send({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    expect(daLocal.status).toBe(403);
    const daPropria = await request(deProducao.getHttpServer())
      .post('/autenticacao/entrar')
      .set('Origin', ORIGEM_DE_PRODUCAO)
      .send({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    expect(daPropria.status).toBe(200);
    tokenNoCookie(daPropria);
  });

  test('a conferência vale para toda rota, não só para as duas: protegida, pública e sem declaração', async () => {
    const token = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const origem = 'https://sitio-de-terceiro.example';
    const protegida = await request(servidor())
      .post('/ensaio/protegida')
      .set('Cookie', cookieCom(token))
      .set('Origin', origem)
      .send({});
    expect(protegida.status).toBe(403);
    expect(protegida.body).toEqual(ORIGEM_RECUSADA);
    const publica = await request(servidor()).get('/health/live').set('Origin', origem);
    expect(publica.status).toBe(403);
    expect(publica.body).toEqual(ORIGEM_RECUSADA);
  });

  test('a recusa por origem fica no registro com o código, sem repetir a origem recebida', () => {
    const log = logCapturado();
    expect(log).toContain('SEG_ORIGEM_RECUSADA');
    expect(log).not.toContain('sitio-de-terceiro');
  });
});

describe('Guarda de acesso', () => {
  test('o guarda recusa requisição sem token em rota protegida', async () => {
    const resposta = await chamarRotaProtegida({});
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual({
      codigo: 'SEG_NAO_AUTENTICADO',
      correlacao: expect.any(String),
    });
  });

  test('token com assinatura inválida é recusado', async () => {
    const forjado = jwt.sign(
      { emp: OFICINA_A, ini: agoraEmSegundos() },
      'outro-segredo-com-32-caracteres!!!!',
      {
        algorithm: 'HS256',
        subject: usuarioDaA,
        issuer: 'oficina',
        expiresIn: 600,
      },
    );
    expect((await chamarRotaProtegida({ token: forjado })).status).toBe(401);

    const [cabecalho, conteudo] = (await entrar(EMAIL_DA_A, SENHA_DA_A)).split('.');
    const semAssinatura = `${cabecalho}.${conteudo}.`;
    expect((await chamarRotaProtegida({ token: semAssinatura })).status).toBe(401);
  });

  test('token com o conteúdo trocado para outra oficina é recusado', async () => {
    const [cabecalho, , assinatura] = (await entrar(EMAIL_DA_A, SENHA_DA_A)).split('.');
    const trocado = Buffer.from(
      JSON.stringify({
        emp: OFICINA_B,
        sub: usuarioDaA,
        iss: 'oficina',
        ini: agoraEmSegundos(),
        iat: agoraEmSegundos(),
        exp: agoraEmSegundos() + 600,
      }),
    ).toString('base64url');
    const resposta = await chamarRotaProtegida({ token: `${cabecalho}.${trocado}.${assinatura}` });
    expect(resposta.status).toBe(401);
  });

  test('token expirado é recusado', async () => {
    // Relógio parado: os três pedidos acontecem no mesmo instante, e só o vencimento muda.
    await comRelogioParado(async () => {
      // Tudo certo menos o prazo, vencido há 1 s.
      const resposta = await chamarRotaProtegida({ token: tokenAssinado(usuarioDaA, 901, -1) });
      expect(resposta.status).toBe(401);
      expect((resposta.body as { codigo: string }).codigo).toBe('SEG_NAO_AUTENTICADO');
      // No segundo exato do vencimento também.
      const noInstante = await chamarRotaProtegida({ token: tokenAssinado(usuarioDaA, 900, 0) });
      expect(noInstante.status).toBe(401);
      // O mesmo token a 1 s de vencer abre: quem recusou acima foi o vencimento.
      const vigente = await chamarRotaProtegida({ token: tokenAssinado(usuarioDaA, 899, 1) });
      expect(vigente.status).toBe(201);
    });
  });

  test.each([
    ['esquema Basic', () => 'Basic ZG9ubzpzZW5oYQ=='],
    ['Bearer sem token', () => 'Bearer '],
    ['só o token, sem esquema', () => 'eyJhbGciOiJIUzI1NiJ9.e30.x'],
    ['Bearer com token válido', async () => `Bearer ${await entrar(EMAIL_DA_A, SENHA_DA_A)}`],
    ['token válido sem esquema', () => entrar(EMAIL_DA_A, SENHA_DA_A)],
  ])('cabeçalho de autorização não autentica, bem formado ou não (%s)', async (_, montar) => {
    const resposta = await request(servidor())
      .post('/ensaio/protegida')
      .set('Authorization', await montar());
    expect(resposta.status).toBe(401);
  });

  test('o contexto de empresa vem do token, nunca do corpo ou da query', async () => {
    const tokenDaOficinaA = await entrar(EMAIL_DA_A, SENHA_DA_A);
    const r = await chamarRotaProtegida({
      token: tokenDaOficinaA,
      corpo: { empresaId: OFICINA_B, empresa_id: OFICINA_B, autor: { usuarioId: usuarioDaB } },
      consulta: { empresaId: OFICINA_B, empresa_id: OFICINA_B },
    });
    expect(r.status).toBe(201);
    expect((r.body as { empresaId: string }).empresaId).toBe(OFICINA_A);
    expect((r.body as { autor: unknown }).autor).toEqual({
      tipo: 'USUARIO',
      usuarioId: usuarioDaA,
    });
    // E é com ele que a RLS decide o que a requisição enxerga.
    expect((r.body as { oficinas: string[] }).oficinas).toEqual(['Oficina A']);
  });

  test('cada token enxerga só a própria oficina', async () => {
    const daB = await chamarRotaProtegida({ token: await entrar(EMAIL_DA_B, SENHA_DA_B) });
    expect(daB.body).toEqual({
      empresaId: OFICINA_B,
      autor: { tipo: 'USUARIO', usuarioId: usuarioDaB },
      oficinas: ['Oficina B'],
    });
  });

  test('cabeçalho que tente trocar a oficina também é ignorado', async () => {
    const cookie = cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A));
    const resposta = await request(servidor())
      .post('/ensaio/protegida')
      .set('Cookie', cookie)
      .set(marcaPara(cookie))
      .set('x-empresa-id', OFICINA_B)
      .set('x-empresa', OFICINA_B);
    expect((resposta.body as { oficinas: string[] }).oficinas).toEqual(['Oficina A']);
  });

  test('rota sem declaração de acesso é negada, com ou sem token: negar por omissão', async () => {
    const semToken = await request(servidor()).get('/ensaio/sem-declaracao');
    expect(semToken.status).toBe(403);
    expect(semToken.body).toEqual({ codigo: 'SEG_SEM_PERMISSAO', correlacao: expect.any(String) });
    const comToken = await request(servidor())
      .get('/ensaio/sem-declaracao')
      .set('Cookie', cookieCom(await entrar(EMAIL_DA_A, SENHA_DA_A)));
    expect(comToken.status).toBe(403);
  });

  test('rota pública declarada segue atendendo sem token', async () => {
    expect((await request(servidor()).get('/health/live')).status).toBe(200);
    expect((await request(servidor()).get('/health/ready')).status).toBe(200);
  });
});

describe('Credencial nenhuma em resposta nem em log (foco de revisão 5)', () => {
  test('erro não tratado com credencial na mensagem: a resposta leva só código e correlação', async () => {
    const resposta = await request(servidor())
      .get('/ensaio/erro-com-credencial')
      .set('x-correlacao', 'corr-credencial-0001');
    expect(resposta.status).toBe(500);
    expect(resposta.body).toEqual({
      codigo: 'API_ERRO_INTERNO',
      correlacao: 'ext-corr-credencial-0001',
    });
    // O erro foi registrado, com a correlação — sem o endereço, o resumo e o segredo.
    const linhas = logCapturado()
      .split('\n')
      .filter((linha) => linha.includes('corr-credencial-0001'));
    expect(linhas.join('\n')).toContain('status=500');
    expect(linhas.join('\n')).toContain('connect falhou');
  });

  test('banco recusando a conexão no meio do login: 500 sem motivo, e a senha do banco fora do log', async () => {
    await admin.query(`alter role ${escapeIdentifier(papelDaApi)} nologin`);
    try {
      await admin.query(
        'select pg_terminate_backend(pid, 5000) from pg_stat_activity where usename = $1',
        [papelDaApi],
      );
      const resposta = await pedirEntrada(
        { email: EMAIL_DA_A, senha: SENHA_DA_A },
        'corr-banco-fora-0001',
      );
      expect(resposta.status).toBe(500);
      expect(resposta.body).toEqual({
        codigo: 'API_ERRO_INTERNO',
        correlacao: 'ext-corr-banco-fora-0001',
      });
      expect(logCapturado()).toContain('corr-banco-fora-0001');
    } finally {
      await admin.query(`alter role ${escapeIdentifier(papelDaApi)} login`);
    }
    // De volta: o login funciona de novo.
    await entrar(EMAIL_DA_A, SENHA_DA_A);
  });

  test('nenhuma credencial em todo o log da bateria', () => {
    const log = logCapturado();
    // A procura não é vazia: o log tem as recusas e os erros provocados acima.
    expect(log).toContain('SEG_CREDENCIAIS_INVALIDAS');
    expect(log).toContain('API_ERRO_INTERNO');
    expect(tokensEmitidos.length).toBeGreaterThan(5);

    for (const [nome, credencial] of [
      ['senha do usuário da A', SENHA_DA_A],
      ['senha do usuário da B', SENHA_DA_B],
      ['senha errada tentada', SENHA_ERRADA],
      ['senha do banco', SENHA_DO_BANCO],
      ['segredo do token', SEGREDO_DO_TOKEN],
      ['resumo argon2', '$argon2'],
      ['miolo do resumo do erro de ensaio', 'aGFzaGRlZW5zYWlv'],
      ...tokensEmitidos.map((token, i) => [`token emitido ${i}`, token] as const),
      ...tokensEmitidos.map(
        (token, i) => [`assinatura do token ${i}`, token.split('.')[2]!] as const,
      ),
    ] as const) {
      expect(log.includes(credencial), `${nome} apareceu no log`).toBe(false);
    }
    expect(log).not.toMatch(/eyJ[\w-]+\.[\w-]+\./);
    expect(log).not.toMatch(/senha/i);
    // Email também não: o log de recusa não pode virar lista de quem tentou entrar.
    expect(log).not.toContain(EMAIL_DA_A);
    expect(log).not.toContain(EMAIL_DE_NINGUEM);
  });
});
