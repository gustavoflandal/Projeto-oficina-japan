/**
 * Token de acesso de vida curta, assinado com HS256. Copiado do chassi (ADR-0012).
 * Leva os dois identificadores — a oficina (no código, `empresa`) e o usuário — e os instantes.
 * Nada de email, nome ou permissão. É dele, e só dele, que sai o contexto de oficina da
 * requisição (RG-001).
 *
 * Teto absoluto da sessão (ADR-0021). O token leva em `ini` o instante em que a sessão começou: na
 * entrada, é o da emissão; na renovação, é copiado do token anterior, sem reiniciar. A renovação é
 * recusada quando `ini + teto` chega, e o token renovado nunca vence depois disso. Assim a cadeia
 * de renovações não empurra o teto: ele é contado da entrada. É o que limita um token roubado —
 * sem o teto ele seria renovável enquanto o usuário existisse.
 *
 * Token sem `ini` não vale. Aceitá-lo seria ter sessão que teto nenhum alcança.
 *
 * O teto é cobrado na renovação, não na leitura: como só este arquivo assina e todo vencimento
 * nasce limitado a `ini + teto`, token válido não passa do teto com que foi emitido. Baixar o teto
 * na configuração vale para as renovações seguintes; token já emitido segue até vencer, no máximo
 * `VALIDADE_DO_ACESSO_SEGUNDOS` depois.
 *
 * Diferença para o chassi: não há sessão nem origem no token, porque aqui ainda não existe tabela
 * de sessão.
 * [DEBITO: revogação de token — sessão de endurecimento da entrada. Sem registro de sessão no
 *  banco, nada mata um token emitido antes do teto: token roubado vale, renovado, até o teto da
 *  sessão em que nasceu. É a metade aberta da LACUNA-017 — antes da ASS-1]
 */
import * as jwt from 'jsonwebtoken';

/** [PREMISSA: validade herdada do chassi, que a combina com token de renovação] */
export const VALIDADE_DO_ACESSO_SEGUNDOS = 15 * 60;
const EMISSOR = 'oficina';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Acesso {
  readonly empresaId: string;
  readonly usuarioId: string;
}

export interface TokenRenovado {
  readonly token: string;
  /** Quanto falta para o token novo vencer: o prazo cheio, ou o que resta até o teto da sessão. */
  readonly expiraEmSegundos: number;
}

interface Instantes {
  /** Início da sessão, em segundos desde a época. */
  readonly iniciadaEm: number;
  readonly emitidoEm: number;
  readonly venceEm: number;
}

const agoraEmSegundos = (): number => Math.floor(Date.now() / 1000);

function assinar(acesso: Acesso, segredo: string, instantes: Instantes): string {
  return jwt.sign(
    {
      emp: acesso.empresaId,
      ini: instantes.iniciadaEm,
      iat: instantes.emitidoEm,
      exp: instantes.venceEm,
    },
    segredo,
    { algorithm: 'HS256', subject: acesso.usuarioId, issuer: EMISSOR },
  );
}

/** Token de uma sessão que começa agora. É o da entrada; a renovação tem função própria. */
export function emitirTokenDeAcesso(acesso: Acesso, segredo: string): string {
  const agora = agoraEmSegundos();
  return assinar(acesso, segredo, {
    iniciadaEm: agora,
    emitidoEm: agora,
    venceEm: agora + VALIDADE_DO_ACESSO_SEGUNDOS,
  });
}

/** O acesso e o início da sessão, ou null. Nunca lança: o motivo poderia repetir o token. */
function lerToken(
  token: string,
  segredo: string,
  agora: number,
): { readonly acesso: Acesso; readonly iniciadaEm: number } | null {
  try {
    const dados = jwt.verify(token, segredo, {
      algorithms: ['HS256'],
      issuer: EMISSOR,
      clockTimestamp: agora,
    });
    if (typeof dados === 'string') return null;
    const { sub, emp, exp, iat, ini } = dados as Record<string, unknown>;
    if (typeof exp !== 'number') return null;
    if (typeof sub !== 'string' || !UUID.test(sub)) return null;
    if (typeof emp !== 'string' || !UUID.test(emp)) return null;
    // O início da sessão é obrigatório, inteiro, e nunca depois da emissão: início adiantado
    // compraria tempo de teto.
    if (typeof iat !== 'number' || typeof ini !== 'number') return null;
    if (!Number.isSafeInteger(ini) || ini <= 0 || ini > iat) return null;
    return { acesso: { empresaId: emp, usuarioId: sub }, iniciadaEm: ini };
  } catch {
    return null;
  }
}

/**
 * Devolve o acesso, ou null se o token for inválido, vencido, sem validade, sem início de sessão,
 * de outro emissor ou com identificador que não é UUID. Nunca lança: o motivo da recusa poderia
 * repetir o token.
 */
export function lerTokenDeAcesso(token: string, segredo: string): Acesso | null {
  return lerToken(token, segredo, agoraEmSegundos())?.acesso ?? null;
}

/**
 * O acesso e o início da sessão a que o token pertence, ou null — nas mesmas condições de
 * `lerTokenDeAcesso`, e também sem lançar. É de onde a marca da sessão é derivada (ADR-0026): os
 * dois saem de UMA leitura do mesmo token, para que a marca conferida e o contexto de oficina do
 * pedido nunca venham de tokens diferentes.
 */
export function lerSessaoDoToken(
  token: string,
  segredo: string,
): { readonly acesso: Acesso; readonly iniciadaEm: number } | null {
  return lerToken(token, segredo, agoraEmSegundos());
}

/**
 * Troca um token ainda válido por outro, para o mesmo usuário na mesma oficina e com o MESMO
 * início de sessão. Devolve null se o token não vale ou se a sessão chegou ao teto.
 *
 * O token novo vence no prazo cheio ou no teto da sessão, o que vier primeiro. `agora`, em
 * segundos desde a época, existe para o teste percorrer uma sessão inteira; em produção é o
 * relógio.
 */
export function renovarTokenDeAcesso(
  token: string,
  segredo: string,
  tetoDaSessaoSegundos: number,
  agora: number = agoraEmSegundos(),
): TokenRenovado | null {
  // Teto que não é número viraria comparação sempre falsa — renovação sem teto, em silêncio.
  if (!Number.isSafeInteger(tetoDaSessaoSegundos) || tetoDaSessaoSegundos <= 0) {
    throw new Error('O teto da sessão não é um número inteiro positivo de segundos');
  }
  if (!Number.isSafeInteger(agora)) throw new Error('Instante inválido ao renovar a sessão');
  const lido = lerToken(token, segredo, agora);
  if (lido === null) return null;
  const fimDaSessao = lido.iniciadaEm + tetoDaSessaoSegundos;
  if (agora >= fimDaSessao) return null;
  const venceEm = Math.min(agora + VALIDADE_DO_ACESSO_SEGUNDOS, fimDaSessao);
  return {
    token: assinar(lido.acesso, segredo, {
      iniciadaEm: lido.iniciadaEm,
      emitidoEm: agora,
      venceEm,
    }),
    expiraEmSegundos: venceEm - agora,
  };
}

/**
 * Quantos segundos faltam para o teto da sessão a que o token pertence, ou null se o token não
 * vale. Nunca negativo. É o que a tela usa para avisar ANTES de a sessão acabar: o prazo do token
 * sozinho não diz isso, porque ele é renovado até o teto.
 *
 * Só informa. Quem cobra o teto continua sendo a renovação.
 */
export function restanteDaSessao(
  token: string,
  segredo: string,
  tetoDaSessaoSegundos: number,
  agora: number = agoraEmSegundos(),
): number | null {
  if (!Number.isSafeInteger(tetoDaSessaoSegundos) || tetoDaSessaoSegundos <= 0) {
    throw new Error('O teto da sessão não é um número inteiro positivo de segundos');
  }
  if (!Number.isSafeInteger(agora)) throw new Error('Instante inválido ao ler a sessão');
  const lido = lerToken(token, segredo, agora);
  if (lido === null) return null;
  return Math.max(0, lido.iniciadaEm + tetoDaSessaoSegundos - agora);
}
