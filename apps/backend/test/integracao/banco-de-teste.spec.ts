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
});
