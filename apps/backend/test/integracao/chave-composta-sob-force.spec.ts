/**
 * A MEDIÇÃO da LACUNA-021, fixada: o que acontece ao acrescentar, por ALTER TABLE, uma chave
 * estrangeira composta a tabela de oficina sob ENABLE + FORCE ROW LEVEL SECURITY, quando quem
 * acrescenta é o dono comum — como a migração em produção.
 *
 * Este arquivo NÃO testa código do projeto. Ele afirma o comportamento OBSERVADO do PostgreSQL —
 * medido em 16.15, em 24/12/2026 (CAD-2A Task 4) — nas condições que cada teste monta. Está na
 * bateria para duas coisas: ninguém ter de medir de novo, e acusar o dia em que o servidor mudar.
 * Se um teste daqui falhar depois de troca de versão do PostgreSQL, NÃO ajuste a afirmação sem
 * reler docs/05-arquitetura/seguranca-e-multiempresa.md, "O que a política não vê": cada célula
 * daquela tabela é uma destas afirmações, e há migração escrita em cima dela.
 *
 * O que foi medido, em resumo (a tabela inteira está no documento de arquitetura):
 *
 * 1. SEM contexto de oficina, ADD FOREIGN KEY FALHA mesmo com as duas tabelas VAZIAS. Basta o
 *    FORCE de UMA das duas — a que aponta ou a apontada. Tabela vazia não muda nada: a validação
 *    é uma consulta, e a política é avaliada antes de haver linha para ler.
 * 2. COM contexto posto — de oficina real ou de identificador que não é de oficina nenhuma —, a
 *    instrução PASSA e sai com convalidated = true. Com a tabela que aponta VAZIA isso é verdade,
 *    porque não há linha para violar. Com linha de OUTRA oficina que viola, passa do mesmo jeito:
 *    é o defeito medido na CAD-1, e quem cega a validação é o FORCE da tabela QUE APONTA.
 * 3. Depois de criada, a restrição RECUSA linha nova que a viola, em todos os casos — inclusive
 *    naqueles em que foi dada por validada por cima de linha antiga que a viola. O defeito é da
 *    validação do que já estava gravado, não da conferência do que entra.
 * 4. NOT VALID seguido de VALIDATE CONSTRAINT dá, célula por célula, o mesmo resultado do ADD
 *    direto. Medido para saber; o projeto NÃO usa NOT VALID como remédio.
 * 5. CHECK não passa pela política: check (false) entra em tabela vazia e falha em tabela povoada,
 *    sem contexto, ou em contexto de oficina que não enxerga a linha.
 *
 * As tabelas de ensaio são criadas por este arquivo, com plataforma.aplicar_rls — a mesma função
 * que aplica a política nas tabelas de verdade —, num banco migrado com a pasta real por dono que
 * não é superusuário. Nenhuma tabela do projeto é alterada.
 */
import { Pool, PoolClient } from 'pg';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';

const BANCO = 'oficina_teste_chave_sob_force';
const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';
/** Identificador bem formado que não é de oficina nenhuma. */
const OFICINA_NENHUMA = '0f000000-0000-4000-8000-00000000000f';
const MAE_DA_A = '0a000000-0000-4000-8000-0000000000a1';
const MAE_DA_B = '0b000000-0000-4000-8000-0000000000b1';
const MAE_QUE_NAO_EXISTE = '0c000000-0000-4000-8000-0000000000c1';

const CHAVE = 'foreign key (empresa_id, mae_id) references oficina.ensaio_mae (empresa_id, id)';

/** O que a tabela que aponta tem ANTES de a chave ser acrescentada. */
const LINHAS_DA_FILHA = {
  vazia: [],
  'linha da A, válida': [[OFICINA_A, MAE_DA_A]],
  'linha da A, sem mãe': [[OFICINA_A, MAE_QUE_NAO_EXISTE]],
  'linha da A, com mãe da B': [[OFICINA_A, MAE_DA_B]],
  'linha da B, válida': [[OFICINA_B, MAE_DA_B]],
  'linha da B, sem mãe': [[OFICINA_B, MAE_QUE_NAO_EXISTE]],
  'linha da B, com mãe da A': [[OFICINA_B, MAE_DA_A]],
} as const;

/**
 * 'nenhum' é a conexão nova, em que a variável nunca foi posta. 'texto vazio' é a conexão
 * reaproveitada do pool: a variável volta como '' e quem falha é o cast.
 */
type Contexto = 'nenhum' | 'texto vazio' | 'oficina A' | 'oficina B' | 'oficina nenhuma';

interface Cenario {
  forceNaFilha: boolean;
  forceNaMae: boolean;
  mae: 'vazia' | 'povoada';
  filha: keyof typeof LINHAS_DA_FILHA;
  contexto: Contexto;
  modo: 'ADD' | 'NOT VALID + VALIDATE';
}

interface Medido {
  /** 'passa' ou o código de erro do PostgreSQL. */
  instrucao: string;
  /** Nulo quando a restrição não ficou. */
  convalidated: boolean | null;
  /** Linhas gravadas que violam a chave, contadas pelo superusuário, por fora da política. */
  violadoras: number;
}

const SEM_FORCE_NENHUM = { forceNaFilha: false, forceNaMae: false } as const;
const FORCE_NAS_DUAS = { forceNaFilha: true, forceNaMae: true } as const;

let banco: BancoMigrado;
let admin: Pool;
let dono: Pool;
let app: Pool;

beforeAll(async () => {
  banco = await criarBancoMigrado(BANCO);
  ({ admin, dono } = banco);
  app = banco.comoAplicacao(2);
});

afterAll(async () => {
  if (app !== undefined) await app.end();
  if (banco !== undefined) await banco.derrubar();
});

async function codigoDe(acao: () => Promise<unknown>): Promise<string> {
  try {
    await acao();
    return 'passa';
  } catch (erro) {
    return (erro as { code?: string }).code ?? String(erro);
  }
}

async function porContexto(cliente: PoolClient, contexto: Contexto): Promise<void> {
  if (contexto === 'nenhum') return;
  const valor = {
    'texto vazio': '',
    'oficina A': OFICINA_A,
    'oficina B': OFICINA_B,
    'oficina nenhuma': OFICINA_NENHUMA,
  }[contexto];
  await cliente.query(`select set_config('app.empresa_id', $1, true)`, [valor]);
}

/** Uma transação numa conexão só, com o contexto pedido. Desfaz se a ação lançar. */
async function emTransacao<T>(
  pool: Pool,
  contexto: Contexto,
  acao: (cliente: PoolClient) => Promise<T>,
): Promise<T> {
  const cliente = await pool.connect();
  try {
    await cliente.query('begin');
    await porContexto(cliente, contexto);
    const resultado = await acao(cliente);
    await cliente.query('commit');
    return resultado;
  } catch (erro) {
    await cliente.query('rollback');
    throw erro;
  } finally {
    cliente.release();
  }
}

/**
 * O mesmo, como o dono comum e numa conexão ABERTA PARA ISTO. Não é zelo: conexão de pool que já
 * teve o contexto posto com set_config(..., true) volta com a variável em texto vazio, e "sem
 * contexto" passaria a falhar pelo cast (22P02) em vez de pela variável desconhecida (42704),
 * conforme a conexão que o pool entregasse. A primeira execução deste arquivo mediu exatamente
 * isso. Os dois estados são medidos, cada um de propósito: 'nenhum' e 'texto vazio'.
 */
async function comoDonoEmConexaoNova<T>(
  contexto: Contexto,
  acao: (cliente: PoolClient) => Promise<T>,
): Promise<T> {
  const conexaoNova = banco.comoPapel(banco.papelDono, 1);
  try {
    return await emTransacao(conexaoNova, contexto, acao);
  } finally {
    await conexaoNova.end();
  }
}

/**
 * Recria as duas tabelas de ensaio como o dono comum, com a política de verdade, e as povoa pelo
 * superusuário — a linha que viola a chave só entra enquanto a chave ainda não existe.
 */
async function montar(
  cenario: Pick<Cenario, 'forceNaFilha' | 'forceNaMae' | 'mae' | 'filha'>,
): Promise<void> {
  await dono.query('drop table if exists oficina.ensaio_filha, oficina.ensaio_filha_nova');
  await dono.query('drop table if exists oficina.ensaio_mae');
  await dono.query(
    `create table oficina.ensaio_mae (
       id uuid primary key, empresa_id uuid not null, unique (empresa_id, id))`,
  );
  await dono.query(
    `create table oficina.ensaio_filha (
       id uuid primary key default gen_random_uuid(), empresa_id uuid not null,
       mae_id uuid not null)`,
  );
  // ENABLE + FORCE + a política estrita, pela função que as tabelas de verdade usam.
  await dono.query(`select plataforma.aplicar_rls('oficina.ensaio_mae')`);
  await dono.query(`select plataforma.aplicar_rls('oficina.ensaio_filha')`);
  if (!cenario.forceNaMae) {
    await dono.query('alter table oficina.ensaio_mae no force row level security');
  }
  if (!cenario.forceNaFilha) {
    await dono.query('alter table oficina.ensaio_filha no force row level security');
  }
  await dono.query(
    'grant select, insert on oficina.ensaio_mae, oficina.ensaio_filha to oficina_app',
  );
  if (cenario.mae === 'povoada') {
    await admin.query('insert into oficina.ensaio_mae (id, empresa_id) values ($1, $2), ($3, $4)', [
      MAE_DA_A,
      OFICINA_A,
      MAE_DA_B,
      OFICINA_B,
    ]);
  }
  for (const [empresa, mae] of LINHAS_DA_FILHA[cenario.filha]) {
    await admin.query('insert into oficina.ensaio_filha (empresa_id, mae_id) values ($1, $2)', [
      empresa,
      mae,
    ]);
  }
}

async function estadoDaRestricao(): Promise<Pick<Medido, 'convalidated' | 'violadoras'>> {
  const restricao = await admin.query<{ convalidated: boolean }>(
    `select convalidated from pg_constraint
      where conname = 'ensaio_chave' and conrelid = 'oficina.ensaio_filha'::regclass`,
  );
  const violadoras = await admin.query<{ n: number }>(
    `select count(*)::int as n from oficina.ensaio_filha f
      where not exists (select 1 from oficina.ensaio_mae m
                         where m.empresa_id = f.empresa_id and m.id = f.mae_id)`,
  );
  return {
    convalidated: restricao.rows[0]?.convalidated ?? null,
    violadoras: violadoras.rows[0].n,
  };
}

/** Monta o cenário e acrescenta a chave como o dono comum, na transação e no contexto pedidos. */
async function medir(cenario: Cenario): Promise<Medido> {
  await montar(cenario);
  const instrucao = await codigoDe(() =>
    comoDonoEmConexaoNova(cenario.contexto, async (cliente) => {
      if (cenario.modo === 'ADD') {
        await cliente.query(
          `alter table oficina.ensaio_filha add constraint ensaio_chave ${CHAVE}`,
        );
        return;
      }
      await cliente.query(
        `alter table oficina.ensaio_filha add constraint ensaio_chave ${CHAVE} not valid`,
      );
      await cliente.query('alter table oficina.ensaio_filha validate constraint ensaio_chave');
    }),
  );
  return { instrucao, ...(await estadoDaRestricao()) };
}

/**
 * A outra metade da pergunta: a restrição que ficou RECUSA a linha que a viola? Pela aplicação,
 * no contexto da oficina A, e pelo superusuário, que ignora a política. Nada fica gravado.
 */
async function recusas(mae: string): Promise<{ aplicacao: string; superusuario: string }> {
  const inserir = (pool: Pool, contexto: Contexto) =>
    codigoDe(async () => {
      const cliente = await pool.connect();
      try {
        await cliente.query('begin');
        await porContexto(cliente, contexto);
        await cliente.query(
          'insert into oficina.ensaio_filha (empresa_id, mae_id) values ($1, $2)',
          [OFICINA_A, mae],
        );
      } finally {
        await cliente.query('rollback');
        cliente.release();
      }
    });
  return {
    aplicacao: await inserir(app, 'oficina A'),
    superusuario: await inserir(admin, 'nenhum'),
  };
}

const SEM_CONTEXTO = '42704'; // unrecognized configuration parameter "app.empresa_id"
const CAST_DO_TEXTO_VAZIO = '22P02'; // invalid input syntax for type uuid: ""
const VIOLA_A_CHAVE = '23503';
const VIOLA_O_CHECK = '23514';
const RECUSA_DAS_DUAS = { aplicacao: VIOLA_A_CHAVE, superusuario: VIOLA_A_CHAVE };

describe('Chave estrangeira composta acrescentada por ALTER TABLE a tabela sob FORCE (LACUNA-021)', () => {
  test('a premissa: quem acrescenta a chave não é superusuário nem tem BYPASSRLS, e as duas tabelas nascem com ENABLE e FORCE', async () => {
    const { rows } = await dono.query(
      `select current_user::text as papel, rolsuper, rolbypassrls
         from pg_roles where rolname = current_user`,
    );
    expect(rows).toEqual([{ papel: banco.papelDono, rolsuper: false, rolbypassrls: false }]);

    await montar({ ...FORCE_NAS_DUAS, mae: 'vazia', filha: 'vazia' });
    const tabelas = await admin.query(
      `select relname::text, relrowsecurity, relforcerowsecurity from pg_class
        where oid in ('oficina.ensaio_mae'::regclass, 'oficina.ensaio_filha'::regclass)
        order by relname`,
    );
    expect(tabelas.rows).toEqual([
      { relname: 'ensaio_filha', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'ensaio_mae', relrowsecurity: true, relforcerowsecurity: true },
    ]);
  });

  describe('SEM contexto de oficina — como a migração roda', () => {
    test.each([
      ['M1: as duas VAZIAS, conexão nova', 'vazia', 'nenhum', SEM_CONTEXTO],
      ['M1: as duas VAZIAS, conexão reaproveitada', 'vazia', 'texto vazio', CAST_DO_TEXTO_VAZIO],
      ['M2: filha vazia, mãe povoada por duas oficinas', 'povoada', 'nenhum', SEM_CONTEXTO],
      ['M2, conexão reaproveitada', 'povoada', 'texto vazio', CAST_DO_TEXTO_VAZIO],
    ] as const)('%s: FALHA, e a restrição não fica', async (_nome, mae, contexto, codigo) => {
      for (const modo of ['ADD', 'NOT VALID + VALIDATE'] as const) {
        const medido = await medir({ ...FORCE_NAS_DUAS, mae, filha: 'vazia', contexto, modo });
        expect({ modo, ...medido }).toEqual({
          modo,
          instrucao: codigo,
          convalidated: null,
          violadoras: 0,
        });
      }
    });

    test('basta o FORCE de UMA das duas tabelas para falhar, com a filha vazia — o da apontada pesa tanto quanto o da que aponta', async () => {
      const soNaFilha = { forceNaFilha: true, forceNaMae: false };
      const soNaMae = { forceNaFilha: false, forceNaMae: true };
      for (const force of [soNaFilha, soNaMae]) {
        for (const mae of ['vazia', 'povoada'] as const) {
          const medido = await medir({
            ...force,
            mae,
            filha: 'vazia',
            contexto: 'nenhum',
            modo: 'ADD',
          });
          expect({ ...force, mae, ...medido }).toEqual({
            ...force,
            mae,
            instrucao: SEM_CONTEXTO,
            convalidated: null,
            violadoras: 0,
          });
        }
      }
    });

    test('sem FORCE em nenhuma das duas, entra, fica validada de verdade e recusa a linha que a viola (M3)', async () => {
      const medido = await medir({
        ...SEM_FORCE_NENHUM,
        mae: 'povoada',
        filha: 'vazia',
        contexto: 'nenhum',
        modo: 'ADD',
      });
      expect(medido).toEqual({ instrucao: 'passa', convalidated: true, violadoras: 0 });
      expect(await recusas(MAE_QUE_NAO_EXISTE)).toEqual(RECUSA_DAS_DUAS);
      expect(await recusas(MAE_DA_B)).toEqual(RECUSA_DAS_DUAS);
      expect(await recusas(MAE_DA_A)).toEqual({ aplicacao: 'passa', superusuario: 'passa' });
    });

    test('sem FORCE em nenhuma das duas, a validação VÊ a linha de qualquer oficina: com linha que viola, falha', async () => {
      for (const filha of ['linha da A, sem mãe', 'linha da B, com mãe da A'] as const) {
        const medido = await medir({
          ...SEM_FORCE_NENHUM,
          mae: 'povoada',
          filha,
          contexto: 'nenhum',
          modo: 'ADD',
        });
        expect({ filha, ...medido }).toEqual({
          filha,
          instrucao: VIOLA_A_CHAVE,
          convalidated: null,
          violadoras: 1,
        });
      }
    });
  });

  describe('COM contexto posto e a tabela que aponta VAZIA', () => {
    test.each([
      ['oficina A', 'vazia'],
      ['oficina A', 'povoada'],
      ['oficina nenhuma', 'vazia'],
      ['oficina nenhuma', 'povoada'],
    ] as const)(
      'contexto de %s, mãe %s: entra, convalidated = true sem linha nenhuma para violar, e recusa a linha que viola (M3)',
      async (contexto, mae) => {
        for (const modo of ['ADD', 'NOT VALID + VALIDATE'] as const) {
          const medido = await medir({ ...FORCE_NAS_DUAS, mae, filha: 'vazia', contexto, modo });
          expect({ modo, ...medido }).toEqual({
            modo,
            instrucao: 'passa',
            convalidated: true,
            violadoras: 0,
          });
          // Mãe que não existe em oficina nenhuma, e mãe que existe mas é de OUTRA oficina.
          expect(await recusas(MAE_QUE_NAO_EXISTE)).toEqual(RECUSA_DAS_DUAS);
          expect(await recusas(MAE_DA_B)).toEqual(RECUSA_DAS_DUAS);
          if (mae === 'povoada') {
            expect(await recusas(MAE_DA_A)).toEqual({ aplicacao: 'passa', superusuario: 'passa' });
          }
        }
      },
    );
  });

  describe('COM contexto posto e a tabela que aponta POVOADA — o resultado depende de QUEM é a linha', () => {
    // [contexto, o que a filha tem, instrução, convalidated, violadoras que ficaram gravadas]
    test.each([
      // A validação enxerga a linha: o resultado é verdadeiro.
      ['oficina A', 'linha da A, válida', 'passa', true, 0],
      ['oficina A', 'linha da A, sem mãe', VIOLA_A_CHAVE, null, 1],
      ['oficina A', 'linha da A, com mãe da B', VIOLA_A_CHAVE, null, 1],
      // Linha de outra oficina, que não viola: passa, e é verdade — mas ninguém a conferiu.
      ['oficina A', 'linha da B, válida', 'passa', true, 0],
      // O DEFEITO: linha de outra oficina, que VIOLA. Passa e sai dada por validada.
      ['oficina A', 'linha da B, sem mãe', 'passa', true, 1],
      ['oficina A', 'linha da B, com mãe da A', 'passa', true, 1],
      // Contexto que não é de oficina nenhuma não enxerga linha nenhuma: tudo passa.
      ['oficina nenhuma', 'linha da A, sem mãe', 'passa', true, 1],
      ['oficina nenhuma', 'linha da A, com mãe da B', 'passa', true, 1],
      ['oficina nenhuma', 'linha da B, sem mãe', 'passa', true, 1],
    ] as const)(
      'contexto de %s, filha com %s: %s, convalidated = %s, violadoras gravadas = %i',
      async (contexto, filha, instrucao, convalidated, violadoras) => {
        for (const modo of ['ADD', 'NOT VALID + VALIDATE'] as const) {
          const medido = await medir({ ...FORCE_NAS_DUAS, mae: 'povoada', filha, contexto, modo });
          expect({ modo, ...medido }).toEqual({ modo, instrucao, convalidated, violadoras });
          if (convalidated === true) {
            // Mesmo dada por validada por cima de linha que a viola, recusa a linha NOVA.
            expect(await recusas(MAE_QUE_NAO_EXISTE)).toEqual(RECUSA_DAS_DUAS);
            expect(await recusas(MAE_DA_B)).toEqual(RECUSA_DAS_DUAS);
          }
        }
      },
    );

    test('quem cega a validação é o FORCE da tabela QUE APONTA: só nela, a linha da outra oficina que viola passa', async () => {
      const medido = await medir({
        forceNaFilha: true,
        forceNaMae: false,
        mae: 'povoada',
        filha: 'linha da B, sem mãe',
        contexto: 'oficina A',
        modo: 'ADD',
      });
      expect(medido).toEqual({ instrucao: 'passa', convalidated: true, violadoras: 1 });
    });

    test('com FORCE só na tabela APONTADA a validação vê a filha inteira e não vê a mãe da outra oficina: acusa a violação de verdade e também a linha VÁLIDA da outra oficina', async () => {
      const soNaMae = { forceNaFilha: false, forceNaMae: true, mae: 'povoada' } as const;
      const violacaoDeVerdade = await medir({
        ...soNaMae,
        filha: 'linha da B, sem mãe',
        contexto: 'oficina A',
        modo: 'ADD',
      });
      expect(violacaoDeVerdade).toEqual({
        instrucao: VIOLA_A_CHAVE,
        convalidated: null,
        violadoras: 1,
      });
      // Falha no sentido contrário: a linha é válida, e a instrução a recusa.
      const alarmeFalso = await medir({
        ...soNaMae,
        filha: 'linha da B, válida',
        contexto: 'oficina A',
        modo: 'ADD',
      });
      expect(alarmeFalso).toEqual({ instrucao: VIOLA_A_CHAVE, convalidated: null, violadoras: 0 });
    });
  });

  describe('NOT VALID, medido para saber — o projeto não o usa como remédio', () => {
    test('NOT VALID sozinho entra sem contexto por cima de linha que viola, fica com convalidated = false e recusa só a linha nova', async () => {
      await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha: 'linha da B, sem mãe' });
      await comoDonoEmConexaoNova('nenhum', (cliente) =>
        cliente.query(
          `alter table oficina.ensaio_filha add constraint ensaio_chave ${CHAVE} not valid`,
        ),
      );
      expect(await estadoDaRestricao()).toEqual({ convalidated: false, violadoras: 1 });
      expect(await recusas(MAE_QUE_NAO_EXISTE)).toEqual(RECUSA_DAS_DUAS);
      expect(await recusas(MAE_DA_B)).toEqual(RECUSA_DAS_DUAS);

      // O VALIDATE depois tem o destino do ADD direto: sem contexto falha, e em contexto que não
      // enxerga a linha passa por cima dela.
      expect(
        await codigoDe(() =>
          comoDonoEmConexaoNova('nenhum', (cliente) =>
            cliente.query('alter table oficina.ensaio_filha validate constraint ensaio_chave'),
          ),
        ),
      ).toBe(SEM_CONTEXTO);
      expect((await estadoDaRestricao()).convalidated).toBe(false);
      await comoDonoEmConexaoNova('oficina A', (cliente) =>
        cliente.query('alter table oficina.ensaio_filha validate constraint ensaio_chave'),
      );
      expect(await estadoDaRestricao()).toEqual({ convalidated: true, violadoras: 1 });
    });
  });

  describe('As duas saídas que não dependem de contexto', () => {
    const DESLIGAR = [
      'alter table oficina.ensaio_mae no force row level security',
      'alter table oficina.ensaio_filha no force row level security',
    ];
    const RELIGAR = [
      'alter table oficina.ensaio_mae force row level security',
      'alter table oficina.ensaio_filha force row level security',
    ];

    async function forceLigado(): Promise<boolean[]> {
      const { rows } = await admin.query<{ relforcerowsecurity: boolean }>(
        `select relforcerowsecurity from pg_class
          where oid in ('oficina.ensaio_mae'::regclass, 'oficina.ensaio_filha'::regclass)`,
      );
      return rows.map((linha) => linha.relforcerowsecurity);
    }

    async function desligarAcrescentarReligar(): Promise<string> {
      return codigoDe(() =>
        comoDonoEmConexaoNova('nenhum', async (cliente) => {
          for (const sql of DESLIGAR) await cliente.query(sql);
          await cliente.query(
            `alter table oficina.ensaio_filha add constraint ensaio_chave ${CHAVE}`,
          );
          for (const sql of RELIGAR) await cliente.query(sql);
        }),
      );
    }

    test('saída 1 — NO FORCE nas duas, a chave, FORCE nas duas, numa transação só e sem contexto: entra validada de verdade e o FORCE volta', async () => {
      for (const filha of ['vazia', 'linha da A, válida', 'linha da B, válida'] as const) {
        await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha });
        expect(await desligarAcrescentarReligar()).toBe('passa');
        expect({ filha, ...(await estadoDaRestricao()) }).toEqual({
          filha,
          convalidated: true,
          violadoras: 0,
        });
        expect(await forceLigado()).toEqual([true, true]);
        expect(await recusas(MAE_QUE_NAO_EXISTE)).toEqual(RECUSA_DAS_DUAS);
        expect(await recusas(MAE_DA_B)).toEqual(RECUSA_DAS_DUAS);
      }
    });

    test('saída 1 — com linha que viola, de qualquer oficina, FALHA; a transação desfeita não deixa restrição e não deixa o FORCE desligado', async () => {
      for (const filha of ['linha da A, sem mãe', 'linha da B, com mãe da A'] as const) {
        await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha });
        expect(await desligarAcrescentarReligar()).toBe(VIOLA_A_CHAVE);
        expect({ filha, ...(await estadoDaRestricao()) }).toEqual({
          filha,
          convalidated: null,
          violadoras: 1,
        });
        expect(await forceLigado()).toEqual([true, true]);
      }
    });

    test('saída 1 — enquanto a transação está com o FORCE desligado, outra sessão não lê nem grava na tabela: espera a trava', async () => {
      await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha: 'vazia' });
      const migrando = await dono.connect();
      try {
        await migrando.query('begin');
        for (const sql of DESLIGAR) await migrando.query(sql);
        for (const tabela of ['oficina.ensaio_mae', 'oficina.ensaio_filha']) {
          const espera = await codigoDe(() =>
            emTransacao(app, 'oficina A', async (cliente) => {
              await cliente.query(`set local lock_timeout = '200ms'`);
              await cliente.query(`select count(*) from ${tabela}`);
            }),
          );
          // 55P03: lock_not_available. A leitura não chega a ver a tabela sem FORCE.
          expect({ tabela, espera }).toEqual({ tabela, espera: '55P03' });
        }
      } finally {
        await migrando.query('rollback');
        migrando.release();
      }
      expect(await forceLigado()).toEqual([true, true]);
    });

    test('saída 2 — a chave NASCENDO no create table, apontando para tabela povoada e sob FORCE, sem contexto: entra, convalidated = true e recusa', async () => {
      await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha: 'vazia' });
      await comoDonoEmConexaoNova('nenhum', (cliente) =>
        cliente.query(
          `create table oficina.ensaio_filha_nova (
           id uuid primary key default gen_random_uuid(), empresa_id uuid not null,
           mae_id uuid not null,
           constraint ensaio_chave_nova ${CHAVE})`,
        ),
      );
      await dono.query(`select plataforma.aplicar_rls('oficina.ensaio_filha_nova')`);
      const { rows } = await admin.query(
        `select convalidated from pg_constraint where conname = 'ensaio_chave_nova'`,
      );
      expect(rows).toEqual([{ convalidated: true }]);
      for (const [mae, esperado] of [
        [MAE_QUE_NAO_EXISTE, VIOLA_A_CHAVE],
        [MAE_DA_B, VIOLA_A_CHAVE],
        [MAE_DA_A, 'passa'],
      ] as const) {
        const gravou = await codigoDe(async () => {
          const cliente = await admin.connect();
          try {
            await cliente.query('begin');
            await cliente.query(
              'insert into oficina.ensaio_filha_nova (empresa_id, mae_id) values ($1, $2)',
              [OFICINA_A, mae],
            );
          } finally {
            await cliente.query('rollback');
            cliente.release();
          }
        });
        expect({ mae, gravou }).toEqual({ mae, gravou: esperado });
      }
    });
  });

  describe('M4 — CHECK não passa pela política: é ele que sabe dizer se a tabela está vazia', () => {
    const GUARDA =
      'alter table oficina.ensaio_filha add constraint ensaio_tabela_vazia check (false)';

    test.each(['nenhum', 'oficina A', 'oficina nenhuma'] as const)(
      'check (false) em tabela VAZIA, contexto %s: entra',
      async (contexto) => {
        await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha: 'vazia' });
        expect(await codigoDe(() => comoDonoEmConexaoNova(contexto, (c) => c.query(GUARDA)))).toBe(
          'passa',
        );
      },
    );

    // O contexto da oficina A não enxerga a linha da B; o da oficina nenhuma não enxerga linha
    // alguma; sem contexto, um select falharia. O CHECK acusa a linha nos três.
    test.each(['nenhum', 'oficina A', 'oficina nenhuma'] as const)(
      'check (false) em tabela com UMA linha, da oficina B, contexto %s: FALHA citando a restrição',
      async (contexto) => {
        await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha: 'linha da B, válida' });
        let erro: { code?: string; message?: string } = {};
        try {
          await comoDonoEmConexaoNova(contexto, (c) => c.query(GUARDA));
        } catch (lancado) {
          erro = lancado as typeof erro;
        }
        expect(erro.code).toBe(VIOLA_O_CHECK);
        expect(erro.message).toContain('"ensaio_tabela_vazia"');
        const { rows } = await admin.query(
          `select 1 from pg_constraint where conname = 'ensaio_tabela_vazia'`,
        );
        expect(rows).toEqual([]);
      },
    );

    test('o contraste: a contagem que o dono faz em contexto diz ZERO para a tabela que tem linha de outra oficina', async () => {
      await montar({ ...FORCE_NAS_DUAS, mae: 'povoada', filha: 'linha da B, válida' });
      const contagem = await comoDonoEmConexaoNova('oficina A', (c) =>
        c.query<{ n: number }>('select count(*)::int as n from oficina.ensaio_filha'),
      );
      expect(contagem.rows).toEqual([{ n: 0 }]);
    });
  });
});
