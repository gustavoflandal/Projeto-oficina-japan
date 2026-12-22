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
  /**
   * Derruba o banco. Rejeita, depois de derrubar, se sobrou conexão aberta ao fim do prazo.
   */
  derrubar(prazoMs?: number): Promise<void>;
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

/** Quanto a derrubada espera as conexões do teste fecharem antes de acusar as que sobraram. */
const PRAZO_PADRAO_MS = 2_000;

interface SessaoAberta {
  pid: number;
  usename: string | null;
  application_name: string;
  state: string | null;
  query: string;
}

/**
 * Fecha a porta do banco, espera as conexões do teste terminarem de fechar e devolve as que
 * sobraram no fim do prazo.
 *
 * `pool.end()` volta quando o cliente mandou o encerramento, não quando o servidor o processou;
 * derrubar com `force` nesse intervalo faz o servidor responder 57P01 a um cliente que já não tem
 * quem ouça o erro, e a bateria termina com "Unhandled Error" sem teste nenhum ter falhado.
 *
 * A janela é fechada por construção, em dois passos, nesta ordem:
 * 1. `allow_connections false`: daqui em diante ninguém entra — nem conexão atrasada do teste,
 *    nem autovacuum novo. A contagem só pode diminuir.
 * 2. só então a contagem, e só de `client backend`. Processo do próprio servidor (autovacuum que
 *    já estava rodando) não é conexão esquecida e não tem cliente para receber 57P01; contá-lo
 *    faria a bateria falhar sem defeito nenhum.
 * Com zero conexões de cliente e a porta fechada, o `drop ... with (force)` não tem a quem matar.
 */
async function sessoesQueSobraram(nome: string, prazoMs: number): Promise<SessaoAberta[]> {
  const cliente = new Client({ connectionString: urlDoAdministrador() });
  await cliente.connect();
  try {
    const existe = await cliente.query('select 1 from pg_database where datname = $1', [nome]);
    if (existe.rowCount === 0) return [];
    await cliente.query(`alter database ${escapeIdentifier(nome)} allow_connections false`);
    const limite = Date.now() + prazoMs;
    for (;;) {
      const { rows } = await cliente.query<SessaoAberta>(
        `select pid, usename::text, application_name, state, query
           from pg_stat_activity
          where datname = $1 and backend_type = 'client backend'
          order by pid`,
        [nome],
      );
      if (rows.length === 0 || Date.now() >= limite) return rows;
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
    async derrubar(prazoMs = PRAZO_PADRAO_MS) {
      const sobraram = await sessoesQueSobraram(nome, prazoMs);
      // Derruba de qualquer jeito: sobra de conexão não pode prender o banco nem deixar lixo.
      await comoAdministrador([derrubar]);
      if (sobraram.length === 0) return;
      // E acusa. Seguir calado esconderia o defeito: a conexão que sobrou é a que recebe o 57P01.
      throw new Error(
        `O banco de teste ${nome} foi derrubado com ${sobraram.length} conexão(ões) ainda ` +
          `aberta(s) depois de ${prazoMs} ms. Feche o pool ou o cliente antes de derrubar:\n` +
          sobraram
            .map(
              (s) =>
                `  pid=${s.pid} usename=${s.usename} application_name=${s.application_name} ` +
                `state=${s.state} query=${s.query}`,
            )
            .join('\n'),
      );
    },
  };
}
