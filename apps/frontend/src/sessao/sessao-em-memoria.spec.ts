import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { esquecerSessao, guardarSessao, sessaoVigente, type Sessao } from './sessao-em-memoria';

const AGORA = Date.parse('2027-04-01T00:00:00Z');
const sessao: Sessao = {
  tokenDeAcesso: 'token-de-ensaio',
  expiraEm: AGORA + 900_000,
  idioma: 'pt',
};

function armazenamentoQueAcusa(nome: string): Storage {
  return new Proxy({} as Storage, {
    get: () => {
      throw new Error(`a sessão tocou em ${nome}`);
    },
    set: () => {
      throw new Error(`a sessão gravou em ${nome}`);
    },
  });
}

describe('sessão guardada só na memória da aba', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', armazenamentoQueAcusa('localStorage'));
    vi.stubGlobal('sessionStorage', armazenamentoQueAcusa('sessionStorage'));
    vi.stubGlobal('document', armazenamentoQueAcusa('document'));
  });
  afterEach(() => {
    esquecerSessao();
    vi.unstubAllGlobals();
  });

  test('sem entrada não há sessão', () => {
    expect(sessaoVigente(AGORA)).toBeNull();
  });

  test('guarda e devolve sem tocar em localStorage, sessionStorage nem cookie', () => {
    guardarSessao(sessao);
    expect(sessaoVigente(AGORA)).toEqual(sessao);
  });

  test('no instante em que o token vence a sessão deixa de valer e é apagada', () => {
    guardarSessao(sessao);
    expect(sessaoVigente(sessao.expiraEm - 1)).toEqual(sessao);
    expect(sessaoVigente(sessao.expiraEm)).toBeNull();
    // Apagada de vez: relógio do aparelho voltando atrás não ressuscita o token.
    expect(sessaoVigente(AGORA)).toBeNull();
  });

  test('esquecer apaga a sessão', () => {
    guardarSessao(sessao);
    esquecerSessao();
    expect(sessaoVigente(AGORA)).toBeNull();
  });

  test('uma entrada nova substitui a anterior', () => {
    guardarSessao(sessao);
    const outra: Sessao = { ...sessao, tokenDeAcesso: 'outro-token', idioma: 'ja' };
    guardarSessao(outra);
    expect(sessaoVigente(AGORA)).toEqual(outra);
  });

  test.each([Number.NaN, 1.5, Infinity])('relógio quebrado (%s) falha fechado', (agora) => {
    guardarSessao(sessao);
    expect(() => sessaoVigente(agora)).toThrow();
  });
});

describe('fora do navegador', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('no servidor a sessão não é guardada: a memória de lá é de todos os usuários', () => {
    vi.stubGlobal('window', undefined);
    expect(() => guardarSessao(sessao)).toThrow(/navegador/);
    expect(sessaoVigente(AGORA)).toBeNull();
  });
});
