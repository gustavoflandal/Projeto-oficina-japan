/**
 * Guarda global: aplica a declaração de acesso de cada rota. Copiado do chassi (ADR-0012), sem
 * filial, permissão e sessão, que aqui não existem.
 *
 * Nega por omissão: rota sem declaração nunca é atendida. Em rota autenticada, resolve o acesso
 * a partir do token e o põe na requisição; é dele que sai o contexto de oficina (RG-001).
 *
 * [DEBITO: LACUNA-017 — a guarda confia no token até ele vencer; não consulta o banco. Bloqueio
 *  de usuário e de oficina inadimplente valer na hora depende de sessão revogável — sessão-alvo:
 *  sessão de endurecimento da autenticação, antes da ASS-1]
 */
import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErroDeNegocio } from '../comum/erro';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';
import { DeclaracaoDeAcesso, META_ACESSO, RequisicaoComAcesso } from './declaracoes';
import { lerTokenDeAcesso } from './token';

const ESQUEMA = 'Bearer ';

@Injectable()
export class GuardaDeAcesso implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(CONFIGURACAO) private readonly config: Configuracao,
  ) {}

  canActivate(contexto: ExecutionContext): boolean {
    const declaracao = this.reflector.get<DeclaracaoDeAcesso | undefined>(
      META_ACESSO,
      contexto.getHandler(),
    );
    if (declaracao === undefined) {
      throw new ErroDeNegocio('SEG_SEM_PERMISSAO', 'RG-001', { status: HttpStatus.FORBIDDEN });
    }
    if (declaracao.tipo === 'PUBLICA') return true;

    const requisicao = contexto.switchToHttp().getRequest<RequisicaoComAcesso>();
    const cabecalho = requisicao.headers.authorization;
    const token =
      cabecalho !== undefined && cabecalho.startsWith(ESQUEMA)
        ? cabecalho.slice(ESQUEMA.length)
        : '';
    const acesso = lerTokenDeAcesso(token, this.config.segredoDoToken);
    if (acesso === null) {
      throw new ErroDeNegocio('SEG_NAO_AUTENTICADO', 'RG-001', {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    requisicao.acesso = acesso;
    return true;
  }
}
