/**
 * Entrada no sistema: fala com a rota de entrada e reduz a tentativa a quatro situações.
 *
 * A API não revela se um email existe: email inexistente e senha errada têm a mesma resposta.
 * Aqui isso é mantido por construção — a recusa não carrega nada além de si mesma. O corpo da
 * resposta de erro nem é lido, então nenhum código, campo ou texto da API consegue mudar a tela.
 *
 * A indisponibilidade leva uma coisa só além de si mesma: o código de correlação, lido do
 * cabeçalho e aceito apenas no formato de código. É o que o dono da oficina informa ao suporte
 * (RG-010); sem ele, "não foi possível entrar agora" não deixa pista nenhuma para quem atende.
 * Quando a falha é do caminho — sem rede, ou a API fora do ar — não há código: nenhum registro
 * foi feito para ele apontar.
 *
 * O token não passa por aqui: a resposta o traz num cookie `HttpOnly`, que o navegador guarda e a
 * página não lê. Do corpo saem só o prazo e o idioma; qualquer outro campo é ignorado.
 */
import { idiomaDaApi, type Idioma } from '../i18n/idioma';
import { CABECALHO_DE_CORRELACAO, lerCorrelacao } from './correlacao';

/** Mesma origem da página: quem leva o pedido até a API é o servidor do frontend. */
export const CAMINHO_DA_ENTRADA = '/api/autenticacao/entrar';

/**
 * O que a entrada devolve à tela: o prazo do token e o idioma. Nenhum token — ele mora no cookie
 * `HttpOnly` que a API escreve (ADR-0021), e a página não o alcança.
 *
 * A tela não GUARDA isto em lugar nenhum: quem precisa da sessão a lê de novo, do zero, renovando
 * e perguntando à API (`sessao/ler-sessao.ts`), do mesmo jeito numa aba recarregada. Não há estado
 * de sessão em variável de módulo nem em armazenamento do navegador.
 */
export interface Sessao {
  /** Instante em que o token vence, em milissegundos desde a época. */
  readonly expiraEm: number;
  readonly idioma: Idioma;
}

export interface Credenciais {
  readonly email: string;
  readonly senha: string;
}

export type ResultadoDaEntrada =
  | { readonly situacao: 'ENTROU'; readonly sessao: Sessao }
  | { readonly situacao: 'FALTA_PREENCHER' }
  | { readonly situacao: 'RECUSADA' }
  | { readonly situacao: 'INDISPONIVEL'; readonly correlacao?: string };

export interface DependenciasDaEntrada {
  readonly buscar: typeof fetch;
  /** Milissegundos desde a época. */
  readonly agora: () => number;
}

const FALTA_PREENCHER: ResultadoDaEntrada = Object.freeze({ situacao: 'FALTA_PREENCHER' });
const RECUSADA: ResultadoDaEntrada = Object.freeze({ situacao: 'RECUSADA' });
const INDISPONIVEL: ResultadoDaEntrada = Object.freeze({ situacao: 'INDISPONIVEL' });

function lerSessao(corpo: unknown, agora: number): Sessao | null {
  if (typeof corpo !== 'object' || corpo === null) return null;
  const { expiraEmSegundos, idioma } = corpo as Record<string, unknown>;
  if (typeof expiraEmSegundos !== 'number' || !Number.isSafeInteger(expiraEmSegundos)) return null;
  if (expiraEmSegundos <= 0) return null;
  const idiomaDoUsuario = idiomaDaApi(idioma);
  if (idiomaDoUsuario === null) return null;
  return { expiraEm: agora + expiraEmSegundos * 1000, idioma: idiomaDoUsuario };
}

export async function entrar(
  credenciais: Credenciais,
  { buscar, agora }: DependenciasDaEntrada,
): Promise<ResultadoDaEntrada> {
  // Depende só do que foi digitado, nunca do que existe no banco. A senha não é aparada.
  if (credenciais.email.trim() === '' || credenciais.senha === '') return FALTA_PREENCHER;
  // O relógio é lido antes do pedido: na dúvida, o prazo da tela vence um pouco antes do cookie.
  const inicio = agora();
  try {
    const resposta = await buscar(CAMINHO_DA_ENTRADA, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: credenciais.email, senha: credenciais.senha }),
      cache: 'no-store',
      // Mesma origem, dito e não suposto: é nesta resposta que o cookie de sessão chega.
      credentials: 'same-origin',
    });
    // 400 é dado que a API recusou pelo formato, e 413 pelo tamanho. Para quem digitou, é a
    // mesma recusa.
    if ([401, 400, 413].includes(resposta.status)) return RECUSADA;
    const correlacao = lerCorrelacao(resposta.headers.get(CABECALHO_DE_CORRELACAO));
    const indisponivel: ResultadoDaEntrada =
      correlacao === undefined ? INDISPONIVEL : { situacao: 'INDISPONIVEL', correlacao };
    if (resposta.status !== 200) return indisponivel;
    // Resposta que não é JSON também é falha com código: o cabeçalho já foi lido.
    const corpo: unknown = await resposta.json().catch(() => null);
    const sessao = lerSessao(corpo, inicio);
    return sessao === null ? indisponivel : { situacao: 'ENTROU', sessao };
  } catch {
    // Sem rede. O motivo não vai para a tela.
    return INDISPONIVEL;
  }
}
