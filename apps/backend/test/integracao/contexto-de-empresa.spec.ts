/**
 * Isolamento entre oficinas (RG-001 [INVIOLÁVEL]) — focos de revisão 1 e 2 do plano da fundação.
 *
 * PostgreSQL real. A tabela de ensaio é criada aqui, no schema `ensaio`, e some com o banco do
 * teste: esta bateria não depende das tabelas de negócio (migração 0002).
 *
 * Três cuidados sem os quais os testes passariam sem provar nada:
 * 1. O papel dono (e todo superusuário) ignora RLS. As consultas de aplicação rodam em conexão do
 *    dono com `role=oficina_app`, o papel sem BYPASSRLS com que a API conecta em produção. O
 *    primeiro bloco confere isso antes de qualquer afirmação de isolamento.
 * 2. A tabela é criada pelo dono, então leva ENABLE **e** FORCE.
 * 3. A política é a forma estrita, sem `missing_ok` e sem `nullif`: sem contexto, a consulta
 *    falha em vez de devolver vazio. É a forma que toda tabela de oficina tem de usar.
 */
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { aplicarMigracoes, pastaPadraoDeMigracoes } from '../../src/banco/migrar';
import {
  ContextoDeEmpresa,
  ContextoInvalido,
  UnidadeDeTrabalho,
} from '../../src/banco/unidade-de-trabalho';
import { executarComCorrelacao } from '../../src/comum/correlacao';
import { criarPoolVerificado, InfraModule } from '../../src/infra/infra.module';
import { BancoDeTeste, criarBancoDeTeste } from './apoio/banco-de-teste';
import {
  criarPapeisDeConexaoAusentes,
  derrubarPapeisDescartaveis,
  nomeDePapelDescartavel,
} from './apoio/papeis-de-teste';

const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';
const USUARIO_DA_A = '0a000000-0000-4000-8000-0000000000a1';

const contextoDaOficinaA: ContextoDeEmpresa = {
  empresaId: OFICINA_A,
  autor: { tipo: 'USUARIO', usuarioId: USUARIO_DA_A },
  origem: 'TELA',
};
const contextoDaOficinaB: ContextoDeEmpresa = {
  empresaId: OFICINA_B,
  autor: { tipo: 'SISTEMA', nome: 'teste-de-isolamento' },
  origem: 'TAREFA',
};

/** A política estrita. `current_setting` sem o segundo argumento: variável ausente é erro. */
const POLITICA_ESTRITA = `empresa_id = current_setting('app.empresa_id')::uuid`;

const SEM_CONTEXTO = /app\.empresa_id|invalid input syntax for type uuid/;

let banco: BancoDeTeste;
/** Papel dono: prepara e confere por fora do RLS. Nunca é usado para afirmar isolamento. */
let dono: Pool;
/** Como a API conecta: papel oficina_app. Uma conexão só, para o reuso do pool ser certo. */
let poolDeUmaConexao: Pool;
let unidade: UnidadeDeTrabalho;

function poolComoAplicacao(maximo: number): Pool {
  return new Pool({ connectionString: banco.url, options: '-c role=oficina_app', max: maximo });
}

async function descricoes(cliente: PoolClient): Promise<string[]> {
  const { rows } = await cliente.query<{ descricao: string }>(
    'select descricao from ensaio.ordem order by descricao',
  );
  return rows.map((linha) => linha.descricao);
}

async function comConexaoCrua<T>(pool: Pool, trabalho: (c: PoolClient) => Promise<T>): Promise<T> {
  const conexao = await pool.connect();
  try {
    return await trabalho(conexao);
  } finally {
    conexao.release();
  }
}

async function totalDeLinhasVistoPeloDono(): Promise<number> {
  const { rows } = await dono.query<{ total: number }>(
    'select count(*)::int as total from ensaio.ordem',
  );
  return rows[0]!.total;
}

beforeAll(async () => {
  banco = await criarBancoDeTeste('oficina_teste_contexto');
  dono = new Pool({ connectionString: banco.url, max: 2 });
  await criarPapeisDeConexaoAusentes(dono);
  await aplicarMigracoes(dono, { pasta: pastaPadraoDeMigracoes() });

  await dono.query(`
    create schema ensaio;
    grant usage on schema ensaio to oficina_app;
    create table ensaio.ordem (
      id         uuid primary key default gen_random_uuid(),
      empresa_id uuid not null,
      descricao  text not null
    );
    alter table ensaio.ordem enable row level security;
    alter table ensaio.ordem force row level security;
    create policy isolamento_por_empresa on ensaio.ordem
      using (${POLITICA_ESTRITA}) with check (${POLITICA_ESTRITA});
    grant select, insert, update, delete on ensaio.ordem to oficina_app;
  `);

  // [DEBITO: a tabela plataforma.auditoria ainda não tem migração nem tarefa no plano da fundação.
  //  Esta é a forma do chassi, sem a chave estrangeira para a empresa, só para provar que a
  //  auditoria da unidade de trabalho grava na mesma transação e fica isolada por oficina.]
  await dono.query(`
    create table plataforma.auditoria (
      id            bigint generated always as identity primary key,
      empresa_id    uuid not null,
      momento       timestamptz not null default now(),
      autor_id      uuid,
      autor_sistema text,
      origem        text not null check (origem in ('TELA', 'APLICATIVO', 'INTEGRACAO', 'TAREFA')),
      requisito     text not null check (requisito ~ '^(RG|RN|RF|RNF)-([A-Z]+-)?\\d{3}$'),
      entidade      text not null check (entidade ~ '^[a-z_]+\\.[a-z_]+$'),
      entidade_id   uuid not null,
      acao          text not null check (acao ~ '^[A-Z_]+$'),
      antes         jsonb,
      depois        jsonb,
      justificativa text,
      correlacao    text not null,
      constraint autor_unico check ((autor_id is null) <> (autor_sistema is null)),
      constraint antes_ou_depois check (antes is not null or depois is not null)
    );
    alter table plataforma.auditoria enable row level security;
    alter table plataforma.auditoria force row level security;
    create policy isolamento_por_empresa on plataforma.auditoria
      using (${POLITICA_ESTRITA}) with check (${POLITICA_ESTRITA});
    grant select, insert on plataforma.auditoria to oficina_app;
  `);

  poolDeUmaConexao = poolComoAplicacao(1);
  unidade = new UnidadeDeTrabalho(poolDeUmaConexao);
});

beforeEach(async () => {
  // O dono é superusuário e ignora RLS: prepara as duas oficinas por fora do mecanismo testado.
  await dono.query('truncate ensaio.ordem, plataforma.auditoria');
  await dono.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2), ($3, $4)', [
    OFICINA_A,
    'troca de óleo da A',
    OFICINA_B,
    'shaken da B',
  ]);
});

afterAll(async () => {
  await poolDeUmaConexao?.end();
  await dono?.end();
  await banco?.derrubar();
});

describe('Premissas do teste: sem elas o isolamento passaria sem ser provado', () => {
  test('as consultas de aplicação rodam como oficina_app, sem superusuário e sem BYPASSRLS', async () => {
    const { rows } = await poolDeUmaConexao.query(
      `select current_user as papel, rolsuper, rolbypassrls
         from pg_roles where rolname = current_user`,
    );
    expect(rows).toEqual([{ papel: 'oficina_app', rolsuper: false, rolbypassrls: false }]);
  });

  test('a tabela de ensaio tem RLS habilitado e forçado, e o papel não é o dono dela', async () => {
    const { rows } = await dono.query(
      `select relrowsecurity, relforcerowsecurity, pg_get_userbyid(relowner) = 'oficina_app' as do_app
         from pg_class where oid = 'ensaio.ordem'::regclass`,
    );
    expect(rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true, do_app: false }]);
  });

  test('há linhas das duas oficinas na tabela: o que cada uma não vê existe de fato', async () => {
    expect(await totalDeLinhasVistoPeloDono()).toBe(2);
  });
});

describe('Foco 1: consulta sem contexto de oficina falha, não devolve vazio', () => {
  test('conexão que nunca recebeu contexto: leitura falha', async () => {
    const pool = poolComoAplicacao(1);
    try {
      await expect(pool.query('select * from ensaio.ordem')).rejects.toThrow(
        /unrecognized configuration parameter "app\.empresa_id"/,
      );
      await expect(pool.query('select count(*) from ensaio.ordem')).rejects.toThrow(SEM_CONTEXTO);
    } finally {
      await pool.end();
    }
  });

  test('conexão que nunca recebeu contexto: escrita falha e nada é gravado', async () => {
    const pool = poolComoAplicacao(1);
    try {
      await expect(
        pool.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2)', [
          OFICINA_A,
          'sem contexto',
        ]),
      ).rejects.toThrow(SEM_CONTEXTO);
      await expect(pool.query(`update ensaio.ordem set descricao = 'x'`)).rejects.toThrow(
        SEM_CONTEXTO,
      );
      await expect(pool.query('delete from ensaio.ordem')).rejects.toThrow(SEM_CONTEXTO);
    } finally {
      await pool.end();
    }
    expect(await totalDeLinhasVistoPeloDono()).toBe(2);
  });

  test('conexão que já serviu uma oficina: fora da transação, leitura e escrita falham', async () => {
    await unidade.emTransacao(contextoDaOficinaA, (c) => descricoes(c));
    await comConexaoCrua(poolDeUmaConexao, async (conexao) => {
      await expect(conexao.query('select * from ensaio.ordem')).rejects.toThrow(SEM_CONTEXTO);
      await expect(conexao.query('delete from ensaio.ordem')).rejects.toThrow(SEM_CONTEXTO);
    });
    expect(await totalDeLinhasVistoPeloDono()).toBe(2);
  });

  test('contexto vazio definido à mão também falha: vazio não é "todas as oficinas"', async () => {
    await comConexaoCrua(poolDeUmaConexao, async (conexao) => {
      await conexao.query('begin');
      try {
        await conexao.query(`select set_config('app.empresa_id', '', true)`);
        await expect(conexao.query('select * from ensaio.ordem')).rejects.toThrow(SEM_CONTEXTO);
      } finally {
        await conexao.query('rollback');
      }
    });
  });
});

describe('Foco 2: o contexto não vaza para a conexão seguinte do pool', () => {
  async function contextoNaConexaoSeguinte(): Promise<{ pid: number; valor: string | null }> {
    return comConexaoCrua(poolDeUmaConexao, async (conexao) => {
      const { rows } = await conexao.query<{ pid: number; valor: string | null }>(
        `select pg_backend_pid() as pid, current_setting('app.empresa_id', true) as valor`,
      );
      return rows[0]!;
    });
  }

  async function pidDentroDaTransacao(c: PoolClient): Promise<number> {
    const { rows } = await c.query<{ pid: number; valor: string }>(
      `select pg_backend_pid() as pid, current_setting('app.empresa_id') as valor`,
    );
    // Dentro da transação o contexto é o da oficina: sem isso o teste de vazamento seria vão.
    expect(rows[0]!.valor).toBe(OFICINA_A);
    return rows[0]!.pid;
  }

  test('depois do commit, a mesma conexão física não carrega a oficina anterior', async () => {
    const pid = await unidade.emTransacao(contextoDaOficinaA, pidDentroDaTransacao);
    const seguinte = await contextoNaConexaoSeguinte();
    // É a mesma sessão do banco: o pool tem uma conexão só.
    expect(seguinte.pid).toBe(pid);
    // O PostgreSQL devolve '' (e não NULL) para variável que já foi definida na sessão.
    expect(seguinte.valor === null || seguinte.valor === '').toBe(true);
    expect(seguinte.valor).not.toBe(OFICINA_A);
  });

  test('depois de falha e rollback, também não carrega', async () => {
    let pid = 0;
    await expect(
      unidade.emTransacao(contextoDaOficinaA, async (c) => {
        pid = await pidDentroDaTransacao(c);
        throw new Error('falha no meio do trabalho');
      }),
    ).rejects.toThrow('falha no meio do trabalho');
    const seguinte = await contextoNaConexaoSeguinte();
    expect(seguinte.pid).toBe(pid);
    expect(seguinte.valor === null || seguinte.valor === '').toBe(true);
  });

  test('depois de erro do banco no meio da transação, também não carrega', async () => {
    await expect(
      unidade.emTransacao(contextoDaOficinaA, (c) => c.query('select 1 / 0')),
    ).rejects.toThrow(/division by zero/);
    const seguinte = await contextoNaConexaoSeguinte();
    expect(seguinte.valor === null || seguinte.valor === '').toBe(true);
  });

  test('conexão que morre no meio da transação é descartada, não volta ao pool', async () => {
    let pidMorto = 0;
    await expect(
      unidade.emTransacao(contextoDaOficinaA, async (c) => {
        pidMorto = await pidDentroDaTransacao(c);
        // Derrubada por fora, como numa queda de rede ou reinício do banco.
        await dono.query('select pg_terminate_backend($1)', [pidMorto]);
        await c.query('select 1');
      }),
    ).rejects.toThrow();
    const seguinte = await contextoNaConexaoSeguinte();
    expect(seguinte.pid).not.toBe(pidMorto);
    expect(seguinte.valor).toBeNull();
    expect(await unidade.emTransacao(contextoDaOficinaB, descricoes)).toEqual(['shaken da B']);
  });

  test('o ouvinte de queda de conexão não se acumula na conexão reusada', async () => {
    const ouvintes = (): Promise<number> =>
      comConexaoCrua(poolDeUmaConexao, async (conexao) => conexao.listenerCount('error'));
    await unidade.emTransacao(contextoDaOficinaA, descricoes);
    const antes = await ouvintes();
    for (let i = 0; i < 15; i += 1) await unidade.emTransacao(contextoDaOficinaA, descricoes);
    expect(await ouvintes()).toBe(antes);
  });

  test('a oficina B, na mesma conexão logo depois da A, não vê nada da A', async () => {
    const daA = await unidade.emTransacao(contextoDaOficinaA, descricoes);
    const daB = await unidade.emTransacao(contextoDaOficinaB, descricoes);
    expect(daA).toEqual(['troca de óleo da A']);
    expect(daB).toEqual(['shaken da B']);
  });

  test('transações simultâneas de oficinas diferentes não se misturam', async () => {
    const pool = poolComoAplicacao(3);
    const concorrente = new UnidadeDeTrabalho(pool);
    try {
      const rodadas = Array.from({ length: 24 }, (_, i) => {
        const daA = i % 2 === 0;
        return concorrente.emTransacao(daA ? contextoDaOficinaA : contextoDaOficinaB, async (c) => {
          const antes = await descricoes(c);
          await c.query('select pg_sleep(0.01)');
          return { daA, antes, depois: await descricoes(c) };
        });
      });
      for (const { daA, antes, depois } of await Promise.all(rodadas)) {
        const esperado = daA ? ['troca de óleo da A'] : ['shaken da B'];
        expect(antes).toEqual(esperado);
        expect(depois).toEqual(esperado);
      }
    } finally {
      await pool.end();
    }
  });
});

describe('Cada oficina enxerga e altera apenas o que é dela', () => {
  test('cada oficina enxerga apenas a própria linha', async () => {
    expect(await unidade.emTransacao(contextoDaOficinaA, descricoes)).toEqual([
      'troca de óleo da A',
    ]);
    expect(await unidade.emTransacao(contextoDaOficinaB, descricoes)).toEqual(['shaken da B']);
  });

  test('busca direta pelo id de linha de outra oficina não acha nada', async () => {
    const { rows } = await dono.query<{ id: string }>(
      'select id from ensaio.ordem where empresa_id = $1',
      [OFICINA_B],
    );
    const achadas = await unidade.emTransacao(contextoDaOficinaA, async (c) => {
      const resultado = await c.query('select 1 from ensaio.ordem where id = $1', [rows[0]!.id]);
      return resultado.rowCount;
    });
    expect(achadas).toBe(0);
  });

  test('alterar e apagar não alcançam linha de outra oficina', async () => {
    const afetadas = await unidade.emTransacao(contextoDaOficinaA, async (c) => {
      const alteradas = await c.query(
        `update ensaio.ordem set descricao = 'tomada pela A' where empresa_id = $1`,
        [OFICINA_B],
      );
      const apagadas = await c.query('delete from ensaio.ordem where empresa_id = $1', [OFICINA_B]);
      return [alteradas.rowCount, apagadas.rowCount];
    });
    expect(afetadas).toEqual([0, 0]);
    const { rows } = await dono.query('select descricao from ensaio.ordem where empresa_id = $1', [
      OFICINA_B,
    ]);
    expect(rows).toEqual([{ descricao: 'shaken da B' }]);
  });

  test('gravar linha em nome de outra oficina é recusado', async () => {
    await expect(
      unidade.emTransacao(contextoDaOficinaA, (c) =>
        c.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2)', [
          OFICINA_B,
          'plantada pela A',
        ]),
      ),
    ).rejects.toThrow(/row-level security policy/);
    expect(await totalDeLinhasVistoPeloDono()).toBe(2);
  });

  test('transferir a própria linha para outra oficina é recusado', async () => {
    await expect(
      unidade.emTransacao(contextoDaOficinaA, (c) =>
        c.query('update ensaio.ordem set empresa_id = $1', [OFICINA_B]),
      ),
    ).rejects.toThrow(/row-level security policy/);
  });

  test('a escrita da própria oficina é gravada no commit e some no rollback', async () => {
    await unidade.emTransacao(contextoDaOficinaA, (c) =>
      c.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2)', [
        OFICINA_A,
        'alinhamento da A',
      ]),
    );
    await expect(
      unidade.emTransacao(contextoDaOficinaA, async (c) => {
        await c.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2)', [
          OFICINA_A,
          'não deve ficar',
        ]);
        throw new Error('desistiu');
      }),
    ).rejects.toThrow('desistiu');
    expect(await unidade.emTransacao(contextoDaOficinaA, descricoes)).toEqual([
      'alinhamento da A',
      'troca de óleo da A',
    ]);
  });
});

describe('Contexto inválido é recusado antes de tocar o banco', () => {
  const invalidos: [string, ContextoDeEmpresa][] = [
    ['empresa vazia', { ...contextoDaOficinaA, empresaId: '' }],
    ['empresa que não é UUID', { ...contextoDaOficinaA, empresaId: 'oficina-a' }],
    [
      'empresa com SQL no lugar do identificador',
      { ...contextoDaOficinaA, empresaId: `${OFICINA_A}' or '1'='1` },
    ],
    [
      'usuário que não é UUID',
      { ...contextoDaOficinaA, autor: { tipo: 'USUARIO', usuarioId: '42' } },
    ],
    [
      'autor de sistema sem nome',
      { ...contextoDaOficinaA, autor: { tipo: 'SISTEMA', nome: '  ' } },
    ],
    [
      'origem desconhecida',
      { ...contextoDaOficinaA, origem: 'QUALQUER' as ContextoDeEmpresa['origem'] },
    ],
  ];

  test.each(invalidos)('%s', async (_caso, contexto) => {
    const pool = poolComoAplicacao(1);
    let executou = false;
    try {
      await expect(
        new UnidadeDeTrabalho(pool).emTransacao(contexto, async () => {
          executou = true;
        }),
      ).rejects.toBeInstanceOf(ContextoInvalido);
      expect(executou).toBe(false);
      // Nenhuma conexão foi aberta: a recusa vem antes do banco.
      expect(pool.totalCount).toBe(0);
    } finally {
      await pool.end();
    }
  });

  test('contexto ausente em tempo de execução também é recusado', async () => {
    await expect(
      unidade.emTransacao(undefined as unknown as ContextoDeEmpresa, async () => 1),
    ).rejects.toBeInstanceOf(ContextoInvalido);
  });
});

describe('Auditoria na mesma transação da mudança', () => {
  const entidadeId = randomUUID();
  const registro = {
    entidade: 'ensaio.ordem',
    entidadeId,
    acao: 'CRIAR',
    requisito: 'RG-001',
    depois: { descricao: 'troca de óleo da A' },
  };

  async function auditoriaVistaPeloDono(): Promise<Record<string, unknown>[]> {
    const { rows } = await dono.query(
      `select empresa_id, autor_id, autor_sistema, origem, requisito, entidade, entidade_id, acao,
              antes, depois, justificativa, correlacao
         from plataforma.auditoria order by id`,
    );
    return rows;
  }

  test('grava a oficina, o autor, a origem e a correlação do contexto', async () => {
    await executarComCorrelacao('corr-de-teste-1', () =>
      unidade.emTransacao(contextoDaOficinaA, (_c, transacao) => transacao.auditar(registro)),
    );
    expect(await auditoriaVistaPeloDono()).toEqual([
      {
        empresa_id: OFICINA_A,
        autor_id: USUARIO_DA_A,
        autor_sistema: null,
        origem: 'TELA',
        requisito: 'RG-001',
        entidade: 'ensaio.ordem',
        entidade_id: entidadeId,
        acao: 'CRIAR',
        antes: null,
        depois: { descricao: 'troca de óleo da A' },
        justificativa: null,
        correlacao: 'corr-de-teste-1',
      },
    ]);
  });

  test('autor de sistema é gravado pelo nome, e sem requisição a correlação é interna', async () => {
    await unidade.emTransacao(contextoDaOficinaB, (_c, transacao) =>
      transacao.auditar({ ...registro, antes: { x: 1 }, justificativa: 'ajuste' }),
    );
    const [linha] = await auditoriaVistaPeloDono();
    expect(linha).toMatchObject({
      empresa_id: OFICINA_B,
      autor_id: null,
      autor_sistema: 'teste-de-isolamento',
      origem: 'TAREFA',
      antes: { x: 1 },
      justificativa: 'ajuste',
    });
    expect(linha!.correlacao).toMatch(/^interna-[0-9a-f-]{36}$/);
  });

  test('a auditoria some junto com a mudança quando a transação falha', async () => {
    await expect(
      unidade.emTransacao(contextoDaOficinaA, async (_c, transacao) => {
        await transacao.auditar(registro);
        throw new Error('falhou depois de auditar');
      }),
    ).rejects.toThrow('falhou depois de auditar');
    expect(await auditoriaVistaPeloDono()).toEqual([]);
  });

  test('uma oficina não lê a auditoria da outra', async () => {
    await unidade.emTransacao(contextoDaOficinaA, (_c, transacao) => transacao.auditar(registro));
    const contar = async (c: PoolClient): Promise<number> =>
      (await c.query('select 1 from plataforma.auditoria')).rowCount ?? -1;
    expect(await unidade.emTransacao(contextoDaOficinaA, contar)).toBe(1);
    expect(await unidade.emTransacao(contextoDaOficinaB, contar)).toBe(0);
  });

  test('recusa requisito fora do padrão e registro sem antes nem depois', async () => {
    await expect(
      unidade.emTransacao(contextoDaOficinaA, (_c, transacao) =>
        transacao.auditar({ ...registro, requisito: 'regra 1' }),
      ),
    ).rejects.toBeInstanceOf(ContextoInvalido);
    await expect(
      unidade.emTransacao(contextoDaOficinaA, (_c, transacao) =>
        transacao.auditar({ ...registro, depois: undefined }),
      ),
    ).rejects.toBeInstanceOf(ContextoInvalido);
    expect(await auditoriaVistaPeloDono()).toEqual([]);
  });
});

describe('Pool da aplicação', () => {
  test('o pool conecta no banco da configuração e se identifica como oficina-api', async () => {
    // O pool recusa o dono do banco: a conexão é de um papel descartável, sem privilégio.
    const papel = nomeDePapelDescartavel();
    const senha = randomUUID();
    await dono.query(`create role ${papel} login in role oficina_app password '${senha}'`);
    try {
      const url = new URL(banco.url);
      url.username = papel;
      url.password = senha;
      const pool = await criarPoolVerificado({
        bancoUrl: url.toString(),
        porta: 3100,
        segredoDoToken: 'x'.repeat(32),
        ambiente: 'local',
      });
      const { rows } = await pool.query(
        `select current_database() as banco, current_setting('application_name') as aplicacao`,
      );
      expect(rows).toEqual([{ banco: 'oficina_teste_contexto', aplicacao: 'oficina-api' }]);
      await new InfraModule(pool).onApplicationShutdown();
      expect(pool.ended).toBe(true);
    } finally {
      await derrubarPapeisDescartaveis(dono, [papel]);
    }
  });
});
