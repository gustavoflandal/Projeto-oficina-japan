import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { register } from './instrumentation';

class ProcessoEncerrado extends Error {}

function vigiarSubida(): { saidas: Array<string | number | null | undefined>; linhas: string[] } {
  const saidas: Array<string | number | null | undefined> = [];
  const linhas: string[] = [];
  vi.spyOn(process, 'exit').mockImplementation((codigo) => {
    saidas.push(codigo);
    throw new ProcessoEncerrado();
  });
  vi.spyOn(console, 'error').mockImplementation((...partes: unknown[]) => {
    linhas.push(partes.map(String).join(' '));
  });
  return { saidas, linhas };
}

describe('subida do servidor do frontend', () => {
  beforeEach(() => {
    vi.stubEnv('OFICINA_ORIGEM_PUBLICA', 'http://localhost:3101');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  test('sem a origem pública o processo é encerrado com código 1 e a variável é nomeada', () => {
    vi.stubEnv('OFICINA_API_URL', 'http://127.0.0.1:3100');
    vi.stubEnv('OFICINA_ORIGEM_PUBLICA', '');
    const { saidas, linhas } = vigiarSubida();
    expect(() => register()).toThrow(ProcessoEncerrado);
    expect(saidas).toEqual([1]);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toContain('OFICINA_ORIGEM_PUBLICA ausente');
  });

  test('sem o endereço da API o processo é encerrado com código 1 e a variável é nomeada', () => {
    vi.stubEnv('OFICINA_API_URL', '');
    const { saidas, linhas } = vigiarSubida();
    expect(() => register()).toThrow(ProcessoEncerrado);
    expect(saidas).toEqual([1]);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toContain('OFICINA_API_URL ausente');
  });

  test('endereço inválido encerra o processo sem repetir o valor', () => {
    vi.stubEnv('OFICINA_API_URL', 'http://usuario:segredo-de-ensaio@api:3100');
    const { saidas, linhas } = vigiarSubida();
    expect(() => register()).toThrow(ProcessoEncerrado);
    expect(saidas).toEqual([1]);
    expect(linhas.join('\n')).toContain('OFICINA_API_URL');
    expect(linhas.join('\n')).not.toContain('segredo-de-ensaio');
  });

  test('com o endereço da API a subida segue calada', () => {
    vi.stubEnv('OFICINA_API_URL', 'http://127.0.0.1:3100');
    const { saidas, linhas } = vigiarSubida();
    register();
    expect(saidas).toEqual([]);
    expect(linhas).toEqual([]);
  });
});
