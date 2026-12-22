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

  test('as quatro tabelas desta migração existem e são as de dado de oficina do contrato', () => {
    const comRls = CONTRATO_DE_TABELAS.filter((t) => typeof t.isolamento === 'string');
    expect(comRls.map((t) => t.tabela).sort()).toEqual([
      'plataforma.assinatura',
      'plataforma.auditoria',
      'plataforma.empresa',
      'plataforma.usuario',
    ]);
  });

  test('as políticas das tabelas reais são, literalmente, a forma estrita', async () => {
    const { rows } = await dono.query(
      `select schemaname || '.' || tablename as tabela, cmd, roles::text as papeis, qual, with_check
         from pg_policies where schemaname = 'plataforma' order by 1`,
    );
    const estrita = (coluna: string) =>
      `(${coluna} = (current_setting('app.empresa_id'::text))::uuid)`;
    expect(rows).toEqual(
      [
        ['plataforma.assinatura', 'empresa_id'],
        ['plataforma.auditoria', 'empresa_id'],
        ['plataforma.empresa', 'id'],
        ['plataforma.usuario', 'empresa_id'],
      ].map(([tabela, coluna]) => ({
        tabela,
        cmd: 'ALL',
        papeis: '{public}',
        qual: estrita(coluna!),
        with_check: estrita(coluna!),
      })),
    );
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

describe('USOS_GLOBAIS: o único caminho sancionado sem contexto de oficina', () => {
  test('há exatamente um uso global declarado: a leitura de autenticação', () => {
    expect(USOS_GLOBAIS).toEqual([
      {
        uso: 'LEITURA_DE_AUTENTICACAO',
        tabela: 'plataforma.usuario_login',
        funcao: 'plataforma.localizar_login(text)',
        devolve: ['usuario_id', 'empresa_id'],
        motivo: expect.any(String),
      },
    ]);
  });

  test('as tabelas sem RLS do banco são só a do uso global e o controle do migrador', async () => {
    const semRls = await tabelasSemRlsForcado(dono, undefined, { incluirDeclaradas: true });
    expect(semRls).toEqual(['plataforma.migracao', 'plataforma.usuario_login']);
  });

  test('nenhum papel da aplicação tem concessão nas tabelas sem RLS', async () => {
    const { rows } = await dono.query(
      `select t as tabela, papel, p as privilegio
         from unnest(array['plataforma.migracao', 'plataforma.usuario_login']) t,
              unnest(array['oficina_app', 'oficina_worker', 'public']) papel,
              unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
        where has_table_privilege(papel, t, p)`,
    );
    expect(rows).toEqual([]);
    await expect(app.query('select * from plataforma.usuario_login')).rejects.toThrow(
      /permission denied for table usuario_login/,
    );
  });

  test('as funções que rodam com o privilégio do dono são só as declaradas', async () => {
    expect(await funcoesComPrivilegioDoDono(dono)).toEqual([
      // Só a API executa a leitura de autenticação.
      { funcao: 'plataforma.localizar_login(text)', executam: ['oficina_app'] },
      // Gatilho que mantém o índice de login: ninguém executa diretamente.
      { funcao: 'plataforma.manter_usuario_login()', executam: [] },
    ]);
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
