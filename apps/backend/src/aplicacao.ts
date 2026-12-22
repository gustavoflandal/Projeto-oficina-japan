/**
 * Monta a aplicação HTTP. Separado de main.ts para o teste subir a mesma aplicação do processo.
 */
import 'reflect-metadata';
import type { INestApplication, LoggerService, Type } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AplicacaoModule } from './aplicacao.module';
import { middlewareCorrelacao } from './comum/correlacao';
import { FiltroDeErro } from './comum/erro';
import { RegistroMascarado } from './comum/registro';
import {
  carregarConfiguracao,
  CONFIGURACAO,
  Configuracao,
  segredosDa,
} from './config/configuracao';

/**
 * A montagem do processo: registro de execução, correlação e filtro de erro. O registro é
 * obrigatório e entra antes de qualquer provedor: até a falha de subida passa por ele.
 * `false` cala o registro, para teste que provoca falha de propósito.
 */
export async function montarAplicacao(
  raiz: Type<unknown> | DynamicModule,
  configuracao: Configuracao,
  registro: LoggerService | false,
): Promise<INestApplication> {
  // abortOnError: a falha de subida volta para quem chamou, em vez de o Nest encerrar o processo.
  const aplicacao = await NestFactory.create(raiz, { abortOnError: false, logger: registro });
  aplicacao.use(middlewareCorrelacao);
  aplicacao.useGlobalFilters(new FiltroDeErro(segredosDa(configuracao)));
  aplicacao.enableShutdownHooks();
  return aplicacao;
}

/**
 * A configuração é carregada antes de qualquer operação: fora de JST (RG-004) ou com variável
 * ausente, nada é montado e o banco não é tocado.
 *
 * RG-015 [INVIOLÁVEL]: por omissão o registro é o mascarado, que conhece os segredos do processo.
 */
export async function criarAplicacao(
  fonte: NodeJS.ProcessEnv,
  criarRegistro: (segredos: readonly string[]) => LoggerService | false = (segredos) =>
    new RegistroMascarado(segredos),
): Promise<INestApplication> {
  const configuracao = carregarConfiguracao(fonte);
  return montarAplicacao(
    AplicacaoModule.com(configuracao),
    configuracao,
    criarRegistro(segredosDa(configuracao)),
  );
}

export async function subirAplicacao(fonte: NodeJS.ProcessEnv): Promise<void> {
  const aplicacao = await criarAplicacao(fonte);
  await aplicacao.listen(aplicacao.get<Configuracao>(CONFIGURACAO).porta);
}
