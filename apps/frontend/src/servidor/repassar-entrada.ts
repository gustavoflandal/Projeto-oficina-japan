/**
 * Leva o pedido de entrada e o de renovação do navegador até a API e traz a resposta de volta.
 *
 * A página fala só com a própria origem; o endereço da API fica no servidor. São dois caminhos
 * repassados, cada um com a sua função: não é um repasse genérico.
 *
 * RG-015 [INVIOLÁVEL]: o corpo da entrada leva a senha, e o cookie leva o token. Nada daqui vai
 * para o registro, nem em caso de falha.
 *
 * A sessão mora num cookie `HttpOnly` que a API escreve e este repasse entrega sem mexer
 * (LACUNA-018). O navegador manda cookie sozinho, inclusive em pedido disparado por outra página,
 * e a entrada passou a deixar sessão no navegador de quem a recebe. Por isso, antes de ler o
 * corpo e de chamar a API, o pedido é conferido:
 * - `Origin`, quando vem, tem de ser exatamente a origem pública da configuração;
 * - `Sec-Fetch-Site`, quando vem, tem de ser `same-origin`;
 * - na entrada, o tipo de conteúdo tem de ser `application/json`. Formulário de outra página só
 *   consegue mandar os três tipos simples, e antes eles eram reescritos para JSON aqui.
 * Pedido sem `Origin` e sem `Sec-Fetch-Site` passa: navegador manda `Origin` em todo POST que sai
 * de outra origem, e o cookie `SameSite=Strict` não acompanha pedido de outro sítio.
 *
 * O que a conferência de origem NÃO é: freio de tentativas. Quem monta o pedido fora do navegador
 * escreve o `Origin` que quiser, ou nenhum.
 *
 * A entrada não tem autenticação — é a porta de entrada. Por isso o corpo nunca é lido inteiro
 * antes de se saber o tamanho: o que passa do teto é recusado pelo tamanho declarado, sem ler, e a
 * leitura conta os bytes e desiste no pedaço que passa do teto. O teto protege a memória deste
 * servidor; também não é freio de tentativas.
 *
 * [DEBITO: LACUNA-014 — a API vê todos os pedidos de entrada vindos deste servidor: o endereço de
 *  quem pediu não segue adiante. O freio de tentativas por origem terá de ser feito aqui, ou este
 *  repasse terá de levar o endereço à API de um jeito que ela possa confiar — sessão-alvo: a de
 *  endurecimento da autenticação, antes da ASS-1]
 * A MARCA DA SESSÃO (ADR-0026). Toda rota que leva o cookie à API leva junto, tal qual, a marca que
 * a página mandou no cabeçalho — a renovação, a saída e as de dado. Este servidor NÃO a confere e
 * não a emite: é só repasse, como o ADR-0021 o fez. Quem confere é a API, contra o cookie do mesmo
 * pedido, e ela recusa o pedido que grava sem marca. Rota daqui que esquecesse de repassar faria
 * toda gravação por ela ser recusada — visível, ao contrário da origem —, e `app/api/rotas.spec.ts`
 * prova o repasse rota a rota. A entrada não leva marca: não tem sessão.
 *
 * As rotas de dado (CAD-1, Task 7) moram em `repassar-dados.ts` e usam as conferências daqui, que
 * por isso são exportadas; a saída mora em `repassar-saida.ts`. A prova de que NENHUMA rota escapa é `app/api/rotas.spec.ts`: ele acha
 * as rotas no disco e reprova a que não tiver prova de conferência e de repasse da origem.
 */
import { CABECALHO_DE_CORRELACAO, lerCorrelacao } from '../entrada/correlacao';
import { CABECALHO_DA_MARCA_DE_SESSAO, ehMarcaDeSessao } from '../sessao/marca-da-sessao';

export interface DependenciasDoRepasse {
  readonly apiUrl: string;
  /** A origem em que o navegador vê o sistema, como vem da configuração. */
  readonly origemPublica: string;
  readonly buscar: typeof fetch;
}

export const COOKIE_DE_SESSAO = 'oficina_sessao';
/** As letras de um token assinado: base64url e ponto. */
const FORMA_DE_TOKEN = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)*$/;

/**
 * Em bytes. Email e senha têm teto de 200 caracteres cada na API; o que passa disto não é
 * entrada.
 */
const TAMANHO_MAXIMO_DO_CORPO = 4096;
/** Mesmo teto de resposta da API. */
export const TEMPO_LIMITE_MS = 15_000;

export const SEM_CACHE = { 'cache-control': 'no-store' };

export const recusa = (situacao: number): Response =>
  new Response(null, { status: situacao, headers: SEM_CACHE });

export type Corpo = { readonly lido: string } | { readonly recusado: 400 | 413 };

/**
 * Se o pedido veio de outro lugar que não a própria página do sistema. Comparação exata: sem
 * lista, sem curinga, sem "termina com". Um cabeçalho bom não compensa o outro ruim.
 */
export function deOutroSitio(requisicao: Request, origemPublica: string): boolean {
  const origem = requisicao.headers.get('origin');
  if (origem !== null && origem !== origemPublica) return true;
  const sitio = requisicao.headers.get('sec-fetch-site');
  return sitio !== null && sitio !== 'same-origin';
}

export function ehJson(requisicao: Request): boolean {
  const tipo = requisicao.headers.get('content-type');
  if (tipo === null) return false;
  return tipo.split(';')[0]!.trim().toLowerCase() === 'application/json';
}

/**
 * Só espaço e tabulação, que são do formato do cabeçalho. `trim()` tiraria também NBSP e outros
 * brancos do Unicode, e `\u00a0oficina_sessao` — outro cookie, para o navegador — seguiria para a
 * API já com o nome da sessão.
 */
const semBrancoDeCabecalho = (texto: string): string => texto.replace(/^[ \t]+|[ \t]+$/g, '');

/**
 * O cookie de sessão que o navegador mandou, pronto para seguir à API, ou null. Os outros cookies
 * não seguem. Repetido não vale nenhum: não há como saber qual é o do servidor.
 */
export function cookieDeSessaoDoPedido(requisicao: Request): string | null {
  const cabecalho = requisicao.headers.get('cookie');
  if (cabecalho === null) return null;
  const valores: string[] = [];
  for (const par of cabecalho.split(';')) {
    const igual = par.indexOf('=');
    if (igual === -1 || semBrancoDeCabecalho(par.slice(0, igual)) !== COOKIE_DE_SESSAO) continue;
    valores.push(semBrancoDeCabecalho(par.slice(igual + 1)));
  }
  const valor = valores[0];
  if (valores.length !== 1 || valor === undefined || !FORMA_DE_TOKEN.test(valor)) return null;
  return `${COOKIE_DE_SESSAO}=${valor}`;
}

/**
 * A marca da sessão que a página mandou (ADR-0026), como cabeçalho pronto para seguir à API: um,
 * ou nenhum. Só segue o que tem forma de marca — nada de valor livre da página em cabeçalho para a
 * API. Sem marca, nada segue, e NÃO se inventa uma: a API recusa o pedido que grava sem ela.
 */
export function marcaDeSessaoDoPedido(requisicao: Request): Record<string, string> {
  const marca = requisicao.headers.get(CABECALHO_DA_MARCA_DE_SESSAO);
  return ehMarcaDeSessao(marca) ? { [CABECALHO_DA_MARCA_DE_SESSAO]: marca } : {};
}

/**
 * O `Set-Cookie` de sessão que a API escreveu, inteiro, ou null se ela não escreveu exatamente um
 * com a forma combinada: `HttpOnly`, `SameSite=Strict`, `Path=/` e nenhum `Domain`. O `Secure` é
 * decisão da API, pelo ambiente dela, e atravessa como veio. Cookie de outro nome não atravessa.
 */
function cookieDeSessaoDaApi(daApi: Response): string | null {
  const deSessao = daApi.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith(`${COOKIE_DE_SESSAO}=`));
  const cookie = deSessao[0];
  if (deSessao.length !== 1 || cookie === undefined) return null;
  const [par, ...resto] = cookie.split(';');
  if (!FORMA_DE_TOKEN.test(par!.slice(COOKIE_DE_SESSAO.length + 1))) return null;
  const atributos = resto.map((atributo) => atributo.trim().toLowerCase());
  const tem = (atributo: string): boolean => atributos.includes(atributo);
  if (!tem('httponly') || !tem('samesite=strict') || !tem('path=/')) return null;
  if (atributos.some((atributo) => atributo.startsWith('domain'))) return null;
  return cookie;
}

/**
 * Chama a API e monta a resposta para o navegador. Só a situação, o corpo, a correlação e — em
 * resposta 200 — o cookie de sessão voltam. Nenhum outro cabeçalho da API atravessa.
 *
 * 200 sem o cookie de sessão na forma combinada vira 502: entregá-lo seria dizer à tela que há
 * sessão quando o navegador não ficou com nenhuma, ou ficou com uma mal guardada.
 */
async function chamarApi(
  requisicao: Request,
  { apiUrl, buscar }: DependenciasDoRepasse,
  caminho: string,
  enviar: { readonly cabecalhos: Record<string, string>; readonly corpo?: string },
): Promise<Response> {
  const paraApi = { ...enviar.cabecalhos };
  // Já conferida: se veio, é a origem pública. Vai junto para a API conferir de novo.
  const origem = requisicao.headers.get('origin');
  if (origem !== null) paraApi.origin = origem;
  const daApi = await buscar(`${apiUrl}${caminho}`, {
    method: 'POST',
    headers: paraApi,
    body: enviar.corpo,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });
  const cabecalhos = new Headers({ ...SEM_CACHE, 'content-type': 'application/json' });
  // A correlação é o código que o dono da oficina informa ao suporte (RG-010).
  const correlacao = lerCorrelacao(daApi.headers.get(CABECALHO_DE_CORRELACAO));
  if (correlacao !== undefined) cabecalhos.set(CABECALHO_DE_CORRELACAO, correlacao);
  if (daApi.status === 200) {
    const cookie = cookieDeSessaoDaApi(daApi);
    if (cookie === null) return recusa(502);
    cabecalhos.append('set-cookie', cookie);
  }
  return new Response(await daApi.text(), { status: daApi.status, headers: cabecalhos });
}

/**
 * Lê o corpo sem nunca guardar mais que o teto. O tamanho declarado é conferido antes, para
 * recusar sem ler; mas ele pode mentir ou faltar, então quem decide é a contagem.
 */
export async function lerCorpoAteOTeto(
  requisicao: Request,
  teto: number = TAMANHO_MAXIMO_DO_CORPO,
): Promise<Corpo> {
  const declarado = requisicao.headers.get('content-length');
  if (declarado !== null) {
    if (!/^\d{1,15}$/.test(declarado)) return { recusado: 400 };
    if (Number(declarado) > teto) return { recusado: 413 };
  }
  if (requisicao.body === null) return { lido: '' };
  const leitor = requisicao.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > teto) {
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
  dependencias: DependenciasDoRepasse,
): Promise<Response> {
  try {
    if (deOutroSitio(requisicao, dependencias.origemPublica)) return recusa(403);
    if (!ehJson(requisicao)) return recusa(415);
    const corpo = await lerCorpoAteOTeto(requisicao);
    if ('recusado' in corpo) return recusa(corpo.recusado);
    // Nada de cookie nem de autorização de quem pediu segue adiante: a entrada não tem sessão.
    return await chamarApi(requisicao, dependencias, '/autenticacao/entrar', {
      cabecalhos: { 'content-type': 'application/json' },
      corpo: corpo.lido,
    });
  } catch {
    return recusa(502);
  }
}

/**
 * Renovação: só o cookie de sessão e a marca da sessão (ADR-0026) seguem para a API. O corpo do pedido não é lido — a renovação
 * não tem corpo — e pedido sem um cookie de sessão é 401 aqui mesmo, sem chamar a API.
 */
export async function repassarRenovacao(
  requisicao: Request,
  dependencias: DependenciasDoRepasse,
): Promise<Response> {
  try {
    if (deOutroSitio(requisicao, dependencias.origemPublica)) return recusa(403);
    const cookie = cookieDeSessaoDoPedido(requisicao);
    if (cookie === null) return recusa(401);
    // Com a marca da sessão que a página mandou: renovar grava cookie, e a API a exige.
    return await chamarApi(requisicao, dependencias, '/autenticacao/renovar', {
      cabecalhos: { cookie, ...marcaDeSessaoDoPedido(requisicao) },
    });
  } catch {
    return recusa(502);
  }
}
