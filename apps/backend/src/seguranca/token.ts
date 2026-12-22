/**
 * Token de acesso de vida curta, assinado com HS256. Copiado do chassi (ADR-0012).
 * Leva só os dois identificadores: a oficina (no código, `empresa`) e o usuário. Nada de email,
 * nome ou permissão. É dele, e só dele, que sai o contexto de oficina da requisição (RG-001).
 *
 * Diferença para o chassi: não há sessão nem origem no token, porque aqui ainda não existe tabela
 * de sessão.
 * A renovação existe (`POST /autenticacao/renovar`): troca um token ainda válido por outro de prazo
 * cheio. É a metade feita da LACUNA-017, que continua aberta.
 * [DEBITO: revogação de token — sessão de endurecimento da entrada. Sem registro de sessão no
 *  banco, nada mata um token emitido; e, como a renovação não tem teto, um token roubado não vale
 *  só até vencer: vale enquanto for renovado e o usuário existir na oficina. Um teto de duração
 *  da sessão pede um dado a mais aqui dentro (o instante da entrada) e uma decisão de quanto
 *  tempo — antes da ASS-1]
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

export function emitirTokenDeAcesso(acesso: Acesso, segredo: string): string {
  return jwt.sign({ emp: acesso.empresaId }, segredo, {
    algorithm: 'HS256',
    subject: acesso.usuarioId,
    issuer: EMISSOR,
    expiresIn: VALIDADE_DO_ACESSO_SEGUNDOS,
  });
}

/**
 * Devolve o acesso, ou null se o token for inválido, vencido, sem validade, de outro emissor ou
 * com identificador que não é UUID. Nunca lança: o motivo da recusa poderia repetir o token.
 */
export function lerTokenDeAcesso(token: string, segredo: string): Acesso | null {
  try {
    const dados = jwt.verify(token, segredo, { algorithms: ['HS256'], issuer: EMISSOR });
    if (typeof dados === 'string') return null;
    const { sub, emp, exp } = dados as Record<string, unknown>;
    if (typeof exp !== 'number') return null;
    if (typeof sub !== 'string' || !UUID.test(sub)) return null;
    if (typeof emp !== 'string' || !UUID.test(emp)) return null;
    return { empresaId: emp, usuarioId: sub };
  } catch {
    return null;
  }
}
