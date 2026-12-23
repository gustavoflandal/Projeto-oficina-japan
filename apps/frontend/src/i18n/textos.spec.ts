import { describe, expect, test } from 'vitest';
import { dicionarioPt, type ChaveDeTexto } from './dicionario-pt';
import { ETIQUETA_DO_IDIOMA, exigirIdioma, idiomaDaApi, IDIOMAS } from './idioma';
import { comNumero, IDIOMA_DA_INTERFACE, t, textosEm } from './textos';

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

describe('idioma da interface (ADR-0022: só português; a máquina de i18n fica)', () => {
  test('a interface tem um idioma, e é português', () => {
    expect(IDIOMAS).toEqual(['pt']);
    expect(ETIQUETA_DO_IDIOMA).toEqual({ pt: 'pt-BR' });
    expect(IDIOMA_DA_INTERFACE).toBe('pt');
  });

  test('a API fala pt-BR; a interface, pt', () => {
    expect(idiomaDaApi('pt-BR')).toBe('pt');
  });

  test('`ja` gravado no banco não é idioma desconhecido: quem o tem lê em português', () => {
    // As colunas de idioma ficaram no banco e a API ainda devolve o que está nelas. Se `ja`
    // virasse nulo aqui, a entrada e a leitura da sessão responderiam "indisponível" para sempre
    // a quem tem japonês gravado.
    expect(idiomaDaApi('ja')).toBe('pt');
  });

  test.each(['pt', 'en', '', 'JA', 'ja-JP', ' ja', null, undefined, 1, {}])(
    'idioma que a API não conhece (%s) não vira idioma nenhum',
    (valor) => {
      expect(idiomaDaApi(valor)).toBeNull();
    },
  );

  test('idioma fora da lista lança — e `ja` agora está fora dela', () => {
    expect(() => exigirIdioma('en' as never)).toThrow();
    expect(() => exigirIdioma('ja' as never)).toThrow();
    expect(() => textosEm('en' as never)).toThrow();
    expect(() => textosEm('ja' as never)).toThrow();
    expect(() => textosEm('toString' as never)).toThrow();
  });

  test('todo idioma da lista tem dicionário inteiro: nenhum fica pela metade', () => {
    for (const idioma of IDIOMAS) {
      const textos = textosEm(idioma);
      for (const chave of Object.keys(dicionarioPt) as ChaveDeTexto[]) {
        expect(textos(chave).trim(), `${idioma}: ${chave}`).not.toBe('');
      }
      expect(() => textos('chave.que.nao.existe' as ChaveDeTexto)).toThrow();
    }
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
