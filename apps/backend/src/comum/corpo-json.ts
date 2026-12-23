/**
 * ADR-0021: rota que lê corpo só aceita `application/json`. Formulário de outra página só consegue
 * mandar os três tipos simples; sem esta recusa a API os aceitaria — o Express lê `urlencoded` por
 * conta própria. Comparação pelo tipo inteiro: o que vem depois do `;` é parâmetro e não conta.
 */
import type { Request } from 'express';

export function ehJson(requisicao: Request): boolean {
  const tipo = requisicao.headers['content-type'];
  if (tipo === undefined) return false;
  return tipo.split(';')[0]!.trim().toLowerCase() === 'application/json';
}
