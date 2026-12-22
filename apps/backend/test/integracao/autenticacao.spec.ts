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
import { Controller, Get, INestApplication, Inject, Module, Post } from '@nestjs/common';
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
import { CadastroDeUsuario } from '../../src/seguranca/cadastro-de-usuario';
import { Autenticada, Contexto, Publica } from '../../src/seguranca/declaracoes';
import { gerarResumoDaSenha, senhaConfere } from '../../src/seguranca/senha';
import { lerTokenDeAcesso, VALIDADE_DO_ACESSO_SEGUNDOS } from '../../src/seguranca/token';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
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

function pedirEntrada(corpo: unknown, correlacao?: string) {
  const pedido = request(servidor()).post('/autenticacao/entrar');
  if (correlacao !== undefined) void pedido.set('x-correlacao', correlacao);
  return pedido.send(corpo as object);
}

async function entrar(email: string, senha: string): Promise<string> {
  const resposta = await pedirEntrada({ email, senha });
  expect(resposta.status).toBe(200);
  const token = (resposta.body as { tokenDeAcesso: string }).tokenDeAcesso;
  tokensEmitidos.push(token);
  return token;
}

function chamarRotaProtegida(opcoes: { token?: string; corpo?: object; consulta?: object }) {
  const pedido = request(servidor()).post('/ensaio/protegida');
  if (opcoes.token !== undefined) void pedido.set('Authorization', `Bearer ${opcoes.token}`);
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

  const configuracao = carregarConfiguracao({
    TZ: 'Asia/Tokyo',
    OFICINA_AMBIENTE: 'local',
    OFICINA_PORTA: '3100',
    BANCO_URL: url.toString(),
    SEGREDO_DO_TOKEN,
  });
  @Module({ imports: [AplicacaoModule.com(configuracao), EnsaioModule] })
  class RaizDeEnsaio {}
  aplicacao = await montarAplicacao(
    RaizDeEnsaio,
    configuracao,
    new RegistroMascarado(segredosDa(configuracao)),
  );
  await aplicacao.init();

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
  test('email e senha certos devolvem o token, a validade e o idioma — e mais nada', async () => {
    const resposta = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    expect(resposta.status).toBe(200);
    expect(Object.keys(resposta.body as object).sort()).toEqual([
      'expiraEmSegundos',
      'idioma',
      'tokenDeAcesso',
    ]);
    const corpo = resposta.body as { tokenDeAcesso: string; expiraEmSegundos: number };
    tokensEmitidos.push(corpo.tokenDeAcesso);
    expect(corpo.expiraEmSegundos).toBe(VALIDADE_DO_ACESSO_SEGUNDOS);
    expect(lerTokenDeAcesso(corpo.tokenDeAcesso, SEGREDO_DO_TOKEN)).toEqual({
      empresaId: OFICINA_A,
      usuarioId: usuarioDaA,
    });
  });

  test('a senha nunca volta em claro nem em hash na resposta', async () => {
    const r = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    tokensEmitidos.push((r.body as { tokenDeAcesso: string }).tokenDeAcesso);
    const tudo = JSON.stringify(r.body) + JSON.stringify(r.headers);
    expect(tudo).not.toContain(SENHA_DA_A);
    expect(tudo).not.toMatch(/\$argon2/);
    expect(tudo).not.toContain(SEGREDO_DO_TOKEN);
  });

  test('o token leva só os identificadores: nem email, nem idioma, nem resumo', async () => {
    const conteudo = jwt.decode(await entrar(EMAIL_DA_A, SENHA_DA_A)) as Record<string, unknown>;
    expect(Object.keys(conteudo).sort()).toEqual(['emp', 'exp', 'iat', 'iss', 'sub']);
  });

  test('o idioma é o do usuário ou, sem ele, o padrão da oficina', async () => {
    const daA = await pedirEntrada({ email: EMAIL_DA_A, senha: SENHA_DA_A });
    const daB = await pedirEntrada({ email: EMAIL_DA_B, senha: SENHA_DA_B });
    tokensEmitidos.push(
      (daA.body as { tokenDeAcesso: string }).tokenDeAcesso,
      (daB.body as { tokenDeAcesso: string }).tokenDeAcesso,
    );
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
    const forjado = jwt.sign({ emp: OFICINA_A }, 'outro-segredo-com-32-caracteres!!!!', {
      algorithm: 'HS256',
      subject: usuarioDaA,
      issuer: 'oficina',
      expiresIn: 600,
    });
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
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString('base64url');
    const resposta = await chamarRotaProtegida({ token: `${cabecalho}.${trocado}.${assinatura}` });
    expect(resposta.status).toBe(401);
  });

  test('token expirado é recusado', async () => {
    const vencido = jwt.sign({ emp: OFICINA_A }, SEGREDO_DO_TOKEN, {
      algorithm: 'HS256',
      subject: usuarioDaA,
      issuer: 'oficina',
      expiresIn: -1,
    });
    const resposta = await chamarRotaProtegida({ token: vencido });
    expect(resposta.status).toBe(401);
    expect((resposta.body as { codigo: string }).codigo).toBe('SEG_NAO_AUTENTICADO');
  });

  test.each([
    ['esquema Basic', 'Basic ZG9ubzpzZW5oYQ=='],
    ['Bearer sem token', 'Bearer '],
    ['só o token, sem esquema', 'eyJhbGciOiJIUzI1NiJ9.e30.x'],
  ])('cabeçalho de autorização malformado (%s) é recusado', async (_, cabecalho) => {
    const resposta = await request(servidor())
      .post('/ensaio/protegida')
      .set('Authorization', cabecalho);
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
    const resposta = await request(servidor())
      .post('/ensaio/protegida')
      .set('Authorization', `Bearer ${await entrar(EMAIL_DA_A, SENHA_DA_A)}`)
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
      .set('Authorization', `Bearer ${await entrar(EMAIL_DA_A, SENHA_DA_A)}`);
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
