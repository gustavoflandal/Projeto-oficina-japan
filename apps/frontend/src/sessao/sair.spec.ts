import { describe, expect, test } from 'vitest';
import { CAMINHO_DA_SAIDA, sair, sairEConferir } from './sair';

const AGORA = Date.parse('2027-04-01T00:00:00Z');
const SAIR = '/api/autenticacao/sair';
const LER = '/api/autenticacao/sessao';

const vazia = (status: number): Response => new Response(null, { status });
const json = (status: number, corpo: unknown): Response =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

describe('sair: o pedido', () => {
  test('POST à própria origem, sem corpo, com credencial e sem cache', async () => {
    const chamadas: Array<{ url: unknown; init: RequestInit | undefined }> = [];
    await sair({
      buscar: async (url, init) => {
        chamadas.push({ url, init });
        return vazia(204);
      },
    });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe(CAMINHO_DA_SAIDA);
    expect(CAMINHO_DA_SAIDA).toBe(SAIR);
    expect(chamadas[0]!.init?.method).toBe('POST');
    expect(chamadas[0]!.init?.body).toBeUndefined();
    expect(chamadas[0]!.init?.credentials).toBe('same-origin');
    expect(chamadas[0]!.init?.cache).toBe('no-store');
  });

  test('204 é saída; 401 também — quem não tem sessão já está fora', async () => {
    expect(await sair({ buscar: async () => vazia(204) })).toBe('SAIU');
    expect(await sair({ buscar: async () => vazia(401) })).toBe('SAIU');
  });

  test.each([200, 403, 404, 500, 502])(
    'situação %i NÃO é saída: o cookie pode continuar no navegador',
    async (status) => {
      expect(await sair({ buscar: async () => vazia(status === 200 ? 200 : status) })).toBe(
        'INDISPONIVEL',
      );
    },
  );

  test('sem rede não é saída', async () => {
    expect(
      await sair({
        buscar: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    ).toBe('INDISPONIVEL');
  });
});

describe('sair e conferir: a tela só diz que saiu depois de ver que não há mais sessão', () => {
  function com(respostas: Record<string, () => Response>) {
    const pedidos: string[] = [];
    const resultado = sairEConferir({
      buscar: async (url) => {
        pedidos.push(String(url));
        return respostas[String(url)]!();
      },
      agora: () => AGORA,
    });
    return { pedidos, resultado };
  }

  test('saiu, e a leitura da sessão confirma que não há mais nenhuma', async () => {
    const { pedidos, resultado } = com({ [SAIR]: () => vazia(204), [LER]: () => vazia(401) });
    expect(await resultado).toBe('SAIU');
    expect(pedidos).toEqual([SAIR, LER]);
  });

  test('a API disse 204 mas a sessão CONTINUA lá — uma renovação cruzou com a saída: não saiu', async () => {
    const { resultado } = com({
      [SAIR]: () => vazia(204),
      [LER]: () => json(200, { idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: 3600 }),
    });
    expect(await resultado).toBe('INDISPONIVEL');
  });

  test('sem conseguir conferir, não afirma que saiu', async () => {
    expect(await com({ [SAIR]: () => vazia(204), [LER]: () => vazia(502) }).resultado).toBe(
      'INDISPONIVEL',
    );
  });

  test('a saída falhou: nem confere', async () => {
    const { pedidos, resultado } = com({ [SAIR]: () => vazia(502) });
    expect(await resultado).toBe('INDISPONIVEL');
    expect(pedidos).toEqual([SAIR]);
  });

  test('já estava fora: 401 na saída e 401 na leitura é saída', async () => {
    expect(await com({ [SAIR]: () => vazia(401), [LER]: () => vazia(401) }).resultado).toBe('SAIU');
  });
});
