/**
 * Conexão com o PostgreSQL, compartilhada pelo processo.
 * A API conecta como oficina_app, papel sem superusuário e sem BYPASSRLS: o isolamento entre
 * oficinas (RG-001) depende de a aplicação nunca conectar como dono do banco.
 */
import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { comFusoDaOperacao, exigirFusoDeToquio } from '../banco/fuso-da-sessao';
import { exigirPapelSemPrivilegio } from '../banco/privilegio-do-papel';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';

export const POOL_BANCO = Symbol('POOL_BANCO');

/*
 * Tempos limite. Sem eles, um comando pendurado numa conexão meio morta segura a conexão para
 * sempre e, com o pool pequeno, a API inteira para. São constantes, e não configuração, porque
 * nenhum ambiente precisa hoje de valor diferente. Uma tarefa longa (importação, por exemplo)
 * alarga o limite só na própria transação, com `set local statement_timeout`; o limite do lado do
 * cliente precisa ser alargado junto, por consulta.
 */
/** Espera máxima por uma conexão. Sem limite, banco fora do ar pendura a requisição. */
const TEMPO_LIMITE_DE_CONEXAO_MS = 5_000;
/** O servidor cancela o comando. Balcão e celular não esperam mais que isso. */
const TEMPO_LIMITE_DE_COMANDO_MS = 10_000;
/** O servidor derruba a conexão que abriu transação e parou, soltando as travas. */
const TEMPO_LIMITE_DE_TRANSACAO_PARADA_MS = 15_000;
/**
 * O cliente desiste quando o servidor não responde nada. Maior que o limite de comando, para que
 * numa conexão sã o cancelamento venha do servidor, com erro claro e transação desfeita.
 */
const TEMPO_LIMITE_DE_RESPOSTA_MS = 15_000;

function criarPool(config: Configuracao): Pool {
  const pool = new Pool({
    // RG-004: a sessão do banco em JST, e não no fuso do servidor.
    connectionString: comFusoDaOperacao(config.bancoUrl),
    application_name: 'oficina-api',
    connectionTimeoutMillis: TEMPO_LIMITE_DE_CONEXAO_MS,
    statement_timeout: TEMPO_LIMITE_DE_COMANDO_MS,
    idle_in_transaction_session_timeout: TEMPO_LIMITE_DE_TRANSACAO_PARADA_MS,
    query_timeout: TEMPO_LIMITE_DE_RESPOSTA_MS,
    keepAlive: true,
    max: 10,
  });
  const registro = new Logger('Banco');
  pool.on('error', (erro) => registro.warn(`Conexão ociosa perdida: ${erro.message}`));
  return pool;
}

/**
 * O único criador de pool exportado: ninguém na aplicação recebe conexão sem o papel dela passar
 * pela verificação, nem com a sessão fora de JST.
 */
export async function criarPoolVerificado(config: Configuracao): Promise<Pool> {
  const pool = criarPool(config);
  try {
    await exigirPapelSemPrivilegio(pool);
    await exigirFusoDeToquio(pool);
  } catch (erro) {
    await pool.end();
    throw erro;
  }
  return pool;
}

@Global()
@Module({
  providers: [{ provide: POOL_BANCO, inject: [CONFIGURACAO], useFactory: criarPoolVerificado }],
  exports: [POOL_BANCO],
})
export class InfraModule implements OnApplicationShutdown {
  constructor(@Inject(POOL_BANCO) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
