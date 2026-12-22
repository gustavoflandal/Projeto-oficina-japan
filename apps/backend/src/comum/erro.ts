/**
 * Formato único de erro da API.
 *
 * RG-008: o corpo não leva texto de interface. Ele leva um código estável, e a interface traduz o
 * código pelo i18n, em português ou japonês. Por isso, diferente do chassi de origem, não existe
 * o campo `mensagem`.
 *
 * RG-010: o ID de requisito também não vai para o cliente. Ele fica só no registro de execução,
 * junto da correlação, que é o código que o usuário informa ao suporte.
 */
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { correlacaoAtual } from './correlacao';
import { mascararCredenciais } from './mascara';

export interface CorpoDeErro {
  codigo: string;
  campo?: string;
  detalhes?: Record<string, string>;
  correlacao: string;
}

/**
 * ID de requisito do DOC-00 e dos documentos de módulo. O trecho do meio é opcional e é ou uma
 * sigla em maiúsculas, ou o número do módulo com dois algarismos:
 * RG-016, RNF-007, RF-OS-001, RN-02-009 (DOC-02), RN-03-011 (DOC-03).
 *
 * [DEBITO: a auditoria ainda confere o formato antigo, sem número de módulo, em dois lugares:
 *  `REQUISITO` em banco/unidade-de-trabalho.ts e a restrição auditoria_requisito_check da migração
 *  0002. Alargar só o primeiro trocaria uma recusa limpa por erro cru do PostgreSQL; alargar a
 *  restrição pede migração. Enquanto isso, `transacao.auditar` recusa RN-02-009 — sessão-alvo:
 *  antes da primeira auditoria de regra de módulo, CAD-1 Task 5 ou Task 6]
 */
const REQUISITO = /^(RG|RN|RF|RNF)-(?:(?:[A-Z]+|\d{2})-)?\d{3}$/;

export function ehRequisito(valor: unknown): valor is string {
  return typeof valor === 'string' && REQUISITO.test(valor);
}

/** Violação de regra de negócio: sempre cita o requisito, que só o registro de execução vê. */
export class ErroDeNegocio extends Error {
  constructor(
    readonly codigo: string,
    readonly requisito: string,
    readonly opcoes: {
      status?: number;
      campo?: string;
      detalhes?: Record<string, string>;
    } = {},
  ) {
    // A mensagem é interna; o usuário recebe o código.
    super(`${codigo} (${requisito})`);
    this.name = 'ErroDeNegocio';
    if (!/^[A-Z]{2,4}_[A-Z0-9_]+$/.test(codigo)) {
      throw new Error(`Código de erro fora do padrão MODULO_FATO: ${codigo}`);
    }
    if (!ehRequisito(requisito)) {
      throw new Error(`Requisito fora do padrão de ID do DOC-00: ${requisito}`);
    }
  }
}

const POR_SITUACAO: Record<number, string> = {
  400: 'API_DADO_INVALIDO',
  401: 'API_NAO_AUTENTICADO',
  403: 'API_SEM_PERMISSAO',
  404: 'API_NAO_ENCONTRADO',
  409: 'API_CONFLITO',
  413: 'API_CORPO_GRANDE_DEMAIS',
  415: 'API_TIPO_NAO_ACEITO',
  422: 'API_REGRA_VIOLADA',
  429: 'API_LIMITE_DE_REQUISICOES',
};

const RECUSADA = 'API_REQUISICAO_RECUSADA';
const INTERNO = 'API_ERRO_INTERNO';

/**
 * Erros do leitor de corpo do Express (body-parser e raw-body), pelo campo `type`. Eles não são
 * HttpException, e sem isto um corpo acima do teto sairia como 500, com pilha em nível de erro:
 * alarme de erro interno para o que é só um pedido recusado. A situação vem desta tabela, nunca
 * do próprio erro — erro de origem desconhecida não escolhe a resposta.
 */
const DO_LEITOR_DE_CORPO: Readonly<Record<string, number>> = {
  'entity.too.large': 413,
  'parameters.too.many': 413,
  'encoding.unsupported': 415,
  'charset.unsupported': 415,
  'request.aborted': 400,
  'request.size.invalid': 400,
};

function situacaoDoLeitorDeCorpo(excecao: unknown): number | undefined {
  if (!(excecao instanceof Error)) return undefined;
  const tipo = (excecao as Error & { type?: unknown }).type;
  if (typeof tipo !== 'string' || !Object.hasOwn(DO_LEITOR_DE_CORPO, tipo)) return undefined;
  return DO_LEITOR_DE_CORPO[tipo];
}

export function montarErro(
  excecao: unknown,
  correlacao: string,
): { status: number; corpo: CorpoDeErro } {
  if (excecao instanceof ErroDeNegocio) {
    const corpo: CorpoDeErro = { codigo: excecao.codigo, correlacao };
    if (excecao.opcoes.campo !== undefined) corpo.campo = excecao.opcoes.campo;
    if (excecao.opcoes.detalhes !== undefined) corpo.detalhes = excecao.opcoes.detalhes;
    return { status: excecao.opcoes.status ?? HttpStatus.UNPROCESSABLE_ENTITY, corpo };
  }
  if (excecao instanceof HttpException) {
    const status = excecao.getStatus();
    const codigo = status >= 500 ? INTERNO : (POR_SITUACAO[status] ?? RECUSADA);
    return { status, corpo: { codigo, correlacao } };
  }
  const doLeitor = situacaoDoLeitorDeCorpo(excecao);
  if (doLeitor !== undefined) {
    return { status: doLeitor, corpo: { codigo: POR_SITUACAO[doLeitor] ?? RECUSADA, correlacao } };
  }
  return { status: HttpStatus.INTERNAL_SERVER_ERROR, corpo: { codigo: INTERNO, correlacao } };
}

@Catch()
export class FiltroDeErro implements ExceptionFilter {
  private readonly registro = new Logger('FiltroDeErro');

  /** `segredos`: valores do processo que não podem aparecer no log em hipótese alguma. */
  constructor(private readonly segredos: readonly string[]) {}

  catch(excecao: unknown, host: ArgumentsHost): void {
    const resposta = host.switchToHttp().getResponse<Response>();
    const correlacao = correlacaoAtual() ?? 'sem-correlacao';
    const { status, corpo } = montarErro(excecao, correlacao);
    this.registrar(excecao, status, corpo);
    resposta.status(status).json(corpo);
  }

  /**
   * Toda resposta de erro fica no registro, para a correlação citada ao suporte achar algo. No 4xx
   * não vão a mensagem nem os detalhes da exceção, que podem repetir dado do cliente.
   *
   * RG-015 [INVIOLÁVEL]: no 5xx a mensagem e a pilha vêm de fora — do banco, do driver — e podem
   * carregar o endereço de conexão com a senha, um resumo de senha ou um token. Passam pela
   * máscara antes de ir ao registro. A pilha repete a mensagem na primeira linha.
   */
  private registrar(excecao: unknown, status: number, corpo: CorpoDeErro): void {
    const requisito = excecao instanceof ErroDeNegocio ? ` requisito=${excecao.requisito}` : '';
    const linha = `status=${status} codigo=${corpo.codigo} correlacao=${corpo.correlacao}${requisito}`;
    if (status < 500) {
      this.registro.log(linha);
      return;
    }
    const erro = excecao instanceof Error ? excecao : new Error(String(excecao));
    const limpar = (texto: string): string => mascararCredenciais(texto, this.segredos);
    this.registro.error(
      `${linha}: ${limpar(erro.message)}`,
      erro.stack === undefined ? undefined : limpar(erro.stack),
    );
  }
}
