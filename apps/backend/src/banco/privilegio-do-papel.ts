/**
 * Verificação do papel com que a API conecta, feita na subida.
 *
 * RG-001 [INVIOLÁVEL]: superusuário e papel com BYPASSRLS ignoram a RLS em silêncio. Se BANCO_URL
 * apontar para o dono do banco, uma oficina passa a ver o dado da outra sem nenhum sinal. Por isso
 * a API recusa subir. Sem conseguir consultar, também não sobe.
 */
import type { Pool } from 'pg';

export class PapelPrivilegiado extends Error {
  constructor(papel: string, atributos: readonly string[]) {
    super(
      `A API não sobe: o papel "${papel}" de BANCO_URL tem ${atributos.join(' e ')}, ` +
        'o que anula o isolamento entre oficinas (RLS). Use o papel da aplicação, oficina_app.',
    );
    this.name = 'PapelPrivilegiado';
  }
}

interface LinhaDePapel {
  rolname: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
}

/**
 * Confere o papel corrente e o papel que autenticou. Os dois diferem quando a URL traz
 * `options=-c role=...`: o corrente parece comum, mas um RESET ROLE devolve o privilégio.
 */
export async function exigirPapelSemPrivilegio(pool: Pool): Promise<void> {
  const { rows } = await pool.query<LinhaDePapel>(
    `select rolname, rolsuper, rolbypassrls
       from pg_catalog.pg_roles
      where rolname in (session_user, current_user)
      order by rolname = session_user desc`,
  );
  if (rows.length === 0) {
    throw new Error('A API não sobe: o papel de BANCO_URL não foi encontrado em pg_roles');
  }
  for (const papel of rows) {
    const atributos = (['rolsuper', 'rolbypassrls'] as const).filter((nome) => papel[nome]);
    if (atributos.length > 0) throw new PapelPrivilegiado(papel.rolname, atributos);
  }
}
