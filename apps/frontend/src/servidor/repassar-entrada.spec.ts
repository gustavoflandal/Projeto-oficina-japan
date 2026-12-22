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

  describe('correlação: o código que o dono da oficina informa ao suporte (RG-010)', () => {
    const daApiCom = (cabecalhos: Record<string, string>) => async () =>
      new Response('{"codigo":"API_ERRO_INTERNO"}', { status: 500, headers: cabecalhos });

    test('o cabeçalho de correlação da API atravessa; os outros continuam ficando', async () => {
      const resposta = await repassarEntrada(pedido(), {
        apiUrl,
        buscar: daApiCom({
          'x-correlacao': '0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10',
          'set-cookie': 'x=1',
          'x-interno': 'sim',
        }),
      });
      expect(resposta.headers.get('x-correlacao')).toBe('0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10');
      expect([...resposta.headers.keys()].sort()).toEqual([
        'cache-control',
        'content-type',
        'x-correlacao',
      ]);
    });

    test.each([
      ['curta demais', 'abc'],
      ['longa demais', 'a'.repeat(65)],
      ['com marcação', '<b>abcdefgh</b>'],
      ['com espaço', 'abcd efgh ijkl'],
    ])('correlação %s não atravessa: só o formato de código chega à tela', async (_caso, valor) => {
      const resposta = await repassarEntrada(pedido(), {
        apiUrl,
        buscar: daApiCom({ 'x-correlacao': valor }),
      });
      expect(resposta.status).toBe(500);
      expect(resposta.headers.get('x-correlacao')).toBeNull();
    });

    test('resposta da API sem correlação segue sem o cabeçalho', async () => {
      const resposta = await repassarEntrada(pedido(), { apiUrl, buscar: daApiCom({}) });
      expect(resposta.headers.has('x-correlacao')).toBe(false);
    });
  });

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

  describe('teto do corpo: a rota não tem autenticação, e o corpo não pode ser lido inteiro', () => {
    const TETO = 4096;

    /** Corpo em fluxo que conta quantos pedaços foram puxados e se o leitor desistiu. */
    function fluxo(pedacos: number, bytesPorPedaco: number) {
      const estado = { puxados: 0, cancelado: false };
      const corpoEmFluxo = new ReadableStream<Uint8Array>(
        {
          pull(controle) {
            if (estado.puxados >= pedacos) return controle.close();
            estado.puxados += 1;
            controle.enqueue(new Uint8Array(bytesPorPedaco).fill(0x78));
          },
          cancel() {
            estado.cancelado = true;
          },
        },
        // Sem fila de antecipação: o que foi puxado é o que o repasse pediu.
        { highWaterMark: 0 },
      );
      return { estado, corpoEmFluxo };
    }

    function pedidoEmFluxo(corpoEmFluxo: ReadableStream<Uint8Array>, cabecalhos = {}): Request {
      return new Request('http://localhost:3101/api/autenticacao/entrar', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...cabecalhos },
        body: corpoEmFluxo,
        duplex: 'half',
      } as RequestInit);
    }

    async function recusado(
      resposta: Response,
      buscar: ReturnType<typeof vi.fn>,
      situacao = 413,
    ): Promise<void> {
      expect(resposta.status).toBe(situacao);
      expect(await resposta.text()).toBe('');
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(buscar).not.toHaveBeenCalled();
    }

    test('content-length acima do teto: recusa antes de ler um byte do corpo', async () => {
      const buscar = vi.fn();
      // 300 MB declarados e disponíveis; nada é puxado.
      const { estado, corpoEmFluxo } = fluxo(4800, 65536);
      const resposta = await repassarEntrada(
        pedidoEmFluxo(corpoEmFluxo, { 'content-length': String(4800 * 65536) }),
        { apiUrl, buscar },
      );
      await recusado(resposta, buscar);
      expect(estado.puxados).toBe(0);
    });

    test('sem content-length: a leitura para no pedaço que passa do teto, não no fim do corpo', async () => {
      const buscar = vi.fn();
      // 300 MB em pedaços de 1 kB. O teto é 4 kB: são lidos 5 pedaços, e não 300 mil.
      const { estado, corpoEmFluxo } = fluxo(300_000, 1024);
      const resposta = await repassarEntrada(pedidoEmFluxo(corpoEmFluxo), { apiUrl, buscar });
      await recusado(resposta, buscar);
      expect(estado.puxados).toBe(5);
      expect(estado.cancelado).toBe(true);
    });

    test('content-length que mente para menos não engana: quem conta é a leitura', async () => {
      const buscar = vi.fn();
      const { estado, corpoEmFluxo } = fluxo(300_000, 1024);
      const resposta = await repassarEntrada(
        pedidoEmFluxo(corpoEmFluxo, { 'content-length': '10' }),
        { apiUrl, buscar },
      );
      await recusado(resposta, buscar);
      expect(estado.puxados).toBe(5);
      expect(estado.cancelado).toBe(true);
    });

    test.each(['-1', '1e9', 'abc', '4096, 4096', ''])(
      'content-length que não é um número inteiro (%j) é recusado sem ler',
      async (declarado) => {
        const buscar = vi.fn();
        const { estado, corpoEmFluxo } = fluxo(10, 10);
        const requisicao = pedidoEmFluxo(corpoEmFluxo);
        // O construtor de Request não deixa passar todos estes valores; o servidor HTTP deixa.
        vi.spyOn(requisicao.headers, 'get').mockImplementation((nome) =>
          nome.toLowerCase() === 'content-length' ? declarado : null,
        );
        await recusado(await repassarEntrada(requisicao, { apiUrl, buscar }), buscar, 400);
        expect(estado.puxados).toBe(0);
      },
    );

    test('o teto é em bytes, não em caracteres', async () => {
      const buscar = vi.fn();
      // 2000 caracteres de 3 bytes: caberia no teto contado em caracteres.
      const resposta = await repassarEntrada(pedido('あ'.repeat(2000)), { apiUrl, buscar });
      await recusado(resposta, buscar);
    });

    test('corpo exatamente no teto passa inteiro, mesmo chegando em pedaços', async () => {
      const chamadas: RequestInit[] = [];
      const { corpoEmFluxo } = fluxo(4, TETO / 4);
      const resposta = await repassarEntrada(pedidoEmFluxo(corpoEmFluxo), {
        apiUrl,
        buscar: async (_url, init) => {
          chamadas.push(init ?? {});
          return new Response('{}', { status: 401 });
        },
      });
      expect(resposta.status).toBe(401);
      expect(chamadas[0]?.body).toBe('x'.repeat(TETO));
    });

    test('um byte acima do teto é recusado', async () => {
      const buscar = vi.fn();
      await recusado(
        await repassarEntrada(pedido('x'.repeat(TETO + 1)), { apiUrl, buscar }),
        buscar,
      );
    });

    test('pedido sem corpo segue vazio para a API, que responde pelo formato', async () => {
      const chamadas: RequestInit[] = [];
      const semCorpo = new Request('http://localhost:3101/api/autenticacao/entrar', {
        method: 'POST',
      });
      const resposta = await repassarEntrada(semCorpo, {
        apiUrl,
        buscar: async (_url, init) => {
          chamadas.push(init ?? {});
          return new Response('{}', { status: 400 });
        },
      });
      expect(resposta.status).toBe(400);
      expect(chamadas[0]?.body).toBe('');
    });

    test('corpo que quebra no meio da leitura vira 502, sem chegar à API', async () => {
      const buscar = vi.fn();
      const quebrado = new ReadableStream<Uint8Array>({
        pull() {
          throw new Error('conexão caiu com senha-de-ensaio no meio');
        },
      });
      const resposta = await repassarEntrada(pedidoEmFluxo(quebrado), { apiUrl, buscar });
      expect(resposta.status).toBe(502);
      expect(await resposta.text()).toBe('');
      expect(buscar).not.toHaveBeenCalled();
    });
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
