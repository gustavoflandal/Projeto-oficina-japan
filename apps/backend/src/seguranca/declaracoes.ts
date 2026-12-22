/**
 * Declaração de acesso das rotas. Copiado do chassi (ADR-0012), sem permissão por filial.
 *
 * RG-016 [INVIOLÁVEL]: toda rota declara exatamente uma, @Autenticada ou @Publica. Rota sem
 * declaração é negada.
 *
 * Dentro da oficina há dois papéis, dono e mecânico (ADR-0020, que fechou a LACUNA-012). A rota
 * diz na declaração qual papel exige, e a guarda cobra, lendo o papel do usuário no banco a cada
 * pedido:
 * - @Autenticada(): token válido de usuário que existe. Nenhum papel específico é exigido; dono e
 *   mecânico passam. É declaração, não ausência dela — cadastrar e editar cliente são assim de
 *   propósito (RN-02-010).
 * - @Autenticada('dono'): só o dono. É o que sustenta RN-02-009 e RN-03-011 [INVIOLÁVEL]: só o
 *   dono arquiva e desarquiva cliente e veículo.
 *
 * Rota nova sem teste de recusa do mecânico é defeito, não omissão (ADR-0020).
 */
import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { ContextoDeEmpresa } from '../banco/unidade-de-trabalho';
import type { Acesso } from './token';

export const META_ACESSO = 'oficina:acesso';

/** Os mesmos valores da restrição usuario_papel_check, da coluna plataforma.usuario.papel. */
export const PAPEIS = ['dono', 'mecanico'] as const;

/** Papel do usuário dentro da oficina (ADR-0020). */
export type Papel = (typeof PAPEIS)[number];

/** Comparação exata: 'DONO', ' dono' e 'mecânico' não são papel. */
export function ehPapel(valor: unknown): valor is Papel {
  return typeof valor === 'string' && (PAPEIS as readonly string[]).includes(valor);
}

export type DeclaracaoDeAcesso =
  | {
      readonly tipo: 'AUTENTICADA';
      /** Ausente: nenhum papel específico é exigido. Presente: só esse papel passa. */
      readonly exigePapel?: Papel;
    }
  | { readonly tipo: 'PUBLICA'; readonly motivo: string };

/**
 * Exige token de acesso válido, de usuário que existe na oficina do token. O contexto de oficina
 * sai dele. Com `exigePapel`, exige também que o usuário tenha esse papel.
 *
 * Papel que não existe derruba a subida, na carga do controlador: declaração com erro de digitação
 * que o compilador não viu não pode virar rota que ninguém acessa, nem — pior — rota aberta.
 */
export const Autenticada = (exigePapel?: Papel) => {
  if (exigePapel === undefined) {
    return SetMetadata(META_ACESSO, { tipo: 'AUTENTICADA' } satisfies DeclaracaoDeAcesso);
  }
  if (!ehPapel(exigePapel)) {
    throw new Error(`@Autenticada exige papel que não existe: ${String(exigePapel)}`);
  }
  return SetMetadata(META_ACESSO, {
    tipo: 'AUTENTICADA',
    exigePapel,
  } satisfies DeclaracaoDeAcesso);
};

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
