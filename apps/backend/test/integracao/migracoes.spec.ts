import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, Pool } from 'pg';
import {
  aplicarMigracoes,
  executarMigrador,
  garantirPapeis,
  MigracaoAlterada,
  migrarBanco,
  OpcoesMigracao,
  PAPEIS_DE_CONEXAO,
  pastaPadraoDeMigracoes,
} from '../../src/banco/migrar';
import {
  concessoesForaDoContrato,
  tabelasSemRlsForcado,
} from '../../src/banco/contrato-de-tabelas';
import { verificadorScram } from '../../src/banco/verificador-scram';
import { ErroDeConfiguracao } from '../../src/config/configuracao';
import { BancoDeTeste, criarBancoDeTeste } from './apoio/banco-de-teste';
import {
  criarPapeisDeConexaoAusentes,
  derrubarPapeisDescartaveis,
  nomeDePapelDescartavel,
  PREFIXO_DE_PAPEL_DESCARTAVEL,
} from './apoio/papeis-de-teste';

const SCHEMAS = [
  'plataforma',
  'oficina',
  'catalogo',
  'servico',
  'shaken',
  'importacao',
  'assinatura',
];

const opcoes: OpcoesMigracao = { pasta: pastaPadraoDeMigracoes() };
const ARQUIVO_DA_0009 = '0009_veiculo_com_modelo_cadastrado.sql';
const SENHA_DE_TESTE = 'senha-de-papel-descartavel';

let banco: BancoDeTeste;
let pool: Pool;

/**
 * Ambiente do processo do migrador apontado para uma porta fechada, nunca para o cluster: se a
 * recusa regredir, o teste cai em erro de conexão em vez de redefinir a senha dos papéis reais.
 */
const AMBIENTE_SEM_BANCO: NodeJS.ProcessEnv = {
  TZ: 'Asia/Tokyo',
  BANCO_URL_MIGRACAO: 'postgres://ninguem@127.0.0.1:1/banco_que_nao_existe',
  OFICINA_APP_SENHA: SENHA_DE_TESTE,
  OFICINA_WORKER_SENHA: SENHA_DE_TESTE,
};

/** Pool que age como um papel sem superusuário, para o migrador de serviço gerenciado. */
function poolComo(papel: string): Pool {
  return new Pool({ connectionString: banco.url, options: `-c role=${papel}`, max: 1 });
}

/** Toda pasta temporária que este arquivo cria, para remover ao final: nada sobra em /tmp. */
const pastasTemporarias: string[] = [];

function pastaTemporaria(): string {
  const pasta = mkdtempSync(join(tmpdir(), 'oficina-migracoes-'));
  pastasTemporarias.push(pasta);
  return pasta;
}

function pastaComAsMigracoesE(extras: Record<string, string>): string {
  const pasta = pastaTemporaria();
  cpSync(pastaPadraoDeMigracoes(), pasta, { recursive: true });
  for (const [nome, sql] of Object.entries(extras)) writeFileSync(join(pasta, nome), sql);
  return pasta;
}

/**
 * As migrações reais até a versão dada, e só elas: o banco como estava antes da 0003, e depois
 * dela. A pasta inteira não serve para quem afirma a lista do que foi aplicado — migração que
 * vier depois mudaria a lista.
 */
function pastaAte(ultima: '0002' | '0003' | '0004' | '0008' | '0009'): string {
  const pasta = pastaTemporaria();
  const arquivos = [
    '0001_fundacao.sql',
    '0002_oficina_e_usuario.sql',
    '0003_papel_do_usuario.sql',
    '0004_cliente_e_veiculo.sql',
    '0005_piso_do_telefone.sql',
    '0006_cliente_sem_leitura.sql',
    '0007_veiculo_modelo_normalizado.sql',
    '0008_marcas_e_modelos.sql',
    ARQUIVO_DA_0009,
  ].filter((arquivo) => arquivo.slice(0, 4) <= ultima);
  for (const arquivo of arquivos) {
    cpSync(join(pastaPadraoDeMigracoes(), arquivo), join(pasta, arquivo));
  }
  return pasta;
}

async function existeSchema(nome: string): Promise<boolean> {
  const { rowCount } = await pool.query('select 1 from pg_namespace where nspname = $1', [nome]);
  return rowCount === 1;
}

beforeAll(async () => {
  banco = await criarBancoDeTeste('oficina_teste_migracoes');
  pool = new Pool({ connectionString: banco.url });
  await criarPapeisDeConexaoAusentes(pool);
});

afterAll(async () => {
  // Se a preparação falhou, não há o que desfazer; o erro que importa é o dela.
  if (pool !== undefined) await pool.end();
  if (banco !== undefined) await banco.derrubar();
});

afterAll(() => {
  for (const pasta of pastasTemporarias) rmSync(pasta, { recursive: true, force: true });
});

describe('Migrador (foco de revisão 4)', () => {
  test('fora de JST o processo para na configuração, antes de abrir conexão (RG-004)', async () => {
    const mensagens: string[] = [];
    const erro = await executarMigrador({ ...AMBIENTE_SEM_BANCO, TZ: 'UTC' }, (m) =>
      mensagens.push(m),
    ).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(ErroDeConfiguracao);
    expect((erro as Error).message).toContain('TZ deve ser Asia/Tokyo');
    expect(mensagens).toEqual([]);
  });

  test('sem a senha de um papel o processo para na configuração, antes de abrir conexão', async () => {
    const { OFICINA_WORKER_SENHA: _, ...semSenha } = AMBIENTE_SEM_BANCO;
    const erro = await executarMigrador(semSenha, () => undefined).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(ErroDeConfiguracao);
    expect((erro as Error).message).toContain('OFICINA_WORKER_SENHA ausente');
  });

  test('com a configuração válida o processo chega a tentar a conexão', async () => {
    const erro = await executarMigrador(AMBIENTE_SEM_BANCO, () => undefined).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(erro).not.toBeInstanceOf(ErroDeConfiguracao);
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

  test('o miolo do migrador garante os papéis recebidos, aplica o pendente e registra', async () => {
    const papel = nomeDePapelDescartavel();
    const pasta = pastaComAsMigracoesE({
      '9998_sonda.sql': 'create table plataforma.sonda_do_miolo (id int);',
    });
    const mensagens: string[] = [];
    try {
      const aplicadas = await migrarBanco(pool, {
        senhas: { [papel]: SENHA_DE_TESTE },
        pasta,
        registrar: (m) => mensagens.push(m),
      });
      expect(aplicadas).toEqual(['9998_sonda.sql']);
      expect(mensagens).toEqual([
        'Migração 9998_sonda aplicada',
        'Migrações concluídas: 1 aplicadas',
      ]);
      const { rows } = await pool.query(
        'select rolbypassrls, rolsuper, rolcanlogin from pg_roles where rolname = $1',
        [papel],
      );
      expect(rows).toEqual([{ rolbypassrls: false, rolsuper: false, rolcanlogin: true }]);
    } finally {
      await derrubarPapeisDescartaveis(pool, [papel]);
    }
  });

  test('o miolo recusa senha curta antes de aplicar qualquer migração', async () => {
    const papel = nomeDePapelDescartavel();
    const pasta = pastaComAsMigracoesE({ '9997_nao_aplica.sql': 'select 1;' });
    await expect(
      migrarBanco(pool, { senhas: { [papel]: 'curta-123' }, pasta, registrar: () => undefined }),
    ).rejects.toThrow(papel);
    const { rowCount } = await pool.query(
      "select 1 from plataforma.migracao where versao = '9997'",
    );
    expect(rowCount).toBe(0);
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

describe('Garantia de papéis (RG-001), só com papéis descartáveis', () => {
  const ATRIBUTOS =
    'select rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolcanlogin from pg_roles where rolname = $1';
  const SEM_PRIVILEGIO = {
    rolsuper: false,
    rolbypassrls: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolcanlogin: true,
  };
  let descartaveis: string[] = [];

  function descartavel(): string {
    const papel = nomeDePapelDescartavel();
    descartaveis.push(papel);
    return papel;
  }

  afterEach(async () => {
    await derrubarPapeisDescartaveis(pool, descartaveis);
    descartaveis = [];
  });

  test('papel novo nasce com login e sem nenhum privilégio de cluster', async () => {
    const papel = descartavel();
    await garantirPapeis(pool, { [papel]: SENHA_DE_TESTE });
    const { rows } = await pool.query(ATRIBUTOS, [papel]);
    expect(rows).toEqual([SEM_PRIVILEGIO]);
  });

  test('papel que já existia com BYPASSRLS e superusuário perde os privilégios', async () => {
    const papel = descartavel();
    await pool.query(
      `create role ${papel} nologin superuser bypassrls createdb createrole replication`,
    );
    const antes = await pool.query(ATRIBUTOS, [papel]);
    expect(antes.rows[0]).toMatchObject({ rolbypassrls: true, rolsuper: true });
    await garantirPapeis(pool, { [papel]: SENHA_DE_TESTE });
    const depois = await pool.query(ATRIBUTOS, [papel]);
    expect(depois.rows).toEqual([SEM_PRIVILEGIO]);
  });

  test('garantir duas vezes não falha porque o papel já existe', async () => {
    const [um, outro] = [descartavel(), descartavel()];
    const senhas = { [um]: SENHA_DE_TESTE, [outro]: SENHA_DE_TESTE };
    await garantirPapeis(pool, senhas);
    await expect(garantirPapeis(pool, senhas)).resolves.toBeUndefined();
    const { rowCount } = await pool.query('select 1 from pg_roles where rolname = any($1)', [
      [um, outro],
    ]);
    expect(rowCount).toBe(2);
  });

  test('senha curta é recusada sem criar papel algum e sem aparecer na mensagem', async () => {
    const [bom, ruim] = [descartavel(), descartavel()];
    const erro = await garantirPapeis(pool, { [bom]: SENHA_DE_TESTE, [ruim]: 'curta-123' }).catch(
      (e: Error) => e,
    );
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toContain(ruim);
    expect((erro as Error).message).not.toContain('curta-123');
    const { rowCount } = await pool.query('select 1 from pg_roles where rolname = any($1)', [
      [bom, ruim],
    ]);
    expect(rowCount).toBe(0);
  });

  test('migrador sem superusuário garante o mesmo papel duas vezes (serviço gerenciado)', async () => {
    const [dono, papel] = [descartavel(), descartavel()];
    await pool.query(`create role ${dono} nologin nosuperuser createrole`);
    const comoDono = poolComo(dono);
    try {
      await garantirPapeis(comoDono, { [papel]: SENHA_DE_TESTE });
      await expect(
        garantirPapeis(comoDono, { [papel]: `${SENHA_DE_TESTE}-nova` }),
      ).resolves.toBeUndefined();
    } finally {
      await comoDono.end();
    }
    const { rows } = await pool.query(ATRIBUTOS, [papel]);
    expect(rows).toEqual([SEM_PRIVILEGIO]);
  });

  test('migrador que não consegue tirar um privilégio indevido falha nomeando atributo e papel', async () => {
    const [dono, papel] = [descartavel(), descartavel()];
    await pool.query(`create role ${dono} nologin nosuperuser createrole`);
    await pool.query(`create role ${papel} nologin bypassrls`);
    const comoDono = poolComo(dono);
    try {
      const erro = await garantirPapeis(comoDono, { [papel]: SENHA_DE_TESTE }).catch(
        (e: Error) => e,
      );
      expect(erro).toBeInstanceOf(Error);
      expect((erro as Error).message).toContain('bypassrls');
      expect((erro as Error).message).toContain(papel);
      expect((erro as Error).message).not.toContain(SENHA_DE_TESTE);
    } finally {
      await comoDono.end();
    }
  });

  /**
   * RG-015 [INVIOLÁVEL]: a senha do papel não pode ir em claro ao servidor. O PostgreSQL grava o
   * comando que falha no log, com a configuração padrão, e em serviço gerenciado o log vai para o
   * painel do provedor.
   */
  describe('a senha do papel não viaja em claro (RG-015)', () => {
    const SENHA_NOVA = `${SENHA_DE_TESTE}-nova`;

    /** Todo texto de comando e todo parâmetro que o driver mandou ao servidor. */
    async function comandosEnviadosDurante(operacao: () => Promise<unknown>): Promise<string> {
      const espiao = vi.spyOn(Client.prototype, 'query');
      try {
        await operacao().catch(() => undefined);
        return JSON.stringify(espiao.mock.calls);
      } finally {
        espiao.mockRestore();
      }
    }

    async function verificadorGravado(papel: string): Promise<string> {
      const { rows } = await pool.query<{ rolpassword: string }>(
        'select rolpassword from pg_authid where rolname = $1',
        [papel],
      );
      return rows[0].rolpassword;
    }

    function salDe(verificador: string): Buffer {
      return Buffer.from(verificador.split('$')[1].split(':')[1], 'base64');
    }

    test('o verificador calculado aqui é o mesmo que o PostgreSQL calcula para a mesma senha e sal', async () => {
      const papel = descartavel();
      // Aqui, e só aqui, o servidor recebe a senha de ensaio em claro: é ele quem faz a conta.
      await pool.query(`create role ${papel} login password '${SENHA_DE_TESTE}'`);
      const doServidor = await verificadorGravado(papel);
      expect(doServidor).toMatch(/^SCRAM-SHA-256\$4096:/);
      expect(verificadorScram(SENHA_DE_TESTE, salDe(doServidor))).toBe(doServidor);
    });

    test('papel novo: nenhum comando leva a senha, e o servidor guarda o verificador como veio', async () => {
      const papel = descartavel();
      const enviados = await comandosEnviadosDurante(() =>
        garantirPapeis(pool, { [papel]: SENHA_DE_TESTE }),
      );
      expect(enviados).toContain(`create role \\"${papel}\\"`);
      expect(enviados).toContain('SCRAM-SHA-256$4096:');
      expect(enviados).not.toContain(SENHA_DE_TESTE);
      // Se o servidor tomasse o valor por senha em claro, guardaria o resumo dele, com outro sal.
      const gravado = await verificadorGravado(papel);
      expect(enviados).toContain(gravado);
      expect(verificadorScram(SENHA_DE_TESTE, salDe(gravado))).toBe(gravado);
    });

    test('papel que já existia: a senha é redefinida sem ir em claro', async () => {
      const papel = descartavel();
      await garantirPapeis(pool, { [papel]: SENHA_DE_TESTE });
      const antes = await verificadorGravado(papel);
      const enviados = await comandosEnviadosDurante(() =>
        garantirPapeis(pool, { [papel]: SENHA_NOVA }),
      );
      expect(enviados).toContain(`alter role \\"${papel}\\"`);
      expect(enviados).not.toContain(SENHA_NOVA);
      const depois = await verificadorGravado(papel);
      expect(depois).not.toBe(antes);
      expect(verificadorScram(SENHA_NOVA, salDe(depois))).toBe(depois);
      expect(verificadorScram(SENHA_DE_TESTE, salDe(depois))).not.toBe(depois);
    });

    test('dono sem ADMIN OPTION sobre papel que já existia: a falha nomeia o papel e a causa, e a senha não foi enviada', async () => {
      const [dono, papel] = [descartavel(), descartavel()];
      // O caso do serviço gerenciado: o papel foi criado por outro, e CREATEROLE sozinho não basta.
      await pool.query(`create role ${dono} nologin nosuperuser createrole`);
      await pool.query(`create role ${papel} login`);
      const comoDono = poolComo(dono);
      try {
        let mensagem = '';
        const enviados = await comandosEnviadosDurante(() =>
          garantirPapeis(comoDono, { [papel]: SENHA_DE_TESTE }).catch((erro: Error) => {
            mensagem = erro.message;
          }),
        );
        expect(mensagem).toContain(`redefinir a senha do papel ${papel}`);
        expect(mensagem).toContain('permission denied to alter role');
        expect(mensagem).toContain('ADMIN OPTION');
        expect(mensagem).not.toContain(SENHA_DE_TESTE);
        expect(mensagem).not.toContain('SCRAM-SHA-256');
        expect(enviados).toContain(`alter role \\"${papel}\\"`);
        expect(enviados).not.toContain(SENHA_DE_TESTE);
      } finally {
        await comoDono.end();
      }
      // A falha não deixou a senha no papel.
      expect(await verificadorGravado(papel)).toBeNull();
    });

    test('dono sem CREATEROLE: a falha ao criar nomeia o papel e a causa', async () => {
      const [dono, papel] = [descartavel(), descartavel()];
      await pool.query(`create role ${dono} nologin nosuperuser nocreaterole`);
      const comoDono = poolComo(dono);
      try {
        const erro = await garantirPapeis(comoDono, { [papel]: SENHA_DE_TESTE }).catch(
          (e: Error) => e,
        );
        expect((erro as Error).message).toContain(`criar o papel ${papel}`);
        expect((erro as Error).message).toContain('CREATEROLE');
        expect((erro as Error).message).not.toContain(SENHA_DE_TESTE);
      } finally {
        await comoDono.end();
      }
    });

    test('senha fora do ASCII visível é recusada antes de tocar o banco, nomeando o papel', async () => {
      const papel = descartavel();
      const senha = 'senha-com-acentuação';
      let mensagem = '';
      const enviados = await comandosEnviadosDurante(() =>
        garantirPapeis(pool, { [papel]: senha }).catch((erro: Error) => {
          mensagem = erro.message;
        }),
      );
      expect(mensagem).toContain(papel);
      expect(mensagem).toContain('ASCII');
      expect(mensagem).not.toContain(senha);
      expect(enviados).toBe('[]');
    });
  });

  test('papel existente sem login volta a ter login', async () => {
    const papel = descartavel();
    await pool.query(`create role ${papel} nologin noinherit`);
    await garantirPapeis(pool, { [papel]: SENHA_DE_TESTE });
    const { rows } = await pool.query(ATRIBUTOS, [papel]);
    expect(rows).toEqual([SEM_PRIVILEGIO]);
  });

  test('a trava consultiva é solta depois de garantir papéis', async () => {
    await garantirPapeis(pool, { [descartavel()]: SENHA_DE_TESTE });
    const { rows } = await pool.query(
      "select count(*)::int as travas from pg_locks where locktype = 'advisory' and database = (select oid from pg_database where datname = current_database())",
    );
    expect(rows[0].travas).toBe(0);
  });
});

describe('Papéis de conexão (RG-001), só leitura', () => {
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

  test('tabela nova em schema de módulo nasce sem concessão nenhuma: negar por omissão', async () => {
    await pool.query('create table oficina.sonda_de_privilegio (id int)');
    try {
      const { rows } = await pool.query(
        `select papel, p as privilegio, has_table_privilege(papel, 'oficina.sonda_de_privilegio', p) as pode
           from unnest($1::text[]) papel,
                unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
          where has_table_privilege(papel, 'oficina.sonda_de_privilegio', p)`,
        [[...PAPEIS_DE_CONEXAO, 'public']],
      );
      expect(rows).toEqual([]);
    } finally {
      await pool.query('drop table oficina.sonda_de_privilegio');
    }
  });

  test('sequência nova nasce sem concessão nenhuma', async () => {
    await pool.query('create sequence oficina.sonda_de_sequencia');
    try {
      const { rows } = await pool.query(
        `select papel, p from unnest($1::text[]) papel, unnest(array['usage', 'select', 'update']) p
          where has_sequence_privilege(papel, 'oficina.sonda_de_sequencia', p)`,
        [[...PAPEIS_DE_CONEXAO, 'public']],
      );
      expect(rows).toEqual([]);
    } finally {
      await pool.query('drop sequence oficina.sonda_de_sequencia');
    }
  });

  test('função nova não é executável por ninguém além do dono, mesmo sem REVOKE na migração', async () => {
    // O padrão do PostgreSQL é EXECUTE para PUBLIC; a 0001 o retira para o papel que migra.
    await pool.query(
      'create function oficina.sonda_de_funcao() returns int language sql security definer as $$ select 1 $$',
    );
    try {
      const { rows } = await pool.query(
        `select papel from unnest($1::text[]) papel
          where has_function_privilege(papel, 'oficina.sonda_de_funcao()', 'execute')`,
        [[...PAPEIS_DE_CONEXAO, 'public']],
      );
      expect(rows).toEqual([]);
    } finally {
      await pool.query('drop function oficina.sonda_de_funcao()');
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

describe('Migração 0003: papel do usuário (ADR-0020)', () => {
  const OFICINA = '0a000000-0000-4000-8000-000000000003';
  const POLITICA = `select policyname, permissive, roles::text, cmd, qual, with_check
                      from pg_policies where schemaname = 'plataforma' and tablename = 'usuario'`;
  const RLS = `select relrowsecurity, relforcerowsecurity from pg_class
                where oid = 'plataforma.usuario'::regclass`;

  // Três retratos das concessões de plataforma.usuario, e nenhum cobre o que os outros cobrem.
  // 1. Tabela inteira, para TODO beneficiário — inclusive papel que não é da aplicação.
  const CONCESSOES_DE_TABELA = `select grantee::text, privilege_type::text
                                  from information_schema.role_table_grants
                                 where table_schema = 'plataforma' and table_name = 'usuario'
                                 order by 1, 2`;
  // 2. Lista de acesso de cada coluna, crua, para todo beneficiário. Inclui coluna de sistema.
  const CONCESSOES_DE_COLUNA = `select attname::text as coluna, attacl::text as acesso
                                  from pg_attribute
                                 where attrelid = 'plataforma.usuario'::regclass
                                   and attacl is not null and not attisdropped
                                 order by 1`;
  // 3. O que o contrato acusa para os papéis da aplicação, recortado a esta tabela. O banco deste
  //    teste para na 0003: tabela declarada no contrato por migração posterior não existe aqui, e
  //    a acusação disso não é assunto deste caso.
  async function acusacoesDoContratoSobreUsuario(): Promise<string[]> {
    return (await concessoesForaDoContrato(antigo)).filter((acusacao) =>
      /^plataforma\.usuario[.:]/.test(acusacao),
    );
  }
  async function retratoDoAcesso(): Promise<Record<string, unknown>> {
    return {
      politica: (await antigo.query(POLITICA)).rows,
      rls: (await antigo.query(RLS)).rows,
      concessoesDeTabela: (await antigo.query(CONCESSOES_DE_TABELA)).rows,
      concessoesDeColuna: (await antigo.query(CONCESSOES_DE_COLUNA)).rows,
      contrato: await acusacoesDoContratoSobreUsuario(),
    };
  }

  let bancoAntigo: BancoDeTeste;
  let antigo: Pool;

  beforeAll(async () => {
    bancoAntigo = await criarBancoDeTeste('oficina_teste_migracao_0003');
    antigo = new Pool({ connectionString: bancoAntigo.url });
  });

  afterAll(async () => {
    if (antigo !== undefined) await antigo.end();
    if (bancoAntigo !== undefined) await bancoAntigo.derrubar();
  });

  test('o usuário que já existia vira dono, a coluna fica sem padrão e a RLS fica como estava', async () => {
    expect(await aplicarMigracoes(antigo, { pasta: pastaAte('0002') })).toEqual([
      '0001_fundacao.sql',
      '0002_oficina_e_usuario.sql',
    ]);
    await antigo.query(
      `insert into plataforma.empresa
         (id, nome, imposto_pontos_base, imposto_modo, imposto_arredondamento, idioma_padrao,
          shaken_janelas_dias)
       values ($1, 'Oficina antiga', 1000, 'SOTOZEI', 'TRUNCAR', 'pt-BR', '{90,60,30}')`,
      [OFICINA],
    );
    await antigo.query(
      `insert into plataforma.usuario (empresa_id, email, senha_hash)
       values ($1, 'antigo@oficina.jp', '$argon2id$resumo-de-ensaio')`,
      [OFICINA],
    );
    const antes = await retratoDoAcesso();
    expect(antes.politica).toHaveLength(1);
    expect(antes.rls).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    expect(antes.concessoesDeTabela).toEqual(
      expect.arrayContaining([{ grantee: 'oficina_app', privilege_type: 'SELECT' }]),
    );
    expect(antes.concessoesDeColuna).toEqual([]);
    expect(antes.contrato).toEqual([]);

    expect(await aplicarMigracoes(antigo, { pasta: pastaAte('0003') })).toEqual([
      '0003_papel_do_usuario.sql',
    ]);

    const { rows: usuarios } = await antigo.query('select email, papel from plataforma.usuario');
    expect(usuarios).toEqual([{ email: 'antigo@oficina.jp', papel: 'dono' }]);
    const { rows: coluna } = await antigo.query(
      `select column_default, is_nullable from information_schema.columns
        where table_schema = 'plataforma' and table_name = 'usuario' and column_name = 'papel'`,
    );
    expect(coluna).toEqual([{ column_default: null, is_nullable: 'NO' }]);
    expect(await retratoDoAcesso()).toEqual(antes);
  });

  test('depois da 0003, usuário novo sem papel declarado é recusado pelo banco', async () => {
    await expect(
      antigo.query(
        `insert into plataforma.usuario (empresa_id, email, senha_hash)
         values ($1, 'novo@oficina.jp', '$argon2id$resumo-de-ensaio')`,
        [OFICINA],
      ),
    ).rejects.toThrow(/null value in column "papel"/);
  });
});

/**
 * Em produção toda migração depois da primeira roda sobre banco com linha gravada. Os casos acima
 * aplicam sobre banco vazio; este prende a propriedade do migrador sobre banco POVOADO, com
 * migrações de ensaio — não com a pasta real, para não depender de quais arquivos ela tem.
 *
 * O que este caso NÃO faz: não exercita migração real nenhuma. Uma migração real que só funcione
 * em banco vazio não é acusada aqui.
 */
describe('Migrador sobre banco que já tem linha gravada', () => {
  const TABELAS = `create schema ensaio;
     create table ensaio.peca (id int primary key, nome text not null);
     create table ensaio.vazia (id int primary key);`;
  // O caminho que funciona com linha gravada, partido em duas migrações: a segunda só passa se a
  // primeira já rodou, e a primeira só preenche alguma coisa se as linhas estavam lá.
  const COLUNA_PREENCHIDA = `alter table ensaio.peca add column codigo text;
     update ensaio.peca set codigo = 'P-' || id;`;
  const COLUNA_OBRIGATORIA = 'alter table ensaio.peca alter column codigo set not null;';
  // O caminho que só funciona em tabela vazia, nas duas tabelas: a diferença é só a linha.
  const SO_EM_TABELA_VAZIA = (tabela: string): string =>
    `alter table ensaio.${tabela} add column lote text not null;`;

  let bancoPovoado: BancoDeTeste;
  let povoado: Pool;
  function pastaDeEnsaio(arquivos: Record<string, string>): string {
    const pasta = pastaTemporaria();
    for (const [nome, sql] of Object.entries(arquivos)) writeFileSync(join(pasta, nome), sql);
    return pasta;
  }

  async function colunasDe(tabela: string): Promise<Record<string, string>> {
    const { rows } = await povoado.query<{ column_name: string; is_nullable: string }>(
      `select column_name::text, is_nullable::text from information_schema.columns
        where table_schema = 'ensaio' and table_name = $1`,
      [tabela],
    );
    return Object.fromEntries(rows.map((linha) => [linha.column_name, linha.is_nullable]));
  }

  async function versoesRegistradas(): Promise<string[]> {
    const { rows } = await povoado.query<{ versao: string }>(
      'select versao from plataforma.migracao order by 1',
    );
    return rows.map((linha) => linha.versao);
  }

  beforeAll(async () => {
    bancoPovoado = await criarBancoDeTeste('oficina_teste_migrador_povoado');
    povoado = new Pool({ connectionString: bancoPovoado.url });
    expect(
      await aplicarMigracoes(povoado, { pasta: pastaDeEnsaio({ '0001_tabelas.sql': TABELAS }) }),
    ).toEqual(['0001_tabelas.sql']);
    // O dado que a oficina gravou entre uma implantação e a seguinte.
    await povoado.query(`insert into ensaio.peca (id, nome) values (1, 'filtro'), (2, 'correia')`);
  });

  afterAll(async () => {
    if (povoado !== undefined) await povoado.end();
    if (bancoPovoado !== undefined) await bancoPovoado.derrubar();
  });

  test('migrações pendentes são aplicadas em ordem sobre as linhas que já existem, e as linhas ficam', async () => {
    const pasta = pastaDeEnsaio({
      '0001_tabelas.sql': TABELAS,
      '0002_coluna_preenchida.sql': COLUNA_PREENCHIDA,
      '0003_coluna_obrigatoria.sql': COLUNA_OBRIGATORIA,
    });
    expect(await aplicarMigracoes(povoado, { pasta })).toEqual([
      '0002_coluna_preenchida.sql',
      '0003_coluna_obrigatoria.sql',
    ]);
    const { rows } = await povoado.query('select id, nome, codigo from ensaio.peca order by id');
    expect(rows).toEqual([
      { id: 1, nome: 'filtro', codigo: 'P-1' },
      { id: 2, nome: 'correia', codigo: 'P-2' },
    ]);
    expect((await colunasDe('peca')).codigo).toBe('NO');
    expect(await versoesRegistradas()).toEqual(['0001', '0002', '0003']);
  });

  test('migração que só funciona em tabela vazia falha na povoada, é desfeita e não fica registrada', async () => {
    const antes = await versoesRegistradas();
    const pasta = pastaDeEnsaio({ '0004_so_em_vazia.sql': SO_EM_TABELA_VAZIA('peca') });
    await expect(aplicarMigracoes(povoado, { pasta })).rejects.toThrow(
      /0004_so_em_vazia: column "lote" of relation "peca" contains null values/,
    );
    expect(await colunasDe('peca')).not.toHaveProperty('lote');
    expect(await versoesRegistradas()).toEqual(antes);
    const { rows } = await povoado.query('select count(*)::int as linhas from ensaio.peca');
    expect(rows).toEqual([{ linhas: 2 }]);
  });

  test('o controle: a mesma instrução passa na tabela vazia — o que decide é a linha gravada', async () => {
    const pasta = pastaDeEnsaio({ '0005_na_vazia.sql': SO_EM_TABELA_VAZIA('vazia') });
    expect(await aplicarMigracoes(povoado, { pasta })).toEqual(['0005_na_vazia.sql']);
    expect((await colunasDe('vazia')).lote).toBe('NO');
  });
});

/**
 * As migrações REAIS sobre banco povoado. O bloco acima prende o migrador; este prende as
 * migrações: toda a que vier depois da 0002 roda, em produção, sobre oficina, usuário e
 * auditoria já gravados — e toda a que vier depois da 0004, sobre cliente e veículo também. Uma
 * que só funcione em banco vazio tem de cair aqui.
 *
 * Aplica a pasta real inteira, de propósito, e por isso afirma só duas coisas: que não falha e
 * que as linhas semeadas continuam lá. Nada de lista de arquivos nem de retrato do contrato —
 * essas mudam a cada migração nova, e este caso tem de continuar valendo para a próxima.
 *
 * Quem aplica é um dono COMUM, sem superusuário e sem BYPASSRLS, como em produção gerenciada
 * (ADR-0013). Superusuário ignora a RLS; o dono não, porque as tabelas têm FORCE. Uma migração
 * que leia ou preencha linha de tabela de oficina sem contexto passa com superusuário e falha em
 * produção — aqui ela falha também. Quem semeia e confere é o superusuário, por fora da RLS.
 *
 * A semeadura é por etapa, com as colunas que existiam quando o dado foi gravado: as tabelas da
 * 0002 depois da 0002, as da 0004 depois da 0004. Tabela criada por migração posterior entra
 * aqui, numa etapa nova, na sessão que a criar.
 *
 * A 0009 é a exceção escrita, e não um furo da rede: ela EXIGE oficina.veiculo vazia (RN-10-020)
 * e, sobre o veículo semeado, falha — é o que o caso dela afirma. Depois dele o superusuário do
 * teste esvazia a tabela, a 0009 entra, e a etapa nova semeia marca, modelo, motorização e veículo
 * com as colunas dela. Só então a pasta inteira é aplicada: migração que vier depois da 0009 roda
 * sobre essas tabelas povoadas, e a que só funcionar em banco vazio cai aqui.
 *
 * Os casos deste bloco dependem da ordem em que estão escritos.
 */
describe('Migrações reais sobre banco que já tem oficina, usuário, auditoria, cliente e veículo', () => {
  const OFICINA = '0b000000-0000-4000-8000-000000000001';
  const USUARIO = '0b000000-0000-4000-8000-000000000002';
  const CLIENTE = '0b000000-0000-4000-8000-000000000003';
  const VEICULO = '0b000000-0000-4000-8000-000000000004';
  const MARCA = '0b000000-0000-4000-8000-000000000005';
  const MODELO = '0b000000-0000-4000-8000-000000000006';
  const MOTORIZACAO = '0b000000-0000-4000-8000-000000000007';
  const BANCO = 'oficina_teste_migracoes_povoado';
  const DONO_COMUM = `${PREFIXO_DE_PAPEL_DESCARTAVEL}dono_migracoes_povoado`;

  let bancoComDado: BancoDeTeste;
  /** Superusuário: semeia e confere, por fora da RLS. Nunca aplica migração. */
  let comDado: Pool;
  /** O dono comum do banco: é com ele, e só com ele, que as migrações são aplicadas. */
  let comoDonoComum: Pool;

  async function linhasSemeadas(): Promise<Record<string, number>> {
    const { rows } = await comDado.query<{ tabela: string; linhas: number }>(
      `select 'plataforma.empresa' as tabela, count(*)::int as linhas
         from plataforma.empresa where id = $1
       union all
       select 'plataforma.usuario', count(*)::int from plataforma.usuario where id = $2
       union all
       select 'plataforma.usuario_login', count(*)::int
         from plataforma.usuario_login where usuario_id = $2
       union all
       select 'plataforma.assinatura', count(*)::int
         from plataforma.assinatura where empresa_id = $1
       union all
       select 'plataforma.auditoria', count(*)::int
         from plataforma.auditoria where entidade_id = $2`,
      [OFICINA, USUARIO],
    );
    return Object.fromEntries(rows.map((linha) => [linha.tabela, linha.linhas]));
  }

  /** As tabelas da 0004 só existem depois dela: contadas à parte. */
  async function linhasSemeadasDaOficina(): Promise<Record<string, number>> {
    const { rows } = await comDado.query<{ tabela: string; linhas: number }>(
      `select 'oficina.cliente' as tabela, count(*)::int as linhas
         from oficina.cliente where id = $1
       union all
       select 'oficina.veiculo', count(*)::int from oficina.veiculo where id = $2`,
      [CLIENTE, VEICULO],
    );
    return Object.fromEntries(rows.map((linha) => [linha.tabela, linha.linhas]));
  }

  beforeAll(async () => {
    bancoComDado = await criarBancoDeTeste(BANCO);
    comDado = new Pool({ connectionString: bancoComDado.url });
    await comDado.query(`drop role if exists ${DONO_COMUM}`);
    await comDado.query(
      `create role ${DONO_COMUM} nologin nosuperuser nobypassrls nocreatedb nocreaterole`,
    );
    await comDado.query(`alter database ${BANCO} owner to ${DONO_COMUM}`);
    comoDonoComum = new Pool({
      connectionString: bancoComDado.url,
      options: `-c role=${DONO_COMUM}`,
    });
  });

  afterAll(async () => {
    if (comoDonoComum !== undefined) await comoDonoComum.end();
    if (comDado !== undefined) await comDado.end();
    if (bancoComDado !== undefined) await bancoComDado.derrubar();
    // Depois do banco: o papel era dono dele. O bloco "Resíduo no cluster" confere que saiu.
    await pool.query(`drop role if exists ${DONO_COMUM}`);
  });

  test('a premissa: quem aplica as migrações não é superusuário nem tem BYPASSRLS', async () => {
    const { rows } = await comoDonoComum.query(
      `select current_user::text as papel, rolsuper, rolbypassrls
         from pg_roles where rolname = current_user`,
    );
    expect(rows).toEqual([{ papel: DONO_COMUM, rolsuper: false, rolbypassrls: false }]);
  });

  test('toda migração depois da 0002, até a 0008, aplica sobre as linhas já gravadas, e elas continuam lá', async () => {
    await aplicarMigracoes(comoDonoComum, { pasta: pastaAte('0002') });
    // Semeadura com as colunas da 0002, que é o que existia quando o dado foi gravado.
    await comDado.query(
      `insert into plataforma.empresa
         (id, nome, imposto_pontos_base, imposto_modo, imposto_arredondamento, idioma_padrao,
          shaken_janelas_dias)
       values ($1, 'Oficina em produção', 1000, 'SOTOZEI', 'TRUNCAR', 'pt-BR', '{90,60,30}')`,
      [OFICINA],
    );
    await comDado.query(
      `insert into plataforma.usuario (id, empresa_id, email, senha_hash)
       values ($2, $1, 'dono@oficina-em-producao.jp', '$argon2id$resumo-de-ensaio')`,
      [OFICINA, USUARIO],
    );
    await comDado.query(
      `insert into plataforma.assinatura (empresa_id, situacao, referencia_externa)
       values ($1, 'ATIVA', 'sub_em_producao')`,
      [OFICINA],
    );
    await comDado.query(
      `insert into plataforma.auditoria
         (empresa_id, autor_sistema, origem, requisito, entidade, entidade_id, acao, depois,
          correlacao)
       values ($1, 'teste', 'TAREFA', 'RG-001', 'plataforma.usuario', $2, 'CRIAR', '{}', 'corr')`,
      [OFICINA, USUARIO],
    );
    const antes = await linhasSemeadas();
    expect(antes).toEqual({
      'plataforma.empresa': 1,
      'plataforma.usuario': 1,
      'plataforma.usuario_login': 1,
      'plataforma.assinatura': 1,
      'plataforma.auditoria': 1,
    });
    // O dono comum tem as tabelas povoadas e FORCE: sem contexto, nem ele lê.
    await expect(comoDonoComum.query('select count(*) from plataforma.auditoria')).rejects.toThrow(
      /unrecognized configuration parameter "app\.empresa_id"/,
    );

    // Até a 0004, que cria cliente e veículo sobre o que a 0002 e a 0003 deixaram gravado.
    await aplicarMigracoes(comoDonoComum, { pasta: pastaAte('0004') });
    expect(await linhasSemeadas()).toEqual(antes);
    // Semeadura com as colunas da 0004 — inclusive a leitura, que a 0006 retira (ADR-0022).
    await comDado.query(
      `insert into oficina.cliente (id, empresa_id, nome, nome_normalizado, telefone,
                                    telefone_normalizado, leitura, leitura_normalizada)
       values ($2, $1, 'Gustavo Silva', 'GUSTAVOSILVA', '090-1234-5678', '09012345678',
               'グスタボ・シルバ', 'グスタボシルバ')`,
      [OFICINA, CLIENTE],
    );
    await comDado.query(
      `insert into oficina.veiculo (id, empresa_id, cliente_id, placa, placa_normalizada, modelo,
                                    ano, quilometragem, vencimento_shaken)
       values ($3, $1, $2, '品川 300 あ 12-34', '品川300あ1234', 'Toyota Corolla', 2019, 82000,
               '2027-03-31')`,
      [OFICINA, CLIENTE, VEICULO],
    );
    const daOficinaAntes = await linhasSemeadasDaOficina();
    expect(daOficinaAntes).toEqual({ 'oficina.cliente': 1, 'oficina.veiculo': 1 });

    // Até a 0008: tudo o que vem antes da migração que exige o veículo vazio. A pasta inteira,
    // sobre estas mesmas linhas mais as da etapa da 0009, é aplicada no fim deste bloco.
    await aplicarMigracoes(comoDonoComum, { pasta: pastaAte('0008') });

    expect(await linhasSemeadas()).toEqual(antes);
    expect(await linhasSemeadasDaOficina()).toEqual(daOficinaAntes);
    expect(await aplicarMigracoes(comoDonoComum, { pasta: pastaAte('0008') })).toEqual([]);
  });

  /**
   * Migração 0006 (ADR-0022): a leitura em kana sai do cadastro. O teste acima a aplicou, como
   * dono comum e sem contexto de oficina, sobre um cliente que TINHA leitura gravada: retirar
   * coluna não lê linha, então a política não entra no caminho. O cliente fica; a leitura dele se
   * perde, e é isso que a decisão aceita.
   */
  test('a 0006 retirou a leitura do cliente já gravado: as colunas, o índice e as restrições saem, e o resto da linha fica', async () => {
    const colunas = await comDado.query<{ coluna: string }>(
      `select attname::text as coluna from pg_attribute
        where attrelid = 'oficina.cliente'::regclass and attnum > 0 and not attisdropped
        order by attnum`,
    );
    expect(colunas.rows.map((linha) => linha.coluna)).toEqual([
      'id',
      'empresa_id',
      'nome',
      'nome_normalizado',
      'telefone',
      'telefone_normalizado',
      'observacao',
      'arquivado',
      'criado_em',
      'alterado_em',
    ]);
    const sobras = await comDado.query(
      `select conname::text as nome from pg_constraint
        where conrelid = 'oficina.cliente'::regclass and conname like '%leitura%'
       union all
       select indexrelid::regclass::text from pg_index
        where indrelid = 'oficina.cliente'::regclass and indexrelid::regclass::text like '%leitura%'`,
    );
    expect(sobras.rows).toEqual([]);
    const gravado = await comDado.query('select * from oficina.cliente where id = $1', [CLIENTE]);
    expect(gravado.rows).toEqual([
      expect.objectContaining({
        id: CLIENTE,
        empresa_id: OFICINA,
        nome: 'Gustavo Silva',
        nome_normalizado: 'GUSTAVOSILVA',
        telefone: '090-1234-5678',
        telefone_normalizado: '09012345678',
        arquivado: false,
      }),
    ]);
    expect(Object.keys(gravado.rows[0] as object)).not.toContain('leitura');
    // O veículo, que referencia o cliente pela chave composta, continua ligado.
    const veiculo = await comDado.query('select cliente_id from oficina.veiculo where id = $1', [
      VEICULO,
    ]);
    expect(veiculo.rows).toEqual([{ cliente_id: CLIENTE }]);
  });

  /** ADR-0022: o que é do país fica, e as colunas de idioma ficam no banco, sem uso. */
  test('a 0006 não tocou no que fica: idioma, placa com a forma normalizada, shaken e os pisos', async () => {
    const { rows } = await comDado.query<{ coluna: string }>(
      `select c.relname || '.' || a.attname as coluna
         from pg_attribute a join pg_class c on c.oid = a.attrelid
        where (a.attrelid, a.attname::text) in (
                ('plataforma.empresa'::regclass, 'idioma_padrao'),
                ('plataforma.usuario'::regclass, 'idioma'),
                ('oficina.veiculo'::regclass, 'placa'),
                ('oficina.veiculo'::regclass, 'placa_normalizada'),
                ('oficina.veiculo'::regclass, 'vencimento_shaken'))
          and not a.attisdropped
        order by 1`,
    );
    expect(rows.map((linha) => linha.coluna)).toEqual([
      'empresa.idioma_padrao',
      'usuario.idioma',
      'veiculo.placa',
      'veiculo.placa_normalizada',
      'veiculo.vencimento_shaken',
    ]);
    const pisos = await comDado.query<{ nome: string }>(
      `select conname::text as nome from pg_constraint
        where conrelid = 'oficina.cliente'::regclass and contype = 'c' order by 1`,
    );
    expect(pisos.rows.map((linha) => linha.nome)).toEqual([
      'cliente_nome_normalizado_preenchido',
      'cliente_nome_preenchido',
      'cliente_telefone_com_forma_normalizada',
      'cliente_telefone_normalizado_preenchido',
    ]);
    const placa = await comDado.query(
      'select placa, placa_normalizada from oficina.veiculo where id = $1',
      [VEICULO],
    );
    expect(placa.rows).toEqual([
      { placa: '品川 300 あ 12-34', placa_normalizada: '品川300あ1234' },
    ]);
  });

  /**
   * Migração 0005: piso do telefone normalizado, posto sobre tabela JÁ povoada e com FORCE. O teste
   * acima já a aplicou, como dono comum, sobre um cliente com telefone: a conferência das linhas
   * existentes não passa pela política de RLS.
   */
  test('a 0005 pôs o piso do telefone sobre o cliente já gravado, e ele continua lá', async () => {
    const { rows } = await comDado.query(
      `select conname, convalidated from pg_constraint
        where conrelid = 'oficina.cliente'::regclass
          and conname = 'cliente_telefone_normalizado_preenchido'`,
    );
    expect(rows).toEqual([
      { conname: 'cliente_telefone_normalizado_preenchido', convalidated: true },
    ]);
    const gravado = await comDado.query(
      'select telefone, telefone_normalizado from oficina.cliente where id = $1',
      [CLIENTE],
    );
    expect(gravado.rows).toEqual([
      { telefone: '090-1234-5678', telefone_normalizado: '09012345678' },
    ]);
    await expect(
      comDado.query(
        `insert into oficina.cliente (empresa_id, nome, nome_normalizado, telefone,
                                      telefone_normalizado)
         values ($1, 'Torto', 'TORTO', 'ー', '')`,
        [OFICINA],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'cliente_telefone_normalizado_preenchido',
    });
  });

  test('a restrição do ID de requisito foi trocada sobre a auditoria já gravada: a linha antiga fica e a regra de módulo entra', async () => {
    const { rows } = await comDado.query(
      `insert into plataforma.auditoria
         (empresa_id, autor_sistema, origem, requisito, entidade, entidade_id, acao, depois,
          correlacao)
       values ($1, 'teste', 'TAREFA', 'RN-02-009', 'oficina.cliente', $2, 'ARQUIVAR', '{}', 'corr')
       returning requisito`,
      [OFICINA, CLIENTE],
    );
    expect(rows).toEqual([{ requisito: 'RN-02-009' }]);
    const antigas = await comDado.query(
      `select requisito from plataforma.auditoria where entidade_id = $1`,
      [USUARIO],
    );
    expect(antigas.rows).toEqual([{ requisito: 'RG-001' }]);
  });

  /**
   * Migração 0008 (DOC-10, ADR-0032). Só cria tabela, índice e função: não lê nem preenche linha
   * de tabela de oficina, e por isso entra para o dono comum, sem contexto, sobre o banco povoado.
   * As chaves estrangeiras dela nascem com as tabelas, vazias. A semeadura das tabelas novas é a
   * etapa da 0009, mais abaixo: aqui o banco está na 0008.
   */
  test('a 0008 entrou sobre o banco povoado: as cinco tabelas existem, vazias, do dono comum, e a base não trouxe lista (LACUNA-024)', async () => {
    const { rows: aplicada } = await comDado.query(
      `select versao, nome from plataforma.migracao where versao = '0008'`,
    );
    expect(aplicada).toEqual([{ versao: '0008', nome: 'marcas_e_modelos' }]);
    const tabelas = [
      'oficina.marca',
      'oficina.modelo',
      'oficina.motorizacao',
      'plataforma.marca_base',
      'plataforma.modelo_base',
    ];
    const { rows } = await comDado.query<{ tabela: string; dono: string }>(
      `select c.oid::regclass::text as tabela, pg_get_userbyid(c.relowner) as dono
         from pg_class c where c.oid = any($1::regclass[]) order by 1`,
      [tabelas],
    );
    expect(rows).toEqual(tabelas.map((tabela) => ({ tabela, dono: DONO_COMUM })));
    for (const tabela of tabelas) {
      const { rows: linhas } = await comDado.query(`select count(*)::int as n from ${tabela}`);
      expect(linhas, tabela).toEqual([{ n: 0 }]);
    }
    // E o veículo já gravado continua com o modelo em texto livre: a 0008 não toca nele.
    const { rows: veiculo } = await comDado.query(
      'select modelo from oficina.veiculo where id = $1',
      [VEICULO],
    );
    expect(veiculo).toEqual([{ modelo: 'Toyota Corolla' }]);
  });

  const RLS_DAS_TRES = `select oid::regclass::text as tabela, relrowsecurity as habilitada,
                               relforcerowsecurity as forcada
                          from pg_class
                         where oid in ('oficina.veiculo'::regclass, 'oficina.modelo'::regclass,
                                       'oficina.motorizacao'::regclass)
                         order by 1`;
  const COM_ENABLE_E_FORCE = ['oficina.modelo', 'oficina.motorizacao', 'oficina.veiculo'].map(
    (tabela) => ({ tabela, habilitada: true, forcada: true }),
  );

  async function colunasDoVeiculo(): Promise<string[]> {
    const { rows } = await comDado.query<{ coluna: string }>(
      `select attname::text as coluna from pg_attribute
        where attrelid = 'oficina.veiculo'::regclass and attnum > 0 and not attisdropped
        order by attnum`,
    );
    return rows.map((linha) => linha.coluna);
  }

  async function retratoDoVeiculo(): Promise<unknown> {
    const { rows } = await comDado.query(
      `select (select json_agg(v order by v.id) from oficina.veiculo v) as linhas,
              (select json_agg(json_build_object('nome', conname, 'tipo', contype,
                                                 'validada', convalidated) order by conname)
                 from pg_constraint where conrelid = 'oficina.veiculo'::regclass) as restricoes,
              (select json_agg(indexrelid::regclass::text order by 1)
                 from pg_index where indrelid = 'oficina.veiculo'::regclass) as indices,
              (select json_agg(versao order by versao) from plataforma.migracao) as migracoes`,
    );
    return { ...rows[0], colunas: await colunasDoVeiculo() };
  }

  /**
   * Foco de revisão 2 do plano da CAD-2A, e RN-10-020. A migração 0009 encontra o veículo que a
   * etapa da 0004 semeou, com o modelo "Toyota Corolla" em texto livre. Ela não converte texto
   * nenhum: falha, dizendo por quê, e a tabela fica como estava.
   */
  test('a 0009 sobre o veículo já gravado FALHA alto, com nome, e deixa a tabela intacta: o texto do modelo não é convertido em nada (RN-10-020)', async () => {
    const antes = await retratoDoVeiculo();
    expect(antes).toMatchObject({
      linhas: [expect.objectContaining({ id: VEICULO, modelo: 'Toyota Corolla' })],
      migracoes: ['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008'],
    });

    const falha = await aplicarMigracoes(comoDonoComum, opcoes).then(
      () => 'aplicou',
      (erro: Error) => erro.message,
    );
    // Alto e com nome: a migração, a restrição que carrega a regra, e a tabela.
    expect(falha).toMatch(/^Falha na migração 0009_veiculo_com_modelo_cadastrado: /);
    expect(falha).toContain('veiculo_vazia_para_a_0009_rn_10_020');
    expect(falha).toContain('"veiculo"');

    // Intacta: as colunas, as restrições, os índices, a linha — com o texto como foi gravado — e
    // o registro das migrações. Nada pela metade.
    expect(await retratoDoVeiculo()).toEqual(antes);
    expect(await colunasDoVeiculo()).toEqual(expect.arrayContaining(['modelo']));
    expect(await colunasDoVeiculo()).not.toEqual(expect.arrayContaining(['modelo_id']));
    // E o texto não virou linha de catálogo: nenhuma marca, nenhum modelo, nenhuma motorização.
    for (const tabela of ['oficina.marca', 'oficina.modelo', 'oficina.motorizacao']) {
      const { rows } = await comDado.query(`select count(*)::int as n from ${tabela}`);
      expect(rows, tabela).toEqual([{ n: 0 }]);
    }
    // A falha é antes de o FORCE ser desligado, e a transação foi desfeita: as três continuam
    // com ENABLE e FORCE.
    expect((await comDado.query(RLS_DAS_TRES)).rows).toEqual(COM_ENABLE_E_FORCE);
    // Falhar de novo não muda nada: a migração não entra na segunda tentativa.
    await expect(aplicarMigracoes(comoDonoComum, opcoes)).rejects.toThrow(
      /veiculo_vazia_para_a_0009_rn_10_020/,
    );
    expect(await retratoDoVeiculo()).toEqual(antes);
  });

  /**
   * A rede continua. Esvaziar oficina.veiculo é do superusuário do teste, e só aqui: a aplicação
   * não tem `delete` (RN-03-010 [INVIOLÁVEL]), e o dono comum, sem contexto, não enxerga a linha.
   * É o "banco de desenvolvimento se recria" do DOC-10 §3.4, feito sem derrubar o resto do dado.
   */
  test('esvaziado o veículo, a 0009 entra para o dono comum; a etapa nova semeia marca, modelo, motorização e veículo; e a pasta inteira aplica sobre eles', async () => {
    const antes = await linhasSemeadas();
    await comDado.query('delete from oficina.veiculo');
    expect(await aplicarMigracoes(comoDonoComum, { pasta: pastaAte('0009') })).toEqual([
      ARQUIVO_DA_0009,
    ]);
    expect((await comDado.query(RLS_DAS_TRES)).rows).toEqual(COM_ENABLE_E_FORCE);

    // Semeadura com as colunas da 0008 e da 0009.
    await comDado.query(
      `insert into oficina.marca (id, empresa_id, nome, nome_normalizado)
       values ($2, $1, 'Toyota', 'TOYOTA')`,
      [OFICINA, MARCA],
    );
    await comDado.query(
      `insert into oficina.modelo (id, empresa_id, marca_id, nome, nome_normalizado)
       values ($3, $1, $2, 'Corolla', 'COROLLA')`,
      [OFICINA, MARCA, MODELO],
    );
    await comDado.query(
      `insert into oficina.motorizacao (id, empresa_id, modelo_id, nome, nome_normalizado)
       values ($3, $1, $2, '1.8 híbrido', '1.8HÍBRIDO')`,
      [OFICINA, MODELO, MOTORIZACAO],
    );
    await comDado.query(
      `insert into oficina.veiculo (id, empresa_id, cliente_id, placa, placa_normalizada,
                                    modelo_id, motorizacao_id, ano, quilometragem,
                                    vencimento_shaken)
       values ($3, $1, $2, '品川 300 あ 12-34', '品川300あ1234', $4, $5, 2019, 82000, '2027-03-31')`,
      [OFICINA, CLIENTE, VEICULO, MODELO, MOTORIZACAO],
    );
    const doCatalogo = async (): Promise<unknown> =>
      (
        await comDado.query(
          `select (select count(*)::int from oficina.marca where id = $1) as marca,
                  (select count(*)::int from oficina.modelo where id = $2) as modelo,
                  (select count(*)::int from oficina.motorizacao where id = $3) as motorizacao,
                  (select count(*)::int from oficina.veiculo
                    where id = $4 and modelo_id = $2 and motorizacao_id = $3) as veiculo`,
          [MARCA, MODELO, MOTORIZACAO, VEICULO],
        )
      ).rows;
    const semeado = [{ marca: 1, modelo: 1, motorizacao: 1, veiculo: 1 }];
    expect(await doCatalogo()).toEqual(semeado);
    // O dono comum tem as tabelas povoadas e FORCE: sem contexto, nem ele lê o veículo.
    await expect(comoDonoComum.query('select count(*) from oficina.veiculo')).rejects.toThrow(
      /unrecognized configuration parameter "app\.empresa_id"|invalid input syntax for type uuid: ""/,
    );

    // A pasta real, inteira. O que foi aplicado não é afirmado: só que aplicar não falha.
    await aplicarMigracoes(comoDonoComum, opcoes);

    expect(await linhasSemeadas()).toEqual(antes);
    expect(await linhasSemeadasDaOficina()).toEqual({ 'oficina.cliente': 1, 'oficina.veiculo': 1 });
    expect(await doCatalogo()).toEqual(semeado);
    // E o banco ficou em dia: aplicar de novo não tem o que fazer.
    expect(await aplicarMigracoes(comoDonoComum, opcoes)).toEqual([]);
  });

  test('depois da 0009 o veículo não tem mais texto livre de modelo: as colunas, o modelo obrigatório sem valor padrão, as duas chaves validadas e o índice', async () => {
    expect(await colunasDoVeiculo()).toEqual([
      'id',
      'empresa_id',
      'cliente_id',
      'placa',
      'placa_normalizada',
      'ano',
      'quilometragem',
      'vencimento_shaken',
      'observacao',
      'arquivado',
      'criado_em',
      'alterado_em',
      'modelo_id',
      'motorizacao_id',
    ]);
    const { rows: novas } = await comDado.query(
      `select column_name::text as coluna, data_type::text as tipo, is_nullable::text as nula,
              column_default as padrao
         from information_schema.columns
        where table_schema = 'oficina' and table_name = 'veiculo'
          and column_name in ('modelo_id', 'motorizacao_id')
        order by 1`,
    );
    expect(novas).toEqual([
      { coluna: 'modelo_id', tipo: 'uuid', nula: 'NO', padrao: null },
      { coluna: 'motorizacao_id', tipo: 'uuid', nula: 'YES', padrao: null },
    ]);
    const { rows: restricoes } = await comDado.query(
      `select conname::text as nome, contype::text as tipo, convalidated as validada,
              pg_get_userbyid(c.relowner) as dono
         from pg_constraint k join pg_class c on c.oid = k.conrelid
        where k.conrelid = 'oficina.veiculo'::regclass
          and (k.contype = 'f' or k.conname like '%modelo%' or k.conname like '%vazia%')
        order by 1`,
    );
    expect(restricoes).toEqual([
      { nome: 'veiculo_cliente_da_mesma_oficina', tipo: 'f', validada: true, dono: DONO_COMUM },
      { nome: 'veiculo_empresa_id_fkey', tipo: 'f', validada: true, dono: DONO_COMUM },
      { nome: 'veiculo_modelo_da_mesma_oficina', tipo: 'f', validada: true, dono: DONO_COMUM },
      {
        nome: 'veiculo_motorizacao_do_mesmo_modelo',
        tipo: 'f',
        validada: true,
        dono: DONO_COMUM,
      },
    ]);
    const { rows: indice } = await comDado.query(
      `select pg_get_indexdef('oficina.veiculo_por_modelo'::regclass) as definicao`,
    );
    expect(indice).toEqual([
      {
        definicao:
          'CREATE INDEX veiculo_por_modelo ON oficina.veiculo USING btree (empresa_id, modelo_id)',
      },
    ]);
    // Nenhuma restrição do banco ficou sem validar — o projeto não usa NOT VALID (ADR-0034).
    const { rows: semValidar } = await comDado.query(
      `select conrelid::regclass::text as tabela, conname::text as nome
         from pg_constraint where not convalidated`,
    );
    expect(semValidar).toEqual([]);
  });

  test('a 0009 não mexeu na política nem nas concessões do veículo, e o índice único da placa é o mesmo', async () => {
    const { rows: politica } = await comDado.query(
      `select policyname::text as nome, cmd::text as comando, qual, with_check
         from pg_policies where schemaname = 'oficina' and tablename = 'veiculo'`,
    );
    const estrita = `(empresa_id = (current_setting('app.empresa_id'::text))::uuid)`;
    expect(politica).toEqual([
      expect.objectContaining({ comando: 'ALL', qual: estrita, with_check: estrita }),
    ]);
    const { rows: concessoes } = await comDado.query(
      `select grantee::text as papel, privilege_type::text as privilegio
         from information_schema.role_table_grants
        where table_schema = 'oficina' and table_name = 'veiculo' and grantee <> $1
        order by 1, 2`,
      [DONO_COMUM],
    );
    expect(concessoes).toEqual([
      { papel: 'oficina_app', privilegio: 'INSERT' },
      { papel: 'oficina_app', privilegio: 'SELECT' },
      { papel: 'oficina_app', privilegio: 'UPDATE' },
    ]);
    const { rows: placa } = await comDado.query(
      `select indexdef from pg_indexes
        where schemaname = 'oficina' and indexname = 'veiculo_placa_unica_por_oficina'`,
    );
    expect(placa).toEqual([
      {
        indexdef:
          'CREATE UNIQUE INDEX veiculo_placa_unica_por_oficina ON oficina.veiculo ' +
          'USING btree (empresa_id, placa_normalizada)',
      },
    ]);
  });
});

/**
 * Migração 0005 sobre banco que tem telefone gravado com forma normalizada vazia — o que a 0004
 * deixava entrar. A migração FALHA, e não passa por cima: a validação da restrição lê as linhas
 * por fora da política de RLS, então o dono comum, sem contexto, enxerga a linha que viola. O
 * contrário — restrição dada por validada sem ter visto a linha — é o defeito medido na CAD-1 com
 * a chave estrangeira (LACUNA-021); aqui é conferido que não acontece com CHECK.
 */
describe('Migração 0005 sobre telefone gravado com forma normalizada vazia', () => {
  const OFICINA = '0c000000-0000-4000-8000-000000000001';
  const BANCO = 'oficina_teste_migracoes_piso_do_telefone';
  const DONO_COMUM = `${PREFIXO_DE_PAPEL_DESCARTAVEL}dono_migracoes_piso`;
  let bancoDoPiso: BancoDeTeste;
  let porFora: Pool;
  let comoDonoComum: Pool;

  beforeAll(async () => {
    bancoDoPiso = await criarBancoDeTeste(BANCO);
    porFora = new Pool({ connectionString: bancoDoPiso.url });
    await porFora.query(`drop role if exists ${DONO_COMUM}`);
    await porFora.query(
      `create role ${DONO_COMUM} nologin nosuperuser nobypassrls nocreatedb nocreaterole`,
    );
    await porFora.query(`alter database ${BANCO} owner to ${DONO_COMUM}`);
    comoDonoComum = new Pool({
      connectionString: bancoDoPiso.url,
      options: `-c role=${DONO_COMUM}`,
    });
  });

  afterAll(async () => {
    if (comoDonoComum !== undefined) await comoDonoComum.end();
    if (porFora !== undefined) await porFora.end();
    if (bancoDoPiso !== undefined) await bancoDoPiso.derrubar();
    await pool.query(`drop role if exists ${DONO_COMUM}`);
  });

  test('a linha que viola derruba a migração; corrigida a linha, a migração entra', async () => {
    const opcoesDoPiso = { pasta: pastaPadraoDeMigracoes() };
    await aplicarMigracoes(comoDonoComum, { pasta: pastaAte('0004') });
    await porFora.query(
      `insert into plataforma.empresa
         (id, nome, taxa_hora_iene, imposto_pontos_base, imposto_modo, imposto_arredondamento,
          idioma_padrao, shaken_janelas_dias)
       values ($1, 'Oficina com telefone torto', 8800, 1000, 'SOTOZEI', 'TRUNCAR', 'pt-BR',
               '{90,60,30}')`,
      [OFICINA],
    );
    const { rows } = await porFora.query<{ id: string }>(
      `insert into oficina.cliente (empresa_id, nome, nome_normalizado, telefone,
                                    telefone_normalizado)
       values ($1, 'Torto', 'TORTO', 'ー', '') returning id`,
      [OFICINA],
    );
    await expect(aplicarMigracoes(comoDonoComum, opcoesDoPiso)).rejects.toThrow(
      /cliente_telefone_normalizado_preenchido/,
    );
    // Nada ficou pela metade: a restrição não existe, e a 0005 não consta como aplicada.
    const semPiso = await porFora.query(
      `select 1 from pg_constraint where conname = 'cliente_telefone_normalizado_preenchido'`,
    );
    expect(semPiso.rowCount).toBe(0);
    // O conserto é do dado, e depois dele a mesma migração entra.
    await porFora.query(
      `update oficina.cliente set telefone = null, telefone_normalizado = null where id = $1`,
      [rows[0]!.id],
    );
    await aplicarMigracoes(comoDonoComum, opcoesDoPiso);
    const comPiso = await porFora.query(
      `select convalidated from pg_constraint
        where conname = 'cliente_telefone_normalizado_preenchido'`,
    );
    expect(comPiso.rows).toEqual([{ convalidated: true }]);
    expect(await aplicarMigracoes(comoDonoComum, opcoesDoPiso)).toEqual([]);
  });
});

/**
 * ADR-0034, "O que esta decisão exige de quem a usar", itens 2 e 4: defeito plantado mostrando o
 * que acontece com a migração que desliga o FORCE e não religa.
 *
 * A migração 0009 desliga o FORCE de três tabelas para acrescentar as chaves do veículo, e o
 * PostgreSQL aceita o COMMIT com ele desligado. Duas travas respondem por isso, e este bloco planta
 * o defeito contra cada uma, a partir do ARQUIVO REAL — cópias da 0009 sem as instruções de religar
 * (as três, e cada uma sozinha), aplicadas pelo dono comum sobre a pasta real até a 0008:
 *
 * - item 4, a conferência no fim da própria migração: com ela, a cópia sem o religar NÃO CONFIRMA.
 *   A migração falha com nome, não fica registrada, e a transação desfeita devolve o FORCE;
 * - item 2, o contrato de tabelas: tirada também a conferência — a migração que esqueceu as duas
 *   coisas —, ela confirma, e quem acusa é `tabelasSemRlsForcado`, a varredura do teste "toda
 *   tabela de dado de oficina tem RLS habilitado e forçado" (contrato-de-tabelas.spec.ts).
 *
 * Se alguém reescrever as instruções de um jeito que as expressões abaixo não casem, o caso da
 * premissa falha em vez de este bloco passar sem plantar nada.
 */
describe('Migração 0009 pelo ADR-0034: a migração que desliga o FORCE e não religa não confirma, e o contrato de tabelas acusa a que escapar', () => {
  const TABELAS = ['modelo', 'motorizacao', 'veiculo'] as const;
  const DESLIGAR =
    /^alter table oficina\.(veiculo|modelo|motorizacao) no force row level security;$/gm;
  const religarDe = (tabelas: readonly string[]): RegExp =>
    new RegExp(`^alter table oficina\\.(${tabelas.join('|')}) force row level security;\\n`, 'gm');
  /** O bloco do item 4, da abertura ao fecho: é a última instrução do arquivo. */
  const CONFERENCIA = /^do \$\$\n[\s\S]*?^end\n\$\$;\n/m;
  const NOME_DA_CONFERENCIA = 'force_religado_na_0009_adr_0034';
  const real = readFileSync(join(pastaPadraoDeMigracoes(), ARQUIVO_DA_0009), 'utf8');
  const semConferencia = real.replace(CONFERENCIA, '');
  const CASOS = [
    ['as três', TABELAS],
    ['só a do veículo', ['veiculo']],
    ['só a do modelo', ['modelo']],
    ['só a da motorização', ['motorizacao']],
  ] as const;
  /** A cópia sem as instruções de religar dadas — e a conta de que saíram elas, e só elas. */
  function semReligar(sql: string, tabelas: readonly string[]): string {
    const plantado = sql.replace(religarDe(tabelas), '');
    expect(sql.length - plantado.length).toBe(
      tabelas.reduce(
        (soma, t) => soma + `alter table oficina.${t} force row level security;\n`.length,
        0,
      ),
    );
    expect([...plantado.matchAll(DESLIGAR)]).toHaveLength(3);
    return plantado;
  }
  const RLS_DAS_TRES = `select oid::regclass::text as tabela, relrowsecurity as habilitada,
                               relforcerowsecurity as forcada
                          from pg_class
                         where oid in ('oficina.veiculo'::regclass, 'oficina.modelo'::regclass,
                                       'oficina.motorizacao'::regclass)
                         order by 1`;

  const bancos: { banco: BancoDeTeste; porFora: Pool; comoDono: Pool; dono: string }[] = [];

  /** Banco novo, de dono comum, com a pasta real até a 0008 e a 0009 dada. */
  async function bancoComA0009(nome: string, sql0009: string) {
    const banco = await criarBancoDeTeste(`oficina_teste_adr0034_${nome}`);
    const porFora = new Pool({ connectionString: banco.url, max: 1 });
    const dono = `${PREFIXO_DE_PAPEL_DESCARTAVEL}dono_adr0034_${nome}`;
    const comoDono = new Pool({ connectionString: banco.url, options: `-c role=${dono}`, max: 1 });
    bancos.push({ banco, porFora, comoDono, dono });
    await porFora.query(`drop role if exists ${dono}`);
    await porFora.query(
      `create role ${dono} nologin nosuperuser nobypassrls nocreatedb nocreaterole`,
    );
    await porFora.query(`alter database oficina_teste_adr0034_${nome} owner to ${dono}`);
    const pasta = pastaAte('0008');
    writeFileSync(join(pasta, ARQUIVO_DA_0009), sql0009);
    // O que aplicou, ou a mensagem da falha: os casos do item 4 esperam a falha.
    const aplicadas = await aplicarMigracoes(comoDono, { pasta }).catch((erro: Error) => erro);
    return { porFora, comoDono, aplicadas };
  }

  /** O dono comum lê oficina.veiculo SEM contexto de oficina? Conexão nova a cada pergunta. */
  async function donoLeSemContexto(comoDono: Pool): Promise<string> {
    return comoDono.query('select count(*)::int as n from oficina.veiculo').then(
      ({ rows }) => `leu ${String((rows[0] as { n: number }).n)} linhas`,
      () => 'a consulta falhou',
    );
  }

  afterAll(async () => {
    for (const { banco, porFora, comoDono, dono } of bancos) {
      await comoDono.end();
      await porFora.end();
      await banco.derrubar();
      await pool.query(`drop role if exists ${dono}`);
    }
  });

  test('a premissa: o arquivo real desliga o FORCE de três tabelas e religa as mesmas três, depois das chaves', () => {
    const desligadas = [...real.matchAll(DESLIGAR)].map((m) => m[1]).sort();
    const religadas = [...real.matchAll(religarDe(TABELAS))].map((m) => m[1]).sort();
    expect(desligadas).toEqual([...TABELAS]);
    expect(religadas).toEqual([...TABELAS]);
    const ultimoDesligar = Math.max(...[...real.matchAll(DESLIGAR)].map((m) => m.index));
    const chaves = real.indexOf('add constraint veiculo_modelo_da_mesma_oficina');
    const primeiroReligar = Math.min(...[...real.matchAll(religarDe(TABELAS))].map((m) => m.index));
    expect(ultimoDesligar).toBeLessThan(chaves);
    expect(chaves).toBeLessThan(primeiroReligar);
    // O projeto não usa NOT VALID (ADR-0034): nenhuma instrução do arquivo o traz.
    const instrucoes = real
      .split('\n')
      .filter((linha) => !linha.trimStart().startsWith('--'))
      .join('\n');
    expect(instrucoes).not.toMatch(/not\s+valid/i);
    // Item 4: a conferência existe, cita as três tabelas, lança com o nome, e é a ÚLTIMA instrução
    // — depois dela o arquivo não tem mais nada.
    const conferencia = CONFERENCIA.exec(real);
    expect(conferencia).not.toBeNull();
    expect(real.endsWith(conferencia![0])).toBe(true);
    expect(conferencia!.index).toBeGreaterThan(
      Math.max(...[...real.matchAll(religarDe(TABELAS))].map((m) => m.index)),
    );
    for (const tabela of TABELAS)
      expect(conferencia![0]).toContain(`'oficina.${tabela}'::regclass`);
    expect(conferencia![0]).toContain(`raise exception '${NOME_DA_CONFERENCIA}`);
    // E a cópia sem ela perdeu só ela.
    expect(semConferencia).toBe(real.slice(0, conferencia!.index));
  });

  test('o controle: com a 0009 real, a varredura não acusa nenhuma tabela, e o dono comum sem contexto não lê o veículo', async () => {
    const { porFora, comoDono, aplicadas } = await bancoComA0009('real', real);
    expect(aplicadas).toContain(ARQUIVO_DA_0009);
    expect(await tabelasSemRlsForcado(porFora)).toEqual([]);
    expect(await donoLeSemContexto(comoDono)).toBe('a consulta falhou');
  });

  // ADR-0034, item 4.
  test.each(CASOS)(
    'defeito plantado — a 0009 sem religar %s: a migração NÃO CONFIRMA; falha com nome, não fica registrada e o FORCE continua nas três',
    async (_caso, tabelas) => {
      const { porFora, comoDono, aplicadas } = await bancoComA0009(
        `nao_confirma_${tabelas.join('_')}`,
        semReligar(real, tabelas),
      );
      expect(aplicadas).toBeInstanceOf(Error);
      const mensagem = (aplicadas as Error).message;
      expect(mensagem).toMatch(/^Falha na migração 0009_veiculo_com_modelo_cadastrado: /);
      expect(mensagem).toContain(NOME_DA_CONFERENCIA);
      // A mensagem diz QUAIS ficaram sem FORCE — as que perderam o religar, e só elas.
      expect(mensagem.slice(mensagem.lastIndexOf(': ') + 2)).toBe(
        tabelas
          .map((t) => `oficina.${t}`)
          .sort()
          .join(', '),
      );
      // Nada confirmou: a 0009 não consta, o veículo ainda tem o texto livre e não tem as chaves.
      const { rows } = await porFora.query(
        `select (select count(*)::int from plataforma.migracao where versao = '0009') as registrada,
                (select max(versao) from plataforma.migracao) as ultima,
                (select count(*)::int from pg_attribute
                  where attrelid = 'oficina.veiculo'::regclass and not attisdropped
                    and attname in ('modelo', 'modelo_normalizado')) as colunas_antigas,
                (select count(*)::int from pg_attribute
                  where attrelid = 'oficina.veiculo'::regclass and not attisdropped
                    and attname in ('modelo_id', 'motorizacao_id')) as colunas_novas,
                (select count(*)::int from pg_constraint
                  where conrelid = 'oficina.veiculo'::regclass and contype = 'f') as chaves`,
      );
      expect(rows).toEqual([
        { registrada: 0, ultima: '0008', colunas_antigas: 2, colunas_novas: 0, chaves: 2 },
      ]);
      // A transação desfeita devolveu o FORCE: nenhuma tabela ficou aberta nem por um COMMIT.
      expect((await porFora.query(RLS_DAS_TRES)).rows).toEqual(
        [...TABELAS].map((t) => ({ tabela: `oficina.${t}`, habilitada: true, forcada: true })),
      );
      expect(await tabelasSemRlsForcado(porFora)).toEqual([]);
      expect(await donoLeSemContexto(comoDono)).toBe('a consulta falhou');
    },
  );

  // ADR-0034, item 2: a migração que esqueceu o religar E a conferência.
  test.each(CASOS)(
    'defeito plantado — a 0009 sem a conferência e sem religar %s: a migração CONFIRMA, e a varredura do contrato acusa exatamente as tabelas que ficaram sem FORCE',
    async (_caso, tabelas) => {
      const { porFora, comoDono, aplicadas } = await bancoComA0009(
        `sem_${tabelas.join('_')}`,
        semReligar(semConferencia, tabelas),
      );
      // O banco não impede: a migração entra e fica registrada.
      expect(aplicadas).toContain(ARQUIVO_DA_0009);
      // Quem acusa é o contrato, por relforcerowsecurity.
      expect(await tabelasSemRlsForcado(porFora)).toEqual(
        tabelas.map((t) => `oficina.${t}`).sort(),
      );
      const { rows } = await porFora.query<{ tabela: string }>(
        `select oid::regclass::text as tabela from pg_class
          where relnamespace = 'oficina'::regnamespace and relkind = 'r'
            and relrowsecurity and not relforcerowsecurity
          order by 1`,
      );
      expect(rows.map((linha) => linha.tabela)).toEqual(tabelas.map((t) => `oficina.${t}`).sort());
      // E o que isso quer dizer: sem o FORCE, o dono da tabela lê o veículo sem contexto nenhum.
      expect(await donoLeSemContexto(comoDono)).toBe(
        (tabelas as readonly string[]).includes('veiculo') ? 'leu 0 linhas' : 'a consulta falhou',
      );
    },
  );

  test('o controle da conferência: a 0009 sem ela, e com o religar inteiro, entra e não é acusada — o que faz a migração falhar é o FORCE desligado, e não a cópia', async () => {
    const { porFora, aplicadas } = await bancoComA0009('so_sem_conferencia', semConferencia);
    expect(aplicadas).toContain(ARQUIVO_DA_0009);
    expect(await tabelasSemRlsForcado(porFora)).toEqual([]);
  });
});

describe('Resíduo no cluster', () => {
  test('nenhum papel descartável sobra depois dos testes', async () => {
    const { rows } = await pool.query('select rolname from pg_roles where rolname like $1', [
      `${PREFIXO_DE_PAPEL_DESCARTAVEL}%`,
    ]);
    expect(rows).toEqual([]);
  });
});
