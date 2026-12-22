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
import { aplicarMigracoes, pastaPadraoDeMigracoes } from '../../src/banco/migrar';
import { criarPool } from '../../src/infra/infra.module';
import { BancoDeTeste, criarBancoDeTeste } from './apoio/banco-de-teste';
import {
  criarPapeisDeConexaoAusentes,
  derrubarPapeisDescartaveis,
  nomeDePapelDescartavel,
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

/** Papel descartável com login e CONNECT no banco do teste, com os atributos pedidos. */
async function criarPapel(atributos: string): Promise<Papel> {
  const nome = nomeDePapelDescartavel();
  const senha = randomBytes(24).toString('hex');
  await dono.query(
    `create role ${escapeIdentifier(nome)} login ${atributos} password ${escapeLiteral(senha)}`,
  );
  papeis.push(nome);
  const { rows } = await dono.query<{ banco: string }>('select current_database() as banco');
  await dono.query(
    `grant connect on database ${escapeIdentifier(rows[0]!.banco)} to ${escapeIdentifier(nome)}`,
  );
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
  const aplicacao = await criarAplicacao(ambiente(bancoUrl));
  abertas.push(aplicacao);
  await aplicacao.init();
  return aplicacao;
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
  await criarPapeisDeConexaoAusentes(dono);
  await aplicarMigracoes(dono, { pasta: pastaPadraoDeMigracoes() });
});

afterEach(async () => {
  for (const aplicacao of abertas.splice(0)) await aplicacao.close();
});

afterAll(async () => {
  await dono?.end();
  await banco?.derrubar();
  // Depois do banco: as concessões de CONNECT somem com ele, e o papel pode cair.
  const administrador = new Pool({ connectionString: process.env.TESTE_BANCO_URL_ADMIN, max: 1 });
  try {
    await derrubarPapeisDescartaveis(administrador, papeis);
  } finally {
    await administrador.end();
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
    const pool = criarPool({
      bancoUrl: papel.url,
      porta: 3100,
      segredoDoToken: 'x'.repeat(32),
      ambiente: 'local',
    });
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
