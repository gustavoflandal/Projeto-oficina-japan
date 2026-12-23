import { describe, expect, test, vi } from 'vitest';
import { OPERACOES_DE_CLIENTE } from './operacoes-de-cliente';
import { OPERACOES_DE_VEICULO } from './operacoes-de-veiculo';
import { LEITURA_DA_SESSAO, repassarDados, type Operacao } from './repassar-dados';

const apiUrl = 'http://api.interna:3100';
/** O endereço em que o navegador vê o sistema. */
const origemPublica = 'http://localhost:3101';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJlbXAiOiJ4In0.c2lnLV8';
const COOKIE = `oficina_sessao=${TOKEN}`;
const ID = '0c000000-0000-4000-8000-00000000000c';

interface Chamada {
  readonly url: string;
  readonly init: RequestInit;
}

function pedido(corpo: unknown, cabecalhos: Record<string, string> = {}, cru?: string): Request {
  return new Request('http://localhost:3101/api/clientes/operacao', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: origemPublica,
      cookie: `outro=1; ${COOKIE}`,
      authorization: 'Bearer x',
      ...cabecalhos,
    },
    body: cru ?? JSON.stringify(corpo),
  });
}

function semCabecalho(requisicao: Request, nome: string): Request {
  const cabecalhos = new Headers(requisicao.headers);
  cabecalhos.delete(nome);
  return new Request(requisicao, { headers: cabecalhos });
}

async function repassar(
  operacao: Operacao,
  requisicao: Request,
  daApi: () => Response = () => new Response('{}', { status: 200 }),
): Promise<{ resposta: Response; chamadas: Chamada[] }> {
  const chamadas: Chamada[] = [];
  const resposta = await repassarDados(requisicao, operacao, {
    apiUrl,
    origemPublica,
    buscar: async (url, init) => {
      chamadas.push({ url: String(url), init: init ?? {} });
      return daApi();
    },
  });
  return { resposta, chamadas };
}

/** Um corpo aceito por cada operação: é com ele que se prova que a recusa veio da conferência. */
const CORPO_VALIDO: Readonly<Record<keyof typeof OPERACOES_DE_CLIENTE, unknown>> = {
  listar: { busca: 'やまだ', arquivados: true },
  parecidos: { nome: 'Gustavo Silva', telefone: '090-1234-5678' },
  criar: { nome: '山田太郎', telefone: null, observacao: null },
  abrir: { id: ID },
  editar: { id: ID, telefone: '080-0000-0000' },
  arquivar: { id: ID },
  desarquivar: { id: ID },
};

const NOMES = Object.keys(OPERACOES_DE_CLIENTE) as Array<keyof typeof OPERACOES_DE_CLIENTE>;
const TODAS: ReadonlyArray<readonly [string, Operacao, unknown]> = [
  ...NOMES.map((nome) => [nome, OPERACOES_DE_CLIENTE[nome], CORPO_VALIDO[nome]] as const),
  ['leitura da sessão', LEITURA_DA_SESSAO, undefined],
];

describe('o que cada operação pede à API', () => {
  const pedidoFeito = async (nome: keyof typeof OPERACOES_DE_CLIENTE, corpo: unknown) => {
    const { chamadas, resposta } = await repassar(OPERACOES_DE_CLIENTE[nome], pedido(corpo));
    expect(resposta.status).toBe(200);
    expect(chamadas).toHaveLength(1);
    return chamadas[0]!;
  };

  test('listar sem nada: GET /clientes, sem consulta e sem corpo', async () => {
    const chamada = await pedidoFeito('listar', {});
    expect(chamada.url).toBe(`${apiUrl}/clientes`);
    expect(chamada.init.method).toBe('GET');
    expect(chamada.init.body).toBeUndefined();
  });

  test('listar com busca e arquivados: a consulta que a API combinou, com o termo codificado', async () => {
    const chamada = await pedidoFeito('listar', {
      busca: 'a&arquivados=incluir #%',
      arquivados: true,
    });
    const url = new URL(chamada.url);
    expect(url.pathname).toBe('/clientes');
    expect([...url.searchParams.entries()]).toEqual([
      ['busca', 'a&arquivados=incluir #%'],
      ['arquivados', 'incluir'],
    ]);
    expect(url.hash).toBe('');
  });

  test('listar com arquivados falso não pede arquivado', async () => {
    const chamada = await pedidoFeito('listar', { busca: 'silva', arquivados: false });
    expect(new URL(chamada.url).searchParams.has('arquivados')).toBe(false);
  });

  test('parecidos: nome e telefone vão no CORPO, nunca no endereço (DOC-02 §6)', async () => {
    const chamada = await pedidoFeito('parecidos', CORPO_VALIDO.parecidos);
    expect(chamada.url).toBe(`${apiUrl}/clientes/parecidos`);
    expect(chamada.init.method).toBe('POST');
    expect(JSON.parse(String(chamada.init.body))).toEqual(CORPO_VALIDO.parecidos);
    expect(chamada.url).not.toMatch(/Gustavo|090/);
  });

  test('criar: POST /clientes com os três campos', async () => {
    const chamada = await pedidoFeito('criar', CORPO_VALIDO.criar);
    expect(chamada.url).toBe(`${apiUrl}/clientes`);
    expect(chamada.init.method).toBe('POST');
    expect(JSON.parse(String(chamada.init.body))).toEqual(CORPO_VALIDO.criar);
    expect(new Headers(chamada.init.headers).get('content-type')).toBe('application/json');
  });

  test('abrir: GET /clientes/:id, sem corpo', async () => {
    const chamada = await pedidoFeito('abrir', { id: ID });
    expect(chamada.url).toBe(`${apiUrl}/clientes/${ID}`);
    expect(chamada.init.method).toBe('GET');
    expect(chamada.init.body).toBeUndefined();
  });

  test('editar: PATCH /clientes/:id só com os campos que vieram, sem o identificador no corpo', async () => {
    const chamada = await pedidoFeito('editar', { id: ID, telefone: '080', observacao: null });
    expect(chamada.url).toBe(`${apiUrl}/clientes/${ID}`);
    expect(chamada.init.method).toBe('PATCH');
    expect(JSON.parse(String(chamada.init.body))).toEqual({ telefone: '080', observacao: null });
  });

  test.each(['arquivar', 'desarquivar'] as const)(
    '%s: POST /clientes/:id/%s, sem corpo',
    async (nome) => {
      const chamada = await pedidoFeito(nome, { id: ID });
      expect(chamada.url).toBe(`${apiUrl}/clientes/${ID}/${nome}`);
      expect(chamada.init.method).toBe('POST');
      expect(chamada.init.body).toBeUndefined();
    },
  );

  test('leitura da sessão: GET /autenticacao/sessao, sem ler corpo nenhum', async () => {
    const requisicao = pedido(undefined, {}, 'isto não é JSON e não importa');
    const { chamadas, resposta } = await repassar(LEITURA_DA_SESSAO, requisicao);
    expect(resposta.status).toBe(200);
    expect(chamadas[0]?.url).toBe(`${apiUrl}/autenticacao/sessao`);
    expect(chamadas[0]?.init.method).toBe('GET');
    expect(chamadas[0]?.init.body).toBeUndefined();
    expect(requisicao.bodyUsed).toBe(false);
  });

  test('não existe operação de apagar cliente (RN-02-007)', () => {
    expect(NOMES.filter((nome) => /apag|exclu|remov|delet/i.test(nome))).toEqual([]);
    expect(NOMES).toEqual([
      'listar',
      'parecidos',
      'criar',
      'abrir',
      'editar',
      'arquivar',
      'desarquivar',
    ]);
  });
});

describe.each(TODAS)(
  '%s: conferência de origem e de sessão antes de qualquer trabalho',
  (_nome, operacao, corpo) => {
    const OUTRAS_ORIGENS = [
      'https://sitio-de-terceiro.example',
      'http://localhost:3000',
      'https://localhost:3101',
      'http://localhost:3101.sitio-de-terceiro.example',
      'http://app.localhost:3101',
      'null',
      `${origemPublica}/`,
      'HTTP://LOCALHOST:3101',
      `${origemPublica}, https://sitio-de-terceiro.example`,
      '',
    ];

    test.each(OUTRAS_ORIGENS)(
      'Origin "%s" é recusado com 403, sem ler o corpo e sem chamar a API',
      async (origem) => {
        const requisicao = pedido(corpo, { origin: origem });
        const { resposta, chamadas } = await repassar(operacao, requisicao);
        expect(resposta.status).toBe(403);
        expect(await resposta.text()).toBe('');
        expect(chamadas).toEqual([]);
        expect(requisicao.bodyUsed).toBe(false);
      },
    );

    test('sem Origin é recusado: rota de dado não atende pedido que não diz de onde veio', async () => {
      const requisicao = semCabecalho(pedido(corpo), 'origin');
      const { resposta, chamadas } = await repassar(operacao, requisicao);
      expect(resposta.status).toBe(403);
      expect(chamadas).toEqual([]);
      expect(requisicao.bodyUsed).toBe(false);
    });

    test.each(['cross-site', 'same-site', 'none', ''])(
      'Sec-Fetch-Site "%s" é recusado, ainda que o Origin esteja certo',
      async (sitio) => {
        const { resposta, chamadas } = await repassar(
          operacao,
          pedido(corpo, { 'sec-fetch-site': sitio }),
        );
        expect(resposta.status).toBe(403);
        expect(chamadas).toEqual([]);
      },
    );

    test('com a origem do sistema o pedido segue, e a origem vai junto para a API conferir de novo', async () => {
      const { resposta, chamadas } = await repassar(
        operacao,
        pedido(corpo, { 'sec-fetch-site': 'same-origin' }),
      );
      expect(resposta.status).toBe(200);
      expect(chamadas).toHaveLength(1);
      expect(new Headers(chamadas[0]!.init.headers).get('origin')).toBe(origemPublica);
    });

    test('só o cookie de sessão segue: nem os outros cookies, nem a autorização de quem pediu', async () => {
      const { chamadas } = await repassar(operacao, pedido(corpo));
      const cabecalhos = new Headers(chamadas[0]!.init.headers);
      expect(cabecalhos.get('cookie')).toBe(COOKIE);
      expect(cabecalhos.has('authorization')).toBe(false);
      expect([...cabecalhos.keys()].filter((nome) => nome !== 'content-type').sort()).toEqual([
        'cookie',
        'origin',
      ]);
      expect(chamadas[0]!.init.cache).toBe('no-store');
      expect(chamadas[0]!.init.redirect).toBe('error');
      expect(chamadas[0]!.init.signal).toBeInstanceOf(AbortSignal);
    });

    test.each([
      ['nenhum cookie', undefined],
      ['só outro cookie', 'outro=1'],
      ['cookie de sessão repetido', `${COOKIE}; ${COOKIE}`],
      ['cookie de sessão que não tem forma de token', 'oficina_sessao=a b'],
      ['nome quase igual', `\u00a0oficina_sessao=${TOKEN}`],
    ])('%s: 401 aqui mesmo, sem chamar a API', async (_caso, cookie) => {
      const requisicao =
        cookie === undefined ? semCabecalho(pedido(corpo), 'cookie') : pedido(corpo, { cookie });
      const { resposta, chamadas } = await repassar(operacao, requisicao);
      expect(resposta.status).toBe(401);
      expect(chamadas).toEqual([]);
    });

    test('a resposta leva só a situação, o corpo e a correlação: nenhum cookie e nenhum outro cabeçalho da API', async () => {
      const corpoDaApi = '{"codigo":"SEG_SEM_PERMISSAO","correlacao":"abc"}';
      const { resposta } = await repassar(
        operacao,
        pedido(corpo),
        () =>
          new Response(corpoDaApi, {
            status: 403,
            headers: {
              'set-cookie': `oficina_sessao=${TOKEN}; Path=/; HttpOnly; SameSite=Strict`,
              'x-interno': 'sim',
              'x-correlacao': '0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10',
            },
          }),
      );
      expect(resposta.status).toBe(403);
      expect(await resposta.text()).toBe(corpoDaApi);
      expect(resposta.headers.getSetCookie()).toEqual([]);
      expect(resposta.headers.get('x-interno')).toBeNull();
      expect(resposta.headers.get('x-correlacao')).toBe('0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10');
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(resposta.headers.get('content-type')).toBe('application/json');
    });

    test('correlação que não parece código não atravessa', async () => {
      const { resposta } = await repassar(
        operacao,
        pedido(corpo),
        () => new Response('{}', { status: 500, headers: { 'x-correlacao': '<script>' } }),
      );
      expect(resposta.headers.get('x-correlacao')).toBeNull();
    });

    test('API fora do ar vira 502 sem corpo, e nada vai para o registro', async () => {
      const espioes = (['log', 'info', 'warn', 'error', 'debug'] as const).map((nivel) =>
        vi.spyOn(console, nivel).mockImplementation(() => undefined),
      );
      try {
        const resposta = await repassarDados(pedido(corpo), operacao, {
          apiUrl,
          origemPublica,
          buscar: async () => {
            throw new Error(`connect ECONNREFUSED ${apiUrl} cookie ${COOKIE}`);
          },
        });
        expect(resposta.status).toBe(502);
        expect(await resposta.text()).toBe('');
        for (const espiao of espioes) expect(espiao).not.toHaveBeenCalled();
      } finally {
        for (const espiao of espioes) espiao.mockRestore();
      }
    });
  },
);

describe.each(NOMES.map((nome) => [nome, OPERACOES_DE_CLIENTE[nome], CORPO_VALIDO[nome]] as const))(
  '%s: o corpo é conferido antes de virar pedido à API',
  (_nome, operacao, corpo) => {
    test.each([
      ['formulário', 'application/x-www-form-urlencoded'],
      ['texto', 'text/plain'],
      ['multipart', 'multipart/form-data; boundary=x'],
      ['JSON disfarçado', 'application/jsonx'],
    ])('tipo de conteúdo %s é recusado com 415', async (_caso, tipo) => {
      const { resposta, chamadas } = await repassar(
        operacao,
        pedido(corpo, { 'content-type': tipo }),
      );
      expect(resposta.status).toBe(415);
      expect(chamadas).toEqual([]);
    });

    test.each([
      ['texto que não é JSON', '{nome:'],
      ['lista', '[]'],
      ['nulo', 'null'],
      ['texto solto', '"abc"'],
      ['vazio', ''],
    ])('corpo %s é recusado com 400', async (_caso, cru) => {
      const { resposta, chamadas } = await repassar(operacao, pedido(undefined, {}, cru));
      expect(resposta.status).toBe(400);
      expect(chamadas).toEqual([]);
    });

    test('campo que a operação não conhece é recusado, e não ignorado', async () => {
      for (const extra of [{ arquivado: true }, { empresaId: ID }, { __proto__: null, x: 1 }]) {
        const { resposta, chamadas } = await repassar(
          operacao,
          pedido({ ...(corpo as object), ...extra }),
        );
        expect(resposta.status, JSON.stringify(extra)).toBe(400);
        expect(chamadas).toEqual([]);
      }
    });

    test('corpo acima do teto é recusado com 413 sem chegar à API', async () => {
      const { resposta, chamadas } = await repassar(
        operacao,
        pedido(undefined, {}, JSON.stringify({ observacao: 'あ'.repeat(20_000) })),
      );
      expect(resposta.status).toBe(413);
      expect(chamadas).toEqual([]);
    });
  },
);

describe('o identificador vira trecho de endereço: só UUID passa', () => {
  const COM_ID = ['abrir', 'editar', 'arquivar', 'desarquivar'] as const;
  const RUINS = [
    '',
    '../autenticacao/entrar',
    `${ID}/arquivar`,
    `${ID}?arquivados=incluir`,
    `${ID}#`,
    ` ${ID}`,
    `${ID}\n`,
    '0c000000000040008000000000000c',
    'parecidos',
    null,
    123,
    [ID],
    { id: ID },
  ];
  test.each(COM_ID.flatMap((nome) => RUINS.map((id) => [nome, id] as const)))(
    '%s com identificador %j é recusado com 400, sem chamar a API',
    async (nome, id) => {
      const { resposta, chamadas } = await repassar(OPERACOES_DE_CLIENTE[nome], pedido({ id }));
      expect(resposta.status).toBe(400);
      expect(chamadas).toEqual([]);
    },
  );

  test.each(COM_ID)('%s sem identificador é recusado', async (nome) => {
    const { resposta } = await repassar(OPERACOES_DE_CLIENTE[nome], pedido({}));
    expect(resposta.status).toBe(400);
  });
});

describe('forma dos campos', () => {
  test.each([
    ['criar', { nome: 1 }],
    ['criar', { nome: 'a', telefone: 2 }],
    // ADR-0022: a leitura em kana saiu do cadastro. Campo que não existe é recusado aqui.
    ['criar', { nome: 'a', leitura: 'ア' }],
    ['editar', { id: ID, leitura: null }],
    ['parecidos', { nome: 'a', leitura: 'ア' }],
    ['criar', { nome: 'a', observacao: {} }],
    ['criar', { nome: null }],
    ['editar', { id: ID, nome: null }],
    ['editar', { id: ID, telefone: [] }],
    ['parecidos', { nome: true }],
    ['listar', { busca: 1 }],
    ['listar', { busca: null }],
    ['listar', { arquivados: 'incluir' }],
    ['listar', { arquivados: 1 }],
    ['listar', { busca: 'a'.repeat(201) }],
  ] as const)('%s com %j é recusado com 400', async (nome, corpo) => {
    const { resposta, chamadas } = await repassar(OPERACOES_DE_CLIENTE[nome], pedido(corpo));
    expect(resposta.status).toBe(400);
    expect(chamadas).toEqual([]);
  });

  test('busca no teto de 200 caracteres passa', async () => {
    const { resposta } = await repassar(
      OPERACOES_DE_CLIENTE.listar,
      pedido({ busca: 'あ'.repeat(200) }),
    );
    expect(resposta.status).toBe(200);
  });
});

describe('operações de veículo (DOC-03)', () => {
  const caminho = async (corpo: unknown) => {
    const { chamadas } = await repassar(OPERACOES_DE_VEICULO.listar, pedido(corpo));
    return chamadas[0]?.url.replace(apiUrl, '');
  };

  test('a lista monta só os parâmetros que a API aceita', async () => {
    expect(await caminho({ busca: '', clienteArquivado: false })).toBe('/veiculos');
    expect(await caminho({ busca: 'a b', cliente: ID, clienteArquivado: true })).toBe(
      `/veiculos?busca=a+b&cliente=${ID}&cliente_arquivado=incluir`,
    );
  });

  test('arquivados vira o parâmetro da API só quando é `true` (ADR-0028)', async () => {
    expect(await caminho({ arquivados: true })).toBe('/veiculos?arquivados=incluir');
    expect(await caminho({ arquivados: false })).toBe('/veiculos');
  });

  test.each([
    ['arquivados que não é sim ou não', { arquivados: 'incluir' }],
    ['cliente que não é identificador', { cliente: '../x' }],
    ['busca longa', { busca: 'a'.repeat(201) }],
  ])('a lista recusa %s', async (_caso, corpo) => {
    const { resposta, chamadas } = await repassar(OPERACOES_DE_VEICULO.listar, pedido(corpo));
    expect(resposta.status).toBe(400);
    expect(chamadas).toEqual([]);
  });

  test.each([
    { quilometragem: '82000' },
    { quilometragem: 82000.5 },
    { ano: '2018' },
    { placa: null },
    { clienteId: null },
    { arquivado: true },
    { id: '../x' },
  ])('editar recusa %j', async (parte) => {
    const { resposta, chamadas } = await repassar(
      OPERACOES_DE_VEICULO.editar,
      pedido({ id: ID, ...parte }),
    );
    expect(resposta.status).toBe(400);
    expect(chamadas).toEqual([]);
  });

  test('editar repassa o nulo pedido e não inventa campo ausente', async () => {
    const { chamadas } = await repassar(
      OPERACOES_DE_VEICULO.editar,
      pedido({ id: ID, quilometragem: null }),
    );
    expect(chamadas[0]!.url).toBe(`${apiUrl}/veiculos/${ID}`);
    expect(chamadas[0]!.init.body).toBe('{"quilometragem":null}');
  });
});
