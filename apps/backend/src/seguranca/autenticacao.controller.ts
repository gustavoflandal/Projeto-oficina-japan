import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ehJson } from '../comum/corpo-json';
import { ErroDeNegocio } from '../comum/erro';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';
import {
  AutenticacaoService,
  SessaoAberta,
  SessaoAtual,
  SessaoRenovada,
} from './autenticacao.service';
import { lerCookieDeSessao, montarCookieDeSessao } from './cookie-de-sessao';
import { Autenticada, Publica, RequisicaoComAcesso } from './declaracoes';

/**
 * Os limites dependem só do que veio, nunca do que existe no banco. O teto da senha impede que
 * um corpo enorme vire trabalho de argon2.
 */
const entrada = z.strictObject({
  // Sem caractere de controle: o byte nulo faria o PostgreSQL recusar o parâmetro e a rota
  // pública responderia 500.
  email: z
    .string()
    .min(3)
    .max(200)
    .regex(/^[^\u0000-\u001f\u007f]+$/),
  senha: z.string().min(1).max(200),
});

@Controller('autenticacao')
export class AutenticacaoController {
  constructor(
    @Inject(AutenticacaoService) private readonly autenticacao: AutenticacaoService,
    @Inject(CONFIGURACAO) private readonly config: Configuracao,
  ) {}

  /**
   * A origem do pedido já foi conferida pela guarda, antes de chegar aqui (ver `guarda-de-acesso`).
   * Isso não é freio de tentativas: a LACUNA-014 continua aberta.
   */
  @Post('entrar')
  @HttpCode(200)
  @Publica('Entrada no sistema com email e senha: é aqui que o token nasce')
  async entrar(
    @Req() requisicao: Request,
    @Body() corpo: unknown,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<SessaoAberta> {
    // Antes de olhar o corpo: o que não é JSON não chega nem a ser conferido como entrada.
    if (!ehJson(requisicao)) throw new UnsupportedMediaTypeException();
    const lido = entrada.safeParse(corpo);
    // Sem detalhe do zod na exceção: ele repete o valor recebido, e o valor pode ser a senha.
    if (!lido.success) throw new BadRequestException();
    const { token, sessao } = await this.autenticacao.entrar(lido.data);
    this.gravarSessao(resposta, token, sessao.expiraEmSegundos);
    return sessao;
  }

  /**
   * Troca o cookie de sessão por outro, até o teto absoluto da sessão (ADR-0021): passadas as
   * horas da configuração desde a entrada, a renovação é recusada com 401 e o usuário entra de
   * novo. Perto do teto o cookie novo dura só o que resta.
   *
   * @Autenticada() sem papel: exige sessão válida de usuário que existe na oficina — a guarda lê o
   * usuário no banco agora — e nenhum papel. Dono e mecânico renovam a própria sessão.
   *
   * Corpo e consulta não são lidos: o que se renova é o token do cookie, o mesmo que a guarda leu.
   */
  @Post('renovar')
  @HttpCode(200)
  @Autenticada()
  renovar(
    @Req() requisicao: RequisicaoComAcesso,
    @Res({ passthrough: true }) resposta: Response,
  ): SessaoRenovada {
    if (requisicao.acesso === undefined) {
      throw new Error('Rota sem acesso resolvido: falta declarar a rota como @Autenticada');
    }
    const doCookie = lerCookieDeSessao(requisicao.headers.cookie);
    const renovada = doCookie === null ? null : this.autenticacao.renovar(doCookie);
    // Sem cookie, ou sessão no teto: para quem pede, a sessão acabou. Nenhum cookie é escrito.
    if (renovada === null) {
      throw new ErroDeNegocio('SEG_NAO_AUTENTICADO', 'RG-016', { status: HttpStatus.UNAUTHORIZED });
    }
    this.gravarSessao(resposta, renovada.token, renovada.sessao.expiraEmSegundos);
    return renovada.sessao;
  }

  /**
   * O que a tela precisa saber da sessão e que a entrada e a renovação não contam: o idioma — a
   * aba recarregada não sabe qual é —, o papel — para não oferecer ao mecânico o que só o dono faz
   * — e quanto falta para o teto absoluto, para avisar antes de a sessão acabar.
   *
   * @Autenticada() sem papel: cada um lê a própria sessão. Só leitura: não troca cookie, e não lê
   * corpo nem consulta. O papel sai do banco agora, nunca do token (RG-016 [INVIOLÁVEL]), e não
   * autoriza nada: a guarda continua cobrando rota a rota.
   */
  @Get('sessao')
  @Autenticada()
  async sessao(
    @Req() requisicao: RequisicaoComAcesso,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<SessaoAtual> {
    if (requisicao.acesso === undefined) {
      throw new Error('Rota sem acesso resolvido: falta declarar a rota como @Autenticada');
    }
    const doCookie = lerCookieDeSessao(requisicao.headers.cookie);
    const atual =
      doCookie === null ? null : await this.autenticacao.sessaoAtual(requisicao.acesso, doCookie);
    if (atual === null) {
      throw new ErroDeNegocio('SEG_NAO_AUTENTICADO', 'RG-016', { status: HttpStatus.UNAUTHORIZED });
    }
    resposta.setHeader('Cache-Control', 'no-store');
    return atual;
  }

  /** `Secure` vem da configuração tipada (`cookieSeguro`): aqui não se lê ambiente. */
  private gravarSessao(resposta: Response, token: string, validadeEmSegundos: number): void {
    resposta.setHeader(
      'Set-Cookie',
      montarCookieDeSessao(token, validadeEmSegundos, this.config.cookieSeguro),
    );
    // Resposta que cria sessão não pode ficar guardada em cache nenhum pelo caminho.
    resposta.setHeader('Cache-Control', 'no-store');
  }
}
