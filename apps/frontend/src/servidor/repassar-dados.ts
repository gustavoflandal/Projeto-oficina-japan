/**
 * Leva um pedido de dado do navegador até a API, com a sessão, e traz a resposta de volta.
 *
 * ADR-0021: a conferência de origem é por rota, não por construção. Toda rota de dado deste
 * servidor passa por `repassarDados`, e é AQUI que ela é conferida, antes de qualquer trabalho —
 * antes de ler o corpo, de olhar o cookie e de chamar a API:
 * - `Origin` é OBRIGATÓRIO e tem de ser exatamente a origem pública da configuração. A entrada e
 *   a renovação aceitam pedido sem `Origin`; rota de dado, não. Toda rota daqui é POST, e
 *   navegador manda `Origin` em todo POST, inclusive da própria página. Assim a origem SEMPRE
 *   segue para a API, que a confere de novo: não existe caminho em que a conferência dela fique
 *   cega por falta do cabeçalho.
 * - `Sec-Fetch-Site`, quando vem, tem de ser `same-origin`.
 *
 * O que a conferência de origem NÃO é: autenticação. Quem monta o pedido fora do navegador
 * escreve o `Origin` que quiser; quem segura é a sessão, que a API confere.
 *
 * Só o cookie de sessão e a marca da sessão (ADR-0026) seguem para a API, e pedido sem cookie é
 * 401 aqui mesmo. Da resposta voltam a
 * situação, o corpo e a correlação. Nenhum cookie volta por aqui: quem escreve sessão é a entrada
 * e a renovação, e resposta de dado que trouxesse `Set-Cookie` não teria por que trazer.
 *
 * Todo pedido do navegador é POST com o que importa NO CORPO, mesmo quando a API é consultada por
 * GET: nome e telefone em endereço ficam em registro de proxy (DOC-02 §6, LACUNA-001), e o
 * identificador interno não aparece na barra de endereço (RG-010).
 * [DEBITO: no trecho deste servidor até a API, a busca da lista vai em `?busca=`, que é o
 *  contrato da rota `GET /clientes`. O termo é nome ou telefone de cliente, o mesmo tipo
 *  de dado que o DOC-02 §6 tirou do endereço no aviso de duplicata. Mudar pede decisão e mexe na
 *  API — sessão-alvo: a que fechar a LACUNA-001]
 *
 * RG-015 [INVIOLÁVEL]: o pedido leva o token no cookie. Nada daqui vai para o registro.
 */
import { CABECALHO_DE_CORRELACAO, lerCorrelacao } from '../entrada/correlacao';
import {
  cookieDeSessaoDoPedido,
  deOutroSitio,
  ehJson,
  marcaDeSessaoDoPedido,
  lerCorpoAteOTeto,
  recusa,
  SEM_CACHE,
  TEMPO_LIMITE_MS,
  type DependenciasDoRepasse,
} from './repassar-entrada';

/** O que se pede à API. `corpo`, quando há, vai em JSON. */
export interface PedidoParaApi {
  readonly metodo: 'GET' | 'POST' | 'PATCH';
  /** Caminho e consulta, montados pela operação a partir de valores já conferidos. */
  readonly caminho: string;
  readonly corpo?: Readonly<Record<string, unknown>>;
}

/**
 * Uma operação que o navegador pode pedir. `montar` recebe o corpo já lido como JSON e devolve o
 * pedido à API, ou null se o corpo não tem a forma da operação — campo a mais, tipo errado,
 * identificador que não é identificador. Operação sem `montar` não lê corpo nenhum.
 */
export type Operacao =
  | { readonly leCorpo: false; readonly pedido: PedidoParaApi }
  | { readonly leCorpo: true; readonly montar: (corpo: unknown) => PedidoParaApi | null };

/**
 * Em bytes. O maior corpo legítimo é o cadastro: observação de 2 000 caracteres, nome de
 * 200 e telefone de 50, a até 3 bytes por unidade e com escape de JSON. Cabe com folga.
 */
export const TETO_DO_CORPO_DE_DADO = 16_384;

/** O que a tela precisa saber da sessão: `GET /autenticacao/sessao` da API. Não tem corpo. */
export const LEITURA_DA_SESSAO: Operacao = {
  leCorpo: false,
  pedido: { metodo: 'GET', caminho: '/autenticacao/sessao' },
};

function lerJson(texto: string): { readonly valor: unknown } | null {
  try {
    return { valor: JSON.parse(texto) as unknown };
  } catch {
    return null;
  }
}

async function pedidoDaOperacao(
  requisicao: Request,
  operacao: Operacao,
): Promise<PedidoParaApi | { readonly recusado: 400 | 413 | 415 }> {
  if (!operacao.leCorpo) return operacao.pedido;
  if (!ehJson(requisicao)) return { recusado: 415 };
  const corpo = await lerCorpoAteOTeto(requisicao, TETO_DO_CORPO_DE_DADO);
  if ('recusado' in corpo) return corpo;
  const lido = lerJson(corpo.lido);
  if (lido === null) return { recusado: 400 };
  return operacao.montar(lido.valor) ?? { recusado: 400 };
}

export async function repassarDados(
  requisicao: Request,
  operacao: Operacao,
  { apiUrl, origemPublica, buscar }: DependenciasDoRepasse,
): Promise<Response> {
  try {
    // Antes de tudo. Sem `Origin` não há o que repassar para a API conferir: não segue.
    const origem = requisicao.headers.get('origin');
    if (origem === null || deOutroSitio(requisicao, origemPublica)) return recusa(403);
    const cookie = cookieDeSessaoDoPedido(requisicao);
    if (cookie === null) return recusa(401);
    const pedido = await pedidoDaOperacao(requisicao, operacao);
    if ('recusado' in pedido) return recusa(pedido.recusado);

    // Já conferida: é a origem pública. Vai junto, sempre, para a API conferir de novo.
    // E a marca da sessão que a página mandou (ADR-0026), tal qual: a API a confere contra este
    // mesmo cookie, e recusa o pedido que grava sem ela.
    const paraApi: Record<string, string> = {
      cookie,
      origin: origem,
      ...marcaDeSessaoDoPedido(requisicao),
    };
    if (pedido.corpo !== undefined) paraApi['content-type'] = 'application/json';
    const daApi = await buscar(`${apiUrl}${pedido.caminho}`, {
      method: pedido.metodo,
      headers: paraApi,
      body: pedido.corpo === undefined ? undefined : JSON.stringify(pedido.corpo),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const cabecalhos = new Headers({ ...SEM_CACHE, 'content-type': 'application/json' });
    // A correlação é o código que o dono da oficina informa ao suporte (RG-010).
    const correlacao = lerCorrelacao(daApi.headers.get(CABECALHO_DE_CORRELACAO));
    if (correlacao !== undefined) cabecalhos.set(CABECALHO_DE_CORRELACAO, correlacao);
    return new Response(await daApi.text(), { status: daApi.status, headers: cabecalhos });
  } catch {
    return recusa(502);
  }
}
