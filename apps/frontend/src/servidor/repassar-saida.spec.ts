import { describe, expect, test, vi } from 'vitest';
import { repassarSaida } from './repassar-saida';

const apiUrl = 'http://api.interna:3100';
const origemPublica = 'http://localhost:3101';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJlbXAiOiJ4In0.c2lnLV8';
const COOKIE = `oficina_sessao=${TOKEN}`;
const SAIDA = 'oficina_sessao=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict';

function pedido(cabecalhos: Record<string, string | null> = {}): Request {
  const todos: Record<string, string> = {};
  const base = { origin: origemPublica, cookie: `outro=1; ${COOKIE}`, authorization: 'Bearer x' };
  for (const [nome, valor] of Object.entries({ ...base, ...cabecalhos })) {
    if (valor !== null) todos[nome] = valor;
  }
  return new Request('http://localhost:3101/api/autenticacao/sair', {
    method: 'POST',
    headers: todos,
    body: 'corpo que ninguém lê',
  });
}

const daApi = (status: number, cookies: readonly string[] = [], corpo: string | null = null) => {
  const cabecalhos = new Headers({ 'x-interno': 'sim' });
  for (const cookie of cookies) cabecalhos.append('set-cookie', cookie);
  return new Response(corpo, { status, headers: cabecalhos });
};

async function sair(requisicao: Request, resposta: () => Response = () => daApi(204, [SAIDA])) {
  const chamadas: Array<{ url: string; init: RequestInit }> = [];
  const devolvida = await repassarSaida(requisicao, {
    apiUrl,
    origemPublica,
    buscar: async (url, init) => {
      chamadas.push({ url: String(url), init: init ?? {} });
      return resposta();
    },
  });
  return { resposta: devolvida, chamadas };
}

describe('repasse da saída', () => {
  test('leva só o cookie de sessão e a origem para POST /autenticacao/sair, sem corpo', async () => {
    const requisicao = pedido();
    const { chamadas } = await sair(requisicao);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe(`${apiUrl}/autenticacao/sair`);
    expect(chamadas[0]!.init.method).toBe('POST');
    expect(chamadas[0]!.init.body).toBeUndefined();
    const cabecalhos = new Headers(chamadas[0]!.init.headers);
    expect([...cabecalhos.keys()].sort()).toEqual(['cookie', 'origin']);
    expect(cabecalhos.get('cookie')).toBe(COOKIE);
    expect(cabecalhos.get('origin')).toBe(origemPublica);
    expect(chamadas[0]!.init.redirect).toBe('error');
    expect(chamadas[0]!.init.cache).toBe('no-store');
    expect(requisicao.bodyUsed).toBe(false);
  });

  test.each([SAIDA, `${SAIDA}; Secure`])(
    'saída aceita: 204 sem corpo, e o cookie de saída da API atravessa inteiro (%s)',
    async (cookie) => {
      const { resposta } = await sair(pedido(), () => daApi(204, [cookie, 'outro=1; Path=/']));
      expect(resposta.status).toBe(204);
      expect(await resposta.text()).toBe('');
      // Como a API escreveu: é ela que sabe o Secure. Outro cookie não atravessa.
      expect(resposta.headers.getSetCookie()).toEqual([cookie]);
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(resposta.headers.get('x-interno')).toBeNull();
    },
  );

  test.each([
    ['nenhum cookie', []],
    [
      'cookie de sessão com token dentro — isso é entrada, não saída',
      [`${COOKIE}; Max-Age=0; Path=/; HttpOnly; SameSite=Strict`],
    ],
    ['prazo que não é zero', ['oficina_sessao=; Max-Age=900; Path=/; HttpOnly; SameSite=Strict']],
    ['sem prazo', ['oficina_sessao=; Path=/; HttpOnly; SameSite=Strict']],
    ['outro caminho', ['oficina_sessao=; Max-Age=0; Path=/api; HttpOnly; SameSite=Strict']],
    ['com Domain', [`${SAIDA}; Domain=oficina.example`]],
    ['dois cookies de sessão', [SAIDA, SAIDA]],
    ['só outro cookie', ['outro=; Max-Age=0; Path=/']],
  ])(
    '204 da API sem o cookie de saída na forma combinada (%s) vira 502: dizer "saiu" com o cookie ainda no navegador seria mentir',
    async (_caso, cookies) => {
      const { resposta } = await sair(pedido(), () => daApi(204, cookies));
      expect(resposta.status).toBe(502);
      expect(resposta.headers.getSetCookie()).toEqual([]);
    },
  );

  test.each([401, 403, 500])(
    'situação %i da API volta como veio, sem cookie nenhum',
    async (status) => {
      const { resposta } = await sair(pedido(), () =>
        daApi(status, [SAIDA], '{"codigo":"SEG_NAO_AUTENTICADO","correlacao":"abc"}'),
      );
      expect(resposta.status).toBe(status);
      expect(resposta.headers.getSetCookie()).toEqual([]);
    },
  );

  test.each([
    'https://sitio-de-terceiro.example',
    'http://localhost:3000',
    'null',
    `${origemPublica}/`,
    '',
  ])('Origin "%s" é recusado com 403: outra página não desloga ninguém', async (origem) => {
    const { resposta, chamadas } = await sair(pedido({ origin: origem }));
    expect(resposta.status).toBe(403);
    expect(chamadas).toEqual([]);
    expect(resposta.headers.getSetCookie()).toEqual([]);
  });

  test('sem Origin é recusado, e Sec-Fetch-Site de outro sítio também', async () => {
    expect((await sair(pedido({ origin: null }))).resposta.status).toBe(403);
    const forjado = await sair(pedido({ 'sec-fetch-site': 'cross-site' }));
    expect(forjado.resposta.status).toBe(403);
    expect(forjado.chamadas).toEqual([]);
  });

  test.each([
    ['nenhum cookie', null],
    ['só outro cookie', 'outro=1'],
    ['cookie de sessão repetido', `${COOKIE}; ${COOKIE}`],
  ])('%s: 401 aqui mesmo, sem chamar a API — não há sessão de que sair', async (_caso, cookie) => {
    const { resposta, chamadas } = await sair(pedido({ cookie }));
    expect(resposta.status).toBe(401);
    expect(chamadas).toEqual([]);
  });

  test('API fora do ar vira 502 sem cookie de saída, e nada vai para o registro', async () => {
    const espioes = (['log', 'info', 'warn', 'error', 'debug'] as const).map((nivel) =>
      vi.spyOn(console, nivel).mockImplementation(() => undefined),
    );
    try {
      const resposta = await repassarSaida(pedido(), {
        apiUrl,
        origemPublica,
        buscar: async () => {
          throw new Error(`ECONNREFUSED cookie ${COOKIE}`);
        },
      });
      expect(resposta.status).toBe(502);
      expect(resposta.headers.getSetCookie()).toEqual([]);
      for (const espiao of espioes) expect(espiao).not.toHaveBeenCalled();
    } finally {
      for (const espiao of espioes) espiao.mockRestore();
    }
  });
});
