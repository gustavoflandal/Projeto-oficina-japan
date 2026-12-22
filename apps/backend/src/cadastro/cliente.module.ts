/**
 * Cadastro de cliente (DOC-02). O repositório é exportado para o cadastro de veículo (Task 8), que
 * confere o cliente do veículo; a unidade de trabalho vem do módulo de banco, que é global.
 */
import { Module } from '@nestjs/common';
import { ClienteController } from './cliente.controller';
import { ClienteRepositorio } from './cliente.repositorio';
import { ClienteService } from './cliente.service';

@Module({
  controllers: [ClienteController],
  providers: [ClienteService, ClienteRepositorio],
  exports: [ClienteService, ClienteRepositorio],
})
export class ClienteModule {}
