/**
 * Toda rota deste servidor, uma a uma, pelo arquivo que o Next serve.
 *
 * ADR-0021: a conferência de origem é por rota, não por construção. Rota que leve o cookie à API
 * sem conferir e sem repassar a origem deixa a conferência da API cega para aquele caminho — e
 * nada quebra, nada avisa. Por isso este teste NEGA POR OMISSÃO: ele acha as rotas no disco, e
 * rota que não esteja na tabela abaixo, com o seu pedido de prova, reprova a bateria.
 */
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const RAIZ = new URL('.', import.meta.url).pathname;
const API = 'http://api.interna:3100';
const ORIGEM = 'https://balcao.oficina.example';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJlbXAiOiJ4In0.c2lnLV8';
const COOKIE = `oficina_sessao=${TOKEN}`;
const COOKIE_DA_API = `${COOKIE}; Max-Age=900; Path=/; HttpOnly; SameSite=Strict; Secure`;
const ID = '0c000000-0000-4000-8000-00000000000c';
/** Uma marca de sessão (ADR-0026): 43 letras de base64url. */
const MARCA = 'M'.repeat(43);

function rotasNoDisco(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return rotasNoDisco(caminho);
    return /^route\.tsx?$/.test(item.name) ? [caminho] : [];
  });
}

/** `/api/clientes/listar`, como o navegador chama. */
const trilhaDe = (arquivo: string): string =>
  `/api/${relative(RAIZ, arquivo).split(sep).slice(0, -1).join('/')}`;

interface Prova {
  /** Corpo que a rota aceita. Sem ele, a rota não lê corpo. */
  readonly corpo?: unknown;
  /** O que a API tem de receber quando o pedido é legítimo. */
  readonly naApi: { readonly metodo: string; readonly caminho: string };
  /** A entrada é a única rota sem sessão: não leva cookie, e é ela que o recebe. */
  readonly levaCookie: boolean;
  /** O que a API responde ao pedido legítimo, e a situação que a rota devolve. Padrão: 200. */
  readonly aceito?: { readonly status: number; readonly cookie: string };
}

const PROVAS: Readonly<Record<string, Prova>> = {
  '/api/autenticacao/entrar': {
    corpo: { email: 'dono@oficina.example', senha: 'senha-de-ensaio' },
    naApi: { metodo: 'POST', caminho: '/autenticacao/entrar' },
    levaCookie: false,
  },
  '/api/autenticacao/renovar': {
    naApi: { metodo: 'POST', caminho: '/autenticacao/renovar' },
    levaCookie: true,
  },
  '/api/autenticacao/sair': {
    naApi: { metodo: 'POST', caminho: '/autenticacao/sair' },
    levaCookie: true,
    aceito: {
      status: 204,
      cookie: 'oficina_sessao=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict; Secure',
    },
  },
  '/api/autenticacao/sessao': {
    naApi: { metodo: 'GET', caminho: '/autenticacao/sessao' },
    levaCookie: true,
  },
  '/api/clientes/listar': {
    corpo: { busca: 'silva' },
    naApi: { metodo: 'GET', caminho: '/clientes?busca=silva' },
    levaCookie: true,
  },
  '/api/clientes/parecidos': {
    corpo: { nome: 'Gustavo Silva' },
    naApi: { metodo: 'POST', caminho: '/clientes/parecidos' },
    levaCookie: true,
  },
  '/api/clientes/criar': {
    corpo: { nome: 'Gustavo Silva' },
    naApi: { metodo: 'POST', caminho: '/clientes' },
    levaCookie: true,
  },
  '/api/clientes/abrir': {
    corpo: { id: ID },
    naApi: { metodo: 'GET', caminho: `/clientes/${ID}` },
    levaCookie: true,
  },
  '/api/clientes/editar': {
    corpo: { id: ID, nome: 'Gustavo Silva' },
    naApi: { metodo: 'PATCH', caminho: `/clientes/${ID}` },
    levaCookie: true,
  },
  '/api/clientes/arquivar': {
    corpo: { id: ID },
    naApi: { metodo: 'POST', caminho: `/clientes/${ID}/arquivar` },
    levaCookie: true,
  },
  '/api/clientes/desarquivar': {
    corpo: { id: ID },
    naApi: { metodo: 'POST', caminho: `/clientes/${ID}/desarquivar` },
    levaCookie: true,
  },
  '/api/veiculos/listar': {
    corpo: { busca: 'corolla' },
    naApi: { metodo: 'GET', caminho: '/veiculos?busca=corolla' },
    levaCookie: true,
  },
  '/api/veiculos/criar': {
    corpo: { placa: '品川 300 あ 12-34', clienteId: ID, modelo: 'Corolla' },
    naApi: { metodo: 'POST', caminho: '/veiculos' },
    levaCookie: true,
  },
  '/api/veiculos/abrir': {
    corpo: { id: ID },
    naApi: { metodo: 'GET', caminho: `/veiculos/${ID}` },
    levaCookie: true,
  },
  '/api/veiculos/editar': {
    corpo: { id: ID, quilometragem: 82000 },
    naApi: { metodo: 'PATCH', caminho: `/veiculos/${ID}` },
    levaCookie: true,
  },
  '/api/veiculos/arquivar': {
    corpo: { id: ID },
    naApi: { metodo: 'POST', caminho: `/veiculos/${ID}/arquivar` },
    levaCookie: true,
  },
  '/api/veiculos/desarquivar': {
    corpo: { id: ID },
    naApi: { metodo: 'POST', caminho: `/veiculos/${ID}/desarquivar` },
    levaCookie: true,
  },
};

const METODOS_HTTP = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;
type Atendente = (requisicao: Request) => Promise<Response>;

const arquivos = rotasNoDisco(RAIZ);
const rotas = arquivos.map((arquivo) => [trilhaDe(arquivo), arquivo] as const);

describe('as rotas que o servidor do frontend atende', () => {
  test('são exatamente as que têm prova: rota nova sem prova reprova', () => {
    expect(rotas.map(([trilha]) => trilha).sort()).toEqual(Object.keys(PROVAS).sort());
  });

  test('nenhuma tem segmento dinâmico: o identificador nunca vai no endereço que o navegador vê', () => {
    expect(rotas.map(([trilha]) => trilha).filter((trilha) => /[[\]]/.test(trilha))).toEqual([]);
  });

  test('nenhuma remove cliente nem veículo: não há rota de apagar (RN-02-007, RN-03-010)', () => {
    expect(
      rotas.map(([trilha]) => trilha).filter((trilha) => /apag|exclu|remov|delet/i.test(trilha)),
    ).toEqual([]);
  });
});

describe.each(rotas)('%s', (trilha, arquivo) => {
  const prova = PROVAS[trilha];
  let chamadas: Array<{ url: string; init: RequestInit }>;
  let atender: Atendente;
  let exportados: string[];

  beforeEach(async () => {
    vi.stubEnv('OFICINA_API_URL', API);
    vi.stubEnv('OFICINA_ORIGEM_PUBLICA', ORIGEM);
    chamadas = [];
    vi.stubGlobal('fetch', async (url: unknown, init?: RequestInit) => {
      chamadas.push({ url: String(url), init: init ?? {} });
      const aceito = PROVAS[trilha]?.aceito;
      if (aceito !== undefined) {
        return new Response(null, {
          status: aceito.status,
          headers: { 'set-cookie': aceito.cookie },
        });
      }
      return new Response('{"expiraEmSegundos":900,"idioma":"pt-BR"}', {
        status: 200,
        headers: { 'set-cookie': COOKIE_DA_API },
      });
    });
    const modulo = (await import(arquivo)) as Record<string, unknown>;
    exportados = METODOS_HTTP.filter((metodo) => typeof modulo[metodo] === 'function');
    atender = modulo.POST as Atendente;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function pedido(cabecalhos: Record<string, string>): Request {
    const todos: Record<string, string> = { ...cabecalhos };
    if (prova?.corpo !== undefined) todos['content-type'] = 'application/json';
    return new Request(`${ORIGEM}${trilha}`, {
      method: 'POST',
      headers: todos,
      body: prova?.corpo === undefined ? undefined : JSON.stringify(prova.corpo),
    });
  }

  test('só atende POST: o navegador manda Origin em todo POST, e em GET da própria página não', () => {
    expect(exportados).toEqual(['POST']);
  });

  test.each([
    ['outro sítio', 'https://sitio-de-terceiro.example'],
    ['subdomínio', 'https://app.balcao.oficina.example'],
    ['outro esquema', 'http://balcao.oficina.example'],
    ['sufixo', 'https://balcao.oficina.example.sitio-de-terceiro.example'],
    ['origem opaca', 'null'],
  ])(
    'pedido forjado de %s, com o cookie da vítima, é recusado sem chegar à API',
    async (_caso, origem) => {
      const resposta = await atender(pedido({ origin: origem, cookie: COOKIE }));
      expect(resposta.status).toBe(403);
      expect(chamadas).toEqual([]);
      expect(resposta.headers.getSetCookie()).toEqual([]);
    },
  );

  test('Sec-Fetch-Site de outro sítio é recusado, mesmo com o Origin certo', async () => {
    const resposta = await atender(
      pedido({ origin: ORIGEM, cookie: COOKIE, 'sec-fetch-site': 'cross-site' }),
    );
    expect(resposta.status).toBe(403);
    expect(chamadas).toEqual([]);
  });

  test('pedido da própria página chega à API certa, e a ORIGEM VAI JUNTO para ela conferir de novo', async () => {
    const resposta = await atender(
      pedido({ origin: ORIGEM, cookie: COOKIE, 'sec-fetch-site': 'same-origin' }),
    );
    expect(resposta.status).toBe(prova!.aceito?.status ?? 200);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe(`${API}${prova!.naApi.caminho}`);
    expect(chamadas[0]!.init.method).toBe(prova!.naApi.metodo);
    const cabecalhos = new Headers(chamadas[0]!.init.headers);
    expect(cabecalhos.get('origin')).toBe(ORIGEM);
    expect(cabecalhos.get('cookie')).toBe(prova!.levaCookie ? COOKIE : null);
  });

  /**
   * ADR-0026: a API recusa o pedido que grava sem a marca da sessão. Rota daqui que não a
   * repassasse faria toda gravação por ela ser recusada. A prova é por rota, como a da origem —
   * inclusive nas que só leem, para a rota que amanhã passar a gravar já nascer repassando.
   */
  test('a MARCA DA SESSÃO que a página mandou vai junto para a API, tal qual — e só na rota que leva o cookie', async () => {
    await atender(pedido({ origin: ORIGEM, cookie: COOKIE, 'x-oficina-sessao': MARCA }));
    expect(chamadas).toHaveLength(1);
    const cabecalhos = new Headers(chamadas[0]!.init.headers);
    // A entrada não tem sessão: não leva cookie nem marca de quem pediu.
    expect(cabecalhos.get('x-oficina-sessao')).toBe(prova!.levaCookie ? MARCA : null);
  });

  test('sem marca no pedido, nenhuma é inventada: quem decide é a API, que nega por omissão', async () => {
    await atender(pedido({ origin: ORIGEM, cookie: COOKIE }));
    expect(chamadas).toHaveLength(1);
    expect(new Headers(chamadas[0]!.init.headers).has('x-oficina-sessao')).toBe(false);
  });

  test.each([
    ['vazia', ''],
    ['curta', 'M'.repeat(42)],
    ['longa', 'M'.repeat(44)],
    ['com letra de fora', `${'M'.repeat(42)}=`],
    ['duas, juntas por vírgula', `${'M'.repeat(43)}, ${'M'.repeat(43)}`],
    ['com quebra de cabeçalho escapada', `${'M'.repeat(30)}%0d%0aCookie:x`],
  ])(
    'marca %s não segue para a API: só o que tem forma de marca atravessa',
    async (_caso, valor) => {
      await atender(pedido({ origin: ORIGEM, cookie: COOKIE, 'x-oficina-sessao': valor }));
      expect(chamadas).toHaveLength(1);
      expect(new Headers(chamadas[0]!.init.headers).has('x-oficina-sessao')).toBe(false);
    },
  );

  test('a marca não substitui o cookie: com marca e sem cookie, a rota não chama a API', async () => {
    if (!prova!.levaCookie) return;
    const resposta = await atender(pedido({ origin: ORIGEM, 'x-oficina-sessao': MARCA }));
    expect(resposta.status).toBe(401);
    expect(chamadas).toEqual([]);
  });

  test('rota que leva o cookie não atende quem não tem um: 401 sem chamar a API', async () => {
    if (!prova!.levaCookie) {
      // A entrada: é dela que o cookie sai. O que ela não pode é levar adiante o de quem pediu.
      await atender(pedido({ origin: ORIGEM, cookie: COOKIE }));
      expect(new Headers(chamadas[0]!.init.headers).has('cookie')).toBe(false);
      return;
    }
    const resposta = await atender(pedido({ origin: ORIGEM }));
    expect(resposta.status).toBe(401);
    expect(chamadas).toEqual([]);
  });
});
