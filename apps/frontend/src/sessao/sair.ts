/**
 * Sair: pede à API que apague o cookie de sessão deste navegador.
 *
 * O LIMITE, escrito onde quem mexer na tela encontra: sair tira o cookie DESTE navegador, e é o
 * que basta para o balcão — quem pegar a máquina depois não tem cookie nenhum. NÃO invalida o
 * token: a sessão não tem registro no servidor (LACUNA-017), e quem o tiver copiado antes continua
 * entrando com ele até vencer. A tela não promete mais que isto.
 *
 * Outras abas do mesmo navegador não são avisadas na hora: a que estiver aberta descobre no
 * próximo passo do relógio, ou ao voltar o foco, quando confere a sessão (ADR-0026).
 *
 * Sair grava cookie, então a API exige a marca da sessão (ADR-0026): uma aba só encerra a sessão
 * que é a DELA. A aba que ficou com a sessão de antes não desloga quem entrou depois — a saída
 * dela devolve `TROCADA`, e quem chama a trata como sessão que acabou nesta aba.
 *
 * A página não apaga o cookie por conta própria — ele é `HttpOnly`, e ela não o alcança.
 */
import { lerSessao, type DependenciasDaSessao } from './ler-sessao';
import { cabecalhoDaMarca } from './marca-da-sessao';

/** Mesma origem da página: quem leva o pedido até a API é o servidor do frontend. */
export const CAMINHO_DA_SAIDA = '/api/autenticacao/sair';

/** `INDISPONIVEL`: não dá para afirmar que saiu. O cookie pode continuar no navegador. */
export type ResultadoDoPedidoDeSair = 'SAIU' | 'INDISPONIVEL';

/**
 * `TROCADA`: a sessão que está no navegador NÃO é a desta aba — outra pessoa entrou por fora. A
 * aba não saiu de nada, e não desloga ninguém: a sessão DELA já não existe neste navegador.
 */
export type ResultadoDaSaida = ResultadoDoPedidoDeSair | 'TROCADA';

/**
 * 204 é saída. 401 também: quem não tem sessão já está fora. Qualquer outra resposta, e a falta
 * de rede, NÃO são saída — fingir que saiu deixaria a sessão aberta na máquina do balcão.
 */
export async function sair(
  { buscar }: Pick<DependenciasDaSessao, 'buscar'>,
  marca: string,
): Promise<ResultadoDoPedidoDeSair> {
  // Fora do `try`: marca sem forma de marca é defeito de quem chamou, não falta de rede.
  const comMarca = cabecalhoDaMarca(marca);
  try {
    const resposta = await buscar(CAMINHO_DA_SAIDA, {
      method: 'POST',
      headers: comMarca,
      cache: 'no-store',
      credentials: 'same-origin',
    });
    return resposta.status === 204 || resposta.status === 401 ? 'SAIU' : 'INDISPONIVEL';
  } catch {
    return 'INDISPONIVEL';
  }
}

/**
 * Sai e CONFERE, lendo a sessão: só é saída se a leitura disser que não há mais nenhuma.
 *
 * A conferência existe por uma corrida de verdade: uma renovação pedida um instante antes de sair
 * pode ser respondida DEPOIS, e a resposta dela grava um cookie novo e válido por cima do que a
 * saída apagou. A tela diria "saiu" com a sessão aberta. Quem chama também para de renovar antes
 * de sair (`controle-do-painel.ts`); isto é a segunda rede, e pega a renovação de outra aba.
 *
 * A mesma leitura diz de QUEM é a sessão que sobrou (ADR-0026). Se é a desta aba, a saída não
 * aconteceu: `INDISPONIVEL`. Se é OUTRA — a aba foi esquecida, e a API recusou a saída dela com
 * 401, que aqui se lê como "já está fora" —, é `TROCADA`. Quem decide é a marca lida agora, e não
 * o texto da recusa.
 */
export async function sairEConferir(
  dependencias: DependenciasDaSessao,
  marca: string,
): Promise<ResultadoDaSaida> {
  if ((await sair(dependencias, marca)) !== 'SAIU') return 'INDISPONIVEL';
  const lida = await lerSessao(dependencias);
  if (lida.situacao === 'ENCERRADA') return 'SAIU';
  if (lida.situacao === 'LIDA' && lida.marca !== marca) return 'TROCADA';
  return 'INDISPONIVEL';
}
