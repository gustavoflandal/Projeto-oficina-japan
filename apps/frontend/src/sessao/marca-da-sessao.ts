/**
 * A marca da sessão (ADR-0026), do lado da página e do servidor do frontend.
 *
 * A aba não lê o cookie de sessão — ele é `HttpOnly` (ADR-0021) — e por isso não fica sabendo
 * quando a sessão do navegador muda por fora dela: alguém saiu e outra pessoa entrou em outra aba.
 * O navegador mandaria o cookie NOVO junto com o que foi digitado na sessão de antes, e o cadastro
 * de uma oficina seria gravado na outra.
 *
 * A marca é o que a aba sabe da sessão em que abriu. A API a entrega na leitura da sessão, a aba a
 * guarda na memória e a devolve neste cabeçalho em todo pedido; a API recusa o pedido que grava
 * quando a marca não é a do cookie que veio junto. Quem decide é a API, no próprio pedido: a
 * página não confere "antes" de gravar, porque entre conferir e gravar caberia a troca.
 *
 * Não é credencial e não autoriza nada. Não identifica usuário nem oficina (RG-010). Vive só na
 * memória da aba, como o resto da sessão: nunca em armazenamento do navegador.
 */

/** O mesmo nome que a API lê (`backend/src/seguranca/marca-de-sessao.ts`). */
export const CABECALHO_DA_MARCA_DE_SESSAO = 'x-oficina-sessao';

/** 32 bytes em base64url, sem preenchimento. O que não tem esta cara não é marca. */
const FORMA_DE_MARCA = /^[A-Za-z0-9_-]{43}$/;

export function ehMarcaDeSessao(valor: unknown): valor is string {
  return typeof valor === 'string' && FORMA_DE_MARCA.test(valor);
}

/**
 * O cabeçalho com a marca, para um pedido da página. Marca que não tem forma de marca LANÇA: a
 * página nunca manda pedido "sem marca por descuido" — a API o recusaria, mas o defeito é daqui.
 */
export function cabecalhoDaMarca(marca: string): Record<string, string> {
  if (!ehMarcaDeSessao(marca)) throw new Error('Marca de sessão inválida ao montar o pedido');
  return { [CABECALHO_DA_MARCA_DE_SESSAO]: marca };
}
