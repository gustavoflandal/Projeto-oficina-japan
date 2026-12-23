import { describe, expect, test } from 'vitest';
import { CAMINHO_DA_SAIDA, sair, sairEConferir } from './sair';

const AGORA = Date.parse('2027-04-01T00:00:00Z');
const SAIR = '/api/autenticacao/sair';
const LER = '/api/autenticacao/sessao';
/** A marca da sessão em que a aba abriu, e a de quem entrou depois (ADR-0026). */
const MARCA = 'M'.repeat(43);
const OUTRA = 'N'.repeat(43);
const sessaoCom = (marca: unknown): Response =>
  new Response(JSON.stringify({ idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: 3600, marca }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const vazia = (status: number): Response => new Response(null, { status });

describe('sair: o pedido', () => {
  test('POST à própria origem, sem corpo, com credencial e sem cache', async () => {
    const chamadas: Array<{ url: unknown; init: RequestInit | undefined }> = [];
    await sair(
      {
        buscar: async (url, init) => {
          chamadas.push({ url, init });
          return vazia(204);
        },
      },
      MARCA,
    );
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe(CAMINHO_DA_SAIDA);
    expect(CAMINHO_DA_SAIDA).toBe(SAIR);
    expect(chamadas[0]!.init?.method).toBe('POST');
    expect(chamadas[0]!.init?.body).toBeUndefined();
    expect(chamadas[0]!.init?.credentials).toBe('same-origin');
    expect(chamadas[0]!.init?.cache).toBe('no-store');
    // ADR-0026: a aba só sai da sessão que é a dela. A marca vai, e só ela.
    expect([...new Headers(chamadas[0]!.init?.headers).entries()]).toEqual([
      ['x-oficina-sessao', MARCA],
    ]);
  });

  test('sem marca com forma de marca não chega à rede: é defeito de quem chamou', async () => {
    for (const marca of ['', 'undefined', 'M'.repeat(42)]) {
      let pedidos = 0;
      await expect(
        sair(
          {
            buscar: async () => {
              pedidos += 1;
              return vazia(204);
            },
          },
          marca,
        ),
      ).rejects.toThrow();
      expect(pedidos, marca).toBe(0);
    }
  });

  test('204 é saída; 401 também — quem não tem sessão já está fora', async () => {
    expect(await sair({ buscar: async () => vazia(204) }, MARCA)).toBe('SAIU');
    expect(await sair({ buscar: async () => vazia(401) }, MARCA)).toBe('SAIU');
  });

  test.each([200, 403, 404, 500, 502])(
    'situação %i NÃO é saída: o cookie pode continuar no navegador',
    async (status) => {
      expect(await sair({ buscar: async () => vazia(status === 200 ? 200 : status) }, MARCA)).toBe(
        'INDISPONIVEL',
      );
    },
  );

  test('sem rede não é saída', async () => {
    expect(
      await sair(
        {
          buscar: async () => {
            throw new TypeError('Failed to fetch');
          },
        },
        MARCA,
      ),
    ).toBe('INDISPONIVEL');
  });
});

describe('sair e conferir: a tela só diz que saiu depois de ver que não há mais sessão', () => {
  function com(respostas: Record<string, () => Response>) {
    const pedidos: string[] = [];
    const resultado = sairEConferir(
      {
        buscar: async (url) => {
          pedidos.push(String(url));
          return respostas[String(url)]!();
        },
        agora: () => AGORA,
      },
      MARCA,
    );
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
      [LER]: () => sessaoCom(MARCA),
    });
    expect(await resultado).toBe('INDISPONIVEL');
  });

  test('a aba esquecida: a API recusa a saída (401) e a sessão que está no navegador é de OUTRO — trocada, e não "saiu"', async () => {
    const { pedidos, resultado } = com({ [SAIR]: () => vazia(401), [LER]: () => sessaoCom(OUTRA) });
    expect(await resultado).toBe('TROCADA');
    expect(pedidos).toEqual([SAIR, LER]);
  });

  test('saiu (204) e outra pessoa entrou logo em seguida: também é trocada — a sessão que sobrou não é a desta aba', async () => {
    expect(await com({ [SAIR]: () => vazia(204), [LER]: () => sessaoCom(OUTRA) }).resultado).toBe(
      'TROCADA',
    );
  });

  test('401 na saída com a sessão DESTA aba ainda no navegador não é saída nem troca: não se afirma nada', async () => {
    expect(await com({ [SAIR]: () => vazia(401), [LER]: () => sessaoCom(MARCA) }).resultado).toBe(
      'INDISPONIVEL',
    );
  });

  test('leitura sem marca não vira "trocada" por falta: é indisponível', async () => {
    expect(
      await com({ [SAIR]: () => vazia(204), [LER]: () => sessaoCom(undefined) }).resultado,
    ).toBe('INDISPONIVEL');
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
