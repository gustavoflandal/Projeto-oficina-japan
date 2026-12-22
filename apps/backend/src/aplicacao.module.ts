/**
 * Raiz do processo: a configuração já validada, a conexão com o banco e o perfil de API.
 */
import { DynamicModule, Module } from '@nestjs/common';
import { CONFIGURACAO, Configuracao } from './config/configuracao';
import { InfraModule } from './infra/infra.module';
import { ApiModule } from './perfis/api.module';

@Module({})
export class AplicacaoModule {
  static com(configuracao: Configuracao): DynamicModule {
    return {
      module: AplicacaoModule,
      global: true,
      imports: [InfraModule, ApiModule],
      providers: [{ provide: CONFIGURACAO, useValue: configuracao }],
      exports: [CONFIGURACAO],
    };
  }
}
