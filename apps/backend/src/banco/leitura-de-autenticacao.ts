/**
 * Leitura de autenticação: o ÚNICO caminho sancionado para achar dado sem contexto de oficina
 * (USOS_GLOBAIS, em contrato-de-tabelas.ts).
 *
 * O login tem o email e ainda não sabe de que oficina é o usuário. São dois passos:
 * 1. Sem contexto: plataforma.localizar_login devolve o identificador do usuário e o da oficina
 *    de um email exato. Nada mais sai do banco sem contexto.
 * 2. Com o contexto da oficina achada, dentro da unidade de trabalho e debaixo da RLS como
 *    qualquer consulta: o resumo da senha e o idioma.
 *
 * Quem chama recebe só o que o login precisa. Este arquivo não confere senha nem emite token.
 *
 * Email desconhecido percorre o MESMO caminho do conhecido: a mesma função, a mesma transação e a
 * mesma consulta, com identificadores sorteados que a RLS não deixa achar nada. Voltar antes de
 * abrir a transação faria o tempo de resposta dizer quais emails existem.
 */
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { POOL_BANCO } from '../infra/infra.module';
import { UnidadeDeTrabalho } from './unidade-de-trabalho';

export const IDIOMAS = ['pt-BR', 'ja'] as const;
export type Idioma = (typeof IDIOMAS)[number];

export interface CredencialDeLogin {
  readonly usuarioId: string;
  readonly empresaId: string;
  /** Resumo argon2id. Nunca vai para log nem para resposta. */
  readonly senhaHash: string;
  /** O idioma do usuário ou, se ele não tem um, o padrão da oficina. */
  readonly idioma: Idioma;
}

/** O que a tela precisa saber do usuário da sessão, e que não está no token. */
export interface PerfilDoUsuario {
  /** O idioma do usuário ou, se ele não tem um, o padrão da oficina. */
  readonly idioma: Idioma;
  /** Como está gravado. Quem decide se é papel é quem chama. */
  readonly papel: unknown;
}

@Injectable()
export class LeituraDeAutenticacao {
  constructor(
    @Inject(POOL_BANCO) private readonly pool: Pool,
    @Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho,
  ) {}

  /** Devolve null quando não há usuário com o email. */
  async porEmail(email: string): Promise<CredencialDeLogin | null> {
    const localizado = await this.pool.query<{ usuario_id: string; empresa_id: string }>(
      'select usuario_id, empresa_id from plataforma.localizar_login($1)',
      [email.trim().toLowerCase()],
    );
    // Sem usuário, o segundo passo roda do mesmo jeito, contra uma oficina e um usuário que não
    // existem: a RLS devolve zero linhas e o resultado é null.
    const login = localizado.rows[0] ?? { usuario_id: randomUUID(), empresa_id: randomUUID() };
    return this.unidade.emTransacao(
      {
        empresaId: login.empresa_id,
        autor: { tipo: 'SISTEMA', nome: 'autenticacao' },
        origem: 'TELA',
      },
      async (cliente) => {
        const { rows } = await cliente.query<{ senha_hash: string; idioma: Idioma }>(
          `select u.senha_hash, coalesce(u.idioma, e.idioma_padrao) as idioma
             from plataforma.usuario u
             join plataforma.empresa e on e.id = u.empresa_id
            where u.id = $1`,
          [login.usuario_id],
        );
        const usuario = rows[0];
        if (usuario === undefined) return null;
        return {
          usuarioId: login.usuario_id,
          empresaId: login.empresa_id,
          senhaHash: usuario.senha_hash,
          idioma: usuario.idioma,
        };
      },
    );
  }

  /**
   * O idioma e o papel de um usuário JÁ autenticado, ou null se ele não está na oficina. Com o
   * contexto da oficina do token, dentro da unidade de trabalho, debaixo da RLS e como texto, sem
   * nome de instrução preparada (proibição 13 do DOC-00 §7 [INVIOLÁVEL]). Não é leitura sem
   * contexto: mora aqui porque é a mesma consulta do segundo passo do login, sem o resumo da senha.
   */
  doUsuario(empresaId: string, usuarioId: string): Promise<PerfilDoUsuario | null> {
    return this.unidade.emTransacao(
      { empresaId, autor: { tipo: 'USUARIO', usuarioId }, origem: 'TELA' },
      async (cliente) => {
        const { rows } = await cliente.query<{ idioma: Idioma; papel: unknown }>(
          `select coalesce(u.idioma, e.idioma_padrao) as idioma, u.papel
             from plataforma.usuario u
             join plataforma.empresa e on e.id = u.empresa_id
            where u.id = $1`,
          [usuarioId],
        );
        return rows[0] ?? null;
      },
    );
  }
}
