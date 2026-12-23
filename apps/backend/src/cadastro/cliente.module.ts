/**
 * Cadastro de cliente (DOC-02) e de veículo (DOC-03). O cadastro de veículo usa o repositório de
 * cliente para conferir o cliente do veículo; a unidade de trabalho vem do módulo de banco, que é
 * global.
 */
import { Module } from '@nestjs/common';
import { ClienteController } from './cliente.controller';
import { ClienteRepositorio } from './cliente.repositorio';
import { ClienteService } from './cliente.service';
import { VeiculoController } from './veiculo.controller';
import { VeiculoRepositorio } from './veiculo.repositorio';
import { VeiculoService } from './veiculo.service';

@Module({
  controllers: [ClienteController, VeiculoController],
  providers: [ClienteService, ClienteRepositorio, VeiculoService, VeiculoRepositorio],
  exports: [ClienteService, ClienteRepositorio],
})
export class ClienteModule {}
