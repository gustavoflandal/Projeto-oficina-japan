/**
 * O cookie em que a sessão do navegador mora (fecha a LACUNA-018).
 *
 * `HttpOnly`: script da página não lê o token, nem o injetado. `SameSite=Strict`: o navegador não
 * manda o cookie em pedido disparado por outro sítio. `Path=/` e nenhum `Domain`: vale só para o
 * endereço que o recebeu, não para os vizinhos de domínio. `Max-Age` é o prazo do token: o cookie
 * some do aparelho junto com a validade do que carrega.
 *
 * `Secure` não é decidido aqui: quem chama passa `Configuracao.cookieSeguro`.
 *
 * O que estes atributos NÃO fazem, para ninguém contar com isso:
 * - `SameSite` fala de sítio, não de origem: um endereço vizinho no mesmo domínio registrável é o
 *   "mesmo sítio" e o cookie o acompanha. Quem cobre isso é a conferência de `Origin` na guarda.
 * - Sem o prefixo `__Host-`, um vizinho de domínio consegue plantar um cookie com este nome. Por
 *   isso a leitura recusa o nome repetido em vez de escolher um.
 *   [DEBITO: o nome `oficina_sessao` veio do plano da CAD-1; `__Host-oficina_sessao` faria o
 *    navegador recusar o cookie plantado, mas exige `Secure` também no ambiente local —
 *    sessão-alvo: a de endurecimento da entrada]
 */
export const NOME_DO_COOKIE_DE_SESSAO = 'oficina_sessao';

/** As letras de um token assinado: base64url e ponto. Nada que termine valor ou linha de cookie. */
const FORMA_DE_TOKEN = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)*$/;

/**
 * O espaço que o formato do cabeçalho `Cookie` admite em volta de um par: espaço e tabulação, e só.
 * `trim()` não serve aqui: ele também tira NBSP, tabulação vertical e outros brancos do Unicode,
 * e `\u00a0oficina_sessao` — que para o navegador é OUTRO cookie — viraria a sessão.
 */
const semBrancoDeCabecalho = (texto: string): string => texto.replace(/^[ \t]+|[ \t]+$/g, '');

/** O valor do cabeçalho `Set-Cookie`. Lança sem repetir o que recebeu: é credencial. */
export function montarCookieDeSessao(
  token: string,
  validadeEmSegundos: number,
  seguro: boolean,
): string {
  if (!FORMA_DE_TOKEN.test(token)) {
    throw new Error('O valor do cookie de sessão não tem forma de token');
  }
  if (!Number.isSafeInteger(validadeEmSegundos) || validadeEmSegundos <= 0) {
    throw new Error('O prazo do cookie de sessão não é um número inteiro de segundos');
  }
  const atributos = [
    `${NOME_DO_COOKIE_DE_SESSAO}=${token}`,
    `Max-Age=${validadeEmSegundos}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (seguro) atributos.push('Secure');
  return atributos.join('; ');
}

/**
 * O valor do `Set-Cookie` que manda o navegador APAGAR o cookie de sessão: valor vazio e
 * `Max-Age=0`, com o mesmo nome, o mesmo `Path`, nenhum `Domain` e o mesmo `Secure` do cookie da
 * entrada — é por coincidirem que o navegador apaga aquele, em vez de guardar outro ao lado.
 *
 * O que isto faz e o que NÃO faz: tira o cookie DESTE navegador. Não invalida o token. A sessão
 * não tem registro no servidor (LACUNA-017), então quem copiou o token antes continua entrando com
 * ele até vencer, e pode renová-lo até o teto da sessão.
 */
export function montarCookieDeSaida(seguro: boolean): string {
  const atributos = [
    `${NOME_DO_COOKIE_DE_SESSAO}=`,
    'Max-Age=0',
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (seguro) atributos.push('Secure');
  return atributos.join('; ');
}

/**
 * O token do cookie de sessão, lido do cabeçalho `Cookie`, ou null.
 *
 * Nome repetido não vale nenhum: o navegador manda os dois sem dizer de onde cada um veio, e
 * escolher "o primeiro" deixaria quem plantou o segundo escolher a sessão. O nome é comparado
 * inteiro e com a caixa exata, tirados só o espaço e a tabulação do formato do cabeçalho: nome com
 * qualquer outro caractere em volta é outro cookie, e não conta nem como sessão nem como repetição.
 */
export function lerCookieDeSessao(cabecalho: string | undefined): string | null {
  if (cabecalho === undefined) return null;
  let achado: string | null = null;
  let vezes = 0;
  for (const par of cabecalho.split(';')) {
    const igual = par.indexOf('=');
    if (igual === -1) continue;
    if (semBrancoDeCabecalho(par.slice(0, igual)) !== NOME_DO_COOKIE_DE_SESSAO) continue;
    vezes += 1;
    achado = semBrancoDeCabecalho(par.slice(igual + 1));
  }
  if (vezes !== 1 || achado === null || !FORMA_DE_TOKEN.test(achado)) return null;
  return achado;
}
