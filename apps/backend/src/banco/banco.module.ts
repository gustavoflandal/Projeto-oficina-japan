/**
 * Acesso ao banco para os módulos: a unidade de trabalho, que é o caminho de todo dado de
 * oficina, e a leitura de autenticação, que é o único caminho sancionado sem contexto de oficina
 * (USOS_GLOBAIS). O pool não é reexportado daqui: módulo de negócio não consulta por fora.
 */
import { Global, Module } from '@nestjs/common';
import { LeituraDeAutenticacao } from './leitura-de-autenticacao';
import { UnidadeDeTrabalho } from './unidade-de-trabalho';

@Global()
@Module({
  providers: [UnidadeDeTrabalho, LeituraDeAutenticacao],
  exports: [UnidadeDeTrabalho, LeituraDeAutenticacao],
})
export class BancoModule {}
