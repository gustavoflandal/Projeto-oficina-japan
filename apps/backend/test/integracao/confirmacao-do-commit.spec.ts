/**
 * A unidade de trabalho só responde sucesso quando o PostgreSQL confirmou a transação.
 *
 * PostgreSQL real. A tabela de ensaio é criada aqui, com a política estrita, e as consultas de
 * aplicação rodam como `oficina_app`, o papel com que a API conecta.
 *
 * O que este arquivo guarda, medido em 24/12/2026 com `pg` 8.23.0 no Node e PostgreSQL 16.15: o `commit`
 * de uma transação abortada não rejeita — o servidor desfaz e devolve a etiqueta `ROLLBACK`. Se um
 * erro de consulta for engolido dentro do trabalho, é só essa etiqueta que distingue "gravou" de
 * "não gravou nada". O primeiro bloco afirma o comportamento do servidor, sem a unidade de
 * trabalho; se ele mudar de versão para versão, é ali que aparece. O registro está em
 * docs/05-arquitetura/seguranca-e-multiempresa.md, "O commit que não confirma".
 *
 * Três situações diferentes, cada uma com o seu bloco:
 * 1. erro engolido dentro do trabalho → a unidade lança `TransacaoNaoConfirmada`;
 * 2. erro que subiu → a unidade desfaz e relança o erro ORIGINAL, como sempre fez;
 * 3. transação sã → confirma e devolve o que o trabalho devolveu, como sempre fez.
 */
import { randomUUID } from 'node:crypto';
import { DatabaseError, Pool, PoolClient } from 'pg';
import { aplicarMigracoes, pastaPadraoDeMigracoes } from '../../src/banco/migrar';
import {
  ContextoDeEmpresa,
  TransacaoNaoConfirmada,
  UnidadeDeTrabalho,
} from '../../src/banco/unidade-de-trabalho';
import { BancoDeTeste, criarBancoDeTeste } from './apoio/banco-de-teste';
import { criarPapeisDeConexaoAusentes } from './apoio/papeis-de-teste';
import { semearOficina } from './apoio/semeadura';

const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';

const daA: ContextoDeEmpresa = {
  empresaId: OFICINA_A,
  autor: { tipo: 'SISTEMA', nome: 'teste-da-confirmacao' },
  origem: 'TAREFA',
};
const daB: ContextoDeEmpresa = { ...daA, empresaId: OFICINA_B };

const POLITICA_ESTRITA = `empresa_id = current_setting('app.empresa_id')::uuid`;

/** `invalid_text_representation`: o erro que os testes provocam de propósito. */
const TEXTO_NAO_E_NUMERO = '22P02';
/** `in_failed_sql_transaction`: o que toda consulta devolve depois que a transação abortou. */
const TRANSACAO_ABORTADA = '25P02';

let banco: BancoDeTeste;
/** Papel dono: prepara e confere por fora do RLS e por fora da conexão testada. */
let dono: Pool;
/** Uma conexão só: a transação seguinte reaproveita, com certeza, a conexão da anterior. */
let poolDeUmaConexao: Pool;
let unidade: UnidadeDeTrabalho;

async function descricoesVistasPeloDono(): Promise<string[]> {
  const { rows } = await dono.query<{ descricao: string }>(
    'select descricao from ensaio.ordem order by descricao',
  );
  return rows.map((linha) => linha.descricao);
}

async function incluir(cliente: PoolClient, empresaId: string, descricao: string): Promise<void> {
  await cliente.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2)', [
    empresaId,
    descricao,
  ]);
}

/** Consulta que o servidor recusa e que aborta a transação em curso. */
function consultaQueFalha(cliente: PoolClient): Promise<unknown> {
  return cliente.query(`select 'não é número'::int`);
}

/** O defeito que este arquivo existe para pegar: a consulta falha e ninguém fica sabendo. */
async function engolirOErroDe(consulta: Promise<unknown>): Promise<string | undefined> {
  try {
    await consulta;
    return undefined;
  } catch (erro) {
    return (erro as DatabaseError).code;
  }
}

async function capturar(promessa: Promise<unknown>): Promise<unknown> {
  try {
    await promessa;
  } catch (erro) {
    return erro;
  }
  throw new Error('A promessa cumpriu; o teste esperava rejeição');
}

beforeAll(async () => {
  banco = await criarBancoDeTeste('oficina_teste_confirmacao');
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
  await semearOficina(dono, { id: OFICINA_A, nome: 'Oficina A' });
  await semearOficina(dono, { id: OFICINA_B, nome: 'Oficina B' });
  poolDeUmaConexao = new Pool({
    connectionString: banco.url,
    options: '-c role=oficina_app',
    max: 1,
  });
  unidade = new UnidadeDeTrabalho(poolDeUmaConexao);
});

beforeEach(async () => {
  await dono.query('truncate ensaio.ordem');
});

afterAll(async () => {
  await poolDeUmaConexao?.end();
  await dono?.end();
  await banco?.derrubar();
});

describe('O que o servidor faz, sem a unidade de trabalho (a medição)', () => {
  test('as consultas rodam como oficina_app, sem superusuário e sem BYPASSRLS', async () => {
    const { rows } = await poolDeUmaConexao.query(
      `select current_user as papel, rolsuper, rolbypassrls
         from pg_roles where rolname = current_user`,
    );
    expect(rows).toEqual([{ papel: 'oficina_app', rolsuper: false, rolbypassrls: false }]);
  });

  test('commit de transação sã devolve a etiqueta COMMIT e a linha fica', async () => {
    const conexao = await poolDeUmaConexao.connect();
    try {
      await conexao.query('begin');
      await conexao.query(`select set_config('app.empresa_id', $1, true)`, [OFICINA_A]);
      await incluir(conexao, OFICINA_A, 'sã');
      const confirmacao = await conexao.query('commit');
      expect(confirmacao.command).toBe('COMMIT');
    } finally {
      conexao.release();
    }
    expect(await descricoesVistasPeloDono()).toEqual(['sã']);
  });

  test('commit de transação abortada NÃO rejeita: devolve a etiqueta ROLLBACK e nada fica', async () => {
    const conexao = await poolDeUmaConexao.connect();
    try {
      await conexao.query('begin');
      await conexao.query(`select set_config('app.empresa_id', $1, true)`, [OFICINA_A]);
      await incluir(conexao, OFICINA_A, 'antes do erro');
      expect(await engolirOErroDe(consultaQueFalha(conexao))).toBe(TEXTO_NAO_E_NUMERO);
      // Com a transação abortada, toda consulta seguinte é recusada — menos o commit.
      expect(await engolirOErroDe(incluir(conexao, OFICINA_A, 'depois do erro'))).toBe(
        TRANSACAO_ABORTADA,
      );
      const confirmacao = await conexao.query('commit');
      expect(confirmacao.command).toBe('ROLLBACK');
    } finally {
      conexao.release();
    }
    expect(await descricoesVistasPeloDono()).toEqual([]);
  });
});

describe('Erro engolido dentro do trabalho: a unidade lança em vez de responder sucesso', () => {
  test('gravação, erro engolido e retorno normal: rejeita com TransacaoNaoConfirmada e nada fica', async () => {
    let trabalhoChegouAoFim = false;
    const erro = await capturar(
      unidade.emTransacao(daA, async (cliente) => {
        await incluir(cliente, OFICINA_A, 'antes do erro');
        expect(await engolirOErroDe(consultaQueFalha(cliente))).toBe(TEXTO_NAO_E_NUMERO);
        trabalhoChegouAoFim = true;
        return 'o trabalho acha que gravou';
      }),
    );

    // O trabalho não lançou: quem recusou foi a conferência do commit, e só ela.
    expect(trabalhoChegouAoFim).toBe(true);
    expect(erro).toBeInstanceOf(TransacaoNaoConfirmada);
    expect(await descricoesVistasPeloDono()).toEqual([]);
  });

  test('o erro diz o que houve: nome próprio, a etiqueta recebida e que nada foi gravado', async () => {
    const erro = (await capturar(
      unidade.emTransacao(daA, async (cliente) => {
        await engolirOErroDe(consultaQueFalha(cliente));
      }),
    )) as TransacaoNaoConfirmada;

    expect(erro.name).toBe('TransacaoNaoConfirmada');
    expect(erro.etiqueta).toBe('ROLLBACK');
    expect(erro.message).toContain('não foi confirmada');
    expect(erro.message).toContain('ROLLBACK');
    expect(erro.message).toContain('nada foi gravado');
    // Não se parece com erro de consulta nem de rede: não é DatabaseError e não tem SQLSTATE.
    expect(erro).not.toBeInstanceOf(DatabaseError);
    expect((erro as unknown as { code?: unknown }).code).toBeUndefined();
  });

  test('vale também para trabalho que só lê: transação abortada não devolve resultado', async () => {
    await dono.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2)', [
      OFICINA_A,
      'já estava',
    ]);
    const erro = await capturar(
      unidade.emTransacao(daA, async (cliente) => {
        const { rows } = await cliente.query('select descricao from ensaio.ordem');
        await engolirOErroDe(consultaQueFalha(cliente));
        return rows;
      }),
    );
    expect(erro).toBeInstanceOf(TransacaoNaoConfirmada);
  });

  test('a conexão volta sã ao pool: a transação seguinte grava, na oficina dela e só nela', async () => {
    await capturar(
      unidade.emTransacao(daA, async (cliente) => {
        await incluir(cliente, OFICINA_A, 'perdida');
        await engolirOErroDe(consultaQueFalha(cliente));
      }),
    );

    // Pool de uma conexão: esta transação usa a mesma conexão da que não confirmou.
    const vistas = await unidade.emTransacao(daB, async (cliente) => {
      await incluir(cliente, OFICINA_B, 'da B, depois');
      const { rows } = await cliente.query<{ descricao: string }>(
        'select descricao from ensaio.ordem',
      );
      return rows.map((linha) => linha.descricao);
    });

    expect(vistas).toEqual(['da B, depois']);
    expect(await descricoesVistasPeloDono()).toEqual(['da B, depois']);
    expect(poolDeUmaConexao.totalCount).toBe(1);
  });

  test('erro engolido com SAVEPOINT desfeito não aborta a transação: confirma e grava', async () => {
    // A forma de tolerar uma consulta que falha sem perder o resto. A conferência não a atinge.
    const devolvido = await unidade.emTransacao(daA, async (cliente) => {
      await incluir(cliente, OFICINA_A, 'antes do ponto');
      await cliente.query('savepoint tentativa');
      expect(await engolirOErroDe(consultaQueFalha(cliente))).toBe(TEXTO_NAO_E_NUMERO);
      await cliente.query('rollback to savepoint tentativa');
      await incluir(cliente, OFICINA_A, 'depois do ponto');
      return 'confirmada';
    });

    expect(devolvido).toBe('confirmada');
    expect(await descricoesVistasPeloDono()).toEqual(['antes do ponto', 'depois do ponto']);
  });
});

describe('Erro que subiu: a unidade desfaz e relança o erro original, como antes', () => {
  test('erro de consulta que sobe chega a quem chamou como o próprio erro do banco', async () => {
    const erro = await capturar(
      unidade.emTransacao(daA, async (cliente) => {
        await incluir(cliente, OFICINA_A, 'antes do erro');
        await consultaQueFalha(cliente);
      }),
    );

    expect(erro).toBeInstanceOf(DatabaseError);
    expect(erro).not.toBeInstanceOf(TransacaoNaoConfirmada);
    expect((erro as DatabaseError).code).toBe(TEXTO_NAO_E_NUMERO);
    expect(await descricoesVistasPeloDono()).toEqual([]);
  });

  test('erro do próprio trabalho, sem consulta que falhe, chega a quem chamou como é', async () => {
    const original = new Error('regra de negócio recusou');
    const erro = await capturar(
      unidade.emTransacao(daA, async (cliente) => {
        await incluir(cliente, OFICINA_A, 'antes do erro');
        throw original;
      }),
    );

    expect(erro).toBe(original);
    expect(await descricoesVistasPeloDono()).toEqual([]);
  });

  test('erro engolido e, depois, outro erro que sobe: vale o que subiu', async () => {
    const original = new Error('subiu depois do engolido');
    const erro = await capturar(
      unidade.emTransacao(daA, async (cliente) => {
        await engolirOErroDe(consultaQueFalha(cliente));
        throw original;
      }),
    );

    expect(erro).toBe(original);
  });
});

describe('Transação sã: confirma e devolve exatamente o que o trabalho devolveu', () => {
  test('devolve o mesmo objeto que o trabalho devolveu, e a linha fica', async () => {
    const valor = { id: randomUUID(), itens: [1, 2, 3] };
    const devolvido = await unidade.emTransacao(daA, async (cliente) => {
      await incluir(cliente, OFICINA_A, 'gravada');
      return valor;
    });

    expect(devolvido).toBe(valor);
    expect(await descricoesVistasPeloDono()).toEqual(['gravada']);
  });

  test.each([
    ['undefined', undefined],
    ['null', null],
    ['zero', 0],
    ['texto vazio', ''],
    ['falso', false],
  ])(
    'trabalho que devolve %s: a unidade devolve o mesmo, sem confundir com falha',
    async (_, valor) => {
      const devolvido = await unidade.emTransacao(daA, async (cliente) => {
        await incluir(cliente, OFICINA_A, 'gravada');
        return valor;
      });

      expect(devolvido).toBe(valor);
      expect(await descricoesVistasPeloDono()).toEqual(['gravada']);
    },
  );

  test('trabalho que só lê confirma e devolve as linhas lidas', async () => {
    await dono.query('insert into ensaio.ordem (empresa_id, descricao) values ($1, $2)', [
      OFICINA_A,
      'já estava',
    ]);
    const lidas = await unidade.emTransacao(daA, async (cliente) => {
      const { rows } = await cliente.query<{ descricao: string }>(
        'select descricao from ensaio.ordem',
      );
      return rows.map((linha) => linha.descricao);
    });
    expect(lidas).toEqual(['já estava']);
  });
});

describe('O que a conferência não vê (medido, para ninguém contar com ela)', () => {
  test('trabalho que encerra a transação por conta própria: o commit da unidade devolve COMMIT', async () => {
    // Com `rollback` emitido dentro do trabalho, o `commit` da unidade roda fora de transação: o
    // servidor avisa (WARNING 25P01) e devolve a etiqueta COMMIT. A etiqueta não distingue esse
    // caso. Nenhum serviço do projeto encerra a transação por dentro; se um dia este teste cair,
    // o registro em seguranca-e-multiempresa.md tem de mudar junto.
    const avisos: (string | undefined)[] = [];
    const devolvido = await unidade.emTransacao(daA, async (cliente) => {
      // O ouvinte fica na conexão do pool de propósito: o aviso chega depois de o trabalho
      // retornar, durante o `commit` da unidade. O pool é só deste arquivo.
      cliente.on('notice', (aviso) => avisos.push(aviso.code));
      await incluir(cliente, OFICINA_A, 'desfeita por dentro');
      await cliente.query('rollback');
      return 'respondeu sucesso';
    });

    expect(devolvido).toBe('respondeu sucesso');
    expect(avisos).toEqual(['25P01']);
    expect(await descricoesVistasPeloDono()).toEqual([]);
  });
});
