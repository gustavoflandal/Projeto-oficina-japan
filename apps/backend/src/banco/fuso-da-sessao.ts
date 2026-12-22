/**
 * Fuso da sessão do banco.
 *
 * RG-004 [INVIOLÁVEL]: toda data operacional é JST. TZ=Asia/Tokyo vale para o processo Node; a
 * sessão do PostgreSQL herda o fuso do servidor, e banco gerenciado vem em UTC. Sem fixar, entre
 * 0h e 9h de Tóquio `current_date` devolve o dia anterior — e a janela de vencimento do shaken é
 * calculada com ele.
 *
 * São três camadas, porque cada uma falha de um jeito:
 * 1. a migração 0001 põe Asia/Tokyo como padrão do banco: vale para migrador, worker e psql;
 * 2. a conexão da API pede o fuso no próprio pedido de conexão (`options`), que vence o padrão do
 *    banco e o do papel;
 * 3. a subida confere o que a sessão realmente tem e recusa outro valor. Um intermediário de
 *    conexões pode descartar o `options`; a conferência é o que sobra.
 */
import type { Pool } from 'pg';

export const FUSO_DA_OPERACAO = 'Asia/Tokyo';

/**
 * Acrescenta o fuso ao `options` do endereço de conexão, depois do que já estiver lá: entre dois
 * `-c` do mesmo parâmetro o PostgreSQL fica com o último. O `options` que veio no endereço é
 * mantido, porque no driver o do endereço substituiria um `options` passado à parte.
 */
export function comFusoDaOperacao(bancoUrl: string): string {
  const url = new URL(bancoUrl);
  const recebido = url.searchParams.get('options');
  const fuso = `-c timezone=${FUSO_DA_OPERACAO}`;
  url.searchParams.set('options', recebido === null ? fuso : `${recebido} ${fuso}`);
  return url.toString();
}

/** Recusa a subida quando a sessão do banco não está em Asia/Tokyo. */
export async function exigirFusoDeToquio(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ fuso: string }>(
    `select pg_catalog.current_setting('TimeZone') as fuso`,
  );
  const fuso = rows[0]?.fuso;
  if (fuso !== FUSO_DA_OPERACAO) {
    throw new Error(
      `A API não sobe: a sessão do banco precisa estar em ${FUSO_DA_OPERACAO} e está em ` +
        `"${String(fuso)}" (RG-004). O pedido de conexão leva o fuso em options; se há um ` +
        'intermediário de conexões que o descarta, fixe o fuso no papel ou no banco.',
    );
  }
}
