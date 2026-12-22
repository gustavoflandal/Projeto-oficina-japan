/**
 * Entrada no sistema com email e senha. Adaptado do chassi (ADR-0012): lá a oficina vinha do
 * CNPJ; aqui o email é único no sistema e a oficina sai dele, pela LeituraDeAutenticacao.
 *
 * Toda falha de entrada devolve a mesma resposta e custa o mesmo tempo, para não revelar que um
 * email existe. Quais oficinas são clientes é informação comercial.
 *
 * [LACUNA: o DOC-00 não tem ID de requisito para autenticação; os erros citam RG-001, porque é a
 *  entrada que estabelece o contexto de oficina]
 * [DEBITO: não há limite de tentativas nem bloqueio temporário; o chassi os guarda em tabela de
 *  credencial, que aqui não existe — sessão-alvo: revisão final da FND-2]
 */
import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Idioma, LeituraDeAutenticacao } from '../banco/leitura-de-autenticacao';
import { ErroDeNegocio } from '../comum/erro';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';
import { gerarResumoDaSenha, senhaConfere } from './senha';
import { emitirTokenDeAcesso, VALIDADE_DO_ACESSO_SEGUNDOS } from './token';

export interface Entrada {
  readonly email: string;
  readonly senha: string;
}

/** RG-010: nenhum identificador interno no corpo. O token é opaco para a interface. */
export interface SessaoAberta {
  readonly tokenDeAcesso: string;
  readonly expiraEmSegundos: number;
  readonly idioma: Idioma;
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
  private resumoDeFachada!: string;

  constructor(
    @Inject(LeituraDeAutenticacao) private readonly leitura: LeituraDeAutenticacao,
    @Inject(CONFIGURACAO) private readonly config: Configuracao,
  ) {}

  /** Na subida, e não na primeira recusa: a primeira não pode custar dois argon2. */
  async onModuleInit(): Promise<void> {
    this.resumoDeFachada = await gerarResumoDaSenha(randomBytes(32).toString('hex'));
  }

  async entrar(entrada: Entrada): Promise<SessaoAberta> {
    const credencial = await this.leitura.porEmail(entrada.email);
    // A conferência roda sempre, com o resumo do usuário ou com o de fachada.
    const confere = await senhaConfere(
      credencial === null ? this.resumoDeFachada : credencial.senhaHash,
      entrada.senha,
    );
    if (credencial === null || !confere) throw credenciaisInvalidas();
    return {
      tokenDeAcesso: emitirTokenDeAcesso(
        { empresaId: credencial.empresaId, usuarioId: credencial.usuarioId },
        this.config.segredoDoToken,
      ),
      expiraEmSegundos: VALIDADE_DO_ACESSO_SEGUNDOS,
      idioma: credencial.idioma,
    };
  }
}
