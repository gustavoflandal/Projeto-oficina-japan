import { describe, expect, test } from 'vitest';
import type { ChaveDeTexto } from './dicionario-pt';
import { formatarDataJst, formatarIene } from './formato';
import { t } from './textos';

describe('formatarIene (RG-002 e RG-003)', () => {
  test('iene não exibe centavo', () => {
    expect(formatarIene(12000, 'pt')).toBe('¥12.000');
    expect(formatarIene(12000, 'ja')).toBe('¥12,000');
  });

  test('iene rejeita valor não inteiro', () => {
    expect(() => formatarIene(12000.5, 'pt')).toThrow();
  });

  test.each([0.1 + 0.2, 99.999999, 1e-7, -0.5, Number.NaN, Infinity, -Infinity])(
    'iene rejeita %s em vez de arredondar',
    (valor) => {
      expect(() => formatarIene(valor, 'pt')).toThrow();
      expect(() => formatarIene(valor, 'ja')).toThrow();
    },
  );

  test('iene rejeita inteiro além do que o número representa com exatidão', () => {
    expect(() => formatarIene(Number.MAX_SAFE_INTEGER + 1, 'pt')).toThrow();
    expect(formatarIene(Number.MAX_SAFE_INTEGER, 'pt')).toBe('¥9.007.199.254.740.991');
  });

  test.each([
    ['texto', '12000'],
    ['nulo', null],
    ['indefinido', undefined],
    ['inteiro grande', 12000n],
  ])('iene rejeita %s, mesmo que o tipo tenha sido burlado', (_nome, valor) => {
    expect(() => formatarIene(valor as unknown as number, 'pt')).toThrow();
  });

  test('a saída nunca tem separador decimal nem dígito depois dele', () => {
    for (const valor of [0, 1, 99, 100, 999, 1000, 12345, 100000, 1234567, 987654321]) {
      expect(formatarIene(valor, 'pt')).toMatch(/^¥\d{1,3}(\.\d{3})*$/);
      expect(formatarIene(valor, 'ja')).toMatch(/^¥\d{1,3}(,\d{3})*$/);
    }
  });

  test('agrupa de três em três a partir de mil', () => {
    expect(formatarIene(0, 'pt')).toBe('¥0');
    expect(formatarIene(100, 'pt')).toBe('¥100');
    expect(formatarIene(999, 'ja')).toBe('¥999');
    expect(formatarIene(1000, 'pt')).toBe('¥1.000');
    expect(formatarIene(1000, 'ja')).toBe('¥1,000');
    expect(formatarIene(1234567, 'pt')).toBe('¥1.234.567');
    expect(formatarIene(1234567, 'ja')).toBe('¥1,234,567');
  });

  test('valor negativo leva o sinal antes do símbolo, e zero nunca sai negativo', () => {
    expect(formatarIene(-1200, 'pt')).toBe('-¥1.200');
    expect(formatarIene(-1200, 'ja')).toBe('-¥1,200');
    expect(formatarIene(-0, 'pt')).toBe('¥0');
  });

  test('idioma desconhecido falha em vez de escolher um separador', () => {
    expect(() => formatarIene(12000, 'en' as never)).toThrow();
  });
});

describe('formatarDataJst (RG-004)', () => {
  test('o processo de teste não está em JST: a prova não depende do fuso de quem roda', () => {
    expect(process.env.TZ).toBe('America/Sao_Paulo');
    expect(new Date('2027-03-31T15:30:00Z').getDate()).toBe(31);
  });

  test('data é formatada em JST, não no fuso do navegador', () => {
    expect(formatarDataJst(new Date('2027-03-31T15:30:00Z'), 'pt')).toBe('01/04/2027');
  });

  test('a virada do dia é à meia-noite de Tóquio, que são 15:00 UTC', () => {
    expect(formatarDataJst(new Date('2027-03-31T14:59:59.999Z'), 'pt')).toBe('31/03/2027');
    expect(formatarDataJst(new Date('2027-03-31T15:00:00.000Z'), 'pt')).toBe('01/04/2027');
  });

  test('a virada do ano acontece em JST', () => {
    expect(formatarDataJst(new Date('2026-12-31T14:59:59Z'), 'pt')).toBe('31/12/2026');
    expect(formatarDataJst(new Date('2026-12-31T15:00:00Z'), 'pt')).toBe('01/01/2027');
  });

  test('29 de fevereiro de ano bissexto', () => {
    expect(formatarDataJst(new Date('2028-02-28T15:00:00Z'), 'pt')).toBe('29/02/2028');
  });

  test('em japonês a ordem é ano, mês e dia, com o mesmo dia de Tóquio', () => {
    expect(formatarDataJst(new Date('2027-03-31T15:30:00Z'), 'ja')).toBe('2027/04/01');
    expect(formatarDataJst(new Date('2027-03-31T14:59:59Z'), 'ja')).toBe('2027/03/31');
  });

  test('data inválida falha em vez de aparecer na tela', () => {
    expect(() => formatarDataJst(new Date('isto não é data'), 'pt')).toThrow();
    expect(() => formatarDataJst('2027-04-01' as unknown as Date, 'pt')).toThrow();
  });

  test('idioma desconhecido falha em vez de escolher uma ordem', () => {
    expect(() => formatarDataJst(new Date('2027-03-31T15:30:00Z'), 'en' as never)).toThrow();
  });
});

describe('t (RG-008)', () => {
  test('chave de texto inexistente falha no teste em vez de vazar a chave na tela', () => {
    expect(() => t('chave.que.nao.existe' as ChaveDeTexto)).toThrow();
  });
});
