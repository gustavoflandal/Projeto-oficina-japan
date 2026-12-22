/**
 * Migrador do banco. Roda com o usuário dono do banco, nunca com oficina_app ou oficina_worker.
 * Não exige superusuário (serviço gerenciado não dá). O usuário de BANCO_URL_MIGRACAO precisa:
 *
 * - ser dono do banco;
 * - ter o atributo CREATEROLE;
 * - se oficina_app ou oficina_worker já existirem e não tiverem sido criados por ele, ter
 *   ADMIN OPTION sobre eles (`GRANT oficina_app TO <usuário> WITH ADMIN OPTION`, dado por um
 *   administrador). No PostgreSQL 16, CREATEROLE sozinho só altera papel que o próprio usuário
 *   criou. Sem isso o migrador para, nomeando o papel.
 *
 * 1. Garante os papéis de conexão oficina_app (API) e oficina_worker (tarefas em segundo plano):
 *    sem superusuário e sem BYPASSRLS, para que a RLS valha para eles (RG-001). A senha vai ao
 *    servidor já como verificador SCRAM-SHA-256, nunca em claro (RG-015).
 * 2. Aplica as migrações pendentes, uma transação por arquivo.
 *    Os dois passos correm sob a mesma trava consultiva, um de cada vez.
 * 3. Recusa seguir se uma migração já aplicada foi alterada: migração só anda para frente.
 *
 * O processo lê o ambiente uma única vez, por carregarConfiguracaoDeMigracao, antes de qualquer
 * operação. É ela que exige JST (RG-004) e nomeia a variável ausente.
 *
 * [DEBITO: migração que sumiu da pasta, ou arquivo novo com versão menor que a última aplicada,
 *  passa em silêncio: o migrador só compara o que está na pasta com o que está registrado —
 *  sessão-alvo: antes da primeira implantação]
 */
import { join } from 'node:path';
import { escapeIdentifier, escapeLiteral, Pool, PoolClient } from 'pg';
import { carregarConfiguracaoDeMigracao } from '../config/configuracao';
import { lerMigracoes, Migracao } from './migracoes';
import { verificadorScram } from './verificador-scram';

export const PAPEIS_DE_CONEXAO = ['oficina_app', 'oficina_worker'] as const;
const TRAVA_MIGRACAO = 4_712_026; // identificador fixo da trava consultiva do migrador
const TAMANHO_MINIMO_SENHA = 12;

/** Senha de cada papel a garantir, pelo nome do papel. */
export type SenhasDosPapeis = Readonly<Record<string, string>>;

export interface OpcoesMigracao {
  pasta: string;
  registrar?: (mensagem: string) => void;
}

export class MigracaoAlterada extends Error {
  constructor(versao: string) {
    super(`A migração ${versao} foi alterada depois de aplicada. Crie uma nova migração.`);
    this.name = 'MigracaoAlterada';
  }
}

/** Uma conexão só, do início ao fim: a trava consultiva pertence à sessão. */
async function sobTrava<T>(pool: Pool, operacao: (cliente: PoolClient) => Promise<T>): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query('select pg_advisory_lock($1)', [TRAVA_MIGRACAO]);
    return await operacao(cliente);
  } finally {
    await cliente.query('select pg_advisory_unlock($1)', [TRAVA_MIGRACAO]).catch(() => undefined);
    cliente.release();
  }
}

/** Atributos que um papel de conexão não pode ter, pela coluna de pg_roles. */
const PRIVILEGIOS_INDEVIDOS = [
  ['rolsuper', 'superuser'],
  ['rolbypassrls', 'bypassrls'],
  ['rolcreatedb', 'createdb'],
  ['rolcreaterole', 'createrole'],
  ['rolreplication', 'replication'],
] as const;

type AtributosDoPapel = Record<(typeof PRIVILEGIOS_INDEVIDOS)[number][0], boolean>;

/**
 * Tira do papel existente os privilégios que estiverem ligados, e só eles. Em PostgreSQL 16,
 * ALTER ROLE que cita SUPERUSER ou NOSUPERUSER exige superusuário, e serviço gerenciado não dá
 * superusuário: por isso o atributo que já está certo não é citado. Se o migrador não consegue
 * tirar um privilégio indevido, para aqui: papel com BYPASSRLS fura a RLS (RG-001).
 */
async function tirarPrivilegiosIndevidos(
  cliente: PoolClient,
  papel: string,
  atributos: AtributosDoPapel,
): Promise<void> {
  for (const [coluna, atributo] of PRIVILEGIOS_INDEVIDOS) {
    if (!atributos[coluna]) continue;
    try {
      await cliente.query(`alter role ${escapeIdentifier(papel)} no${atributo}`);
    } catch (erro) {
      throw new Error(
        `Não foi possível tirar o atributo ${atributo} do papel ${papel}: ${(erro as Error).message}`,
      );
    }
  }
}

/**
 * Falha ao criar ou alterar um papel, com o papel e a causa provável. O PostgreSQL diz só
 * "permission denied to alter role", sem dizer qual; a mensagem dele não repete o comando.
 */
function falhaNoPapel(acao: string, papel: string, causaProvavel: string, erro: unknown): Error {
  return new Error(
    `Não foi possível ${acao} ${papel}: ${(erro as Error).message}. Causa provável: ${causaProvavel}`,
  );
}

/**
 * Cria cada papel recebido ou, se já existe, redefine a senha e tira privilégio indevido: sempre
 * com login, sem superusuário e sem BYPASSRLS. Papel é objeto do cluster, não do banco: chamar
 * isto altera o papel para todos os bancos. Por isso recebe a lista de papéis, e os testes passam
 * descartáveis.
 *
 * RG-015 [INVIOLÁVEL]: a senha não vai em claro em comando nenhum. O servidor grava no log o
 * comando que falha, e o log de um banco gerenciado fica no painel do provedor. Vai o verificador
 * SCRAM-SHA-256, que o PostgreSQL guarda como veio.
 */
export async function garantirPapeis(pool: Pool, senhas: SenhasDosPapeis): Promise<void> {
  // Tudo é conferido e calculado antes de abrir conexão: senha ruim não deixa papel pela metade.
  const verificadores = new Map<string, string>();
  for (const [papel, senha] of Object.entries(senhas)) {
    if (senha.length < TAMANHO_MINIMO_SENHA) {
      throw new Error(
        `A senha de ${papel} precisa ter ao menos ${TAMANHO_MINIMO_SENHA} caracteres`,
      );
    }
    try {
      verificadores.set(papel, verificadorScram(senha));
    } catch (erro) {
      throw new Error(`A senha de ${papel} não serve: ${(erro as Error).message}`);
    }
  }
  await sobTrava(pool, async (cliente) => {
    for (const [papel, verificador] of verificadores) {
      const senhaCifrada = escapeLiteral(verificador);
      const existente = await cliente.query<AtributosDoPapel>(
        `select ${PRIVILEGIOS_INDEVIDOS.map(([coluna]) => coluna).join(', ')} from pg_roles where rolname = $1`,
        [papel],
      );
      if (existente.rowCount === 0) {
        try {
          await cliente.query(
            `create role ${escapeIdentifier(papel)} login nosuperuser nobypassrls nocreatedb nocreaterole noreplication inherit password ${senhaCifrada}`,
          );
        } catch (erro) {
          throw falhaNoPapel(
            'criar o papel',
            papel,
            'o usuário de BANCO_URL_MIGRACAO não tem o atributo CREATEROLE.',
            erro,
          );
        }
        continue;
      }
      await tirarPrivilegiosIndevidos(cliente, papel, existente.rows[0]);
      try {
        await cliente.query(
          `alter role ${escapeIdentifier(papel)} login inherit password ${senhaCifrada}`,
        );
      } catch (erro) {
        throw falhaNoPapel(
          'redefinir a senha do papel',
          papel,
          'o papel já existia e o usuário de BANCO_URL_MIGRACAO não tem CREATEROLE ou não tem ' +
            'ADMIN OPTION sobre ele. No PostgreSQL 16, CREATEROLE só altera papel que o próprio ' +
            `usuário criou. Peça a um administrador: GRANT ${escapeIdentifier(papel)} TO ` +
            '<usuário do migrador> WITH ADMIN OPTION.',
          erro,
        );
      }
    }
  });
}

/**
 * Aplica as migrações pendentes e devolve os arquivos aplicados nesta execução; lista vazia
 * quando o banco já estava em dia. O pool precisa conectar como o papel dono do banco, e os
 * papéis de conexão já precisam existir (garantirPapeis): a 0001 concede privilégios a eles.
 */
export async function aplicarMigracoes(pool: Pool, opcoes: OpcoesMigracao): Promise<string[]> {
  const registrar = opcoes.registrar ?? (() => undefined);
  const migracoes = lerMigracoes(opcoes.pasta);
  return sobTrava(pool, async (cliente) => {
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
  });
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

export interface OpcoesDoMigrador {
  senhas: SenhasDosPapeis;
  pasta: string;
  registrar: (mensagem: string) => void;
}

/**
 * O miolo do migrador: garante os papéis recebidos, aplica o pendente e registra o total.
 * Recebe o pool e os papéis para poder ser testado com papéis descartáveis.
 */
export async function migrarBanco(pool: Pool, opcoes: OpcoesDoMigrador): Promise<string[]> {
  await garantirPapeis(pool, opcoes.senhas);
  const aplicadas = await aplicarMigracoes(pool, {
    pasta: opcoes.pasta,
    registrar: opcoes.registrar,
  });
  opcoes.registrar(`Migrações concluídas: ${aplicadas.length} aplicadas`);
  return aplicadas;
}

/**
 * O processo do migrador. A configuração é carregada antes de abrir conexão: fora de JST ou com
 * variável ausente, nada toca o banco. Só aqui os papéis de conexão recebem a senha de verdade.
 */
export async function executarMigrador(
  fonte: NodeJS.ProcessEnv,
  registrar: (mensagem: string) => void,
): Promise<void> {
  const configuracao = carregarConfiguracaoDeMigracao(fonte);
  const senhas: Record<(typeof PAPEIS_DE_CONEXAO)[number], string> = {
    oficina_app: configuracao.appSenha,
    oficina_worker: configuracao.workerSenha,
  };
  const pool = new Pool({
    connectionString: configuracao.bancoUrlMigracao,
    application_name: 'oficina-migrador',
    max: 1,
  });
  try {
    await migrarBanco(pool, { senhas, pasta: pastaPadraoDeMigracoes(), registrar });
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
