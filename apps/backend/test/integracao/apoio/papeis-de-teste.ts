/**
 * Papéis no teste de integração. Papel é objeto do cluster, e o cluster do teste pode ser o que
 * hospeda o banco de desenvolvimento. Duas regras:
 *
 * 1. Teste nunca altera oficina_app nem oficina_worker: nem senha, nem atributo. Se já existem,
 *    ficam como estão; se faltam, são criados, porque a migração 0001 concede privilégios a eles.
 * 2. Teste que precisa de papel com privilégio indevido (BYPASSRLS e afins) usa papel descartável
 *    e o derruba ao final.
 */
import { randomBytes } from 'node:crypto';
import { escapeIdentifier, Pool } from 'pg';
import { garantirPapeis, PAPEIS_DE_CONEXAO } from '../../../src/banco/migrar';

/** Cria só os papéis de conexão que faltam no cluster. Os que existem não são tocados. */
export async function criarPapeisDeConexaoAusentes(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ rolname: string }>(
    'select rolname from pg_roles where rolname = any($1)',
    [[...PAPEIS_DE_CONEXAO]],
  );
  const existentes = new Set(rows.map((linha) => linha.rolname));
  const ausentes = PAPEIS_DE_CONEXAO.filter((papel) => !existentes.has(papel));
  if (ausentes.length === 0) return;
  // Senha sorteada: ninguém entra com ela; o migrador de verdade define a senha depois.
  await garantirPapeis(
    pool,
    Object.fromEntries(ausentes.map((papel) => [papel, randomBytes(24).toString('hex')])),
  );
}

export const PREFIXO_DE_PAPEL_DESCARTAVEL = 'oficina_teste_papel_';

export function nomeDePapelDescartavel(): string {
  return `${PREFIXO_DE_PAPEL_DESCARTAVEL}${randomBytes(6).toString('hex')}`;
}

export async function derrubarPapeisDescartaveis(pool: Pool, papeis: string[]): Promise<void> {
  // Do último para o primeiro: papel criado por outro descartável cai antes do criador.
  for (const papel of [...papeis].reverse()) {
    if (!papel.startsWith(PREFIXO_DE_PAPEL_DESCARTAVEL)) {
      throw new Error(`Só papel descartável pode ser derrubado pelo teste: ${papel}`);
    }
    await pool.query(`drop role if exists ${escapeIdentifier(papel)}`);
  }
}

/**
 * Derruba todo papel descartável que sobrou no cluster: processo morto não roda afterAll, e o
 * cluster pode ser o do banco de desenvolvimento.
 */
export async function varrerPapeisDescartaveis(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ rolname: string }>(
    'select rolname from pg_catalog.pg_roles where starts_with(rolname, $1) order by oid',
    [PREFIXO_DE_PAPEL_DESCARTAVEL],
  );
  await derrubarPapeisDescartaveis(
    pool,
    rows.map((linha) => linha.rolname),
  );
}
