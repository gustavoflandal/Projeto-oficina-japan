/**
 * Cadastro de usuário de uma oficina. É o único lugar que grava em plataforma.usuario.
 *
 * Não há rota: quem cria o primeiro usuário é a abertura da oficina (ASS-1), e quem cria os
 * demais é a tela de usuários, que ainda não existe. Este arquivo existe agora porque o erro de
 * email repetido precisa de um dono.
 *
 * O email é único no sistema inteiro. Cadastrar na oficina B um email da oficina A bate na
 * restrição de unicidade, e a mensagem do banco diz qual email e qual restrição. Daqui sai um
 * erro só, igual para email repetido na própria oficina e em outra, sem o texto do banco.
 *
 * [LACUNA-016: a recusa em si ainda diz a um usuário autenticado que o email não está livre. Fechar
 *  isso de vez exige convite confirmado por email, que é decisão do dono do projeto]
 * [DEBITO: o cadastro tem piso de senha e não tem teto, e a entrada recusa senha acima de 200
 *  caracteres (autenticacao.controller.ts): quem cadastrar senha maior que 200 nunca consegue
 *  entrar. Falta o mesmo teto aqui — sessão-alvo: a que criar a primeira rota de cadastro de
 *  usuário (ASS-1, na abertura da oficina, ou a tela de usuários, o que vier antes)]
 * [DEBITO: LACUNA-015 — o requisito gravado na auditoria deste cadastro é RG-001, provisório. A
 *  auditoria é só de inclusão: a linha gravada com o ID provisório fica assim para sempre. O ID
 *  definitivo precisa existir antes de este cadastro rodar com dado real — sessão-alvo: a mesma
 *  da LACUNA-015, antes da ASS-1]
 */
import { Inject, Injectable } from '@nestjs/common';
import type { Idioma } from '../banco/leitura-de-autenticacao';
import { ContextoDeEmpresa, UnidadeDeTrabalho } from '../banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../comum/erro';
import { gerarResumoDaSenha, TAMANHO_MINIMO_DA_SENHA } from './senha';

export interface NovoUsuario {
  readonly email: string;
  readonly senha: string;
  /** Ausente: herda o idioma padrão da oficina. */
  readonly idioma?: Idioma;
}

/** As duas restrições que guardam a unicidade do email: a da tabela e a do índice de login. */
const RESTRICOES_DE_EMAIL = ['usuario_email_key', 'usuario_login_pkey'];
const VIOLACAO_DE_UNICIDADE = '23505';

function ehEmailRepetido(erro: unknown): boolean {
  if (typeof erro !== 'object' || erro === null) return false;
  const { code, constraint } = erro as { code?: unknown; constraint?: unknown };
  return (
    code === VIOLACAO_DE_UNICIDADE &&
    typeof constraint === 'string' &&
    RESTRICOES_DE_EMAIL.includes(constraint)
  );
}

@Injectable()
export class CadastroDeUsuario {
  constructor(@Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho) {}

  async criar(contexto: ContextoDeEmpresa, novo: NovoUsuario): Promise<{ usuarioId: string }> {
    if (novo.senha.length < TAMANHO_MINIMO_DA_SENHA) {
      throw new ErroDeNegocio('SEG_SENHA_CURTA', 'RG-001', { campo: 'senha' });
    }
    // O resumo é calculado antes de tocar o banco: email livre e email repetido custam o mesmo.
    const resumo = await gerarResumoDaSenha(novo.senha);
    const idioma = novo.idioma ?? null;
    try {
      return await this.unidade.emTransacao(contexto, async (cliente, transacao) => {
        const { rows } = await cliente.query<{ id: string }>(
          `insert into plataforma.usuario (empresa_id, email, senha_hash, idioma)
           values ($1, $2, $3, $4) returning id`,
          [transacao.empresaId, novo.email.trim().toLowerCase(), resumo, idioma],
        );
        const usuarioId = rows[0]!.id;
        // A auditoria é só de inclusão e não se apaga: não leva email, senha nem resumo.
        await transacao.auditar({
          entidade: 'plataforma.usuario',
          entidadeId: usuarioId,
          acao: 'CRIAR',
          requisito: 'RG-001',
          depois: { idioma },
        });
        return { usuarioId };
      });
    } catch (erro) {
      // Erro novo, sem `cause`: o original carrega o email no detalhe.
      if (ehEmailRepetido(erro)) throw new ErroDeNegocio('SEG_CADASTRO_RECUSADO', 'RG-001');
      throw erro;
    }
  }
}
