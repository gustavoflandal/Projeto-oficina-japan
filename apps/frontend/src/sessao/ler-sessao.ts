/**
 * O que a tela precisa saber da sessão e que nem a entrada nem a renovação contam: o idioma — a
 * aba recarregada não sabe qual é —, o papel e o instante em que a sessão termina de vez, que é o
 * teto absoluto contado da entrada (ADR-0021).
 *
 * O papel aqui serve para a tela NÃO OFERECER o que o usuário não pode fazer: o botão de arquivar
 * e o filtro de arquivados não aparecem para o mecânico. Ele não autoriza nada. Quem autoriza é a
 * API, que lê o papel no banco a cada pedido (RG-016 [INVIOLÁVEL]); a tela que errasse o papel
 * mostraria um botão que a API recusa, e mais nada.
 *
 * Papel que a tela não conhece é indisponibilidade, e não "mecânico por via das dúvidas" nem
 * "dono por via das dúvidas": a tela nunca adivinha um papel.
 */
import { renovarSessao } from '../entrada/renovar';
import { idiomaDaApi, type Idioma } from '../i18n/idioma';

/** Mesma origem da página: quem leva o pedido até a API é o servidor do frontend. */
export const CAMINHO_DA_LEITURA_DA_SESSAO = '/api/autenticacao/sessao';

/** Os mesmos valores da API (ADR-0020). */
export const PAPEIS = ['dono', 'mecanico'] as const;
export type Papel = (typeof PAPEIS)[number];

/** O que a tela sabe da sessão. Nenhum token: ele mora no cookie `HttpOnly`. */
export interface SessaoDaTela {
  /** Instante em que o token em uso vence, se não for renovado. Milissegundos desde a época. */
  readonly expiraEm: number;
  /** Instante em que a sessão termina de vez: depois dele, só entrando de novo. */
  readonly terminaEm: number;
  readonly idioma: Idioma;
  readonly papel: Papel;
}

export type ResultadoDaLeitura =
  | {
      readonly situacao: 'LIDA';
      readonly idioma: Idioma;
      readonly papel: Papel;
      readonly terminaEm: number;
    }
  | { readonly situacao: 'ENCERRADA' }
  | { readonly situacao: 'INDISPONIVEL' };

export type ResultadoDaAbertura =
  | { readonly situacao: 'ABERTA'; readonly sessao: SessaoDaTela }
  | { readonly situacao: 'ENCERRADA' }
  | { readonly situacao: 'INDISPONIVEL' };

export interface DependenciasDaSessao {
  readonly buscar: typeof fetch;
  /** Milissegundos desde a época. */
  readonly agora: () => number;
}

const ENCERRADA = Object.freeze({ situacao: 'ENCERRADA' } as const);
const INDISPONIVEL = Object.freeze({ situacao: 'INDISPONIVEL' } as const);

const ehPapel = (valor: unknown): valor is Papel =>
  typeof valor === 'string' && (PAPEIS as readonly string[]).includes(valor);

export async function lerSessao({
  buscar,
  agora,
}: DependenciasDaSessao): Promise<ResultadoDaLeitura> {
  // O relógio é lido antes do pedido: na dúvida, o fim que a tela conhece vem um pouco antes.
  const inicio = agora();
  try {
    const resposta = await buscar(CAMINHO_DA_LEITURA_DA_SESSAO, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (resposta.status === 401) return ENCERRADA;
    if (resposta.status !== 200) return INDISPONIVEL;
    const corpo: unknown = await resposta.json().catch(() => null);
    if (typeof corpo !== 'object' || corpo === null) return INDISPONIVEL;
    const { idioma, papel, terminaEmSegundos } = corpo as Record<string, unknown>;
    const idiomaDoUsuario = idiomaDaApi(idioma);
    if (idiomaDoUsuario === null || !ehPapel(papel)) return INDISPONIVEL;
    if (typeof terminaEmSegundos !== 'number' || !Number.isSafeInteger(terminaEmSegundos)) {
      return INDISPONIVEL;
    }
    if (terminaEmSegundos < 0) return INDISPONIVEL;
    if (terminaEmSegundos === 0) return ENCERRADA;
    return {
      situacao: 'LIDA',
      idioma: idiomaDoUsuario,
      papel,
      terminaEm: inicio + terminaEmSegundos * 1000,
    };
  } catch {
    // Sem rede. O motivo não vai para a tela.
    return INDISPONIVEL;
  }
}

/**
 * Abre a sessão numa aba que não sabe nada — recém-carregada, ou que acabou de entrar: renova, para
 * saber o prazo do token, e lê o resto. Ou devolve a sessão inteira, ou nenhuma.
 */
export async function abrirSessao(
  dependencias: DependenciasDaSessao,
): Promise<ResultadoDaAbertura> {
  const renovada = await renovarSessao(dependencias);
  if (renovada.situacao !== 'RENOVADA') return renovada;
  const lida = await lerSessao(dependencias);
  if (lida.situacao !== 'LIDA') return lida;
  return {
    situacao: 'ABERTA',
    sessao: {
      expiraEm: renovada.expiraEm,
      terminaEm: lida.terminaEm,
      idioma: lida.idioma,
      papel: lida.papel,
    },
  };
}
