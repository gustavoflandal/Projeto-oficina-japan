/**
 * Verificação do papel com que a API conecta, feita na subida.
 *
 * RG-001 [INVIOLÁVEL]: superusuário e papel com BYPASSRLS ignoram a RLS em silêncio. Se BANCO_URL
 * apontar para o dono do banco, uma oficina passa a ver o dado da outra sem nenhum sinal. Por isso
 * a API recusa subir. Sem conseguir consultar, também não sobe.
 *
 * O dono das tabelas não precisa de atributo nenhum para furar o isolamento: TRUNCATE ignora a
 * RLS, ALTER TABLE desliga o FORCE, a tabela sem RLS (plataforma.usuario_login) fica legível e a
 * função SECURITY DEFINER pode ser reescrita. Serviço gerenciado costuma entregar um usuário só, e
 * colar a URL do migrador em BANCO_URL é o engano mais provável. Por isso a API recusa também o
 * papel que é dono do banco, dono de tabela ou de função, ou que pode criar objeto num schema da
 * aplicação.
 *
 * Nada disso precisa ser do próprio papel: quem é membro de um papel assim chega nele com
 * SET ROLE. A verificação percorre a membresia inteira e recusa também nesse caso.
 *
 * [DEBITO: a verificação roda só na subida. Um ALTER ROLE, GRANT de papel ou ALTER ... OWNER
 *  feito depois não é percebido até a API reiniciar — sessão-alvo: sessão de implantação, junto
 *  da prontidão (/health/ready), antes da primeira oficina real. A conferência de contrato,
 *  concessoesForaDoContrato, entra junto nessa sessão: hoje ela roda só na bateria de testes, e
 *  um GRANT feito à mão no banco em produção — de tabela, de coluna ou de sequência — não é
 *  percebido nem na subida, que não a executa]
 */
import type { Pool } from 'pg';

export class PapelPrivilegiado extends Error {
  /**
   * @param caminho do papel de BANCO_URL até o papel recusado. Um nome só quando o motivo é do
   *   próprio papel.
   * @param motivos o que o papel recusado tem, cada um como predicado: "tem ...", "é dono ...".
   */
  constructor(caminho: readonly string[], motivos: readonly string[]) {
    const papel = caminho[0];
    const privilegiado = caminho[caminho.length - 1];
    const quem =
      caminho.length === 1
        ? `o papel "${papel}" de BANCO_URL ${motivos.join(' e ')}`
        : `o papel "${papel}" de BANCO_URL é membro de "${privilegiado}", que ` +
          `${motivos.join(' e ')} (membresia: ${caminho.map((nome) => `"${nome}"`).join(' → ')}) ` +
          'e chega nele com SET ROLE';
    super(
      `A API não sobe: ${quem}, o que anula o isolamento entre oficinas (RLS). ` +
        'Use o papel da aplicação, oficina_app: BANCO_URL não pode levar o mesmo usuário de ' +
        'BANCO_URL_MIGRACAO.',
    );
    this.name = 'PapelPrivilegiado';
  }
}

interface LinhaDePapel {
  caminho: string[];
  rolsuper: boolean;
  rolbypassrls: boolean;
  /** Nome do banco corrente, quando o papel é o dono dele. */
  banco: string | null;
  /** Uma relação (tabela, visão, sequência, índice) de que o papel é dono, e quantas são. */
  relacao: string | null;
  relacoes: number;
  funcao: string | null;
  /** Um schema da aplicação em que o papel pode criar objeto. */
  esquema: string | null;
}

/**
 * Schema da aplicação: tudo que não é do sistema. pg_temp_N e pg_toast ficam de fora, porque a
 * tabela temporária é de quem a criou e não guarda dado de oficina.
 */
const SCHEMA_DA_APLICACAO = `n.nspname not like 'pg\\_%' and n.nspname <> 'information_schema'`;

function motivosDe(papel: LinhaDePapel): string[] {
  const motivos: string[] = [];
  const atributos = (['rolsuper', 'rolbypassrls'] as const).filter((nome) => papel[nome]);
  if (atributos.length > 0) motivos.push(`tem ${atributos.join(' e ')}`);
  if (papel.banco !== null) motivos.push(`é dono do banco "${papel.banco}"`);
  if (papel.relacao !== null) {
    const outras = papel.relacoes > 1 ? ` (e de mais ${papel.relacoes - 1})` : '';
    motivos.push(`é dono de ${papel.relacao}${outras}`);
  }
  if (papel.funcao !== null) motivos.push(`é dono da função ${papel.funcao}`);
  // Quem é dono do schema cria nele; só é dito quando não há posse já citada.
  if (papel.esquema !== null && motivos.length === 0) {
    motivos.push(`pode criar objeto no schema "${papel.esquema}"`);
  }
  return motivos;
}

/**
 * Confere o papel corrente e o papel que autenticou, e todo papel de que eles são membros, direta
 * ou indiretamente. Os dois primeiros diferem quando a URL traz `options=-c role=...`: o corrente
 * parece comum, mas um RESET ROLE devolve o privilégio.
 *
 * A membresia conta mesmo concedida sem herança e sem SET (PostgreSQL 16): o atributo nunca é
 * herdado, e quem recebeu a membresia com ADMIN concede o SET a si mesmo. Negar por omissão.
 *
 * Cada papel do alcance é conferido por si: has_schema_privilege recebe o papel, e não a sessão,
 * para a membresia sem herança também contar.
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
     select a.caminho, r.rolsuper, r.rolbypassrls,
            (select d.datname::text
               from pg_catalog.pg_database d
              where d.datname = current_database() and d.datdba = a.oid) as banco,
            (select min(n.nspname::text || '.' || c.relname::text)
               from pg_catalog.pg_class c
               join pg_catalog.pg_namespace n on n.oid = c.relnamespace
              where c.relowner = a.oid and ${SCHEMA_DA_APLICACAO}) as relacao,
            (select count(*)::int
               from pg_catalog.pg_class c
               join pg_catalog.pg_namespace n on n.oid = c.relnamespace
              where c.relowner = a.oid and ${SCHEMA_DA_APLICACAO}) as relacoes,
            (select min(n.nspname::text || '.' || p.proname::text)
               from pg_catalog.pg_proc p
               join pg_catalog.pg_namespace n on n.oid = p.pronamespace
              where p.proowner = a.oid and ${SCHEMA_DA_APLICACAO}) as funcao,
            (select min(n.nspname::text)
               from pg_catalog.pg_namespace n
              where ${SCHEMA_DA_APLICACAO}
                and pg_catalog.has_schema_privilege(a.oid, n.oid, 'CREATE')) as esquema
       from alcance a
       join pg_catalog.pg_roles r on r.oid = a.oid
      order by a.autenticou desc, cardinality(a.caminho), a.caminho`,
  );
  if (rows.length === 0) {
    throw new Error('A API não sobe: o papel de BANCO_URL não foi encontrado em pg_roles');
  }
  for (const papel of rows) {
    const motivos = motivosDe(papel);
    if (motivos.length > 0) throw new PapelPrivilegiado(papel.caminho, motivos);
  }
}
