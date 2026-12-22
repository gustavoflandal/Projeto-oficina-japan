/**
 * Banco de teste migrado como em produção gerenciada: o dono do banco, que aplica as migrações e
 * fica dono das tabelas, NÃO é superusuário e não tem BYPASSRLS.
 *
 * Isso importa para a RLS (RG-001): superusuário ignora RLS mesmo com FORCE. Com dono comum, o
 * teste consegue provar o FORCE — o dono consultando a própria tabela — e o migrador roda sem o
 * privilégio que serviço gerenciado não dá.
 *
 * Três conexões, três papéis:
 * - `admin`: superusuário de TESTE_BANCO_URL_ADMIN. Semeia e confere por fora da RLS. Nunca é
 *   usado para afirmar isolamento.
 * - `dono`: o dono comum. Aplica as migrações e é dono das tabelas.
 * - `comoAplicacao()`: oficina_app, como a API conecta.
 */
import { escapeIdentifier, Pool } from 'pg';
import { aplicarMigracoes, pastaPadraoDeMigracoes } from '../../../src/banco/migrar';
import { criarBancoDeTeste } from './banco-de-teste';
import { criarPapeisDeConexaoAusentes, PREFIXO_DE_PAPEL_DESCARTAVEL } from './papeis-de-teste';

export interface BancoMigrado {
  readonly admin: Pool;
  readonly dono: Pool;
  readonly papelDono: string;
  comoAplicacao(maximo: number): Pool;
  comoPapel(papel: string, maximo: number): Pool;
  derrubar(): Promise<void>;
}

/**
 * Conexão ociosa que o servidor derruba emite 'error' no pool. Sem ouvinte, o evento vira exceção
 * não capturada e a bateria acusa erro sem dizer de onde; com ele, fica escrito qual pool foi.
 */
function comOuvinteDeErro(pool: Pool, nome: string): Pool {
  pool.on('error', (erro) => {
    process.stderr.write(
      `[apoio de teste] conexão ociosa do pool "${nome}" caiu: ${erro.message}\n`,
    );
  });
  return pool;
}

export async function criarBancoMigrado(nome: string): Promise<BancoMigrado> {
  const banco = await criarBancoDeTeste(nome);
  // Nome fixo por banco: a sobra de uma execução interrompida é derrubada aqui, sem varredura.
  const papelDono = `${PREFIXO_DE_PAPEL_DESCARTAVEL}dono_${nome.replace('oficina_teste_', '')}`;
  const admin = comOuvinteDeErro(new Pool({ connectionString: banco.url, max: 2 }), 'admin');
  const comoPapel = (papel: string, maximo: number): Pool =>
    comOuvinteDeErro(
      new Pool({ connectionString: banco.url, options: `-c role=${papel}`, max: maximo }),
      papel,
    );
  await admin.query(`drop role if exists ${escapeIdentifier(papelDono)}`);
  await admin.query(
    `create role ${escapeIdentifier(papelDono)} nologin nosuperuser nobypassrls nocreatedb nocreaterole`,
  );
  await admin.query(
    `alter database ${escapeIdentifier(nome)} owner to ${escapeIdentifier(papelDono)}`,
  );
  await criarPapeisDeConexaoAusentes(admin);
  const dono = comoPapel(papelDono, 2);
  await aplicarMigracoes(dono, { pasta: pastaPadraoDeMigracoes() });
  return {
    admin,
    dono,
    papelDono,
    comoPapel,
    comoAplicacao: (maximo) => comoPapel('oficina_app', maximo),
    async derrubar() {
      await dono.end();
      await admin.end();
      await banco.derrubar();
      // Depois do banco: o papel era dono dele.
      const cluster = new Pool({ connectionString: process.env.TESTE_BANCO_URL_ADMIN, max: 1 });
      try {
        await cluster.query(`drop role if exists ${escapeIdentifier(papelDono)}`);
      } finally {
        await cluster.end();
      }
    },
  };
}
