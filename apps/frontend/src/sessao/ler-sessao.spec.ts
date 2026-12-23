import { describe, expect, test } from 'vitest';
import { abrirSessao, CAMINHO_DA_LEITURA_DA_SESSAO, lerSessao } from './ler-sessao';

const AGORA = Date.parse('2027-04-01T00:00:00Z');
/** A marca da sessão (ADR-0026): 43 letras de base64url. */
const MARCA = 'M'.repeat(43);
const OUTRA = 'N'.repeat(43);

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
      await lerCom(() =>
        json(200, { idioma, papel, terminaEmSegundos: 43_200, marca: MARCA, id: 'x' }),
      ),
    ).toStrictEqual({
      situacao: 'LIDA',
      idioma: idiomaDaTela,
      papel: papelDaTela,
      terminaEm: AGORA + 43_200_000,
      marca: MARCA,
    });
  });

  /** Uma leitura boa; cada caso estraga UMA coisa, para a recusa ser daquela coisa. */
  const boa = { idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: 60, marca: MARCA };

  test('o controle: a leitura que os casos abaixo estragam é aceita', async () => {
    expect((await lerCom(() => json(200, boa))).situacao).toBe('LIDA');
  });

  test.each([
    ['papel que a tela não conhece', { ...boa, papel: 'gerente' }],
    ['papel em outra caixa', { ...boa, papel: 'DONO' }],
    ['sem papel', { ...boa, papel: undefined }],
    ['idioma desconhecido', { ...boa, idioma: 'en' }],
    ['sem prazo', { ...boa, terminaEmSegundos: undefined }],
    ['prazo quebrado', { ...boa, terminaEmSegundos: 1.5 }],
    ['prazo negativo', { ...boa, terminaEmSegundos: -1 }],
    ['prazo em texto', { ...boa, terminaEmSegundos: '60' }],
    ['nulo', null],
  ])('%s: indisponível — a tela nunca adivinha um papel', async (_caso, corpo) => {
    expect(await lerCom(() => json(200, corpo))).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test.each([
    ['sem marca', { ...boa, marca: undefined }],
    ['marca nula', { ...boa, marca: null }],
    ['marca vazia', { ...boa, marca: '' }],
    ['marca curta', { ...boa, marca: 'M'.repeat(42) }],
    ['marca longa', { ...boa, marca: 'M'.repeat(44) }],
    ['marca com letra de fora', { ...boa, marca: `${'M'.repeat(42)}=` }],
    ['marca que não é texto', { ...boa, marca: 12345 }],
    ['marca em lista', { ...boa, marca: [MARCA] }],
  ])(
    '%s: indisponível — a tela nunca abre uma sessão sem saber qual é (ADR-0026)',
    async (_caso, corpo) => {
      expect(await lerCom(() => json(200, corpo))).toStrictEqual({ situacao: 'INDISPONIVEL' });
    },
  );

  test('prazo zero é sessão que já terminou', async () => {
    expect(await lerCom(() => json(200, { ...boa, terminaEmSegundos: 0 }))).toStrictEqual({
      situacao: 'ENCERRADA',
    });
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

describe('abrir a sessão: lê — e aprende a marca — e renova com ela (ADR-0026)', () => {
  const RENOVAR = '/api/autenticacao/renovar';
  const LER = '/api/autenticacao/sessao';
  const lida = (marca: string, papel = 'mecanico'): Response =>
    json(200, { idioma: 'pt-BR', papel, terminaEmSegundos: 3600, marca });

  function abrirCom(respostas: Record<string, () => Response>, marcaEsperada: string | null) {
    const pedidos: Array<{ url: string; marca: string | null }> = [];
    const resultado = abrirSessao(
      {
        buscar: async (url, init) => {
          pedidos.push({
            url: String(url),
            marca: new Headers(init?.headers).get('x-oficina-sessao'),
          });
          return respostas[String(url)]!();
        },
        agora: () => AGORA,
      },
      marcaEsperada,
    );
    return { pedidos, resultado };
  }

  test('aba que não sabe nada: lê, e renova COM a marca que acabou de ler', async () => {
    const { pedidos, resultado } = abrirCom(
      { [LER]: () => lida(MARCA), [RENOVAR]: () => json(200, { expiraEmSegundos: 900 }) },
      null,
    );
    expect(await resultado).toStrictEqual({
      situacao: 'ABERTA',
      sessao: {
        expiraEm: AGORA + 900_000,
        terminaEm: AGORA + 3_600_000,
        idioma: 'pt',
        papel: 'mecanico',
        marca: MARCA,
      },
    });
    // Ler antes de renovar: renovar grava cookie, e a API só aceita com a marca.
    expect(pedidos).toEqual([
      { url: LER, marca: null },
      { url: RENOVAR, marca: MARCA },
    ]);
  });

  test('sem sessão, a renovação nem é pedida', async () => {
    const { pedidos, resultado } = abrirCom({ [LER]: () => json(401, {}) }, null);
    expect(await resultado).toStrictEqual({ situacao: 'ENCERRADA' });
    expect(pedidos.map((pedido) => pedido.url)).toEqual([LER]);
  });

  test('leitura indisponível, ou renovação indisponível: indisponível, sem sessão pela metade', async () => {
    expect(await abrirCom({ [LER]: () => json(502, {}) }, null).resultado).toStrictEqual({
      situacao: 'INDISPONIVEL',
    });
    expect(
      await abrirCom({ [LER]: () => lida(MARCA), [RENOVAR]: () => json(500, {}) }, null).resultado,
    ).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test('o cookie mudou entre ler e renovar: a API recusa a renovação, e não se monta sessão de duas origens', async () => {
    expect(
      await abrirCom(
        {
          [LER]: () => lida(MARCA),
          [RENOVAR]: () => json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }),
        },
        null,
      ).resultado,
    ).toStrictEqual({ situacao: 'ENCERRADA' });
  });

  describe('a aba que JÁ TEM sessão e relê', () => {
    test('a mesma marca: relê e renova, e o papel novo vem', async () => {
      const { pedidos, resultado } = abrirCom(
        { [LER]: () => lida(MARCA, 'dono'), [RENOVAR]: () => json(200, { expiraEmSegundos: 900 }) },
        MARCA,
      );
      expect(await resultado).toMatchObject({
        situacao: 'ABERTA',
        sessao: { papel: 'dono', marca: MARCA },
      });
      expect(pedidos.at(-1)).toEqual({ url: RENOVAR, marca: MARCA });
    });

    test('OUTRA marca: trocada — a sessão de quem entrou não é adotada, e NÃO é renovada por esta aba', async () => {
      const { pedidos, resultado } = abrirCom(
        { [LER]: () => lida(OUTRA), [RENOVAR]: () => json(200, { expiraEmSegundos: 900 }) },
        MARCA,
      );
      expect(await resultado).toStrictEqual({ situacao: 'TROCADA' });
      expect(pedidos).toEqual([{ url: LER, marca: null }]);
    });

    test('sessão nenhuma: encerrada, como sempre', async () => {
      expect(await abrirCom({ [LER]: () => json(401, {}) }, MARCA).resultado).toStrictEqual({
        situacao: 'ENCERRADA',
      });
    });
  });
});
