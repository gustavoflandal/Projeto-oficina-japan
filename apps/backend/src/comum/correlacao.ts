/**
 * Identificador de correlação.
 * Liga a requisição aos registros de execução e à auditoria. É o código que o usuário informa ao
 * suporte: não identifica oficina nem pessoa (RG-010).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const CABECALHO_CORRELACAO = 'x-correlacao';
/** Até 60: com o prefixo, o código inteiro continua com no máximo 64 caracteres. */
const FORMATO_ACEITO = /^[A-Za-z0-9-]{8,60}$/;
/**
 * Marca o código que veio de fora. A correlação vai para a auditoria, que é só de inclusão; se o
 * código escolhido pelo cliente fosse gravado como veio, um usuário poderia repetir de propósito
 * o código do registro de outro. Código gerado aqui é um UUID e nunca começa por este prefixo:
 * o que o cliente escolhe e o que o servidor gera não se confundem.
 */
const PREFIXO_DE_FORA = 'ext-';

interface ContextoCorrelacao {
  readonly correlacao: string;
}

const armazenamento = new AsyncLocalStorage<ContextoCorrelacao>();

export function correlacaoAtual(): string | undefined {
  return armazenamento.getStore()?.correlacao;
}

/**
 * A correlação recebida, se tiver formato seguro, é aceita com o prefixo de código de fora; nunca
 * como veio. Sem ela, ou com formato ruim, o servidor gera a sua.
 */
export function resolverCorrelacao(recebida: string | string[] | undefined): string {
  if (typeof recebida === 'string' && FORMATO_ACEITO.test(recebida)) {
    return `${PREFIXO_DE_FORA}${recebida}`;
  }
  return randomUUID();
}

export function executarComCorrelacao<T>(correlacao: string, funcao: () => T): T {
  return armazenamento.run({ correlacao }, funcao);
}

export function middlewareCorrelacao(req: Request, res: Response, next: NextFunction): void {
  const correlacao = resolverCorrelacao(req.headers[CABECALHO_CORRELACAO]);
  res.setHeader(CABECALHO_CORRELACAO, correlacao);
  executarComCorrelacao(correlacao, next);
}
