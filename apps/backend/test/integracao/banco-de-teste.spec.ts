/**
 * O apoio que derruba o banco de teste. Conexão que sobra aberta na hora da derrubada é o que
 * fazia a bateria terminar com "Unhandled Error 57P01" de vez em quando; se sobrar, a derrubada
 * tem de acusar quem sobrou, e não seguir calada.
 */
import { Client } from 'pg';
import { criarBancoDeTeste } from './apoio/banco-de-teste';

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
