/**
 * O que a aba sabe da sessão: quando ela vence e em que idioma o usuário lê. Mais nada.
 *
 * O token não fica aqui, nem em lugar nenhum que a página alcance: a sessão mora num cookie
 * `HttpOnly` que a API escreve e o navegador manda sozinho (fecha a LACUNA-018). Script da página,
 * inclusive o injetado, não consegue lê-lo. O prazo serve para a tela saber quando pedir renovação
 * (`entrada/renovar.ts`).
 *
 * O que mudou de lugar, e não sumiu:
 * - Recarregar a página apaga esta memória, mas não a sessão. A aba recarregada não sabe o prazo
 *   nem o idioma até perguntar: renovar devolve o prazo, e `ler-sessao.ts` lê o idioma, o papel e
 *   o fim da sessão. É assim que a tela de clientes abre, recarregada ou não.
 * - O cookie fica no aparelho até vencer. Fechar a aba não encerra mais a sessão, e a página não
 *   consegue apagar um cookie `HttpOnly`.
 *   [DEBITO: não existe rota de sair. Num celular que passa de mão em mão, quem pega o aparelho
 *    está dentro enquanto o cookie valer, e nada na tela o apaga. A Task 7 da CAD-1 entregou a
 *    primeira tela depois da entrada SEM botão de sair, porque a rota não existe na API e botão
 *    que só trocasse de tela fingiria que saiu — sessão-alvo: a de endurecimento da entrada,
 *    junto com a revogação da LACUNA-017, antes da ASS-1]
 * - Script injetado não lê o token, mas ainda faz pedidos com a sessão enquanto a aba está aberta.
 */
import type { Idioma } from '../i18n/idioma';

export interface Sessao {
  /** Instante em que a sessão vence, em milissegundos desde a época. */
  readonly expiraEm: number;
  readonly idioma: Idioma;
}

let atual: Sessao | null = null;

export function guardarSessao(sessao: Sessao): void {
  // O módulo também é carregado no servidor, onde esta variável seria uma só para todos os
  // usuários. Lá o prazo e o idioma de um apareceriam para o outro.
  if (typeof window === 'undefined') {
    throw new Error('A sessão só é guardada no navegador');
  }
  if (!Number.isSafeInteger(sessao.expiraEm)) throw new Error('Prazo inválido ao guardar a sessão');
  // Só os dois campos são copiados: o que vier a mais no objeto — um token, por descuido — não
  // fica ao alcance da página.
  atual = { expiraEm: sessao.expiraEm, idioma: sessao.idioma };
}

/** A sessão, se ainda vale em `agora` (milissegundos desde a época). Vencida, é apagada. */
export function sessaoVigente(agora: number): Sessao | null {
  if (!Number.isSafeInteger(agora)) throw new Error('Instante inválido ao consultar a sessão');
  if (atual !== null && agora >= atual.expiraEm) atual = null;
  return atual;
}

export function esquecerSessao(): void {
  atual = null;
}
