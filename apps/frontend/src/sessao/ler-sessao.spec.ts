import { describe, expect, test } from 'vitest';
import { abrirSessao, CAMINHO_DA_LEITURA_DA_SESSAO, lerSessao } from './ler-sessao';

const AGORA = Date.parse('2027-04-01T00:00:00Z');

function json(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const lerCom = (resposta: () => Response | Promise<Response>) =>
  lerSessao({ buscar: async () => resposta(), agora: () => AGORA });

describe('ler a sessão: idioma, papel e quando ela termina de vez', () => {
  test('pede à própria origem, por POST, sem corpo, com credencial e sem cache', async () => {
    const chamadas: Array<{ url: unknown; init: RequestInit | undefined }> = [];
    await lerSessao({
      buscar: async (url, init) => {
        chamadas.push({ url, init });
        return json(401, {});
      },
      agora: () => AGORA,
    });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe(CAMINHO_DA_LEITURA_DA_SESSAO);
    expect(CAMINHO_DA_LEITURA_DA_SESSAO).toBe('/api/autenticacao/sessao');
    expect(chamadas[0]!.init?.method).toBe('POST');
    expect(chamadas[0]!.init?.body).toBeUndefined();
    expect(chamadas[0]!.init?.credentials).toBe('same-origin');
    expect(chamadas[0]!.init?.cache).toBe('no-store');
  });

  test.each([
    ['pt-BR', 'dono', 'pt', 'dono'],
    ['pt-BR', 'mecanico', 'pt', 'mecanico'],
    // ADR-0022: a interface em japonês saiu; quem ainda tem `ja` gravado lê em português.
    ['ja', 'mecanico', 'pt', 'mecanico'],
  ] as const)('idioma %s e papel %s', async (idioma, papel, idiomaDaTela, papelDaTela) => {
    expect(
      await lerCom(() => json(200, { idioma, papel, terminaEmSegundos: 43_200, id: 'x' })),
    ).toStrictEqual({
      situacao: 'LIDA',
      idioma: idiomaDaTela,
      papel: papelDaTela,
      terminaEm: AGORA + 43_200_000,
    });
  });

  test.each([
    ['papel que a tela não conhece', { idioma: 'pt-BR', papel: 'gerente', terminaEmSegundos: 60 }],
    ['papel em outra caixa', { idioma: 'pt-BR', papel: 'DONO', terminaEmSegundos: 60 }],
    ['sem papel', { idioma: 'pt-BR', terminaEmSegundos: 60 }],
    ['idioma desconhecido', { idioma: 'en', papel: 'dono', terminaEmSegundos: 60 }],
    ['sem prazo', { idioma: 'pt-BR', papel: 'dono' }],
    ['prazo quebrado', { idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: 1.5 }],
    ['prazo negativo', { idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: -1 }],
    ['prazo em texto', { idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: '60' }],
    ['nulo', null],
  ])('%s: indisponível — a tela nunca adivinha um papel', async (_caso, corpo) => {
    expect(await lerCom(() => json(200, corpo))).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test('prazo zero é sessão que já terminou', async () => {
    expect(
      await lerCom(() => json(200, { idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: 0 })),
    ).toStrictEqual({ situacao: 'ENCERRADA' });
  });

  test('401 é sessão encerrada; outra falha e falta de rede não deslogam ninguém', async () => {
    expect(await lerCom(() => json(401, {}))).toStrictEqual({ situacao: 'ENCERRADA' });
    for (const status of [403, 404, 500, 502]) {
      expect(await lerCom(() => json(status, {}))).toStrictEqual({ situacao: 'INDISPONIVEL' });
    }
    expect(
      await lerCom(() => {
        throw new TypeError('Failed to fetch');
      }),
    ).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });
});

describe('abrir a sessão numa aba que não sabe nada: renova e lê', () => {
  function abrirCom(respostas: Record<string, () => Response>) {
    const pedidos: string[] = [];
    const resultado = abrirSessao({
      buscar: async (url) => {
        pedidos.push(String(url));
        return respostas[String(url)]!();
      },
      agora: () => AGORA,
    });
    return { pedidos, resultado };
  }
  const RENOVAR = '/api/autenticacao/renovar';
  const LER = '/api/autenticacao/sessao';

  test('renovada e lida: o prazo do token, o fim da sessão, o idioma e o papel', async () => {
    const { pedidos, resultado } = abrirCom({
      [RENOVAR]: () => json(200, { expiraEmSegundos: 900 }),
      [LER]: () => json(200, { idioma: 'pt-BR', papel: 'mecanico', terminaEmSegundos: 3600 }),
    });
    expect(await resultado).toStrictEqual({
      situacao: 'ABERTA',
      sessao: {
        expiraEm: AGORA + 900_000,
        terminaEm: AGORA + 3_600_000,
        idioma: 'pt',
        papel: 'mecanico',
      },
    });
    expect(pedidos).toEqual([RENOVAR, LER]);
  });

  test('sem sessão, a leitura nem é pedida', async () => {
    const { pedidos, resultado } = abrirCom({ [RENOVAR]: () => json(401, {}) });
    expect(await resultado).toStrictEqual({ situacao: 'ENCERRADA' });
    expect(pedidos).toEqual([RENOVAR]);
  });

  test('renovação indisponível, ou leitura indisponível: indisponível, sem sessão pela metade', async () => {
    expect(await abrirCom({ [RENOVAR]: () => json(502, {}) }).resultado).toStrictEqual({
      situacao: 'INDISPONIVEL',
    });
    expect(
      await abrirCom({
        [RENOVAR]: () => json(200, { expiraEmSegundos: 900 }),
        [LER]: () => json(500, {}),
      }).resultado,
    ).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test('leitura que diz 401 depois de renovar: encerrada', async () => {
    expect(
      await abrirCom({
        [RENOVAR]: () => json(200, { expiraEmSegundos: 900 }),
        [LER]: () => json(401, {}),
      }).resultado,
    ).toStrictEqual({ situacao: 'ENCERRADA' });
  });
});
