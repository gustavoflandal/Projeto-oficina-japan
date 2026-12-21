/**
 * Leitura dos arquivos de migração: NNNN_nome.sql, aplicados em ordem, só para frente.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Migracao {
  readonly versao: string;
  readonly nome: string;
  readonly sql: string;
  readonly resumo: string;
}

const NOME_VALIDO = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export function interpretarNome(arquivo: string): { versao: string; nome: string } {
  const partes = NOME_VALIDO.exec(arquivo);
  if (partes === null) {
    throw new Error(`Arquivo de migração fora do padrão NNNN_nome.sql: ${arquivo}`);
  }
  return { versao: partes[1], nome: partes[2] };
}

export function resumoSha256(texto: string): string {
  return createHash('sha256').update(texto, 'utf8').digest('hex');
}

export function lerMigracoes(pasta: string): Migracao[] {
  const arquivos = readdirSync(pasta)
    .filter((arquivo) => arquivo.endsWith('.sql'))
    .sort();
  const versoes = new Set<string>();
  const migracoes = arquivos.map((arquivo) => {
    const { versao, nome } = interpretarNome(arquivo);
    if (versoes.has(versao)) throw new Error(`Versão de migração repetida: ${versao}`);
    versoes.add(versao);
    const sql = readFileSync(join(pasta, arquivo), 'utf8');
    return { versao, nome, sql, resumo: resumoSha256(sql) };
  });
  if (migracoes.length === 0) throw new Error(`Nenhuma migração encontrada em ${pasta}`);
  return migracoes;
}
