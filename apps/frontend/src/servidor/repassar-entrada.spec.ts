import { describe, expect, test, vi } from 'vitest';
import { repassarEntrada } from './repassar-entrada';

const apiUrl = 'http://api.interna:3100';
const corpo = JSON.stringify({ email: 'dono@oficina.example', senha: 'senha-de-ensaio' });

function pedido(conteudo: string = corpo): Request {
  return new Request('http://localhost:3101/api/autenticacao/entrar', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: 'a=b', authorization: 'Bearer x' },
    body: conteudo,
  });
}

describe('repasse da entrada para a API', () => {
  test('repassa o corpo, sem mexer, para POST /autenticacao/entrar da API', async () => {
    const chamadas: Array<{ url: string; init: RequestInit }> = [];
    await repassarEntrada(pedido(), {
      apiUrl,
      buscar: async (url, init) => {
        chamadas.push({ url: String(url), init: init ?? {} });
        return new Response('{}', { status: 401 });
      },
    });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]?.url).toBe('http://api.interna:3100/autenticacao/entrar');
    expect(chamadas[0]?.init.method).toBe('POST');
    expect(chamadas[0]?.init.body).toBe(corpo);
    const cabecalhos = new Headers(chamadas[0]?.init.headers);
    expect(cabecalhos.get('content-type')).toBe('application/json');
    // Só o tipo do conteúdo segue adiante: nada de cookie nem de autorização de quem pediu.
    expect([...cabecalhos.keys()]).toEqual(['content-type']);
    expect(chamadas[0]?.init.cache).toBe('no-store');
    expect(chamadas[0]?.init.redirect).toBe('error');
    expect(chamadas[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  test.each([200, 400, 401, 500])(
    'devolve a situação %i e o corpo da API, byte a byte',
    async (status) => {
      const daApi = '{"codigo":"SEG_CREDENCIAIS_INVALIDAS","correlacao":"abc"}';
      const resposta = await repassarEntrada(pedido(), {
        apiUrl,
        buscar: async () =>
          new Response(daApi, { status, headers: { 'set-cookie': 'x=1', 'x-interno': 'sim' } }),
      });
      expect(resposta.status).toBe(status);
      expect(await resposta.text()).toBe(daApi);
      expect(resposta.headers.get('content-type')).toBe('application/json');
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(resposta.headers.get('set-cookie')).toBeNull();
      expect(resposta.headers.get('x-interno')).toBeNull();
    },
  );

  test('API fora do ar vira 502 sem corpo, e o motivo não vaza', async () => {
    const resposta = await repassarEntrada(pedido(), {
      apiUrl,
      buscar: async () => {
        throw new Error('connect ECONNREFUSED 10.0.0.7:3100');
      },
    });
    expect(resposta.status).toBe(502);
    expect(await resposta.text()).toBe('');
    expect(resposta.headers.get('cache-control')).toBe('no-store');
  });

  test('corpo maior que o de qualquer entrada legítima é recusado sem chegar à API', async () => {
    const buscar = vi.fn();
    const resposta = await repassarEntrada(pedido('x'.repeat(4097)), { apiUrl, buscar });
    expect(resposta.status).toBe(400);
    expect(await resposta.text()).toBe('');
    expect(buscar).not.toHaveBeenCalled();
  });

  test('nada é escrito no registro: o corpo leva a senha', async () => {
    const espioes = (['log', 'info', 'warn', 'error', 'debug'] as const).map((nivel) =>
      vi.spyOn(console, nivel).mockImplementation(() => undefined),
    );
    await repassarEntrada(pedido(), {
      apiUrl,
      buscar: async () => new Response('{}', { status: 401 }),
    });
    await repassarEntrada(pedido(), {
      apiUrl,
      buscar: async () => {
        throw new Error('falha com senha-de-ensaio no texto');
      },
    });
    for (const espiao of espioes) expect(espiao).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
