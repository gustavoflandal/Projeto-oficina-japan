/**
 * Verificação do papel com que a API conecta, feita na subida.
 *
 * RG-001 [INVIOLÁVEL]: superusuário e papel com BYPASSRLS ignoram a RLS em silêncio. Se BANCO_URL
 * apontar para o dono do banco, uma oficina passa a ver o dado da outra sem nenhum sinal. Por isso
 * a API recusa subir. Sem conseguir consultar, também não sobe.
 *
 * O atributo não precisa ser do próprio papel: quem é membro de um papel privilegiado chega nele
 * com SET ROLE. A verificação percorre a membresia inteira e recusa também nesse caso.
 *
 * [DEBITO: a verificação não cobre o dono das tabelas nem membro dele. O dono obedece ao FORCE,
 *  mas pode desligá-lo com ALTER TABLE — sessão-alvo: revisão ampla da fundação]
 */
import type { Pool } from 'pg';

export class PapelPrivilegiado extends Error {
  /**
   * @param caminho do papel de BANCO_URL até o papel que tem o atributo. Um nome só quando o
   *   atributo é do próprio papel.
   */
  constructor(caminho: readonly string[], atributos: readonly string[]) {
    const papel = caminho[0];
    const privilegiado = caminho[caminho.length - 1];
    const quem =
      caminho.length === 1
        ? `o papel "${papel}" de BANCO_URL tem ${atributos.join(' e ')}`
        : `o papel "${papel}" de BANCO_URL é membro de "${privilegiado}", que tem ` +
          `${atributos.join(' e ')} (membresia: ${caminho.map((nome) => `"${nome}"`).join(' → ')}) ` +
          'e chega nele com SET ROLE';
    super(
      `A API não sobe: ${quem}, o que anula o isolamento entre oficinas (RLS). ` +
        'Use o papel da aplicação, oficina_app.',
    );
    this.name = 'PapelPrivilegiado';
  }
}

interface LinhaDePapel {
  caminho: string[];
  rolsuper: boolean;
  rolbypassrls: boolean;
}

/**
 * Confere o papel corrente e o papel que autenticou, e todo papel de que eles são membros, direta
 * ou indiretamente. Os dois primeiros diferem quando a URL traz `options=-c role=...`: o corrente
 * parece comum, mas um RESET ROLE devolve o privilégio.
 *
 * A membresia conta mesmo concedida sem herança e sem SET (PostgreSQL 16): o atributo nunca é
 * herdado, e quem recebeu a membresia com ADMIN concede o SET a si mesmo. Negar por omissão.
 */
export async function exigirPapelSemPrivilegio(pool: Pool): Promise<void> {
  const { rows } = await pool.query<LinhaDePapel>(
    `with recursive alcance as (
       select r.oid, array[r.rolname::text] as caminho, r.rolname = session_user as autenticou
         from pg_catalog.pg_roles r
        where r.rolname in (session_user, current_user)
       union all
       select pai.oid, a.caminho || pai.rolname::text, a.autenticou
         from alcance a
         join pg_catalog.pg_auth_members m on m.member = a.oid
         join pg_catalog.pg_roles pai on pai.oid = m.roleid
     )
     select a.caminho, r.rolsuper, r.rolbypassrls
       from alcance a
       join pg_catalog.pg_roles r on r.oid = a.oid
      order by a.autenticou desc, cardinality(a.caminho), a.caminho`,
  );
  if (rows.length === 0) {
    throw new Error('A API não sobe: o papel de BANCO_URL não foi encontrado em pg_roles');
  }
  for (const papel of rows) {
    const atributos = (['rolsuper', 'rolbypassrls'] as const).filter((nome) => papel[nome]);
    if (atributos.length > 0) throw new PapelPrivilegiado(papel.caminho, atributos);
  }
}
