/**
 * Contrato das tabelas (RG-001 [INVIOLÁVEL]): a varredura que impede o esquecimento futuro.
 *
 * PostgreSQL real, migrado por um dono que não é superusuário. A varredura lê o catálogo do banco
 * e vale para toda tabela que vier depois: tabela nova sem RLS forçado, sem coluna de empresa, com
 * política diferente da estrita ou fora da declaração quebra esta bateria.
 *
 * O segundo bloco prova que o detector não é vão: ele recebe, num schema de ensaio, cada forma
 * permissiva conhecida — inclusive a do chassi de origem — e tem de acusar todas.
 */
import { Pool } from 'pg';
import {
  colunasEmPontoFlutuante,
  concessoesForaDoContrato,
  CONTRATO_DE_TABELAS,
  funcoesComPrivilegioDoDono,
  politicasPermissivas,
  tabelasComAlteradoEmSemGatilho,
  tabelasSemColunaDeEmpresa,
  tabelasSemRlsForcado,
  USOS_GLOBAIS,
} from '../../src/banco/contrato-de-tabelas';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';

let banco: BancoMigrado;
let dono: Pool;
let app: Pool;

const ESTRITA = `empresa_id = current_setting('app.empresa_id')::uuid`;

beforeAll(async () => {
  banco = await criarBancoMigrado('oficina_teste_contrato');
  dono = banco.dono;
  app = banco.comoAplicacao(1);
});

afterAll(async () => {
  await app?.end();
  await banco?.derrubar();
});

describe('Varredura do banco migrado', () => {
  test('toda tabela de dado de oficina tem RLS habilitado e forçado', async () => {
    expect(await tabelasSemRlsForcado(dono)).toEqual([]);
  });

  test('nenhuma política usa USING (true), nullif, coalesce, missing_ok ou IS NULL OR', async () => {
    expect(await politicasPermissivas(dono)).toEqual([]);
  });

  test('tabela fora de USOS_GLOBAIS sem coluna de empresa é recusada', async () => {
    expect(await tabelasSemColunaDeEmpresa(dono)).toEqual([]);
  });

  test('toda tabela está declarada no contrato, com as concessões exatas de cada papel', async () => {
    expect(await concessoesForaDoContrato(dono)).toEqual([]);
  });

  test('nenhuma coluna de ponto flutuante: dinheiro é inteiro de iene (RG-002, RG-003)', async () => {
    expect(await colunasEmPontoFlutuante(dono)).toEqual([]);
  });

  test('toda tabela com alterado_em tem o gatilho que mantém a coluna verdadeira', async () => {
    expect(await tabelasComAlteradoEmSemGatilho(dono)).toEqual([]);
  });

  /**
   * As tabelas de dado de oficina, uma a uma e por extenso, com a coluna que as isola. A lista é
   * literal de propósito: tabela nova obriga a mexer aqui, e quem mexe confere que ela entrou
   * debaixo da RG-001. O contrato e o banco são comparados com ela, cada um por si.
   */
  const DE_DADO_DE_OFICINA: readonly (readonly [tabela: string, coluna: string])[] = [
    ['oficina.cliente', 'empresa_id'],
    ['oficina.marca', 'empresa_id'],
    ['oficina.modelo', 'empresa_id'],
    ['oficina.motorizacao', 'empresa_id'],
    ['oficina.veiculo', 'empresa_id'],
    ['plataforma.assinatura', 'empresa_id'],
    ['plataforma.auditoria', 'empresa_id'],
    ['plataforma.empresa', 'id'],
    ['plataforma.usuario', 'empresa_id'],
  ];

  test('as nove tabelas de dado de oficina são as do contrato, com a coluna de isolamento de cada uma', () => {
    const comRls = CONTRATO_DE_TABELAS.filter((t) => typeof t.isolamento === 'string');
    expect(comRls.map((t) => [t.tabela, t.isolamento]).sort()).toEqual(DE_DADO_DE_OFICINA);
  });

  test('e são as do banco: nenhuma tabela com RLS fora da lista, nenhuma da lista sem RLS', async () => {
    const { rows } = await dono.query<{ tabela: string }>(
      `select n.nspname || '.' || c.relname as tabela
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
          and c.relkind in ('r', 'p') and c.relrowsecurity and c.relforcerowsecurity
        order by 1`,
    );
    expect(rows.map((linha) => linha.tabela)).toEqual(DE_DADO_DE_OFICINA.map(([tabela]) => tabela));
  });

  test('as políticas das tabelas reais são, literalmente, a forma estrita', async () => {
    // Todo schema, sem filtro: política em tabela que não está na lista também aparece aqui.
    const { rows } = await dono.query(
      `select schemaname || '.' || tablename as tabela, policyname as politica, permissive,
              cmd, roles::text as papeis, qual, with_check
         from pg_policies order by 1, 2`,
    );
    const estrita = (coluna: string) =>
      `(${coluna} = (current_setting('app.empresa_id'::text))::uuid)`;
    expect(rows).toEqual(
      DE_DADO_DE_OFICINA.map(([tabela, coluna]) => ({
        tabela,
        politica: 'isolamento_por_empresa',
        permissive: 'PERMISSIVE',
        cmd: 'ALL',
        papeis: '{public}',
        qual: estrita(coluna),
        with_check: estrita(coluna),
      })),
    );
  });
});

/**
 * CAD-1, migração 0004. Cliente e veículo são as primeiras tabelas de dado de oficina além da
 * fundação. Apagar não existe nesta sessão, para nenhum papel (RN-02-007, RN-03-010
 * [INVIOLÁVEL]): a aplicação lê, inclui e altera — arquivar é alterar.
 *
 * CAD-2A, migração 0008. Marca, modelo e motorização entram uma a uma, debaixo das mesmas
 * afirmações (RN-10-001, RN-10-019 [INVIOLÁVEL]). A terceira coluna é a de texto que a alteração
 * sem efeito usa: toda tabela daqui tem uma.
 */
describe.each([
  ['0004', 'oficina.cliente', 'observacao'],
  ['0004', 'oficina.veiculo', 'observacao'],
  ['0008', 'oficina.marca', 'nome'],
  ['0008', 'oficina.modelo', 'nome'],
  ['0008', 'oficina.motorizacao', 'nome'],
] as const)('Migração %s: %s', (_migracao, tabela, colunaDeTexto) => {
  const [esquema, nome] = tabela.split('.') as [string, string];

  test('o contrato declara isolamento por empresa_id e só leitura, inclusão e alteração', () => {
    expect(CONTRATO_DE_TABELAS.filter((t) => t.tabela === tabela)).toEqual([
      {
        tabela,
        isolamento: 'empresa_id',
        oficina_app: ['SELECT', 'INSERT', 'UPDATE'],
        oficina_worker: [],
      },
    ]);
  });

  test('ninguém além de oficina_app recebeu concessão, e ela não inclui DELETE nem TRUNCATE', async () => {
    // Todo beneficiário, e não só os dois papéis da aplicação: concessão a PUBLIC ou a terceiro
    // apareceria aqui. O dono aparece porque é dono; o que importa é quem mais.
    const { rows } = await dono.query<{ beneficiario: string; privilegio: string }>(
      `select grantee::text as beneficiario, privilege_type::text as privilegio
         from information_schema.role_table_grants
        where table_schema = $1 and table_name = $2 and grantee <> $3
        order by 1, 2`,
      [esquema, nome, banco.papelDono],
    );
    expect(rows).toEqual([
      { beneficiario: 'oficina_app', privilegio: 'INSERT' },
      { beneficiario: 'oficina_app', privilegio: 'SELECT' },
      { beneficiario: 'oficina_app', privilegio: 'UPDATE' },
    ]);
  });

  test.each(['oficina_app', 'oficina_worker'])('%s não tem DELETE nem TRUNCATE', async (papel) => {
    const { rows } = await dono.query(
      `select has_table_privilege($1, $2, 'DELETE') as apaga,
              has_table_privilege($1, $2, 'TRUNCATE') as trunca`,
      [papel, tabela],
    );
    expect(rows).toEqual([{ apaga: false, trunca: false }]);
  });

  test('a coluna da oficina é uuid, não nula, e referencia a oficina', async () => {
    const { rows } = await dono.query(
      `select format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as obrigatoria,
              (select array_agg(confrelid::regclass::text order by 1)
                 from pg_constraint
                where conrelid = a.attrelid and contype = 'f' and conkey = array[a.attnum]) as referencia
         from pg_attribute a
        where a.attrelid = $1::regclass and a.attname = 'empresa_id'`,
      [tabela],
    );
    expect(rows).toEqual([{ tipo: 'uuid', obrigatoria: true, referencia: ['plataforma.empresa'] }]);
  });

  /**
   * A tabela nasce vazia, e é vazia que ela está no primeiro dia de produção. Sem linha para
   * testar, um plano que só avaliasse a política linha a linha devolveria zero linhas sem erro —
   * o silêncio que a RG-001 proíbe. Consulta como texto, sem nome (proibição 13 do DOC-00 §7).
   */
  test('ainda vazia, sem contexto a leitura FALHA — em conexão nova e em conexão reaproveitada', async () => {
    // A premissa, vista por quem ignora a RLS: não há linha nenhuma.
    const { rows } = await banco.admin.query(`select count(*)::int as linhas from ${tabela}`);
    expect(rows).toEqual([{ linhas: 0 }]);
    const pool = banco.comoAplicacao(1);
    try {
      await expect(pool.query(`select * from ${tabela}`)).rejects.toThrow(
        /unrecognized configuration parameter "app\.empresa_id"/,
      );
      // A mesma conexão serve uma oficina e continua aberta, como no pool: a variável fica, com
      // valor vazio. As consultas seguintes vão por ela — pool.query descartaria a conexão no
      // primeiro erro, e a consulta seguinte cairia de novo numa conexão nova.
      const conexao = await pool.connect();
      try {
        await conexao.query('begin');
        await conexao.query(`select set_config('app.empresa_id', $1, true)`, [
          '0a000000-0000-4000-8000-00000000000a',
        ]);
        expect((await conexao.query(`select * from ${tabela}`)).rows).toEqual([]);
        await conexao.query('commit');
        expect((await conexao.query(`select current_setting('app.empresa_id') as v`)).rows).toEqual(
          [{ v: '' }],
        );
        for (const consulta of [
          `select * from ${tabela}`,
          `select count(*) from ${tabela}`,
          `select 1 from ${tabela} where id = gen_random_uuid()`,
          `update ${tabela} set ${colunaDeTexto} = ${colunaDeTexto}`,
        ]) {
          await expect(conexao.query(consulta), consulta).rejects.toThrow(
            /invalid input syntax for type uuid: ""/,
          );
        }
      } finally {
        conexao.release();
      }
    } finally {
      await pool.end();
    }
  });
});

describe('O detector acusa cada forma permissiva (sem isto a varredura passaria sem provar nada)', () => {
  const ENSAIO = ['ensaio'] as const;

  /** Cria uma tabela de ensaio com a política dada e devolve o que a varredura diz dela. */
  async function acusacoes(nome: string, politica: string): Promise<string[]> {
    await dono.query(`
      create table ensaio.${nome} (id uuid primary key, empresa_id uuid not null);
      alter table ensaio.${nome} enable row level security;
      alter table ensaio.${nome} force row level security;
      create policy isolamento_por_empresa on ensaio.${nome} ${politica};
    `);
    const todas = await politicasPermissivas(dono, ENSAIO);
    return todas.filter((acusacao) => acusacao.startsWith(`ensaio.${nome}:`));
  }

  beforeAll(async () => {
    await dono.query('create schema ensaio');
  });

  afterAll(async () => {
    await dono.query('drop schema ensaio cascade');
  });

  test('a forma estrita passa', async () => {
    expect(await acusacoes('estrita', `using (${ESTRITA}) with check (${ESTRITA})`)).toEqual([]);
  });

  test.each([
    [
      'a do chassi de origem: nullif com missing_ok',
      'chassi',
      `using (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)
       with check (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid)`,
      /nullif/,
    ],
    [
      'missing_ok sozinho',
      'missing_ok',
      `using (empresa_id = current_setting('app.empresa_id', true)::uuid)
       with check (empresa_id = current_setting('app.empresa_id', true)::uuid)`,
      /missing_ok/,
    ],
    [
      'coalesce',
      'coalesce',
      `using (empresa_id = coalesce(current_setting('app.empresa_id'), '00000000-0000-0000-0000-000000000000')::uuid)`,
      /coalesce/,
    ],
    ['USING (true)', 'verdadeiro', `using (true) with check (true)`, /true/],
    [
      'IS NULL OR',
      'nulo_ou',
      `using (current_setting('app.empresa_id') is null or ${ESTRITA})`,
      /IS NULL/,
    ],
    [
      'WITH CHECK (true) atrás de um USING estrito',
      'check_frouxo',
      `using (${ESTRITA}) with check (true)`,
      /true/,
    ],
    ['sem WITH CHECK', 'sem_check', `using (${ESTRITA})`, /WITH CHECK ausente/],
    [
      'só para SELECT: a escrita fica sem política própria',
      'so_leitura',
      `for select using (${ESTRITA})`,
      /não vale para todos os comandos/,
    ],
    [
      'só para um papel',
      'um_papel',
      `to oficina_app using (${ESTRITA}) with check (${ESTRITA})`,
      /não vale para todos os papéis/,
    ],
    [
      'outra variável de sessão',
      'outra_variavel',
      `using (empresa_id = current_setting('app.outra')::uuid)
       with check (empresa_id = current_setting('app.outra')::uuid)`,
      /difere da forma estrita/,
    ],
  ])('%s', async (_caso, nome, politica, motivo) => {
    const achadas = await acusacoes(nome, politica);
    expect(achadas.length).toBeGreaterThan(0);
    expect(achadas.join('\n')).toMatch(motivo);
  });

  test('segunda política na mesma tabela: políticas permissivas se somam com OR', async () => {
    await dono.query(`
      create table ensaio.duas (id uuid primary key, empresa_id uuid not null);
      alter table ensaio.duas enable row level security;
      alter table ensaio.duas force row level security;
      create policy isolamento_por_empresa on ensaio.duas using (${ESTRITA}) with check (${ESTRITA});
      create policy atalho on ensaio.duas for select using (true);
    `);
    const achadas = (await politicasPermissivas(dono, ENSAIO)).filter((a) =>
      a.startsWith('ensaio.duas:'),
    );
    expect(achadas.join('\n')).toMatch(/2 políticas/);
  });

  test('tabela com RLS forçado e nenhuma política é acusada', async () => {
    await dono.query(`
      create table ensaio.sem_politica (id uuid primary key, empresa_id uuid not null);
      alter table ensaio.sem_politica enable row level security;
      alter table ensaio.sem_politica force row level security;
    `);
    const achadas = (await politicasPermissivas(dono, ENSAIO)).filter((a) =>
      a.startsWith('ensaio.sem_politica:'),
    );
    expect(achadas.join('\n')).toMatch(/0 políticas/);
  });

  test('RLS ausente, e RLS habilitado sem FORCE, são acusados; visão também', async () => {
    await dono.query(`
      create table ensaio.sem_rls (id uuid primary key, empresa_id uuid not null);
      create table ensaio.sem_force (id uuid primary key, empresa_id uuid not null);
      alter table ensaio.sem_force enable row level security;
      create view ensaio.visao as select * from ensaio.sem_rls;
    `);
    const semRls = await tabelasSemRlsForcado(dono, ENSAIO);
    expect(semRls).toEqual(
      expect.arrayContaining(['ensaio.sem_force', 'ensaio.sem_rls', 'ensaio.visao']),
    );
    expect(semRls).not.toContain('ensaio.estrita');
  });

  test('coluna de empresa ausente, nula ou de outro tipo é acusada', async () => {
    await dono.query(`
      create table ensaio.sem_empresa (id uuid primary key);
      create table ensaio.empresa_nula (id uuid primary key, empresa_id uuid);
      create table ensaio.empresa_texto (id uuid primary key, empresa_id text not null);
    `);
    const semColuna = await tabelasSemColunaDeEmpresa(dono, ENSAIO);
    expect(semColuna).toEqual(
      expect.arrayContaining(['ensaio.empresa_nula', 'ensaio.empresa_texto', 'ensaio.sem_empresa']),
    );
    expect(semColuna).not.toContain('ensaio.estrita');
  });

  test('alterado_em sem o gatilho, ou com o gatilho desligado, é acusado; com ele passa', async () => {
    await dono.query(`
      create table ensaio.sem_gatilho (id uuid primary key, alterado_em timestamptz not null default now());
      create table ensaio.com_gatilho (id uuid primary key, alterado_em timestamptz not null default now());
      create table ensaio.desligado (id uuid primary key, alterado_em timestamptz not null default now());
      create table ensaio.so_na_inclusao (id uuid primary key, alterado_em timestamptz not null default now());
      create table ensaio.sem_a_coluna (id uuid primary key);
      create trigger marcar_alteracao before update on ensaio.com_gatilho
        for each row execute function plataforma.marcar_alteracao();
      create trigger marcar_alteracao before update on ensaio.desligado
        for each row execute function plataforma.marcar_alteracao();
      alter table ensaio.desligado disable trigger marcar_alteracao;
      create trigger marcar_alteracao before insert on ensaio.so_na_inclusao
        for each row execute function plataforma.marcar_alteracao();
    `);
    expect(await tabelasComAlteradoEmSemGatilho(dono, ENSAIO)).toEqual([
      'ensaio.desligado',
      'ensaio.sem_gatilho',
      'ensaio.so_na_inclusao',
    ]);
  });

  test('coluna em ponto flutuante ou no tipo money é acusada; inteiro passa', async () => {
    await dono.query(`
      create table ensaio.dinheiro (
        id uuid primary key, empresa_id uuid not null,
        certo integer, grande bigint, flutuante double precision, simples real, moeda money
      );
    `);
    expect(await colunasEmPontoFlutuante(dono, ENSAIO)).toEqual([
      'ensaio.dinheiro.flutuante (float8)',
      'ensaio.dinheiro.moeda (money)',
      'ensaio.dinheiro.simples (float4)',
    ]);
  });
});

describe('A varredura não depende de lista de schemas: schema novo e public também são varridos', () => {
  // Módulo novo com schema novo é o caminho provável. Nada aqui está em lista nenhuma do código.
  beforeAll(async () => {
    await dono.query(`
      create schema modulo_novo;
      create table modulo_novo.esquecida (id uuid primary key, valor double precision);
      create table public.solta (id uuid primary key);
      create view modulo_novo.atalho as select * from modulo_novo.esquecida;
      create table modulo_novo.frouxa (id uuid primary key, empresa_id uuid not null);
      alter table modulo_novo.frouxa enable row level security;
      alter table modulo_novo.frouxa force row level security;
      create policy isolamento_por_empresa on modulo_novo.frouxa
        using (empresa_id = nullif(current_setting('app.empresa_id', true), '')::uuid);
      create function modulo_novo.espiar() returns bigint
        language sql security definer as 'select count(*) from plataforma.usuario_login';
    `);
  });

  afterAll(async () => {
    await dono.query('drop schema modulo_novo cascade; drop table public.solta');
  });

  test('tabela e visão sem RLS em schema não listado e em public são acusadas', async () => {
    expect(await tabelasSemRlsForcado(dono)).toEqual([
      'modulo_novo.atalho',
      'modulo_novo.esquecida',
      'public.solta',
    ]);
  });

  test('tabela sem coluna de empresa em schema não listado e em public é acusada', async () => {
    expect(await tabelasSemColunaDeEmpresa(dono)).toEqual([
      'modulo_novo.esquecida',
      'public.solta',
    ]);
  });

  test('política permissiva em schema não listado é acusada', async () => {
    const achadas = await politicasPermissivas(dono);
    expect(achadas.length).toBeGreaterThan(0);
    expect(achadas.every((a) => a.startsWith('modulo_novo.frouxa:'))).toBe(true);
    expect(achadas.join('\n')).toMatch(/nullif/);
  });

  test('tabela em schema não listado é acusada como não declarada no contrato', async () => {
    const achadas = await concessoesForaDoContrato(dono);
    expect(achadas).toEqual(
      expect.arrayContaining([
        'modulo_novo.esquecida: não declarada no contrato',
        'modulo_novo.atalho: não declarada no contrato',
        'modulo_novo.frouxa: não declarada no contrato',
        'public.solta: não declarada no contrato',
      ]),
    );
  });

  test('função SECURITY DEFINER em schema não listado aparece na varredura', async () => {
    const funcoes = (await funcoesComPrivilegioDoDono(dono)).map((f) => f.funcao);
    expect(funcoes).toContain('modulo_novo.espiar()');
  });

  test('coluna em ponto flutuante em schema não listado é acusada', async () => {
    expect(await colunasEmPontoFlutuante(dono)).toEqual(['modulo_novo.esquecida.valor (float8)']);
  });
});

describe('Concessões conferidas contra o contrato', () => {
  test('tabela não declarada e concessão a mais são acusadas', async () => {
    await dono.query(`
      create table plataforma.intrusa (id uuid primary key, empresa_id uuid not null);
      grant delete on plataforma.auditoria to oficina_app;
    `);
    try {
      const achadas = (await concessoesForaDoContrato(dono)).join('\n');
      expect(achadas).toMatch(/plataforma\.intrusa: não declarada no contrato/);
      expect(achadas).toMatch(/plataforma\.auditoria: oficina_app tem DELETE/);
    } finally {
      await dono.query(`
        revoke delete on plataforma.auditoria from oficina_app;
        drop table plataforma.intrusa;
      `);
    }
    expect(await concessoesForaDoContrato(dono)).toEqual([]);
  });
});

/**
 * Concessão por coluna e em sequência não muda política nenhuma nem aparece em
 * has_table_privilege: `grant select (coluna) ... to public` abriria dado de oficina sem que a
 * varredura de tabela inteira visse. O contrato não declara nenhuma; toda uma é acusada.
 */
describe('Concessão por coluna e em sequência: mutações que o contrato tem de acusar', () => {
  const SEQUENCIA = 'plataforma.auditoria_id_seq';

  async function acusacoesCom(conceder: string, revogar: string): Promise<string[]> {
    await dono.query(conceder);
    try {
      return await concessoesForaDoContrato(dono);
    } finally {
      await dono.query(revogar);
    }
  }

  afterEach(async () => {
    // A revogação de cada caso deixou o banco como o contrato o descreve.
    expect(await concessoesForaDoContrato(dono)).toEqual([]);
  });

  test('update (papel) a PUBLIC é acusado para os dois papéis, com tabela, coluna e privilégio', async () => {
    const achadas = await acusacoesCom(
      'grant update (papel) on plataforma.usuario to public',
      'revoke update (papel) on plataforma.usuario from public',
    );
    expect(achadas).toEqual([
      'plataforma.usuario.papel: oficina_app tem UPDATE por coluna, concedido a PUBLIC, fora do contrato',
      'plataforma.usuario.papel: oficina_worker tem UPDATE por coluna, concedido a PUBLIC, fora do contrato',
    ]);
  });

  test('select (coluna) a PUBLIC em tabela que a aplicação nem lê é acusado', async () => {
    const achadas = await acusacoesCom(
      'grant select (email) on plataforma.usuario_login to public',
      'revoke select (email) on plataforma.usuario_login from public',
    );
    expect(achadas).toEqual([
      'plataforma.usuario_login.email: oficina_app tem SELECT por coluna, concedido a PUBLIC, fora do contrato',
      'plataforma.usuario_login.email: oficina_worker tem SELECT por coluna, concedido a PUBLIC, fora do contrato',
    ]);
  });

  test('coluna de sistema também é coluna: select (ctid) a PUBLIC deixaria contar as linhas', async () => {
    const achadas = await acusacoesCom(
      'grant select (ctid) on plataforma.usuario_login to public',
      'revoke select (ctid) on plataforma.usuario_login from public',
    );
    expect(achadas).toEqual([
      'plataforma.usuario_login.ctid: oficina_app tem SELECT por coluna, concedido a PUBLIC, fora do contrato',
      'plataforma.usuario_login.ctid: oficina_worker tem SELECT por coluna, concedido a PUBLIC, fora do contrato',
    ]);
  });

  test('concessão por coluna direta a um papel é acusada só para ele', async () => {
    const achadas = await acusacoesCom(
      'grant select (senha_hash), references (id) on plataforma.usuario to oficina_worker',
      'revoke select (senha_hash), references (id) on plataforma.usuario from oficina_worker',
    );
    expect(achadas).toEqual([
      'plataforma.usuario.id: oficina_worker tem REFERENCES por coluna, fora do contrato',
      'plataforma.usuario.senha_hash: oficina_worker tem SELECT por coluna, fora do contrato',
    ]);
  });

  test('concessão por coluna que repete a da tabela também é acusada: sobreviveria à revogação da tabela', async () => {
    const achadas = await acusacoesCom(
      'grant update (papel) on plataforma.usuario to oficina_app',
      'revoke update (papel) on plataforma.usuario from oficina_app',
    );
    expect(achadas).toEqual([
      'plataforma.usuario.papel: oficina_app tem UPDATE por coluna, fora do contrato',
    ]);
  });

  test('a premissa do caso de sequência: a sequência existe e ninguém a alcança', async () => {
    const { rows } = await dono.query(
      `select relkind::text from pg_class where oid = $1::regclass`,
      [SEQUENCIA],
    );
    expect(rows).toEqual([{ relkind: 'S' }]);
  });

  test('concessão em sequência a um papel é acusada', async () => {
    const achadas = await acusacoesCom(
      `grant usage, select on sequence ${SEQUENCIA} to oficina_app`,
      `revoke usage, select on sequence ${SEQUENCIA} from oficina_app`,
    );
    expect(achadas).toEqual([
      `${SEQUENCIA}: oficina_app tem SELECT em sequência, fora do contrato`,
      `${SEQUENCIA}: oficina_app tem USAGE em sequência, fora do contrato`,
    ]);
  });

  test('concessão em sequência a PUBLIC é acusada para os dois papéis', async () => {
    const achadas = await acusacoesCom(
      `grant update on sequence ${SEQUENCIA} to public`,
      `revoke update on sequence ${SEQUENCIA} from public`,
    );
    expect(achadas).toEqual([
      `${SEQUENCIA}: oficina_app tem UPDATE em sequência, concedido a PUBLIC, fora do contrato`,
      `${SEQUENCIA}: oficina_worker tem UPDATE em sequência, concedido a PUBLIC, fora do contrato`,
    ]);
  });
});

describe('plataforma.aplicar_rls: a função que as próximas migrações usam', () => {
  test('o corpo da função não aceita missing_ok, nullif nem coalesce', async () => {
    const { rows } = await dono.query<{ corpo: string }>(
      `select pg_get_functiondef('plataforma.aplicar_rls(regclass)'::regprocedure) as corpo`,
    );
    const corpo = rows[0]!.corpo.toLowerCase();
    expect(corpo).toContain(`current_setting(''app.empresa_id'')::uuid`);
    expect(corpo).not.toMatch(/nullif|coalesce|is null|current_setting\([^)]*,/);
  });

  test('aplicada a uma tabela, deixa RLS forçado e a política estrita, e sem contexto a leitura falha', async () => {
    await dono.query(`
      create table plataforma.sonda_rls (id uuid primary key, empresa_id uuid not null);
      select plataforma.aplicar_rls('plataforma.sonda_rls');
      grant select on plataforma.sonda_rls to oficina_app;
    `);
    try {
      expect(await tabelasSemRlsForcado(dono)).toEqual([]);
      expect(await politicasPermissivas(dono)).toEqual([]);
      await expect(app.query('select * from plataforma.sonda_rls')).rejects.toThrow(
        /unrecognized configuration parameter "app\.empresa_id"/,
      );
    } finally {
      await dono.query('drop table plataforma.sonda_rls');
    }
  });

  test('os papéis da aplicação não executam a função', async () => {
    const { rows } = await dono.query(
      `select papel, has_function_privilege(papel, 'plataforma.aplicar_rls(regclass)', 'execute') as executa
         from unnest(array['oficina_app', 'oficina_worker', 'public']) papel order by 1`,
    );
    expect(rows.map((r) => r.executa)).toEqual([false, false, false]);
  });
});

describe('USOS_GLOBAIS: os únicos caminhos sancionados sem contexto de oficina', () => {
  /**
   * Literal de propósito, como a lista das tabelas de dado de oficina: uso global novo obriga a
   * mexer aqui, e acrescentar um é decisão de arquitetura. O primeiro é da fundação; os outros
   * dois entraram pelo ADR-0032, afirmado pelo dono do projeto em 23/12/2026.
   */
  test('há exatamente três usos globais declarados: a leitura de autenticação e a base de marcas e modelos', () => {
    expect(USOS_GLOBAIS).toEqual([
      {
        uso: 'LEITURA_DE_AUTENTICACAO',
        tabela: 'plataforma.usuario_login',
        funcao: 'plataforma.localizar_login(text)',
        devolve: ['usuario_id', 'empresa_id'],
        motivo: expect.any(String),
      },
      {
        uso: 'SUGESTAO_DE_MARCA_DA_BASE',
        tabela: 'plataforma.marca_base',
        funcao: 'plataforma.sugerir_marca_base(text, text[], integer)',
        devolve: ['nome', 'nome_normalizado'],
        motivo: expect.any(String),
      },
      {
        uso: 'SUGESTAO_DE_MODELO_DA_BASE',
        tabela: 'plataforma.modelo_base',
        funcao: 'plataforma.sugerir_modelo_base(text, text, text[], integer)',
        devolve: ['nome', 'nome_normalizado'],
        motivo: expect.any(String),
      },
    ]);
  });

  test('cada uso global tem o motivo escrito, e os da base dizem por que ela não tem política', () => {
    for (const uso of USOS_GLOBAIS) expect(uso.motivo.trim().length, uso.uso).toBeGreaterThan(80);
    for (const uso of USOS_GLOBAIS.filter((u) => u.uso !== 'LEITURA_DE_AUTENTICACAO')) {
      expect(uso.motivo).toMatch(/ADR-0032/);
      expect(uso.motivo).toMatch(/não tem coluna de oficina nem dado de\s+oficina/);
      expect(uso.motivo).toMatch(/só executa a função/);
      expect(uso.motivo).toMatch(/Só migração escreve/);
    }
  });

  test('toda tabela de uso global está no contrato sem RLS, com o motivo dela e sem concessão a papel nenhum', () => {
    for (const uso of USOS_GLOBAIS) {
      expect(CONTRATO_DE_TABELAS.filter((t) => t.tabela === uso.tabela)).toEqual([
        {
          tabela: uso.tabela,
          isolamento: { semRls: uso.motivo },
          oficina_app: [],
          oficina_worker: [],
        },
      ]);
    }
  });

  const SEM_RLS = [
    'plataforma.marca_base',
    'plataforma.migracao',
    'plataforma.modelo_base',
    'plataforma.usuario_login',
  ] as const;

  test('as tabelas sem RLS do banco são só as dos usos globais e o controle do migrador', async () => {
    const semRls = await tabelasSemRlsForcado(dono, undefined, { incluirDeclaradas: true });
    expect(semRls).toEqual([...SEM_RLS]);
    expect([...USOS_GLOBAIS.map((uso) => uso.tabela), 'plataforma.migracao'].sort()).toEqual([
      ...SEM_RLS,
    ]);
  });

  test('nenhum papel da aplicação tem concessão nas tabelas sem RLS', async () => {
    const { rows } = await dono.query(
      `select t as tabela, papel, p as privilegio
         from unnest($1::text[]) t,
              unnest(array['oficina_app', 'oficina_worker', 'public']) papel,
              unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
        where has_table_privilege(papel, t, p)`,
      [[...SEM_RLS]],
    );
    expect(rows).toEqual([]);
    // Nem por coluna, que has_table_privilege não vê: nenhuma coluna tem lista de acesso própria.
    const { rows: porColuna } = await dono.query(
      `select a.attrelid::regclass::text as tabela, a.attname::text as coluna
         from pg_attribute a
        where a.attrelid = any($1::regclass[]) and a.attacl is not null`,
      [[...SEM_RLS]],
    );
    expect(porColuna).toEqual([]);
    for (const tabela of SEM_RLS) {
      const nome = tabela.split('.')[1]!;
      await expect(app.query(`select * from ${tabela}`), tabela).rejects.toThrow(
        new RegExp(`permission denied for table ${nome}`),
      );
    }
  });

  test('as funções que rodam com o privilégio do dono são só as declaradas', async () => {
    expect(await funcoesComPrivilegioDoDono(dono)).toEqual([
      // Só a API executa a leitura de autenticação.
      { funcao: 'plataforma.localizar_login(text)', executam: ['oficina_app'] },
      // Gatilho que mantém o índice de login: ninguém executa diretamente.
      { funcao: 'plataforma.manter_usuario_login()', executam: [] },
      // A base de marcas e modelos (ADR-0032): só a API executa as duas sugestões.
      { funcao: 'plataforma.sugerir_marca_base(text, text[], integer)', executam: ['oficina_app'] },
      {
        funcao: 'plataforma.sugerir_modelo_base(text, text, text[], integer)',
        executam: ['oficina_app'],
      },
    ]);
  });

  test('toda função de uso global é uma das que rodam com o privilégio do dono, e não há outra que a aplicação execute', async () => {
    const executadas = (await funcoesComPrivilegioDoDono(dono))
      .filter((f) => f.executam.length > 0)
      .map((f) => f.funcao);
    expect(executadas).toEqual(USOS_GLOBAIS.map((uso) => uso.funcao));
  });

  test('a função de login devolve só o identificador do usuário e o da oficina', async () => {
    const { rows } = await dono.query(
      `select pg_get_function_result('plataforma.localizar_login(text)'::regprocedure) as devolve`,
    );
    expect(rows).toEqual([{ devolve: 'TABLE(usuario_id uuid, empresa_id uuid)' }]);
    const resultado = await app.query(`select * from plataforma.localizar_login('ninguem@x.jp')`);
    expect(resultado.fields.map((campo) => campo.name)).toEqual([...USOS_GLOBAIS[0].devolve]);
    expect(resultado.rows).toEqual([]);
  });
});
