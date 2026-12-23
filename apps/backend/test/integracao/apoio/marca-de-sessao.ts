/**
 * A marca da sessão (ADR-0026) para os pedidos de teste que gravam.
 *
 * Desde o ADR-0026 a guarda recusa todo pedido que grava sem a marca da sessão do cookie. A
 * página a recebe da leitura da sessão; o teste que não é SOBRE a marca a deriva do token que ele
 * mesmo emitiu, pela função de produção, para montar um pedido bem formado e afirmar a regra dele.
 *
 * O que afirma a marca em si — que ela recusa, e quando — está em `marca-de-sessao.spec.ts`, e lá
 * a marca vem da API, pelo caminho da página.
 */
import {
  CABECALHO_DA_MARCA_DE_SESSAO,
  marcaDaSessao,
} from '../../../src/seguranca/marca-de-sessao';
import { lerSessaoDoToken } from '../../../src/seguranca/token';

export { CABECALHO_DA_MARCA_DE_SESSAO };

/** A marca da sessão do token, ou null se o token não vale — e então não há marca a mandar. */
export function marcaDoToken(token: string, segredo: string): string | null {
  const sessao = lerSessaoDoToken(token, segredo);
  return sessao === null ? null : marcaDaSessao(sessao, segredo);
}

/**
 * Os cabeçalhos da marca para um pedido com este token: um, ou nenhum. Aceita também o cabeçalho
 * `Cookie` inteiro (`oficina_sessao=<token>`).
 */
export function cabecalhoDaMarca(tokenOuCookie: string, segredo: string): Record<string, string> {
  const token = tokenOuCookie.replace(/^oficina_sessao=/, '');
  const marca = marcaDoToken(token, segredo);
  return marca === null ? {} : { [CABECALHO_DA_MARCA_DE_SESSAO]: marca };
}
