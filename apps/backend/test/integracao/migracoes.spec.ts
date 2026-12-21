import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import {
  aplicarMigracoes,
  executarMigrador,
  MigracaoAlterada,
  OpcoesMigracao,
  PAPEIS_DE_CONEXAO,
  pastaPadraoDeMigracoes,
} from '../../src/banco/migrar';
import { BancoDeTeste, criarBancoDeTeste } from './apoio/banco-de-teste';

const SCHEMAS = [
  'plataforma',
  'oficina',
  'catalogo',
  'servico',
  'shaken',
  'importacao',
  'assinatura',
];

const opcoes: OpcoesMigracao = {
  senhas: {
    oficina_app: 'senha-de-teste-do-app',
    oficina_worker: 'senha-de-teste-do-worker',
  },
  pasta: pastaPadraoDeMigracoes(),
};

let banco: BancoDeTeste;
let pool: Pool;

/** Ambiente do processo do migrador, apontado para o banco deste teste. */
function ambienteDoMigrador(): NodeJS.ProcessEnv {
  return {
    TZ: 'Asia/Tokyo',
    BANCO_URL_MIGRACAO: banco.url,
    OFICINA_APP_SENHA: opcoes.senhas.oficina_app,
    OFICINA_WORKER_SENHA: opcoes.senhas.oficina_worker,
  };
}

function pastaComAsMigracoesE(extras: Record<string, string>): string {
  const pasta = mkdtempSync(join(tmpdir(), 'oficina-migracoes-'));
  cpSync(pastaPadraoDeMigracoes(), pasta, { recursive: true });
  for (const [nome, sql] of Object.entries(extras)) writeFileSync(join(pasta, nome), sql);
  return pasta;
}

async function existeSchema(nome: string): Promise<boolean> {
  const { rowCount } = await pool.query('select 1 from pg_namespace where nspname = $1', [nome]);
  return rowCount === 1;
}

beforeAll(async () => {
  banco = await criarBancoDeTeste('oficina_teste_migracoes');
  pool = new Pool({ connectionString: banco.url });
});

afterAll(async () => {
  // Se a preparação falhou, não há o que desfazer; o erro que importa é o dela.
  if (pool !== undefined) await pool.end();
  if (banco !== undefined) await banco.derrubar();
});

describe('Migrador (foco de revisão 4)', () => {
  // Roda antes de qualquer migração: prova que nada tocou o banco.
  test('fora de JST o migrador para antes de tocar o banco (RG-004)', async () => {
    const mensagens: string[] = [];
    await expect(
      executarMigrador({ ...ambienteDoMigrador(), TZ: 'UTC' }, (m) => mensagens.push(m)),
    ).rejects.toThrow(/TZ deve ser Asia\/Tokyo/);
    expect(mensagens).toEqual([]);
    expect(await existeSchema('plataforma')).toBe(false);
  });

  test('sem a senha de um papel o migrador para antes de tocar o banco', async () => {
    const { OFICINA_WORKER_SENHA: _, ...semSenha } = ambienteDoMigrador();
    await expect(executarMigrador(semSenha, () => undefined)).rejects.toThrow(
      /OFICINA_WORKER_SENHA ausente/,
    );
    expect(await existeSchema('plataforma')).toBe(false);
  });

  test('senha de papel curta é recusada sem aparecer na mensagem', async () => {
    const curta = { ...opcoes, senhas: { ...opcoes.senhas, oficina_app: 'curta-123' } };
    const erro = await aplicarMigracoes(pool, curta).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toContain('oficina_app');
    expect((erro as Error).message).not.toContain('curta-123');
    expect(await existeSchema('plataforma')).toBe(false);
  });

  test('aplicar duas vezes não aplica nada na segunda', async () => {
    const primeira = await aplicarMigracoes(pool, opcoes);
    const segunda = await aplicarMigracoes(pool, opcoes);
    expect(primeira).toContain('0001_fundacao.sql');
    expect(segunda).toEqual([]);
  });

  test('a segunda aplicação não altera o registro das migrações', async () => {
    const consulta = 'select versao, nome, resumo, aplicada_em from plataforma.migracao order by 1';
    const antes = await pool.query(consulta);
    await aplicarMigracoes(pool, opcoes);
    const depois = await pool.query(consulta);
    expect(antes.rows.length).toBeGreaterThan(0);
    expect(depois.rows).toEqual(antes.rows);
  });

  test('o processo do migrador lê a configuração, aplica e registra o que fez', async () => {
    const mensagens: string[] = [];
    await executarMigrador(ambienteDoMigrador(), (m) => mensagens.push(m));
    expect(mensagens).toEqual(['Migrações concluídas: 0 aplicadas']);
  });

  test('migração alterada depois de aplicada é recusada', async () => {
    const pasta = pastaComAsMigracoesE({ '0001_fundacao.sql': 'select 1;' });
    await expect(aplicarMigracoes(pool, { ...opcoes, pasta })).rejects.toThrow(MigracaoAlterada);
  });

  test('migração que falha é desfeita por inteiro e não fica registrada', async () => {
    const pasta = pastaComAsMigracoesE({
      '9999_quebrada.sql': 'create table plataforma.resto (id int); select 1 / 0;',
    });
    await expect(aplicarMigracoes(pool, { ...opcoes, pasta })).rejects.toThrow(/9999_quebrada/);
    const tabela = await pool.query("select to_regclass('plataforma.resto') as tabela");
    expect(tabela.rows[0].tabela).toBeNull();
    const registro = await pool.query("select 1 from plataforma.migracao where versao = '9999'");
    expect(registro.rowCount).toBe(0);
  });

  test('a trava consultiva é solta ao final, também depois de falha', async () => {
    const { rows } = await pool.query(
      "select count(*)::int as travas from pg_locks where locktype = 'advisory' and database = (select oid from pg_database where datname = current_database())",
    );
    expect(rows[0].travas).toBe(0);
  });
});

describe('Papéis de conexão (RG-001)', () => {
  const ATRIBUTOS =
    'select rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolcanlogin from pg_roles where rolname = any($1) order by rolname';

  test('os papéis da aplicação não têm BYPASSRLS', async () => {
    const { rows } = await pool.query(
      "select rolbypassrls from pg_roles where rolname in ('oficina_app','oficina_worker')",
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.rolbypassrls === false)).toBe(true);
  });

  test('os papéis da aplicação não são superusuário nem criam banco, papel ou replicação', async () => {
    const { rows } = await pool.query(ATRIBUTOS, [[...PAPEIS_DE_CONEXAO]]);
    expect(rows).toEqual(
      ['oficina_app', 'oficina_worker'].map((rolname) => ({
        rolname,
        rolsuper: false,
        rolbypassrls: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolcanlogin: true,
      })),
    );
  });

  test('papel que já existia com BYPASSRLS perde o privilégio na migração seguinte', async () => {
    await pool.query('alter role oficina_app bypassrls createdb');
    await aplicarMigracoes(pool, opcoes);
    const { rows } = await pool.query(ATRIBUTOS, [['oficina_app']]);
    expect(rows[0]).toMatchObject({ rolbypassrls: false, rolcreatedb: false, rolsuper: false });
  });

  test('os papéis não são membros de nenhum outro papel', async () => {
    const { rows } = await pool.query(
      'select m.roleid::regrole::text as de from pg_auth_members m where m.member::regrole::text = any($1)',
      [[...PAPEIS_DE_CONEXAO]],
    );
    expect(rows).toEqual([]);
  });
});

describe('Migração 0001: schemas e privilégios', () => {
  test('cria um schema por módulo', async () => {
    for (const schema of SCHEMAS) expect(await existeSchema(schema), schema).toBe(true);
  });

  test.each(PAPEIS_DE_CONEXAO)('%s usa os schemas mas não cria objeto neles', async (papel) => {
    const { rows } = await pool.query(
      `select s as schema, has_schema_privilege($1, s, 'usage') as usa, has_schema_privilege($1, s, 'create') as cria
         from unnest($2::text[]) s`,
      [papel, SCHEMAS],
    );
    expect(rows).toEqual(SCHEMAS.map((schema) => ({ schema, usa: true, cria: false })));
  });

  test.each(PAPEIS_DE_CONEXAO)('%s não cria objeto no schema public', async (papel) => {
    const { rows } = await pool.query(
      "select has_schema_privilege($1, 'public', 'create') as cria",
      [papel],
    );
    expect(rows[0].cria).toBe(false);
  });

  test.each(PAPEIS_DE_CONEXAO)('%s não alcança o controle das migrações', async (papel) => {
    const { rows } = await pool.query(
      `select has_table_privilege($1, 'plataforma.migracao', p) as pode
         from unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p`,
      [papel],
    );
    expect(rows.map((r) => r.pode)).toEqual([false, false, false, false, false]);
  });

  test('tabela nova em schema de módulo já nasce acessível aos papéis, sem truncate', async () => {
    await pool.query('create table oficina.sonda_de_privilegio (id int)');
    try {
      const { rows } = await pool.query(
        `select papel, p as privilegio, has_table_privilege(papel, 'oficina.sonda_de_privilegio', p) as pode
           from unnest($1::text[]) papel, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p
          order by papel, p`,
        [[...PAPEIS_DE_CONEXAO]],
      );
      expect(rows.filter((r) => r.privilegio !== 'truncate').every((r) => r.pode)).toBe(true);
      expect(rows.filter((r) => r.privilegio === 'truncate').some((r) => r.pode)).toBe(false);
    } finally {
      await pool.query('drop table oficina.sonda_de_privilegio');
    }
  });

  test('quem não tem papel da aplicação não conecta nem usa os schemas', async () => {
    const { rows } = await pool.query(
      `select has_database_privilege('public', current_database(), 'connect') as conecta,
              bool_or(has_schema_privilege('public', s, 'usage')) as usa
         from unnest($1::text[]) s`,
      [SCHEMAS],
    );
    expect(rows[0]).toEqual({ conecta: false, usa: false });
  });
});
