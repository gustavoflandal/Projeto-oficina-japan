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

export async function criarBancoDeTeste(nome: string): Promise<BancoDeTeste> {
  if (!NOME_VALIDO.test(nome)) {
    throw new Error(`Nome de banco de teste fora do padrão oficina_teste_*: ${nome}`);
  }
  const banco = escapeIdentifier(nome);
  const derrubar = `drop database if exists ${banco} with (force)`;
  await comoAdministrador([derrubar, `create database ${banco}`]);
  const url = new URL(urlDoAdministrador());
  url.pathname = `/${nome}`;
  return { url: url.toString(), derrubar: () => comoAdministrador([derrubar]) };
}
