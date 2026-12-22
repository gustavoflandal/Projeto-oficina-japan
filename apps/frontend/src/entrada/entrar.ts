/**
 * Entrada no sistema: fala com a rota de entrada e reduz a tentativa a quatro situações.
 *
 * A API não revela se um email existe: email inexistente e senha errada têm a mesma resposta.
 * Aqui isso é mantido por construção — a recusa não carrega nada além de si mesma. O corpo da
 * resposta de erro nem é lido, então nenhum código, campo ou correlação consegue mudar a tela.
 */
import { idiomaDaApi } from '../i18n/idioma';
import type { Sessao } from '../sessao/sessao-em-memoria';

/** Mesma origem da página: quem leva o pedido até a API é o servidor do frontend. */
export const CAMINHO_DA_ENTRADA = '/api/autenticacao/entrar';

export interface Credenciais {
  readonly email: string;
  readonly senha: string;
}

export type ResultadoDaEntrada =
  | { readonly situacao: 'ENTROU'; readonly sessao: Sessao }
  | { readonly situacao: 'FALTA_PREENCHER' }
  | { readonly situacao: 'RECUSADA' }
  | { readonly situacao: 'INDISPONIVEL' };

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
  const { tokenDeAcesso, expiraEmSegundos, idioma } = corpo as Record<string, unknown>;
  if (typeof tokenDeAcesso !== 'string' || tokenDeAcesso === '') return null;
  if (typeof expiraEmSegundos !== 'number' || !Number.isSafeInteger(expiraEmSegundos)) return null;
  if (expiraEmSegundos <= 0) return null;
  const idiomaDoUsuario = idiomaDaApi(idioma);
  if (idiomaDoUsuario === null) return null;
  return { tokenDeAcesso, expiraEm: agora + expiraEmSegundos * 1000, idioma: idiomaDoUsuario };
}

export async function entrar(
  credenciais: Credenciais,
  { buscar, agora }: DependenciasDaEntrada,
): Promise<ResultadoDaEntrada> {
  // Depende só do que foi digitado, nunca do que existe no banco. A senha não é aparada.
  if (credenciais.email.trim() === '' || credenciais.senha === '') return FALTA_PREENCHER;
  // O relógio é lido antes do pedido: na dúvida, a sessão vence um pouco antes do token.
  const inicio = agora();
  try {
    const resposta = await buscar(CAMINHO_DA_ENTRADA, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: credenciais.email, senha: credenciais.senha }),
      cache: 'no-store',
    });
    // 400 é dado que a API recusou pelo formato. Para quem digitou, é a mesma recusa.
    if (resposta.status === 401 || resposta.status === 400) return RECUSADA;
    if (resposta.status !== 200) return INDISPONIVEL;
    const sessao = lerSessao(await resposta.json(), inicio);
    return sessao === null ? INDISPONIVEL : { situacao: 'ENTROU', sessao };
  } catch {
    // Sem rede, ou resposta que não é JSON. O motivo não vai para a tela.
    return INDISPONIVEL;
  }
}
