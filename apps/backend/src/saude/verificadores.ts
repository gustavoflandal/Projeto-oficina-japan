/**
 * Verificadores dos componentes de que a API depende. Hoje, só o banco.
 */
import type { Pool } from 'pg';

export type Componente = 'banco';

export interface Verificador {
  readonly componente: Componente;
  verificar(sinal: AbortSignal): Promise<void>;
}

export class VerificadorBanco implements Verificador {
  readonly componente = 'banco';
  constructor(private readonly pool: Pool) {}

  async verificar(): Promise<void> {
    const resultado = await this.pool.query<{ ok: number }>('select 1 as ok');
    if (resultado.rows.length !== 1 || resultado.rows[0]!.ok !== 1) {
      throw new Error('resposta inesperada do banco');
    }
  }
}
