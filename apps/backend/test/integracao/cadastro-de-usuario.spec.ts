/**
 * Papel do usuário (ADR-0020): a coluna plataforma.usuario.papel e a regra de que o primeiro
 * usuário de uma oficina nasce dono. Quem COBRA o papel nas rotas é a guarda, noutra bateria.
 *
 * PostgreSQL 16 real, com a aplicação conectada como oficina_app, debaixo da RLS.
 */
import { randomUUID } from 'node:crypto';
import { Client, Pool } from 'pg';
import { ContextoDeEmpresa, UnidadeDeTrabalho } from '../../src/banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../../src/comum/erro';
import { CadastroDeUsuario } from '../../src/seguranca/cadastro-de-usuario';
import type { Papel } from '../../src/seguranca/declaracoes';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import { HASH_DE_TESTE, semearOficina } from './apoio/semeadura';

const SENHA = 'senha-de-ensaio-comprida';

let banco: BancoMigrado;
let admin: Pool;
let app: Pool;
let cadastro: CadastroDeUsuario;

function contextoDa(empresaId: string): ContextoDeEmpresa {
  return {
    empresaId,
    autor: { tipo: 'SISTEMA', nome: 'teste-de-cadastro-de-usuario' },
    origem: 'TAREFA',
  };
}

/** Oficina recém-semeada, sem usuário nenhum. */
async function oficinaNova(): Promise<string> {
  const id = randomUUID();
  await semearOficina(admin, { id, nome: `Oficina ${id.slice(0, 8)}` });
  return id;
}

const emailNovo = (): string => `u-${randomUUID()}@oficina.jp`;

async function cadastrar(empresaId: string, papel: Papel, email = emailNovo()): Promise<string> {
  return (await cadastro.criar(contextoDa(empresaId), { email, senha: SENHA, papel })).usuarioId;
}

/** Lido por fora da RLS, pelo superusuário do teste: confere o que ficou gravado de fato. */
async function papelGravado(usuarioId: string): Promise<string> {
  const { rows } = await admin.query<{ papel: string }>(
    'select papel from plataforma.usuario where id = $1',
    [usuarioId],
  );
  return rows[0]!.papel;
}

beforeAll(async () => {
  banco = await criarBancoMigrado('oficina_teste_cadastro_de_usuario');
  admin = banco.admin;
  app = banco.comoAplicacao(4);
  cadastro = new CadastroDeUsuario(new UnidadeDeTrabalho(app));
});

afterAll(async () => {
  if (app !== undefined) await app.end();
  if (banco !== undefined) await banco.derrubar();
});

describe('Coluna plataforma.usuario.papel (ADR-0020)', () => {
  const INSERIR = `insert into plataforma.usuario (empresa_id, email, senha_hash, papel)
                   values ($1, $2, $3, $4)`;

  test('papel é obrigatório e restrito', async () => {
    const oficina = await oficinaNova();
    for (const invalido of ['gerente', 'DONO', 'Mecanico', 'mecânico', '', ' dono']) {
      await expect(
        admin.query(INSERIR, [oficina, emailNovo(), HASH_DE_TESTE, invalido]),
        `papel "${invalido}"`,
      ).rejects.toThrow(/usuario_papel_check/);
    }
    await expect(admin.query(INSERIR, [oficina, emailNovo(), HASH_DE_TESTE, null])).rejects.toThrow(
      /null value in column "papel"/,
    );
    for (const valido of ['dono', 'mecanico']) {
      await expect(
        admin.query(INSERIR, [oficina, emailNovo(), HASH_DE_TESTE, valido]),
      ).resolves.toMatchObject({ rowCount: 1 });
    }
  });

  test('a coluna não tem valor padrão', async () => {
    const { rows } = await admin.query(
      `select column_default, is_nullable, data_type
         from information_schema.columns
        where table_schema = 'plataforma' and table_name = 'usuario' and column_name = 'papel'`,
    );
    expect(rows).toEqual([{ column_default: null, is_nullable: 'NO', data_type: 'text' }]);
  });

  test('inserir usuário sem declarar o papel é recusado: ninguém nasce dono em silêncio', async () => {
    const oficina = await oficinaNova();
    await expect(
      admin.query(
        'insert into plataforma.usuario (empresa_id, email, senha_hash) values ($1, $2, $3)',
        [oficina, emailNovo(), HASH_DE_TESTE],
      ),
    ).rejects.toThrow(/null value in column "papel"/);
  });
});

/**
 * A tipagem não segura quem chama sem tipo (corpo de requisição, planilha). Sem conferência, o
 * valor chegaria à restrição usuario_papel_check e subiria como erro cru do PostgreSQL.
 */
describe('Papel inválido no cadastro é recusado antes do banco', () => {
  const INVALIDOS = ['gerente', 'DONO', 'Mecanico', 'mecânico', '', ' dono', null, undefined, 1];

  test.each(INVALIDOS)('papel %j: erro de negócio, e nada é gravado', async (invalido) => {
    // Oficina vazia e oficina com dono: no primeiro usuário o papel pedido é ignorado, e mesmo
    // assim valor inválido não passa.
    const [vazia, comDono] = [await oficinaNova(), await oficinaNova()];
    await cadastrar(comDono, 'dono');
    const espiao = vi.spyOn(Client.prototype, 'query');
    try {
      for (const oficina of [vazia, comDono]) {
        const recusa = await cadastro
          .criar(contextoDa(oficina), {
            email: emailNovo(),
            senha: SENHA,
            papel: invalido as never,
          })
          .catch((erro: unknown) => erro);
        expect(recusa).toBeInstanceOf(ErroDeNegocio);
        expect(recusa).toMatchObject({ codigo: 'SEG_PAPEL_INVALIDO', opcoes: { campo: 'papel' } });
        // O erro não repete o valor recebido.
        if (typeof invalido === 'string' && invalido.trim() !== '') {
          expect((recusa as Error).message).not.toContain(invalido.trim());
        }
      }
      // Recusado na entrada: nenhuma consulta saiu.
      expect(espiao).not.toHaveBeenCalled();
    } finally {
      espiao.mockRestore();
    }
    const { rows } = await admin.query<{ empresa_id: string; total: number }>(
      `select empresa_id, count(*)::int as total from plataforma.usuario
        where empresa_id = any($1) group by empresa_id`,
      [[vazia, comDono]],
    );
    expect(rows).toEqual([{ empresa_id: comDono, total: 1 }]);
  });
});

describe('Primeiro usuário da oficina (ADR-0020)', () => {
  test('o primeiro usuário da oficina nasce dono', async () => {
    const pedindoMecanico = await cadastrar(await oficinaNova(), 'mecanico');
    const pedindoDono = await cadastrar(await oficinaNova(), 'dono');
    expect(await papelGravado(pedindoMecanico)).toBe('dono');
    expect(await papelGravado(pedindoDono)).toBe('dono');
  });

  test('o segundo usuário nasce com o papel pedido', async () => {
    const oficina = await oficinaNova();
    await cadastrar(oficina, 'dono');
    const mecanico = await cadastrar(oficina, 'mecanico');
    const outroDono = await cadastrar(oficina, 'dono');
    const outroMecanico = await cadastrar(oficina, 'mecanico');
    expect(await papelGravado(mecanico)).toBe('mecanico');
    expect(await papelGravado(outroDono)).toBe('dono');
    expect(await papelGravado(outroMecanico)).toBe('mecanico');
  });

  test('usuário de outra oficina não conta: cada oficina tem o seu primeiro', async () => {
    const [a, b] = [await oficinaNova(), await oficinaNova()];
    await cadastrar(a, 'dono');
    await cadastrar(a, 'mecanico');
    expect(await papelGravado(await cadastrar(b, 'mecanico'))).toBe('dono');
  });

  test('cadastro desfeito não conta: o próximo ainda é o primeiro', async () => {
    const [ocupada, oficina] = [await oficinaNova(), await oficinaNova()];
    const emailTomado = emailNovo();
    await cadastrar(ocupada, 'dono', emailTomado);
    await expect(cadastrar(oficina, 'dono', emailTomado)).rejects.toMatchObject({
      codigo: 'SEG_CADASTRO_RECUSADO',
    });
    expect(await papelGravado(await cadastrar(oficina, 'mecanico'))).toBe('dono');
  });

  /**
   * Dois cadastros que se cruzam numa oficina vazia: sem serialização, nenhum enxerga o usuário
   * ainda não confirmado do outro, e os dois nascem donos — inclusive o que pediu mecânico.
   *
   * Nenhum relógio decide o resultado. O primeiro é segurado depois de gravar e antes do COMMIT.
   * O segundo é então solto, e o teste espera um de dois FATOS: o segundo terminou (não havia
   * fila) ou o banco mostra a sessão dele parada numa trava (havia). Só aí o primeiro termina.
   * Se nenhum dos dois acontecer, o teste estoura o prazo e falha; não passa por omissão.
   */
  test('dois primeiros cadastros que se cruzam: um nasce dono, o outro fica com o papel pedido', async () => {
    const oficina = await oficinaNova();
    let gravou!: () => void;
    let soltar!: () => void;
    const primeiroGravou = new Promise<void>((resolver) => (gravou = resolver));
    const portao = new Promise<void>((resolver) => (soltar = resolver));
    class UnidadeQueSeguraOCommit extends UnidadeDeTrabalho {
      override emTransacao<T>(
        contexto: ContextoDeEmpresa,
        trabalho: Parameters<UnidadeDeTrabalho['emTransacao']>[1],
      ): Promise<T> {
        return super.emTransacao(contexto, async (cliente, transacao) => {
          const resultado = await trabalho(cliente, transacao);
          gravou();
          await portao;
          return resultado as T;
        });
      }
    }
    const lento = new CadastroDeUsuario(new UnidadeQueSeguraOCommit(app));

    const primeiro = lento.criar(contextoDa(oficina), {
      email: emailNovo(),
      senha: SENHA,
      papel: 'mecanico',
    });
    let segundo: Promise<string> | undefined;
    try {
      // Se o primeiro falhar antes de gravar, a falha aparece aqui em vez de a espera não acabar.
      await Promise.race([primeiroGravou, primeiro]);
      let segundoTerminou = false;
      segundo = cadastrar(oficina, 'mecanico').finally(() => (segundoTerminou = true));
      // Não deixa a recusa do segundo virar rejeição solta enquanto o laço abaixo roda.
      segundo.catch(() => undefined);
      const haSessaoNaFila = async (): Promise<boolean> => {
        const { rows } = await admin.query<{ na_fila: boolean }>(
          `select exists (
             select 1 from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'
           ) as na_fila`,
        );
        return rows[0]!.na_fila;
      };
      let ficouNaFila = false;
      while (!segundoTerminou && !ficouNaFila) ficouNaFila = await haSessaoNaFila();
    } finally {
      // Aconteça o que acontecer acima, o primeiro é solto e as duas transações terminam: sem
      // isso a conexão fica presa e o encerramento do arquivo espera o prazo inteiro.
      soltar();
      await Promise.allSettled([primeiro, segundo]);
    }

    const papeis = [
      await papelGravado((await primeiro).usuarioId),
      await papelGravado(await segundo!),
    ];
    expect(papeis).toEqual(['dono', 'mecanico']);
  });

  test('a auditoria do cadastro leva o papel GRAVADO, não o pedido', async () => {
    const usuarioId = await cadastrar(await oficinaNova(), 'mecanico');
    const { rows } = await admin.query(
      'select acao, depois from plataforma.auditoria where entidade_id = $1',
      [usuarioId],
    );
    expect(rows).toEqual([{ acao: 'CRIAR', depois: { idioma: null, papel: 'dono' } }]);
  });

  /**
   * Proibição 13 do DOC-00 §7 [INVIOLÁVEL]: consulta de dado de oficina vai como texto, sem nome
   * de instrução preparada, e dentro da unidade de trabalho — isto é, na mesma conexão e depois
   * do `begin` e do set_config que dão o contexto de oficina.
   */
  test('a conferência do primeiro usuário roda como texto, sem nome, na transação do cadastro', async () => {
    const oficina = await oficinaNova();
    const espiao = vi.spyOn(Client.prototype, 'query');
    let chamadas: { cliente: unknown; argumentos: unknown[] }[];
    try {
      await cadastrar(oficina, 'mecanico');
      chamadas = espiao.mock.calls.map((argumentos, i) => ({
        cliente: espiao.mock.contexts[i],
        argumentos,
      }));
    } finally {
      espiao.mockRestore();
    }
    // Nenhuma chamada usa a forma de objeto, que é a única que aceita `name`.
    for (const { argumentos } of chamadas) expect(typeof argumentos[0]).toBe('string');
    const textos = chamadas.map(({ argumentos }) => String(argumentos[0]));
    const indice = (trecho: RegExp): number => textos.findIndex((texto) => trecho.test(texto));
    const inicio = indice(/^begin$/);
    const contexto = indice(/set_config\('app\.empresa_id'/);
    const trava = indice(/from plataforma\.empresa[\s\S]+for no key update/);
    const conferencia = indice(/select[\s\S]+from plataforma\.usuario/);
    const insercao = indice(/insert into plataforma\.usuario/);
    const fim = indice(/^commit$/);
    expect(inicio).toBeGreaterThanOrEqual(0);
    expect(contexto).toBeGreaterThan(inicio);
    expect(trava).toBeGreaterThan(contexto);
    expect(conferencia).toBeGreaterThan(trava);
    expect(insercao).toBeGreaterThan(conferencia);
    expect(fim).toBeGreaterThan(insercao);
    // Tudo na mesma conexão: a conferência não sai da transação.
    const conexoes = new Set(chamadas.slice(inicio, fim + 1).map(({ cliente }) => cliente));
    expect(conexoes.size).toBe(1);
  });
});
