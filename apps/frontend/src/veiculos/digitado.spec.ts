import { describe, expect, test } from 'vitest';
import { lerData, lerInteiro } from './digitado';

describe('quilometragem e ano: texto vira inteiro, vazio ou inválido — nunca NaN (RG-002)', () => {
  test.each([
    ['82000', 82000],
    ['82.000', 82000],
    ['1.082.000', 1082000],
    ['  82000  ', 82000],
    ['　82000　', 82000],
    ['８２０００', 82000],
    ['８２．０００', 82000],
    ['0', 0],
  ])('"%s" é %i', (texto, valor) => {
    expect(lerInteiro(texto)).toEqual({ tipo: 'VALOR', valor });
  });

  test.each(['', ' ', '   ', '　', '\t'])('"%s" é vazio', (texto) => {
    expect(lerInteiro(texto)).toEqual({ tipo: 'VAZIO' });
  });

  test.each([
    '82000,5',
    '82.000,5',
    '82,000',
    '82000.5',
    '82.5',
    '82.00',
    '8.2000',
    '0.082',
    '.082',
    '82.',
    '82 000',
    '-1',
    '+1',
    '1e5',
    '0x10',
    'NaN',
    'Infinity',
    'abc',
    '82000km',
    '約82000',
    '82,000.5',
    '99999999999999999999',
    '82²',
  ])('"%s" é inválido: não arredonda e não vira vazio', (texto) => {
    expect(lerInteiro(texto)).toEqual({ tipo: 'INVALIDO' });
  });
});

describe('vencimento do shaken: texto vira AAAA-MM-DD, vazio ou inválido (RG-004)', () => {
  test.each([
    ['31/03/2027', '2027-03-31'],
    ['1/4/2027', '2027-04-01'],
    ['2027-03-31', '2027-03-31'],
    ['2027/3/31', '2027-03-31'],
    ['２０２７／０３／３１', '2027-03-31'],
    ['29/02/2028', '2028-02-29'],
  ])('"%s" é %s', (texto, valor) => {
    expect(lerData(texto)).toEqual({ tipo: 'VALOR', valor });
  });

  test('vazio é vazio', () => {
    expect(lerData('  ')).toEqual({ tipo: 'VAZIO' });
  });

  test.each([
    '31/02/2027',
    '29/02/2027',
    '31/03/27',
    '31-03-2027',
    '2027-03/31',
    '03/31/2027',
    '00/01/2027',
    '01/01/0000',
    '31/03',
    '31/03/2',
    'amanhã',
  ])('"%s" é inválido', (texto) => {
    expect(lerData(texto)).toEqual({ tipo: 'INVALIDO' });
  });
});
