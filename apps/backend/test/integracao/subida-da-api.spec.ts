/**
 * Subida da API contra PostgreSQL real.
 *
 * RG-001 [INVIOLÁVEL]: superusuário e BYPASSRLS ignoram a RLS em silêncio, então a API recusa
 * subir com um papel assim. Os papéis daqui são descartáveis; oficina_app e oficina_worker não são
 * tocados. O papel de TESTE_BANCO_URL_ADMIN precisa ser superusuário para criar o caso negativo.
 */
import { randomBytes } from 'node:crypto';
import { INestApplication, Logger } from '@nestjs/common';
import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import request from 'supertest';
import { criarAplicacao } from '../../src/aplicacao';
import type { Configuracao } from '../../src/config/configuracao';
import { aplicarMigracoes, pastaPadraoDeMigracoes } from '../../src/banco/migrar';
import { criarPoolVerificado } from '../../src/infra/infra.module';
import { BancoDeTeste, criarBancoDeTeste } from './apoio/banco-de-teste';
import {
  criarPapeisDeConexaoAusentes,
  derrubarPapeisDescartaveis,
  nomeDePapelDescartavel,
  varrerPapeisDescartaveis,
} from './apoio/papeis-de-teste';

let banco: BancoDeTeste;
let dono: Pool;
const papeis: string[] = [];
const abertas: INestApplication[] = [];

interface Papel {
  readonly nome: string;
  readonly senha: string;
  readonly url: string;
}

/**
 * Papel descartável com login, com os atributos pedidos. O CONNECT vem de ser membro de
 * oficina_app, e não de concessão no banco: a participação cai junto com o papel, então nada
 * impede derrubá-lo, nem a sobra de um banco de teste.
 */
async function criarPapel(atributos: string): Promise<Papel> {
  const nome = nomeDePapelDescartavel();
  const senha = randomBytes(24).toString('hex');
  await dono.query(
    `create role ${escapeIdentifier(nome)} login ${atributos} in role oficina_app password ${escapeLiteral(senha)}`,
  );
  papeis.push(nome);
  const url = new URL(banco.url);
  url.username = nome;
  url.password = senha;
  return { nome, senha, url: url.toString() };
}

function ambiente(bancoUrl: string): NodeJS.ProcessEnv {
  return {
    TZ: 'Asia/Tokyo',
    OFICINA_AMBIENTE: 'local',
    OFICINA_PORTA: '3100',
    BANCO_URL: bancoUrl,
    SEGREDO_DO_TOKEN: randomBytes(32).toString('hex'),
  };
}

async function subir(bancoUrl: string): Promise<INestApplication> {
  // O registro fica calado: as recusas daqui são provocadas.
  const aplicacao = await criarAplicacao(ambiente(bancoUrl), () => false);
  abertas.push(aplicacao);
  await aplicacao.init();
  return aplicacao;
}

function configuracaoCom(bancoUrl: string): Configuracao {
  return { bancoUrl, porta: 3100, segredoDoToken: 'x'.repeat(32), ambiente: 'local' };
}

/** A mensagem da recusa. Falha o teste se a API subir. */
async function recusa(bancoUrl: string): Promise<string> {
  try {
    await subir(bancoUrl);
  } catch (erro) {
    return (erro as Error).message;
  }
  throw new Error('a API subiu com um papel que deveria ser recusado');
}

beforeAll(async () => {
  // As recusas e quedas daqui são provocadas; o registro delas só sujaria a saída.
  Logger.overrideLogger(false);
  banco = await criarBancoDeTeste('oficina_teste_subida');
  dono = new Pool({ connectionString: banco.url, max: 2 });
  // Sobra de uma execução interrompida: nenhum papel descartável, muito menos superusuário, fica.
  await varrerPapeisDescartaveis(dono);
  await criarPapeisDeConexaoAusentes(dono);
  await aplicarMigracoes(dono, { pasta: pastaPadraoDeMigracoes() });
});

afterEach(async () => {
  for (const aplicacao of abertas.splice(0)) await aplicacao.close();
});

/** Por conexão própria: vale mesmo que o pool do dono ou a derrubada do banco tenham falhado. */
async function derrubarPapeisDoArquivo(): Promise<void> {
  const administrador = new Pool({ connectionString: process.env.TESTE_BANCO_URL_ADMIN, max: 1 });
  try {
    await derrubarPapeisDescartaveis(administrador, papeis);
  } finally {
    await administrador.end();
  }
}

afterAll(async () => {
  try {
    await dono?.end();
  } finally {
    try {
      await banco?.derrubar();
    } finally {
      await derrubarPapeisDoArquivo();
    }
  }
});

describe('Privilégio do papel na subida (RG-001)', () => {
  test('a API recusa subir com papel superusuário', async () => {
    const papel = await criarPapel('superuser nobypassrls');
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}"`);
    expect(mensagem).toContain('rolsuper');
    expect(mensagem).not.toContain('rolbypassrls');
    expect(mensagem).not.toContain(papel.senha);
  });

  test('a API recusa subir com papel que tem BYPASSRLS', async () => {
    const papel = await criarPapel('nosuperuser bypassrls');
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}"`);
    expect(mensagem).toContain('rolbypassrls');
    expect(mensagem).not.toContain('rolsuper');
    expect(mensagem).not.toContain(papel.senha);
  });

  test('conexão privilegiada disfarçada com role= na URL também é recusada', async () => {
    const privilegiado = await criarPapel('superuser');
    const comum = await criarPapel('nosuperuser nobypassrls');
    const url = new URL(privilegiado.url);
    url.searchParams.set('options', `-c role=${comum.nome}`);
    const mensagem = await recusa(url.toString());
    expect(mensagem).toContain(`"${privilegiado.nome}"`);
    expect(mensagem).toContain('rolsuper');
  });

  /** Papel descartável sem login: o papel privilegiado de que os outros são membros. */
  async function criarGrupo(atributos: string): Promise<string> {
    const nome = nomeDePapelDescartavel();
    await dono.query(`create role ${escapeIdentifier(nome)} nologin ${atributos}`);
    papeis.push(nome);
    return nome;
  }

  test('a API recusa papel comum que é membro de papel com BYPASSRLS: SET ROLE chega lá', async () => {
    const privilegiado = await criarGrupo('nosuperuser bypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(`grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(papel.nome)}`);
    // O próprio papel não tem atributo nenhum: só a membresia o denuncia.
    const { rows } = await dono.query(
      'select rolsuper, rolbypassrls from pg_roles where rolname = $1',
      [papel.nome],
    );
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);

    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}" → "${privilegiado}"`);
    expect(mensagem).toContain('rolbypassrls');
    expect(mensagem).not.toContain('rolsuper');
    expect(mensagem).not.toContain(papel.senha);
  });

  test('a membresia é percorrida até o fim: papel → grupo comum → superusuário', async () => {
    const privilegiado = await criarGrupo('superuser');
    const intermediario = await criarGrupo('nosuperuser nobypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(
      `grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(intermediario)}`,
    );
    await dono.query(`grant ${escapeIdentifier(intermediario)} to ${escapeIdentifier(papel.nome)}`);
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}" → "${intermediario}" → "${privilegiado}"`);
    expect(mensagem).toContain('rolsuper');
  });

  test('membresia sem herança e sem SET também é recusada: quem administra a concede a si', async () => {
    const privilegiado = await criarGrupo('nosuperuser bypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(
      `grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(papel.nome)} with inherit false, set false`,
    );
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}" → "${privilegiado}"`);
  });

  test('a membresia do papel corrente também conta quando a URL troca de papel com role=', async () => {
    const privilegiado = await criarGrupo('nosuperuser bypassrls');
    const membro = await criarGrupo('nosuperuser nobypassrls');
    const quemConecta = await criarPapel('nosuperuser nobypassrls');
    await dono.query(`grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(membro)}`);
    await dono.query(`grant ${escapeIdentifier(membro)} to ${escapeIdentifier(quemConecta.nome)}`);
    const url = new URL(quemConecta.url);
    url.searchParams.set('options', `-c role=${membro}`);
    const mensagem = await recusa(url.toString());
    expect(mensagem).toContain(`"${privilegiado}"`);
    expect(mensagem).toContain('rolbypassrls');
  });

  test('membro só de papéis comuns sobe: a verificação não recusa toda membresia', async () => {
    const grupo = await criarGrupo('nosuperuser nobypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(`grant ${escapeIdentifier(grupo)} to ${escapeIdentifier(papel.nome)}`);
    const aplicacao = await subir(papel.url);
    const resposta = await request(aplicacao.getHttpServer()).get('/health/ready');
    expect(resposta.status).toBe(200);
  });

  test('não há pool da API sem a verificação: o criador exportado recusa o dono', async () => {
    await expect(criarPoolVerificado(configuracaoCom(banco.url))).rejects.toThrow('rolsuper');
  });

  test('a API sobe com papel sem privilégio', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls');
    const aplicacao = await subir(papel.url);
    const resposta = await request(aplicacao.getHttpServer()).get('/health/ready');
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({
      situacao: 'PRONTO',
      componentes: { banco: { situacao: 'DISPONIVEL', tempoMs: expect.any(Number) } },
    });
    const vivo = await request(aplicacao.getHttpServer()).get('/health/live');
    expect(vivo.status).toBe(200);
  });

  test('sem conseguir consultar o privilégio, a API não sobe', async () => {
    const url = new URL(banco.url);
    url.port = '1';
    await expect(subir(url.toString())).rejects.toThrow('ECONNREFUSED');
  });
});

describe('Prontidão com o banco fora do ar', () => {
  test('503 quando o banco deixa de aceitar a API, sem expor o motivo', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls');
    const aplicacao = await subir(papel.url);
    await dono.query(`alter role ${escapeIdentifier(papel.nome)} nologin`);
    await dono.query(
      'select pg_terminate_backend(pid, 5000) from pg_stat_activity where usename = $1',
      [papel.nome],
    );
    const resposta = await request(aplicacao.getHttpServer()).get('/health/ready');
    expect(resposta.status).toBe(503);
    expect(resposta.body).toEqual({
      situacao: 'INDISPONIVEL',
      componentes: { banco: { situacao: 'INDISPONIVEL', tempoMs: expect.any(Number) } },
    });
  });
});

describe('Formato de erro no processo real', () => {
  test.each([
    ['rota inexistente', 404, 'API_NAO_ENCONTRADO', undefined],
    ['POST com corpo válido', 404, 'API_NAO_ENCONTRADO', '{"a":1}'],
    ['JSON malformado', 400, 'API_DADO_INVALIDO', '{"a":'],
  ])('%s responde %i com código e correlação', async (_caso, status, codigo, corpo) => {
    const aplicacao = await subir((await criarPapel('nosuperuser nobypassrls')).url);
    const servidor = request(aplicacao.getHttpServer());
    const pedido =
      corpo === undefined
        ? servidor.get('/nao-existe')
        : servidor.post('/nao-existe').set('content-type', 'application/json').send(corpo);
    const resposta = await pedido.set('x-correlacao', 'teste-correlacao-1');
    expect(resposta.status).toBe(status);
    expect(resposta.body).toEqual({ codigo, correlacao: 'teste-correlacao-1' });
    expect(resposta.headers['x-correlacao']).toBe('teste-correlacao-1');
  });
});

describe('Tempos limite das conexões da API', () => {
  test('o servidor aplica os limites de comando e de transação parada', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls');
    const pool = await criarPoolVerificado(configuracaoCom(papel.url));
    try {
      const { rows } = await pool.query(
        `select current_setting('statement_timeout') as comando,
                current_setting('idle_in_transaction_session_timeout') as parada`,
      );
      expect(rows).toEqual([{ comando: '10s', parada: '15s' }]);
      expect(pool.options.query_timeout).toBe(15_000);
      expect(pool.options.keepAlive).toBe(true);
    } finally {
      await pool.end();
    }
  });
});
