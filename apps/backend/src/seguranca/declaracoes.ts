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
 * - @Autenticada('mecanico'): o mecânico e o dono. O papel declarado é o mínimo: o dono faz tudo.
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

/**
 * Quanto cada papel alcança. ADR-0020: o mecânico trabalha veículo e ordem de serviço; o dono faz
 * tudo. Papel novo entra aqui com o seu degrau.
 */
const ALCANCE: Readonly<Record<Papel, number>> = { mecanico: 1, dono: 2 };

/**
 * O papel exigido por uma rota é o MÍNIMO: quem tem papel de alcance igual ou maior passa. O dono
 * satisfaz qualquer exigência; o mecânico, só a de mecânico. Valor que não é papel não satisfaz
 * nada, e exigência que não é papel ninguém satisfaz.
 */
export function papelSatisfaz(papel: Papel, exigido: Papel): boolean {
  if (!ehPapel(papel) || !ehPapel(exigido)) return false;
  return ALCANCE[papel] >= ALCANCE[exigido];
}

export type DeclaracaoDeAcesso =
  | {
      readonly tipo: 'AUTENTICADA';
      /**
       * Ausente: nenhum papel é exigido, basta ser usuário da oficina. Presente: é o papel
       * mínimo (ver `papelSatisfaz`).
       */
      readonly exigePapel?: Papel;
    }
  | { readonly tipo: 'PUBLICA'; readonly motivo: string };

/**
 * Grava a declaração no método. RG-016 [INVIOLÁVEL]: exatamente uma por rota.
 *
 * Segunda declaração no mesmo método derruba a carga do controlador. Sem isto valeria a que o
 * decorador de cima gravou por último, calada: @Publica sobre @Autenticada('dono') seria rota
 * aberta com cara de protegida, e nem a guarda nem a varredura de rotas teriam como ver a outra.
 *
 * Só vale em método, que é onde a guarda lê. Na classe a declaração não valeria para rota nenhuma.
 */
function declarar(nome: string, declaracao: DeclaracaoDeAcesso): MethodDecorator {
  return (alvo, metodo, descritor) => {
    const funcao: unknown = descritor?.value;
    if (typeof funcao !== 'function') {
      throw new Error(`${nome} só vale em método de controlador`);
    }
    if (Reflect.getMetadata(META_ACESSO, funcao) !== undefined) {
      const classe = (alvo.constructor as { name: string }).name;
      throw new Error(
        `${classe}.${String(metodo)} já tem declaração de acesso: toda rota declara exatamente ` +
          'uma, @Autenticada ou @Publica',
      );
    }
    return SetMetadata(META_ACESSO, declaracao)(alvo, metodo, descritor);
  };
}

/**
 * Exige token de acesso válido, de usuário que existe na oficina do token. O contexto de oficina
 * sai dele. Com `exigePapel`, exige também papel de alcance igual ou maior: `'dono'` é só o dono;
 * `'mecanico'` é o mecânico e o dono.
 *
 * Papel que não existe derruba a carga do controlador: erro de digitação que o compilador não viu
 * não vira rota.
 */
export const Autenticada = (exigePapel?: Papel): MethodDecorator => {
  if (exigePapel === undefined) return declarar('@Autenticada', { tipo: 'AUTENTICADA' });
  if (!ehPapel(exigePapel)) {
    throw new Error(`@Autenticada exige papel que não existe: ${String(exigePapel)}`);
  }
  return declarar('@Autenticada', { tipo: 'AUTENTICADA', exigePapel });
};

/** Rota sem autenticação. O motivo é obrigatório. */
export const Publica = (motivo: string): MethodDecorator =>
  declarar('@Publica', { tipo: 'PUBLICA', motivo });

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
