import { describe, expect, test, vi } from 'vitest';
import { repassarEntrada, repassarRenovacao } from './repassar-entrada';

const apiUrl = 'http://api.interna:3100';
/** O endereço em que o navegador vê o sistema. */
const origemPublica = 'http://localhost:3101';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJlbXAiOiJ4In0.c2lnLV8';
const COOKIE_DA_API = `oficina_sessao=${TOKEN}; Max-Age=900; Path=/; HttpOnly; SameSite=Strict; Secure`;
const SESSAO = '{"expiraEmSegundos":900,"idioma":"pt-BR"}';

/** Resposta da API com os cookies dados, cada um num Set-Cookie próprio. */
function daApi(status: number, corpoDaApi: string, cookies: readonly string[] = []): Response {
  const cabecalhos = new Headers({ 'x-interno': 'sim' });
  for (const cookie of cookies) cabecalhos.append('set-cookie', cookie);
  return new Response(corpoDaApi, { status, headers: cabecalhos });
}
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
      origemPublica,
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

  test.each([400, 401, 500])(
    'devolve a situação %i e o corpo da API, byte a byte',
    async (status) => {
      const recusa = '{"codigo":"SEG_CREDENCIAIS_INVALIDAS","correlacao":"abc"}';
      const resposta = await repassarEntrada(pedido(), {
        apiUrl,
        origemPublica,
        buscar: async () =>
          new Response(recusa, { status, headers: { 'set-cookie': 'x=1', 'x-interno': 'sim' } }),
      });
      expect(resposta.status).toBe(status);
      expect(await resposta.text()).toBe(recusa);
      expect(resposta.headers.get('content-type')).toBe('application/json');
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(resposta.headers.get('set-cookie')).toBeNull();
      expect(resposta.headers.get('x-interno')).toBeNull();
    },
  );

  describe('cookie de sessão: a API escreve, o repasse entrega sem mexer (LACUNA-018)', () => {
    const entrarCom = (resposta: () => Response) =>
      repassarEntrada(pedido(), { apiUrl, origemPublica, buscar: async () => resposta() });

    test('entrada aceita: situação 200, o corpo byte a byte e o cookie de sessão inteiro', async () => {
      const resposta = await entrarCom(() => daApi(200, SESSAO, [COOKIE_DA_API]));
      expect(resposta.status).toBe(200);
      expect(await resposta.text()).toBe(SESSAO);
      // Atributo por atributo, como a API escreveu: é ela que decide o Secure.
      expect(resposta.headers.getSetCookie()).toEqual([COOKIE_DA_API]);
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(resposta.headers.get('x-interno')).toBeNull();
    });

    test('o cookie do ambiente local, sem Secure, atravessa igual', async () => {
      const semSecure = COOKIE_DA_API.replace('; Secure', '');
      const resposta = await entrarCom(() => daApi(200, SESSAO, [semSecure]));
      expect(resposta.headers.getSetCookie()).toEqual([semSecure]);
    });

    test('só o cookie de sessão atravessa: outro cookie da API fica', async () => {
      const resposta = await entrarCom(() =>
        daApi(200, SESSAO, ['x=1', COOKIE_DA_API, 'oficina_sessao2=1; HttpOnly; SameSite=Strict']),
      );
      expect(resposta.headers.getSetCookie()).toEqual([COOKIE_DA_API]);
    });

    test('entrada recusada não deixa cookie, ainda que a API mande um', async () => {
      for (const status of [400, 401, 403, 500]) {
        const resposta = await entrarCom(() => daApi(status, '{}', [COOKIE_DA_API]));
        expect(resposta.status).toBe(status);
        expect(resposta.headers.getSetCookie()).toEqual([]);
      }
    });

    test.each([
      ['sem cookie nenhum', []],
      ['só com outro cookie', ['x=1']],
      ['sem HttpOnly', [COOKIE_DA_API.replace('; HttpOnly', '')]],
      ['sem SameSite=Strict', [COOKIE_DA_API.replace('; SameSite=Strict', '')]],
      ['com SameSite=Lax', [COOKIE_DA_API.replace('SameSite=Strict', 'SameSite=Lax')]],
      ['com SameSite=None', [COOKIE_DA_API.replace('SameSite=Strict', 'SameSite=None')]],
      ['com Domain', [`${COOKIE_DA_API}; Domain=oficina.example`]],
      ['com outro Path', [COOKIE_DA_API.replace('Path=/', 'Path=/api')]],
      ['com valor vazio', [COOKIE_DA_API.replace(TOKEN, '')]],
      ['com dois cookies de sessão', [COOKIE_DA_API, COOKIE_DA_API]],
    ])('200 da API %s não é entrada: vira 502, sem corpo e sem cookie', async (_caso, cookies) => {
      // Entregar este 200 seria dizer à tela que entrou sem haver sessão no navegador — ou com
      // uma sessão ao alcance de script, de outra página ou de um endereço vizinho.
      const resposta = await entrarCom(() => daApi(200, SESSAO, cookies));
      expect(resposta.status).toBe(502);
      expect(await resposta.text()).toBe('');
      expect(resposta.headers.getSetCookie()).toEqual([]);
    });

    test('o cookie que o navegador mandou junto com a entrada não segue para a API', async () => {
      const chamadas: RequestInit[] = [];
      const comCookie = new Request('http://localhost:3101/api/autenticacao/entrar', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `oficina_sessao=${TOKEN}` },
        body: corpo,
      });
      await repassarEntrada(comCookie, {
        apiUrl,
        origemPublica,
        buscar: async (_url, init) => {
          chamadas.push(init ?? {});
          return daApi(401, '{}');
        },
      });
      expect(new Headers(chamadas[0]?.headers).has('cookie')).toBe(false);
    });
  });

  describe('pedido de outro sítio: recusado antes de ler o corpo e de chamar a API', () => {
    /** Corpo que acusa se alguém o leu. */
    function corpoVigiado() {
      const estado = { puxados: 0 };
      const fluxoDoCorpo = new ReadableStream<Uint8Array>(
        {
          pull(controle) {
            estado.puxados += 1;
            controle.enqueue(new TextEncoder().encode(corpo));
            controle.close();
          },
        },
        { highWaterMark: 0 },
      );
      return { estado, fluxoDoCorpo };
    }

    function pedidoCom(cabecalhos: Record<string, string>, caminho = 'entrar') {
      const { estado, fluxoDoCorpo } = corpoVigiado();
      const requisicao = new Request(`http://localhost:3101/api/autenticacao/${caminho}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `oficina_sessao=${TOKEN}`,
          ...cabecalhos,
        },
        body: fluxoDoCorpo,
        duplex: 'half',
      } as RequestInit);
      return { estado, requisicao };
    }

    const REPASSES = [
      ['entrar', repassarEntrada],
      ['renovar', repassarRenovacao],
    ] as const;

    const OUTRAS_ORIGENS = [
      ['outro sítio', 'https://sitio-de-terceiro.example'],
      ['mesmo endereço em outra porta', 'http://localhost:3000'],
      ['mesmo endereço em outro esquema', 'https://localhost:3101'],
      ['endereço que começa igual', 'http://localhost:3101.sitio-de-terceiro.example'],
      ['subdomínio do endereço', 'http://app.localhost:3101'],
      ['origem opaca', 'null'],
      ['a origem certa com barra', 'http://localhost:3101/'],
      ['a origem certa em outra caixa', 'HTTP://LOCALHOST:3101'],
    ] as const;

    describe.each(REPASSES)('%s', (caminho, repassar) => {
      async function recusado(cabecalhos: Record<string, string>, situacao = 403): Promise<void> {
        const buscar = vi.fn();
        const { estado, requisicao } = pedidoCom(cabecalhos, caminho);
        const resposta = await repassar(requisicao, { apiUrl, origemPublica, buscar });
        expect(resposta.status).toBe(situacao);
        expect(await resposta.text()).toBe('');
        expect(resposta.headers.get('cache-control')).toBe('no-store');
        expect(resposta.headers.getSetCookie()).toEqual([]);
        expect(buscar).not.toHaveBeenCalled();
        expect(estado.puxados).toBe(0);
      }

      async function atendido(cabecalhos: Record<string, string>): Promise<Headers> {
        const chamadas: RequestInit[] = [];
        const { requisicao } = pedidoCom(cabecalhos, caminho);
        const resposta = await repassar(requisicao, {
          apiUrl,
          origemPublica,
          buscar: async (_url, init) => {
            chamadas.push(init ?? {});
            return daApi(200, SESSAO, [COOKIE_DA_API]);
          },
        });
        expect(resposta.status).toBe(200);
        expect(chamadas).toHaveLength(1);
        return new Headers(chamadas[0]?.headers);
      }

      test.each(OUTRAS_ORIGENS)('Origin de %s é recusado com 403', async (_caso, origem) => {
        await recusado({ origin: origem });
      });

      test.each(['cross-site', 'same-site', 'none', 'qualquer-coisa', ''])(
        'Sec-Fetch-Site %j é recusado com 403, mesmo sem Origin',
        async (valor) => {
          await recusado({ 'sec-fetch-site': valor });
        },
      );

      test.each([
        ['vazio', ''],
        ['só espaços', '   '],
      ])(
        'Origin %s é recusado com 403: cabeçalho presente que não é a origem do sistema',
        async (_caso, origem) => {
          // Comportamento de hoje, preso: tratar vazio como ausente passa a ser decisão explícita.
          const { requisicao } = pedidoCom({}, caminho);
          const ler = requisicao.headers.get.bind(requisicao.headers);
          // O construtor de Headers apara o valor; o servidor HTTP entrega o vazio como veio.
          vi.spyOn(requisicao.headers, 'get').mockImplementation((nome) =>
            nome.toLowerCase() === 'origin' ? origem.trim() : ler(nome),
          );
          const buscar = vi.fn();
          const resposta = await repassar(requisicao, { apiUrl, origemPublica, buscar });
          expect(resposta.status).toBe(403);
          expect(buscar).not.toHaveBeenCalled();
        },
      );

      test('Origin certo não salva Sec-Fetch-Site de outro sítio, nem o contrário', async () => {
        await recusado({ origin: origemPublica, 'sec-fetch-site': 'cross-site' });
        await recusado({
          origin: 'https://sitio-de-terceiro.example',
          'sec-fetch-site': 'same-origin',
        });
      });

      test('com a origem do próprio sistema o pedido segue, e a origem vai junto para a API', async () => {
        const enviados = await atendido({ origin: origemPublica, 'sec-fetch-site': 'same-origin' });
        // A API confere de novo: é a segunda conferência, não a única.
        expect(enviados.get('origin')).toBe(origemPublica);
        expect(enviados.has('sec-fetch-site')).toBe(false);
      });

      test('sem Origin e sem Sec-Fetch-Site o pedido segue, e nenhuma origem é inventada', async () => {
        // Quem não manda nenhum dos dois não é página de terceiro: navegador manda Origin em todo
        // POST que sai de outra origem, e o cookie SameSite=Strict não acompanha esse pedido.
        const enviados = await atendido({});
        expect(enviados.has('origin')).toBe(false);
      });
    });
  });

  describe('tipo de conteúdo da entrada: só JSON', () => {
    function pedidoDoTipo(tipo: string | null): Request {
      const requisicao = new Request('http://localhost:3101/api/autenticacao/entrar', {
        method: 'POST',
        body: corpo,
      });
      // O construtor de Request põe text/plain em corpo de texto; aqui o tipo é o do caso.
      requisicao.headers.delete('content-type');
      if (tipo !== null) requisicao.headers.set('content-type', tipo);
      return requisicao;
    }

    test.each([
      ['formulário comum', 'application/x-www-form-urlencoded'],
      ['formulário com arquivo', 'multipart/form-data; boundary=x'],
      ['texto', 'text/plain'],
      ['texto dizendo que é JSON no parâmetro', 'text/plain; application/json'],
      ['JSON com sufixo', 'application/jsonx'],
      ['sem tipo', null],
    ])('%s é recusado com 415, sem chegar à API', async (_caso, tipo) => {
      // Os três primeiros são os tipos que um formulário de outra página consegue mandar sem
      // pedir licença ao navegador. Antes, o repasse os reescrevia para application/json.
      const buscar = vi.fn();
      const resposta = await repassarEntrada(pedidoDoTipo(tipo), { apiUrl, origemPublica, buscar });
      expect(resposta.status).toBe(415);
      expect(await resposta.text()).toBe('');
      expect(buscar).not.toHaveBeenCalled();
    });

    test.each(['application/json', 'application/json; charset=utf-8', 'Application/JSON'])(
      '%s segue',
      async (tipo) => {
        const resposta = await repassarEntrada(pedidoDoTipo(tipo), {
          apiUrl,
          origemPublica,
          buscar: async () => daApi(401, '{}'),
        });
        expect(resposta.status).toBe(401);
      },
    );
  });

  describe('repasse da renovação', () => {
    function pedidoDeRenovacao(cookie?: string, corpoDoPedido?: string): Request {
      return new Request('http://localhost:3101/api/autenticacao/renovar', {
        method: 'POST',
        headers: {
          authorization: 'Bearer x',
          'x-empresa-id': 'outra',
          ...(cookie === undefined ? {} : { cookie }),
        },
        body: corpoDoPedido,
      });
    }

    test('leva só o cookie de sessão para POST /autenticacao/renovar da API, sem corpo', async () => {
      const chamadas: Array<{ url: string; init: RequestInit }> = [];
      await repassarRenovacao(
        pedidoDeRenovacao(`tema=escuro; oficina_sessao=${TOKEN}; outro=1`, '{"empresaId":"x"}'),
        {
          apiUrl,
          origemPublica,
          buscar: async (url, init) => {
            chamadas.push({ url: String(url), init: init ?? {} });
            return daApi(200, '{"expiraEmSegundos":900}', [COOKIE_DA_API]);
          },
        },
      );
      expect(chamadas).toHaveLength(1);
      expect(chamadas[0]?.url).toBe('http://api.interna:3100/autenticacao/renovar');
      expect(chamadas[0]?.init.method).toBe('POST');
      expect(chamadas[0]?.init.body).toBeUndefined();
      const cabecalhos = new Headers(chamadas[0]?.init.headers);
      // Nem os outros cookies, nem autorização, nem cabeçalho que tente trocar a oficina.
      expect([...cabecalhos.keys()]).toEqual(['cookie']);
      expect(cabecalhos.get('cookie')).toBe(`oficina_sessao=${TOKEN}`);
      expect(chamadas[0]?.init.cache).toBe('no-store');
      expect(chamadas[0]?.init.redirect).toBe('error');
      expect(chamadas[0]?.init.signal).toBeInstanceOf(AbortSignal);
    });

    test('renovação aceita: o prazo novo no corpo e o cookie novo inteiro', async () => {
      const resposta = await repassarRenovacao(pedidoDeRenovacao(`oficina_sessao=${TOKEN}`), {
        apiUrl,
        origemPublica,
        buscar: async () => daApi(200, '{"expiraEmSegundos":900}', ['x=1', COOKIE_DA_API]),
      });
      expect(resposta.status).toBe(200);
      expect(await resposta.text()).toBe('{"expiraEmSegundos":900}');
      expect(resposta.headers.getSetCookie()).toEqual([COOKIE_DA_API]);
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(resposta.headers.get('content-type')).toBe('application/json');
    });

    test.each([
      ['sem cookie nenhum', undefined],
      ['só com outros cookies', 'tema=escuro'],
      ['com o cookie de sessão vazio', 'oficina_sessao='],
      ['com o cookie de sessão repetido', `oficina_sessao=${TOKEN}; oficina_sessao=${TOKEN}`],
      ['com valor que não tem forma de token', 'oficina_sessao=a b'],
      ['com NBSP na frente do nome', `\u00a0oficina_sessao=${TOKEN}`],
      ['com NBSP depois do nome', `oficina_sessao\u00a0=${TOKEN}`],
      ['com NBSP na frente do valor', `oficina_sessao=\u00a0${TOKEN}`],
      ['com tabulação vertical na frente do nome', `tema=1; \u000boficina_sessao=${TOKEN}`],
    ])('pedido %s é 401 sem chamar a API: não há sessão para renovar', async (_caso, cookie) => {
      const buscar = vi.fn();
      const resposta = await repassarRenovacao(pedidoDeRenovacao(cookie), {
        apiUrl,
        origemPublica,
        buscar,
      });
      expect(resposta.status).toBe(401);
      expect(await resposta.text()).toBe('');
      expect(resposta.headers.getSetCookie()).toEqual([]);
      expect(buscar).not.toHaveBeenCalled();
    });

    test.each([401, 403, 500])(
      'recusa %i da API volta como veio, sem cookie, com a correlação',
      async (status) => {
        const resposta = await repassarRenovacao(pedidoDeRenovacao(`oficina_sessao=${TOKEN}`), {
          apiUrl,
          origemPublica,
          buscar: async () =>
            new Response('{"codigo":"SEG_NAO_AUTENTICADO"}', {
              status,
              headers: {
                'set-cookie': COOKIE_DA_API,
                'x-correlacao': '0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10',
              },
            }),
        });
        expect(resposta.status).toBe(status);
        expect(await resposta.text()).toBe('{"codigo":"SEG_NAO_AUTENTICADO"}');
        expect(resposta.headers.getSetCookie()).toEqual([]);
        expect(resposta.headers.get('x-correlacao')).toBe('0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10');
      },
    );

    test('200 da API sem cookie de sessão não é renovação: vira 502', async () => {
      const resposta = await repassarRenovacao(pedidoDeRenovacao(`oficina_sessao=${TOKEN}`), {
        apiUrl,
        origemPublica,
        buscar: async () => daApi(200, '{"expiraEmSegundos":900}'),
      });
      expect(resposta.status).toBe(502);
      expect(await resposta.text()).toBe('');
    });

    test('o corpo do pedido não é lido: a renovação não tem corpo', async () => {
      let puxados = 0;
      const enorme = new ReadableStream<Uint8Array>(
        {
          pull(controle) {
            puxados += 1;
            controle.enqueue(new Uint8Array(65536));
          },
        },
        { highWaterMark: 0 },
      );
      const requisicao = new Request('http://localhost:3101/api/autenticacao/renovar', {
        method: 'POST',
        headers: { cookie: `oficina_sessao=${TOKEN}` },
        body: enorme,
        duplex: 'half',
      } as RequestInit);
      const resposta = await repassarRenovacao(requisicao, {
        apiUrl,
        origemPublica,
        buscar: async () => daApi(200, '{"expiraEmSegundos":900}', [COOKIE_DA_API]),
      });
      expect(resposta.status).toBe(200);
      expect(puxados).toBe(0);
    });

    test('API fora do ar vira 502 sem corpo, e nada vai para o registro: o pedido leva o token', async () => {
      const espioes = (['log', 'info', 'warn', 'error', 'debug'] as const).map((nivel) =>
        vi.spyOn(console, nivel).mockImplementation(() => undefined),
      );
      const resposta = await repassarRenovacao(pedidoDeRenovacao(`oficina_sessao=${TOKEN}`), {
        apiUrl,
        origemPublica,
        buscar: async () => {
          throw new Error(`connect ECONNREFUSED com ${TOKEN} no texto`);
        },
      });
      expect(resposta.status).toBe(502);
      expect(await resposta.text()).toBe('');
      for (const espiao of espioes) expect(espiao).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });
  });

  describe('correlação: o código que o dono da oficina informa ao suporte (RG-010)', () => {
    const daApiCom = (cabecalhos: Record<string, string>) => async () =>
      new Response('{"codigo":"API_ERRO_INTERNO"}', { status: 500, headers: cabecalhos });

    test('o cabeçalho de correlação da API atravessa; os outros continuam ficando', async () => {
      const resposta = await repassarEntrada(pedido(), {
        apiUrl,
        origemPublica,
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
        origemPublica,
        buscar: daApiCom({ 'x-correlacao': valor }),
      });
      expect(resposta.status).toBe(500);
      expect(resposta.headers.get('x-correlacao')).toBeNull();
    });

    test('resposta da API sem correlação segue sem o cabeçalho', async () => {
      const resposta = await repassarEntrada(pedido(), {
        apiUrl,
        origemPublica,
        buscar: daApiCom({}),
      });
      expect(resposta.headers.has('x-correlacao')).toBe(false);
    });
  });

  test('API fora do ar vira 502 sem corpo, e o motivo não vaza', async () => {
    const resposta = await repassarEntrada(pedido(), {
      apiUrl,
      origemPublica,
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
        { apiUrl, origemPublica, buscar },
      );
      await recusado(resposta, buscar);
      expect(estado.puxados).toBe(0);
    });

    test('sem content-length: a leitura para no pedaço que passa do teto, não no fim do corpo', async () => {
      const buscar = vi.fn();
      // 300 MB em pedaços de 1 kB. O teto é 4 kB: são lidos 5 pedaços, e não 300 mil.
      const { estado, corpoEmFluxo } = fluxo(300_000, 1024);
      const resposta = await repassarEntrada(pedidoEmFluxo(corpoEmFluxo), {
        apiUrl,
        origemPublica,
        buscar,
      });
      await recusado(resposta, buscar);
      expect(estado.puxados).toBe(5);
      expect(estado.cancelado).toBe(true);
    });

    test('content-length que mente para menos não engana: quem conta é a leitura', async () => {
      const buscar = vi.fn();
      const { estado, corpoEmFluxo } = fluxo(300_000, 1024);
      const resposta = await repassarEntrada(
        pedidoEmFluxo(corpoEmFluxo, { 'content-length': '10' }),
        { apiUrl, origemPublica, buscar },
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
        // Só o tamanho é trocado: os outros cabeçalhos são os do pedido.
        const lerDeVerdade = requisicao.headers.get.bind(requisicao.headers);
        vi.spyOn(requisicao.headers, 'get').mockImplementation((nome) =>
          nome.toLowerCase() === 'content-length' ? declarado : lerDeVerdade(nome),
        );
        await recusado(
          await repassarEntrada(requisicao, { apiUrl, origemPublica, buscar }),
          buscar,
          400,
        );
        expect(estado.puxados).toBe(0);
      },
    );

    test('o teto é em bytes, não em caracteres', async () => {
      const buscar = vi.fn();
      // 2000 caracteres de 3 bytes: caberia no teto contado em caracteres.
      const resposta = await repassarEntrada(pedido('あ'.repeat(2000)), {
        apiUrl,
        origemPublica,
        buscar,
      });
      await recusado(resposta, buscar);
    });

    test('corpo exatamente no teto passa inteiro, mesmo chegando em pedaços', async () => {
      const chamadas: RequestInit[] = [];
      const { corpoEmFluxo } = fluxo(4, TETO / 4);
      const resposta = await repassarEntrada(pedidoEmFluxo(corpoEmFluxo), {
        apiUrl,
        origemPublica,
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
        await repassarEntrada(pedido('x'.repeat(TETO + 1)), { apiUrl, origemPublica, buscar }),
        buscar,
      );
    });

    test('pedido sem corpo segue vazio para a API, que responde pelo formato', async () => {
      const chamadas: RequestInit[] = [];
      // O tipo é dito: sem ele o pedido é recusado antes, pelo tipo de conteúdo.
      const semCorpo = new Request('http://localhost:3101/api/autenticacao/entrar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      });
      const resposta = await repassarEntrada(semCorpo, {
        apiUrl,
        origemPublica,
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
      const resposta = await repassarEntrada(pedidoEmFluxo(quebrado), {
        apiUrl,
        origemPublica,
        buscar,
      });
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
      origemPublica,
      buscar: async () => new Response('{}', { status: 401 }),
    });
    await repassarEntrada(pedido(), {
      apiUrl,
      origemPublica,
      buscar: async () => {
        throw new Error('falha com senha-de-ensaio no texto');
      },
    });
    for (const espiao of espioes) expect(espiao).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
