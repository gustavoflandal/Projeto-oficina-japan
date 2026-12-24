/**
 * Migração 0008 — a base de marcas e modelos e o catálogo da oficina, vistos pelo banco
 * (DOC-10 §3, RN-10-001 a RN-10-007 e RN-10-011, ADR-0032).
 *
 * São dois conjuntos de tabelas, e este arquivo prova que eles não se misturam:
 *
 * - A BASE (plataforma.marca_base, plataforma.modelo_base) não guarda dado de oficina, não tem
 *   política e a aplicação não tem privilégio nenhum sobre ela: lê por função.
 * - O CATÁLOGO DA OFICINA (oficina.marca, oficina.modelo, oficina.motorizacao) é dado de oficina,
 *   debaixo da política estrita. O isolamento tabela a tabela está em
 *   isolamento-das-tabelas.spec.ts, que as recebe do contrato; aqui fica o que é próprio delas.
 *
 * Cada garantia tem, ao lado, o DEFEITO PLANTADO que mostra que o teste enxerga a falta dela: a
 * concessão que abriria a base, a política afrouxada que calaria a consulta, a chave simples que
 * ligaria duas oficinas, o índice sobre o nome cru que deixaria o duplicado entrar. Todos numa
 * transação desfeita.
 *
 * PostgreSQL real, duas oficinas, migrado por dono que não é superusuário. As consultas de dado
 * de oficina vão como texto, sem nome de instrução (proibição 13 do DOC-00 §7).
 */
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { concessoesForaDoContrato, USOS_GLOBAIS } from '../../src/banco/contrato-de-tabelas';
import { ContextoDeEmpresa, UnidadeDeTrabalho } from '../../src/banco/unidade-de-trabalho';
import { normalizarMotorizacao, normalizarTexto } from '../../src/comum/forma-normalizada';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { semearOficina } from './apoio/semeadura';

const BANCO = 'oficina_teste_marcas_no_banco';
const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';

/** O catálogo semeado. A oficina A tem o que a B não tem — "Daihatsu / Hijet Jumbo / 660 turbo". */
const A = {
  daihatsu: '0a000000-0000-4000-8000-0000000000e1',
  hijetJumbo: '0a000000-0000-4000-8000-0000000000f1',
  turbo: '0a000000-0000-4000-8000-000000000101',
  honda: '0a000000-0000-4000-8000-0000000000e2',
  fit: '0a000000-0000-4000-8000-0000000000f2',
  nbox: '0a000000-0000-4000-8000-0000000000f3',
  /** Adotada da base e arquivada pela oficina A (foco de revisão 4). */
  mitsuoka: '0a000000-0000-4000-8000-0000000000e3',
} as const;
const B = {
  toyota: '0b000000-0000-4000-8000-0000000000e1',
  prius: '0b000000-0000-4000-8000-0000000000f1',
  hibrido: '0b000000-0000-4000-8000-000000000101',
} as const;

const TABELAS_DA_BASE = ['plataforma.marca_base', 'plataforma.modelo_base'] as const;
const TABELAS_DA_OFICINA = ['oficina.marca', 'oficina.modelo', 'oficina.motorizacao'] as const;

const SEM_CONTEXTO = /unrecognized configuration parameter "app\.empresa_id"/;
const CONTEXTO_VAZIO = /invalid input syntax for type uuid: ""/;

let banco: BancoMigrado;
let admin: Pool;
let dono: Pool;
let app: Pool;
let unidade: UnidadeDeTrabalho;
/** Quantas linhas a base tinha logo depois das migrações, antes de o teste semear. */
let baseAoNascer: Record<string, number>;

const contextoDa = (empresaId: string): ContextoDeEmpresa => ({
  empresaId,
  autor: { tipo: 'SISTEMA', nome: 'teste-de-marcas-e-modelos' },
  origem: 'TAREFA',
});

type Gravacao = [sql: string, valores: unknown[]];

function marca(id: string, empresaId: string, nome: string): Gravacao {
  return [
    `insert into oficina.marca (id, empresa_id, nome, nome_normalizado) values ($1, $2, $3, $4)`,
    [id, empresaId, nome, normalizarTexto(nome)],
  ];
}
function modelo(id: string, empresaId: string, marcaId: string, nome: string): Gravacao {
  return [
    `insert into oficina.modelo (id, empresa_id, marca_id, nome, nome_normalizado)
     values ($1, $2, $3, $4, $5)`,
    [id, empresaId, marcaId, nome, normalizarTexto(nome)],
  ];
}
function motorizacao(id: string, empresaId: string, modeloId: string, nome: string): Gravacao {
  return [
    `insert into oficina.motorizacao (id, empresa_id, modelo_id, nome, nome_normalizado)
     values ($1, $2, $3, $4, $5)`,
    [id, empresaId, modeloId, nome, normalizarMotorizacao(nome)],
  ];
}

/** Semeia a base como só migração faria: pelo superusuário, com a forma calculada pela função. */
async function semearMarcaDaBase(nome: string, modelos: readonly string[] = []): Promise<void> {
  const { rows } = await admin.query<{ id: string }>(
    `insert into plataforma.marca_base (nome, nome_normalizado) values ($1, $2) returning id`,
    [nome, normalizarTexto(nome)],
  );
  for (const nomeDoModelo of modelos) {
    await admin.query(
      `insert into plataforma.modelo_base (marca_base_id, nome, nome_normalizado)
       values ($1, $2, $3)`,
      [rows[0]!.id, nomeDoModelo, normalizarTexto(nomeDoModelo)],
    );
  }
}

async function comConexao<T>(pool: Pool, trabalho: (c: PoolClient) => Promise<T>): Promise<T> {
  const conexao = await pool.connect();
  try {
    return await trabalho(conexao);
  } finally {
    conexao.release();
  }
}

/** Transação à mão, com o contexto dado (ou sem), sempre desfeita. */
async function emTransacaoDesfeita<T>(
  pool: Pool,
  empresaId: string | null,
  trabalho: (c: PoolClient) => Promise<T>,
): Promise<T> {
  return comConexao(pool, async (conexao) => {
    await conexao.query('begin');
    try {
      if (empresaId !== null) {
        await conexao.query(`select set_config('app.empresa_id', $1, true)`, [empresaId]);
      }
      return await trabalho(conexao);
    } finally {
      await conexao.query('rollback');
    }
  });
}

interface Resposta {
  readonly linhas?: number;
  readonly codigo?: string;
  readonly restricao?: string;
  readonly mensagem?: string;
}

/** Executa dentro de um ponto de salvamento, desfaz e diz o que o banco respondeu. */
async function tentar(c: PoolClient, sql: string, valores: unknown[] = []): Promise<Resposta> {
  await c.query('savepoint tentativa');
  try {
    const resultado = await c.query(sql, valores);
    return { linhas: resultado.rowCount ?? 0 };
  } catch (erro) {
    const e = erro as { code?: string; constraint?: string; message: string };
    return { codigo: e.code, restricao: e.constraint, mensagem: e.message };
  } finally {
    await c.query('rollback to savepoint tentativa');
  }
}

/** Uma conexão que nunca recebeu contexto: superusuário, num pool só dela. */
async function emConexaoNovaDoSuperusuario<T>(trabalho: (c: PoolClient) => Promise<T>): Promise<T> {
  const url = new URL(process.env.TESTE_BANCO_URL_ADMIN!);
  url.pathname = `/${BANCO}`;
  const pool = new Pool({ connectionString: url.toString(), max: 1 });
  try {
    return await emTransacaoDesfeita(pool, null, trabalho);
  } finally {
    await pool.end();
  }
}

async function retratoDaBase(): Promise<unknown> {
  const { rows } = await admin.query(
    `select (select coalesce(md5(string_agg(b::text, '|' order by id)), '') from plataforma.marca_base b)
              as marcas,
            (select coalesce(md5(string_agg(m::text, '|' order by id)), '') from plataforma.modelo_base m)
              as modelos,
            (select count(*)::int from plataforma.marca_base) as total_de_marcas,
            (select count(*)::int from plataforma.modelo_base) as total_de_modelos`,
  );
  return rows[0];
}

const doisDigitos = (n: number): string => String(n).padStart(2, '0');
const TRINTA = Array.from({ length: 30 }, (_, n) => doisDigitos(n + 1));

beforeAll(async () => {
  banco = await criarBancoMigrado(BANCO);
  admin = banco.admin;
  dono = banco.dono;
  app = banco.comoAplicacao(1);
  unidade = new UnidadeDeTrabalho(app);

  const { rows } = await admin.query<{ tabela: string; linhas: number }>(
    `select 'plataforma.marca_base' as tabela, count(*)::int as linhas from plataforma.marca_base
     union all
     select 'plataforma.modelo_base', count(*)::int from plataforma.modelo_base`,
  );
  baseAoNascer = Object.fromEntries(rows.map((linha) => [linha.tabela, linha.linhas]));

  await semearOficina(admin, { id: OFICINA_A, nome: 'Oficina A' });
  await semearOficina(admin, { id: OFICINA_B, nome: 'Oficina B' });

  // A base. "Works" e "Alto Works", "Mini" e "A-Mini": o casamento exato tem de vir antes de um
  // nome que a ordem alfabética poria na frente. "Every" em duas marcas: a sugestão de modelo é
  // dentro da marca. Trinta marcas e trinta modelos: mais que o teto da função.
  await semearMarcaDaBase('Suzuki', ['Jimny', 'Every', 'Works', 'Alto Works']);
  await semearMarcaDaBase('Mitsuoka', ['Every']);
  await semearMarcaDaBase('Mini');
  await semearMarcaDaBase('A-Mini');
  for (const n of TRINTA) await semearMarcaDaBase(`Teto ${n}`);
  await semearMarcaDaBase(
    'Fartura',
    TRINTA.map((n) => `Linha ${n}`),
  );

  for (const [sql, valores] of [
    marca(A.daihatsu, OFICINA_A, 'Daihatsu'),
    modelo(A.hijetJumbo, OFICINA_A, A.daihatsu, 'Hijet Jumbo'),
    motorizacao(A.turbo, OFICINA_A, A.hijetJumbo, '660 turbo'),
    marca(A.honda, OFICINA_A, 'Honda'),
    modelo(A.fit, OFICINA_A, A.honda, 'Fit'),
    modelo(A.nbox, OFICINA_A, A.honda, 'N-BOX'),
    marca(A.mitsuoka, OFICINA_A, 'Mitsuoka'),
    marca(B.toyota, OFICINA_B, 'Toyota'),
    modelo(B.prius, OFICINA_B, B.toyota, 'Prius'),
    motorizacao(B.hibrido, OFICINA_B, B.prius, '1.8 híbrido'),
  ]) {
    await admin.query(sql, valores);
  }
  await admin.query('update oficina.marca set arquivado = true where id = $1', [A.mitsuoka]);
});

afterAll(async () => {
  await app?.end();
  await banco?.derrubar();
});

describe('Premissas: sem elas nada abaixo provaria o que diz', () => {
  test('a aplicação é oficina_app, e o dono das tabelas é papel comum: nenhum ignora a RLS', async () => {
    const { rows } = await admin.query(
      `select rolname::text as papel, rolsuper, rolbypassrls from pg_roles
        where rolname in ('oficina_app', $1) order by rolname = 'oficina_app' desc`,
      [banco.papelDono],
    );
    expect(rows).toEqual([
      { papel: 'oficina_app', rolsuper: false, rolbypassrls: false },
      { papel: banco.papelDono, rolsuper: false, rolbypassrls: false },
    ]);
    expect((await app.query('select current_user::text as papel')).rows).toEqual([
      { papel: 'oficina_app' },
    ]);
  });

  test('há duas oficinas, e cada tabela do catálogo tem linha das duas', async () => {
    for (const tabela of TABELAS_DA_OFICINA) {
      const { rows } = await admin.query(
        `select distinct empresa_id::text as oficina from ${tabela} order by 1`,
      );
      expect(
        rows.map((linha) => linha.oficina),
        tabela,
      ).toEqual([OFICINA_A, OFICINA_B]);
    }
  });
});

describe('A base é de plataforma: sem dado de oficina, sem política, sem concessão (RN-10-002)', () => {
  /**
   * LACUNA-024: o conteúdo da base é decisão do dono do projeto — quem compila, de que fonte, com
   * que direito de uso. Enquanto ela estiver aberta, migração nenhuma traz lista de marcas.
   */
  test('a base nasce vazia: a migração não traz lista de marcas (LACUNA-024)', () => {
    expect(baseAoNascer).toEqual({ 'plataforma.marca_base': 0, 'plataforma.modelo_base': 0 });
  });

  test('as colunas são só as do DOC-10 §3.2: nenhuma de oficina, nenhuma de momento', async () => {
    const { rows } = await admin.query(
      `select a.attrelid::regclass::text as tabela, a.attname::text as coluna,
              format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as obrigatoria,
              (select collname::text from pg_collation where oid = a.attcollation) as ordenacao
         from pg_attribute a
        where a.attrelid = any($1::regclass[]) and a.attnum > 0 and not a.attisdropped
        order by 1, a.attnum`,
      [[...TABELAS_DA_BASE]],
    );
    const uuid = { tipo: 'uuid', obrigatoria: true, ordenacao: null };
    const texto = { tipo: 'text', obrigatoria: true };
    expect(rows).toEqual([
      { tabela: 'plataforma.marca_base', coluna: 'id', ...uuid },
      { tabela: 'plataforma.marca_base', coluna: 'nome', ...texto, ordenacao: 'default' },
      { tabela: 'plataforma.marca_base', coluna: 'nome_normalizado', ...texto, ordenacao: 'C' },
      { tabela: 'plataforma.modelo_base', coluna: 'id', ...uuid },
      { tabela: 'plataforma.modelo_base', coluna: 'marca_base_id', ...uuid },
      { tabela: 'plataforma.modelo_base', coluna: 'nome', ...texto, ordenacao: 'default' },
      { tabela: 'plataforma.modelo_base', coluna: 'nome_normalizado', ...texto, ordenacao: 'C' },
    ]);
    expect(rows.map((linha) => linha.coluna)).not.toContain('empresa_id');
  });

  test('não têm RLS habilitado nem forçado, e não têm política nenhuma — nem USING (true)', async () => {
    const { rows } = await admin.query(
      `select c.oid::regclass::text as tabela, c.relrowsecurity as rls, c.relforcerowsecurity as forcado,
              (select count(*)::int from pg_policy p where p.polrelid = c.oid) as politicas
         from pg_class c where c.oid = any($1::regclass[]) order by 1`,
      [[...TABELAS_DA_BASE]],
    );
    expect(rows).toEqual([
      { tabela: 'plataforma.marca_base', rls: false, forcado: false, politicas: 0 },
      { tabela: 'plataforma.modelo_base', rls: false, forcado: false, politicas: 0 },
    ]);
  });

  test('a única chave estrangeira da base é do modelo para a marca da base: nada aponta para tabela de oficina', async () => {
    const { rows } = await admin.query(
      `select conname::text as nome, conrelid::regclass::text as de, confrelid::regclass::text as para
         from pg_constraint
        where contype = 'f' and conrelid = any($1::regclass[]) order by 1`,
      [[...TABELAS_DA_BASE]],
    );
    expect(rows).toEqual([
      {
        nome: 'modelo_base_marca_base',
        de: 'plataforma.modelo_base',
        para: 'plataforma.marca_base',
      },
    ]);
  });

  test('e nenhuma tabela de oficina aponta para a base: a ponte é a adoção, não uma referência (RN-10-003)', async () => {
    const { rows } = await admin.query(
      `select conrelid::regclass::text as de from pg_constraint
        where contype = 'f' and confrelid = any($1::regclass[]) order by 1`,
      [[...TABELAS_DA_BASE]],
    );
    expect(rows).toEqual([{ de: 'plataforma.modelo_base' }]);
  });

  test('ninguém recebeu concessão: nem oficina_app, nem oficina_worker, nem PUBLIC, nem por coluna', async () => {
    const { rows } = await admin.query(
      `select t as tabela, papel, p as privilegio
         from unnest($1::text[]) t,
              unnest(array['oficina_app', 'oficina_worker', 'public']) papel,
              unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
        where has_table_privilege(papel, t, p)`,
      [[...TABELAS_DA_BASE]],
    );
    expect(rows).toEqual([]);
    // Todo beneficiário, e não só os três acima: o dono aparece porque é dono; o que importa é
    // quem mais.
    const { rows: beneficiarios } = await admin.query(
      `select table_name::text as tabela, grantee::text as beneficiario
         from information_schema.role_table_grants
        where table_schema = 'plataforma' and table_name in ('marca_base', 'modelo_base')
          and grantee <> $1`,
      [banco.papelDono],
    );
    expect(beneficiarios).toEqual([]);
    const { rows: porColuna } = await admin.query(
      `select attname::text as coluna from pg_attribute
        where attrelid = any($1::regclass[]) and attacl is not null`,
      [[...TABELAS_DA_BASE]],
    );
    expect(porColuna).toEqual([]);
  });

  /**
   * Cenário "a aplicação não escreve na base" — e não lê. Cada instrução, nas duas tabelas, com
   * contexto de oficina e sem: a recusa é sempre 42501, falta de privilégio NA TABELA. Não é a
   * política (não existe), nem a falta de contexto (com contexto dá o mesmo).
   */
  const INSTRUCOES: readonly (readonly [string, (tabela: string) => string])[] = [
    ['select', (t) => `select * from ${t}`],
    ['contagem', (t) => `select count(*) from ${t}`],
    ['existência', (t) => `select exists (select 1 from ${t})`],
    ['select de uma coluna', (t) => `select nome from ${t} limit 1`],
    ['select de coluna de sistema', (t) => `select ctid from ${t} limit 1`],
    ['select para alterar', (t) => `select 1 from ${t} for update`],
    [
      'insert',
      (t) =>
        t.endsWith('marca_base')
          ? `insert into ${t} (nome, nome_normalizado) values ('Intrusa', 'INTRUSA')`
          : `insert into ${t} (marca_base_id, nome, nome_normalizado)
             values (gen_random_uuid(), 'Intruso', 'INTRUSO')`,
    ],
    ['update', (t) => `update ${t} set nome = nome`],
    ['delete', (t) => `delete from ${t}`],
    ['truncate', (t) => `truncate ${t} cascade`],
    ['trava', (t) => `lock table ${t} in access share mode`],
  ];

  describe.each(TABELAS_DA_BASE)('%s', (tabela) => {
    const NEGADO = new RegExp(`permission denied for table ${tabela.split('.')[1]}`);

    test.each(INSTRUCOES)(
      'a aplicação não faz %s, com contexto de oficina nem sem: falta de privilégio (42501)',
      async (_nome, instrucao) => {
        const antes = await retratoDaBase();
        // Dentro de transação nos dois casos: a trava de tabela só existe dentro de uma.
        const poolSemContexto = banco.comoAplicacao(1);
        try {
          const semContexto = await emTransacaoDesfeita(poolSemContexto, null, (c) =>
            tentar(c, instrucao(tabela)),
          );
          expect(semContexto.codigo).toBe('42501');
          expect(semContexto.mensagem).toMatch(NEGADO);
        } finally {
          await poolSemContexto.end();
        }
        const comContexto = await emTransacaoDesfeita(app, OFICINA_A, (c) =>
          tentar(c, instrucao(tabela)),
        );
        expect(comContexto.codigo).toBe('42501');
        expect(comContexto.mensagem).toMatch(NEGADO);
        expect(await retratoDaBase()).toEqual(antes);
      },
    );

    /**
     * O DEFEITO PLANTADO. Entre a aplicação e a base inteira há uma coisa só, a falta de
     * concessão: basta um `grant select` para o papel da aplicação ler TODAS as linhas, sem
     * contexto de oficina nenhum — não há política para segurar, de propósito. E a varredura do
     * contrato acusa a concessão, que é o que impede o engano de chegar à produção.
     */
    test('é a falta de concessão que segura, e não uma política: com select concedido, a aplicação lê tudo sem contexto — e o contrato acusa', async () => {
      const total = (await admin.query(`select count(*)::int as n from ${tabela}`)).rows[0].n;
      expect(total).toBeGreaterThan(0);
      const visto = await emConexaoNovaDoSuperusuario(async (c) => {
        await c.query(`grant select on ${tabela} to oficina_app`);
        const acusacoes = await concessoesForaDoContrato(c as unknown as Pool);
        await c.query('set local role oficina_app');
        const { rows } = await c.query(`select count(*)::int as n from ${tabela}`);
        return { linhas: rows[0].n, acusacoes };
      });
      expect(visto).toEqual({
        linhas: total,
        acusacoes: [`${tabela}: oficina_app tem SELECT fora do contrato`],
      });
      // Desfeita a transação, a concessão não ficou.
      await expect(app.query(`select count(*) from ${tabela}`)).rejects.toThrow(NEGADO);
      expect(await concessoesForaDoContrato(dono)).toEqual([]);
    });
  });

  test('o worker não lê a base nem executa as funções dela', async () => {
    const worker = banco.comoPapel('oficina_worker', 1);
    try {
      for (const tabela of TABELAS_DA_BASE) {
        await expect(worker.query(`select * from ${tabela}`), tabela).rejects.toMatchObject({
          code: '42501',
        });
      }
      await expect(
        worker.query(`select * from plataforma.sugerir_marca_base('', '{}', 20)`),
      ).rejects.toThrow(/permission denied for function sugerir_marca_base/);
      await expect(
        worker.query(`select * from plataforma.sugerir_modelo_base('SUZUKI', '', '{}', 20)`),
      ).rejects.toThrow(/permission denied for function sugerir_modelo_base/);
    } finally {
      await worker.end();
    }
  });

  test('a aplicação não enxerga estatística de coluna da base nem do catálogo: pg_stats não vira leitura', async () => {
    await admin.query(
      'analyze plataforma.marca_base, plataforma.modelo_base, oficina.marca, oficina.modelo, oficina.motorizacao',
    );
    const consulta = `select count(*)::int as n from pg_stats
                       where (schemaname, tablename) in (('plataforma', 'marca_base'),
                             ('plataforma', 'modelo_base'), ('oficina', 'marca'),
                             ('oficina', 'modelo'), ('oficina', 'motorizacao'))`;
    // A premissa: a estatística existe, e quem ignora a RLS a vê.
    expect((await admin.query(consulta)).rows[0].n).toBeGreaterThan(0);
    const semContexto = banco.comoAplicacao(1);
    try {
      expect((await semContexto.query(consulta)).rows).toEqual([{ n: 0 }]);
    } finally {
      await semContexto.end();
    }
    const comContexto = await emTransacaoDesfeita(app, OFICINA_B, (c) => c.query(consulta));
    expect(comContexto.rows).toEqual([{ n: 0 }]);
  });
});

describe('A base não repete nome, pela forma normalizada (RN-10-005)', () => {
  test('os índices únicos são sobre a forma normalizada, inteiros', async () => {
    const { rows } = await admin.query(
      `select i.indexrelid::regclass::text as indice, i.indpred is not null as parcial,
              (select array_agg(a.attname::text order by k.ord)
                 from unnest(i.indkey::int2[]) with ordinality k(num, ord)
                 join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.num) as colunas
         from pg_index i
        where i.indrelid = any($1::regclass[]) and i.indisunique
        order by 1`,
      [[...TABELAS_DA_BASE]],
    );
    expect(rows).toEqual([
      {
        indice: 'plataforma.marca_base_nome_unico',
        parcial: false,
        colunas: ['nome_normalizado'],
      },
      { indice: 'plataforma.marca_base_pkey', parcial: false, colunas: ['id'] },
      {
        indice: 'plataforma.modelo_base_nome_unico_por_marca',
        parcial: false,
        colunas: ['marca_base_id', 'nome_normalizado'],
      },
      { indice: 'plataforma.modelo_base_pkey', parcial: false, colunas: ['id'] },
    ]);
  });

  test('marca repetida na base é recusada; modelo repetido na mesma marca também; o mesmo modelo em outra marca entra', async () => {
    const respostas = await emTransacaoDesfeita(admin, null, async (c) => {
      const suzuki = `(select id from plataforma.marca_base where nome_normalizado = 'SUZUKI')`;
      const mini = `(select id from plataforma.marca_base where nome_normalizado = 'MINI')`;
      const modeloNa = (marcaDaBase: string) =>
        `insert into plataforma.modelo_base (marca_base_id, nome, nome_normalizado)
         values (${marcaDaBase}, 'JIMNY', 'JIMNY')`;
      return {
        marcaRepetida: await tentar(
          c,
          `insert into plataforma.marca_base (nome, nome_normalizado) values ('SUZUKI', 'SUZUKI')`,
        ),
        modeloRepetido: await tentar(c, modeloNa(suzuki)),
        mesmoModeloEmOutraMarca: await tentar(c, modeloNa(mini)),
      };
    });
    expect(respostas.marcaRepetida).toMatchObject({
      codigo: '23505',
      restricao: 'marca_base_nome_unico',
    });
    expect(respostas.modeloRepetido).toMatchObject({
      codigo: '23505',
      restricao: 'modelo_base_nome_unico_por_marca',
    });
    expect(respostas.mesmoModeloEmOutraMarca).toEqual({ linhas: 1 });
  });
});

/**
 * DOC-10 §4.1: as linhas da base chegam por migração com a forma normalizada já calculada. Se a
 * base trouxer forma calculada de outro jeito, a sugestão da base e o nome digitado deixam de se
 * encontrar, em silêncio — e a adoção criaria na oficina uma segunda linha para o mesmo nome.
 */
describe('A forma normalizada da base é a da aplicação (DOC-10 §4.1)', () => {
  /** As linhas cuja forma gravada não é a que normalizarTexto calcula do nome. */
  async function linhasForaDaForma(c: Pick<PoolClient, 'query'>): Promise<string[]> {
    const { rows } = await c.query<{ tabela: string; nome: string; nome_normalizado: string }>(
      `select 'plataforma.marca_base' as tabela, nome, nome_normalizado from plataforma.marca_base
       union all
       select 'plataforma.modelo_base', nome, nome_normalizado from plataforma.modelo_base
       order by 1, 2`,
    );
    return rows
      .filter((linha) => linha.nome_normalizado !== normalizarTexto(linha.nome))
      .map((linha) => `${linha.tabela}: "${linha.nome}" gravado como "${linha.nome_normalizado}"`);
  }

  test('toda linha da base tem a forma que normalizarTexto calcula do nome dela', async () => {
    // Roda sobre o que as migrações trouxeram (hoje nada, LACUNA-024) mais o que o teste semeou.
    expect((await admin.query('select 1 from plataforma.marca_base')).rowCount).toBeGreaterThan(0);
    expect(await linhasForaDaForma(admin)).toEqual([]);
  });

  test('o detector acusa: linha com a forma calculada de outro jeito aparece, com tabela e nome', async () => {
    const acusadas = await emTransacaoDesfeita(admin, null, async (c) => {
      // Passam pelo piso do banco, e nenhuma é a forma da aplicação: acento retirado, e o
      // separador ・ trocado por nada num lugar e mantido no nome em outro.
      await c.query(
        `insert into plataforma.marca_base (id, nome, nome_normalizado)
         values ('0c000000-0000-4000-8000-0000000000e9', 'Citroën', 'CITROEN')`,
      );
      await c.query(
        `insert into plataforma.modelo_base (marca_base_id, nome, nome_normalizado)
         values ('0c000000-0000-4000-8000-0000000000e9', 'C3 Aircross', 'C3')`,
      );
      return linhasForaDaForma(c);
    });
    expect(acusadas).toEqual([
      'plataforma.marca_base: "Citroën" gravado como "CITROEN"',
      'plataforma.modelo_base: "C3 Aircross" gravado como "C3"',
    ]);
    expect(await linhasForaDaForma(admin)).toEqual([]);
  });
});

describe('As funções de leitura da base: a aplicação lê por elas, e só lê (ADR-0032)', () => {
  const MARCA = 'plataforma.sugerir_marca_base(text, text[], integer)';
  const MODELO = 'plataforma.sugerir_modelo_base(text, text, text[], integer)';

  const sugerirMarca = async (
    termo: string | null,
    excluir: string[] | null,
    limite: number | null,
    por: Pick<Pool, 'query'> = app,
  ): Promise<unknown[]> =>
    (
      await por.query('select * from plataforma.sugerir_marca_base($1, $2, $3)', [
        termo,
        excluir,
        limite,
      ])
    ).rows;
  const sugerirModelo = async (
    marcaNormalizada: string | null,
    termo: string | null,
    excluir: string[] | null,
    limite: number | null,
  ): Promise<unknown[]> =>
    (
      await app.query('select * from plataforma.sugerir_modelo_base($1, $2, $3, $4)', [
        marcaNormalizada,
        termo,
        excluir,
        limite,
      ])
    ).rows;

  test('são as do contrato, e a forma é a de plataforma.localizar_login: SQL, estável, com o privilégio do dono e caminho de busca fixo', async () => {
    expect(USOS_GLOBAIS.slice(1).map((uso) => uso.funcao)).toEqual([MARCA, MODELO]);
    const { rows } = await admin.query(
      `select n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as funcao,
              l.lanname::text as linguagem,
              p.provolatile::text as volatilidade, p.prosecdef as com_privilegio_do_dono,
              p.proconfig as configuracao, pg_get_userbyid(p.proowner) as dono,
              pg_get_function_result(p.oid) as devolve
         from pg_proc p join pg_language l on l.oid = p.prolang
         join pg_namespace n on n.oid = p.pronamespace
        where p.oid = any($1::regprocedure[]) order by 1`,
      [[MARCA, MODELO, 'plataforma.localizar_login(text)']],
    );
    const forma = {
      linguagem: 'sql',
      // 's' é STABLE: função SQL que não é volátil não pode conter instrução que grave.
      volatilidade: 's',
      com_privilegio_do_dono: true,
      configuracao: ['search_path=plataforma, pg_temp'],
      dono: banco.papelDono,
    };
    expect(rows).toEqual([
      {
        funcao: 'plataforma.localizar_login(text)',
        ...forma,
        devolve: 'TABLE(usuario_id uuid, empresa_id uuid)',
      },
      { funcao: MARCA, ...forma, devolve: 'TABLE(nome text, nome_normalizado text)' },
      { funcao: MODELO, ...forma, devolve: 'TABLE(nome text, nome_normalizado text)' },
    ]);
  });

  test('só oficina_app executa: nem PUBLIC, nem o worker', async () => {
    const { rows } = await admin.query(
      `select f as funcao, papel, has_function_privilege(papel, f, 'execute') as executa
         from unnest($1::text[]) f, unnest(array['oficina_app', 'oficina_worker', 'public']) papel
        order by 1, 2`,
      [[MARCA, MODELO]],
    );
    expect(
      rows.filter((linha) => linha.executa).map((linha) => [linha.funcao, linha.papel]),
    ).toEqual([
      [MARCA, 'oficina_app'],
      [MODELO, 'oficina_app'],
    ]);
  });

  test('devolvem só o nome e a forma normalizada: nem o identificador da linha da base sai', async () => {
    const marcas = await app.query(`select * from plataforma.sugerir_marca_base('SUZ', '{}', 20)`);
    expect(marcas.fields.map((campo) => campo.name)).toEqual([...USOS_GLOBAIS[1].devolve]);
    const modelos = await app.query(
      `select * from plataforma.sugerir_modelo_base('SUZUKI', 'JIM', '{}', 20)`,
    );
    expect(modelos.fields.map((campo) => campo.name)).toEqual([...USOS_GLOBAIS[2].devolve]);
    expect(modelos.rows).toEqual([{ nome: 'Jimny', nome_normalizado: 'JIMNY' }]);
  });

  describe('sugerir_marca_base', () => {
    test('casa trecho da forma normalizada', async () => {
      expect(await sugerirMarca('SUZ', [], 20)).toEqual([
        { nome: 'Suzuki', nome_normalizado: 'SUZUKI' },
      ]);
      // No meio do nome, e não só no começo (RN-10-012).
      expect(await sugerirMarca('ZUK', [], 20)).toEqual([
        { nome: 'Suzuki', nome_normalizado: 'SUZUKI' },
      ]);
    });

    test('tira o que estiver em p_excluir: é quem chama que sabe o que a oficina já tem', async () => {
      expect(await sugerirMarca('SUZ', ['SUZUKI'], 20)).toEqual([]);
      expect(await sugerirMarca('MI', ['MINI', 'MITSUOKA'], 20)).toEqual([
        { nome: 'A-Mini', nome_normalizado: 'AMINI' },
      ]);
    });

    test('o casamento exato vem primeiro, mesmo quando a ordem do nome o poria depois', async () => {
      expect('AMINI' < 'MINI').toBe(true);
      expect(await sugerirMarca('MINI', [], 20)).toEqual([
        { nome: 'Mini', nome_normalizado: 'MINI' },
        { nome: 'A-Mini', nome_normalizado: 'AMINI' },
      ]);
    });

    test('o teto é da função: pedir mil devolve 21, e limite negativo, zero ou nulo não devolve nada', async () => {
      // A premissa: há mais de 21 para devolver.
      const { rows } = await admin.query(
        `select count(*)::int as n from plataforma.marca_base where strpos(nome_normalizado, 'TETO') > 0`,
      );
      expect(rows[0].n).toBe(30);
      expect(await sugerirMarca('TETO', [], 1000)).toHaveLength(21);
      expect(await sugerirMarca('TETO', [], 2147483647)).toHaveLength(21);
      expect(await sugerirMarca('TETO', [], 22)).toHaveLength(21);
      expect(await sugerirMarca('TETO', [], 21)).toHaveLength(21);
      expect(await sugerirMarca('TETO', [], 20)).toHaveLength(20);
      expect(await sugerirMarca('TETO', [], 1)).toEqual([
        { nome: 'Teto 01', nome_normalizado: 'TETO01' },
      ]);
      expect(await sugerirMarca('TETO', [], 0)).toEqual([]);
      expect(await sugerirMarca('TETO', [], -1)).toEqual([]);
      // Nulo não vira "sem limite": greatest ignora o nulo, e o limite vale zero.
      expect(await sugerirMarca('TETO', [], null)).toEqual([]);
    });

    test('termo vazio traz as primeiras em ordem binária do nome normalizado, até o teto (RN-10-013)', async () => {
      const { rows } = await admin.query(
        `select nome, nome_normalizado from plataforma.marca_base
          order by nome_normalizado collate "C" limit 21`,
      );
      expect(await sugerirMarca('', [], 1000)).toEqual(rows);
      expect(rows).toHaveLength(21);
    });

    test('termo ou lista de exclusão nulos não casam nada: nulo não alarga a resposta', async () => {
      expect(await sugerirMarca(null, [], 20)).toEqual([]);
      expect(await sugerirMarca('SUZ', null, 20)).toEqual([]);
      expect(await sugerirMarca('SUZ', [null as unknown as string], 20)).toEqual([]);
    });

    test('o termo é texto, e não padrão: % e _ não casam tudo, e aspa não quebra nada', async () => {
      for (const termo of [
        '%',
        '_',
        'S%',
        'S_ZUKI',
        `'`,
        `'; drop table plataforma.marca_base; --`,
      ]) {
        expect(await sugerirMarca(termo, [], 20), termo).toEqual([]);
      }
    });

    test('a função não normaliza: quem chama manda a forma normalizada', async () => {
      expect(await sugerirMarca('suz', [], 20)).toEqual([]);
      expect(await sugerirMarca(normalizarTexto('ｓｕｚ'), [], 20)).toHaveLength(1);
    });
  });

  describe('sugerir_modelo_base', () => {
    test('é sempre dentro da marca, que chega em forma normalizada e casa por igualdade', async () => {
      expect(await sugerirModelo('SUZUKI', '', [], 20)).toEqual([
        { nome: 'Alto Works', nome_normalizado: 'ALTOWORKS' },
        { nome: 'Every', nome_normalizado: 'EVERY' },
        { nome: 'Jimny', nome_normalizado: 'JIMNY' },
        { nome: 'Works', nome_normalizado: 'WORKS' },
      ]);
      expect(await sugerirModelo('MITSUOKA', '', [], 20)).toEqual([
        { nome: 'Every', nome_normalizado: 'EVERY' },
      ]);
      // Trecho da marca, marca que não existe, marca vazia e marca nula: nada.
      for (const marcaPedida of ['SUZ', 'SUZUKIS', 'DAIHATSU', '', null]) {
        expect(await sugerirModelo(marcaPedida, '', [], 20), String(marcaPedida)).toEqual([]);
      }
    });

    test('casa trecho, tira o excluído e põe o casamento exato primeiro', async () => {
      expect('ALTOWORKS' < 'WORKS').toBe(true);
      expect(await sugerirModelo('SUZUKI', 'WORKS', [], 20)).toEqual([
        { nome: 'Works', nome_normalizado: 'WORKS' },
        { nome: 'Alto Works', nome_normalizado: 'ALTOWORKS' },
      ]);
      expect(await sugerirModelo('SUZUKI', 'WORKS', ['WORKS'], 20)).toEqual([
        { nome: 'Alto Works', nome_normalizado: 'ALTOWORKS' },
      ]);
      expect(await sugerirModelo('SUZUKI', 'VER', [], 20)).toEqual([
        { nome: 'Every', nome_normalizado: 'EVERY' },
      ]);
    });

    test('o teto é da função: pedir mil devolve 21, e limite negativo, zero ou nulo não devolve nada', async () => {
      const { rows } = await admin.query(
        `select count(*)::int as n from plataforma.modelo_base where nome_normalizado like 'LINHA%'`,
      );
      expect(rows[0].n).toBe(30);
      expect(await sugerirModelo('FARTURA', 'LINHA', [], 1000)).toHaveLength(21);
      expect(await sugerirModelo('FARTURA', '', [], 1000)).toHaveLength(21);
      expect(await sugerirModelo('FARTURA', 'LINHA', [], 20)).toHaveLength(20);
      expect(await sugerirModelo('FARTURA', 'LINHA', [], 0)).toEqual([]);
      expect(await sugerirModelo('FARTURA', 'LINHA', [], -7)).toEqual([]);
      expect(await sugerirModelo('FARTURA', 'LINHA', [], null)).toEqual([]);
    });

    test('termo ou lista de exclusão nulos não casam nada, e % não é curinga', async () => {
      expect(await sugerirModelo('SUZUKI', null, [], 20)).toEqual([]);
      expect(await sugerirModelo('SUZUKI', '', null, 20)).toEqual([]);
      expect(await sugerirModelo('SUZUKI', '%', [], 20)).toEqual([]);
      expect(await sugerirModelo('%', '', [], 20)).toEqual([]);
    });
  });

  describe('não abrem caminho para escrever, nem para chegar a dado de oficina', () => {
    /**
     * Foco de revisão 4, a metade do banco. A função não tem COMO saber de oficina: o corpo não
     * cita tabela de oficina nem a variável de contexto. "A oficina já tem esse nome" é decidido
     * por quem chama, com a lista da própria oficina.
     */
    test.each([MARCA, MODELO])('o corpo de %s só lê a base', async (funcao) => {
      const { rows } = await admin.query<{ corpo: string }>(
        `select prosrc as corpo from pg_proc where oid = $1::regprocedure`,
        [funcao],
      );
      const corpo = rows[0]!.corpo.toLowerCase();
      expect(corpo).toContain('plataforma.marca_base');
      expect(corpo).not.toMatch(/oficina\s*\./);
      expect(corpo).not.toMatch(/current_setting|set_config|empresa/);
      expect(corpo).not.toMatch(/\b(insert|update|delete|truncate|merge|copy|execute|call|do)\b/);
      // Toda relação que o corpo cita é da base.
      const citadas = [...corpo.matchAll(/\b(?:from|join)\s+([a-z_.]+)/g)].map((m) => m[1]);
      expect(citadas.length).toBeGreaterThan(0);
      expect(citadas.filter((r) => !TABELAS_DA_BASE.includes(r as never))).toEqual([]);
    });

    test('chamar, com qualquer argumento, não muda linha nenhuma da base', async () => {
      const antes = await retratoDaBase();
      for (const termo of ['', 'SUZ', '%', `'); delete from plataforma.marca_base; --`, null]) {
        await sugerirMarca(termo, [], 1000);
        await sugerirModelo('SUZUKI', termo, [], 1000);
        await sugerirModelo(termo, '', [], 1000);
      }
      expect(await retratoDaBase()).toEqual(antes);
    });

    /**
     * O DEFEITO PLANTADO: a mesma função, com uma instrução que grava. O PostgreSQL recusa a
     * execução por ela ser estável — é a volatilidade 's', afirmada acima, que fecha a escrita.
     */
    test('é a função ser estável que fecha a escrita: uma igual que gravasse é recusada ao executar', async () => {
      const resposta = await emTransacaoDesfeita(dono, null, async (c) => {
        await c.query(
          `create function plataforma.sonda_que_grava(p_nome text) returns setof text
           language sql stable security definer set search_path = plataforma, pg_temp as $$
             insert into plataforma.marca_base (nome, nome_normalizado)
             values (p_nome, upper(p_nome)) returning nome
           $$`,
        );
        return tentar(c, `select * from plataforma.sonda_que_grava('Intrusa')`);
      });
      expect(resposta.mensagem).toMatch(/INSERT is not allowed in a non-volatile function/);
    });

    test('a aplicação não troca o corpo da função, não a altera e não cria outra ao lado', async () => {
      for (const instrucao of [
        `create or replace function plataforma.sugerir_marca_base(p_termo text, p_excluir text[], p_limite integer)
           returns table (nome text, nome_normalizado text) language sql as 'select ''x''::text, ''x''::text'`,
        `alter function ${MARCA} volatile`,
        `alter function ${MARCA} security invoker`,
        `alter function ${MARCA} reset search_path`,
        `create function plataforma.atalho() returns bigint language sql security definer
           as 'select count(*) from plataforma.marca_base'`,
        `drop function ${MODELO}`,
      ]) {
        const resposta = await emTransacaoDesfeita(app, OFICINA_A, (c) => tentar(c, instrucao));
        expect(resposta.codigo, instrucao).toBe('42501');
      }
    });

    test('funcionam sem contexto de oficina e não deixam contexto na conexão: a consulta seguinte de dado de oficina continua falhando', async () => {
      const pool = banco.comoAplicacao(1);
      try {
        expect(await sugerirMarca('SUZ', [], 20, pool)).toHaveLength(1);
        await expect(pool.query('select * from oficina.marca')).rejects.toThrow(SEM_CONTEXTO);
      } finally {
        await pool.end();
      }
      // E na conexão que já serviu uma oficina: a função responde, e a leitura continua falhando.
      await unidade.emTransacao(contextoDa(OFICINA_A), (c) =>
        c.query('select 1 from oficina.marca'),
      );
      expect(await sugerirMarca('SUZ', [], 20)).toHaveLength(1);
      await expect(app.query('select * from oficina.marca')).rejects.toThrow(CONTEXTO_VAZIO);
    });

    /**
     * Foco de revisão 4. A oficina A adotou "Mitsuoka" e arquivou. A base continua devolvendo
     * "Mitsuoka" a quem perguntar — à B, à própria A e sem contexto: o que uma oficina fez com a
     * linha dela não chega à função. Tirar da sugestão o que a oficina já tem é de quem chama.
     */
    test('o que a oficina A fez com uma marca adotada não muda o que a base devolve: a mesma resposta para a A, para a B e sem contexto', async () => {
      const { rows } = await admin.query(
        `select empresa_id::text as oficina, arquivado from oficina.marca where nome_normalizado = 'MITSUOKA'`,
      );
      expect(rows).toEqual([{ oficina: OFICINA_A, arquivado: true }]);
      const esperado = [{ nome: 'Mitsuoka', nome_normalizado: 'MITSUOKA' }];
      const naOficina = (empresaId: string) =>
        unidade.emTransacao(contextoDa(empresaId), (c) => sugerirMarca('MITSU', [], 20, c));
      expect(await naOficina(OFICINA_A)).toEqual(esperado);
      expect(await naOficina(OFICINA_B)).toEqual(esperado);
      const semContexto = banco.comoAplicacao(1);
      try {
        expect(await sugerirMarca('MITSU', [], 20, semContexto)).toEqual(esperado);
      } finally {
        await semContexto.end();
      }
    });

    test('nome que só existe no catálogo de uma oficina não sai pela função da base, para ninguém', async () => {
      // "Daihatsu" e "Hijet Jumbo" são acréscimo da oficina A; "Toyota" e "Prius", da B.
      for (const empresaId of [OFICINA_A, OFICINA_B]) {
        const vistas = await unidade.emTransacao(contextoDa(empresaId), async (c) => ({
          marcas: await sugerirMarca('', [], 1000, c),
          daihatsu: await sugerirMarca('DAIHATSU', [], 20, c),
          toyota: await sugerirMarca('TOYOTA', [], 20, c),
          modelos: (
            await c.query(`select * from plataforma.sugerir_modelo_base('DAIHATSU', '', '{}', 20)`)
          ).rows,
        }));
        expect(vistas.daihatsu).toEqual([]);
        expect(vistas.toyota).toEqual([]);
        expect(vistas.modelos).toEqual([]);
        expect(JSON.stringify(vistas.marcas)).not.toMatch(/DAIHATSU|TOYOTA|HONDA/);
      }
    });
  });
});

/**
 * RN-10-011 [INVIOLÁVEL]: o acréscimo de uma oficina nunca é visto por outra — nem como linha,
 * nem como contagem, nem na resposta de erro. A oficina A tem "Daihatsu / Hijet Jumbo / 660
 * turbo"; tudo abaixo é a oficina B, pela aplicação, procurando por eles.
 */
describe('O catálogo de uma oficina não vaza para outra (RN-10-011)', () => {
  const DA_A = [
    { tabela: 'oficina.marca', id: A.daihatsu, forma: 'DAIHATSU' },
    { tabela: 'oficina.modelo', id: A.hijetJumbo, forma: 'HIJETJUMBO' },
    { tabela: 'oficina.motorizacao', id: A.turbo, forma: '660TURBO' },
  ] as const;

  const naB = <T>(trabalho: (c: PoolClient) => Promise<T>): Promise<T> =>
    emTransacaoDesfeita(app, OFICINA_B, trabalho);

  test('a premissa: as linhas da A existem, e quem ignora a RLS as vê', async () => {
    for (const { tabela, id, forma } of DA_A) {
      const { rows } = await admin.query(
        `select empresa_id::text as oficina, nome_normalizado from ${tabela} where id = $1`,
        [id],
      );
      expect(rows, tabela).toEqual([{ oficina: OFICINA_A, nome_normalizado: forma }]);
    }
  });

  test.each(DA_A)(
    '$tabela: a B não acha a linha da A por nenhuma consulta',
    async ({ tabela, id, forma }) => {
      const vistas = await naB(async (c) => {
        const linhas = async (sql: string, valores: unknown[] = []) =>
          (await c.query(sql, valores)).rows;
        return {
          porIdentificador: await linhas(`select 1 from ${tabela} where id = $1`, [id]),
          porNome: await linhas(`select 1 from ${tabela} where nome_normalizado = $1`, [forma]),
          porTrecho: await linhas(
            `select 1 from ${tabela} where strpos(nome_normalizado, $1) > 0`,
            [forma.slice(1, 5)],
          ),
          porOficina: await linhas(`select 1 from ${tabela} where empresa_id = $1`, [OFICINA_A]),
          oficinasNaTabela: await linhas(
            `select distinct empresa_id::text as oficina from ${tabela}`,
          ),
          porSubconsulta: await linhas(
            `select exists (select 1 from ${tabela} where id = $1) as existe`,
            [id],
          ),
        };
      });
      expect(vistas).toEqual({
        porIdentificador: [],
        porNome: [],
        porTrecho: [],
        porOficina: [],
        oficinasNaTabela: [{ oficina: OFICINA_B }],
        porSubconsulta: [{ existe: false }],
      });
    },
  );

  test.each(DA_A)('$tabela: a contagem da B é só a da B', async ({ tabela }) => {
    const doAdmin = async (empresaId: string): Promise<number> =>
      (
        await admin.query(`select count(*)::int as n from ${tabela} where empresa_id = $1`, [
          empresaId,
        ])
      ).rows[0].n;
    expect(await doAdmin(OFICINA_A)).toBeGreaterThan(0);
    const contagens = await naB(async (c) => ({
      total: (await c.query(`select count(*)::int as n from ${tabela}`)).rows[0].n,
      daA: (
        await c.query(`select count(*)::int as n from ${tabela} where empresa_id = $1`, [OFICINA_A])
      ).rows[0].n,
      maiorId: (await c.query(`select count(distinct id)::int as n from ${tabela}`)).rows[0].n,
    }));
    const daB = await doAdmin(OFICINA_B);
    expect(contagens).toEqual({ total: daB, daA: 0, maiorId: daB });
  });

  test('a junção das três tabelas, na B, só traz o que é da B', async () => {
    const linhas = await naB(async (c) => {
      const { rows } = await c.query(
        `select ma.nome as marca, mo.nome as modelo, mt.nome as motorizacao
           from oficina.marca ma
           left join oficina.modelo mo on mo.marca_id = ma.id
           left join oficina.motorizacao mt on mt.modelo_id = mo.id
          order by 1, 2, 3`,
      );
      return rows;
    });
    expect(linhas).toEqual([{ marca: 'Toyota', modelo: 'Prius', motorizacao: '1.8 híbrido' }]);
  });

  /**
   * Cenário "as duas oficinas podem ter o mesmo nome sem se enxergarem": a B grava exatamente os
   * nomes que a A já tem, e o banco não diz que existiam. A unicidade é dentro da oficina.
   */
  test('a B grava os mesmos nomes da A, e nada na resposta diz que o nome já existia', async () => {
    const respostas = await naB(async (c) => {
      const marcaNova = randomUUID();
      const modeloNovo = randomUUID();
      return [
        await tentarSemDesfazer(c, marca(marcaNova, OFICINA_B, 'Daihatsu')),
        await tentarSemDesfazer(c, modelo(modeloNovo, OFICINA_B, marcaNova, 'Hijet Jumbo')),
        await tentarSemDesfazer(c, motorizacao(randomUUID(), OFICINA_B, modeloNovo, '660 turbo')),
      ];
    });
    expect(respostas).toEqual([{ linhas: 1 }, { linhas: 1 }, { linhas: 1 }]);
  });

  async function tentarSemDesfazer(c: PoolClient, [sql, valores]: Gravacao): Promise<Resposta> {
    try {
      return { linhas: (await c.query(sql, valores)).rowCount ?? 0 };
    } catch (erro) {
      const e = erro as { code?: string; constraint?: string; message: string };
      return { codigo: e.code, restricao: e.constraint, mensagem: e.message };
    }
  }

  /**
   * O erro como canal. Se gravar em nome da oficina A respondesse uma coisa quando o nome existe
   * lá e outra quando não existe, a B descobriria o catálogo da A nome a nome. A política recusa
   * a linha ANTES de o índice único ser consultado: a resposta é a mesma nos dois casos, com e sem
   * `on conflict do nothing` — que é a forma que a adoção vai usar.
   */
  test.each([
    '',
    ' on conflict do nothing',
    ' on conflict (empresa_id, nome_normalizado) do nothing',
  ])(
    'gravar marca em nome da A responde o mesmo, exista o nome lá ou não: o erro não é sonda (insert%s)',
    async (aoConflitar) => {
      const gravarNaA = (nome: string) =>
        naB((c) =>
          tentar(
            c,
            `insert into oficina.marca (empresa_id, nome, nome_normalizado) values ($1, $2, $3)${aoConflitar}`,
            [OFICINA_A, nome, normalizarTexto(nome)],
          ),
        );
      const existente = await gravarNaA('Daihatsu');
      const inexistente = await gravarNaA('Marca que a A não tem');
      expect(existente).toEqual({
        codigo: '42501',
        restricao: undefined,
        mensagem: 'new row violates row-level security policy for table "marca"',
      });
      expect(inexistente).toEqual(existente);
    },
  );

  test('ligar modelo a marca da A responde o mesmo que ligar a marca que não existe: a chave não é sonda', async () => {
    const ligarA = (marcaId: string) =>
      naB((c) => tentar(c, ...modelo(randomUUID(), OFICINA_B, marcaId, 'Sonda')));
    const daA = await ligarA(A.daihatsu);
    const inexistente = await ligarA(randomUUID());
    expect(daA).toMatchObject({ codigo: '23503', restricao: 'modelo_marca_da_mesma_oficina' });
    expect(inexistente).toMatchObject({
      codigo: '23503',
      restricao: 'modelo_marca_da_mesma_oficina',
    });
    // A mensagem não leva dado nenhum, e é igual nos dois casos.
    expect(daA.mensagem).toBe(inexistente.mensagem);
  });

  test.each(DA_A)(
    '$tabela: alterar a linha da A, pela B, não alcança nada — igual a um identificador que não existe',
    async ({ tabela, id }) => {
      const alcancadas = await naB(async (c) => ({
        daA: (await c.query(`update ${tabela} set arquivado = true where id = $1`, [id])).rowCount,
        inexistente: (
          await c.query(`update ${tabela} set arquivado = true where id = $1`, [randomUUID()])
        ).rowCount,
        // `returning` não devolve o que a política esconde.
        devolvidas: (
          await c.query(`update ${tabela} set nome = nome returning empresa_id::text as oficina`)
        ).rows,
      }));
      expect(alcancadas.daA).toBe(0);
      expect(alcancadas.inexistente).toBe(0);
      expect(new Set(alcancadas.devolvidas.map((linha) => linha.oficina))).toEqual(
        new Set([OFICINA_B]),
      );
      const { rows } = await admin.query(`select arquivado from ${tabela} where id = $1`, [id]);
      expect(rows).toEqual([{ arquivado: false }]);
    },
  );
});

/**
 * Cenário "consulta sem contexto de oficina falha" — e por que ela falha.
 *
 * A garantia depende de DUAS coisas ao mesmo tempo (docs/05-arquitetura/seguranca-e-multiempresa.md):
 * o current_setting de um argumento só segura a conexão nova, em que a variável não existe; o
 * cast para uuid segura a conexão reaproveitada, em que ela volta como texto vazio. Tirar qualquer
 * uma das duas cala a consulta em algum estado — zero linhas, sem erro, que é a tela vazia de que
 * ninguém desconfia.
 *
 * O teste de isolamento afirma a falha nas três tabelas, nos dois estados. Aqui ficam os DEFEITOS
 * PLANTADOS, tabela a tabela: cada afrouxamento conhecido posto no lugar da política estrita, numa
 * transação desfeita, com a consulta feita pelo papel da aplicação.
 */
describe('Sem contexto de oficina a consulta falha, e são duas coisas juntas que seguram isso (RN-10-001)', () => {
  const ERRO_NA_NOVA = 'erro: a variável não existe';
  const ERRO_NO_CAST = 'erro: "" não é uuid';
  const SILENCIO = '0 linhas, sem erro';

  const POLITICAS: readonly (readonly [string, string, string, string])[] = [
    [
      'a estrita, que é a da migração',
      `empresa_id = current_setting('app.empresa_id')::uuid`,
      ERRO_NA_NOVA,
      ERRO_NO_CAST,
    ],
    [
      'sem o cast: comparação como texto',
      `empresa_id::text = current_setting('app.empresa_id')`,
      ERRO_NA_NOVA,
      SILENCIO,
    ],
    [
      'com missing_ok',
      `empresa_id = current_setting('app.empresa_id', true)::uuid`,
      SILENCIO,
      ERRO_NO_CAST,
    ],
    [
      'a do chassi de origem: nullif com missing_ok',
      `empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid`,
      SILENCIO,
      SILENCIO,
    ],
  ];

  /** Lê a tabela pelo papel da aplicação, com a política dada, num dos dois estados de conexão. */
  async function lerCom(
    tabela: string,
    politica: string,
    estado: 'nova' | 'reaproveitada',
  ): Promise<string[]> {
    return emConexaoNovaDoSuperusuario(async (c) => {
      await c.query(
        `alter policy isolamento_por_empresa on ${tabela} using (${politica}) with check (${politica})`,
      );
      await c.query('set local role oficina_app');
      if (estado === 'reaproveitada') {
        // O que fica numa conexão do pool depois de servir uma oficina: a variável, vazia.
        await c.query(`select set_config('app.empresa_id', '', true)`);
      }
      const respostas: string[] = [];
      for (const consulta of [
        `select * from ${tabela}`,
        `select count(*) from ${tabela} having count(*) > 0`,
        `select 1 from ${tabela} where id = gen_random_uuid()`,
        `update ${tabela} set nome = nome`,
      ]) {
        const resposta = await tentar(c, consulta);
        if (resposta.mensagem === undefined) {
          respostas.push(resposta.linhas === 0 ? SILENCIO : `${resposta.linhas} linhas`);
        } else if (SEM_CONTEXTO.test(resposta.mensagem)) {
          respostas.push(ERRO_NA_NOVA);
        } else if (CONTEXTO_VAZIO.test(resposta.mensagem)) {
          respostas.push(ERRO_NO_CAST);
        } else {
          respostas.push(resposta.mensagem);
        }
      }
      return respostas;
    });
  }

  describe.each(TABELAS_DA_OFICINA)('%s', (tabela) => {
    test('a premissa: a política do banco é a estrita, e a tabela tem linha para devolver', async () => {
      const { rows } = await admin.query(
        `select qual, with_check from pg_policies where schemaname || '.' || tablename = $1`,
        [tabela],
      );
      const estrita = `(empresa_id = (current_setting('app.empresa_id'::text))::uuid)`;
      expect(rows).toEqual([{ qual: estrita, with_check: estrita }]);
      expect((await admin.query(`select 1 from ${tabela}`)).rowCount).toBeGreaterThan(0);
    });

    test.each(POLITICAS)('%s', async (_caso, politica, naNova, naReaproveitada) => {
      expect(await lerCom(tabela, politica, 'nova')).toEqual(Array(4).fill(naNova));
      expect(await lerCom(tabela, politica, 'reaproveitada')).toEqual(
        Array(4).fill(naReaproveitada),
      );
    });

    test('as políticas plantadas não ficaram: a do banco continua a estrita, e a aplicação continua falhando sem contexto', async () => {
      const pool = banco.comoAplicacao(1);
      try {
        await expect(pool.query(`select * from ${tabela}`)).rejects.toThrow(SEM_CONTEXTO);
      } finally {
        await pool.end();
      }
    });
  });
});

/**
 * RN-10-004 [INVIOLÁVEL]. A conferência de chave estrangeira roda como o dono da tabela e não
 * passa pela RLS, nem com FORCE: é a oficina na chave que impede a ligação entre duas oficinas.
 */
describe('Modelo e motorização só se ligam a linha da mesma oficina: chave estrangeira composta (RN-10-004)', () => {
  const NIVEIS = [
    {
      tabela: 'oficina.modelo',
      chave: 'modelo_marca_da_mesma_oficina',
      coluna: 'marca_id',
      mae: 'oficina.marca',
      proprio: A.fit,
      maeDaA: A.honda,
      outraMaeDaA: A.daihatsu,
      maeDaB: B.toyota,
      gravar: (maeId: string): Gravacao => modelo(randomUUID(), OFICINA_A, maeId, 'Cruzado'),
    },
    {
      tabela: 'oficina.motorizacao',
      chave: 'motorizacao_modelo_da_mesma_oficina',
      coluna: 'modelo_id',
      mae: 'oficina.modelo',
      proprio: A.turbo,
      maeDaA: A.hijetJumbo,
      outraMaeDaA: A.fit,
      maeDaB: B.prius,
      gravar: (maeId: string): Gravacao => motorizacao(randomUUID(), OFICINA_A, maeId, 'Cruzada'),
    },
  ] as const;

  test('as chaves de cada tabela são só a da oficina e a composta — nenhuma em coluna só', async () => {
    const { rows } = await admin.query(
      `select conrelid::regclass::text as tabela, conname::text as nome,
              confrelid::regclass::text as alvo,
              confdeltype::text as ao_apagar, confupdtype::text as ao_alterar,
              condeferrable as adiavel, convalidated as validada,
              (select array_agg(a.attname::text order by k.ord)
                 from unnest(conkey) with ordinality k(num, ord)
                 join pg_attribute a on a.attrelid = conrelid and a.attnum = k.num) as colunas,
              (select array_agg(a.attname::text order by k.ord)
                 from unnest(confkey) with ordinality k(num, ord)
                 join pg_attribute a on a.attrelid = confrelid and a.attnum = k.num) as colunas_do_alvo
         from pg_constraint
        where conrelid = any($1::regclass[]) and contype = 'f'
        order by 1, 2`,
      [[...TABELAS_DA_OFICINA]],
    );
    // 'a' é NO ACTION: mexer na mãe não propaga para a filha, e a conferência não é adiada.
    const fixo = { ao_apagar: 'a', ao_alterar: 'a', adiavel: false, validada: true };
    const daOficina = (tabela: string) => ({
      tabela: `oficina.${tabela}`,
      nome: `${tabela}_empresa_id_fkey`,
      alvo: 'plataforma.empresa',
      ...fixo,
      colunas: ['empresa_id'],
      colunas_do_alvo: ['id'],
    });
    expect(rows).toEqual([
      daOficina('marca'),
      daOficina('modelo'),
      {
        tabela: 'oficina.modelo',
        nome: 'modelo_marca_da_mesma_oficina',
        alvo: 'oficina.marca',
        ...fixo,
        colunas: ['empresa_id', 'marca_id'],
        colunas_do_alvo: ['empresa_id', 'id'],
      },
      daOficina('motorizacao'),
      {
        tabela: 'oficina.motorizacao',
        nome: 'motorizacao_modelo_da_mesma_oficina',
        alvo: 'oficina.modelo',
        ...fixo,
        colunas: ['empresa_id', 'modelo_id'],
        colunas_do_alvo: ['empresa_id', 'id'],
      },
    ]);
  });

  describe.each(NIVEIS)('$tabela', (nivel) => {
    const CHAVE = new RegExp(`violates foreign key constraint "${nivel.chave}"`);
    const total = async (): Promise<number> =>
      (await admin.query(`select count(*)::int as n from ${nivel.tabela}`)).rows[0].n;

    test('a oficina A não grava linha ligada à da B', async () => {
      const antes = await total();
      const [sql, valores] = nivel.gravar(nivel.maeDaB);
      await expect(
        unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
      ).rejects.toThrow(CHAVE);
      expect(await total()).toBe(antes);
    });

    test('o controle: ligada à linha da própria oficina, a mesma gravação entra', async () => {
      const [sql, valores] = nivel.gravar(nivel.maeDaA);
      const gravadas = await emTransacaoDesfeita(
        app,
        OFICINA_A,
        async (c) => (await c.query(sql, valores)).rowCount,
      );
      expect(gravadas).toBe(1);
    });

    test('trocar a ligação aceita linha da mesma oficina e recusa a da outra', async () => {
      const trocar = (maeId: string) =>
        emTransacaoDesfeita(app, OFICINA_A, (c) =>
          tentar(c, `update ${nivel.tabela} set ${nivel.coluna} = $1 where id = $2`, [
            maeId,
            nivel.proprio,
          ]),
        );
      expect(await trocar(nivel.outraMaeDaA)).toEqual({ linhas: 1 });
      expect(await trocar(nivel.maeDaB)).toMatchObject({ codigo: '23503', restricao: nivel.chave });
    });

    test('é a chave, e não a política, que recusa: o superusuário, que ignora a RLS, também não liga', async () => {
      const [sql, valores] = nivel.gravar(nivel.maeDaB);
      await expect(admin.query(sql, valores)).rejects.toThrow(CHAVE);
      await expect(
        admin.query(`update ${nivel.tabela} set ${nivel.coluna} = $1 where id = $2`, [
          nivel.maeDaB,
          nivel.proprio,
        ]),
      ).rejects.toThrow(CHAVE);
    });

    test('linha sem mãe, ou de mãe que não existe, é recusada', async () => {
      const [sql, valores] = nivel.gravar(randomUUID());
      await expect(
        unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
      ).rejects.toThrow(CHAVE);
      valores[2] = null;
      await expect(
        unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
      ).rejects.toThrow(new RegExp(`null value in column "${nivel.coluna}"`));
    });

    /**
     * O DEFEITO PLANTADO. O dono troca a chave composta pela simples numa transação desfeita e
     * grava com o contexto da oficina A, debaixo do FORCE: a política aceita a linha (é da A) e
     * a conferência da chave acha a mãe da B, porque não passa pela RLS.
     */
    test('é a chave composta que segura: com chave só na coluna de vínculo, a ligação cruzada entra, debaixo da política', async () => {
      const cruzado = await emTransacaoDesfeita(dono, OFICINA_A, async (c) => {
        await c.query(
          `alter table ${nivel.tabela}
             drop constraint ${nivel.chave},
             add constraint so_a_coluna foreign key (${nivel.coluna}) references ${nivel.mae} (id)`,
        );
        const [sql, valores] = nivel.gravar(nivel.maeDaB);
        await c.query(sql, valores);
        const { rows } = await c.query(
          `select empresa_id::text as oficina, ${nivel.coluna}::text as mae
             from ${nivel.tabela} where id = $1`,
          [valores[0]],
        );
        return rows;
      });
      expect(cruzado).toEqual([{ oficina: OFICINA_A, mae: nivel.maeDaB }]);
      // Desfeita a transação, a chave composta continua lá e a linha cruzada não ficou.
      const { rows } = await admin.query(
        `select count(*)::int as cruzadas
           from ${nivel.tabela} f join ${nivel.mae} m on m.id = f.${nivel.coluna}
          where m.empresa_id <> f.empresa_id`,
      );
      expect(rows).toEqual([{ cruzadas: 0 }]);
    });
  });
});

/**
 * RN-10-005 [INVIOLÁVEL], os três níveis, um a um.
 *
 * Duas gravações simultâneas do mesmo nome passam juntas pela conferência em aplicação: nenhuma
 * enxerga a linha da outra antes do commit (medido na CAD-1B). Só o índice único segura, e só se
 * for sobre a forma normalizada — as duas grafias de cada nível são textos diferentes e o mesmo
 * nome.
 */
describe('Nome único pela forma normalizada, por oficina, garantido pelo índice (RN-10-005)', () => {
  interface Nivel {
    readonly tabela: (typeof TABELAS_DA_OFICINA)[number];
    readonly indice: string;
    /** As colunas do índice único do nome, e as dos outros índices únicos da tabela. */
    readonly colunas: readonly string[];
    readonly outrosIndices: readonly (readonly [string, readonly string[]])[];
    readonly normalizar: (texto: string) => string;
    /** Duas grafias do mesmo nome novo, para a corrida que confirma; e outras duas, para o controle. */
    readonly grafias: readonly [string, string];
    readonly grafiasDoControle: readonly [string, string];
    /** Grava o nome na oficina dada, debaixo da mãe semeada dela (ou da mãe dada). */
    readonly gravar: (empresaId: string, nome: string, maeId?: string) => Gravacao;
    /** A condição que acha, na oficina, as linhas com a forma dada debaixo da mesma mãe. */
    readonly filtroDaMae: string;
    readonly maeDe: Readonly<Record<string, string | null>>;
    /** Uma linha semeada da oficina A, e uma grafia diferente do nome dela. */
    readonly semeada: string;
    readonly outraGrafiaDaSemeada: string;
    /** Outra mãe da MESMA oficina A: o mesmo nome debaixo dela não colide. */
    readonly outraMaeDaA: string | null;
    readonly colunaCrua: string;
  }

  const NIVEIS: readonly Nivel[] = [
    {
      tabela: 'oficina.marca',
      indice: 'marca_nome_unico_por_oficina',
      colunas: ['empresa_id', 'nome_normalizado'],
      outrosIndices: [
        ['marca_empresa_id_id_key', ['empresa_id', 'id']],
        ['marca_pkey', ['id']],
      ],
      normalizar: normalizarTexto,
      grafias: ['Subaru', 'ＳＵＢＡＲＵ'],
      grafiasDoControle: ['Mazda', 'ｍａｚｄａ'],
      gravar: (empresaId, nome) => marca(randomUUID(), empresaId, nome),
      filtroDaMae: 'true',
      maeDe: { [OFICINA_A]: null, [OFICINA_B]: null },
      semeada: A.daihatsu,
      outraGrafiaDaSemeada: 'ＤＡＩＨＡＴＳＵ',
      outraMaeDaA: null,
      colunaCrua: '(empresa_id, nome)',
    },
    {
      tabela: 'oficina.modelo',
      indice: 'modelo_nome_unico_por_marca',
      colunas: ['empresa_id', 'marca_id', 'nome_normalizado'],
      outrosIndices: [
        ['modelo_empresa_id_id_key', ['empresa_id', 'id']],
        ['modelo_pkey', ['id']],
      ],
      normalizar: normalizarTexto,
      grafias: ['Corolla', 'COROLLA'],
      grafiasDoControle: ['N-ONE', 'n one'],
      gravar: (empresaId, nome, maeId) =>
        modelo(
          randomUUID(),
          empresaId,
          maeId ?? (empresaId === OFICINA_A ? A.honda : B.toyota),
          nome,
        ),
      filtroDaMae: `marca_id = '${A.honda}'`,
      maeDe: { [OFICINA_A]: A.honda, [OFICINA_B]: B.toyota },
      semeada: A.fit,
      outraGrafiaDaSemeada: 'ＦＩＴ',
      outraMaeDaA: A.daihatsu,
      colunaCrua: '(empresa_id, marca_id, nome)',
    },
    {
      tabela: 'oficina.motorizacao',
      indice: 'motorizacao_nome_unico_por_modelo',
      colunas: ['empresa_id', 'modelo_id', 'nome_normalizado'],
      outrosIndices: [
        ['motorizacao_empresa_id_id_key', ['empresa_id', 'id']],
        ['motorizacao_empresa_id_modelo_id_id_key', ['empresa_id', 'modelo_id', 'id']],
        ['motorizacao_pkey', ['id']],
      ],
      normalizar: normalizarMotorizacao,
      grafias: ['1.5', '1,5'],
      grafiasDoControle: ['2,0 diesel', '2.0 DIESEL'],
      gravar: (empresaId, nome, maeId) =>
        motorizacao(
          randomUUID(),
          empresaId,
          maeId ?? (empresaId === OFICINA_A ? A.hijetJumbo : B.prius),
          nome,
        ),
      filtroDaMae: `modelo_id = '${A.hijetJumbo}'`,
      maeDe: { [OFICINA_A]: A.hijetJumbo, [OFICINA_B]: B.prius },
      semeada: A.turbo,
      outraGrafiaDaSemeada: '６６０　ＴＵＲＢＯ',
      outraMaeDaA: A.fit,
      colunaCrua: '(empresa_id, modelo_id, nome)',
    },
  ];

  /** Espera a sessão ficar parada numa trava. Observa o evento no servidor; não conta tempo. */
  async function esperarNaTrava(pid: number, tentativa: Promise<unknown>): Promise<void> {
    let terminou = false;
    void tentativa.then(() => (terminou = true));
    const limite = Date.now() + 20_000;
    for (;;) {
      const { rows } = await admin.query(
        `select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'`,
        [pid],
      );
      if (rows.length === 1) return;
      await new Promise((resolver) => setImmediate(resolver));
      if (terminou) {
        throw new Error(
          'A segunda gravação terminou sem esperar a primeira: nada segurou o nome repetido',
        );
      }
      if (Date.now() > limite) throw new Error('A segunda gravação não chegou à trava');
    }
  }

  /**
   * Duas transações da oficina A, abertas ao mesmo tempo em conexões diferentes, como oficina_app.
   * As duas fazem a conferência em aplicação e não acham nada; a primeira grava e NÃO confirma; a
   * segunda grava a outra grafia e fica parada no índice; `desfecho` decide a primeira.
   */
  async function corrida(
    nivel: Nivel,
    [primeiroNome, segundoNome]: readonly [string, string],
    desfecho: 'commit' | 'rollback',
  ): Promise<unknown> {
    const pool = banco.comoAplicacao(2);
    const primeira = await pool.connect();
    const segunda = await pool.connect();
    try {
      for (const conexao of [primeira, segunda]) {
        await conexao.query('begin');
        await conexao.query(`select set_config('app.empresa_id', $1, true)`, [OFICINA_A]);
      }
      for (const [conexao, nome] of [
        [primeira, primeiroNome],
        [segunda, segundoNome],
      ] as const) {
        const jaExiste = await conexao.query(
          `select 1 from ${nivel.tabela} where nome_normalizado = $1 and ${nivel.filtroDaMae}`,
          [nivel.normalizar(nome)],
        );
        expect(jaExiste.rowCount).toBe(0);
      }
      await primeira.query(...nivel.gravar(OFICINA_A, primeiroNome));

      const { rows } = await segunda.query<{ pid: number }>('select pg_backend_pid() as pid');
      const tentativa = segunda.query(...nivel.gravar(OFICINA_A, segundoNome)).then(
        () => 'gravou',
        (erro: unknown) => erro,
      );
      await esperarNaTrava(rows[0]!.pid, tentativa);
      await primeira.query(desfecho);
      const resultado = await tentativa;
      await segunda.query(resultado === 'gravou' ? 'commit' : 'rollback');
      return resultado;
    } finally {
      for (const conexao of [primeira, segunda]) {
        await conexao.query('rollback').catch(() => undefined);
        conexao.release();
      }
      await pool.end();
    }
  }

  const gravados = async (nivel: Nivel, nome: string): Promise<string[]> => {
    const { rows } = await admin.query<{ nome: string }>(
      `select nome from ${nivel.tabela}
        where empresa_id = $1 and nome_normalizado = $2 and ${nivel.filtroDaMae} order by 1`,
      [OFICINA_A, nivel.normalizar(nome)],
    );
    return rows.map((linha) => linha.nome);
  };

  describe.each(NIVEIS)('$tabela', (nivel) => {
    const RECUSA = { codigo: '23505', restricao: nivel.indice };

    test('o índice único é sobre a oficina, a mãe e a forma normalizada, inteiro, e nenhum outro índice único toca o nome', async () => {
      const { rows } = await admin.query(
        `select i.indexrelid::regclass::text as indice, i.indpred is not null as parcial,
                i.indexprs is not null as sobre_expressao,
                (select array_agg(a.attname::text order by k.ord)
                   from unnest(i.indkey::int2[]) with ordinality k(num, ord)
                   join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.num) as colunas
           from pg_index i
          where i.indrelid = $1::regclass and i.indisunique
          order by 1`,
        [nivel.tabela],
      );
      const esperados = [...nivel.outrosIndices, [nivel.indice, nivel.colunas] as const]
        .map(([indice, colunas]) => ({
          indice: `oficina.${indice}`,
          parcial: false,
          sobre_expressao: false,
          colunas: [...colunas],
        }))
        .sort((x, y) => (x.indice < y.indice ? -1 : 1));
      expect(rows).toEqual(esperados);
    });

    test('duas gravações simultâneas do mesmo nome, escrito de dois jeitos: uma grava, a outra é recusada pelo índice', async () => {
      const [umaGrafia, outraGrafia] = nivel.grafias;
      // A premissa: textos diferentes, o mesmo nome. Índice sobre a coluna crua deixaria os dois.
      expect(umaGrafia).not.toBe(outraGrafia);
      expect(nivel.normalizar(umaGrafia)).toBe(nivel.normalizar(outraGrafia));

      const resultado = await corrida(nivel, nivel.grafias, 'commit');

      expect(resultado).toBeInstanceOf(Error);
      expect((resultado as Error).message).toBe(
        `duplicate key value violates unique constraint "${nivel.indice}"`,
      );
      expect(resultado).toMatchObject({ code: '23505', constraint: nivel.indice });
      expect(await gravados(nivel, umaGrafia)).toEqual([umaGrafia]);
    });

    test('o controle: se a primeira gravação desiste, a segunda grava — o índice não recusa à toa', async () => {
      const [umaGrafia, outraGrafia] = nivel.grafiasDoControle;
      expect(umaGrafia).not.toBe(outraGrafia);
      expect(nivel.normalizar(umaGrafia)).toBe(nivel.normalizar(outraGrafia));
      expect(await corrida(nivel, nivel.grafiasDoControle, 'rollback')).toBe('gravou');
      expect(await gravados(nivel, umaGrafia)).toEqual([outraGrafia]);
    });

    test('em sequência também: outra grafia de um nome que já existe é recusada', async () => {
      const resposta = await emTransacaoDesfeita(app, OFICINA_A, (c) =>
        tentar(c, ...nivel.gravar(OFICINA_A, nivel.outraGrafiaDaSemeada)),
      );
      expect(resposta).toMatchObject(RECUSA);
    });

    test('o mesmo nome em outra oficina entra: a unicidade é dentro da oficina', async () => {
      // A oficina A já tem a grafia confirmada pela corrida acima.
      expect(await gravados(nivel, nivel.grafias[0])).toHaveLength(1);
      const resposta = await emTransacaoDesfeita(app, OFICINA_B, (c) =>
        tentar(c, ...nivel.gravar(OFICINA_B, nivel.grafias[0])),
      );
      expect(resposta).toEqual({ linhas: 1 });
    });

    test('o nome de linha arquivada continua ocupado', async () => {
      const resposta = await emTransacaoDesfeita(app, OFICINA_A, async (c) => {
        const arquivadas = await c.query(
          `update ${nivel.tabela} set arquivado = true where id = $1`,
          [nivel.semeada],
        );
        expect(arquivadas.rowCount).toBe(1);
        return tentar(c, ...nivel.gravar(OFICINA_A, nivel.outraGrafiaDaSemeada));
      });
      expect(resposta).toMatchObject(RECUSA);
    });

    test('renomear para um nome que já existe no mesmo nível é recusado pelo mesmo índice (RN-10-018)', async () => {
      const resposta = await emTransacaoDesfeita(app, OFICINA_A, async (c) => {
        const { rows } = await c.query<{ id: string }>(
          `select id from ${nivel.tabela} where nome_normalizado = $1 and ${nivel.filtroDaMae}`,
          [nivel.normalizar(nivel.grafias[0])],
        );
        const { rows: alvo } = await c.query<{ nome: string; nome_normalizado: string }>(
          `select nome, nome_normalizado from ${nivel.tabela} where id = $1`,
          [nivel.semeada],
        );
        // Só vale como prova se as duas linhas estão debaixo da mesma mãe.
        return tentar(
          c,
          `update ${nivel.tabela} set nome = $1, nome_normalizado = $2 where id = $3`,
          [alvo[0]!.nome, alvo[0]!.nome_normalizado, rows[0]!.id],
        );
      });
      // Na marca e na motorização as duas linhas têm a mesma mãe; no modelo, "Fit" e "Corolla"
      // são os dois da Honda da oficina A.
      expect(resposta).toMatchObject(RECUSA);
    });

    /**
     * O DEFEITO PLANTADO. O dono troca o índice por um igual sobre o nome CRU, numa transação
     * desfeita, e grava a segunda grafia debaixo do FORCE: entra, ao lado da primeira.
     */
    test('é a forma normalizada no índice que segura: com o índice sobre o nome cru, a outra grafia entra', async () => {
      const comIndiceCru = await emTransacaoDesfeita(dono, OFICINA_A, async (c) => {
        await c.query(`drop index oficina.${nivel.indice}`);
        await c.query(`create unique index cru on ${nivel.tabela} ${nivel.colunaCrua}`);
        await c.query(...nivel.gravar(OFICINA_A, nivel.outraGrafiaDaSemeada));
        const { rows } = await c.query<{ nome: string }>(
          `select nome from ${nivel.tabela}
            where nome_normalizado = $1 and ${nivel.filtroDaMae} order by nome collate "C"`,
          [nivel.normalizar(nivel.outraGrafiaDaSemeada)],
        );
        return rows.map((linha) => linha.nome);
      });
      expect(comIndiceCru).toHaveLength(2);
      expect(comIndiceCru).toContain(nivel.outraGrafiaDaSemeada);
      // Desfeita a transação, o índice de verdade continua lá e não há duplicado.
      const { rows } = await admin.query(
        `select count(*)::int as repetidos from (
           select 1 from ${nivel.tabela}
            group by ${nivel.colunas.join(', ')} having count(*) > 1) r`,
      );
      expect(rows).toEqual([{ repetidos: 0 }]);
    });

    /** O outro defeito: o índice parcial, só dos ativos, devolveria o nome de quem foi arquivado. */
    test('é o índice ser inteiro que segura o arquivado: com índice parcial, o nome arquivado é gravado de novo', async () => {
      const resposta = await emTransacaoDesfeita(dono, OFICINA_A, async (c) => {
        await c.query(`drop index oficina.${nivel.indice}`);
        await c.query(
          `create unique index parcial on ${nivel.tabela} (${nivel.colunas.join(', ')})
            where not arquivado`,
        );
        await c.query(`update ${nivel.tabela} set arquivado = true where id = $1`, [nivel.semeada]);
        return tentar(c, ...nivel.gravar(OFICINA_A, nivel.outraGrafiaDaSemeada));
      });
      expect(resposta).toEqual({ linhas: 1 });
    });
  });

  test('"Fit" em duas marcas da mesma oficina entra: o modelo é único dentro da marca', async () => {
    const resposta = await emTransacaoDesfeita(app, OFICINA_A, (c) =>
      tentar(c, ...modelo(randomUUID(), OFICINA_A, A.daihatsu, 'Fit')),
    );
    expect(resposta).toEqual({ linhas: 1 });
    // E na mesma marca, não.
    const naMesma = await emTransacaoDesfeita(app, OFICINA_A, (c) =>
      tentar(c, ...modelo(randomUUID(), OFICINA_A, A.honda, 'ｆｉｔ')),
    );
    expect(naMesma).toMatchObject({ codigo: '23505', restricao: 'modelo_nome_unico_por_marca' });
  });

  test('"660 turbo" em dois modelos da mesma oficina entra: a motorização é única dentro do modelo', async () => {
    const resposta = await emTransacaoDesfeita(app, OFICINA_A, (c) =>
      tentar(c, ...motorizacao(randomUUID(), OFICINA_A, A.nbox, '660 turbo')),
    );
    expect(resposta).toEqual({ linhas: 1 });
  });

  test('a motorização é o alvo que o veículo vai usar: única também em (oficina, modelo, identificador)', async () => {
    const { rows } = await admin.query(
      `select pg_get_constraintdef(oid) as definicao from pg_constraint
        where conrelid = 'oficina.motorizacao'::regclass and contype = 'u' order by 1`,
    );
    expect(rows.map((linha) => linha.definicao)).toEqual([
      'UNIQUE (empresa_id, id)',
      'UNIQUE (empresa_id, modelo_id, id)',
    ]);
  });
});

/** RN-10-007: o banco tem o piso das duas recusas de nome, nas três tabelas e nas duas da base. */
describe('O piso do nome no banco (RN-10-007)', () => {
  const MARCA_BASE = '0c000000-0000-4000-8000-0000000000e8';
  const TABELAS: readonly (readonly [
    string,
    string,
    (nome: unknown, forma: unknown) => Gravacao,
  ])[] = [
    [
      'plataforma.marca_base',
      'marca_base',
      (nome, forma) => [
        'insert into plataforma.marca_base (nome, nome_normalizado) values ($1, $2)',
        [nome, forma],
      ],
    ],
    [
      'plataforma.modelo_base',
      'modelo_base',
      (nome, forma) => [
        'insert into plataforma.modelo_base (marca_base_id, nome, nome_normalizado) values ($1, $2, $3)',
        [MARCA_BASE, nome, forma],
      ],
    ],
    [
      'oficina.marca',
      'marca',
      (nome, forma) => [
        'insert into oficina.marca (empresa_id, nome, nome_normalizado) values ($1, $2, $3)',
        [OFICINA_A, nome, forma],
      ],
    ],
    [
      'oficina.modelo',
      'modelo',
      (nome, forma) => [
        'insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado) values ($1, $2, $3, $4)',
        [OFICINA_A, A.honda, nome, forma],
      ],
    ],
    [
      'oficina.motorizacao',
      'motorizacao',
      (nome, forma) => [
        'insert into oficina.motorizacao (empresa_id, modelo_id, nome, nome_normalizado) values ($1, $2, $3, $4)',
        [OFICINA_A, A.fit, nome, forma],
      ],
    ],
  ];

  describe.each(TABELAS)('%s', (_tabela, prefixo, inserir) => {
    const gravar = (nome: unknown, forma: unknown): Promise<Resposta> =>
      emTransacaoDesfeita(admin, null, async (c) => {
        await c.query(
          `insert into plataforma.marca_base (id, nome, nome_normalizado) values ($1, 'Piso', 'PISO')`,
          [MARCA_BASE],
        );
        return tentar(c, ...inserir(nome, forma));
      });

    test('o controle: nome e forma legítimos entram', async () => {
      expect(await gravar('Nome novo', 'NOMENOVO')).toEqual({ linhas: 1 });
    });

    test.each([
      ['vazio', ''],
      ['um espaço', ' '],
      ['tabulação e quebra de linha', '\t\n\r'],
      ['o espaço de largura total', '\u3000'],
      ['espaços dos dois tipos', ' \u3000 \t\u3000'],
    ])('nome só de espaço é recusado: %s', async (_caso, nome) => {
      expect(await gravar(nome, 'FORMA')).toMatchObject({
        codigo: '23514',
        restricao: `${prefixo}_nome_preenchido`,
      });
    });

    test('forma normalizada vazia é recusada: "・・" e "-" não nomeiam nada', async () => {
      for (const nome of ['・・', '-', 'ー']) {
        expect(normalizarTexto(nome)).toBe('');
        expect(normalizarMotorizacao(nome)).toBe('');
        expect(await gravar(nome, normalizarTexto(nome)), nome).toMatchObject({
          codigo: '23514',
          restricao: `${prefixo}_nome_normalizado_preenchido`,
        });
      }
    });

    test('nome nulo e forma normalizada nula são recusados', async () => {
      expect(await gravar(null, 'FORMA')).toMatchObject({ codigo: '23502' });
      expect(await gravar('Nome', null)).toMatchObject({ codigo: '23502' });
    });
  });
});

describe('As três tabelas da oficina: colunas, domínios e momentos (DOC-10 §3.3)', () => {
  test('as colunas são as do DOC-10 §3.3, mais a oficina, a forma normalizada e os momentos', async () => {
    const { rows } = await admin.query(
      `select a.attrelid::regclass::text as tabela,
              array_agg(a.attname::text || ' ' || format_type(a.atttypid, a.atttypmod)
                        || case when a.attnotnull then '' else ' anulável' end
                        order by a.attnum) as colunas
         from pg_attribute a
        where a.attrelid = any($1::regclass[]) and a.attnum > 0 and not a.attisdropped
        group by 1 order by 1`,
      [[...TABELAS_DA_OFICINA]],
    );
    const comuns = [
      'nome text',
      'nome_normalizado text',
      'arquivado boolean',
      'criado_em timestamp with time zone',
      'alterado_em timestamp with time zone',
    ];
    expect(rows).toEqual([
      { tabela: 'oficina.marca', colunas: ['id uuid', 'empresa_id uuid', ...comuns] },
      {
        tabela: 'oficina.modelo',
        colunas: ['id uuid', 'empresa_id uuid', 'marca_id uuid', ...comuns],
      },
      {
        tabela: 'oficina.motorizacao',
        colunas: ['id uuid', 'empresa_id uuid', 'modelo_id uuid', ...comuns],
      },
    ]);
  });

  test('a forma normalizada ordena em binário, igual em qualquer máquina', async () => {
    const { rows } = await admin.query(
      `select a.attrelid::regclass::text as tabela,
              (select collname::text from pg_collation where oid = a.attcollation) as ordenacao
         from pg_attribute a
        where a.attrelid = any($1::regclass[]) and a.attname = 'nome_normalizado' order by 1`,
      [[...TABELAS_DA_OFICINA, ...TABELAS_DA_BASE]],
    );
    expect(rows.map((linha) => linha.ordenacao)).toEqual(['C', 'C', 'C', 'C', 'C']);
  });

  test('nascem ativas, e o nome é gravado e devolvido como foi digitado (RN-10-006)', async () => {
    const linhas = await emTransacaoDesfeita(app, OFICINA_A, async (c) => {
      const id = randomUUID();
      await c.query(...marca(id, OFICINA_A, 'Ｍｅｒｃｅｄｅｓ－Ｂｅｎｚ'));
      return (
        await c.query('select nome, nome_normalizado, arquivado from oficina.marca where id = $1', [
          id,
        ])
      ).rows;
    });
    expect(linhas).toEqual([
      { nome: 'Ｍｅｒｃｅｄｅｓ－Ｂｅｎｚ', nome_normalizado: 'MERCEDESBENZ', arquivado: false },
    ]);
  });

  test.each(TABELAS_DA_OFICINA)(
    '%s: alterado_em anda com a alteração, e criado_em fica',
    async (tabela) => {
      const momentos = await emTransacaoDesfeita(app, OFICINA_B, async (c) => {
        // now() é o começo da transação: para o gatilho ter o que mostrar, a linha é envelhecida.
        await c.query(
          `update ${tabela} set alterado_em = now() - interval '1 day' where empresa_id = $1`,
          [OFICINA_B],
        );
        const { rows } = await c.query(
          `update ${tabela} set arquivado = true where empresa_id = $1
         returning alterado_em = now() as marcou_agora, criado_em < now() as criado_antes`,
          [OFICINA_B],
        );
        return rows;
      });
      // A data que a aplicação mandou em alterado_em foi ignorada: vale a do banco.
      expect(momentos).toEqual([{ marcou_agora: true, criado_antes: true }]);
    },
  );
});
