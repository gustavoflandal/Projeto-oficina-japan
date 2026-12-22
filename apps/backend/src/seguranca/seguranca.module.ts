import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AutenticacaoController } from './autenticacao.controller';
import { AutenticacaoService } from './autenticacao.service';
import { CadastroDeUsuario } from './cadastro-de-usuario';
import { GuardaDeAcesso } from './guarda-de-acesso';

/** A guarda é global: toda rota, inclusive a de saúde, passa por ela. */
@Global()
@Module({
  controllers: [AutenticacaoController],
  providers: [
    AutenticacaoService,
    CadastroDeUsuario,
    { provide: APP_GUARD, useClass: GuardaDeAcesso },
  ],
  exports: [AutenticacaoService, CadastroDeUsuario],
})
export class SegurancaModule {}
