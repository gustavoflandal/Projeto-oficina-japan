/**
 * Migrador do banco. Roda com o usuário dono do banco, nunca com oficina_app ou oficina_worker.
 *
 * 1. Garante os papéis de conexão oficina_app (API) e oficina_worker (tarefas em segundo plano):
 *    sem superusuário e sem BYPASSRLS, para que a RLS valha para eles (RG-001).
 * 2. Aplica as migrações pendentes, uma transação por arquivo, sob trava consultiva.
 * 3. Recusa seguir se uma migração já aplicada foi alterada: migração só anda para frente.
 *
 * O processo lê o ambiente uma única vez, por carregarConfiguracaoDeMigracao, antes de qualquer
 * operação. É ela que exige JST (RG-004) e nomeia a variável ausente.
 */
import { join } from 'node:path';
import { escapeLiteral, Pool, PoolClient } from 'pg';
import { carregarConfiguracaoDeMigracao } from '../config/configuracao';
import { lerMigracoes, Migracao } from './migracoes';

export const PAPEIS_DE_CONEXAO = ['oficina_app', 'oficina_worker'] as const;
const TRAVA_MIGRACAO = 4_712_026; // identificador fixo da trava consultiva do migrador
const TAMANHO_MINIMO_SENHA = 12;

export interface OpcoesMigracao {
  senhas: Record<(typeof PAPEIS_DE_CONEXAO)[number], string>;
  pasta: string;
  registrar?: (mensagem: string) => void;
}

export class MigracaoAlterada extends Error {
  constructor(versao: string) {
    super(`A migração ${versao} foi alterada depois de aplicada. Crie uma nova migração.`);
    this.name = 'MigracaoAlterada';
  }
}

/**
 * Aplica as migrações pendentes e devolve os arquivos aplicados nesta execução; lista vazia
 * quando o banco já estava em dia. O pool precisa conectar como o papel dono do banco.
 */
export async function aplicarMigracoes(pool: Pool, opcoes: OpcoesMigracao): Promise<string[]> {
  const registrar = opcoes.registrar ?? (() => undefined);
  for (const papel of PAPEIS_DE_CONEXAO) {
    if (opcoes.senhas[papel].length < TAMANHO_MINIMO_SENHA) {
      throw new Error(
        `A senha de ${papel} precisa ter ao menos ${TAMANHO_MINIMO_SENHA} caracteres`,
      );
    }
  }
  const migracoes = lerMigracoes(opcoes.pasta);
  // Uma conexão só, do início ao fim: a trava consultiva pertence à sessão.
  const cliente = await pool.connect();
  try {
    await cliente.query('select pg_advisory_lock($1)', [TRAVA_MIGRACAO]);
    await garantirPapeis(cliente, opcoes.senhas);
    await cliente.query(`
      create schema if not exists plataforma;
      create table if not exists plataforma.migracao (
        versao     text primary key,
        nome       text not null,
        resumo     char(64) not null,
        aplicada_em timestamptz not null default now()
      );
      revoke all on plataforma.migracao from public;
    `);
    const aplicadasAntes = await cliente.query<{ versao: string; resumo: string }>(
      'select versao, resumo from plataforma.migracao order by versao',
    );
    const registradas = new Map(aplicadasAntes.rows.map((linha) => [linha.versao, linha.resumo]));
    const aplicadas: string[] = [];
    for (const migracao of migracoes) {
      const resumo = registradas.get(migracao.versao);
      if (resumo !== undefined) {
        if (resumo !== migracao.resumo) throw new MigracaoAlterada(migracao.versao);
        continue;
      }
      await aplicar(cliente, migracao);
      aplicadas.push(`${migracao.versao}_${migracao.nome}.sql`);
      registrar(`Migração ${migracao.versao}_${migracao.nome} aplicada`);
    }
    return aplicadas;
  } finally {
    await cliente.query('select pg_advisory_unlock($1)', [TRAVA_MIGRACAO]).catch(() => undefined);
    cliente.release();
  }
}

async function garantirPapeis(
  cliente: PoolClient,
  senhas: OpcoesMigracao['senhas'],
): Promise<void> {
  for (const papel of PAPEIS_DE_CONEXAO) {
    const existe = await cliente.query('select 1 from pg_roles where rolname = $1', [papel]);
    const acao = existe.rowCount === 0 ? 'create' : 'alter';
    await cliente.query(
      `${acao} role ${papel} login nosuperuser nobypassrls nocreatedb nocreaterole noreplication inherit password ${escapeLiteral(senhas[papel])}`,
    );
  }
}

async function aplicar(cliente: PoolClient, migracao: Migracao): Promise<void> {
  await cliente.query('begin');
  try {
    await cliente.query(migracao.sql);
    await cliente.query(
      'insert into plataforma.migracao (versao, nome, resumo) values ($1, $2, $3)',
      [migracao.versao, migracao.nome, migracao.resumo],
    );
    await cliente.query('commit');
  } catch (erro) {
    await cliente.query('rollback');
    throw new Error(
      `Falha na migração ${migracao.versao}_${migracao.nome}: ${(erro as Error).message}`,
    );
  }
}

export function pastaPadraoDeMigracoes(): string {
  return join(__dirname, '..', '..', 'migracoes');
}

/**
 * O processo do migrador. A configuração é carregada antes de abrir conexão: fora de JST ou com
 * variável ausente, nada toca o banco.
 */
export async function executarMigrador(
  fonte: NodeJS.ProcessEnv,
  registrar: (mensagem: string) => void,
): Promise<void> {
  const configuracao = carregarConfiguracaoDeMigracao(fonte);
  const pool = new Pool({
    connectionString: configuracao.bancoUrlMigracao,
    application_name: 'oficina-migrador',
    max: 1,
  });
  try {
    const aplicadas = await aplicarMigracoes(pool, {
      senhas: { oficina_app: configuracao.appSenha, oficina_worker: configuracao.workerSenha },
      pasta: pastaPadraoDeMigracoes(),
      registrar,
    });
    registrar(`Migrações concluídas: ${aplicadas.length} aplicadas`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  const escrever = (nivel: string, mensagem: string) =>
    process.stdout.write(
      `${JSON.stringify({ momento: new Date().toISOString(), nivel, perfil: 'migrador', mensagem })}\n`,
    );
  executarMigrador(process.env, (mensagem) => escrever('info', mensagem)).catch((erro: Error) => {
    escrever('fatal', erro.message);
    process.exit(1);
  });
}
