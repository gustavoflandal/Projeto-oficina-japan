/**
 * Banco descartável para teste de integração, num PostgreSQL 16 real (proibido simular).
 *
 * Cada arquivo de teste cria o próprio banco e o derruba ao final. Um banco que sobrou de uma
 * execução interrompida é derrubado antes de criar, para a bateria rodar de novo sem resíduo.
 *
 * Variável obrigatória: TESTE_BANCO_URL_ADMIN, conexão de um papel que pode criar banco e papel.
 */
import { Client, escapeIdentifier } from 'pg';

export interface BancoDeTeste {
  /** Conexão do papel dono com o banco recém-criado. */
  readonly url: string;
  derrubar(): Promise<void>;
}

const NOME_VALIDO = /^oficina_teste_[a-z0-9_]+$/;

function urlDoAdministrador(): string {
  const url = process.env.TESTE_BANCO_URL_ADMIN;
  if (url === undefined || url.trim() === '') {
    throw new Error(
      'TESTE_BANCO_URL_ADMIN ausente: os testes de integração exigem PostgreSQL real',
    );
  }
  return url;
}

async function comoAdministrador(sql: string[]): Promise<void> {
  const cliente = new Client({ connectionString: urlDoAdministrador() });
  await cliente.connect();
  try {
    for (const comando of sql) await cliente.query(comando);
  } finally {
    await cliente.end();
  }
}

/**
 * Espera as conexões do teste terminarem de fechar antes de derrubar o banco. `pool.end()` volta
 * quando o cliente mandou o encerramento, não quando o servidor o processou; derrubar com
 * `force` nesse intervalo faz o servidor responder 57P01 a um cliente que já não tem quem ouça o
 * erro, e a bateria termina com "Unhandled Error" sem teste nenhum ter falhado. Passado o prazo,
 * a derrubada segue com `force` do mesmo jeito: sobra de conexão não pode prender o banco.
 */
async function esperarConexoesFecharem(nome: string): Promise<void> {
  const cliente = new Client({ connectionString: urlDoAdministrador() });
  await cliente.connect();
  try {
    for (let tentativa = 0; tentativa < 100; tentativa += 1) {
      const { rows } = await cliente.query<{ abertas: number }>(
        'select count(*)::int as abertas from pg_stat_activity where datname = $1',
        [nome],
      );
      if (rows[0]!.abertas === 0) return;
      await new Promise((resolver) => setTimeout(resolver, 20));
    }
  } finally {
    await cliente.end();
  }
}

export async function criarBancoDeTeste(nome: string): Promise<BancoDeTeste> {
  if (!NOME_VALIDO.test(nome)) {
    throw new Error(`Nome de banco de teste fora do padrão oficina_teste_*: ${nome}`);
  }
  const banco = escapeIdentifier(nome);
  const derrubar = `drop database if exists ${banco} with (force)`;
  await comoAdministrador([derrubar, `create database ${banco}`]);
  const url = new URL(urlDoAdministrador());
  url.pathname = `/${nome}`;
  return {
    url: url.toString(),
    async derrubar() {
      await esperarConexoesFecharem(nome);
      await comoAdministrador([derrubar]);
    },
  };
}
