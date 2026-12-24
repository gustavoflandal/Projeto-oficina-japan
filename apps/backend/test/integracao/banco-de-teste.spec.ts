/**
 * O apoio que derruba o banco de teste. Conexão que sobra aberta na hora da derrubada é o que
 * fazia a bateria terminar com "Unhandled Error 57P01" de vez em quando; se sobrar, a derrubada
 * tem de acusar quem sobrou, e não seguir calada.
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { pastaPadraoDeMigracoes } from '../../src/banco/migrar';
import { criarBancoDeTeste } from './apoio/banco-de-teste';
import { criarBancoMigradoCom } from './apoio/banco-migrado';
import { PREFIXO_DE_PAPEL_DESCARTAVEL } from './apoio/papeis-de-teste';

async function bancoExiste(nome: string): Promise<boolean> {
  const cliente = new Client({ connectionString: process.env.TESTE_BANCO_URL_ADMIN });
  await cliente.connect();
  try {
    const { rowCount } = await cliente.query('select 1 from pg_database where datname = $1', [
      nome,
    ]);
    return rowCount === 1;
  } finally {
    await cliente.end();
  }
}

describe('Derrubada do banco de teste', () => {
  test('sem conexão aberta, derruba sem reclamar', async () => {
    const banco = await criarBancoDeTeste('oficina_teste_apoio_limpo');
    await banco.derrubar();
    expect(await bancoExiste('oficina_teste_apoio_limpo')).toBe(false);
  });

  test('conexão que sobrou aberta é acusada com pid, papel, aplicação, estado e consulta', async () => {
    const banco = await criarBancoDeTeste('oficina_teste_apoio_sobra');
    const esquecida = new Client({
      connectionString: banco.url,
      application_name: 'conexao-esquecida',
    });
    // A derrubada com force mata esta conexão; sem ouvinte o erro derrubaria o processo.
    const quedas: Error[] = [];
    esquecida.on('error', (erro) => quedas.push(erro));
    await esquecida.connect();
    const { rows } = await esquecida.query<{ pid: number }>('select pg_backend_pid() as pid');

    const acusacao = await banco.derrubar(200).catch((erro: unknown) => erro);
    expect(acusacao).toBeInstanceOf(Error);
    const mensagem = (acusacao as Error).message;
    expect(mensagem).toContain('oficina_teste_apoio_sobra');
    expect(mensagem).toContain(`pid=${rows[0]!.pid}`);
    expect(mensagem).toContain('usename=');
    expect(mensagem).toContain('application_name=conexao-esquecida');
    expect(mensagem).toContain('state=idle');
    expect(mensagem).toContain('query=select pg_backend_pid() as pid');
    // Acusar não deixa lixo: o banco foi derrubado assim mesmo.
    expect(await bancoExiste('oficina_teste_apoio_sobra')).toBe(false);
    await esquecida.end().catch(() => undefined);
  });
  test('a derrubada fecha a porta antes de contar: enquanto espera, ninguém mais conecta', async () => {
    const banco = await criarBancoDeTeste('oficina_teste_apoio_porta');
    const esquecida = new Client({ connectionString: banco.url });
    esquecida.on('error', () => undefined);
    await esquecida.connect();

    // A conexão esquecida segura a derrubada no prazo; no meio dele, alguém tenta entrar.
    const derrubada = banco.derrubar(600).catch((erro: unknown) => erro);
    await new Promise((resolver) => setTimeout(resolver, 200));
    const atrasada = new Client({ connectionString: banco.url });
    atrasada.on('error', () => undefined);
    const entrada = await atrasada.connect().then(
      () => 'entrou',
      (erro: Error) => erro.message,
    );
    if (entrada === 'entrou') await atrasada.end().catch(() => undefined);
    expect(entrada).toContain('is not currently accepting connections');

    // Só a que já estava dentro é acusada: a que chegou depois nem entrou.
    const acusacao = (await derrubada) as Error;
    expect(acusacao.message).toContain('1 conexão(ões)');
    expect(await bancoExiste('oficina_teste_apoio_porta')).toBe(false);
    await esquecida.end().catch(() => undefined);
  });

  test('banco que sobrou de uma execução interrompida, já de porta fechada, é recriado', async () => {
    const banco = await criarBancoDeTeste('oficina_teste_apoio_resto');
    const admin = new Client({ connectionString: process.env.TESTE_BANCO_URL_ADMIN });
    await admin.connect();
    try {
      await admin.query('alter database oficina_teste_apoio_resto allow_connections false');
    } finally {
      await admin.end();
    }
    const deNovo = await criarBancoDeTeste('oficina_teste_apoio_resto');
    const cliente = new Client({ connectionString: deNovo.url });
    await cliente.connect();
    await cliente.end();
    await deNovo.derrubar();
    expect(await bancoExiste('oficina_teste_apoio_resto')).toBe(false);
    // O primeiro apoio aponta para um banco que já não existe: derrubar de novo não reclama.
    await banco.derrubar();
  });
});

/**
 * O apoio que cria o banco migrado, quando o PREPARO falha. Quem chama não recebe nada para
 * derrubar, então é o apoio que tem de não deixar sobra — sem depender de outro arquivo de teste
 * rodar depois e recriar o mesmo banco. O caminho que causou isto na CAD-2A: migração que falha
 * (a 0009 com defeito plantado) no `beforeAll` de um arquivo, e o papel dono ficando no cluster
 * para o caso "Resíduo no cluster" de outro arquivo acusar, ou não, conforme a ordem.
 */
describe('Banco migrado cujo preparo falha', () => {
  const NOME = 'oficina_teste_apoio_preparo_falha';
  const PAPEL_DONO = `${PREFIXO_DE_PAPEL_DESCARTAVEL}dono_apoio_preparo_falha`;
  const pastas: string[] = [];

  /** A pasta real e, depois dela, uma migração que falha DEPOIS de criar uma tabela. */
  function pastaQueFalha(): string {
    const pasta = mkdtempSync(join(tmpdir(), 'oficina-apoio-'));
    pastas.push(pasta);
    cpSync(pastaPadraoDeMigracoes(), pasta, { recursive: true });
    writeFileSync(
      join(pasta, '9999_falha_no_preparo.sql'),
      `create table oficina.sobra_do_preparo (id int);
       do $$ begin raise exception 'falha_plantada_no_preparo'; end $$;`,
    );
    return pasta;
  }

  async function noCluster(): Promise<{ papeis: string[]; bancos: string[]; conexoes: number }> {
    const cliente = new Client({ connectionString: process.env.TESTE_BANCO_URL_ADMIN });
    await cliente.connect();
    try {
      const { rows } = await cliente.query<{
        papeis: string[];
        bancos: string[];
        conexoes: number;
      }>(
        `select coalesce((select array_agg(rolname::text) from pg_roles where rolname = $2), '{}')
                  as papeis,
                coalesce((select array_agg(datname::text) from pg_database where datname = $1), '{}')
                  as bancos,
                (select count(*)::int from pg_stat_activity where datname = $1) as conexoes`,
        [NOME, PAPEL_DONO],
      );
      return rows[0]!;
    } finally {
      await cliente.end();
    }
  }
  const NADA = { papeis: [], bancos: [], conexoes: 0 };

  afterAll(() => {
    for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
  });

  test('a migração que falha no preparo sobe com o erro dela, e não fica papel dono, banco nem conexão no cluster', async () => {
    expect(await noCluster()).toEqual(NADA);
    await expect(criarBancoMigradoCom(NOME, pastaQueFalha())).rejects.toThrow(
      /Falha na migração 9999_falha_no_preparo: falha_plantada_no_preparo/,
    );
    expect(await noCluster()).toEqual(NADA);
  });

  test('o controle: com a pasta real o preparo entrega o banco com o papel dono, e a derrubada de sempre os tira', async () => {
    const banco = await criarBancoMigradoCom(NOME, pastaPadraoDeMigracoes());
    expect(banco.papelDono).toBe(PAPEL_DONO);
    expect(await noCluster()).toMatchObject({ papeis: [PAPEL_DONO], bancos: [NOME] });
    await banco.derrubar();
    expect(await noCluster()).toEqual(NADA);
  });
});
