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
import {
  ContextoDeEmpresa,
  ContextoInvalido,
  UnidadeDeTrabalho,
} from '../../src/banco/unidade-de-trabalho';
import { ehRequisito } from '../../src/comum/erro';
import {
  normalizarMotorizacao,
  normalizarPlaca,
  normalizarTelefone,
  normalizarTexto,
} from '../../src/comum/forma-normalizada';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { HASH_DE_TESTE, semearOficina } from './apoio/semeadura';

const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';
const USUARIO_DA_A = '0a000000-0000-4000-8000-0000000000a1';
const USUARIO_DA_B = '0b000000-0000-4000-8000-0000000000b1';
const CLIENTE_DA_A = '0a000000-0000-4000-8000-0000000000c1';
const OUTRO_CLIENTE_DA_A = '0a000000-0000-4000-8000-0000000000c2';
const CLIENTE_DA_B = '0b000000-0000-4000-8000-0000000000c1';
const VEICULO_DA_A = '0a000000-0000-4000-8000-0000000000d1';
const VEICULO_DA_B = '0b000000-0000-4000-8000-0000000000d1';
const MARCA_DA_A = '0a000000-0000-4000-8000-0000000000e1';
const MARCA_DA_B = '0b000000-0000-4000-8000-0000000000e1';
const MODELO_DA_A = '0a000000-0000-4000-8000-0000000000f1';
const MODELO_DA_B = '0b000000-0000-4000-8000-0000000000f1';
const MOTORIZACAO_DA_A = '0a000000-0000-4000-8000-000000000101';
const MOTORIZACAO_DA_B = '0b000000-0000-4000-8000-000000000101';
/** A marca e o modelo semeados de cada oficina, para modelo e motorização terem a quem se ligar. */
const MARCA_DE: Readonly<Record<string, string>> = {
  [OFICINA_A]: MARCA_DA_A,
  [OFICINA_B]: MARCA_DA_B,
};
const MODELO_DE: Readonly<Record<string, string>> = {
  [OFICINA_A]: MODELO_DA_A,
  [OFICINA_B]: MODELO_DA_B,
};
/** O cliente semeado de cada oficina, para o veículo ter a quem se ligar. */
const CLIENTE_DE: Readonly<Record<string, string>> = {
  [OFICINA_A]: CLIENTE_DA_A,
  [OFICINA_B]: CLIENTE_DA_B,
};

/**
 * As formas normalizadas são gravadas pela aplicação (a normalização de kana não existe no
 * PostgreSQL sem extensão). Aqui quem as calcula é a função de produção, e não um literal: o
 * índice único da placa só segura a RN-03-003 se for sobre o que ela devolve.
 */
const INSERIR_CLIENTE = `insert into oficina.cliente
    (id, empresa_id, nome, nome_normalizado, telefone, telefone_normalizado)
  values ($1, $2, $3, $4, $5, $6)`;
function cliente(
  id: string,
  empresaId: string,
  nome: string,
  telefone: string | null = null,
): [string, unknown[]] {
  return [
    INSERIR_CLIENTE,
    [
      id,
      empresaId,
      nome,
      normalizarTexto(nome),
      telefone,
      telefone === null ? null : normalizarTelefone(telefone),
    ],
  ];
}

/**
 * Migração 0009: o veículo aponta para o modelo — e, se tiver, para a motorização — do catálogo
 * da oficina. Sem o modelo dito, é o semeado da oficina; para oficina sem modelo semeado, um
 * identificador que não existe, e quem recusa é a chave.
 */
const INSERIR_VEICULO = `insert into oficina.veiculo
    (id, empresa_id, cliente_id, placa, placa_normalizada, modelo_id, motorizacao_id)
  values ($1, $2, $3, $4, $5, $6, $7)`;
/** A posição de cada valor em INSERIR_VEICULO, para o caso que troca um deles. */
const NO_VEICULO = { clienteId: 2, placaNormalizada: 4, modeloId: 5, motorizacaoId: 6 } as const;
function veiculo(
  id: string,
  empresaId: string,
  clienteId: string,
  placa: string,
  modeloId: string = MODELO_DE[empresaId] ?? randomUUID(),
  motorizacaoId: string | null = null,
): [string, unknown[]] {
  return [
    INSERIR_VEICULO,
    [id, empresaId, clienteId, placa, normalizarPlaca(placa), modeloId, motorizacaoId],
  ];
}

/** O catálogo da oficina (migração 0008). A forma normalizada é a da função de produção. */
function marca(id: string, empresaId: string, nome: string): [string, unknown[]] {
  return [
    `insert into oficina.marca (id, empresa_id, nome, nome_normalizado) values ($1, $2, $3, $4)`,
    [id, empresaId, nome, normalizarTexto(nome)],
  ];
}
function modelo(id: string, empresaId: string, marcaId: string, nome: string): [string, unknown[]] {
  return [
    `insert into oficina.modelo (id, empresa_id, marca_id, nome, nome_normalizado)
     values ($1, $2, $3, $4, $5)`,
    [id, empresaId, marcaId, nome, normalizarTexto(nome)],
  ];
}
function motorizacao(
  id: string,
  empresaId: string,
  modeloId: string,
  nome: string,
): [string, unknown[]] {
  return [
    `insert into oficina.motorizacao (id, empresa_id, modelo_id, nome, nome_normalizado)
     values ($1, $2, $3, $4, $5)`,
    [id, empresaId, modeloId, nome, normalizarMotorizacao(nome)],
  ];
}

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
  'oficina.cliente': (empresaId) => cliente(randomUUID(), empresaId, `Cliente ${randomUUID()}`),
  // Ligado ao cliente semeado da própria oficina: quando a gravação é recusada, quem recusa é a
  // política, e não a chave estrangeira.
  'oficina.veiculo': (empresaId) =>
    veiculo(randomUUID(), empresaId, CLIENTE_DE[empresaId] ?? randomUUID(), `仮 ${randomUUID()}`),
  'oficina.marca': (empresaId) => marca(randomUUID(), empresaId, `Marca ${randomUUID()}`),
  // Ligados à marca e ao modelo semeados da própria oficina, pelo mesmo motivo do veículo: quando
  // a gravação é recusada, quem recusa é a política, e não a chave estrangeira.
  'oficina.modelo': (empresaId) =>
    modelo(randomUUID(), empresaId, MARCA_DE[empresaId] ?? randomUUID(), `Modelo ${randomUUID()}`),
  'oficina.motorizacao': (empresaId) =>
    motorizacao(randomUUID(), empresaId, MODELO_DE[empresaId] ?? randomUUID(), randomUUID()),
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

/** Tabela, ENABLE e FORCE numa linha de texto: a comparação mostra qual tabela ficou sem qual. */
const estadoDaRls = (
  linhas: readonly { tabela: string; habilitada: boolean; forcada: boolean }[],
): string[] => linhas.map((l) => `${l.tabela}:${String(l.habilitada)}:${String(l.forcada)}`);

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
  for (const [sql, valores] of [
    cliente(CLIENTE_DA_A, OFICINA_A, 'Gustavo Silva', '090-1234-5678'),
    cliente(OUTRO_CLIENTE_DA_A, OFICINA_A, '鈴木一郎'),
    cliente(CLIENTE_DA_B, OFICINA_B, '山田太郎', '(03) 1234ー5678'),
    // O catálogo antes do veículo, que aponta para o modelo (migração 0009).
    marca(MARCA_DA_A, OFICINA_A, 'Toyota'),
    marca(MARCA_DA_B, OFICINA_B, 'Honda'),
    modelo(MODELO_DA_A, OFICINA_A, MARCA_DA_A, 'Corolla'),
    modelo(MODELO_DA_B, OFICINA_B, MARCA_DA_B, 'N-BOX'),
    motorizacao(MOTORIZACAO_DA_A, OFICINA_A, MODELO_DA_A, '1.8 híbrido'),
    motorizacao(MOTORIZACAO_DA_B, OFICINA_B, MODELO_DA_B, '660 turbo'),
    veiculo(VEICULO_DA_A, OFICINA_A, CLIENTE_DA_A, '品川 300 あ 12-34'),
    veiculo(VEICULO_DA_B, OFICINA_B, CLIENTE_DA_B, '袖ヶ浦 300 さ 56-78'),
  ]) {
    await admin.query(sql, valores);
  }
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

  test.each([
    ['oficina.cliente', CLIENTE_DA_A, CLIENTE_DA_B, "observacao = 'prefere LINE'"],
    ['oficina.veiculo', VEICULO_DA_A, VEICULO_DA_B, 'quilometragem = 82000'],
  ])(
    '%s: alteração pela aplicação avança alterado_em da linha alterada e não toca criado_em',
    async (tabela, daA, daB, mudanca) => {
      const momentosDe = async (id: string) => {
        const { rows } = await admin.query<{ criado: Date; alterado: Date }>(
          `select criado_em as criado, alterado_em as alterado from ${tabela} where id = $1`,
          [id],
        );
        return rows[0]!;
      };
      const antes = await momentosDe(daA);
      const daOutraAntes = await momentosDe(daB);
      const alteradas = await unidade.emTransacao(contextoDa(OFICINA_A), async (c) => {
        const resultado = await c.query(`update ${tabela} set ${mudanca} where id = $1`, [daA]);
        return resultado.rowCount;
      });
      expect(alteradas).toBe(1);
      const depois = await momentosDe(daA);
      expect(depois.criado).toEqual(antes.criado);
      expect(depois.alterado.getTime()).toBeGreaterThan(antes.alterado.getTime());
      expect(await momentosDe(daB)).toEqual(daOutraAntes);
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

/**
 * CAD-1, migração 0004 — a RG-001 furada POR DENTRO.
 *
 * A política isola linha por linha, mas não vê para onde uma chave estrangeira aponta: a
 * conferência de integridade referencial do PostgreSQL roda como o dono da tabela e ignora a RLS,
 * mesmo com FORCE. Chave só em cliente_id aceitaria veículo da oficina A ligado a cliente da B
 * sem política nenhuma ser violada. Quem impede é a chave composta (empresa_id, cliente_id)
 * contra a restrição única (empresa_id, id) de oficina.cliente.
 */
describe('Veículo só se liga a cliente da mesma oficina: chave estrangeira composta', () => {
  const CHAVE = /violates foreign key constraint "veiculo_cliente_da_mesma_oficina"/;

  test('as chaves estrangeiras do veículo são a da oficina e as três compostas — nenhuma só em cliente_id, em modelo_id ou em motorizacao_id', async () => {
    const { rows } = await admin.query(
      `select conname::text as nome, confrelid::regclass::text as alvo,
              confdeltype::text as ao_apagar, confupdtype::text as ao_alterar,
              condeferrable as adiavel,
              (select array_agg(a.attname::text order by k.ord)
                 from unnest(conkey) with ordinality k(num, ord)
                 join pg_attribute a on a.attrelid = conrelid and a.attnum = k.num) as colunas,
              (select array_agg(a.attname::text order by k.ord)
                 from unnest(confkey) with ordinality k(num, ord)
                 join pg_attribute a on a.attrelid = confrelid and a.attnum = k.num) as colunas_do_alvo
         from pg_constraint
        where conrelid = 'oficina.veiculo'::regclass and contype = 'f'
        order by 1`,
    );
    expect(rows).toEqual([
      {
        nome: 'veiculo_cliente_da_mesma_oficina',
        alvo: 'oficina.cliente',
        // 'a' é NO ACTION: mexer no cliente não propaga para o veículo (cascata moveria ou
        // apagaria veículo sem passar pela política dele), e a conferência não é adiada.
        ao_apagar: 'a',
        ao_alterar: 'a',
        adiavel: false,
        colunas: ['empresa_id', 'cliente_id'],
        colunas_do_alvo: ['empresa_id', 'id'],
      },
      {
        nome: 'veiculo_empresa_id_fkey',
        alvo: 'plataforma.empresa',
        ao_apagar: 'a',
        ao_alterar: 'a',
        adiavel: false,
        colunas: ['empresa_id'],
        colunas_do_alvo: ['id'],
      },
      // Migração 0009 (RN-10-004 [INVIOLÁVEL]): as duas carregam a oficina.
      {
        nome: 'veiculo_modelo_da_mesma_oficina',
        alvo: 'oficina.modelo',
        ao_apagar: 'a',
        ao_alterar: 'a',
        adiavel: false,
        colunas: ['empresa_id', 'modelo_id'],
        colunas_do_alvo: ['empresa_id', 'id'],
      },
      // E esta carrega também o modelo: a motorização tem de ser do modelo do veículo.
      {
        nome: 'veiculo_motorizacao_do_mesmo_modelo',
        alvo: 'oficina.motorizacao',
        ao_apagar: 'a',
        ao_alterar: 'a',
        adiavel: false,
        colunas: ['empresa_id', 'modelo_id', 'motorizacao_id'],
        colunas_do_alvo: ['empresa_id', 'modelo_id', 'id'],
      },
    ]);
  });

  test('a oficina A não cadastra veículo ligado a cliente da B', async () => {
    const antes = await totalVistoPeloAdmin('oficina.veiculo');
    const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_B, '品川 500 た 11-11');
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toThrow(CHAVE);
    expect(await totalVistoPeloAdmin('oficina.veiculo')).toBe(antes);
  });

  test('trocar o cliente do veículo (RN-03-012) aceita cliente da mesma oficina e recusa o da outra', async () => {
    const trocar = (clienteId: string) =>
      unidade.emTransacao(contextoDa(OFICINA_A), async (c) => {
        const resultado = await c.query(
          'update oficina.veiculo set cliente_id = $1 where id = $2',
          [clienteId, VEICULO_DA_A],
        );
        return resultado.rowCount;
      });
    const clienteAtual = async () =>
      (await admin.query('select cliente_id from oficina.veiculo where id = $1', [VEICULO_DA_A]))
        .rows[0].cliente_id;

    expect(await trocar(OUTRO_CLIENTE_DA_A)).toBe(1);
    expect(await clienteAtual()).toBe(OUTRO_CLIENTE_DA_A);
    await expect(trocar(CLIENTE_DA_B)).rejects.toThrow(CHAVE);
    expect(await clienteAtual()).toBe(OUTRO_CLIENTE_DA_A);
    expect(await trocar(CLIENTE_DA_A)).toBe(1);
  });

  test('é a chave, e não a política, que recusa: o superusuário, que ignora a RLS, também não liga', async () => {
    const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_B, '品川 500 た 22-22');
    await expect(admin.query(sql, valores)).rejects.toThrow(CHAVE);
    await expect(
      admin.query('update oficina.veiculo set cliente_id = $1 where id = $2', [
        CLIENTE_DA_B,
        VEICULO_DA_A,
      ]),
    ).rejects.toThrow(CHAVE);
  });

  test('cliente inexistente e veículo sem cliente são recusados (RN-03-002)', async () => {
    const [sql, valores] = veiculo(randomUUID(), OFICINA_A, randomUUID(), '品川 500 た 33-33');
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toThrow(CHAVE);
    valores[NO_VEICULO.clienteId] = null;
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toThrow(/null value in column "cliente_id"/);
  });

  test('é a chave composta que segura: com chave só em cliente_id, a mesma ligação cruzada entra, debaixo da política', async () => {
    // O dono troca a chave composta pela simples numa transação desfeita, e grava com o contexto
    // da oficina A, debaixo do FORCE: a política aceita a linha (é da A) e a conferência da
    // chave acha o cliente da B, porque ela não passa pela RLS.
    const cruzado = await emTransacaoDesfeita(dono, OFICINA_A, async (c) => {
      await c.query(
        `alter table oficina.veiculo
           drop constraint veiculo_cliente_da_mesma_oficina,
           add constraint so_cliente_id foreign key (cliente_id) references oficina.cliente (id)`,
      );
      const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_B, '品川 500 た 44-44');
      await c.query(sql, valores);
      const { rows } = await c.query(
        `select empresa_id::text as oficina, cliente_id::text as cliente
           from oficina.veiculo where placa = '品川 500 た 44-44'`,
      );
      return rows;
    });
    expect(cruzado).toEqual([{ oficina: OFICINA_A, cliente: CLIENTE_DA_B }]);
    // Desfeita a transação, a chave composta continua lá e a linha cruzada não ficou.
    const { rows } = await admin.query(
      `select count(*)::int as cruzados
         from oficina.veiculo v join oficina.cliente c on c.id = v.cliente_id
        where c.empresa_id <> v.empresa_id`,
    );
    expect(rows).toEqual([{ cruzados: 0 }]);
  });
});

/**
 * Migração 0009 (RN-10-004 [INVIOLÁVEL]): o veículo aponta para o modelo por chave que carrega a
 * oficina, e para a motorização por chave que carrega a oficina E o modelo. As duas entraram por
 * ALTER TABLE, pelo caminho do ADR-0034; aqui se afirma o que elas recusam depois de postas.
 */
describe('Veículo só se liga a modelo da mesma oficina, e a motorização do mesmo modelo', () => {
  const DO_MODELO = 'veiculo_modelo_da_mesma_oficina';
  const DA_MOTORIZACAO = 'veiculo_motorizacao_do_mesmo_modelo';
  const FIT_DA_B = '0b000000-0000-4000-8000-0000000000f2';
  const MOTOR_DO_FIT = '0b000000-0000-4000-8000-000000000102';

  /** Tenta dentro de um ponto de salvamento e diz o que o banco respondeu. */
  async function tentar(c: PoolClient, sql: string, valores: unknown[]): Promise<unknown> {
    await c.query('savepoint tentativa');
    try {
      const { rowCount } = await c.query(sql, valores);
      await c.query('rollback to savepoint tentativa');
      return { gravou: rowCount };
    } catch (erro) {
      await c.query('rollback to savepoint tentativa');
      const { code, constraint, column } = erro as Record<string, unknown>;
      return { code, ...(constraint === undefined ? { column } : { constraint }) };
    }
  }
  const RECUSA_DO_MODELO = { code: '23503', constraint: DO_MODELO };
  const RECUSA_DA_MOTORIZACAO = { code: '23503', constraint: DA_MOTORIZACAO };

  test('as duas chaves estão validadas, e as três tabelas continuam com ENABLE e FORCE', async () => {
    const { rows: chaves } = await admin.query(
      `select conname::text as nome, convalidated as validada from pg_constraint
        where conrelid = 'oficina.veiculo'::regclass and conname = any($1) order by 1`,
      [[DO_MODELO, DA_MOTORIZACAO]],
    );
    expect(chaves).toEqual([
      { nome: DO_MODELO, validada: true },
      { nome: DA_MOTORIZACAO, validada: true },
    ]);
    const { rows: rls } = await admin.query(
      `select oid::regclass::text as tabela, relrowsecurity as habilitada,
              relforcerowsecurity as forcada
         from pg_class
        where oid in ('oficina.veiculo'::regclass, 'oficina.modelo'::regclass,
                      'oficina.motorizacao'::regclass)
        order by 1`,
    );
    expect(estadoDaRls(rls)).toEqual([
      'oficina.modelo:true:true',
      'oficina.motorizacao:true:true',
      'oficina.veiculo:true:true',
    ]);
  });

  test('a oficina A não cadastra veículo ligado a modelo da B', async () => {
    const antes = await totalVistoPeloAdmin('oficina.veiculo');
    const [sql, valores] = veiculo(
      randomUUID(),
      OFICINA_A,
      CLIENTE_DA_A,
      '品川 501 た 11-11',
      MODELO_DA_B,
    );
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toMatchObject(RECUSA_DO_MODELO);
    expect(await totalVistoPeloAdmin('oficina.veiculo')).toBe(antes);
  });

  test('é a chave, e não a política, que recusa: o superusuário, que ignora a RLS, também não liga', async () => {
    const [sql, valores] = veiculo(
      randomUUID(),
      OFICINA_A,
      CLIENTE_DA_A,
      '品川 501 た 22-22',
      MODELO_DA_B,
    );
    await expect(admin.query(sql, valores)).rejects.toMatchObject(RECUSA_DO_MODELO);
    await expect(
      admin.query('update oficina.veiculo set modelo_id = $1 where id = $2', [
        MODELO_DA_B,
        VEICULO_DA_A,
      ]),
    ).rejects.toMatchObject(RECUSA_DO_MODELO);
  });

  test('modelo inexistente e veículo sem modelo são recusados; não há valor padrão que os deixe entrar (RN-10-014, RN-10-020)', async () => {
    const [sql, valores] = veiculo(
      randomUUID(),
      OFICINA_A,
      CLIENTE_DA_A,
      '品川 501 た 33-33',
      randomUUID(),
    );
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toMatchObject(RECUSA_DO_MODELO);
    valores[NO_VEICULO.modeloId] = null;
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toMatchObject({ code: '23502', column: 'modelo_id' });
    // Sem citar a coluna, como faria um insert escrito antes da 0009.
    await expect(
      admin.query(
        `insert into oficina.veiculo (empresa_id, cliente_id, placa, placa_normalizada)
         values ($1, $2, '品川 501 た 44-44', '品川501た4444')`,
        [OFICINA_A, CLIENTE_DA_A],
      ),
    ).rejects.toMatchObject({ code: '23502', column: 'modelo_id' });
    await expect(
      admin.query('update oficina.veiculo set modelo_id = null where id = $1', [VEICULO_DA_A]),
    ).rejects.toMatchObject({ code: '23502', column: 'modelo_id' });
    const { rows } = await admin.query(
      `select column_default as padrao from information_schema.columns
        where table_schema = 'oficina' and table_name = 'veiculo'
          and column_name in ('modelo_id', 'motorizacao_id')`,
    );
    expect(rows).toEqual([{ padrao: null }, { padrao: null }]);
  });

  /**
   * Na oficina B: Honda, com o N-BOX (semeado, com a "660 turbo") e um Fit criado aqui, com a
   * "1.5". Tudo dentro de uma transação desfeita, como a aplicação e depois como o superusuário.
   */
  async function comOFit<T>(pool: Pool, trabalho: (c: PoolClient) => Promise<T>): Promise<T> {
    return emTransacaoDesfeita(pool, pool === admin ? null : OFICINA_B, async (c) => {
      await c.query(...modelo(FIT_DA_B, OFICINA_B, MARCA_DA_B, 'Fit'));
      await c.query(...motorizacao(MOTOR_DO_FIT, OFICINA_B, FIT_DA_B, '1.5'));
      return trabalho(c);
    });
  }
  const daB = (modeloId: string, motorizacaoId: string | null): [string, unknown[]] =>
    veiculo(randomUUID(), OFICINA_B, CLIENTE_DA_B, `仮 ${randomUUID()}`, modeloId, motorizacaoId);

  // DOC-10 §5, com o nome que tem lá. RN-10-004 [INVIOLÁVEL].
  test.each([
    ['a aplicação', () => app],
    ['o superusuário, que ignora a RLS', () => admin],
  ])('motorização de outro modelo é recusada pelo banco — %s', async (_quem, pool) => {
    const respostas = await comOFit(pool(), async (c) => ({
      // Dado a motorização "660 turbo" do modelo "N-BOX"; quando se grava um veículo do modelo
      // "Fit" apontando para essa motorização.
      fitComMotorDoNBox: await tentar(c, ...daB(FIT_DA_B, MOTORIZACAO_DA_B)),
      nBoxComMotorDoFit: await tentar(c, ...daB(MODELO_DA_B, MOTOR_DO_FIT)),
      // O controle: cada modelo com a motorização dele entra.
      fitComMotorDoFit: await tentar(c, ...daB(FIT_DA_B, MOTOR_DO_FIT)),
      nBoxComMotorDoNBox: await tentar(c, ...daB(MODELO_DA_B, MOTORIZACAO_DA_B)),
      // Motorização de outra oficina, e motorização que não existe.
      comMotorDaOficinaA: await tentar(c, ...daB(MODELO_DA_B, MOTORIZACAO_DA_A)),
      comMotorInexistente: await tentar(c, ...daB(MODELO_DA_B, randomUUID())),
    }));
    expect(respostas).toEqual({
      fitComMotorDoNBox: RECUSA_DA_MOTORIZACAO,
      nBoxComMotorDoFit: RECUSA_DA_MOTORIZACAO,
      fitComMotorDoFit: { gravou: 1 },
      nBoxComMotorDoNBox: { gravou: 1 },
      comMotorDaOficinaA: RECUSA_DA_MOTORIZACAO,
      comMotorInexistente: RECUSA_DA_MOTORIZACAO,
    });
  });

  test('veículo sem motorização entra: a chave não confere coluna nula (RN-10-014)', async () => {
    const respostas = await comOFit(app, async (c) => [
      await tentar(c, ...daB(FIT_DA_B, null)),
      await tentar(c, ...daB(MODELO_DA_B, null)),
    ]);
    expect(respostas).toEqual([{ gravou: 1 }, { gravou: 1 }]);
  });

  /**
   * O foco de revisão 1 do plano, no banco: o veículo do N-BOX com a "660 turbo" não muda de
   * modelo levando a motorização antiga. Quem troca o modelo grava as duas colunas juntas.
   */
  test('trocar só o modelo de um veículo que tem motorização é recusado; trocar os dois juntos, ou limpar a motorização junto, entra', async () => {
    const respostas = await comOFit(app, async (c) => {
      const [sql, valores] = daB(MODELO_DA_B, MOTORIZACAO_DA_B);
      await c.query(sql, valores);
      const id = valores[0];
      return {
        soOModelo: await tentar(c, 'update oficina.veiculo set modelo_id = $1 where id = $2', [
          FIT_DA_B,
          id,
        ]),
        osDoisJuntos: await tentar(
          c,
          'update oficina.veiculo set modelo_id = $1, motorizacao_id = $2 where id = $3',
          [FIT_DA_B, MOTOR_DO_FIT, id],
        ),
        modeloNovoSemMotorizacao: await tentar(
          c,
          'update oficina.veiculo set modelo_id = $1, motorizacao_id = null where id = $2',
          [FIT_DA_B, id],
        ),
      };
    });
    expect(respostas).toEqual({
      soOModelo: RECUSA_DA_MOTORIZACAO,
      osDoisJuntos: { gravou: 1 },
      modeloNovoSemMotorizacao: { gravou: 1 },
    });
  });

  test('é a chave composta que segura: com chave só em modelo_id, a mesma ligação cruzada entra, debaixo da política', async () => {
    const cruzado = await emTransacaoDesfeita(dono, OFICINA_A, async (c) => {
      await c.query(
        `alter table oficina.veiculo
           drop constraint ${DO_MODELO},
           add constraint so_modelo_id foreign key (modelo_id) references oficina.modelo (id)`,
      );
      const [sql, valores] = veiculo(
        randomUUID(),
        OFICINA_A,
        CLIENTE_DA_A,
        '品川 501 た 55-55',
        MODELO_DA_B,
      );
      await c.query(sql, valores);
      const { rows } = await c.query(
        `select empresa_id::text as oficina, modelo_id::text as modelo
           from oficina.veiculo where placa = '品川 501 た 55-55'`,
      );
      return rows;
    });
    expect(cruzado).toEqual([{ oficina: OFICINA_A, modelo: MODELO_DA_B }]);
    // Desfeita a transação, a chave composta continua lá e a linha cruzada não ficou.
    const { rows } = await admin.query(
      `select (select count(*)::int from oficina.veiculo v
                 join oficina.modelo m on m.id = v.modelo_id
                where m.empresa_id <> v.empresa_id) as cruzados,
              (select count(*)::int from pg_constraint
                where conrelid = 'oficina.veiculo'::regclass and conname = $1) as chave`,
      [DO_MODELO],
    );
    expect(rows).toEqual([{ cruzados: 0, chave: 1 }]);
  });

  test('o índice dos veículos de um modelo é por oficina e modelo', async () => {
    const { rows } = await admin.query(
      `select pg_get_indexdef('oficina.veiculo_por_modelo'::regclass) as definicao`,
    );
    expect(rows).toEqual([
      {
        definicao:
          'CREATE INDEX veiculo_por_modelo ON oficina.veiculo USING btree (empresa_id, modelo_id)',
      },
    ]);
  });
});

/**
 * O que a forma normalizada da placa NUNCA contém, um a um: todo espaço, todo traço de pontuação
 * (categoria Pd), o sinal de menos, ・ e ー com as formas de meia largura, o ヶ pequeno (dobrado
 * em ケ) e a letra latina minúscula. A restrição veiculo_placa_normalizada_na_forma recusa cada
 * um deles: é o piso que impede a placa crua de ser gravada na coluna do índice único.
 *
 * No módulo, e não dentro do bloco da placa: as restrições do catálogo de marcas e modelos
 * (migração 0008) partem desta mesma lista.
 */
const NUNCA_NA_FORMA: number[] = [
  // Espaço, como o \s do JavaScript.
  ...[0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f],
  ...Array.from({ length: 11 }, (_, n) => 0x2000 + n),
  ...[0x3000, 0xfeff],
  // Traço de pontuação (Pd).
  ...[0x2d, 0x58a, 0x5be, 0x1400, 0x1806, 0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015],
  ...[0x2e17, 0x2e1a, 0x2e3a, 0x2e3b, 0x2e40, 0x2e5d, 0x301c, 0x3030, 0x30a0],
  ...[0xfe31, 0xfe32, 0xfe58, 0xfe63, 0xff0d, 0x10d6e, 0x10ead],
  // Menos matemático, ・, ー, as formas de meia largura dos dois, e o ヶ pequeno.
  ...[0x2212, 0x30fb, 0x30fc, 0xff65, 0xff70, 0x30f6],
  // Letra latina minúscula.
  ...Array.from({ length: 26 }, (_, n) => 0x61 + n),
];
const nomeDe = (ponto: number) => `U+${ponto.toString(16).toUpperCase().padStart(4, '0')}`;

/** As formas de largura total do ASCII, de ！ a ～: o que o teclado japonês produz em modo 全角. */
const LARGURA_TOTAL = Array.from({ length: 0xff5e - 0xff01 + 1 }, (_, n) => 0xff01 + n);
/** A pontuação e o kana de meia largura, de ｡ a ﾟ: o que ele produz em modo 半角カナ. */
const MEIA_LARGURA = Array.from({ length: 0xff9f - 0xff61 + 1 }, (_, n) => 0xff61 + n);
/**
 * Migração 0009: o piso da placa passa a recusar também as duas faixas. Conjunto, e não soma: a
 * lista já tinha U+FF0D, U+FF65 e U+FF70, que caem nelas. O hiragana NÃO entra: na placa ele é
 * identificador, e normalizarPlaca não o dobra.
 */
const NUNCA_NA_PLACA: number[] = [
  ...new Set([...NUNCA_NA_FORMA, ...LARGURA_TOTAL, ...MEIA_LARGURA]),
];

/**
 * Foco de revisão 5 — placa repetida por concorrência (RN-03-003 [INVIOLÁVEL]).
 *
 * Dois cadastros simultâneos da mesma placa passam juntos pela conferência em aplicação: nenhum
 * enxerga a linha do outro antes do commit. Só o índice único segura, e só se for sobre a forma
 * normalizada — as duas grafias abaixo são textos diferentes e a mesma placa.
 */
describe('Placa única por oficina, pela forma normalizada', () => {
  const INDICE = /duplicate key value violates unique constraint "veiculo_placa_unica_por_oficina"/;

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
      // Dá a vez ao laço de eventos, para a tentativa que já terminou ser vista aqui.
      await new Promise((resolver) => setImmediate(resolver));
      if (terminou) {
        throw new Error(
          'A segunda inserção terminou sem esperar a primeira: nada segurou a placa repetida',
        );
      }
      if (Date.now() > limite) throw new Error('A segunda inserção não chegou à trava');
    }
  }

  /**
   * Duas transações da oficina A, abertas ao mesmo tempo em conexões diferentes, como oficina_app.
   * As duas fazem a conferência em aplicação e não acham nada; a primeira grava e NÃO confirma; a
   * segunda grava a outra grafia e fica parada no índice; `desfecho` decide a primeira.
   */
  async function corrida(
    primeiraPlaca: string,
    segundaPlaca: string,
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
      for (const [conexao, placa] of [
        [primeira, primeiraPlaca],
        [segunda, segundaPlaca],
      ] as const) {
        const jaExiste = await conexao.query(
          'select 1 from oficina.veiculo where placa_normalizada = $1',
          [normalizarPlaca(placa)],
        );
        expect(jaExiste.rowCount).toBe(0);
      }
      const [sql1, valores1] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, primeiraPlaca);
      await primeira.query(sql1, valores1);

      const { rows } = await segunda.query<{ pid: number }>('select pg_backend_pid() as pid');
      const [sql2, valores2] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, segundaPlaca);
      const tentativa = segunda.query(sql2, valores2).then(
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

  const gravadas = async (placa: string): Promise<string[]> => {
    const { rows } = await admin.query<{ placa: string }>(
      `select placa from oficina.veiculo where empresa_id = $1 and placa_normalizada = $2
        order by 1`,
      [OFICINA_A, normalizarPlaca(placa)],
    );
    return rows.map((linha) => linha.placa);
  };

  test('o índice único é sobre (empresa_id, placa_normalizada), inteiro, e nenhum outro índice único toca a placa', async () => {
    const { rows } = await admin.query(
      `select i.indexrelid::regclass::text as indice, i.indpred is not null as parcial,
              (select array_agg(a.attname::text order by k.ord)
                 from unnest(i.indkey::int2[]) with ordinality k(num, ord)
                 join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.num) as colunas
         from pg_index i
        where i.indrelid = 'oficina.veiculo'::regclass and i.indisunique
        order by 1`,
    );
    expect(rows).toEqual([
      {
        indice: 'oficina.veiculo_empresa_id_id_key',
        parcial: false,
        colunas: ['empresa_id', 'id'],
      },
      { indice: 'oficina.veiculo_pkey', parcial: false, colunas: ['id'] },
      {
        indice: 'oficina.veiculo_placa_unica_por_oficina',
        parcial: false,
        colunas: ['empresa_id', 'placa_normalizada'],
      },
    ]);
  });

  test('dois cadastros simultâneos da mesma placa, escrita de dois jeitos: um grava, o outro é recusado pelo índice', async () => {
    const [umaGrafia, outraGrafia] = ['品川 301 あ 12-34', '品川301あ1234'];
    // A premissa: textos diferentes, a mesma placa. Índice sobre a coluna crua deixaria os dois.
    expect(umaGrafia).not.toBe(outraGrafia);
    expect(normalizarPlaca(umaGrafia)).toBe(normalizarPlaca(outraGrafia));

    const resultado = await corrida(umaGrafia, outraGrafia, 'commit');

    expect(resultado).toBeInstanceOf(Error);
    expect((resultado as Error).message).toMatch(INDICE);
    expect(resultado).toMatchObject({
      code: '23505',
      constraint: 'veiculo_placa_unica_por_oficina',
    });
    expect(await gravadas(umaGrafia)).toEqual([umaGrafia]);
  });

  test('o controle: se o primeiro cadastro desiste, o segundo grava — o índice não recusa à toa', async () => {
    const [umaGrafia, outraGrafia] = ['品川 302 あ ・・12', '品川 302 あ 12'];
    expect(normalizarPlaca(umaGrafia)).toBe(normalizarPlaca(outraGrafia));
    expect(await corrida(umaGrafia, outraGrafia, 'rollback')).toBe('gravou');
    expect(await gravadas(umaGrafia)).toEqual([outraGrafia]);
  });

  test.each([
    ['travessão do teclado japonês', '品川300あ12―34'],
    ['largura total', '品川３００あ１２－３４'],
    ['sem separador', '品川300あ1234'],
  ])('em sequência também: %s é a placa que já existe', async (_caso, placa) => {
    // O veículo semeado da oficina A tem a placa "品川 300 あ 12-34".
    const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, placa);
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toThrow(INDICE);
  });

  test('as duas grafias de 袖ケ浦 são a mesma placa', async () => {
    // O veículo semeado da oficina B tem a placa "袖ヶ浦 300 さ 56-78", com o ヶ pequeno.
    const [sql, valores] = veiculo(randomUUID(), OFICINA_B, CLIENTE_DA_B, '袖ケ浦 300 さ 56-78');
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_B), (c) => c.query(sql, valores)),
    ).rejects.toThrow(INDICE);
  });

  test('hiragana e katakana não são igualados na placa: あ e ア são placas diferentes', async () => {
    await emTransacaoDesfeita(app, OFICINA_A, async (c) => {
      const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, '品川 300 ア 12-34');
      expect((await c.query(sql, valores)).rowCount).toBe(1);
    });
  });

  test('a mesma placa em outra oficina é aceita: a unicidade é dentro da oficina', async () => {
    await emTransacaoDesfeita(app, OFICINA_B, async (c) => {
      const [sql, valores] = veiculo(randomUUID(), OFICINA_B, CLIENTE_DA_B, '品川 300 あ 12-34');
      expect((await c.query(sql, valores)).rowCount).toBe(1);
    });
  });

  test('a placa de veículo arquivado continua ocupada', async () => {
    await emTransacaoDesfeita(app, OFICINA_A, async (c) => {
      const arquivados = await c.query(
        'update oficina.veiculo set arquivado = true where id = $1',
        [VEICULO_DA_A],
      );
      expect(arquivados.rowCount).toBe(1);
      const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, '品川300あ1234');
      await expect(c.query(sql, valores)).rejects.toThrow(INDICE);
    });
  });

  test('placa cuja forma normalizada é vazia não entra no índice como texto vazio (RN-03-002)', async () => {
    expect(normalizarPlaca('・・')).toBe('');
    const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, '・・');
    await expect(
      unidade.emTransacao(contextoDa(OFICINA_A), (c) => c.query(sql, valores)),
    ).rejects.toThrow(/violates check constraint "veiculo_placa_normalizada_preenchida"/);
  });

  /**
   * Fecha a classe. A normalização tira espaço e traço POR CLASSE (\s e \p{Pd}); a restrição do
   * banco e a lista acima são POR PONTO DE CÓDIGO. Este caso afirma que as duas dizem o mesmo no
   * Unicode que o Node em execução conhece.
   *
   * SE ESTE CASO FALHAR depois de uma atualização do Node: o Unicode ganhou um espaço ou um
   * traço. Não é defeito de quem atualizou, e a saída é barata —
   *   1. acrescente o ponto de código à lista NUNCA_NA_FORMA, acima;
   *   2. escreva uma migração NOVA que troque a restrição veiculo_placa_normalizada_na_forma por
   *      uma com o caractere a mais (drop constraint + add constraint, numa instrução só; é CHECK,
   *      e passa para o dono do banco sobre tabela povoada).
   * A migração 0004 NÃO se edita: o migrador recusa migração aplicada que mudou de conteúdo.
   * Enquanto isso não for feito, nada quebra em produção: a restrição só fica atrás da
   * normalização, e nunca recusa forma legítima.
   */
  test('todo espaço (\\s) e todo traço de pontuação (\\p{Pd}) que este Node conhece está na lista', () => {
    const daClasse: number[] = [];
    for (let ponto = 0; ponto <= 0x10ffff; ponto += 1) {
      if (ponto >= 0xd800 && ponto <= 0xdfff) continue;
      if (/[\s\p{Pd}]/u.test(String.fromCodePoint(ponto))) daClasse.push(ponto);
    }
    const naLista = new Set(NUNCA_NA_FORMA);
    expect(
      daClasse.filter((ponto) => !naLista.has(ponto)).map(nomeDe),
      `fora da lista, no Unicode ${process.versions.unicode} do Node ${process.version}`,
    ).toEqual([]);
    // E a classe não está vazia por engano de expressão: o hífen e o espaço comum estão nela.
    expect(daClasse).toEqual(expect.arrayContaining([0x20, 0x2d, 0x3000, 0x2015]));
  });

  test('a premissa: normalizarPlaca não produz nenhum desses caracteres, com o Unicode inteiro varrido', () => {
    const produzidos = new Set<number>();
    for (let ponto = 0; ponto <= 0x10ffff; ponto += 1) {
      if (ponto >= 0xd800 && ponto <= 0xdfff) continue;
      for (const letra of normalizarPlaca(String.fromCodePoint(ponto))) {
        produzidos.add(letra.codePointAt(0)!);
      }
    }
    expect(NUNCA_NA_FORMA.filter((ponto) => produzidos.has(ponto)).map(nomeDe)).toEqual([]);
    expect(new Set(NUNCA_NA_FORMA).size).toBe(NUNCA_NA_FORMA.length);
    // Migração 0009: nem os da largura total e do kana de meia largura. É o que autoriza o piso
    // a recusá-los: se normalizarPlaca produzisse um deles, o banco recusaria placa legítima.
    expect(NUNCA_NA_PLACA.filter((ponto) => produzidos.has(ponto)).map(nomeDe)).toEqual([]);
    expect(NUNCA_NA_PLACA.length).toBe(
      NUNCA_NA_FORMA.length + LARGURA_TOTAL.length + MEIA_LARGURA.length - 3,
    );
    // E o hiragana, que o piso do catálogo recusa, a placa PRODUZ: não pode entrar na lista dela.
    expect(produzidos.has(0x3042)).toBe(true);
    expect(NUNCA_NA_PLACA).not.toContain(0x3042);
  });

  test.each(NUNCA_NA_FORMA.map((ponto) => [nomeDe(ponto), ponto] as const))(
    'a coluna normalizada recusa %s: a placa crua não entra no lugar da forma normalizada',
    async (_nome, ponto) => {
      const caractere = String.fromCodePoint(ponto);
      // No começo, no meio e no fim: a restrição olha o texto inteiro.
      for (const forma of [
        `${caractere}品川304あ1234`,
        `品川304${caractere}あ1234`,
        `品川304あ1234${caractere}`,
      ]) {
        const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, '品川 304 あ 12-34');
        valores[NO_VEICULO.placaNormalizada] = forma;
        await expect(
          emTransacaoDesfeita(app, OFICINA_A, (c) => c.query(sql, valores)),
        ).rejects.toThrow(/violates check constraint "veiculo_placa_normalizada_na_forma"/);
      }
    },
  );

  test.each([
    '品川 300 あ 12-34',
    '袖ヶ浦 300 さ 56-78',
    'なにわ 500 た 12-34',
    '品川 3A0 さ 1234',
    '横浜 300 y 12-34',
    '品川 300 あ ・・12',
    '仮 12345',
    'ＡＢＣ－１２３',
    'abc-1234',
    'São Paulo ABC1D23',
  ])('a forma normalizada de %j é aceita pela restrição', async (placa) => {
    await emTransacaoDesfeita(admin, null, async (c) => {
      const [sql, valores] = veiculo(randomUUID(), OFICINA_B, CLIENTE_DA_B, `${placa} 9`);
      valores[NO_VEICULO.placaNormalizada] = `${normalizarPlaca(placa)}9`;
      expect((await c.query(sql, valores)).rowCount).toBe(1);
    });
  });

  /**
   * Migração 0009 — o reforço do piso da placa (débito da migração 0008, que já recusava as duas
   * faixas no catálogo). Uma gravação por ponto de código e por posição, dentro de uma transação
   * do superusuário, que ignora a RLS e não ignora CHECK; o que NÃO for recusado pela restrição
   * certa aparece na lista, com o ponto de código.
   */
  async function gravarForma(c: PoolClient, forma: string): Promise<string> {
    const [sql, valores] = veiculo(randomUUID(), OFICINA_A, CLIENTE_DA_A, `仮 ${randomUUID()}`);
    valores[NO_VEICULO.placaNormalizada] = forma;
    await c.query('savepoint tentativa');
    try {
      await c.query(sql, valores);
      await c.query('rollback to savepoint tentativa');
      return 'gravou';
    } catch (erro) {
      await c.query('rollback to savepoint tentativa');
      return (erro as { constraint?: string }).constraint ?? (erro as Error).message;
    }
  }
  const PISO = 'veiculo_placa_normalizada_na_forma';

  test('a coluna normalizada recusa cada forma de largura total (U+FF01–FF5E) e cada kana de meia largura (U+FF61–FF9F), no começo, no meio e no fim', async () => {
    const faixas = [...LARGURA_TOTAL, ...MEIA_LARGURA];
    expect(faixas).toHaveLength(94 + 63);
    const outras = await emTransacaoDesfeita(admin, null, async (c) => {
      const vistas = new Map<string, string>();
      for (const ponto of faixas) {
        const caractere = String.fromCodePoint(ponto);
        for (const forma of [
          `${caractere}品川305あ1234`,
          `品川305${caractere}あ1234`,
          `品川305あ1234${caractere}`,
        ]) {
          const resposta = await gravarForma(c, forma);
          if (resposta !== PISO) vistas.set(`${nomeDe(ponto)} em ${forma}`, resposta);
        }
      }
      return [...vistas];
    });
    expect(outras).toEqual([]);
  });

  /**
   * O risco do reforço é recusar placa legítima em kana. A forma normalizada de cada placa abaixo
   * é gravada como a aplicação a gravaria — o que normalizarPlaca devolve, sem prefixo nem sufixo.
   */
  test('a forma crua de largura total e de kana de meia largura é recusada, e a placa legítima em kana continua entrando', async () => {
    const CRUAS = [
      '品川３００あ１２３４',
      'ＡＢＣ１２３',
      'ｼﾅｶﾞﾜ300ｱ1234',
      'ｽｽﾞｷ500ﾀ1234',
      '品川300ｱ1234',
      '品川300あ12３4',
    ];
    const LEGITIMAS = [
      // Região em kanji, uso em hiragana: a placa japonesa comum.
      '品川 306 あ 12-34',
      // Região em hiragana.
      'なにわ 506 た 12-34',
      // Katakana de largura total, na região e no uso.
      'スズキ 506 ア 12-34',
      '袖ヶ浦 306 サ 56-78',
      // Digitada em kana de meia largura e em largura total: o NFKC dobra, e a forma entra.
      'ｼﾅｶﾞﾜ 306 ｱ 12-34',
      '品川　３０６　あ　５６－７８',
      'ＡＢＣ－３０６',
    ];
    for (const crua of CRUAS) expect(normalizarPlaca(crua), crua).not.toBe(crua);
    const respostas = await emTransacaoDesfeita(admin, null, async (c) => {
      const vistas: Record<string, string> = {};
      for (const crua of CRUAS) vistas[crua] = await gravarForma(c, crua);
      for (const placa of LEGITIMAS) vistas[placa] = await gravarForma(c, normalizarPlaca(placa));
      return vistas;
    });
    expect(respostas).toEqual({
      ...Object.fromEntries(CRUAS.map((crua) => [crua, PISO])),
      ...Object.fromEntries(LEGITIMAS.map((placa) => [placa, 'gravou'])),
    });
    // A premissa das legítimas em kana: a forma gravada TEM kana — o caso não passou por ter
    // virado outra coisa no caminho.
    expect(normalizarPlaca('スズキ 506 ア 12-34')).toBe('スズキ506ア1234');
    expect(normalizarPlaca('ｼﾅｶﾞﾜ 306 ｱ 12-34')).toBe('シナガワ306ア1234');
    expect(normalizarPlaca('なにわ 506 た 12-34')).toBe('なにわ506た1234');
  });

  test('o duplicado que o reforço fecha: a placa crua de largura total não entra mais ao lado da forma normalizada', async () => {
    // O veículo semeado da oficina A tem a forma "品川300あ1234". As duas abaixo são a MESMA placa
    // escrita crua: textos diferentes, que o índice único deixaria entrar como outra chave.
    const cruas = ['品川３００あ１２３４', '品川300あ１２３４'];
    for (const crua of cruas) {
      expect(crua).not.toBe('品川300あ1234');
      expect(normalizarPlaca(crua)).toBe('品川300あ1234');
    }
    const respostas = await emTransacaoDesfeita(admin, null, async (c) => [
      await gravarForma(c, cruas[0]!),
      await gravarForma(c, cruas[1]!),
      // E a forma normalizada de verdade é recusada pelo índice, que é quem garante a RN-03-003.
      await gravarForma(c, '品川300あ1234'),
    ]);
    expect(respostas).toEqual([PISO, PISO, 'veiculo_placa_unica_por_oficina']);
  });

  /**
   * LIMITE CONHECIDO, como no catálogo (migração 0008): o piso é uma lista, e não a normalização.
   * Forma crua que só difira da normalizada por algo fora da lista PASSA. Se um destes passar a
   * ser recusado, o comentário da migração 0009 tem de mudar junto.
   */
  test.each([
    ['símbolo de largura total fora das faixas (￥, U+FFE5)', '品川307あ12￥34'],
    ['espaço de largura zero (invisível, categoria Cf)', '品川307あ1234\u200B'],
    ['algarismo circulado', '品川307あ123④'],
  ])(
    'o que o piso da placa NÃO pega: %s passa, embora não seja forma normalizada',
    async (_caso, crua) => {
      expect(normalizarPlaca(crua)).not.toBe(crua);
      expect(await emTransacaoDesfeita(admin, null, (c) => gravarForma(c, crua))).toBe('gravou');
    },
  );

  test('a placa é gravada e devolvida como foi digitada (RN-03-004)', async () => {
    const { rows } = await admin.query(
      'select placa, placa_normalizada from oficina.veiculo where id = $1',
      [VEICULO_DA_A],
    );
    expect(rows).toEqual([{ placa: '品川 300 あ 12-34', placa_normalizada: '品川300あ1234' }]);
  });
});

/**
 * Migração 0008 — o piso da forma normalizada no catálogo de marcas e modelos (DOC-10 §4.1).
 *
 * As cinco tabelas com nome têm a restrição <tabela>_nome_normalizado_na_forma. Ela parte da lista
 * da placa (NUNCA_NA_FORMA, que o caso "todo espaço e todo traço" fecha contra as classes do Node)
 * e acrescenta o hiragana de ぁ a ゖ, que normalizarTexto dobra em katakana, as formas de largura
 * total do ASCII e o kana de meia largura, que o NFKC dobra; a da motorização acrescenta ainda a
 * vírgula e as três formas que o NFKC dobra nela. O piso pega o engano mais provável — o nome cru
 * gravado na coluna normalizada — e não é a normalização: o que ele não pega está afirmado abaixo.
 */
describe('Catálogo de marcas e modelos: o piso da forma normalizada (migração 0008)', () => {
  const HIRAGANA_DOBRADO = Array.from({ length: 0x3096 - 0x3041 + 1 }, (_, n) => 0x3041 + n);
  // LARGURA_TOTAL e MEIA_LARGURA estão no módulo: o piso da placa (migração 0009) usa as mesmas.
  // Conjunto, e não soma: a lista da placa já tinha U+FF0D, U+FF65 e U+FF70, que caem nas faixas.
  const NUNCA_NO_NOME: number[] = [
    ...new Set([...NUNCA_NA_FORMA, ...HIRAGANA_DOBRADO, ...LARGURA_TOTAL, ...MEIA_LARGURA]),
  ];
  /** A vírgula e o que o NFKC dobra nela: ， de largura total, ︐ vertical e ﹐ pequena. */
  const VIRGULAS = [0x2c, 0xff0c, 0xfe10, 0xfe50];
  const NUNCA_NA_MOTORIZACAO: number[] = [...new Set([...NUNCA_NO_NOME, ...VIRGULAS])];

  const MARCA_BASE = '0c000000-0000-4000-8000-0000000000e1';

  /**
   * Como gravar, em cada tabela, uma linha cuja forma normalizada é a dada. Pelo superusuário, que
   * ignora a RLS e não ignora restrição CHECK. Cada uma ligada a uma mãe que existe: quando a
   * gravação é recusada, quem recusa é a restrição, e não a chave.
   */
  const TABELAS_COM_NOME: readonly {
    tabela: string;
    restricao: string;
    nunca: number[];
    normalizar: (texto: string) => string;
    inserir: (forma: string) => [string, unknown[]];
  }[] = [
    {
      tabela: 'plataforma.marca_base',
      restricao: 'marca_base_nome_normalizado_na_forma',
      nunca: NUNCA_NO_NOME,
      normalizar: normalizarTexto,
      inserir: (forma) => [
        `insert into plataforma.marca_base (nome, nome_normalizado) values ('Nome', $1)`,
        [forma],
      ],
    },
    {
      tabela: 'plataforma.modelo_base',
      restricao: 'modelo_base_nome_normalizado_na_forma',
      nunca: NUNCA_NO_NOME,
      normalizar: normalizarTexto,
      inserir: (forma) => [
        `insert into plataforma.modelo_base (marca_base_id, nome, nome_normalizado)
         values ($1, 'Nome', $2)`,
        [MARCA_BASE, forma],
      ],
    },
    {
      tabela: 'oficina.marca',
      restricao: 'marca_nome_normalizado_na_forma',
      nunca: NUNCA_NO_NOME,
      normalizar: normalizarTexto,
      inserir: (forma) => [
        `insert into oficina.marca (empresa_id, nome, nome_normalizado) values ($1, 'Nome', $2)`,
        [OFICINA_A, forma],
      ],
    },
    {
      tabela: 'oficina.modelo',
      restricao: 'modelo_nome_normalizado_na_forma',
      nunca: NUNCA_NO_NOME,
      normalizar: normalizarTexto,
      inserir: (forma) => [
        `insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado)
         values ($1, $2, 'Nome', $3)`,
        [OFICINA_A, MARCA_DA_A, forma],
      ],
    },
    {
      tabela: 'oficina.motorizacao',
      restricao: 'motorizacao_nome_normalizado_na_forma',
      nunca: NUNCA_NA_MOTORIZACAO,
      normalizar: normalizarMotorizacao,
      inserir: (forma) => [
        `insert into oficina.motorizacao (empresa_id, modelo_id, nome, nome_normalizado)
         values ($1, $2, 'Nome', $3)`,
        [OFICINA_A, MODELO_DA_A, forma],
      ],
    },
  ];

  /** Transação do superusuário, sempre desfeita, com a marca da base de que o modelo precisa. */
  async function ensaio<T>(trabalho: (c: PoolClient) => Promise<T>): Promise<T> {
    return emTransacaoDesfeita(admin, null, async (c) => {
      await c.query(
        `insert into plataforma.marca_base (id, nome, nome_normalizado) values ($1, 'Mãe', 'MÃE')`,
        [MARCA_BASE],
      );
      return trabalho(c);
    });
  }

  /** Tenta gravar dentro de um ponto de salvamento e diz o que o banco respondeu. */
  async function tentar(c: PoolClient, [sql, valores]: [string, unknown[]]): Promise<string> {
    await c.query('savepoint tentativa');
    try {
      await c.query(sql, valores);
      await c.query('rollback to savepoint tentativa');
      return 'gravou';
    } catch (erro) {
      await c.query('rollback to savepoint tentativa');
      return (erro as { constraint?: string }).constraint ?? (erro as Error).message;
    }
  }

  test.each([
    ['normalizarTexto', normalizarTexto, NUNCA_NO_NOME],
    ['normalizarMotorizacao', normalizarMotorizacao, NUNCA_NA_MOTORIZACAO],
  ] as const)(
    'a premissa: %s não produz nenhum dos caracteres recusados, com o Unicode inteiro varrido',
    (_nome, normalizar, nunca) => {
      const produzidos = new Set<number>();
      for (let ponto = 0; ponto <= 0x10ffff; ponto += 1) {
        if (ponto >= 0xd800 && ponto <= 0xdfff) continue;
        for (const letra of normalizar(String.fromCodePoint(ponto))) {
          produzidos.add(letra.codePointAt(0)!);
        }
      }
      expect(nunca.filter((ponto) => produzidos.has(ponto)).map(nomeDe)).toEqual([]);
      expect(new Set(nunca).size).toBe(nunca.length);
    },
  );

  test('a premissa da vírgula: as quatro da lista são todas as formas de um caractere só que o NFKC dobra em vírgula', () => {
    const dobradas: number[] = [];
    for (let ponto = 0; ponto <= 0x10ffff; ponto += 1) {
      if (ponto >= 0xd800 && ponto <= 0xdfff) continue;
      if (String.fromCodePoint(ponto).normalize('NFKC') === ',') dobradas.push(ponto);
    }
    expect(dobradas.map(nomeDe).sort()).toEqual(VIRGULAS.map(nomeDe).sort());
  });

  test.each(TABELAS_COM_NOME)(
    '$tabela recusa na forma normalizada cada caractere da lista, no começo, no meio e no fim',
    async (t) => {
      const respostas = await ensaio(async (c) => {
        const outras = new Map<string, string>();
        for (const ponto of t.nunca) {
          const caractere = String.fromCodePoint(ponto);
          for (const forma of [`${caractere}ABC1`, `AB${caractere}C1`, `ABC1${caractere}`]) {
            const resposta = await tentar(c, t.inserir(forma));
            if (resposta !== t.restricao) outras.set(`${nomeDe(ponto)} em ${forma}`, resposta);
          }
        }
        return outras;
      });
      // Toda resposta que não foi a recusa pela restrição certa aparece aqui, com o ponto de código.
      expect([...respostas]).toEqual([]);
      expect(t.nunca.length).toBeGreaterThanOrEqual(
        HIRAGANA_DOBRADO.length + LARGURA_TOTAL.length + MEIA_LARGURA.length,
      );
    },
  );

  test.each(TABELAS_COM_NOME)(
    '$tabela aceita a forma normalizada de nome legítimo: o piso não recusa à toa',
    async (t) => {
      const nomes =
        t.tabela === 'oficina.motorizacao'
          ? [
              '1.5',
              '1,5',
              '1.8 híbrido',
              '660 turbo',
              '２．０ ディーゼル',
              '1NZ-FE',
              'でぃーぜる',
              'ターボ',
              'ﾀｰﾎﾞ',
              '１．５Ｌ',
            ]
          : [
              'Toyota',
              'N-BOX',
              'CR-V',
              'Citroën',
              'フィット',
              'ふぃっと',
              'ＣＯＲＯＬＬＡ',
              'A,B',
              'スズキ',
              'ｽｽﾞｷ',
              '日産',
              'ニッサン',
              '光岡自動車',
              'Ｍａｚｄａ ３',
            ];
      const respostas = await ensaio(async (c) => {
        const vistas: [string, string][] = [];
        // O prefixo afasta a forma das linhas semeadas: quem recusar aqui é o piso, e não o
        // índice único.
        for (const nome of nomes) {
          vistas.push([nome, await tentar(c, t.inserir(`ZZ9${t.normalizar(nome)}`))]);
        }
        return vistas;
      });
      expect(respostas).toEqual(nomes.map((nome) => [nome, 'gravou']));
    },
  );

  /**
   * O reforço da largura total e do kana de meia largura tem um risco: recusar nome legítimo em
   * kana ou kanji. A forma normalizada de katakana de largura total e de kanji é ela mesma, e tem
   * de continuar entrando, gravada sem prefixo nenhum, como a aplicação a gravaria.
   */
  test.each(TABELAS_COM_NOME)(
    '$tabela: a forma crua de largura total e de kana de meia largura é recusada, e kana e kanji legítimos continuam entrando',
    async (t) => {
      const CRUAS = [
        'ＳＵＢＡＲＵ',
        'ｓｕｂａｒｕ',
        'ｽｽﾞｷ',
        'Ｎ－ＢＯＸ',
        'ﾎﾝﾀﾞ',
        '１．５',
        'ＡＢＣ１２３',
        'ｱ',
      ];
      const LEGITIMAS = ['スズキ', '日産', 'ホンダ', 'ニッサン', '光岡自動車', 'トヨタ86', '三菱'];
      for (const crua of CRUAS) expect(t.normalizar(crua), crua).not.toBe(crua);
      // A premissa das legítimas: já são a própria forma normalizada.
      for (const legitima of LEGITIMAS) expect(t.normalizar(legitima), legitima).toBe(legitima);
      const respostas = await ensaio(async (c) => {
        const vistas: Record<string, string> = {};
        for (const forma of [...CRUAS, ...LEGITIMAS])
          vistas[forma] = await tentar(c, t.inserir(forma));
        return vistas;
      });
      expect(respostas).toEqual({
        ...Object.fromEntries(CRUAS.map((crua) => [crua, t.restricao])),
        ...Object.fromEntries(LEGITIMAS.map((legitima) => [legitima, 'gravou'])),
      });
    },
  );

  test('o duplicado que o reforço fecha: "ＳＵＢＡＲＵ" cru não entra mais ao lado de "SUBARU"', async () => {
    const respostas = await ensaio(async (c) => {
      await c.query(
        `insert into oficina.marca (empresa_id, nome, nome_normalizado) values ($1, 'Subaru', 'SUBARU')`,
        [OFICINA_A],
      );
      const inserir = TABELAS_COM_NOME.find((t) => t.tabela === 'oficina.marca')!.inserir;
      return [await tentar(c, inserir('ＳＵＢＡＲＵ')), await tentar(c, inserir('ｽﾊﾞﾙ'))];
    });
    expect(respostas).toEqual([
      'marca_nome_normalizado_na_forma',
      'marca_nome_normalizado_na_forma',
    ]);
  });

  /**
   * LIMITE CONHECIDO, afirmado para o comentário da migração não prometer mais do que o banco faz.
   * O piso é uma lista, e não a normalização: forma crua que só difira da normalizada por algo
   * fora da lista PASSA. Fechar isso seria reimplementar normalizarTexto em SQL, e duas
   * implementações divergem. Quem garante a forma é a aplicação; o piso é a segunda trava, parcial.
   * Se um destes passar a ser recusado, o comentário da migração tem de mudar junto.
   */
  test.each([
    ['letra minúscula fora de a–z', 'CITROëN'],
    ['espaço de largura zero (invisível, categoria Cf)', 'SUBARU\u200B'],
    ['ligadura de compatibilidade', 'ﬁAT'],
    ['algarismo circulado', 'MAZDA③'],
  ])('o que o piso NÃO pega: %s passa, embora não seja forma normalizada', async (_caso, crua) => {
    expect(normalizarTexto(crua)).not.toBe(crua);
    const respostas = await ensaio(async (c) => {
      const vistas: string[] = [];
      for (const t of TABELAS_COM_NOME) vistas.push(await tentar(c, t.inserir(crua)));
      return vistas;
    });
    expect(respostas).toEqual(Array(TABELAS_COM_NOME.length).fill('gravou'));
  });

  test('só a motorização recusa a vírgula: em marca e modelo ela é texto do nome', async () => {
    const respostas = await ensaio(async (c) => {
      const vistas: Record<string, string> = {};
      for (const t of TABELAS_COM_NOME) vistas[t.tabela] = await tentar(c, t.inserir('1,5'));
      return vistas;
    });
    expect(respostas).toEqual({
      'plataforma.marca_base': 'gravou',
      'plataforma.modelo_base': 'gravou',
      'oficina.marca': 'gravou',
      'oficina.modelo': 'gravou',
      'oficina.motorizacao': 'motorizacao_nome_normalizado_na_forma',
    });
  });

  test('o piso é o que impede a forma crua no índice: sem a restrição, "Corolla" entra ao lado de "COROLLA"', async () => {
    const semOPiso = await emTransacaoDesfeita(dono, OFICINA_A, async (c) => {
      // A forma crua no lugar da normalizada, que é o engano que o piso existe para barrar.
      const crua = (): Promise<unknown> =>
        c.query(
          `insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado)
           values ($1, $2, 'Corolla', 'Corolla')`,
          [OFICINA_A, MARCA_DA_A],
        );
      await c.query('savepoint antes');
      const comOPiso = await crua().then(
        () => 'gravou',
        (erro: { constraint?: string }) => erro.constraint,
      );
      await c.query('rollback to savepoint antes');
      await c.query('alter table oficina.modelo drop constraint modelo_nome_normalizado_na_forma');
      await crua();
      const { rows } = await c.query(
        `select nome_normalizado from oficina.modelo
          where empresa_id = $1 and marca_id = $2 and upper(nome_normalizado) = 'COROLLA'
          order by 1`,
        [OFICINA_A, MARCA_DA_A],
      );
      return { comOPiso, linhas: rows.map((linha) => linha.nome_normalizado) };
    });
    // O modelo semeado da oficina A é "Corolla", com a forma "COROLLA".
    expect(semOPiso).toEqual({
      comOPiso: 'modelo_nome_normalizado_na_forma',
      linhas: ['COROLLA', 'Corolla'],
    });
  });
});

describe('Cliente e veículo: tipos e domínios (RG-002, RG-004)', () => {
  test('os veículos de um cliente têm índice por oficina e cliente (ficha e contagem do DOC-02 §6)', async () => {
    const { rows } = await admin.query(
      `select pg_get_indexdef(indexrelid) as definicao from pg_index
        where indexrelid = 'oficina.veiculo_por_cliente'::regclass`,
    );
    expect(rows).toEqual([
      {
        definicao:
          'CREATE INDEX veiculo_por_cliente ON oficina.veiculo USING btree (empresa_id, cliente_id)',
      },
    ]);
  });

  const tipos = async (tabela: string): Promise<Record<string, string>> => {
    const { rows } = await admin.query<{ coluna: string; tipo: string; nula: string }>(
      `select column_name::text as coluna, data_type::text as tipo, is_nullable::text as nula
         from information_schema.columns
        where table_schema || '.' || table_name = $1`,
      [tabela],
    );
    return Object.fromEntries(rows.map((r) => [r.coluna, `${r.tipo} ${r.nula}`]));
  };

  test('o vencimento do shaken é date, nunca timestamp (RG-004)', async () => {
    expect((await tipos('oficina.veiculo')).vencimento_shaken).toBe('date YES');
  });

  test('ano e quilometragem são inteiros (RG-002)', async () => {
    expect(await tipos('oficina.veiculo')).toMatchObject({
      ano: 'integer YES',
      quilometragem: 'integer YES',
    });
  });

  test('as colunas do veículo são as do DOC-03 §3, mais a oficina, a forma normalizada e os momentos', async () => {
    expect(await tipos('oficina.veiculo')).toEqual({
      id: 'uuid NO',
      empresa_id: 'uuid NO',
      cliente_id: 'uuid NO',
      placa: 'text NO',
      placa_normalizada: 'text NO',
      ano: 'integer YES',
      quilometragem: 'integer YES',
      vencimento_shaken: 'date YES',
      observacao: 'text YES',
      arquivado: 'boolean NO',
      criado_em: 'timestamp with time zone NO',
      alterado_em: 'timestamp with time zone NO',
      // Migração 0009: o texto livre do modelo e a forma normalizada dele saíram (DOC-10 §3.4).
      // O modelo é obrigatório; a motorização, não. A marca não é coluna: vem pelo modelo.
      modelo_id: 'uuid NO',
      motorizacao_id: 'uuid YES',
    });
  });

  test('as colunas do cliente são as do DOC-02 §3, mais a oficina, as formas normalizadas e os momentos', async () => {
    expect(await tipos('oficina.cliente')).toEqual({
      id: 'uuid NO',
      empresa_id: 'uuid NO',
      nome: 'text NO',
      nome_normalizado: 'text NO',
      telefone: 'text YES',
      telefone_normalizado: 'text YES',
      observacao: 'text YES',
      arquivado: 'boolean NO',
      criado_em: 'timestamp with time zone NO',
      alterado_em: 'timestamp with time zone NO',
    });
  });

  test('a data do vencimento volta como foi gravada, sem hora e sem fuso', async () => {
    await emTransacaoDesfeita(app, OFICINA_A, async (c) => {
      await c.query(`update oficina.veiculo set vencimento_shaken = $1 where id = $2`, [
        '2027-03-31',
        VEICULO_DA_A,
      ]);
      const { rows } = await c.query(
        `select vencimento_shaken::text as vencimento, pg_typeof(vencimento_shaken)::text as tipo
           from oficina.veiculo where id = $1`,
        [VEICULO_DA_A],
      );
      expect(rows).toEqual([{ vencimento: '2027-03-31', tipo: 'date' }]);
    });
  });

  test.each([
    ['quilometragem', '82000.5'],
    ['quilometragem', '82000,5'],
    ['ano', '2019.5'],
  ])('%s fracionado (%s) é recusado, não arredondado', async (coluna, valor) => {
    await expect(
      admin.query(`update oficina.veiculo set ${coluna} = $1 where id = $2`, [valor, VEICULO_DA_A]),
    ).rejects.toThrow(/invalid input syntax for type integer/);
  });

  const veiculoInvalido: [string, string, unknown][] = [
    ['placa em branco', 'placa', '   '],
    ['placa só de espaço de largura total', 'placa', '\u3000'],
    ['quilometragem negativa', 'quilometragem', -1],
    ['ano zero', 'ano', 0],
  ];
  test.each(veiculoInvalido)('veículo recusa %s', async (_caso, coluna, valor) => {
    await expect(
      admin.query(`update oficina.veiculo set ${coluna} = $1 where id = $2`, [valor, VEICULO_DA_A]),
    ).rejects.toThrow(/violates check constraint/);
  });

  const clienteInvalido: [string, string][] = [
    ['nome em branco', `nome = '   '`],
    ['nome só de espaço de largura total (RN-02-002)', `nome = '\u3000'`],
    ['nome cuja forma normalizada é vazia (RN-02-002)', `nome = 'ー', nome_normalizado = ''`],
    [
      'telefone cuja forma normalizada é vazia (RN-02-006, migração 0005)',
      `telefone = 'ー', telefone_normalizado = ''`,
    ],
    ['telefone sem a forma normalizada', `telefone = '090', telefone_normalizado = null`],
    [
      'forma normalizada de telefone que não existe',
      `telefone = null, telefone_normalizado = '090'`,
    ],
  ];
  test.each(clienteInvalido)('cliente recusa %s', async (_caso, mudanca) => {
    await expect(
      admin.query(`update oficina.cliente set ${mudanca} where id = $1`, [CLIENTE_DA_A]),
    ).rejects.toThrow(/violates check constraint/);
  });

  test('cliente e veículo nascem ativos: arquivado começa falso', async () => {
    const { rows } = await admin.query(
      `select (select arquivado from oficina.cliente where id = $1) as cliente,
              (select arquivado from oficina.veiculo where id = $2) as veiculo`,
      [CLIENTE_DA_B, VEICULO_DA_B],
    );
    expect(rows).toEqual([{ cliente: false, veiculo: false }]);
  });

  test('as formas normalizadas ordenam em binário, igual em qualquer máquina (RN-02-005)', async () => {
    const { rows } = await admin.query<{ coluna: string; ordenacao: string }>(
      `select c.relname || '.' || a.attname as coluna, l.collname::text as ordenacao
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid
         join pg_collation l on l.oid = a.attcollation
        where a.attrelid in ('oficina.cliente'::regclass, 'oficina.veiculo'::regclass)
          and a.attname like '%\_normaliza%'
        order by 1`,
    );
    expect(rows).toEqual([
      { coluna: 'cliente.nome_normalizado', ordenacao: 'C' },
      { coluna: 'cliente.telefone_normalizado', ordenacao: 'C' },
      { coluna: 'veiculo.placa_normalizada', ordenacao: 'C' },
    ]);
  });

  test('há índice de busca por oficina em nome e telefone normalizados, e nenhum de leitura (ADR-0022)', async () => {
    const { rows } = await admin.query<{ colunas: string[] }>(
      `select (select array_agg(a.attname::text order by k.ord)
                 from unnest(i.indkey::int2[]) with ordinality k(num, ord)
                 join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.num) as colunas
         from pg_index i
        where i.indrelid = 'oficina.cliente'::regclass and not i.indisunique`,
    );
    expect(rows.map((linha) => linha.colunas.join(', ')).sort()).toEqual([
      'empresa_id, nome_normalizado',
      'empresa_id, telefone_normalizado',
    ]);
  });
});

/**
 * O formato do ID de requisito é conferido em três lugares: ErroDeNegocio, transacao.auditar e a
 * restrição auditoria_requisito_check. Os três têm de aceitar e recusar exatamente o mesmo. A
 * migração 0004 alargou a restrição para o ID de regra de módulo (RN-02-009): alargar só a
 * aplicação trocaria a recusa limpa por erro cru do PostgreSQL.
 */
describe('ID de requisito na auditoria: a aplicação e o banco aceitam exatamente o mesmo', () => {
  const ACEITOS = ['RG-001', 'RG-016', 'RNF-007', 'RF-OS-001', 'RN-02-009', 'RN-03-011'];
  const RECUSADOS = [
    'regra 1',
    'rn-02-009',
    'RN-0A-009',
    'RN-2-009',
    'RN-002-009',
    'RN-02-9',
    'RN-02-0099',
    'RN-02-03-009',
    'RN-OS1-001',
    'RN--009',
    'RN-02-',
    'XX-02-009',
    ' RN-02-009',
    'RN-02-009 ',
    'RN-02-009\n',
    'RN-02-009\nRG-001',
    'RN-０２-009',
    '',
  ];
  const registro = (requisito: string) => ({
    entidade: 'oficina.cliente',
    entidadeId: CLIENTE_DA_A,
    acao: 'ARQUIVAR',
    requisito,
    antes: { arquivado: false },
    depois: { arquivado: true },
  });
  const noBanco = (requisito: string) =>
    emTransacaoDesfeita(admin, null, (c) =>
      c.query(
        `insert into plataforma.auditoria
           (empresa_id, autor_sistema, origem, requisito, entidade, entidade_id, acao, depois,
            correlacao)
         values ($1, 'teste', 'TAREFA', $2, 'oficina.cliente', $3, 'ARQUIVAR', '{}', 'c-req')`,
        [OFICINA_A, requisito, CLIENTE_DA_A],
      ),
    );

  test.each(ACEITOS)(
    '%s: aceito pela aplicação, gravado pela unidade de trabalho e aceito pelo banco',
    async (requisito) => {
      expect(ehRequisito(requisito)).toBe(true);
      await unidade.emTransacao(contextoDa(OFICINA_A), (_c, transacao) =>
        transacao.auditar(registro(requisito)),
      );
      const { rows } = await admin.query(
        `select count(*)::int as linhas from plataforma.auditoria
        where requisito = $1 and entidade = 'oficina.cliente' and entidade_id = $2`,
        [requisito, CLIENTE_DA_A],
      );
      expect(rows).toEqual([{ linhas: 1 }]);
      expect((await noBanco(requisito)).rowCount).toBe(1);
    },
  );

  test.each(RECUSADOS)(
    '%j: recusado pela aplicação antes do banco, e pelo banco por si',
    async (requisito) => {
      expect(ehRequisito(requisito)).toBe(false);
      await expect(
        unidade.emTransacao(contextoDa(OFICINA_A), (_c, transacao) =>
          transacao.auditar(registro(requisito)),
        ),
      ).rejects.toBeInstanceOf(ContextoInvalido);
      await expect(noBanco(requisito)).rejects.toThrow(
        /violates check constraint "auditoria_requisito_check"/,
      );
    },
  );
});
