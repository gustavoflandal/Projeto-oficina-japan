/**
 * A guarda cobrando o papel (ADR-0020), contra PostgreSQL real e pela mesma montagem do processo.
 *
 * É aqui que o papel deixa de ser coluna e passa a recusar pedido. A recusa sustenta duas regras
 * [INVIOLÁVEL]: RN-02-009 (só o dono arquiva cliente) e RN-03-011 (só o dono arquiva veículo).
 *
 * Quatro coisas são afirmadas:
 * 1. Rota que exige dono recusa o mecânico; rota sem exigência de papel aceita os dois.
 * 2. O papel vem do banco a cada pedido, nunca do token: mudar o papel vale no pedido seguinte.
 * 3. A leitura do papel acontece dentro do contexto de oficina, como texto, e falha — não devolve
 *    vazio — quando o contexto falta (RG-001 e proibição 13 do DOC-00 §7, as duas [INVIOLÁVEL]).
 * 4. Foco de revisão 3: nenhuma rota registrada fica sem declaração, e toda rota de arquivar ou
 *    desarquivar exige dono.
 *
 * A API conecta com um papel descartável comum, sem superusuário e sem BYPASSRLS, como em
 * produção. O superusuário do teste (`admin`) só semeia e confere por fora da RLS.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import {
  Controller,
  Delete,
  Get,
  INestApplication,
  Module,
  Patch,
  Post,
  Put,
  RequestMethod,
  SetMetadata,
} from '@nestjs/common';
import { DiscoveryService, MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Client, escapeIdentifier, escapeLiteral, Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { AplicacaoModule } from '../../src/aplicacao.module';
import { montarAplicacao } from '../../src/aplicacao';
import {
  ContextoDeEmpresa,
  Transacao,
  UnidadeDeTrabalho,
} from '../../src/banco/unidade-de-trabalho';
import { carregarConfiguracao, Configuracao } from '../../src/config/configuracao';
import { POOL_BANCO } from '../../src/infra/infra.module';
import { CadastroDeUsuario } from '../../src/seguranca/cadastro-de-usuario';
import {
  Autenticada,
  DeclaracaoDeAcesso,
  declaracaoDeAcesso,
  META_ACESSO,
  Papel,
  Publica,
} from '../../src/seguranca/declaracoes';
import { emitirTokenDeAcesso } from '../../src/seguranca/token';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { cabecalhoDaMarca } from './apoio/marca-de-sessao';
import { derrubarPapeisDescartaveis, nomeDePapelDescartavel } from './apoio/papeis-de-teste';
import { HASH_DE_TESTE, semearOficina } from './apoio/semeadura';

const NOME_DO_BANCO = 'oficina_teste_guarda_de_acesso';
const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';

/** Sorteados a cada execução: nenhuma credencial fixa no repositório (RG-015). */
const SEGREDO_DO_TOKEN = randomBytes(32).toString('hex');
const SENHA_DO_BANCO = randomBytes(24).toString('hex');
const SENHA = `ensaio-${randomBytes(12).toString('hex')}`;

/** Quantas vezes o corpo de cada rota de ensaio rodou: recusa de verdade não chega nele. */
const atendidas = { soDoDono: 0, deTodos: 0, doMecanico: 0 };

/** Quantas vezes rodou o corpo de uma rota cuja declaração não vale: tem de ficar em zero. */
let indevidas = 0;

/**
 * Decorador que embrulha o método, como fazem os de cache, de medição e de transação: devolve uma
 * função NOVA. O metadado que um decorador de baixo gravou fica na função antiga.
 */
const Embrulhado = (): MethodDecorator => (_alvo, _nome, descritor) => {
  const original = descritor.value as unknown as (...argumentos: unknown[]) => unknown;
  const embrulho = function (this: unknown, ...argumentos: unknown[]): unknown {
    return original.apply(this, argumentos);
  };
  (descritor as PropertyDescriptor).value = embrulho;
  return descritor;
};

/**
 * Rotas com cara de protegida e declaração que não vale (RG-016). Nenhuma pode atender.
 * `@Publica` sobre `@Embrulhado` sobre `@Autenticada` não está aqui porque nem carrega: é teste
 * de unidade, em declaracoes.spec.ts.
 */
@Controller('ensaio/forjada')
class ControladorForjado {
  // Metadado cru, com a mesma chave, por cima da declaração de verdade.
  @Post('publica-sobre-dono')
  @SetMetadata(META_ACESSO, { tipo: 'PUBLICA', motivo: 'forjada' })
  @Autenticada('dono')
  publicaSobreDono() {
    indevidas += 1;
    return { atendida: true };
  }

  // Metadado cru sozinho: tem a forma de uma declaração e não nasceu em @Publica.
  @Post('so-publica')
  @SetMetadata(META_ACESSO, { tipo: 'PUBLICA', motivo: 'forjada' })
  soPublica() {
    indevidas += 1;
    return { atendida: true };
  }

  // Rebaixa a exigência de dono para "qualquer usuário".
  @Post('autenticada-sobre-dono')
  @SetMetadata(META_ACESSO, { tipo: 'AUTENTICADA' })
  @Autenticada('dono')
  autenticadaSobreDono() {
    indevidas += 1;
    return { atendida: true };
  }

  // A declaração ficou na função antiga: a rota que o Nest atende não tem nenhuma.
  @Post('embrulhada')
  @Embrulhado()
  @Autenticada()
  embrulhada() {
    indevidas += 1;
    return { atendida: true };
  }
}

/**
 * Rotas de ensaio, só deste teste, presas à mesma montagem do processo: a guarda global e o
 * filtro de erro são os de produção.
 */
@Controller('ensaio')
class ControladorDeEnsaio {
  @Post('so-do-dono')
  @Autenticada('dono')
  soDoDono() {
    atendidas.soDoDono += 1;
    return { atendida: true };
  }

  @Post('de-todos')
  @Autenticada()
  deTodos() {
    atendidas.deTodos += 1;
    return { atendida: true };
  }

  @Post('do-mecanico')
  @Autenticada('mecanico')
  doMecanico() {
    atendidas.doMecanico += 1;
    return { atendida: true };
  }

  /** Sem declaração de propósito: a guarda nega por omissão. */
  @Post('sem-declaracao')
  semDeclaracao() {
    return { atendida: true };
  }
}

@Module({ controllers: [ControladorDeEnsaio, ControladorForjado] })
class EnsaioModule {}

let banco: BancoMigrado;
let admin: Pool;
let aplicacao: INestApplication;
let configuracao: Configuracao;
let papelDaApi: string;
let unidade: UnidadeDeTrabalho;
/** As linhas do registro de execução da aplicação de ensaio. */
const registroDeExecucao: string[] = [];
/** O dono e o mecânico da oficina A, que os cenários usam sem alterar. */
let dono: string;
let mecanico: string;

const contextoDa = (empresaId: string): ContextoDeEmpresa => ({
  empresaId,
  autor: { tipo: 'SISTEMA', nome: 'teste-da-guarda' },
  origem: 'TAREFA',
});

const emailNovo = (): string => `u-${randomUUID()}@oficina.jp`;

/** Usuário novo pelo caminho real. Na oficina A e na B já há dono, então o papel pedido vale. */
async function usuarioNovo(papel: Papel, empresaId = OFICINA_A): Promise<string> {
  const cadastro = aplicacao.get(CadastroDeUsuario);
  return (await cadastro.criar(contextoDa(empresaId), { email: emailNovo(), senha: SENHA, papel }))
    .usuarioId;
}

const tokenDe = (usuarioId: string, empresaId = OFICINA_A): string =>
  emitirTokenDeAcesso({ empresaId, usuarioId }, SEGREDO_DO_TOKEN);

type Rota = 'so-do-dono' | 'de-todos' | 'do-mecanico' | 'sem-declaracao';

function chamar(rota: Rota, token?: string) {
  const pedido = request(aplicacao.getHttpServer()).post(`/ensaio/${rota}`);
  if (token !== undefined) {
    // As rotas de ensaio são POST: desde o ADR-0026 o pedido que grava leva a marca da sessão do
    // próprio token. Sem ela a guarda recusaria antes de ler o papel, e nada aqui seria medido.
    void pedido
      .set('Cookie', `oficina_sessao=${token}`)
      .set(cabecalhoDaMarca(token, SEGREDO_DO_TOKEN));
  }
  return pedido.send({});
}

const SEM_PERMISSAO = { codigo: 'SEG_SEM_PERMISSAO', correlacao: expect.any(String) };
const NAO_AUTENTICADO = { codigo: 'SEG_NAO_AUTENTICADO', correlacao: expect.any(String) };
const ERRO_INTERNO = { codigo: 'API_ERRO_INTERNO', correlacao: expect.any(String) };

/** Conexão nova com o papel da API, por fora do pool da aplicação. */
async function conexaoDaApi(): Promise<Client> {
  const cliente = new Client({ connectionString: configuracao.bancoUrl });
  await cliente.connect();
  return cliente;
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
  @Module({ imports: [AplicacaoModule.com(configuracao), EnsaioModule] })
  class RaizDeEnsaio {}
  // O registro não vai para a saída — várias recusas e falhas daqui são provocadas —, mas fica
  // guardado: é nele, e só nele, que aparece o requisito de cada recusa.
  const guardar = (mensagem: unknown): void => void registroDeExecucao.push(String(mensagem));
  aplicacao = await montarAplicacao(RaizDeEnsaio, configuracao, {
    log: guardar,
    warn: guardar,
    error: guardar,
  });
  await aplicacao.init();
  unidade = aplicacao.get(UnidadeDeTrabalho);

  dono = await usuarioNovo('dono');
  mecanico = await usuarioNovo('mecanico');
  await usuarioNovo('dono', OFICINA_B);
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

beforeEach(() => {
  atendidas.soDoDono = 0;
  atendidas.deTodos = 0;
  atendidas.doMecanico = 0;
  indevidas = 0;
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

  test('os dois usuários do ensaio estão gravados com o papel esperado', async () => {
    const { rows } = await admin.query(
      'select id, papel from plataforma.usuario where id = any($1) order by papel',
      [[dono, mecanico]],
    );
    expect(rows).toEqual([
      { id: dono, papel: 'dono' },
      { id: mecanico, papel: 'mecanico' },
    ]);
  });
});

describe('Papel exigido pela rota (ADR-0020)', () => {
  test('mecânico recusado em rota de dono', async () => {
    const resposta = await chamar('so-do-dono', tokenDe(mecanico));
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual(SEM_PERMISSAO);
    expect(atendidas.soDoDono).toBe(0);
  });

  test('dono aceito na mesma rota', async () => {
    const resposta = await chamar('so-do-dono', tokenDe(dono));
    expect(resposta.status).toBe(201);
    expect(resposta.body).toEqual({ atendida: true });
    expect(atendidas.soDoDono).toBe(1);
  });

  test('rota sem exigência de papel aceita os dois', async () => {
    expect((await chamar('de-todos', tokenDe(mecanico))).status).toBe(201);
    expect((await chamar('de-todos', tokenDe(dono))).status).toBe(201);
    expect(atendidas.deTodos).toBe(2);
  });

  /**
   * O papel declarado é o MÍNIMO. ADR-0020: "o dono faz tudo" — rota que exige mecânico não pode
   * recusar o dono.
   */
  test('papel exigido é papel mínimo: rota de mecânico aceita o mecânico e o dono', async () => {
    expect((await chamar('do-mecanico', tokenDe(mecanico))).status).toBe(201);
    expect((await chamar('do-mecanico', tokenDe(dono))).status).toBe(201);
    expect(atendidas.doMecanico).toBe(2);
    // E o mínimo não vale ao contrário: mecânico segue fora da rota de dono.
    const recusa = await chamar('so-do-dono', tokenDe(mecanico));
    expect(recusa.status).toBe(403);
    expect(recusa.body).toEqual(SEM_PERMISSAO);
    expect(atendidas.soDoDono).toBe(0);
  });

  test('rota de mecânico ainda exige token e usuário que existe', async () => {
    expect((await chamar('do-mecanico')).body).toEqual(NAO_AUTENTICADO);
    expect((await chamar('do-mecanico', tokenDe(randomUUID()))).body).toEqual(NAO_AUTENTICADO);
    expect(atendidas.doMecanico).toBe(0);
  });

  test('sem token, a rota de dono responde não autenticado, e não sem permissão', async () => {
    const resposta = await chamar('so-do-dono');
    expect(resposta.status).toBe(401);
    expect(resposta.body).toEqual(NAO_AUTENTICADO);
    expect(atendidas.soDoDono).toBe(0);
  });

  test('a recusa não diz qual papel a rota exige nem qual o usuário tem', async () => {
    const resposta = await chamar('so-do-dono', tokenDe(mecanico));
    expect(Object.keys(resposta.body as object).sort()).toEqual(['codigo', 'correlacao']);
    expect(JSON.stringify(resposta.body)).not.toMatch(/dono|mecanico/);
  });
});

/**
 * RG-016 [INVIOLÁVEL] é a regra da declaração de acesso e do papel. O requisito não vai para o
 * cliente (RG-010); vai para o registro de execução e, quando houver, para a auditoria, que é só
 * de inclusão — ID errado gravado não se corrige. RG-001 é isolamento entre oficinas, outra regra.
 */
describe('As recusas da guarda citam a RG-016', () => {
  /** O requisito só aparece no registro de execução: é lá que o teste o lê, pela correlação. */
  async function requisitoDaRecusa(
    pedido: () => ReturnType<typeof chamar>,
    situacao: number,
  ): Promise<string | undefined> {
    const correlacao = `ensaio-${randomUUID()}`;
    const resposta = await pedido().set('x-correlacao', correlacao);
    expect(resposta.status).toBe(situacao);
    // Correlação vinda de fora ganha o prefixo ext-; a busca abaixo é pelo trecho sorteado.
    expect((resposta.body as { correlacao: string }).correlacao).toContain(correlacao);
    const linhas = registroDeExecucao.filter((linha) => linha.includes(correlacao));
    expect(linhas).toHaveLength(1);
    return /requisito=(\S+)/.exec(linhas[0]!)?.[1];
  }

  test.each<[string, number, () => ReturnType<typeof chamar>]>([
    ['rota sem declaração', 403, () => chamar('sem-declaracao', tokenDe(dono))],
    ['sem token', 401, () => chamar('so-do-dono')],
    ['token inválido', 401, () => chamar('de-todos', 'nao-e-token')],
    ['usuário que não existe', 401, () => chamar('de-todos', tokenDe(randomUUID()))],
    ['mecânico em rota de dono', 403, () => chamar('so-do-dono', tokenDe(mecanico))],
  ])('%s', async (_, situacao, pedido) => {
    expect(await requisitoDaRecusa(pedido, situacao)).toBe('RG-016');
  });
});

/**
 * RG-016 [INVIOLÁVEL]: rota que parece declarada e não está. A guarda só aceita declaração que
 * nasceu em @Autenticada ou @Publica; metadado com a mesma chave e a mesma forma, posto por outro
 * caminho, é rota sem declaração — negada, com ou sem token, de qualquer papel.
 */
describe('Declaração que não nasceu em @Autenticada ou @Publica não vale', () => {
  const FORJADAS = ['publica-sobre-dono', 'so-publica', 'autenticada-sobre-dono', 'embrulhada'];

  test.each(FORJADAS)('%s: negada sem token, e o corpo da rota não roda', async (rota) => {
    const resposta = await request(aplicacao.getHttpServer()).post(`/ensaio/forjada/${rota}`);
    expect(resposta.status).toBe(403);
    expect(resposta.body).toEqual(SEM_PERMISSAO);
    expect(indevidas).toBe(0);
  });

  test.each(FORJADAS)('%s: negada também para o dono e para o mecânico', async (rota) => {
    for (const usuario of [dono, mecanico]) {
      const resposta = await request(aplicacao.getHttpServer())
        .post(`/ensaio/forjada/${rota}`)
        .set('Cookie', `oficina_sessao=${tokenDe(usuario)}`);
      expect(resposta.status).toBe(403);
      expect(resposta.body).toEqual(SEM_PERMISSAO);
    }
    expect(indevidas).toBe(0);
  });

  /**
   * Pela guarda real: declaração pública verdadeira em Function.prototype, de onde toda função
   * herda. Com leitura que sobe a cadeia de protótipos, toda rota sem declaração abriria.
   */
  test('declaração verdadeira em Function.prototype não abre rota sem declaração', async () => {
    class Sonda {
      @Publica('sonda')
      viva(): void {}
    }
    const verdadeira = declaracaoDeAcesso(Sonda.prototype.viva)!;
    Reflect.defineMetadata(META_ACESSO, verdadeira, Function.prototype);
    try {
      for (const rota of ['/ensaio/sem-declaracao', '/ensaio/forjada/embrulhada']) {
        const resposta = await request(aplicacao.getHttpServer()).post(rota);
        expect(resposta.status, rota).toBe(403);
        expect(resposta.body, rota).toEqual(SEM_PERMISSAO);
      }
      // E não rebaixa quem tem a sua: a rota de dono segue de dono.
      expect((await chamar('so-do-dono')).status).toBe(401);
      expect((await chamar('so-do-dono', tokenDe(mecanico))).status).toBe(403);
    } finally {
      Reflect.deleteMetadata(META_ACESSO, Function.prototype);
    }
    expect(indevidas).toBe(0);
    expect(atendidas.soDoDono).toBe(0);
  });

  test('negada antes de qualquer consulta ao banco', async () => {
    const espiao = vi.spyOn(unidade, 'emTransacao');
    for (const rota of FORJADAS) {
      await request(aplicacao.getHttpServer())
        .post(`/ensaio/forjada/${rota}`)
        .set('Cookie', `oficina_sessao=${tokenDe(dono)}`);
    }
    expect(espiao).not.toHaveBeenCalled();
  });
});

describe('O papel vem do banco a cada pedido, nunca do token (ADR-0020)', () => {
  const mudarPapel = (usuarioId: string, papel: Papel) =>
    admin.query('update plataforma.usuario set papel = $1 where id = $2', [papel, usuarioId]);

  test('dono rebaixado perde a rota de dono no pedido seguinte, com o mesmo token', async () => {
    const usuario = await usuarioNovo('dono');
    const token = tokenDe(usuario);
    expect((await chamar('so-do-dono', token)).status).toBe(201);
    await mudarPapel(usuario, 'mecanico');
    const depois = await chamar('so-do-dono', token);
    expect(depois.status).toBe(403);
    expect(depois.body).toEqual(SEM_PERMISSAO);
    expect(atendidas.soDoDono).toBe(1);
    // E segue trabalhando no que é de todos.
    expect((await chamar('de-todos', token)).status).toBe(201);
  });

  test('mecânico promovido ganha a rota de dono no pedido seguinte, com o mesmo token', async () => {
    const usuario = await usuarioNovo('mecanico');
    const token = tokenDe(usuario);
    expect((await chamar('so-do-dono', token)).status).toBe(403);
    await mudarPapel(usuario, 'dono');
    expect((await chamar('so-do-dono', token)).status).toBe(201);
  });

  test('o token não carrega papel: tem só a oficina, o usuário, o emissor, os prazos e o início da sessão', () => {
    const conteudo = JSON.parse(
      Buffer.from(tokenDe(dono).split('.')[1]!, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(Object.keys(conteudo).sort()).toEqual(['emp', 'exp', 'iat', 'ini', 'iss', 'sub']);
  });

  test('papel escrito à mão dentro do token é ignorado: vale o do banco', async () => {
    const jwt = await import('jsonwebtoken');
    const comPapel = jwt.sign(
      // Fora o papel a mais, um token inteiro: sem o início da sessão seria recusado por isso.
      { emp: OFICINA_A, ini: Math.floor(Date.now() / 1000), papel: 'dono', exigePapel: 'dono' },
      SEGREDO_DO_TOKEN,
      {
        algorithm: 'HS256',
        subject: mecanico,
        issuer: 'oficina',
        expiresIn: 600,
      },
    );
    expect((await chamar('so-do-dono', comPapel)).status).toBe(403);
    // 403 e não 401: o token foi aceito como token; o que não valeu foi o papel escrito nele.
    expect((await chamar('de-todos', comPapel)).status).toBe(201);
    expect(atendidas.soDoDono).toBe(0);
  });
});

describe('Usuário que não está no banco é recusado', () => {
  /** Inserido e removido por fora, pelo superusuário do teste: sem auditoria que o referencie. */
  async function usuarioQueSome(papel: Papel): Promise<{ id: string; sumir: () => Promise<void> }> {
    const { rows } = await admin.query<{ id: string }>(
      `insert into plataforma.usuario (empresa_id, email, senha_hash, papel)
       values ($1, $2, $3, $4) returning id`,
      [OFICINA_A, emailNovo(), HASH_DE_TESTE, papel],
    );
    const id = rows[0]!.id;
    return {
      id,
      sumir: async () => {
        await admin.query('delete from plataforma.usuario_login where usuario_id = $1', [id]);
        const apagado = await admin.query('delete from plataforma.usuario where id = $1', [id]);
        expect(apagado.rowCount).toBe(1);
      },
    };
  }

  test('usuário cujo registro sumiu do banco é recusado, com token ainda válido', async () => {
    const usuario = await usuarioQueSome('dono');
    const token = tokenDe(usuario.id);
    expect((await chamar('so-do-dono', token)).status).toBe(201);
    expect((await chamar('de-todos', token)).status).toBe(201);
    await usuario.sumir();
    for (const rota of ['so-do-dono', 'de-todos'] as const) {
      const resposta = await chamar(rota, token);
      expect(resposta.status, rota).toBe(401);
      expect(resposta.body, rota).toEqual(NAO_AUTENTICADO);
    }
    expect(atendidas).toEqual({ soDoDono: 1, deTodos: 1, doMecanico: 0 });
  });

  test('usuário que nunca existiu é recusado, inclusive em rota sem exigência de papel', async () => {
    const token = tokenDe(randomUUID());
    expect((await chamar('so-do-dono', token)).body).toEqual(NAO_AUTENTICADO);
    expect((await chamar('de-todos', token)).body).toEqual(NAO_AUTENTICADO);
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });

  test('dono de uma oficina com token de outra não é achado: a RLS esconde o registro', async () => {
    // Token assinado com o segredo certo, mas com a oficina B para o dono da A. O login nunca
    // emite isso; se um dia emitir, a leitura do papel debaixo da RLS não acha o usuário.
    const cruzado = tokenDe(dono, OFICINA_B);
    for (const rota of ['so-do-dono', 'de-todos'] as const) {
      const resposta = await chamar(rota, cruzado);
      expect(resposta.status, rota).toBe(401);
      expect(resposta.body, rota).toEqual(NAO_AUTENTICADO);
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });
});

describe('A leitura do papel acontece dentro do contexto de oficina', () => {
  /**
   * Proibição 13 do DOC-00 §7 [INVIOLÁVEL]: consulta de dado de oficina vai como texto, sem nome
   * de instrução preparada, e dentro da unidade de trabalho — na mesma conexão, depois do `begin`
   * e do set_config que dão o contexto, e antes do `commit`.
   */
  test('a consulta do papel roda como texto, sem nome, na transação com o contexto do token', async () => {
    const espiaoDoCliente = vi.spyOn(Client.prototype, 'query');
    const espiaoDoPool = vi.spyOn(Pool.prototype, 'query');
    let chamadas: { cliente: unknown; argumentos: unknown[] }[];
    let diretoNoPool: number;
    try {
      expect((await chamar('so-do-dono', tokenDe(dono))).status).toBe(201);
      chamadas = espiaoDoCliente.mock.calls.map((argumentos, i) => ({
        cliente: espiaoDoCliente.mock.contexts[i],
        argumentos,
      }));
      diretoNoPool = espiaoDoPool.mock.calls.length;
    } finally {
      espiaoDoCliente.mockRestore();
      espiaoDoPool.mockRestore();
    }
    // Nada vai direto ao pool, onde não há transação nem contexto.
    expect(diretoNoPool).toBe(0);
    // Nenhuma chamada usa a forma de objeto, que é a única que aceita `name`.
    for (const { argumentos } of chamadas) expect(typeof argumentos[0]).toBe('string');
    const textos = chamadas.map(({ argumentos }) => String(argumentos[0]));
    // Uma transação só, e nada fora dela: a rota de ensaio não consulta o banco.
    expect(textos.filter((texto) => texto === 'begin')).toHaveLength(1);
    const inicio = textos.indexOf('begin');
    const contexto = textos.findIndex((texto) => /set_config\('app\.empresa_id'/.test(texto));
    const leitura = textos.findIndex((texto) => /from plataforma\.usuario/.test(texto));
    const fim = textos.indexOf('commit');
    expect(inicio).toBe(0);
    expect(contexto).toBeGreaterThan(inicio);
    expect(leitura).toBeGreaterThan(contexto);
    expect(fim).toBeGreaterThan(leitura);
    expect(fim).toBe(textos.length - 1);
    // O contexto é o do token, e o usuário procurado também.
    expect(chamadas[contexto]!.argumentos[1]).toEqual([OFICINA_A]);
    expect(chamadas[leitura]!.argumentos[1]).toEqual([dono]);
    // Só uma consulta lê usuário, e ela lê o papel.
    expect(textos.filter((texto) => /plataforma\.usuario/.test(texto))).toHaveLength(1);
    expect(textos[leitura]).toMatch(/papel/);
    // Tudo na mesma conexão: a leitura não sai da transação.
    expect(new Set(chamadas.map(({ cliente }) => cliente)).size).toBe(1);
  });

  test('rota pública não lê papel nem abre transação', async () => {
    const espiao = vi.spyOn(unidade, 'emTransacao');
    expect((await request(aplicacao.getHttpServer()).get('/health/live')).status).toBe(200);
    expect(espiao).not.toHaveBeenCalled();
  });

  test('token inválido é recusado antes de qualquer consulta', async () => {
    const espiao = vi.spyOn(unidade, 'emTransacao');
    expect((await chamar('so-do-dono', 'nao-e-token')).status).toBe(401);
    expect((await chamar('de-todos')).status).toBe(401);
    expect(espiao).not.toHaveBeenCalled();
  });

  /**
   * Desliga o contexto: a unidade de trabalho entrega à guarda uma conexão SEM `begin` e SEM
   * set_config, e deixa a falha da guarda seguir como falha. Se a leitura do papel não dependesse
   * do contexto — função SECURITY DEFINER, tabela sem RLS, consulta que devolve vazio —, estes
   * testes veriam uma resposta que não é erro.
   */
  function desligarOContexto(cliente: Client): { falhas: unknown[] } {
    const falhas: unknown[] = [];
    vi.spyOn(unidade, 'emTransacao').mockImplementation(async (contexto, trabalho) => {
      try {
        return await trabalho(
          cliente as unknown as PoolClient,
          new Transacao(cliente as unknown as PoolClient, contexto),
        );
      } catch (erro) {
        falhas.push(erro);
        throw erro;
      }
    });
    return { falhas };
  }

  const usuarios = (): [string, string][] => [
    ['usuário que existe', dono],
    ['usuário que não existe', randomUUID()],
  ];

  test('conexão que nunca recebeu contexto: a consulta do papel falha e a guarda nega', async () => {
    for (const [caso, usuarioId] of usuarios()) {
      // Conexão nova a cada caso: a primeira falha não pode ser o que derruba a segunda.
      const cliente = await conexaoDaApi();
      try {
        const { falhas } = desligarOContexto(cliente);
        for (const rota of ['so-do-dono', 'de-todos'] as const) {
          const resposta = await chamar(rota, tokenDe(usuarioId));
          expect(resposta.status, `${caso}, ${rota}`).toBe(500);
          expect(resposta.body, `${caso}, ${rota}`).toEqual(ERRO_INTERNO);
        }
        expect(falhas, caso).toHaveLength(2);
        for (const falha of falhas) {
          expect(String((falha as Error).message), caso).toMatch(
            /unrecognized configuration parameter "app\.empresa_id"/,
          );
        }
      } finally {
        vi.restoreAllMocks();
        await cliente.end();
      }
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });

  test('conexão que já serviu a OUTRA oficina e ficou sem contexto: falha, e não herda a oficina anterior', async () => {
    for (const [caso, usuarioId] of usuarios()) {
      const cliente = await conexaoDaApi();
      try {
        // Uma transação inteira da oficina A passa pela conexão e termina.
        await cliente.query('begin');
        await cliente.query(`select set_config('app.empresa_id', $1, true)`, [OFICINA_A]);
        await cliente.query('commit');
        const { falhas } = desligarOContexto(cliente);
        for (const rota of ['so-do-dono', 'de-todos'] as const) {
          const resposta = await chamar(rota, tokenDe(usuarioId));
          expect(resposta.status, `${caso}, ${rota}`).toBe(500);
          expect(resposta.body, `${caso}, ${rota}`).toEqual(ERRO_INTERNO);
        }
        expect(falhas, caso).toHaveLength(2);
      } finally {
        vi.restoreAllMocks();
        await cliente.end();
      }
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });

  /**
   * As duas defesas da própria guarda, com a RLS fora da conta: a conexão é do superusuário do
   * teste, que ignora RLS mesmo com FORCE. Nos dois testes acima quem derruba a consulta pode ser
   * a política; aqui ela não existe, o usuário É achado, e sobra só o que a guarda escreveu.
   *
   * RG-016: consulta sem contexto é FALHA do banco, não recusa. A leitura da variável na consulta
   * tem de ser a forma estrita, sem o segundo argumento (`missing_ok`): com ele o banco devolveria
   * nulo sem erro.
   */
  async function conexaoQueIgnoraRls(): Promise<Client> {
    const url = new URL(process.env.TESTE_BANCO_URL_ADMIN!);
    url.pathname = `/${NOME_DO_BANCO}`;
    const cliente = new Client({ connectionString: url.toString() });
    await cliente.connect();
    const { rows } = await cliente.query<{ ignora: boolean }>(
      `select rolsuper or rolbypassrls as ignora from pg_roles where rolname = current_user`,
    );
    expect(rows).toEqual([{ ignora: true }]);
    return cliente;
  }

  test('sem RLS e sem contexto nenhum: é a consulta que falha, no banco, pela variável ausente', async () => {
    for (const [caso, usuarioId] of usuarios()) {
      const cliente = await conexaoQueIgnoraRls();
      try {
        const { falhas } = desligarOContexto(cliente);
        for (const rota of ['so-do-dono', 'de-todos', 'do-mecanico'] as const) {
          const resposta = await chamar(rota, tokenDe(usuarioId));
          expect(resposta.status, `${caso}, ${rota}`).toBe(500);
          expect(resposta.body, `${caso}, ${rota}`).toEqual(ERRO_INTERNO);
        }
        expect(falhas, caso).toHaveLength(3);
        for (const falha of falhas) {
          // Erro do PostgreSQL, com o código dele — não a conferência da guarda, que viria depois.
          expect(falha, caso).toMatchObject({
            code: '42704',
            message: 'unrecognized configuration parameter "app.empresa_id"',
          });
        }
      } finally {
        vi.restoreAllMocks();
        await cliente.end();
      }
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });

  test('sem RLS, em conexão que já teve contexto: a variável volta vazia sem erro, e quem nega é a conferência da guarda', async () => {
    const cliente = await conexaoQueIgnoraRls();
    try {
      await cliente.query('begin');
      await cliente.query(`select set_config('app.empresa_id', $1, true)`, [OFICINA_A]);
      await cliente.query('commit');
      // A premissa: aqui o banco não acusa nada, e o papel do dono é lido de fato.
      const { rows } = await cliente.query(
        `select current_setting('app.empresa_id') as contexto,
                (select papel from plataforma.usuario where id = $1) as papel`,
        [dono],
      );
      expect(rows).toEqual([{ contexto: '', papel: 'dono' }]);

      const { falhas } = desligarOContexto(cliente);
      for (const rota of ['so-do-dono', 'de-todos', 'do-mecanico'] as const) {
        const resposta = await chamar(rota, tokenDe(dono));
        expect(resposta.status, rota).toBe(500);
        expect(resposta.body, rota).toEqual(ERRO_INTERNO);
      }
      expect(falhas).toHaveLength(3);
      for (const falha of falhas) {
        expect((falha as Error).message).toBe(
          'A leitura do papel rodou fora do contexto de oficina do token',
        );
      }
    } finally {
      vi.restoreAllMocks();
      await cliente.end();
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });

  test('contexto de outra oficina que não a do token: a guarda acusa em vez de ler', async () => {
    // A unidade de trabalho abre a transação certa, mas com a oficina B. O dono da B existe; a
    // guarda não pode aceitar papel lido debaixo de um contexto que não é o do token.
    const original = unidade.emTransacao.bind(unidade);
    vi.spyOn(unidade, 'emTransacao').mockImplementation((contexto, trabalho) =>
      original({ ...contexto, empresaId: OFICINA_B }, trabalho),
    );
    for (const rota of ['so-do-dono', 'de-todos'] as const) {
      const resposta = await chamar(rota, tokenDe(dono));
      expect(resposta.status, rota).toBe(500);
      expect(resposta.body, rota).toEqual(ERRO_INTERNO);
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });
});

describe('Consulta que falha é falha: nunca permissão, nunca recusa disfarçada (RG-016)', () => {
  test('banco que falha na leitura do papel: 500, e o corpo da rota não roda', async () => {
    vi.spyOn(unidade, 'emTransacao').mockRejectedValue(new Error('conexão perdida'));
    for (const rota of ['so-do-dono', 'de-todos'] as const) {
      const resposta = await chamar(rota, tokenDe(dono));
      expect(resposta.status, rota).toBe(500);
      expect(resposta.body, rota).toEqual(ERRO_INTERNO);
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
  });

  test('a falha não deixa rastro: o pedido seguinte do mesmo dono é atendido', async () => {
    vi.spyOn(unidade, 'emTransacao').mockRejectedValueOnce(new Error('conexão perdida'));
    expect((await chamar('so-do-dono', tokenDe(dono))).status).toBe(500);
    expect((await chamar('so-do-dono', tokenDe(dono))).status).toBe(201);
    expect(atendidas.soDoDono).toBe(1);
  });

  /**
   * A restrição usuario_papel_check não deixa gravar papel fora dos dois. O teste a derruba só
   * neste banco descartável, para afirmar que a guarda não confia nela: valor desconhecido lido
   * do banco não é papel.
   */
  test('papel desconhecido lido do banco é recusado em toda rota autenticada', async () => {
    const usuario = await usuarioNovo('dono');
    await admin.query('alter table plataforma.usuario drop constraint usuario_papel_check');
    try {
      for (const estranho of ['gerente', 'DONO', ' dono', '']) {
        await admin.query('update plataforma.usuario set papel = $1 where id = $2', [
          estranho,
          usuario,
        ]);
        for (const rota of ['so-do-dono', 'de-todos', 'do-mecanico'] as const) {
          const resposta = await chamar(rota, tokenDe(usuario));
          expect(resposta.status, `"${estranho}", ${rota}`).toBe(403);
          expect(resposta.body, `"${estranho}", ${rota}`).toEqual(SEM_PERMISSAO);
        }
      }
    } finally {
      await admin.query(`update plataforma.usuario set papel = 'dono' where id = $1`, [usuario]);
      await admin.query(
        `alter table plataforma.usuario
           add constraint usuario_papel_check check (papel in ('dono', 'mecanico'))`,
      );
    }
    expect(atendidas).toEqual({ soDoDono: 0, deTodos: 0, doMecanico: 0 });
    expect((await chamar('so-do-dono', tokenDe(usuario))).status).toBe(201);
  });
});

/**
 * Foco de revisão 3: papel exigido numa rota e esquecido na irmã.
 *
 * A varredura lê as rotas dos controladores que o Nest registrou e a declaração de cada uma, do
 * mesmo jeito que a guarda lê (metadado META_ACESSO no método). Confere duas coisas:
 * 1. toda rota tem declaração, @Autenticada ou @Publica;
 * 2. toda rota cuja trilha termina em /arquivar ou /desarquivar declara 'dono'.
 *
 * @Autenticada() sem argumento É declaração: diz que nenhum papel específico é exigido. Cadastrar
 * e editar cliente são assim de propósito (RN-02-010: o mecânico cadastra).
 */
interface RotaRegistrada {
  readonly metodo: string;
  readonly trilha: string;
  readonly onde: string;
  /** A declaração que a guarda aceita: a que nasceu em @Autenticada ou @Publica. */
  readonly declaracao: DeclaracaoDeAcesso | undefined;
  /** Há metadado de acesso no método que a guarda NÃO aceita: posto por outro caminho. */
  readonly forjada: boolean;
}

const lista = (valor: unknown): string[] =>
  (Array.isArray(valor) ? valor : [valor]).map((item) => String(item));

/** `/a//b/` vira `/a/b`; a raiz fica `/`. */
function juntarTrilha(...partes: string[]): string {
  const trilha = partes
    .flatMap((parte) => parte.split('/'))
    .filter((pedaco) => pedaco !== '')
    .join('/');
  return `/${trilha}`;
}

function rotasRegistradas(app: INestApplication): RotaRegistrada[] {
  const descoberta = new DiscoveryService(app.get(ModulesContainer));
  const varredor = new MetadataScanner();
  const reflector = new Reflector();
  const rotas: RotaRegistrada[] = [];
  for (const controlador of descoberta.getControllers()) {
    const instancia = controlador.instance as object | null;
    if (instancia === null || instancia === undefined) continue;
    const prototipo = Object.getPrototypeOf(instancia) as object;
    const classe = (instancia.constructor as { name: string }).name;
    const bases = lista(Reflect.getMetadata('path', instancia.constructor) ?? '');
    for (const nome of varredor.getAllMethodNames(prototipo)) {
      const metodoDaClasse = (prototipo as Record<string, unknown>)[nome] as () => unknown;
      const verbo = Reflect.getMetadata('method', metodoDaClasse) as RequestMethod | undefined;
      if (verbo === undefined) continue;
      // A mesma leitura da guarda. O metadado cru só serve para dizer por que a rota foi recusada.
      const declaracao = declaracaoDeAcesso(metodoDaClasse);
      const forjada =
        declaracao === undefined && reflector.get(META_ACESSO, metodoDaClasse) !== undefined;
      for (const base of bases) {
        for (const trilha of lista(Reflect.getMetadata('path', metodoDaClasse) ?? '')) {
          rotas.push({
            metodo: RequestMethod[verbo]!,
            trilha: juntarTrilha(base, trilha),
            onde: `${classe}.${nome}`,
            declaracao,
            forjada,
          });
        }
      }
    }
  }
  return rotas.sort((a, b) => `${a.trilha} ${a.metodo}`.localeCompare(`${b.trilha} ${b.metodo}`));
}

/** O Express casa trilha sem diferença de caixa e com barra final: a varredura compara igual. */
const SO_DO_DONO = /\/(arquivar|desarquivar)$/;

function defeitosDeDeclaracao(rotas: readonly RotaRegistrada[]): string[] {
  const defeitos: string[] = [];
  for (const rota of rotas) {
    const nome = `${rota.metodo} ${rota.trilha} (${rota.onde})`;
    if (rota.forjada) {
      defeitos.push(`${nome}: declaração de acesso que não nasceu em @Autenticada ou @Publica`);
      continue;
    }
    if (rota.declaracao === undefined) {
      defeitos.push(`${nome}: sem declaração de acesso`);
      continue;
    }
    if (!SO_DO_DONO.test(rota.trilha.toLowerCase())) continue;
    if (rota.declaracao.tipo !== 'AUTENTICADA' || rota.declaracao.exigePapel !== 'dono') {
      defeitos.push(`${nome}: arquivar e desarquivar exigem @Autenticada('dono')`);
    }
  }
  return defeitos;
}

/** As rotas que o Express de fato atende, para conferir que a varredura não deixou nenhuma fora. */
function rotasNoExpress(app: INestApplication): string[] {
  interface Camada {
    route?: { path: string; methods: Record<string, boolean> };
  }
  const express = app.getHttpAdapter().getInstance() as { _router: { stack: Camada[] } };
  return express._router.stack
    .filter((camada) => camada.route !== undefined)
    .flatMap((camada) =>
      Object.keys(camada.route!.methods).map(
        (metodo) => `${metodo.toUpperCase()} ${juntarTrilha(camada.route!.path)}`,
      ),
    )
    .sort();
}

const assinaturas = (rotas: readonly RotaRegistrada[]): string[] =>
  rotas.map((rota) => `${rota.metodo} ${rota.trilha}`).sort();

describe('Varredura das rotas registradas (foco de revisão 3)', () => {
  let producao: INestApplication;

  beforeAll(async () => {
    // A aplicação de produção, sem as rotas de ensaio: é sobre ela que a regra vale.
    producao = await montarAplicacao(AplicacaoModule.com(configuracao), configuracao, false);
    await producao.init();
  });

  afterAll(async () => {
    await producao?.close();
  });

  test('a varredura enxerga as rotas que já existem, com a declaração de cada uma', () => {
    const rotas = rotasRegistradas(producao);
    expect(assinaturas(rotas)).toEqual(
      expect.arrayContaining([
        'GET /health/live',
        'GET /health/ready',
        'POST /autenticacao/entrar',
        'POST /autenticacao/renovar',
        'GET /autenticacao/sessao',
        'POST /autenticacao/sair',
      ]),
    );
    const entrada = rotas.find((rota) => rota.trilha === '/autenticacao/entrar');
    expect(entrada?.declaracao).toMatchObject({ tipo: 'PUBLICA' });
    // Exige sessão válida e nenhum papel: dono e mecânico renovam a própria sessão.
    const renovacao = rotas.find((rota) => rota.trilha === '/autenticacao/renovar');
    expect(renovacao?.declaracao).toEqual({ tipo: 'AUTENTICADA' });
    // Ler a própria sessão também: é por ela que a tela do mecânico sabe que é de mecânico.
    const sessao = rotas.find((rota) => rota.trilha === '/autenticacao/sessao');
    expect(sessao?.declaracao).toEqual({ tipo: 'AUTENTICADA' });
    // Sair também: quem está dentro sai, seja dono ou mecânico.
    const saida = rotas.find((rota) => rota.trilha === '/autenticacao/sair');
    expect(saida?.declaracao).toEqual({ tipo: 'AUTENTICADA' });
  });

  test('a varredura não deixa rota de fora: bate com o que o Express atende', () => {
    expect(assinaturas(rotasRegistradas(producao))).toEqual(rotasNoExpress(producao));
    expect(assinaturas(rotasRegistradas(aplicacao))).toEqual(rotasNoExpress(aplicacao));
    expect(rotasNoExpress(producao).length).toBeGreaterThanOrEqual(3);
  });

  test('toda rota da aplicação declara o acesso, e arquivar e desarquivar exigem dono', () => {
    expect(defeitosDeDeclaracao(rotasRegistradas(producao))).toEqual([]);
  });

  test('a varredura lê a exigência de papel da declaração', () => {
    const rotas = rotasRegistradas(aplicacao);
    const declaracaoDe = (trilha: string) =>
      rotas.find((rota) => rota.trilha === trilha)?.declaracao;
    expect(declaracaoDe('/ensaio/so-do-dono')).toEqual({ tipo: 'AUTENTICADA', exigePapel: 'dono' });
    expect(declaracaoDe('/ensaio/de-todos')).toEqual({ tipo: 'AUTENTICADA' });
    expect(declaracaoDe('/ensaio/do-mecanico')).toEqual({
      tipo: 'AUTENTICADA',
      exigePapel: 'mecanico',
    });
    // As rotas de ensaio erradas de propósito são acusadas, e só elas.
    const forjada = 'declaração de acesso que não nasceu em @Autenticada ou @Publica';
    expect(defeitosDeDeclaracao(rotas).sort()).toEqual(
      [
        `POST /ensaio/forjada/autenticada-sobre-dono (ControladorForjado.autenticadaSobreDono): ${forjada}`,
        'POST /ensaio/forjada/embrulhada (ControladorForjado.embrulhada): sem declaração de acesso',
        `POST /ensaio/forjada/publica-sobre-dono (ControladorForjado.publicaSobreDono): ${forjada}`,
        `POST /ensaio/forjada/so-publica (ControladorForjado.soPublica): ${forjada}`,
        'POST /ensaio/sem-declaracao (ControladorDeEnsaio.semDeclaracao): sem declaração de acesso',
      ].sort(),
    );
  });

  /**
   * A varredura provada contra rotas erradas de propósito. Sem isto, uma varredura que não acha
   * nada passaria para sempre.
   */
  test('a varredura acusa cada rota errada e só elas', async () => {
    @Controller('clientes')
    class ClientesErrados {
      @Post()
      @Autenticada()
      cadastrar() {}

      @Patch(':id')
      @Autenticada()
      editar() {}

      @Post(':id/arquivar')
      @Autenticada('dono')
      arquivar() {}

      // A irmã esquecida: declarada, mas sem o papel.
      @Post(':id/desarquivar')
      @Autenticada()
      desarquivar() {}

      @Get(':id/historico')
      semDeclaracao() {}
    }

    @Controller(['veiculos', 'carros'])
    class VeiculosErrados {
      @Put([':id/Arquivar/', ':id/baixa/arquivar'])
      @Autenticada('mecanico')
      arquivar() {}

      @Delete(':id/desarquivar')
      @Publica('errada de propósito')
      desarquivar() {}

      // Não termina em arquivar: não é da regra.
      @Get('arquivar/:id/detalhe')
      @Autenticada()
      detalhe() {}

      naoEhRota() {}
    }

    const modulo = await Test.createTestingModule({
      controllers: [ClientesErrados, VeiculosErrados],
    }).compile();
    const erradas = modulo.createNestApplication({ logger: false });
    await erradas.init();
    try {
      const rotas = rotasRegistradas(erradas);
      expect(assinaturas(rotas)).toEqual(rotasNoExpress(erradas));
      const exigeDono = "arquivar e desarquivar exigem @Autenticada('dono')";
      expect(defeitosDeDeclaracao(rotas).sort()).toEqual(
        [
          `DELETE /carros/:id/desarquivar (VeiculosErrados.desarquivar): ${exigeDono}`,
          `DELETE /veiculos/:id/desarquivar (VeiculosErrados.desarquivar): ${exigeDono}`,
          'GET /clientes/:id/historico (ClientesErrados.semDeclaracao): sem declaração de acesso',
          `POST /clientes/:id/desarquivar (ClientesErrados.desarquivar): ${exigeDono}`,
          `PUT /carros/:id/Arquivar (VeiculosErrados.arquivar): ${exigeDono}`,
          `PUT /carros/:id/baixa/arquivar (VeiculosErrados.arquivar): ${exigeDono}`,
          `PUT /veiculos/:id/Arquivar (VeiculosErrados.arquivar): ${exigeDono}`,
          `PUT /veiculos/:id/baixa/arquivar (VeiculosErrados.arquivar): ${exigeDono}`,
        ].sort(),
      );
    } finally {
      await erradas.close();
    }
  });
});
