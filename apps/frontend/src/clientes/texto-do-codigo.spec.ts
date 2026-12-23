import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { dicionarioPt, type ChaveDeTexto } from '../i18n/dicionario-pt';
import { IDIOMAS } from '../i18n/idioma';
import { textosEm } from '../i18n/textos';
import { CHAVE_DE_CODIGO_DESCONHECIDO, chaveDoCodigo, CODIGOS_COM_TEXTO } from './texto-do-codigo';

/** Os que o plano da CAD-1 nomeia para a Task 7, um a um. */
const EXIGIDOS = [
  'CLI_NOME_OBRIGATORIO',
  'CLI_NOME_SO_SEPARADOR',
  'CLI_TELEFONE_SO_SEPARADOR',
  'CLI_NAO_ENCONTRADO',
  'API_DADO_INVALIDO',
  'SEG_SEM_PERMISSAO',
  'SEG_PAPEL_INVALIDO',
  'SEG_NAO_AUTENTICADO',
] as const;

function arquivosDe(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return arquivosDe(caminho);
    return /\.ts$/.test(item.name) && !/\.spec\.ts$/.test(item.name) ? [caminho] : [];
  });
}

/** Todo código que o backend escreve entre aspas, dos módulos que já têm tela. */
function codigosDoBackend(): string[] {
  const raiz = new URL('../../../backend/src', import.meta.url).pathname;
  const achados = new Set<string>();
  for (const arquivo of arquivosDe(raiz)) {
    for (const achado of readFileSync(arquivo, 'utf8').matchAll(
      /'((?:SEG|CLI|API)_[A-Z0-9_]+)'/g,
    )) {
      achados.add(achado[1]!);
    }
  }
  return [...achados].sort();
}

describe('código de erro da API vira texto, nunca código cru na tela (RG-008, RG-010)', () => {
  test.each(EXIGIDOS)('%s tem texto próprio, diferente do genérico', (codigo) => {
    expect(CODIGOS_COM_TEXTO).toContain(codigo);
    expect(chaveDoCodigo(codigo)).not.toBe(CHAVE_DE_CODIGO_DESCONHECIDO);
  });

  test('todo código que o backend emite hoje — segurança, cliente e os genéricos — tem texto próprio', () => {
    const doBackend = codigosDoBackend();
    // A procura não é vazia: se o backend mudar de lugar, este teste não passa por não achar nada.
    expect(doBackend).toEqual(expect.arrayContaining([...EXIGIDOS]));
    expect(doBackend.length).toBeGreaterThanOrEqual(20);
    expect(doBackend.filter((codigo) => !CODIGOS_COM_TEXTO.includes(codigo))).toEqual([]);
  });

  test.each(IDIOMAS)(
    'em %s, todo código tem texto no dicionário do idioma, e o texto não é o código',
    (idioma) => {
      const textos = textosEm(idioma);
      for (const codigo of CODIGOS_COM_TEXTO) {
        const texto = textos(chaveDoCodigo(codigo));
        expect(texto.trim(), codigo).not.toBe('');
        expect(texto, codigo).not.toContain(codigo);
        expect(texto, codigo).not.toMatch(/[A-Z]{2,4}_[A-Z0-9_]{3,}/);
      }
    },
  );

  test('dois códigos de regra diferente não dividem o mesmo texto de cliente', () => {
    const deCliente = CODIGOS_COM_TEXTO.filter((codigo) => codigo.startsWith('CLI_'));
    const chaves = deCliente.map(chaveDoCodigo);
    expect(new Set(chaves).size).toBe(deCliente.length);
  });

  test('a tabela não guarda código que o backend não emite mais', () => {
    const doBackend = codigosDoBackend();
    expect(CODIGOS_COM_TEXTO.filter((codigo) => !doBackend.includes(codigo))).toEqual([]);
  });

  test('nenhum texto fala em leitura nem em kana: o campo saiu do cadastro (ADR-0022)', () => {
    for (const [chave, texto] of Object.entries(dicionarioPt)) {
      expect(chave, chave).not.toMatch(/leitura|kana/i);
      expect(texto, chave).not.toMatch(/leitura|kana|hiragana|katakana|kanji/i);
    }
  });

  test.each([
    'VEI_PLACA_REPETIDA',
    'CLI_LEITURA_SO_KANA',
    'QUALQUER_COISA',
    '',
    'cli_nome_obrigatorio',
    'toString',
    '__proto__',
    'constructor',
  ])('código desconhecido "%s" cai no texto genérico, que existe e não mostra código', (codigo) => {
    const chave: ChaveDeTexto = chaveDoCodigo(codigo);
    expect(chave).toBe(CHAVE_DE_CODIGO_DESCONHECIDO);
    expect(dicionarioPt[chave]).not.toContain(codigo === '' ? '\u0000' : codigo);
  });
});
