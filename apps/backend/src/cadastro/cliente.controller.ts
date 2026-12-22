/**
 * Rotas do cadastro de cliente (DOC-02).
 *
 * RG-016 e ADR-0020: toda rota declara o papel que exige.
 * - Cadastrar, editar, listar, abrir e conferir duplicata: `@Autenticada()`, sem papel específico.
 *   É de propósito — o mecânico cadastra e edita cliente (RN-02-010). Nessas rotas, o que depende
 *   de papel — receber cliente arquivado na lista e na busca (RN-02-013 [INVIOLÁVEL]) — é decidido
 *   no serviço, que lê o papel no banco; a rota só repassa o pedido. Abrir e editar pelo
 *   identificador não dependem de papel, nem para cliente arquivado (RN-02-014).
 * - Arquivar e desarquivar: `@Autenticada('dono')` (RN-02-009 [INVIOLÁVEL]).
 *
 * A declaração é presa à função exata do método. Decorador que embrulhe o método tem de ficar
 * ABAIXO de `@Autenticada`; por cima, a rota fica sem declaração e responde 403.
 *
 * RN-02-007 [INVIOLÁVEL]: não há rota para remover cliente, e não se acrescenta uma.
 *
 * RN-02-001 [INVIOLÁVEL]: a oficina vem da sessão (`@Contexto`), nunca do corpo nem da consulta. O
 * corpo é estrito: campo que não é do cadastro — `arquivado` e a oficina, em especial — é recusado,
 * e não ignorado.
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
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { ContextoDeEmpresa } from '../banco/unidade-de-trabalho';
import { ehJson } from '../comum/corpo-json';
import { Autenticada, Contexto } from '../seguranca/declaracoes';
import type { FichaDoCliente } from './cliente.repositorio';
import { ClienteService, ListaDeClientes } from './cliente.service';

/**
 * A forma do corpo, e só a forma. Obrigatoriedade, tamanho e escrita são do serviço, que responde
 * com o código de cada regra.
 */
const opcional = z.string().nullable().optional();
const corpoDoCliente = z.strictObject({
  nome: z.string().optional(),
  leitura: opcional,
  telefone: opcional,
  observacao: opcional,
});

/** O que está sendo digitado no cadastro, para o aviso de duplicata. Estrito também. */
const corpoDoAviso = z.strictObject({ nome: opcional, leitura: opcional, telefone: opcional });

function lerCorpo<T>(esquema: z.ZodType<T>, requisicao: Request, corpo: unknown): T {
  // ADR-0021: corpo só em JSON, conferido antes de olhar o corpo.
  if (!ehJson(requisicao)) throw new UnsupportedMediaTypeException();
  const lido = esquema.safeParse(corpo);
  // Sem detalhe do zod: ele repete o valor recebido, e o valor é dado pessoal.
  if (!lido.success) throw new BadRequestException();
  return lido.data;
}

/** O único valor que pede arquivados na lista. Qualquer outro é recusado, e não adivinhado. */
const INCLUIR = 'incluir';

/**
 * Um parâmetro de consulta: texto, ou ausente. Repetido (`?busca=a&busca=b`) ou em forma de objeto
 * (`?busca[x]=a`) é recusado, e não lido pela metade.
 */
function lerTermo(consulta: Record<string, unknown>, nome: string): string | undefined {
  const valor = Object.hasOwn(consulta, nome) ? consulta[nome] : undefined;
  if (valor === undefined) return undefined;
  if (typeof valor !== 'string') throw new BadRequestException();
  return valor;
}

@Controller('clientes')
export class ClienteController {
  constructor(@Inject(ClienteService) private readonly clientes: ClienteService) {}

  @Post()
  @Autenticada()
  criar(
    @Req() requisicao: Request,
    @Contexto() contexto: ContextoDeEmpresa,
    @Body() corpo: unknown,
  ): Promise<FichaDoCliente> {
    return this.clientes.criar(contexto, lerCorpo(corpoDoCliente, requisicao, corpo));
  }

  /**
   * `?busca=` procura por nome, leitura e telefone. Sem ela, ou vazia, a lista inteira, até o teto
   * (RN-02-012).
   *
   * `?arquivados=incluir` PEDE os arquivados junto (RN-02-013 [INVIOLÁVEL]). É pedido, não
   * permissão: o serviço só atende se o papel lido no banco for dono. Para o mecânico o parâmetro
   * não muda nada — a rota é a mesma e a resposta é a de quem não pediu.
   */
  @Get()
  @Autenticada()
  listar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Query() consulta: Record<string, unknown>,
  ): Promise<ListaDeClientes> {
    const arquivados = lerTermo(consulta, 'arquivados');
    if (arquivados !== undefined && arquivados !== INCLUIR) throw new BadRequestException();
    return this.clientes.listar(contexto, lerTermo(consulta, 'busca'), arquivados === INCLUIR);
  }

  /**
   * O aviso de duplicata do cadastro (RN-02-011), com o que está sendo digitado. É leitura, e é
   * POST: nome, leitura e telefone vão no CORPO, nunca na trilha — dado pessoal em endereço fica em
   * registro de proxy (DOC-02 §6, LACUNA-001). O que vier na trilha não é lido. Não grava nada.
   */
  @Post('parecidos')
  @HttpCode(200)
  @Autenticada()
  parecidos(
    @Req() requisicao: Request,
    @Contexto() contexto: ContextoDeEmpresa,
    @Body() corpo: unknown,
  ): Promise<ListaDeClientes> {
    const digitado = lerCorpo(corpoDoAviso, requisicao, corpo);
    return this.clientes.parecidos(contexto, {
      nome: digitado.nome ?? undefined,
      leitura: digitado.leitura ?? undefined,
      telefone: digitado.telefone ?? undefined,
    });
  }

  @Get(':id')
  @Autenticada()
  abrir(@Contexto() contexto: ContextoDeEmpresa, @Param('id') id: string): Promise<FichaDoCliente> {
    return this.clientes.abrir(contexto, id);
  }

  @Patch(':id')
  @Autenticada()
  editar(
    @Req() requisicao: Request,
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ): Promise<FichaDoCliente> {
    return this.clientes.editar(contexto, id, lerCorpo(corpoDoCliente, requisicao, corpo));
  }

  /** RN-02-009 [INVIOLÁVEL]: só o dono. O corpo não é lido. */
  @Post(':id/arquivar')
  @HttpCode(200)
  @Autenticada('dono')
  arquivar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('id') id: string,
  ): Promise<FichaDoCliente> {
    return this.clientes.arquivar(contexto, id);
  }

  /** RN-02-009 [INVIOLÁVEL]: só o dono. O corpo não é lido. */
  @Post(':id/desarquivar')
  @HttpCode(200)
  @Autenticada('dono')
  desarquivar(
    @Contexto() contexto: ContextoDeEmpresa,
    @Param('id') id: string,
  ): Promise<FichaDoCliente> {
    return this.clientes.desarquivar(contexto, id);
  }
}
