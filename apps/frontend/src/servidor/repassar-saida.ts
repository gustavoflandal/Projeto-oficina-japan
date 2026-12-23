/**
 * Leva o pedido de sair do navegador até a API e traz de volta o cookie de saída.
 *
 * Conferido como rota de dado (ADR-0021): `Origin` obrigatório e igual à origem pública, e
 * `Sec-Fetch-Site`, quando vem, `same-origin` — outra página não desloga ninguém. Só o cookie de
 * sessão e a marca da sessão (ADR-0026) seguem, com a origem, para a API conferir de novo. O corpo
 * não é lido: sair não tem corpo.
 *
 * Da resposta 204 volta UM cabeçalho da API: o `Set-Cookie` de saída, e só na forma combinada —
 * este nome, valor vazio, `Max-Age=0`, `Path=/`, `HttpOnly`, `SameSite=Strict`, nenhum `Domain`. O
 * `Secure` é da API e atravessa como veio. 204 sem ele vira 502: dizer à tela que saiu com o
 * cookie ainda no navegador seria mentir, e é o tipo de falha que ninguém vê.
 *
 * O LIMITE: isto tira o cookie deste navegador. Não invalida o token — a sessão não tem registro
 * no servidor (LACUNA-017). Ver `sair` em backend/src/seguranca/autenticacao.controller.ts.
 *
 * RG-015 [INVIOLÁVEL]: o pedido leva o token no cookie. Nada daqui vai para o registro.
 */
import { CABECALHO_DE_CORRELACAO, lerCorrelacao } from '../entrada/correlacao';
import {
  COOKIE_DE_SESSAO,
  cookieDeSessaoDoPedido,
  deOutroSitio,
  marcaDeSessaoDoPedido,
  recusa,
  SEM_CACHE,
  TEMPO_LIMITE_MS,
  type DependenciasDoRepasse,
} from './repassar-entrada';

/**
 * O `Set-Cookie` de saída que a API escreveu, inteiro, ou null se ela não escreveu exatamente um
 * com a forma combinada. Cookie de outro nome não conta nem atravessa.
 */
function cookieDeSaidaDaApi(daApi: Response): string | null {
  const deSessao = daApi.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith(`${COOKIE_DE_SESSAO}=`));
  const cookie = deSessao[0];
  if (deSessao.length !== 1 || cookie === undefined) return null;
  const [par, ...resto] = cookie.split(';');
  // Valor vazio: cookie com token dentro é entrada, não saída.
  if (par !== `${COOKIE_DE_SESSAO}=`) return null;
  const atributos = resto.map((atributo) => atributo.trim().toLowerCase());
  const tem = (atributo: string): boolean => atributos.includes(atributo);
  if (!tem('max-age=0') || !tem('httponly') || !tem('samesite=strict') || !tem('path=/')) {
    return null;
  }
  if (atributos.some((atributo) => atributo.startsWith('domain'))) return null;
  return cookie;
}

export async function repassarSaida(
  requisicao: Request,
  { apiUrl, origemPublica, buscar }: DependenciasDoRepasse,
): Promise<Response> {
  try {
    const origem = requisicao.headers.get('origin');
    if (origem === null || deOutroSitio(requisicao, origemPublica)) return recusa(403);
    // Sem cookie de sessão não há de que sair: 401, como a API responderia.
    const cookie = cookieDeSessaoDoPedido(requisicao);
    if (cookie === null) return recusa(401);
    const daApi = await buscar(`${apiUrl}/autenticacao/sair`, {
      method: 'POST',
      // Com a marca da sessão que a página mandou (ADR-0026): a aba só sai da sessão que é dela.
      headers: { cookie, origin: origem, ...marcaDeSessaoDoPedido(requisicao) },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const cabecalhos = new Headers(SEM_CACHE);
    const correlacao = lerCorrelacao(daApi.headers.get(CABECALHO_DE_CORRELACAO));
    if (correlacao !== undefined) cabecalhos.set(CABECALHO_DE_CORRELACAO, correlacao);
    if (daApi.status === 204) {
      const saida = cookieDeSaidaDaApi(daApi);
      if (saida === null) return recusa(502);
      cabecalhos.append('set-cookie', saida);
      return new Response(null, { status: 204, headers: cabecalhos });
    }
    cabecalhos.set('content-type', 'application/json');
    return new Response(await daApi.text(), { status: daApi.status, headers: cabecalhos });
  } catch {
    return recusa(502);
  }
}
