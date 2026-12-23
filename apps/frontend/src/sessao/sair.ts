/**
 * Sair: pede à API que apague o cookie de sessão deste navegador.
 *
 * O LIMITE, escrito onde quem mexer na tela encontra: sair tira o cookie DESTE navegador, e é o
 * que basta para o balcão — quem pegar a máquina depois não tem cookie nenhum. NÃO invalida o
 * token: a sessão não tem registro no servidor (LACUNA-017), e quem o tiver copiado antes continua
 * entrando com ele até vencer. A tela não promete mais que isto.
 *
 * Outras abas do mesmo navegador não são avisadas: a que estiver aberta continua mostrando o que
 * já tinha na tela até o próximo pedido dela, que volta 401 e a leva à entrada.
 *
 * A página não apaga o cookie por conta própria — ele é `HttpOnly`, e ela não o alcança.
 */
import { lerSessao, type DependenciasDaSessao } from './ler-sessao';

/** Mesma origem da página: quem leva o pedido até a API é o servidor do frontend. */
export const CAMINHO_DA_SAIDA = '/api/autenticacao/sair';

/** `INDISPONIVEL`: não dá para afirmar que saiu. O cookie pode continuar no navegador. */
export type ResultadoDaSaida = 'SAIU' | 'INDISPONIVEL';

/**
 * 204 é saída. 401 também: quem não tem sessão já está fora. Qualquer outra resposta, e a falta
 * de rede, NÃO são saída — fingir que saiu deixaria a sessão aberta na máquina do balcão.
 */
export async function sair({
  buscar,
}: Pick<DependenciasDaSessao, 'buscar'>): Promise<ResultadoDaSaida> {
  try {
    const resposta = await buscar(CAMINHO_DA_SAIDA, {
      method: 'POST',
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
 * de sair (`painel-de-clientes.tsx`); isto é a segunda rede, e pega a renovação de outra aba.
 */
export async function sairEConferir(dependencias: DependenciasDaSessao): Promise<ResultadoDaSaida> {
  if ((await sair(dependencias)) !== 'SAIU') return 'INDISPONIVEL';
  const lida = await lerSessao(dependencias);
  return lida.situacao === 'ENCERRADA' ? 'SAIU' : 'INDISPONIVEL';
}
