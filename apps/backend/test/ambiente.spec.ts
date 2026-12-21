import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const raiz = JSON.parse(readFileSync(join(__dirname, '../../../package.json'), 'utf8'));

test('o fuso de operação do processo é JST', () => {
  expect(process.env.TZ).toBe('Asia/Tokyo');
  // Confere que o motor de datas aplica o fuso, não só que a variável existe (UTC+9).
  expect(new Date('2027-01-01T00:00:00Z').getTimezoneOffset()).toBe(-540);
});

test('o pacote exige Node 22.12 ou maior', () => {
  expect(raiz.engines.node).toBe('>=22.12.0');
});
