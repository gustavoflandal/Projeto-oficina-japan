import { describe, expect, test } from 'vitest';
import {
  AVISAR_ANTES_MS,
  estadoDaSessao,
  precisaRenovar,
  RENOVAR_ANTES_MS,
} from './vigia-da-sessao';

const T0 = Date.parse('2027-04-01T08:00:00+09:00');
const MIN = 60_000;
const DOZE_HORAS = 12 * 60 * MIN;
/** Entrou às 8h; o token em uso vence em 15 minutos; a sessão termina de vez às 20h. */
const sessao = { expiraEm: T0 + 15 * MIN, terminaEm: T0 + DOZE_HORAS };

describe('a tela avisa ANTES de a sessão acabar (ADR-0021, teto de 12 horas)', () => {
  test('no meio do dia: vigente, sem aviso', () => {
    const noMeio = { expiraEm: T0 + 6 * 60 * MIN + 15 * MIN, terminaEm: sessao.terminaEm };
    expect(estadoDaSessao(noMeio, T0 + 6 * 60 * MIN)).toStrictEqual({ tipo: 'VIGENTE' });
  });

  test('o aviso começa com antecedência de pelo menos dez minutos', () => {
    expect(AVISAR_ANTES_MS).toBeGreaterThanOrEqual(10 * MIN);
  });

  test('um milissegundo antes da antecedência ainda não avisa; na antecedência, avisa', () => {
    const fim = sessao.terminaEm;
    const perto = { expiraEm: fim, terminaEm: fim };
    expect(estadoDaSessao(perto, fim - AVISAR_ANTES_MS - 1)).toStrictEqual({ tipo: 'VIGENTE' });
    expect(estadoDaSessao(perto, fim - AVISAR_ANTES_MS)).toStrictEqual({
      tipo: 'TERMINANDO',
      minutos: AVISAR_ANTES_MS / MIN,
    });
  });

  test.each([
    [10 * MIN, 10],
    [10 * MIN - 1, 10],
    [9 * MIN + 1, 10],
    [9 * MIN, 9],
    [61_000, 2],
    [60_000, 1],
    [1, 1],
  ])(
    'faltando %i ms diz %i minuto(s): inteiro, arredondado para cima, nunca zero',
    (falta, minutos) => {
      const fim = sessao.terminaEm;
      expect(estadoDaSessao({ expiraEm: fim, terminaEm: fim }, fim - falta)).toStrictEqual({
        tipo: 'TERMINANDO',
        minutos,
      });
    },
  );

  test('no instante do teto, e depois dele, a sessão está encerrada', () => {
    const fim = sessao.terminaEm;
    expect(estadoDaSessao({ expiraEm: fim, terminaEm: fim }, fim)).toStrictEqual({
      tipo: 'ENCERRADA',
    });
    expect(estadoDaSessao({ expiraEm: fim, terminaEm: fim }, fim + 1)).toStrictEqual({
      tipo: 'ENCERRADA',
    });
  });

  test('token vencido sem renovação — a aba dormiu — também é sessão encerrada, longe do teto', () => {
    expect(estadoDaSessao(sessao, sessao.expiraEm)).toStrictEqual({ tipo: 'ENCERRADA' });
    expect(estadoDaSessao(sessao, sessao.expiraEm - 1)).toStrictEqual({ tipo: 'VIGENTE' });
  });

  test.each([Number.NaN, 1.5, Number.POSITIVE_INFINITY])(
    'instante inválido (%s) lança',
    (agora) => {
      expect(() => estadoDaSessao(sessao, agora)).toThrow();
      expect(() => precisaRenovar(sessao, agora)).toThrow();
    },
  );
});

describe('quando pedir renovação', () => {
  test('longe do vencimento do token, não', () => {
    expect(precisaRenovar(sessao, T0)).toBe(false);
    expect(precisaRenovar(sessao, sessao.expiraEm - RENOVAR_ANTES_MS - 1)).toBe(false);
  });

  test('perto do vencimento do token, sim', () => {
    expect(precisaRenovar(sessao, sessao.expiraEm - RENOVAR_ANTES_MS)).toBe(true);
    expect(precisaRenovar(sessao, sessao.expiraEm - 1)).toBe(true);
  });

  test('token que já vai até o teto não é renovado: a renovação não compraria nada', () => {
    const fim = sessao.terminaEm;
    expect(precisaRenovar({ expiraEm: fim, terminaEm: fim }, fim - MIN)).toBe(false);
    // Os dois prazos vêm de pedidos diferentes e podem diferir por pouco: é o mesmo fim.
    expect(precisaRenovar({ expiraEm: fim - 800, terminaEm: fim }, fim - MIN)).toBe(false);
    expect(precisaRenovar({ expiraEm: fim + 800, terminaEm: fim }, fim - MIN)).toBe(false);
  });

  test('token que vence antes do teto é renovado mesmo dentro do aviso', () => {
    const fim = sessao.terminaEm;
    expect(precisaRenovar({ expiraEm: fim - 8 * MIN, terminaEm: fim }, fim - 12 * MIN)).toBe(true);
  });

  test('sessão encerrada não pede renovação', () => {
    expect(precisaRenovar(sessao, sessao.expiraEm)).toBe(false);
  });
});
