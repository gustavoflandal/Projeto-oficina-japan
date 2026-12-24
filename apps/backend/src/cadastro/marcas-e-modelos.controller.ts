/**
 * Rotas do catálogo de marcas e modelos (DOC-10). O mesmo desenho de veiculo.controller.ts.
 *
 * RG-016 e ADR-0020: toda rota declara o papel.
 * - Sugerir: `@Autenticada()` — o mecânico cadastra veículo e recebe sugestão (RN-10-016). A
 *   sugestão é a mesma para os dois papéis: arquivado não é sugerido a ninguém.
 * - Listar e abrir modelo: `@Autenticada()`. O que muda com o papel é o que a consulta traz, e
 *   quem decide é o serviço, com o papel lido no banco.
 * - Renomear, arquivar e desarquivar: `@Autenticada('dono')` (RN-10-017 [INVIOLÁVEL]). A marca da
 *   sessão (ADR-0026) é cobrada pela guarda em toda rota que grava.
 *
 * RN-10-019 [INVIOLÁVEL]: não há rota para apagar marca, modelo ou motorização, e não se
 * acrescenta uma. RN-10-008 [INVIOLÁVEL]: não há rota de "cadastrar modelo" — a linha nasce na
 * gravação do veículo.
 *
 * RN-10-001 [INVIOLÁVEL]: a oficina vem da sessão (`@Contexto`), nunca da consulta.
 *
 * `:nivel` é `marcas`, `modelos` ou `motorizacoes`. Quem confere é o serviço, e outro valor dá o
 * mesmo "não encontrado" de linha que não existe — depois da guarda: o mecânico recebe 403 em
 * qualquer nível, existente ou não.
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
import {
  LinhaDoCatalogo,
  LinhaRenomeada,
  ListaDeMarcas,
  MarcasEModelosService,
  ModeloAberto,
  Nivel,
  NIVEIS,
  Sugestoes,
} from './marcas-e-modelos.service';

const PARAMETROS = ['nivel', 'marca', 'modelo', 'termo'];

/** Estrito: `arquivado`, a oficina, a forma normalizada e o nível de cima são recusados. */
const corpoDoNome = z.strictObject({ nome: z.string().nullable().optional() });

/**
 * `?arquivados=incluir`, e mais nada: parâmetro que não existe e outro valor são recusados, e não
 * ignorados. Devolve só se o pedido veio; quem decide se ele é atendido é o serviço.
 */
function pedeArquivados(consulta: Record<string, unknown>): boolean {
  if (Object.keys(consulta).some((nome) => nome !== 'arquivados')) {
    throw new BadRequestException();
  }
  const arquivados = lerTermo(consulta, 'arquivados');
  if (arquivados !== undefined && arquivados !== 'incluir') throw new BadRequestException();
  return arquivados === 'incluir';
}

const ehNivel = (valor: string | undefined): valor is Nivel =>
  (NIVEIS as readonly (string | undefined)[]).includes(valor);

@Controller('marcas-e-modelos')
export class MarcasEModelosController {
  constructor(@Inject(MarcasEModelosService) private readonly catalogo: MarcasEModelosService) {}

  /**
   * `?nivel=marca|modelo|motorizacao&termo=`. `nivel=modelo` exige `marca`; `nivel=motorizacao`
   * exige `marca` e `modelo` — os NOMES, como estão nos campos da tela. A resposta leva só nomes:
   * sem identificador, e sem dizer se a linha é da oficina ou da base (DOC-10 §6).
   *
   * É sugestão, e nunca bloqueia (RN-10-008 [INVIOLÁVEL]): lista vazia não quer dizer "não
   * existe", e nome fora da lista é aceito na gravação do veículo.
   */
  @Get('sugestoes')
  @Autenticada()
  sugerir(
    @Contexto() contexto: ContextoDeEmpresa,
    @Query() consulta: Record<string, unknown>,
  ): Promise<Sugestoes> {
    // Parâmetro que não existe é recusado, e não ignorado.
    if (Object.keys(consulta).some((nome) => !PARAMETROS.includes(nome))) {
      throw new BadRequestException();
    }
    const nivel = lerTermo(consulta, 'nivel');
    if (!ehNivel(nivel)) throw new BadRequestException();
    return this.catalogo.sugerir(contexto, {
      nivel,
      marca: lerTermo(consulta, 'marca'),
      modelo: lerTermo(consulta, 'modelo'),
      termo: lerTermo(consulta, 'termo'),
    });
  }

  /**
   * As marcas DA OFICINA, com os modelos de cada uma e a quantidade de veículos de cada modelo. A
   * base não se navega.
   *
   * `?arquivados=incluir` PEDE os arquivados junto (ADR-0028). É pedido, não permissão: o serviço
   * só atende se o papel lido no banco for dono; o mecânico recebe o mesmo que receberia sem
   * pedir, sem recusa que confirme que há algo arquivado.
   */
  @Get()
  @Autenticada()
  listar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Query() consulta: Record<string, unknown>,
  ): Promise<ListaDeMarcas> {
    return this.catalogo.listar(contexto, pedeArquivados(consulta));
  }

  /**
   * Um modelo, com a marca e as motorizações. `?arquivados=incluir` pede as motorizações
   * arquivadas, com a mesma regra da lista.
   */
  @Get('modelos/:id')
  @Autenticada()
  abrirModelo(
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('id') id: string,
    @Query() consulta: Record<string, unknown>,
  ): Promise<ModeloAberto> {
    return this.catalogo.abrirModelo(contexto, id, pedeArquivados(consulta));
  }

  /**
   * RN-10-017 [INVIOLÁVEL]: só o dono. O corpo é `{ nome }`. A resposta é a linha e `avisos`
   * (ADR-0035), que informam e não impedem. Linha arquivada não é renomeada: 409
   * `MMO_LINHA_ARQUIVADA`. Nome ocupado: 409 `MMO_NOME_REPETIDO`, ou `MMO_NOME_DE_ARQUIVADO` com
   * `detalhes.linha` quando a dona do nome está arquivada.
   */
  @Patch(':nivel/:id')
  @Autenticada('dono')
  renomear(
    @Req() requisicao: Request,
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('nivel') nivel: string,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ): Promise<LinhaRenomeada> {
    const { nome } = lerCorpo(corpoDoNome, requisicao, corpo);
    return this.catalogo.renomear(contexto, nivel, id, nome);
  }

  /** RN-10-017 [INVIOLÁVEL]: só o dono. O corpo não é lido. */
  @Post(':nivel/:id/arquivar')
  @HttpCode(200)
  @Autenticada('dono')
  arquivar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('nivel') nivel: string,
    @Param('id') id: string,
  ): Promise<LinhaDoCatalogo> {
    return this.catalogo.arquivar(contexto, nivel, id);
  }

  /** RN-10-017 [INVIOLÁVEL]: só o dono. O corpo não é lido. */
  @Post(':nivel/:id/desarquivar')
  @HttpCode(200)
  @Autenticada('dono')
  desarquivar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('nivel') nivel: string,
    @Param('id') id: string,
  ): Promise<LinhaDoCatalogo> {
    return this.catalogo.desarquivar(contexto, nivel, id);
  }
}
