/**
 * Isolamento entre oficinas nas TABELAS REAIS (RG-001 [INVIOLÁVEL]).
 *
 * A bateria de contexto-de-empresa.spec.ts prova o mecanismo numa tabela de ensaio. Esta prova
 * que as tabelas criadas pelas migrações o usam: cada tabela de dado de oficina do contrato,
 * uma a uma, e não só as principais.
 *
 * O ponto mais importante: sem contexto de oficina a consulta FALHA. Uma política com
 * `current_setting(..., true)` e `nullif`, como a do chassi de origem, devolveria conjunto vazio —
 * a tela aparece sem dado, ninguém desconfia do isolamento. Erro, não vazio.
 *
 * PostgreSQL real. As migrações são aplicadas por um dono que não é superusuário, e é com ele que
 * o FORCE é provado: dono consultando a própria tabela é o caso em que só o FORCE salva.
 */
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { CONTRATO_DE_TABELAS, Privilegio, USOS_GLOBAIS } from '../../src/banco/contrato-de-tabelas';
import { LeituraDeAutenticacao } from '../../src/banco/leitura-de-autenticacao';
import { ContextoDeEmpresa, UnidadeDeTrabalho } from '../../src/banco/unidade-de-trabalho';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { HASH_DE_TESTE, semearOficina } from './apoio/semeadura';

const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';
const USUARIO_DA_A = '0a000000-0000-4000-8000-0000000000a1';
const USUARIO_DA_B = '0b000000-0000-4000-8000-0000000000b1';

const contextoDa = (empresaId: string): ContextoDeEmpresa => ({
  empresaId,
  autor: { tipo: 'SISTEMA', nome: 'teste-de-isolamento' },
  origem: 'TAREFA',
});

/** A mensagem do PostgreSQL para variável de sessão ausente: é erro, não conjunto vazio. */
const SEM_CONTEXTO = /unrecognized configuration parameter "app\.empresa_id"/;
const CONTEXTO_VAZIO = /invalid input syntax for type uuid: ""/;
/** Para conexão de pool que pode ou não ter servido uma oficina antes: os dois são erro. */
const SEM_CONTEXTO_OU_VAZIO = new RegExp(`${SEM_CONTEXTO.source}|${CONTEXTO_VAZIO.source}`);

interface TabelaReal {
  readonly tabela: string;
  /** Coluna que carrega a oficina. */
  readonly coluna: string;
  readonly concessoes: readonly Privilegio[];
}

/** As tabelas de dado de oficina vêm do contrato: tabela nova entra aqui sem ninguém lembrar. */
const TABELAS_REAIS: TabelaReal[] = CONTRATO_DE_TABELAS.filter(
  (t) => typeof t.isolamento === 'string',
).map((t) => ({ tabela: t.tabela, coluna: t.isolamento as string, concessoes: t.oficina_app }));

/**
 * Como gravar, pela aplicação, uma linha nova da oficina dada em cada tabela. Tabela do contrato
 * sem entrada aqui quebra o teste "toda tabela real tem caso de escrita".
 */
const INSERCAO: Record<string, (empresaId: string) => [string, unknown[]] | 'SEM_INSERT'> = {
  'plataforma.empresa': (empresaId) => [
    `insert into plataforma.empresa
       (id, nome, imposto_pontos_base, imposto_modo, imposto_arredondamento, idioma_padrao,
        shaken_janelas_dias)
     values ($1, 'Oficina nova', 1000, 'SOTOZEI', 'TRUNCAR', 'pt-BR', '{90,60,30}')`,
    [empresaId],
  ],
  'plataforma.usuario': (empresaId) => [
    `insert into plataforma.usuario (empresa_id, email, senha_hash, papel) values ($1, $2, $3, 'mecanico')`,
    [empresaId, `novo-${randomUUID()}@oficina.jp`, HASH_DE_TESTE],
  ],
  'plataforma.auditoria': (empresaId) => [
    `insert into plataforma.auditoria
       (empresa_id, autor_sistema, origem, requisito, entidade, entidade_id, acao, depois, correlacao)
     values ($1, 'teste', 'TAREFA', 'RG-001', 'plataforma.usuario', $2, 'CRIAR', '{}', 'corr')`,
    [empresaId, randomUUID()],
  ],
  // A aplicação só lê a situação; quem grava a assinatura é a sessão ASS-1.
  'plataforma.assinatura': () => 'SEM_INSERT',
};

let banco: BancoMigrado;
let admin: Pool;
let dono: Pool;
let app: Pool;
let unidade: UnidadeDeTrabalho;

async function totalVistoPeloAdmin(tabela: string): Promise<number> {
  const { rows } = await admin.query<{ total: number }>(
    `select count(*)::int as total from ${tabela}`,
  );
  return rows[0]!.total;
}

async function oficinasVisiveis(cliente: PoolClient, t: TabelaReal): Promise<string[]> {
  const { rows } = await cliente.query<{ oficina: string }>(
    `select distinct ${t.coluna}::text as oficina from ${t.tabela} order by 1`,
  );
  return rows.map((linha) => linha.oficina);
}

async function comConexao<T>(pool: Pool, trabalho: (c: PoolClient) => Promise<T>): Promise<T> {
  const conexao = await pool.connect();
  try {
    return await trabalho(conexao);
  } finally {
    conexao.release();
  }
}

/** Transação à mão, com o contexto dado, sempre desfeita. Serve para o dono e para o admin. */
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

beforeAll(async () => {
  banco = await criarBancoMigrado('oficina_teste_isolamento');
  admin = banco.admin;
  dono = banco.dono;
  app = banco.comoAplicacao(1);
  unidade = new UnidadeDeTrabalho(app);

  await semearOficina(admin, { id: OFICINA_A, nome: 'Oficina A', idiomaPadrao: 'pt-BR' });
  await semearOficina(admin, { id: OFICINA_B, nome: 'Oficina B', idiomaPadrao: 'ja' });
  await admin.query(
    `insert into plataforma.usuario (id, empresa_id, email, senha_hash, idioma, papel) values
       ($1, $2, 'dono@oficina-a.jp', $5, 'ja', 'dono'),
       ($3, $4, 'dono@oficina-b.jp', $5, null, 'dono')`,
    [USUARIO_DA_A, OFICINA_A, USUARIO_DA_B, OFICINA_B, HASH_DE_TESTE],
  );
  await admin.query(
    `insert into plataforma.assinatura (empresa_id, situacao, referencia_externa) values
       ($1, 'ATIVA', 'sub_teste_a'), ($2, 'INADIMPLENTE', 'sub_teste_b')`,
    [OFICINA_A, OFICINA_B],
  );
  await admin.query(
    `insert into plataforma.auditoria
       (empresa_id, autor_sistema, origem, requisito, entidade, entidade_id, acao, depois, correlacao)
     values ($1, 'semeadura', 'TAREFA', 'RG-001', 'plataforma.empresa', $1, 'CRIAR', '{}', 'c-a'),
            ($2, 'semeadura', 'TAREFA', 'RG-001', 'plataforma.empresa', $2, 'CRIAR', '{}', 'c-b')`,
    [OFICINA_A, OFICINA_B],
  );
});

afterAll(async () => {
  await app?.end();
  await banco?.derrubar();
});

describe('Premissas do teste: sem elas o isolamento passaria sem ser provado', () => {
  test('as consultas de aplicação rodam como oficina_app, sem superusuário e sem BYPASSRLS', async () => {
    const { rows } = await app.query(
      `select current_user as papel, rolsuper, rolbypassrls
         from pg_roles where rolname = current_user`,
    );
    expect(rows).toEqual([{ papel: 'oficina_app', rolsuper: false, rolbypassrls: false }]);
  });

  test('o dono das tabelas não é superusuário nem tem BYPASSRLS', async () => {
    const { rows } = await dono.query(
      `select current_user = $1 as e_o_dono, rolsuper, rolbypassrls
         from pg_roles where rolname = current_user`,
      [banco.papelDono],
    );
    expect(rows).toEqual([{ e_o_dono: true, rolsuper: false, rolbypassrls: false }]);
  });

  test.each(TABELAS_REAIS)(
    '$tabela pertence ao dono comum, com RLS habilitado e forçado',
    async (t) => {
      const { rows } = await admin.query(
        `select pg_get_userbyid(relowner) as dono, relrowsecurity, relforcerowsecurity
         from pg_class where oid = $1::regclass`,
        [t.tabela],
      );
      expect(rows).toEqual([
        { dono: banco.papelDono, relrowsecurity: true, relforcerowsecurity: true },
      ]);
    },
  );

  test.each(TABELAS_REAIS)('$tabela tem linhas das duas oficinas', async (t) => {
    const { rows } = await admin.query(
      `select distinct ${t.coluna}::text as oficina from ${t.tabela} order by 1`,
    );
    expect(rows.map((r) => r.oficina)).toEqual([OFICINA_A, OFICINA_B]);
  });

  test('toda tabela real tem caso de escrita declarado neste teste', () => {
    expect(Object.keys(INSERCAO).sort()).toEqual(TABELAS_REAIS.map((t) => t.tabela).sort());
    for (const t of TABELAS_REAIS) {
      // Tabela em que a aplicação insere precisa do caso; a que não insere declara SEM_INSERT.
      expect(INSERCAO[t.tabela]!(OFICINA_A) !== 'SEM_INSERT', t.tabela).toBe(
        t.concessoes.includes('INSERT'),
      );
    }
  });
});

describe.each(TABELAS_REAIS)('Sem contexto de oficina, $tabela falha — não devolve vazio', (t) => {
  test('leitura falha em conexão que nunca recebeu contexto', async () => {
    const pool = banco.comoAplicacao(1);
    try {
      await expect(pool.query(`select * from ${t.tabela}`)).rejects.toThrow(SEM_CONTEXTO);
      await expect(pool.query(`select count(*) from ${t.tabela}`)).rejects.toThrow(SEM_CONTEXTO);
      await expect(
        pool.query(`select 1 from ${t.tabela} where ${t.coluna} = $1`, [OFICINA_A]),
      ).rejects.toThrow(SEM_CONTEXTO);
    } finally {
      await pool.end();
    }
  });

  test('leitura falha na conexão que acabou de servir uma oficina', async () => {
    await unidade.emTransacao(contextoDa(OFICINA_A), (c) => oficinasVisiveis(c, t));
    // Variável já definida na sessão volta como '' depois do commit: continua sendo erro.
    await expect(app.query(`select * from ${t.tabela}`)).rejects.toThrow(CONTEXTO_VAZIO);
  });

  test('contexto vazio definido à mão falha: vazio não é "todas as oficinas" nem "nenhuma"', async () => {
    await expect(
      emTransacaoDesfeita(app, '', (c) => c.query(`select * from ${t.tabela}`)),
    ).rejects.toThrow(CONTEXTO_VAZIO);
  });

  test('escrita falha e nada muda', async () => {
    const antes = await totalVistoPeloAdmin(t.tabela);
    const pool = banco.comoAplicacao(1);
    try {
      // Cada comando de escrita é recusado, e nenhum ramo fica sem afirmação. Com a concessão,
      // quem recusa é a política. Sem a concessão, o PostgreSQL recusa do mesmo jeito, por um de
      // dois motivos: a política (avaliada já no planejamento, antes da checagem de privilégio)
      // ou a falta de privilégio. Nos dois a escrita não acontece.
      const NEGADO = new RegExp(`${SEM_CONTEXTO.source}|permission denied for table`);
      const insercao = INSERCAO[t.tabela]!(randomUUID());
      if (insercao !== 'SEM_INSERT') {
        await expect(pool.query(insercao[0], insercao[1])).rejects.toThrow(SEM_CONTEXTO);
      } else {
        await expect(
          pool.query(`insert into ${t.tabela} select * from ${t.tabela}`),
        ).rejects.toThrow(NEGADO);
      }
      await expect(pool.query(`update ${t.tabela} set ${t.coluna} = ${t.coluna}`)).rejects.toThrow(
        t.concessoes.includes('UPDATE') ? SEM_CONTEXTO : NEGADO,
      );
      await expect(pool.query(`delete from ${t.tabela}`)).rejects.toThrow(
        t.concessoes.includes('DELETE') ? SEM_CONTEXTO : NEGADO,
      );
    } finally {
      await pool.end();
    }
    expect(await totalVistoPeloAdmin(t.tabela)).toBe(antes);
  });
});

describe.each(TABELAS_REAIS)('Com contexto, $tabela mostra só a própria oficina', (t) => {
  test('a oficina A vê só a A, a B só a B, na mesma conexão em sequência', async () => {
    expect(await unidade.emTransacao(contextoDa(OFICINA_A), (c) => oficinasVisiveis(c, t))).toEqual(
      [OFICINA_A],
    );
    expect(await unidade.emTransacao(contextoDa(OFICINA_B), (c) => oficinasVisiveis(c, t))).toEqual(
      [OFICINA_B],
    );
  });

  test('busca direta pela oficina alheia não acha nada', async () => {
    const achadas = await unidade.emTransacao(contextoDa(OFICINA_A), async (c) => {
      const resultado = await c.query(`select 1 from ${t.tabela} where ${t.coluna} = $1`, [
        OFICINA_B,
      ]);
      return resultado.rowCount;
    });
    expect(achadas).toBe(0);
  });

  test('gravar linha em nome de outra oficina é recusado', async () => {
    const insercao = INSERCAO[t.tabela]!(OFICINA_B);
    if (insercao === 'SEM_INSERT') {
      await expect(
        unidade.emTransacao(contextoDa(OFICINA_A), (c) =>
          c.query(`insert into ${t.tabela} select * from ${t.tabela}`),
        ),
      ).rejects.toThrow(/permission denied/);
      return;
    }
    const antes = await totalVistoPeloAdmin(t.tabela);
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(insercao[0], insercao[1])),
    ).rejects.toThrow(/row-level security policy/);
    expect(await totalVistoPeloAdmin(t.tabela)).toBe(antes);
  });

  test('alterar não alcança a linha de outra oficina, e a própria não muda de oficina', async () => {
    if (!t.concessoes.includes('UPDATE')) {
      await expect(
        unidade.emTransacao(contextoDa(OFICINA_A), (c) =>
          c.query(`update ${t.tabela} set ${t.coluna} = ${t.coluna}`),
        ),
      ).rejects.toThrow(/permission denied/);
      return;
    }
    const alcancadas = await unidade.emTransacao(contextoDa(OFICINA_A), async (c) => {
      const resultado = await c.query(
        `update ${t.tabela} set ${t.coluna} = ${t.coluna} where ${t.coluna} = $1`,
        [OFICINA_B],
      );
      return resultado.rowCount;
    });
    expect(alcancadas).toBe(0);
    // Transferir a própria linha: a política recusa (ou a chave, na tabela da própria oficina).
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) =>
        c.query(`update ${t.tabela} set ${t.coluna} = $1`, [OFICINA_B]),
      ),
    ).rejects.toThrow(/row-level security policy|duplicate key|foreign key/);
    const { rows } = await admin.query(
      `select distinct ${t.coluna}::text as oficina from ${t.tabela} order by 1`,
    );
    expect(rows.map((r) => r.oficina)).toEqual([OFICINA_A, OFICINA_B]);
  });

  test('a aplicação não apaga nem trunca', async () => {
    expect(t.concessoes).not.toContain('DELETE');
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(`delete from ${t.tabela}`)),
    ).rejects.toThrow(/permission denied/);
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(`truncate ${t.tabela} cascade`)),
    ).rejects.toThrow(/permission denied/);
  });
});

describe.each(TABELAS_REAIS)('FORCE em $tabela: o dono também obedece à política', (t) => {
  test('o dono, sem contexto, falha ao ler a própria tabela', async () => {
    await expect(dono.query(`select * from ${t.tabela}`)).rejects.toThrow(SEM_CONTEXTO_OU_VAZIO);
  });

  test('o dono, com contexto, vê só a oficina do contexto', async () => {
    expect(await emTransacaoDesfeita(dono, OFICINA_A, (c) => oficinasVisiveis(c, t))).toEqual([
      OFICINA_A,
    ]);
    expect(await emTransacaoDesfeita(dono, OFICINA_B, (c) => oficinasVisiveis(c, t))).toEqual([
      OFICINA_B,
    ]);
  });

  test('é o FORCE que segura: sem ele, o mesmo dono lê as duas oficinas sem contexto', async () => {
    const semForce = await emTransacaoDesfeita(dono, null, async (c) => {
      await c.query(`alter table ${t.tabela} no force row level security`);
      return oficinasVisiveis(c, t);
    });
    expect(semForce).toEqual([OFICINA_A, OFICINA_B]);
    // A transação foi desfeita: o FORCE continua ligado.
    await expect(dono.query(`select * from ${t.tabela}`)).rejects.toThrow(SEM_CONTEXTO_OU_VAZIO);
  });
});

describe('Auditoria é só de inclusão: nem o dono do banco, nem superusuário', () => {
  const SO_INCLUSAO = /O registro de auditoria é só de inclusão/;

  test.each([
    ['altera', `update plataforma.auditoria set acao = 'APAGADA'`],
    ['apaga', `delete from plataforma.auditoria`],
    ['trunca', `truncate plataforma.auditoria`],
  ])('o dono das tabelas não %s, mesmo com o contexto da oficina', async (_verbo, comando) => {
    await expect(emTransacaoDesfeita(dono, OFICINA_A, (c) => c.query(comando))).rejects.toThrow(
      SO_INCLUSAO,
    );
  });

  test.each([
    ['altera', `update plataforma.auditoria set acao = 'APAGADA'`],
    ['apaga', `delete from plataforma.auditoria`],
    ['trunca', `truncate plataforma.auditoria`],
  ])('o superusuário, que ignora a RLS, também não %s', async (_verbo, comando) => {
    await expect(admin.query(comando)).rejects.toThrow(SO_INCLUSAO);
  });

  test('as linhas das duas oficinas continuam lá, intactas', async () => {
    const { rows } = await admin.query(
      `select empresa_id::text as oficina, acao from plataforma.auditoria
        where correlacao in ('c-a', 'c-b') order by 1`,
    );
    expect(rows).toEqual([
      { oficina: OFICINA_A, acao: 'CRIAR' },
      { oficina: OFICINA_B, acao: 'CRIAR' },
    ]);
  });

  test('incluir continua permitido à aplicação, dentro da própria oficina', async () => {
    const insercao = INSERCAO['plataforma.auditoria']!(OFICINA_A) as [string, unknown[]];
    const incluidas = await unidade.emTransacao(contextoDa(OFICINA_A), async (c) => {
      const resultado = await c.query(insercao[0], insercao[1]);
      return resultado.rowCount;
    });
    expect(incluidas).toBe(1);
  });
});

describe('Leitura de autenticação: o único uso global (USOS_GLOBAIS)', () => {
  let leitura: LeituraDeAutenticacao;

  beforeAll(() => {
    leitura = new LeituraDeAutenticacao(app, unidade);
  });

  test('acha o usuário pelo email sem contexto e devolve só o que o login precisa', async () => {
    const credencial = await leitura.porEmail('dono@oficina-a.jp');
    expect(credencial).toEqual({
      usuarioId: USUARIO_DA_A,
      empresaId: OFICINA_A,
      senhaHash: HASH_DE_TESTE,
      idioma: 'ja',
    });
    expect(Object.keys(credencial!).sort()).toEqual([
      'empresaId',
      'idioma',
      'senhaHash',
      'usuarioId',
    ]);
  });

  test('usuário sem idioma próprio herda o idioma padrão da oficina', async () => {
    expect(await leitura.porEmail('dono@oficina-b.jp')).toEqual({
      usuarioId: USUARIO_DA_B,
      empresaId: OFICINA_B,
      senhaHash: HASH_DE_TESTE,
      idioma: 'ja',
    });
    await admin.query(`update plataforma.empresa set idioma_padrao = 'pt-BR' where id = $1`, [
      OFICINA_B,
    ]);
    try {
      expect((await leitura.porEmail('dono@oficina-b.jp'))!.idioma).toBe('pt-BR');
    } finally {
      await admin.query(`update plataforma.empresa set idioma_padrao = 'ja' where id = $1`, [
        OFICINA_B,
      ]);
    }
  });

  test('o email é comparado sem diferença de caixa e sem espaço nas pontas', async () => {
    expect((await leitura.porEmail('  Dono@Oficina-A.JP '))!.usuarioId).toBe(USUARIO_DA_A);
  });

  test('email desconhecido devolve null, sem erro e sem tocar outra oficina', async () => {
    expect(await leitura.porEmail('ninguem@oficina.jp')).toBeNull();
    expect(await leitura.porEmail('')).toBeNull();
    expect(await leitura.porEmail(`' or '1'='1`)).toBeNull();
  });

  test('a busca é por igualdade: curinga não lista ninguém', async () => {
    expect(await leitura.porEmail('%')).toBeNull();
    expect(await leitura.porEmail('dono@%')).toBeNull();
    const { rows } = await app.query(`select * from plataforma.localizar_login('%')`);
    expect(rows).toEqual([]);
  });

  test('a leitura não deixa contexto na conexão: a consulta seguinte continua falhando', async () => {
    await leitura.porEmail('dono@oficina-a.jp');
    await expect(app.query('select * from plataforma.usuario')).rejects.toThrow(CONTEXTO_VAZIO);
  });

  test('fora da função declarada, a aplicação não acha usuário por email sem contexto', async () => {
    const pool = banco.comoAplicacao(1);
    try {
      await expect(
        pool.query(`select * from plataforma.usuario where email = 'dono@oficina-a.jp'`),
      ).rejects.toThrow(SEM_CONTEXTO);
      await expect(pool.query('select * from plataforma.usuario_login')).rejects.toThrow(
        /permission denied/,
      );
      const { rows } = await pool.query(
        `select * from plataforma.localizar_login('dono@oficina-a.jp')`,
      );
      // O que sai sem contexto: dois identificadores. Nem o hash, nem o email, nem o idioma.
      expect(rows).toEqual([{ usuario_id: USUARIO_DA_A, empresa_id: OFICINA_A }]);
      expect(Object.keys(rows[0]).sort()).toEqual([...USOS_GLOBAIS[0].devolve].sort());
    } finally {
      await pool.end();
    }
  });

  test('o worker não executa a leitura de autenticação', async () => {
    const worker = banco.comoPapel('oficina_worker', 1);
    try {
      await expect(
        worker.query(`select * from plataforma.localizar_login('dono@oficina-a.jp')`),
      ).rejects.toThrow(/permission denied for function localizar_login/);
    } finally {
      await worker.end();
    }
  });

  test('usuário criado e email alterado pela aplicação entram no índice de login na mesma transação', async () => {
    const email = `mecanico-${randomUUID()}@oficina-a.jp`;
    const novoEmail = `novo-${email}`;
    await unidade.emTransacao(contextoDa(OFICINA_A), (c) =>
      c.query(
        `insert into plataforma.usuario (empresa_id, email, senha_hash, papel) values ($1, $2, $3, 'mecanico')`,
        [OFICINA_A, email, HASH_DE_TESTE],
      ),
    );
    const criado = await leitura.porEmail(email);
    expect(criado).toMatchObject({ empresaId: OFICINA_A, idioma: 'pt-BR' });

    await unidade.emTransacao(contextoDa(OFICINA_A), (c) =>
      c.query(`update plataforma.usuario set email = $1 where email = $2`, [novoEmail, email]),
    );
    expect(await leitura.porEmail(email)).toBeNull();
    expect((await leitura.porEmail(novoEmail))!.usuarioId).toBe(criado!.usuarioId);

    // Desfeita a transação, o índice não guarda o usuário que não existe.
    const fantasma = `fantasma-${randomUUID()}@oficina-a.jp`;
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), async (c) => {
        await c.query(
          `insert into plataforma.usuario (empresa_id, email, senha_hash, papel) values ($1, $2, $3, 'mecanico')`,
          [OFICINA_A, fantasma, HASH_DE_TESTE],
        );
        throw new Error('desistiu');
      }),
    ).rejects.toThrow('desistiu');
    expect(await leitura.porEmail(fantasma)).toBeNull();
  });

  test('o mesmo email não entra em duas oficinas: o login por email seria ambíguo', async () => {
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_B), (c) =>
        c.query(
          `insert into plataforma.usuario (empresa_id, email, senha_hash, papel) values ($1, $2, $3, 'mecanico')`,
          [OFICINA_B, 'dono@oficina-a.jp', HASH_DE_TESTE],
        ),
      ),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe('alterado_em diz quando a linha mudou, e não quando nasceu', () => {
  const momentos = async (tabela: string, coluna: string, empresaId: string) => {
    const { rows } = await admin.query<{ criado: Date; alterado: Date }>(
      `select criado_em as criado, alterado_em as alterado from ${tabela} where ${coluna} = $1`,
      [empresaId],
    );
    return rows[0]!;
  };

  test.each([
    ['plataforma.empresa', 'id', "update plataforma.empresa set nome = 'Oficina A, renomeada'"],
    ['plataforma.usuario', 'empresa_id', "update plataforma.usuario set idioma = 'pt-BR'"],
  ])(
    '%s: alteração pela aplicação avança alterado_em e não toca criado_em',
    async (tabela, coluna, sql) => {
      const antes = await momentos(tabela, coluna, OFICINA_A);
      const daOutraAntes = await momentos(tabela, coluna, OFICINA_B);
      await unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql));
      const depois = await momentos(tabela, coluna, OFICINA_A);
      expect(depois.criado).toEqual(antes.criado);
      expect(depois.alterado.getTime()).toBeGreaterThan(antes.alterado.getTime());
      // Só a linha alterada: a da outra oficina fica como estava.
      expect(await momentos(tabela, coluna, OFICINA_B)).toEqual(daOutraAntes);
    },
  );

  test('plataforma.assinatura: quem grava é a borda de cobrança, e o gatilho vale para ela também', async () => {
    const antes = await momentos('plataforma.assinatura', 'empresa_id', OFICINA_B);
    await admin.query(
      "update plataforma.assinatura set situacao = 'INADIMPLENTE' where empresa_id = $1",
      [OFICINA_B],
    );
    const depois = await momentos('plataforma.assinatura', 'empresa_id', OFICINA_B);
    expect(depois.criado).toEqual(antes.criado);
    expect(depois.alterado.getTime()).toBeGreaterThan(antes.alterado.getTime());
  });

  test('a data que a aplicação mandar em alterado_em é ignorada: vale a do banco', async () => {
    await unidade.emTransacao(contextoDa(OFICINA_A), (c) =>
      c.query("update plataforma.empresa set alterado_em = '2001-01-01T00:00:00Z'"),
    );
    const { alterado } = await momentos('plataforma.empresa', 'id', OFICINA_A);
    expect(alterado.getFullYear()).toBeGreaterThan(2001);
  });
});

describe('Parâmetros da oficina: dinheiro inteiro, fuso fixo e domínios fechados', () => {
  const colunas = async (tabela: string): Promise<Record<string, string>> => {
    const { rows } = await admin.query<{ coluna: string; tipo: string }>(
      `select attname as coluna, format_type(atttypid, atttypmod) as tipo
         from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped`,
      [tabela],
    );
    return Object.fromEntries(rows.map((r) => [r.coluna, r.tipo]));
  };

  test('taxa-hora é inteiro de iene e alíquota é inteiro em pontos-base (RG-002, RG-003)', async () => {
    expect(await colunas('plataforma.empresa')).toMatchObject({
      taxa_hora_iene: 'integer',
      imposto_pontos_base: 'integer',
      shaken_janelas_dias: 'integer[]',
    });
  });

  test('taxa-hora com fração é recusada, não arredondada', async () => {
    await expect(
      admin.query(`update plataforma.empresa set taxa_hora_iene = $1 where id = $2`, [
        '8800.50',
        OFICINA_A,
      ]),
    ).rejects.toThrow(/invalid input syntax for type integer/);
  });

  const invalidos: [string, string, unknown][] = [
    ['fuso diferente de JST (RG-004)', 'fuso', 'America/Sao_Paulo'],
    ['taxa-hora zero', 'taxa_hora_iene', 0],
    ['taxa-hora negativa', 'taxa_hora_iene', -1],
    ['alíquota negativa', 'imposto_pontos_base', -1],
    ['alíquota acima de 100 %', 'imposto_pontos_base', 10001],
    ['modo de imposto desconhecido', 'imposto_modo', 'ISENTO'],
    ['arredondamento desconhecido', 'imposto_arredondamento', 'BANCARIO'],
    ['idioma desconhecido', 'idioma_padrao', 'en'],
    ['nome em branco', 'nome', '   '],
    ['janelas de shaken vazias', 'shaken_janelas_dias', '{}'],
    ['janela de shaken zero', 'shaken_janelas_dias', '{90,0}'],
    ['janela de shaken nula', 'shaken_janelas_dias', '{90,NULL}'],
  ];

  test.each(invalidos)('oficina recusa %s', async (_caso, coluna, valor) => {
    await expect(
      admin.query(`update plataforma.empresa set ${coluna} = $1 where id = $2`, [valor, OFICINA_A]),
    ).rejects.toThrow(/violates check constraint/);
  });

  test('a oficina aceita os dois modos de imposto e taxa-hora ainda não informada', async () => {
    await emTransacaoDesfeita(admin, null, async (c) => {
      for (const modo of ['UCHIZEI', 'SOTOZEI']) {
        await c.query(
          `update plataforma.empresa set imposto_modo = $1, taxa_hora_iene = null where id = $2`,
          [modo, OFICINA_A],
        );
      }
    });
  });

  test('assinatura aceita só ATIVA, INADIMPLENTE e CANCELADA (RG-013), uma por oficina', async () => {
    await emTransacaoDesfeita(admin, null, async (c) => {
      for (const situacao of ['ATIVA', 'INADIMPLENTE', 'CANCELADA']) {
        await c.query(`update plataforma.assinatura set situacao = $1 where empresa_id = $2`, [
          situacao,
          OFICINA_A,
        ]);
      }
    });
    await expect(
      admin.query(`update plataforma.assinatura set situacao = 'TESTE' where empresa_id = $1`, [
        OFICINA_A,
      ]),
    ).rejects.toThrow(/violates check constraint/);
    await expect(
      admin.query(
        `insert into plataforma.assinatura (empresa_id, situacao, referencia_externa)
         values ($1, 'ATIVA', 'sub_outra')`,
        [OFICINA_A],
      ),
    ).rejects.toThrow(/duplicate key/);
  });

  test('dado de oficina sem inquilino, ou de inquilino inexistente, não é gravado', async () => {
    const inserirUsuario = `insert into plataforma.usuario (empresa_id, email, senha_hash, papel) values ($1, 'x@y.jp', $2, 'dono')`;
    await expect(admin.query(inserirUsuario, [null, HASH_DE_TESTE])).rejects.toThrow(
      /null value in column "empresa_id"/,
    );
    await expect(admin.query(inserirUsuario, [randomUUID(), HASH_DE_TESTE])).rejects.toThrow(
      /foreign key/,
    );
    await expect(
      admin.query(
        `insert into plataforma.assinatura (empresa_id, situacao, referencia_externa)
         values ($1, 'ATIVA', 'sub_orfa')`,
        [randomUUID()],
      ),
    ).rejects.toThrow(/foreign key/);
    await expect(
      admin.query(
        `insert into plataforma.auditoria
           (empresa_id, autor_sistema, origem, requisito, entidade, entidade_id, acao, depois, correlacao)
         values ($1, 'teste', 'TAREFA', 'RG-001', 'plataforma.usuario', $1, 'CRIAR', '{}', 'c')`,
        [randomUUID()],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  test('usuário recusa email fora da forma minúscula e hash que não é argon2id', async () => {
    await expect(
      admin.query(`update plataforma.usuario set email = 'Dono@Oficina-A.jp' where id = $1`, [
        USUARIO_DA_A,
      ]),
    ).rejects.toThrow(/violates check constraint/);
    await expect(
      admin.query(`update plataforma.usuario set senha_hash = 'senha-em-claro' where id = $1`, [
        USUARIO_DA_A,
      ]),
    ).rejects.toThrow(/violates check constraint/);
  });
});
