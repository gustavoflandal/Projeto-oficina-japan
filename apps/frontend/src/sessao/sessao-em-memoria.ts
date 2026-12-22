/**
 * Onde o token de acesso fica: numa variável deste módulo, na memória da aba. Em nenhum outro
 * lugar — nem localStorage, nem sessionStorage, nem cookie escrito pela página.
 *
 * Por quê: a tela é um balcão de oficina, às vezes um celular que passa de mão em mão, e o token
 * da FND-2 não pode ser revogado (LACUNA-017). O que fosse gravado no aparelho ficaria lá, válido,
 * depois de a aba fechar, e não existe rota para matá-lo. Na memória, fechar ou recarregar a aba
 * apaga o token.
 *
 * O que continua exposto: script injetado na página consegue usar o token enquanto a aba está
 * aberta (como conseguiria em qualquer armazenamento que a página lê), e quem pega o aparelho com
 * a aba aberta está dentro até o token vencer.
 *
 * [LACUNA-018: guardar a sessão fora do alcance de script pede cookie HttpOnly emitido pelo
 *  servidor, com renovação e revogação — é a mesma decisão da LACUNA-017]
 */
import type { Idioma } from '../i18n/idioma';

export interface Sessao {
  readonly tokenDeAcesso: string;
  /** Instante em que o token vence, em milissegundos desde a época. */
  readonly expiraEm: number;
  readonly idioma: Idioma;
}

let atual: Sessao | null = null;

export function guardarSessao(sessao: Sessao): void {
  // O módulo também é carregado no servidor, onde esta variável seria uma só para todos os
  // usuários. Lá o token de um apareceria para o outro.
  if (typeof window === 'undefined') {
    throw new Error('A sessão só é guardada no navegador');
  }
  atual = sessao;
}

/** A sessão, se o token ainda vale em `agora` (milissegundos desde a época). Vencida, é apagada. */
export function sessaoVigente(agora: number): Sessao | null {
  if (!Number.isSafeInteger(agora)) throw new Error('Instante inválido ao consultar a sessão');
  if (atual !== null && agora >= atual.expiraEm) atual = null;
  return atual;
}

export function esquecerSessao(): void {
  atual = null;
}
