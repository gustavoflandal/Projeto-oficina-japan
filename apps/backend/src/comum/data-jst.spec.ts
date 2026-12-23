import { ehData, hojeEmJst } from './data-jst';

describe('hojeEmJst (RG-004)', () => {
  test('o dia vira à meia-noite de Tóquio, que é 15:00 UTC', () => {
    expect(hojeEmJst(new Date('2026-03-09T14:59:59Z'))).toBe('2026-03-09');
    expect(hojeEmJst(new Date('2026-03-09T15:00:00Z'))).toBe('2026-03-10');
    expect(hojeEmJst(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
  });
});

describe('ehData', () => {
  test('aceita dia que existe, inclusive 29 de fevereiro bissexto', () => {
    for (const data of ['2026-01-15', '2028-02-29', '0001-01-01', '9999-12-31']) {
      expect(ehData(data), data).toBe(true);
    }
  });

  test('recusa dia que não existe, outro formato e o que não é texto', () => {
    for (const valor of ['2026-02-29', '2026-04-31', '0000-01-01', '2026-1-1', ' 2026-01-01', 1]) {
      expect(ehData(valor), String(valor)).toBe(false);
    }
  });
});
