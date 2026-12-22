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
    if (!/^(RG|RN|RF|RNF)-([A-Z]+-)?\d{3}$/.test(requisito)) {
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
  422: 'API_REGRA_VIOLADA',
  429: 'API_LIMITE_DE_REQUISICOES',
};

const RECUSADA = 'API_REQUISICAO_RECUSADA';
const INTERNO = 'API_ERRO_INTERNO';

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
