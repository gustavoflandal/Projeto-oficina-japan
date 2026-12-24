/**
 * Cadastro de cliente (DOC-02), de veículo (DOC-03) e o catálogo de marcas e modelos (DOC-10). O
 * cadastro de veículo usa o repositório de cliente para conferir o cliente do veículo; a unidade
 * de trabalho vem do módulo de banco, que é global.
 */
import { Module } from '@nestjs/common';
import { ClienteController } from './cliente.controller';
import { ClienteRepositorio } from './cliente.repositorio';
import { ClienteService } from './cliente.service';
import { MarcasEModelosController } from './marcas-e-modelos.controller';
import { MarcasEModelosRepositorio } from './marcas-e-modelos.repositorio';
import { MarcasEModelosService } from './marcas-e-modelos.service';
import { VeiculoController } from './veiculo.controller';
import { VeiculoRepositorio } from './veiculo.repositorio';
import { VeiculoService } from './veiculo.service';

@Module({
  controllers: [ClienteController, VeiculoController, MarcasEModelosController],
  providers: [
    ClienteService,
    ClienteRepositorio,
    VeiculoService,
    VeiculoRepositorio,
    MarcasEModelosService,
    MarcasEModelosRepositorio,
  ],
  exports: [ClienteService, ClienteRepositorio],
})
export class ClienteModule {}
