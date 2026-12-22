/**
 * Declaração de acesso das rotas. Copiado do chassi (ADR-0012), sem permissão por filial: a
 * permissão dentro da oficina está em aberto na LACUNA-012 e, até lá, todo usuário da oficina vê
 * tudo. Toda rota declara exatamente uma: @Autenticada ou @Publica. Rota sem declaração é negada.
 */
import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { ContextoDeEmpresa } from '../banco/unidade-de-trabalho';
import type { Acesso } from './token';

export const META_ACESSO = 'oficina:acesso';

/** Papel do usuário dentro da oficina (ADR-0020). Os mesmos valores da coluna plataforma.usuario.papel. */
export type Papel = 'dono' | 'mecanico';

export type DeclaracaoDeAcesso =
  { readonly tipo: 'AUTENTICADA' } | { readonly tipo: 'PUBLICA'; readonly motivo: string };

/** Exige token de acesso válido. O contexto de oficina sai dele. */
export const Autenticada = () =>
  SetMetadata(META_ACESSO, { tipo: 'AUTENTICADA' } satisfies DeclaracaoDeAcesso);

/** Rota sem autenticação. O motivo é obrigatório. */
export const Publica = (motivo: string) =>
  SetMetadata(META_ACESSO, { tipo: 'PUBLICA', motivo } satisfies DeclaracaoDeAcesso);

export type RequisicaoComAcesso = Request & { acesso?: Acesso };

/**
 * RG-001 [INVIOLÁVEL]: a oficina e o autor vêm do token, e só dele. Corpo, consulta e cabeçalho
 * da requisição não entram aqui.
 */
export function contextoDoAcesso(acesso: Acesso): ContextoDeEmpresa {
  return {
    empresaId: acesso.empresaId,
    autor: { tipo: 'USUARIO', usuarioId: acesso.usuarioId },
    origem: 'TELA',
  };
}

/** Contexto de empresa da requisição, para entregar à unidade de trabalho. */
export const Contexto = createParamDecorator((_: unknown, contexto: ExecutionContext) => {
  const acesso = contexto.switchToHttp().getRequest<RequisicaoComAcesso>().acesso;
  if (acesso === undefined) {
    throw new Error('Rota sem acesso resolvido: falta declarar a rota como @Autenticada');
  }
  return contextoDoAcesso(acesso);
});
