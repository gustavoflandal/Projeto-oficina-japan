import { describe, expect, test } from 'vitest';
import { CAMINHO_DA_RENOVACAO, renovarSessao, type ResultadoDaRenovacao } from './renovar';

const AGORA = Date.parse('2027-04-01T00:00:00Z');
/** A marca da sessão em que a aba abriu (ADR-0026). */
const MARCA = 'M'.repeat(43);

function json(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const renovarCom = (resposta: () => Response | Promise<Response>): Promise<ResultadoDaRenovacao> =>
  renovarSessao({ buscar: async () => resposta(), agora: () => AGORA }, MARCA);

describe('renovar a sessão', () => {
  test('pede à própria origem, por POST, sem corpo, com credencial e sem cache', async () => {
    const chamadas: Array<{ url: unknown; init: RequestInit | undefined }> = [];
    await renovarSessao(
      {
        buscar: async (url, init) => {
          chamadas.push({ url, init });
          return json(401, {});
        },
        agora: () => AGORA,
      },
      MARCA,
    );
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]?.url).toBe(CAMINHO_DA_RENOVACAO);
    expect(CAMINHO_DA_RENOVACAO).toBe('/api/autenticacao/renovar');
    expect(chamadas[0]?.init?.method).toBe('POST');
    expect(chamadas[0]?.init?.body).toBeUndefined();
    // O cookie HttpOnly vai sozinho: a página não o lê e não o monta.
    expect(chamadas[0]?.init?.credentials).toBe('same-origin');
    expect(chamadas[0]?.init?.cache).toBe('no-store');
    expect(new Headers(chamadas[0]?.init?.headers).has('authorization')).toBe(false);
    // ADR-0026: renovar grava cookie, então vai com a marca da sessão da aba — e só ela.
    expect([...new Headers(chamadas[0]?.init?.headers).entries()]).toEqual([
      ['x-oficina-sessao', MARCA],
    ]);
  });

  test('sem marca com forma de marca não chega à rede: é defeito de quem chamou', async () => {
    for (const marca of ['', 'undefined', 'M'.repeat(42), `${MARCA}=`]) {
      let pedidos = 0;
      await expect(
        renovarSessao(
          {
            buscar: async () => {
              pedidos += 1;
              return json(200, { expiraEmSegundos: 900 });
            },
            agora: () => AGORA,
          },
          marca,
        ),
      ).rejects.toThrow();
      expect(pedidos, marca).toBe(0);
    }
  });

  test('a aba esquecida não renova a sessão de quem entrou: a recusa da marca é sessão encerrada', async () => {
    expect(await renovarCom(() => json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }))).toStrictEqual({
      situacao: 'ENCERRADA',
    });
  });

  test('renovação aceita devolve só o instante novo de vencimento', async () => {
    expect(await renovarCom(() => json(200, { expiraEmSegundos: 900 }))).toStrictEqual({
      situacao: 'RENOVADA',
      expiraEm: AGORA + 900_000,
    });
  });

  test('o relógio é lido antes do pedido: na dúvida, o prazo vence um pouco antes', async () => {
    let relogio = AGORA;
    const resultado = await renovarSessao(
      {
        buscar: async () => {
          relogio += 4_000;
          return json(200, { expiraEmSegundos: 900 });
        },
        agora: () => relogio,
      },
      MARCA,
    );
    expect(resultado).toStrictEqual({ situacao: 'RENOVADA', expiraEm: AGORA + 900_000 });
  });

  test('nada além do prazo sai do corpo, venha o que vier nele', async () => {
    const resultado = await renovarCom(() =>
      json(200, { expiraEmSegundos: 900, tokenDeAcesso: 'token-de-ensaio', empresaId: 'x' }),
    );
    expect(resultado).toStrictEqual({ situacao: 'RENOVADA', expiraEm: AGORA + 900_000 });
  });

  test('401 é sessão encerrada: a tela volta para a entrada', async () => {
    expect(await renovarCom(() => json(401, { codigo: 'SEG_NAO_AUTENTICADO' }))).toStrictEqual({
      situacao: 'ENCERRADA',
    });
  });

  test.each([400, 403, 404, 429, 500, 502, 503])(
    'situação %i é indisponibilidade, não sessão encerrada: não se desloga por falha do caminho',
    async (status) => {
      expect(await renovarCom(() => json(status, {}))).toStrictEqual({ situacao: 'INDISPONIVEL' });
    },
  );

  test('rede fora do ar é indisponibilidade', async () => {
    const resultado = await renovarCom(() => {
      throw new TypeError('fetch failed');
    });
    expect(resultado).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test.each([
    ['sem prazo', {}],
    ['prazo quebrado', { expiraEmSegundos: 900.5 }],
    ['prazo zero', { expiraEmSegundos: 0 }],
    ['prazo negativo', { expiraEmSegundos: -1 }],
    ['prazo em texto', { expiraEmSegundos: '900' }],
    ['corpo nulo', null],
    ['lista', []],
  ])('resposta 200 malformada (%s) não renova nada', async (_caso, corpo) => {
    expect(await renovarCom(() => json(200, corpo))).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test('resposta 200 que não é JSON não renova nada', async () => {
    expect(await renovarCom(() => new Response('<html>', { status: 200 }))).toStrictEqual({
      situacao: 'INDISPONIVEL',
    });
  });
});
