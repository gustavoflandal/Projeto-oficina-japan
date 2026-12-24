/**
 * Rotas do catálogo de marcas e modelos (DOC-10). O mesmo desenho de veiculo.controller.ts.
 *
 * RG-016 e ADR-0020: toda rota declara o papel.
 * - Sugerir: `@Autenticada()` — o mecânico cadastra veículo e recebe sugestão (RN-10-016). A
 *   sugestão é a mesma para os dois papéis: arquivado não é sugerido a ninguém.
 *
 * RN-10-019 [INVIOLÁVEL]: não há rota para apagar marca, modelo ou motorização, e não se
 * acrescenta uma. RN-10-008 [INVIOLÁVEL]: não há rota de "cadastrar modelo" — a linha nasce na
 * gravação do veículo.
 *
 * RN-10-001 [INVIOLÁVEL]: a oficina vem da sessão (`@Contexto`), nunca da consulta.
 */
import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import type { ContextoDeEmpresa } from '../banco/unidade-de-trabalho';
import { Autenticada, Contexto } from '../seguranca/declaracoes';
import { lerTermo } from './cliente.controller';
import { MarcasEModelosService, Nivel, NIVEIS, Sugestoes } from './marcas-e-modelos.service';

const PARAMETROS = ['nivel', 'marca', 'modelo', 'termo'];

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
}
