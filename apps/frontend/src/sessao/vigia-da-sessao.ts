/**
 * O que a tela faz com os dois prazos da sessão. Contas puras; os temporizadores ficam na tela.
 *
 * São dois prazos, e a diferença importa (ADR-0021):
 * - `expiraEm`: o token em uso, de vida curta. A tela o renova sozinha, sem ninguém perceber.
 * - `terminaEm`: o teto absoluto, contado da entrada. Nenhuma renovação o empurra. Ele chega no
 *   meio do que a pessoa estiver fazendo — o balcão às 20h com um cadastro pela metade —, e por
 *   isso a tela avisa ANTES, em texto, e não perde o que foi digitado (`estado-do-painel.ts`).
 */

/**
 * Com quanta antecedência a tela começa a avisar que a sessão vai terminar.
 * [PREMISSA: quinze minutos — tempo de terminar e gravar um cadastro com o cliente esperando. O
 *  número não está no DOC-00 nem no ADR-0021]
 */
export const AVISAR_ANTES_MS = 15 * 60_000;

/** Com quanta antecedência do vencimento do token a tela pede a renovação. */
export const RENOVAR_ANTES_MS = 5 * 60_000;

/**
 * Os dois prazos vêm de pedidos diferentes, cada um com a sua leitura de relógio. Token que vence
 * a menos disto do teto já vai até o teto: renová-lo não compraria nada.
 */
const FOLGA_ENTRE_PRAZOS_MS = 10_000;

export interface Prazos {
  readonly expiraEm: number;
  readonly terminaEm: number;
}

export type EstadoDaSessao =
  | { readonly tipo: 'VIGENTE' }
  /** `minutos`: inteiro, arredondado para cima, nunca zero. */
  | { readonly tipo: 'TERMINANDO'; readonly minutos: number }
  | { readonly tipo: 'ENCERRADA' };

function exigirInstante(agora: number): void {
  if (!Number.isSafeInteger(agora)) throw new Error('Instante inválido ao vigiar a sessão');
}

/**
 * Encerrada: o teto chegou, ou o token venceu sem renovação — a aba dormiu, ou ficou sem rede.
 * Terminando: falta menos que a antecedência para o teto.
 */
export function estadoDaSessao({ expiraEm, terminaEm }: Prazos, agora: number): EstadoDaSessao {
  exigirInstante(agora);
  if (agora >= terminaEm || agora >= expiraEm) return { tipo: 'ENCERRADA' };
  const falta = terminaEm - agora;
  if (falta > AVISAR_ANTES_MS) return { tipo: 'VIGENTE' };
  return { tipo: 'TERMINANDO', minutos: Math.ceil(falta / 60_000) };
}

/** Se está na hora de trocar o token por outro. Sessão encerrada não renova: entra de novo. */
export function precisaRenovar(prazos: Prazos, agora: number): boolean {
  if (estadoDaSessao(prazos, agora).tipo === 'ENCERRADA') return false;
  if (prazos.expiraEm >= prazos.terminaEm - FOLGA_ENTRE_PRAZOS_MS) return false;
  return agora >= prazos.expiraEm - RENOVAR_ANTES_MS;
}
