import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { interpretarNome, lerMigracoes, resumoSha256 } from './migracoes';

/** Toda pasta temporária que este arquivo cria, para remover ao final: nada sobra em /tmp. */
const pastasTemporarias: string[] = [];

afterAll(() => {
  for (const pasta of pastasTemporarias) rmSync(pasta, { recursive: true, force: true });
});

function pastaCom(arquivos: Record<string, string>): string {
  const pasta = mkdtempSync(join(tmpdir(), 'oficina-migracoes-'));
  pastasTemporarias.push(pasta);
  for (const [nome, conteudo] of Object.entries(arquivos))
    writeFileSync(join(pasta, nome), conteudo);
  return pasta;
}

describe('Arquivos de migração', () => {
  it('interpreta versão e nome', () => {
    expect(interpretarNome('0001_fundacao.sql')).toEqual({ versao: '0001', nome: 'fundacao' });
  });

  it.each(['1_fundacao.sql', '0001-fundacao.sql', '0001_Fundacao.sql'])(
    'recusa nome fora do padrão: %s',
    (arquivo) => {
      expect(() => interpretarNome(arquivo)).toThrow('NNNN_nome.sql');
    },
  );

  it('lê em ordem de versão e calcula o resumo de cada arquivo', () => {
    const pasta = pastaCom({
      '0002_b.sql': 'select 2;',
      '0001_a.sql': 'select 1;',
      'leia.txt': 'x',
    });
    const migracoes = lerMigracoes(pasta);
    expect(migracoes.map((m) => m.versao)).toEqual(['0001', '0002']);
    expect(migracoes[0].resumo).toBe(resumoSha256('select 1;'));
    expect(migracoes[0].resumo).toHaveLength(64);
  });

  it('recusa versão repetida e pasta vazia', () => {
    expect(() => lerMigracoes(pastaCom({ '0001_a.sql': '', '0001_b.sql': '' }))).toThrow(
      'repetida: 0001',
    );
    expect(() => lerMigracoes(pastaCom({}))).toThrow('Nenhuma migração');
  });
});
