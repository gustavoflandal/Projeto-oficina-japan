/**
 * Raiz do processo: a configuração já validada, a conexão com o banco, o acesso a ele e o perfil de API.
 */
import { DynamicModule, Module } from '@nestjs/common';
import { BancoModule } from './banco/banco.module';
import { CONFIGURACAO, Configuracao } from './config/configuracao';
import { InfraModule } from './infra/infra.module';
import { ApiModule } from './perfis/api.module';

@Module({})
export class AplicacaoModule {
  static com(configuracao: Configuracao): DynamicModule {
    return {
      module: AplicacaoModule,
      global: true,
      imports: [InfraModule, BancoModule, ApiModule],
      providers: [{ provide: CONFIGURACAO, useValue: configuracao }],
      exports: [CONFIGURACAO],
    };
  }
}
