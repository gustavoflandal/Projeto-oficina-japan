/**
 * Leva o pedido de entrada do navegador até a API e traz a resposta de volta, sem mexer.
 *
 * A página fala só com a própria origem; o endereço da API fica no servidor. Este é o único
 * caminho repassado: não é um repasse genérico.
 *
 * RG-015 [INVIOLÁVEL]: o corpo leva a senha e a resposta leva o token. Nada daqui vai para o
 * registro, nem em caso de falha.
 *
 * A rota não tem autenticação — é a porta de entrada. Por isso o corpo nunca é lido inteiro antes
 * de se saber o tamanho: o que passa do teto é recusado pelo tamanho declarado, sem ler, e a
 * leitura conta os bytes e desiste no pedaço que passa do teto.
 *
 * [DEBITO: LACUNA-014 — a API vê todos os pedidos de entrada vindos deste servidor: o endereço de
 *  quem pediu não segue adiante. O freio de tentativas por origem terá de ser feito aqui, ou este
 *  repasse terá de levar o endereço à API de um jeito que ela possa confiar — sessão-alvo: a de
 *  endurecimento da autenticação, antes da ASS-1]
 * [DEBITO: LACUNA-018 — o repasse aceita pedido de qualquer origem (não confere Origin nem
 *  Sec-Fetch-Site) e com qualquer tipo de conteúdo. Hoje a resposta não cria cookie, então pedido
 *  forjado de outra página não ganha nada; passa a importar quando a sessão for para cookie —
 *  sessão-alvo: a que decidir a LACUNA-018]
 */
import { CABECALHO_DE_CORRELACAO, lerCorrelacao } from '../entrada/correlacao';

export interface DependenciasDoRepasse {
  readonly apiUrl: string;
  readonly buscar: typeof fetch;
}

/**
 * Em bytes. Email e senha têm teto de 200 caracteres cada na API; o que passa disto não é
 * entrada.
 */
const TAMANHO_MAXIMO_DO_CORPO = 4096;
/** Mesmo teto de resposta da API. */
const TEMPO_LIMITE_MS = 15_000;

const SEM_CACHE = { 'cache-control': 'no-store' };

const recusa = (situacao: number): Response =>
  new Response(null, { status: situacao, headers: SEM_CACHE });

type Corpo = { readonly lido: string } | { readonly recusado: 400 | 413 };

/**
 * Lê o corpo sem nunca guardar mais que o teto. O tamanho declarado é conferido antes, para
 * recusar sem ler; mas ele pode mentir ou faltar, então quem decide é a contagem.
 */
async function lerCorpoAteOTeto(requisicao: Request): Promise<Corpo> {
  const declarado = requisicao.headers.get('content-length');
  if (declarado !== null) {
    if (!/^\d{1,15}$/.test(declarado)) return { recusado: 400 };
    if (Number(declarado) > TAMANHO_MAXIMO_DO_CORPO) return { recusado: 413 };
  }
  if (requisicao.body === null) return { lido: '' };
  const leitor = requisicao.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > TAMANHO_MAXIMO_DO_CORPO) {
      // Solta o que já foi lido e avisa a origem do fluxo de que ninguém vai ler o resto.
      pedacos.length = 0;
      await leitor.cancel().catch(() => undefined);
      return { recusado: 413 };
    }
    pedacos.push(value);
  }
  const bytes = new Uint8Array(total);
  let posicao = 0;
  for (const pedaco of pedacos) {
    bytes.set(pedaco, posicao);
    posicao += pedaco.byteLength;
  }
  return { lido: new TextDecoder().decode(bytes) };
}

export async function repassarEntrada(
  requisicao: Request,
  { apiUrl, buscar }: DependenciasDoRepasse,
): Promise<Response> {
  try {
    const corpo = await lerCorpoAteOTeto(requisicao);
    if ('recusado' in corpo) return recusa(corpo.recusado);
    const daApi = await buscar(`${apiUrl}/autenticacao/entrar`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: corpo.lido,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    // Só a situação, o corpo e a correlação voltam. Nenhum outro cabeçalho da API atravessa.
    const cabecalhos: Record<string, string> = { ...SEM_CACHE, 'content-type': 'application/json' };
    // A correlação é o código que o dono da oficina informa ao suporte (RG-010).
    const correlacao = lerCorrelacao(daApi.headers.get(CABECALHO_DE_CORRELACAO));
    if (correlacao !== undefined) cabecalhos[CABECALHO_DE_CORRELACAO] = correlacao;
    return new Response(await daApi.text(), { status: daApi.status, headers: cabecalhos });
  } catch {
    return recusa(502);
  }
}
