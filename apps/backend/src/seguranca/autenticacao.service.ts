/**
 * Entrada no sistema com email e senha. Adaptado do chassi (ADR-0012): lá a oficina vinha do
 * CNPJ; aqui o email é único no sistema e a oficina sai dele, pela LeituraDeAutenticacao.
 *
 * Toda falha de entrada devolve a mesma resposta e custa o mesmo tempo, para não revelar que um
 * email existe. Quais oficinas são clientes é informação comercial.
 *
 * [LACUNA-015: o DOC-00 não tem ID de requisito para autenticação; os erros citam RG-001, porque
 *  é a entrada que estabelece o contexto de oficina]
 * [DEBITO: LACUNA-014 — não há limite de tentativas nem proteção contra negação de serviço; a
 *  tabela de credencial do chassi não foi copiada. Bloqueia produção — sessão-alvo: sessão
 *  própria de endurecimento da autenticação, antes da ASS-1]
 *
 * O token não vai mais no corpo da resposta: o serviço o entrega separado da sessão, e o
 * controlador o escreve no cookie (ADR-0021). A renovação troca um token ainda válido por outro,
 * até o teto absoluto da sessão, contado da entrada; é a metade da LACUNA-017 que está feita.
 *
 * [DEBITO: revogação de token — sessão de endurecimento da entrada. Não há registro de sessão no
 *  banco, então nada mata um token emitido antes do teto da sessão. Token roubado vale, renovado,
 *  até o teto (`Configuracao.tetoDaSessaoSegundos`), ou até o usuário sair da oficina, porque a
 *  guarda o lê no banco a cada pedido. É a metade aberta da LACUNA-017]
 */
import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Idioma, LeituraDeAutenticacao } from '../banco/leitura-de-autenticacao';
import { ErroDeNegocio } from '../comum/erro';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';
import { gerarResumoDaSenha, senhaConfere } from './senha';
import { ehPapel, type Papel } from './declaracoes';
import { marcaDaSessao } from './marca-de-sessao';
import {
  emitirTokenDeAcesso,
  lerSessaoDoToken,
  renovarTokenDeAcesso,
  restanteDaSessao,
  VALIDADE_DO_ACESSO_SEGUNDOS,
  type Acesso,
} from './token';

export interface Entrada {
  readonly email: string;
  readonly senha: string;
}

/**
 * O corpo da resposta de entrada. RG-010: nenhum identificador interno. O token não está aqui: a
 * página não o recebe, só o prazo, para saber quando pedir renovação.
 */
export interface SessaoAberta {
  readonly expiraEmSegundos: number;
  readonly idioma: Idioma;
}

/** O corpo da resposta de renovação: só o prazo novo. */
export interface SessaoRenovada {
  readonly expiraEmSegundos: number;
}

/**
 * O corpo da leitura da sessão: o que a tela precisa e nem a entrada nem a renovação contam.
 * RG-010: nenhum identificador interno.
 *
 * O papel aqui serve para a tela não oferecer o que o usuário não pode fazer. Não autoriza nada:
 * quem autoriza é a guarda, que lê o papel no banco a cada pedido (RG-016 [INVIOLÁVEL]).
 */
export interface SessaoAtual {
  readonly idioma: Idioma;
  readonly papel: Papel;
  /** Segundos até o teto absoluto da sessão (ADR-0021). Depois dele, só entrando de novo. */
  readonly terminaEmSegundos: number;
  /**
   * A marca desta sessão (ADR-0026): a página a guarda e a devolve em cabeçalho a cada pedido que
   * grava. Não é credencial, não autoriza nada, e não revela usuário nem oficina (RG-010).
   */
  readonly marca: string;
}

/**
 * O token ao lado do que vai no corpo, e nunca dentro dele: quem serializa `sessao` não tem como
 * levar o token junto por descuido.
 */
export interface ComToken<Sessao> {
  readonly token: string;
  readonly sessao: Sessao;
}

function credenciaisInvalidas(): ErroDeNegocio {
  return new ErroDeNegocio('SEG_CREDENCIAIS_INVALIDAS', 'RG-001', {
    status: HttpStatus.UNAUTHORIZED,
  });
}

@Injectable()
export class AutenticacaoService implements OnModuleInit {
  /**
   * Resumo de uma senha sorteada que ninguém conhece. É contra ele que a senha é conferida quando
   * o email não existe, para o custo do argon2 ser pago nos dois casos.
   */
  private resumoDeFachada: string | undefined;

  constructor(
    @Inject(LeituraDeAutenticacao) private readonly leitura: LeituraDeAutenticacao,
    @Inject(CONFIGURACAO) private readonly config: Configuracao,
  ) {}

  /** Na subida, e não na primeira recusa: a primeira não pode custar dois argon2. */
  async onModuleInit(): Promise<void> {
    this.resumoDeFachada = await gerarResumoDaSenha(randomBytes(32).toString('hex'));
  }

  async entrar(entrada: Entrada): Promise<ComToken<SessaoAberta>> {
    // Falha fechado. Sem o resumo de fachada a conferência do email inexistente não custaria
    // nada, e o tempo de resposta voltaria a dizer quais emails existem — em silêncio.
    const fachada = this.resumoDeFachada;
    if (fachada === undefined) {
      throw new Error('Resumo de fachada ausente: o login não atende antes de onModuleInit');
    }
    const credencial = await this.leitura.porEmail(entrada.email);
    // A conferência roda sempre, com o resumo do usuário ou com o de fachada.
    const confere = await senhaConfere(
      credencial === null ? fachada : credencial.senhaHash,
      entrada.senha,
    );
    if (credencial === null || !confere) throw credenciaisInvalidas();
    return {
      token: emitirTokenDeAcesso(
        { empresaId: credencial.empresaId, usuarioId: credencial.usuarioId },
        this.config.segredoDoToken,
      ),
      sessao: { expiraEmSegundos: VALIDADE_DO_ACESSO_SEGUNDOS, idioma: credencial.idioma },
    };
  }

  /**
   * Token novo para o mesmo usuário, na mesma oficina e na mesma sessão, ou null se o token não
   * vale ou a sessão chegou ao teto. Quem chama já passou pela guarda: o usuário foi achado no
   * banco agora. O prazo devolvido é o cheio ou o que resta até o teto.
   */
  renovar(token: string): ComToken<SessaoRenovada> | null {
    const renovado = renovarTokenDeAcesso(
      token,
      this.config.segredoDoToken,
      this.config.tetoDaSessaoSegundos,
    );
    if (renovado === null) return null;
    return { token: renovado.token, sessao: { expiraEmSegundos: renovado.expiraEmSegundos } };
  }

  /**
   * O idioma, o papel, quanto falta para o teto e a marca da sessão (ADR-0026), lidos agora — o
   * papel e o idioma no banco, o teto e a marca no token. Null se o token não vale ou o usuário não está mais na oficina. Quem chama já
   * passou pela guarda.
   */
  async sessaoAtual(acesso: Acesso, token: string): Promise<SessaoAtual | null> {
    const terminaEmSegundos = restanteDaSessao(
      token,
      this.config.segredoDoToken,
      this.config.tetoDaSessaoSegundos,
    );
    if (terminaEmSegundos === null) return null;
    const doToken = lerSessaoDoToken(token, this.config.segredoDoToken);
    if (doToken === null) return null;
    // O token é o do cookie que a guarda leu, e o acesso que ela resolveu saiu dele. Diferença
    // aqui é defeito de quem chamou: a marca de um token não descreve a sessão de outro.
    if (
      doToken.acesso.empresaId !== acesso.empresaId ||
      doToken.acesso.usuarioId !== acesso.usuarioId
    ) {
      throw new Error('O token lido não é o do acesso resolvido ao ler a sessão');
    }
    const perfil = await this.leitura.doUsuario(acesso.empresaId, acesso.usuarioId);
    if (perfil === null) return null;
    // A guarda já recusou valor que não é papel. Chegar aqui com um é defeito, não recusa.
    if (!ehPapel(perfil.papel)) throw new Error('Papel gravado fora da lista ao ler a sessão');
    return {
      idioma: perfil.idioma,
      papel: perfil.papel,
      terminaEmSegundos,
      marca: marcaDaSessao(doToken, this.config.segredoDoToken),
    };
  }
}
