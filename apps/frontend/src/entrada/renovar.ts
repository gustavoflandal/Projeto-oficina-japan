/**
 * Renovação da sessão: troca o cookie por outro de prazo cheio e devolve só o prazo novo.
 *
 * A página manda o pedido e a marca da sessão em que a aba abriu (ADR-0026): o cookie `HttpOnly`
 * vai sozinho, e ela não o lê. Renovar grava cookie, então a API exige a marca: a aba que ficou com
 * a sessão de antes não renova a sessão de quem entrou depois — recebe 401, como sessão encerrada.
 * A marca não muda com a renovação: ela é da sessão, não do token.
 *
 * Três situações, e a diferença entre as duas últimas importa: só o 401 diz que a sessão acabou.
 * Falha do caminho não desloga ninguém — a tela tenta de novo enquanto o prazo que conhece valer.
 */

import { cabecalhoDaMarca } from '../sessao/marca-da-sessao';

/** Mesma origem da página: quem leva o pedido até a API é o servidor do frontend. */
export const CAMINHO_DA_RENOVACAO = '/api/autenticacao/renovar';

export type ResultadoDaRenovacao =
  /** `expiraEm`: instante do vencimento novo, em milissegundos desde a época. */
  | { readonly situacao: 'RENOVADA'; readonly expiraEm: number }
  | { readonly situacao: 'ENCERRADA' }
  | { readonly situacao: 'INDISPONIVEL' };

export interface DependenciasDaRenovacao {
  readonly buscar: typeof fetch;
  /** Milissegundos desde a época. */
  readonly agora: () => number;
}

const ENCERRADA: ResultadoDaRenovacao = Object.freeze({ situacao: 'ENCERRADA' });
const INDISPONIVEL: ResultadoDaRenovacao = Object.freeze({ situacao: 'INDISPONIVEL' });

export async function renovarSessao(
  { buscar, agora }: DependenciasDaRenovacao,
  marca: string,
): Promise<ResultadoDaRenovacao> {
  // Antes de tudo, e fora do `try`: marca sem forma de marca é defeito de quem chamou, não rede.
  const comMarca = cabecalhoDaMarca(marca);
  // O relógio é lido antes do pedido: na dúvida, o prazo da tela vence um pouco antes do cookie.
  const inicio = agora();
  try {
    const resposta = await buscar(CAMINHO_DA_RENOVACAO, {
      method: 'POST',
      headers: comMarca,
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (resposta.status === 401) return ENCERRADA;
    if (resposta.status !== 200) return INDISPONIVEL;
    const corpo: unknown = await resposta.json().catch(() => null);
    if (typeof corpo !== 'object' || corpo === null) return INDISPONIVEL;
    const { expiraEmSegundos } = corpo as Record<string, unknown>;
    if (typeof expiraEmSegundos !== 'number' || !Number.isSafeInteger(expiraEmSegundos)) {
      return INDISPONIVEL;
    }
    if (expiraEmSegundos <= 0) return INDISPONIVEL;
    return { situacao: 'RENOVADA', expiraEm: inicio + expiraEmSegundos * 1000 };
  } catch {
    // Sem rede. O motivo não vai para a tela.
    return INDISPONIVEL;
  }
}
