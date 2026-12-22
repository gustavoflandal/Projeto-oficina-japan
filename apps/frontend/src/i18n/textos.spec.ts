import { describe, expect, test } from 'vitest';
import { dicionarioPt, type ChaveDeTexto } from './dicionario-pt';
import { exigirIdioma, idiomaDaApi } from './idioma';
import { comNumero, idiomaDasTelas, t, textosEm } from './textos';

describe('texto por chave (RG-008)', () => {
  test('devolve o texto do dicionário', () => {
    expect(t('entrar.titulo')).toBe(dicionarioPt['entrar.titulo']);
  });

  test.each(['chave.que.nao.existe', '', 'ENTRAR.TITULO', 'entrar'])(
    'chave inexistente "%s" lança, e não volta como texto',
    (chave) => {
      expect(() => t(chave as ChaveDeTexto)).toThrow(/dicionário/);
    },
  );

  test.each(['toString', 'constructor', '__proto__', 'hasOwnProperty'])(
    'nome herdado de todo objeto ("%s") não é chave de texto',
    (chave) => {
      expect(() => t(chave as ChaveDeTexto)).toThrow(/dicionário/);
    },
  );

  test('o português está inteiro: nenhuma chave sem texto', () => {
    const entradas = Object.entries(dicionarioPt);
    expect(entradas.length).toBeGreaterThan(0);
    for (const [chave, texto] of entradas) {
      expect(texto.trim(), chave).not.toBe('');
      expect(texto, chave).toBe(texto.trim());
    }
  });

  test('nenhum texto mostra a própria chave nem identificador interno (RG-010)', () => {
    const chaves = Object.keys(dicionarioPt);
    for (const texto of Object.values(dicionarioPt)) {
      expect(chaves).not.toContain(texto);
      expect(texto).not.toMatch(/[A-Z]{2,4}_[A-Z0-9_]+|RG-\d{3}|LACUNA|[0-9a-f]{8}-[0-9a-f]{4}/);
    }
  });
});

describe('idioma por usuário (ADR-0007)', () => {
  test('a API fala pt-BR e ja; a interface, pt e ja', () => {
    expect(idiomaDaApi('pt-BR')).toBe('pt');
    expect(idiomaDaApi('ja')).toBe('ja');
  });

  test.each(['pt', 'en', '', 'JA', null, undefined, 1, {}])(
    'idioma que a API não conhece (%s) não vira idioma nenhum',
    (valor) => {
      expect(idiomaDaApi(valor)).toBeNull();
    },
  );

  test('idioma fora da lista lança', () => {
    expect(() => exigirIdioma('en' as never)).toThrow();
    expect(() => textosEm('en' as never)).toThrow();
    expect(() => textosEm('toString' as never)).toThrow();
  });

  test('sem dicionário japonês, o usuário de japonês vê a tela inteira em português', () => {
    expect(idiomaDasTelas('pt')).toBe('pt');
    expect(idiomaDasTelas('ja')).toBe('pt');
    const emJapones = textosEm('ja');
    for (const chave of Object.keys(dicionarioPt) as ChaveDeTexto[]) {
      expect(emJapones(chave)).toBe(dicionarioPt[chave]);
    }
    expect(() => emJapones('chave.que.nao.existe' as ChaveDeTexto)).toThrow();
  });
});

describe('texto com um número dentro', () => {
  test('põe o número no lugar marcado', () => {
    expect(comNumero('{n} veículos', 3)).toBe('3 veículos');
    expect(comNumero('termina em {n} minutos', 12)).toBe('termina em 12 minutos');
  });

  test('texto sem o lugar do número lança: o número sumiria da tela em silêncio', () => {
    expect(() => comNumero('veículos', 3)).toThrow();
  });

  test.each([1.5, Number.NaN, -1, Number.POSITIVE_INFINITY])(
    'número que não é inteiro não negativo (%s) lança (RG-002)',
    (valor) => {
      expect(() => comNumero('{n} veículos', valor)).toThrow();
    },
  );

  test('todo texto do dicionário com lugar de número tem exatamente um', () => {
    for (const [chave, texto] of Object.entries(dicionarioPt)) {
      expect(texto.split('{').length - 1, chave).toBeLessThanOrEqual(1);
      if (texto.includes('{')) expect(texto, chave).toContain('{n}');
    }
  });
});
