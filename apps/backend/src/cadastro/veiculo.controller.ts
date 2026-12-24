/**
 * Rotas do cadastro de veículo (DOC-03). O mesmo desenho de cliente.controller.ts.
 *
 * RG-016 e ADR-0020: toda rota declara o papel.
 * - Cadastrar, editar, listar e abrir: `@Autenticada()` — o mecânico faz (RN-03-012).
 * - Arquivar e desarquivar: `@Autenticada('dono')` (RN-03-011 [INVIOLÁVEL]).
 * A marca da sessão (ADR-0026) é cobrada pela guarda em toda rota que grava.
 *
 * RN-03-010 [INVIOLÁVEL]: não há rota para remover veículo, e não se acrescenta uma.
 */
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { ContextoDeEmpresa } from '../banco/unidade-de-trabalho';
import { Autenticada, Contexto } from '../seguranca/declaracoes';
import { lerCorpo, lerTermo } from './cliente.controller';
import type { FichaDoVeiculo } from './veiculo.repositorio';
import { ListaDeVeiculos, VeiculoComAvisos, VeiculoService } from './veiculo.service';

/**
 * A forma do corpo, estrita: `arquivado`, a oficina, as formas normalizadas e identificador de
 * marca, de modelo ou de motorização são recusados. Ano, quilometragem e vencimento passam sem
 * tipo, para o serviço recusar com o código da regra.
 *
 * `marca`, `modelo` e `motorizacao` são NOMES (DOC-10 §3.4). No `PATCH`, ou vêm os três — a
 * motorização pode vir `null` —, ou nenhum; uma ou duas chaves é 400, conferido no serviço.
 */
const opcional = z.string().nullable().optional();
const corpoDoVeiculo = z.strictObject({
  placa: opcional,
  clienteId: opcional,
  marca: opcional,
  modelo: opcional,
  motorizacao: opcional,
  ano: z.unknown().optional(),
  quilometragem: z.unknown().optional(),
  vencimentoShaken: z.unknown().optional(),
  observacao: opcional,
});

const PARAMETROS = ['busca', 'cliente', 'cliente_arquivado', 'arquivados'];

@Controller('veiculos')
export class VeiculoController {
  constructor(@Inject(VeiculoService) private readonly veiculos: VeiculoService) {}

  @Post()
  @Autenticada()
  criar(
    @Req() requisicao: Request,
    @Contexto() contexto: ContextoDeEmpresa,
    @Body() corpo: unknown,
  ): Promise<VeiculoComAvisos> {
    return this.veiculos.criar(contexto, lerCorpo(corpoDoVeiculo, requisicao, corpo));
  }

  /**
   * `?busca=` procura por placa, por marca e modelo juntos (RN-10-036) ou por cliente. `?cliente=<id>` traz só os veículos dele
   * (DOC-02 §6).
   *
   * `?arquivados=incluir` PEDE os veículos arquivados junto (ADR-0028). É pedido, não permissão: o
   * serviço só atende se o papel lido no banco for dono; o mecânico recebe o mesmo que receberia
   * sem pedir, sem recusa que confirme que há algo arquivado.
   *
   * `?cliente_arquivado=incluir` PEDE que a busca case também o nome de cliente arquivado. É
   * pedido, não permissão (RN-02-013 [INVIOLÁVEL]): o serviço só atende se o papel lido no banco
   * for dono. Este alarga a BUSCA pelo cliente; `arquivados` é sobre o VEÍCULO.
   */
  @Get()
  @Autenticada()
  listar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Query() consulta: Record<string, unknown>,
  ): Promise<ListaDeVeiculos> {
    // Parâmetro que não existe é recusado, e não ignorado.
    if (Object.keys(consulta).some((nome) => !PARAMETROS.includes(nome))) {
      throw new BadRequestException();
    }
    const clienteArquivado = lerTermo(consulta, 'cliente_arquivado');
    if (clienteArquivado !== undefined && clienteArquivado !== 'incluir') {
      throw new BadRequestException();
    }
    const arquivados = lerTermo(consulta, 'arquivados');
    if (arquivados !== undefined && arquivados !== 'incluir') {
      throw new BadRequestException();
    }
    return this.veiculos.listar(contexto, {
      pedeArquivados: arquivados === 'incluir',
      busca: lerTermo(consulta, 'busca'),
      clienteId: lerTermo(consulta, 'cliente'),
      pedeClienteArquivado: clienteArquivado === 'incluir',
    });
  }

  @Get(':id')
  @Autenticada()
  abrir(@Contexto() contexto: ContextoDeEmpresa, @Param('id') id: string): Promise<FichaDoVeiculo> {
    return this.veiculos.abrir(contexto, id);
  }

  @Patch(':id')
  @Autenticada()
  editar(
    @Req() requisicao: Request,
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ): Promise<VeiculoComAvisos> {
    return this.veiculos.editar(contexto, id, lerCorpo(corpoDoVeiculo, requisicao, corpo));
  }

  /** RN-03-011 [INVIOLÁVEL]: só o dono. O corpo não é lido. */
  @Post(':id/arquivar')
  @HttpCode(200)
  @Autenticada('dono')
  arquivar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('id') id: string,
  ): Promise<FichaDoVeiculo> {
    return this.veiculos.arquivar(contexto, id);
  }

  /** RN-03-011 [INVIOLÁVEL]: só o dono. O corpo não é lido. */
  @Post(':id/desarquivar')
  @HttpCode(200)
  @Autenticada('dono')
  desarquivar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('id') id: string,
  ): Promise<FichaDoVeiculo> {
    return this.veiculos.desarquivar(contexto, id);
  }
}
