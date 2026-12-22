/**
 * Monta a aplicação HTTP. Separado de main.ts para o teste subir a mesma aplicação do processo.
 */
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AplicacaoModule } from './aplicacao.module';
import { middlewareCorrelacao } from './comum/correlacao';
import { FiltroDeErro } from './comum/erro';
import { carregarConfiguracao, CONFIGURACAO, Configuracao } from './config/configuracao';

/**
 * A configuração é carregada antes de qualquer operação: fora de JST (RG-004) ou com variável
 * ausente, nada é montado e o banco não é tocado.
 */
export async function criarAplicacao(fonte: NodeJS.ProcessEnv): Promise<INestApplication> {
  const configuracao = carregarConfiguracao(fonte);
  // abortOnError: a falha de subida volta para quem chamou, em vez de o Nest encerrar o processo.
  const aplicacao = await NestFactory.create(AplicacaoModule.com(configuracao), {
    abortOnError: false,
  });
  aplicacao.use(middlewareCorrelacao);
  aplicacao.useGlobalFilters(new FiltroDeErro());
  aplicacao.enableShutdownHooks();
  return aplicacao;
}

export async function subirAplicacao(fonte: NodeJS.ProcessEnv): Promise<void> {
  const aplicacao = await criarAplicacao(fonte);
  await aplicacao.listen(aplicacao.get<Configuracao>(CONFIGURACAO).porta);
}
