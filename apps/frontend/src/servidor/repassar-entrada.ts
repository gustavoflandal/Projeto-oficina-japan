/**
 * Leva o pedido de entrada do navegador até a API e traz a resposta de volta, sem mexer.
 *
 * A página fala só com a própria origem; o endereço da API fica no servidor. Este é o único
 * caminho repassado: não é um repasse genérico.
 *
 * RG-015 [INVIOLÁVEL]: o corpo leva a senha e a resposta leva o token. Nada daqui vai para o
 * registro, nem em caso de falha.
 */
export interface DependenciasDoRepasse {
  readonly apiUrl: string;
  readonly buscar: typeof fetch;
}

/** Email e senha têm teto de 200 caracteres cada na API; o que passa disto não é entrada. */
const TAMANHO_MAXIMO_DO_CORPO = 4096;
/** Mesmo teto de resposta da API. */
const TEMPO_LIMITE_MS = 15_000;

const SEM_CACHE = { 'cache-control': 'no-store' };

export async function repassarEntrada(
  requisicao: Request,
  { apiUrl, buscar }: DependenciasDoRepasse,
): Promise<Response> {
  try {
    const corpo = await requisicao.text();
    if (corpo.length > TAMANHO_MAXIMO_DO_CORPO) {
      return new Response(null, { status: 400, headers: SEM_CACHE });
    }
    const daApi = await buscar(`${apiUrl}/autenticacao/entrar`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: corpo,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    // Só a situação e o corpo voltam. Cabeçalho da API não atravessa.
    return new Response(await daApi.text(), {
      status: daApi.status,
      headers: { ...SEM_CACHE, 'content-type': 'application/json' },
    });
  } catch {
    return new Response(null, { status: 502, headers: SEM_CACHE });
  }
}
