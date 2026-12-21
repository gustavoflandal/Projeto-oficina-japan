/**
 * Conexão com o PostgreSQL, compartilhada pelo processo.
 * A API conecta como oficina_app, papel sem superusuário e sem BYPASSRLS: o isolamento entre
 * oficinas (RG-001) depende de a aplicação nunca conectar como dono do banco.
 */
import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';

export const POOL_BANCO = Symbol('POOL_BANCO');

/** Espera máxima por uma conexão. Sem limite, banco fora do ar pendura a requisição. */
const TEMPO_LIMITE_DE_CONEXAO_MS = 5000;

export function criarPool(config: Configuracao): Pool {
  const pool = new Pool({
    connectionString: config.bancoUrl,
    application_name: 'oficina-api',
    connectionTimeoutMillis: TEMPO_LIMITE_DE_CONEXAO_MS,
    max: 10,
  });
  const registro = new Logger('Banco');
  pool.on('error', (erro) => registro.warn(`Conexão ociosa perdida: ${erro.message}`));
  return pool;
}

@Global()
@Module({
  providers: [{ provide: POOL_BANCO, inject: [CONFIGURACAO], useFactory: criarPool }],
  exports: [POOL_BANCO],
})
export class InfraModule implements OnApplicationShutdown {
  constructor(@Inject(POOL_BANCO) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
