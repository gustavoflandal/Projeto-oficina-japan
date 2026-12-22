/**
 * Identificador de correlação.
 * Liga a requisição aos registros de execução e à auditoria. É o código que o usuário informa ao
 * suporte: não identifica oficina nem pessoa (RG-010).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const CABECALHO_CORRELACAO = 'x-correlacao';
const FORMATO_ACEITO = /^[A-Za-z0-9-]{8,64}$/;

interface ContextoCorrelacao {
  readonly correlacao: string;
}

const armazenamento = new AsyncLocalStorage<ContextoCorrelacao>();

export function correlacaoAtual(): string | undefined {
  return armazenamento.getStore()?.correlacao;
}

/** Aceita a correlação recebida só se tiver formato seguro; senão gera outra. */
export function resolverCorrelacao(recebida: string | string[] | undefined): string {
  if (typeof recebida === 'string' && FORMATO_ACEITO.test(recebida)) return recebida;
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
