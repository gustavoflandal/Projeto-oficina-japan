/**
 * A marca da sessão (ADR-0026): o que a página devolve em cabeçalho, a cada pedido que grava, para
 * dizer DE QUE SESSÃO ela acha que é. A guarda recusa quando a marca do cabeçalho não é a do cookie
 * que veio junto.
 *
 * O furo que isto fecha é entre oficinas, e não é do banco. A aba deixada aberta não lê o cookie —
 * ele é `HttpOnly` (ADR-0021) — e não fica sabendo que a sessão do navegador mudou. Ao gravar, o
 * navegador manda o cookie NOVO: o cadastro digitado na oficina A chegaria com credencial válida
 * da oficina B e seria gravado na B, corretamente para a RLS. Só quem enxerga o cookie sabe que a
 * sessão do navegador deixou de ser a da aba, e quem enxerga o cookie é a API.
 *
 * DERIVADA, NÃO GUARDADA. A marca sai do token: usuário, oficina e início da sessão (`ini`). Não
 * há tabela, nada para invalidar, nada que expire sozinho. A renovação copia o `ini`, então a marca
 * atravessa a sessão inteira; outra entrada — de outra pessoa, de outra oficina, ou da mesma
 * pessoa de novo — tem outro `ini`, ou outro dono, e portanto outra marca.
 * O `ini` é em segundos: duas entradas do MESMO usuário na MESMA oficina dentro do mesmo segundo
 * têm a mesma marca. Não há o que proteger aí: é a mesma pessoa na mesma oficina.
 *
 * NÃO É CREDENCIAL E NÃO AUTORIZA NADA. Quem autoriza é o cookie, e o papel continua saindo do
 * banco a cada pedido (RG-016 [INVIOLÁVEL]). A marca só pode RECUSAR: pedido com a marca certa e
 * sem cookie válido é 401 como sempre foi, e nenhum caminho daqui devolve acesso.
 *
 * A forma. HMAC-SHA256 com o segredo do token, sobre um texto com prefixo próprio. É resumo com
 * chave, e não a concatenação dos três valores, porque a página a lê e a devolve: identificador
 * interno não vai para a página (RG-010), e sem a chave ninguém a calcula de fora. O prefixo e os
 * separadores têm caracteres que o texto assinado de um token (`base64url.base64url`) nunca tem,
 * então uma marca nunca serve de assinatura de token, nem o contrário.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Acesso } from './token';

/** O cabeçalho em que a página devolve a marca. Minúsculo, como o Node entrega os cabeçalhos. */
export const CABECALHO_DA_MARCA_DE_SESSAO = 'x-oficina-sessao';

/** 32 bytes em base64url, sem preenchimento: 43 letras. O que não tem esta cara não é marca. */
const FORMA_DE_MARCA = /^[A-Za-z0-9_-]{43}$/;

const PREFIXO = 'oficina:marca-de-sessao:v1';

/** De que sessão é o token: quem, em que oficina, e quando entrou (segundos desde a época). */
export interface SessaoDoToken {
  readonly acesso: Acesso;
  readonly iniciadaEm: number;
}

export function marcaDaSessao({ acesso, iniciadaEm }: SessaoDoToken, segredo: string): string {
  // Segredo vazio assinaria com chave que todo mundo conhece. A configuração já o recusa na
  // subida; aqui é para a marca não nascer fraca por outro caminho.
  if (segredo === '') throw new Error('Segredo ausente ao derivar a marca da sessão');
  if (!Number.isSafeInteger(iniciadaEm) || iniciadaEm <= 0) {
    throw new Error('Início de sessão inválido ao derivar a marca da sessão');
  }
  return createHmac('sha256', segredo)
    .update(`${PREFIXO}\n${acesso.empresaId}\n${acesso.usuarioId}\n${String(iniciadaEm)}`)
    .digest('base64url');
}

/**
 * Se o que veio no cabeçalho é a marca esperada. NEGA POR OMISSÃO: cabeçalho ausente, repetido (o
 * Node junta os valores com vírgula, e o Express pode entregar lista), vazio ou de outra forma não
 * confere. Não existe valor que confira "por falta de marca".
 *
 * A comparação é em tempo constante por higiene, não porque a marca seja segredo de quem tem o
 * cookie: custa nada, e evita discutir o que um medidor de tempo aprenderia.
 */
export function marcaConfere(recebida: unknown, esperada: string): boolean {
  if (!FORMA_DE_MARCA.test(esperada)) {
    throw new Error('A marca esperada da sessão não tem forma de marca');
  }
  if (typeof recebida !== 'string' || !FORMA_DE_MARCA.test(recebida)) return false;
  return timingSafeEqual(Buffer.from(recebida, 'ascii'), Buffer.from(esperada, 'ascii'));
}

/**
 * Se o pedido tem de trazer a marca. Lista do que NÃO precisa, e não do que precisa: só leitura —
 * `GET`, e `HEAD`, que o Express atende com a rota de `GET`. Todo outro método grava, ou pode
 * gravar, e método que ninguém previu cai do lado que exige.
 */
export function exigeMarcaDeSessao(metodo: unknown): boolean {
  return metodo !== 'GET' && metodo !== 'HEAD';
}
