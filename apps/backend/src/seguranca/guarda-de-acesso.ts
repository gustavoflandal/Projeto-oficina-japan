/**
 * Guarda global: aplica a declaração de acesso de cada rota. Copiado do chassi (ADR-0012), sem
 * filial e sem sessão, que aqui não existem.
 *
 * RG-016 [INVIOLÁVEL]. Nega por omissão: rota sem declaração nunca é atendida. Em rota
 * autenticada, resolve o acesso a partir do token e o põe na requisição; é dele que sai o contexto
 * de oficina (RG-001).
 *
 * ADR-0020: em toda rota autenticada a guarda lê o papel do usuário NO BANCO, a cada pedido. O
 * papel nunca vem do token: papel dentro do token ficaria velho, e tirar o acesso de alguém só
 * valeria quando o token vencesse. A leitura sustenta RN-02-009 e RN-03-011 [INVIOLÁVEL].
 *
 * O que a leitura decide:
 * - usuário que não está na oficina do token (registro removido, ou escondido pela RLS): 401, o
 *   mesmo de um token inválido, em toda rota autenticada, exija ela papel ou não;
 * - papel diferente do que a rota exige, ou valor que não é papel: 403;
 * - consulta que falha: a falha segue como falha (500). Nunca vira permissão, e nunca vira "sem
 *   papel" — erro lido como ausência seria recusa silenciosa escondendo um defeito.
 *
 * [DEBITO: LACUNA-017 — a guarda passou a consultar o banco, mas só o papel. Token emitido segue
 *  valendo até vencer para usuário que continua cadastrado, e oficina inadimplente não é
 *  bloqueada aqui. Revogação de sessão e bloqueio na hora usam este mesmo caminho — sessão-alvo:
 *  sessão de endurecimento da autenticação, antes da ASS-1]
 */
import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UnidadeDeTrabalho, VARIAVEL_DE_EMPRESA } from '../banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../comum/erro';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';
import {
  contextoDoAcesso,
  DeclaracaoDeAcesso,
  ehPapel,
  META_ACESSO,
  RequisicaoComAcesso,
} from './declaracoes';
import { Acesso, lerTokenDeAcesso } from './token';

const ESQUEMA = 'Bearer ';

/**
 * RG-016 [INVIOLÁVEL]: declaração de acesso por rota, papel lido do banco a cada pedido, consulta
 * que falha é falha. Toda recusa daqui é dela. RG-001, o isolamento entre oficinas, é outra regra:
 * é a que faz a leitura do papel rodar debaixo do contexto.
 */
const REQUISITO = 'RG-016';

/**
 * Uma linha sempre, com ou sem usuário. A primeira coluna lê a variável de contexto do jeito que
 * as políticas RLS leem, sem o segundo argumento: fora da unidade de trabalho a consulta FALHA
 * por construção, exista o usuário ou não, e a guarda ainda confere que o contexto é o do token.
 *
 * A política RLS sozinha já fez a consulta falhar sem contexto nos ensaios com PostgreSQL 16,
 * inclusive para usuário que não existe. Mas ali a falha depende de o banco avaliar a política
 * numa busca por chave que não acha linha — e vazio sem erro, aqui, seria lido como "usuário não
 * existe". A coluna tira essa dependência.
 *
 * A subconsulta lê o papel debaixo da RLS: usuário de outra oficina não é achado.
 */
const LER_PAPEL = `select current_setting('${VARIAVEL_DE_EMPRESA}') as empresa_do_contexto,
        (select u.papel from plataforma.usuario u where u.id = $1) as papel`;

@Injectable()
export class GuardaDeAcesso implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(CONFIGURACAO) private readonly config: Configuracao,
    @Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const declaracao = this.reflector.get<DeclaracaoDeAcesso | undefined>(
      META_ACESSO,
      contexto.getHandler(),
    );
    if (declaracao === undefined) {
      throw new ErroDeNegocio('SEG_SEM_PERMISSAO', REQUISITO, { status: HttpStatus.FORBIDDEN });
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
      throw new ErroDeNegocio('SEG_NAO_AUTENTICADO', REQUISITO, {
        status: HttpStatus.UNAUTHORIZED,
      });
    }

    // Sem try/catch de propósito: consulta que falha rejeita a guarda e o pedido não é atendido.
    const papel = await this.lerPapel(acesso);
    if (papel === null) {
      throw new ErroDeNegocio('SEG_NAO_AUTENTICADO', REQUISITO, {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    // Valor que não é papel não passa nem em rota sem exigência: a restrição do banco não deixa
    // gravá-lo, e a guarda não depende dela.
    if (!ehPapel(papel)) {
      throw new ErroDeNegocio('SEG_SEM_PERMISSAO', REQUISITO, { status: HttpStatus.FORBIDDEN });
    }
    if (declaracao.exigePapel !== undefined && papel !== declaracao.exigePapel) {
      throw new ErroDeNegocio('SEG_SEM_PERMISSAO', REQUISITO, { status: HttpStatus.FORBIDDEN });
    }
    requisicao.acesso = acesso;
    return true;
  }

  /**
   * O papel gravado, ou null se o usuário não está na oficina do token.
   *
   * Dentro da unidade de trabalho, com o contexto do próprio token, e como texto, sem nome de
   * instrução preparada (proibição 13 do DOC-00 §7 [INVIOLÁVEL]): instrução nomeada guarda o plano
   * na conexão e, reexecutada sem contexto, pode devolver zero linhas sem erro.
   */
  private lerPapel(acesso: Acesso): Promise<unknown> {
    return this.unidade.emTransacao(contextoDoAcesso(acesso), async (cliente) => {
      const { rows } = await cliente.query<{ empresa_do_contexto: string; papel: unknown }>(
        LER_PAPEL,
        [acesso.usuarioId],
      );
      const linha = rows[0];
      // Defeito, não recusa: papel lido debaixo de outro contexto não é o papel deste usuário.
      if (linha === undefined || linha.empresa_do_contexto !== acesso.empresaId) {
        throw new Error('A leitura do papel rodou fora do contexto de oficina do token');
      }
      return linha.papel;
    });
  }
}
