import { describe, expect, test } from 'vitest';
import {
  abrirCliente,
  arquivarCliente,
  CAMINHOS_DE_CLIENTE,
  clientesParecidos,
  criarCliente,
  desarquivarCliente,
  editarCliente,
  listarClientes,
  type Cliente,
  type DependenciasDeCliente,
  type FichaDoCliente,
} from './clientes';

const ID = '0c000000-0000-4000-8000-00000000000c';
/** A marca da sessão em que a aba abriu (ADR-0026). */
const MARCA = 'M'.repeat(43);
const CORRELACAO = '0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10';

const cliente: Cliente = {
  id: ID,
  nome: '山田太郎',
  telefone: '090-1234-5678',
  veiculos: 2,
  arquivado: false,
};
const ficha: FichaDoCliente = { ...cliente, observacao: 'Prefere ligação à tarde' };

function json(status: number, corpo: unknown, cabecalhos: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json', ...cabecalhos },
  });
}

interface Chamada {
  readonly url: unknown;
  readonly init: RequestInit | undefined;
}

function espiar(resposta: () => Response | Promise<Response>) {
  const chamadas: Chamada[] = [];
  const buscar: typeof fetch = async (url, init) => {
    chamadas.push({ url, init });
    return resposta();
  };
  return { chamadas, dependencias: { buscar, marca: MARCA } };
}

const com = (resposta: () => Response | Promise<Response>) => espiar(resposta).dependencias;

describe('como a página pede', () => {
  test.each([
    ['listar', () => listarClientes, { busca: 'やまだ', arquivados: true }],
    ['parecidos', () => clientesParecidos, { nome: 'a', telefone: '' }],
    ['criar', () => criarCliente, { nome: 'a', telefone: '', observacao: '' }],
  ] as const)(
    '%s: POST à própria origem, em JSON, com credencial, sem cache e com tudo no corpo',
    async (nome, funcao, entrada) => {
      const { chamadas, dependencias } = espiar(() => json(401, {}));
      await (funcao() as (e: unknown, d: unknown) => Promise<unknown>)(entrada, dependencias);
      expect(chamadas).toHaveLength(1);
      expect(chamadas[0]!.url).toBe(CAMINHOS_DE_CLIENTE[nome]);
      expect(CAMINHOS_DE_CLIENTE[nome]).toBe(`/api/clientes/${nome}`);
      const init = chamadas[0]!.init!;
      expect(init.method).toBe('POST');
      expect(init.credentials).toBe('same-origin');
      expect(init.cache).toBe('no-store');
      expect(new Headers(init.headers).get('content-type')).toBe('application/json');
      expect(JSON.parse(String(init.body))).toEqual(entrada);
    },
  );

  test.each([
    ['abrir', abrirCliente],
    ['arquivar', arquivarCliente],
    ['desarquivar', desarquivarCliente],
  ] as const)(
    '%s: o identificador vai no corpo, nunca no endereço (RG-010)',
    async (nome, funcao) => {
      const { chamadas, dependencias } = espiar(() => json(401, {}));
      await funcao(ID, dependencias);
      expect(chamadas[0]!.url).toBe(`/api/clientes/${nome}`);
      expect(JSON.parse(String(chamadas[0]!.init!.body))).toEqual({ id: ID });
    },
  );

  test('editar manda o identificador e os três campos no corpo', async () => {
    const { chamadas, dependencias } = espiar(() => json(401, {}));
    const dados = { nome: 'a', telefone: '090', observacao: '' };
    await editarCliente(ID, dados, dependencias);
    expect(chamadas[0]!.url).toBe('/api/clientes/editar');
    expect(JSON.parse(String(chamadas[0]!.init!.body))).toEqual({ id: ID, ...dados });
  });

  test('nenhum pedido leva dado no endereço: nome e telefone ficam em registro de proxy', async () => {
    const { chamadas, dependencias } = espiar(() => json(401, {}));
    await listarClientes({ busca: '09012345678', arquivados: false }, dependencias);
    await clientesParecidos({ nome: 'Gustavo', telefone: '090' }, dependencias);
    for (const chamada of chamadas) {
      expect(String(chamada.url)).not.toMatch(/[?#]|090|Gustavo/);
    }
  });

  test('não existe função nem caminho de apagar (RN-02-007)', async () => {
    const modulo = await import('./clientes');
    expect(Object.keys(modulo).filter((nome) => /apag|exclu|remov|delet/i.test(nome))).toEqual([]);
    expect(Object.keys(CAMINHOS_DE_CLIENTE).sort()).toEqual(
      ['abrir', 'arquivar', 'criar', 'desarquivar', 'editar', 'listar', 'parecidos'].sort(),
    );
  });
});

describe('o que a página entende da resposta', () => {
  test('lista aceita: os clientes e a notícia de corte', async () => {
    const resultado = await listarClientes(
      { busca: '', arquivados: false },
      com(() => json(200, { clientes: [cliente], cortada: true })),
    );
    expect(resultado).toStrictEqual({ situacao: 'OK', clientes: [cliente], cortada: true });
  });

  test('nenhum pedido manda leitura: o campo saiu do cadastro e a API o recusa (ADR-0022)', async () => {
    const { chamadas, dependencias } = espiar(() => json(401, {}));
    const comSobra = { nome: 'a', telefone: '', observacao: '', leitura: 'ア' };
    await criarCliente(comSobra, dependencias);
    await editarCliente(ID, comSobra, dependencias);
    await clientesParecidos(comSobra, dependencias);
    expect(chamadas).toHaveLength(3);
    for (const chamada of chamadas) {
      expect(JSON.parse(String(chamada.init!.body))).not.toHaveProperty('leitura');
    }
  });

  test('campo a mais na resposta não chega à tela', async () => {
    const resultado = await listarClientes(
      { busca: '', arquivados: false },
      com(() =>
        json(200, {
          clientes: [{ ...cliente, empresaId: 'x', nomeNormalizado: 'y', leitura: 'ア' }],
          cortada: false,
          total: 9,
        }),
      ),
    );
    expect(resultado).toStrictEqual({ situacao: 'OK', clientes: [cliente], cortada: false });
  });

  test.each([
    ['sem a notícia de corte', { clientes: [] }],
    ['corte que não é verdadeiro nem falso', { clientes: [], cortada: 'sim' }],
    ['clientes que não é lista', { clientes: {}, cortada: false }],
    ['cliente sem nome', { clientes: [{ ...cliente, nome: undefined }], cortada: false }],
    ['identificador que não é UUID', { clientes: [{ ...cliente, id: '1' }], cortada: false }],
    ['veículos quebrado', { clientes: [{ ...cliente, veiculos: 1.5 }], cortada: false }],
    ['veículos negativo', { clientes: [{ ...cliente, veiculos: -1 }], cortada: false }],
    ['arquivado ausente', { clientes: [{ ...cliente, arquivado: undefined }], cortada: false }],
    ['telefone numérico', { clientes: [{ ...cliente, telefone: 9 }], cortada: false }],
    ['nulo', null],
  ])(
    'resposta 200 malformada (%s) é indisponibilidade, nunca lista pela metade',
    async (_caso, corpo) => {
      const resultado = await listarClientes(
        { busca: '', arquivados: false },
        com(() => json(200, corpo, { 'x-correlacao': CORRELACAO })),
      );
      expect(resultado).toStrictEqual({ situacao: 'INDISPONIVEL', correlacao: CORRELACAO });
    },
  );

  test('lista sem "arquivado" não vira lista de ativos por omissão (RG-011)', async () => {
    const { arquivado: _fora, ...semMarca } = cliente;
    const resultado = await listarClientes(
      { busca: '', arquivados: true },
      com(() => json(200, { clientes: [semMarca], cortada: false })),
    );
    expect(resultado.situacao).toBe('INDISPONIVEL');
  });

  test.each([
    [
      'criar',
      (d: DependenciasDeCliente) => criarCliente({ nome: 'a', telefone: '', observacao: '' }, d),
      201,
    ],
    ['abrir', (d: DependenciasDeCliente) => abrirCliente(ID, d), 200],
    [
      'editar',
      (d: DependenciasDeCliente) =>
        editarCliente(ID, { nome: 'a', telefone: '', observacao: '' }, d),
      200,
    ],
    ['arquivar', (d: DependenciasDeCliente) => arquivarCliente(ID, d), 200],
    ['desarquivar', (d: DependenciasDeCliente) => desarquivarCliente(ID, d), 200],
  ] as const)('%s aceito devolve a ficha', async (_nome, chamar, status) => {
    expect(await chamar(com(() => json(status, ficha)))).toStrictEqual({ situacao: 'OK', ficha });
    // Ficha sem observação não é ficha.
    expect((await chamar(com(() => json(status, cliente)))).situacao).toBe('INDISPONIVEL');
  });

  test('401 é sessão encerrada, e só ele', async () => {
    const pedir = (status: number) =>
      listarClientes(
        { busca: '', arquivados: false },
        com(() => json(status, { codigo: 'SEG_NAO_AUTENTICADO' })),
      );
    expect(await pedir(401)).toStrictEqual({ situacao: 'SESSAO_ENCERRADA' });
    for (const status of [400, 403, 404, 500, 502]) {
      expect((await pedir(status)).situacao, String(status)).not.toBe('SESSAO_ENCERRADA');
    }
  });

  test('recusa com código: o código e o campo, e nada mais do corpo', async () => {
    const resultado = await criarCliente(
      { nome: '', telefone: '', observacao: '' },
      com(() =>
        json(422, { codigo: 'CLI_NOME_OBRIGATORIO', campo: 'nome', correlacao: CORRELACAO, x: 1 }),
      ),
    );
    expect(resultado).toStrictEqual({
      situacao: 'RECUSADO',
      codigo: 'CLI_NOME_OBRIGATORIO',
      campo: 'nome',
    });
  });

  test('campo que não é do cadastro não vira campo culpado', async () => {
    const resultado = await criarCliente(
      { nome: '', telefone: '', observacao: '' },
      com(() => json(422, { codigo: 'CLI_NOME_OBRIGATORIO', campo: '<b>senha</b>' })),
    );
    expect(resultado).toStrictEqual({ situacao: 'RECUSADO', codigo: 'CLI_NOME_OBRIGATORIO' });
  });

  test.each([400, 403, 404, 409, 413, 415, 422, 429])(
    'situação %i com código é recusa; sem código que pareça código, indisponibilidade',
    async (status) => {
      const pedir = (corpo: unknown) =>
        abrirCliente(
          ID,
          com(() => json(status, corpo, { 'x-correlacao': CORRELACAO })),
        );
      expect(await pedir({ codigo: 'API_DADO_INVALIDO' })).toStrictEqual({
        situacao: 'RECUSADO',
        codigo: 'API_DADO_INVALIDO',
      });
      for (const corpo of [{}, { codigo: 'texto livre <script>' }, { codigo: 1 }, null]) {
        expect(await pedir(corpo)).toStrictEqual({
          situacao: 'INDISPONIVEL',
          correlacao: CORRELACAO,
        });
      }
    },
  );

  test('recusa sem corpo nenhum (a do próprio servidor do frontend) é indisponibilidade', async () => {
    const resultado = await abrirCliente(
      ID,
      com(() => new Response(null, { status: 403 })),
    );
    expect(resultado).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test.each([500, 502, 503])(
    'situação %i é indisponibilidade, com o código para o suporte se vier',
    async (status) => {
      expect(
        await abrirCliente(
          ID,
          com(() => json(status, { codigo: 'API_ERRO_INTERNO' }, { 'x-correlacao': CORRELACAO })),
        ),
      ).toStrictEqual({ situacao: 'INDISPONIVEL', correlacao: CORRELACAO });
      expect(
        await abrirCliente(
          ID,
          com(() => json(status, {})),
        ),
      ).toStrictEqual({
        situacao: 'INDISPONIVEL',
      });
    },
  );

  test('sem rede é indisponibilidade, sem código e sem motivo', async () => {
    const resultado = await abrirCliente(ID, {
      buscar: async () => {
        throw new TypeError('Failed to fetch');
      },
      marca: MARCA,
    });
    expect(resultado).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });
});

describe('a marca da sessão vai em todo pedido (ADR-0026)', () => {
  const TODAS = [
    ['listar', (d: DependenciasDeCliente) => listarClientes({ busca: '', arquivados: false }, d)],
    ['parecidos', (d: DependenciasDeCliente) => clientesParecidos({ nome: 'a', telefone: '' }, d)],
    [
      'criar',
      (d: DependenciasDeCliente) => criarCliente({ nome: 'a', telefone: '', observacao: '' }, d),
    ],
    ['abrir', (d: DependenciasDeCliente) => abrirCliente(ID, d)],
    [
      'editar',
      (d: DependenciasDeCliente) =>
        editarCliente(ID, { nome: 'a', telefone: '', observacao: '' }, d),
    ],
    ['arquivar', (d: DependenciasDeCliente) => arquivarCliente(ID, d)],
    ['desarquivar', (d: DependenciasDeCliente) => desarquivarCliente(ID, d)],
  ] as const;

  test('a tabela cobre todas as operações da página', () => {
    expect(TODAS.map(([nome]) => nome).sort()).toEqual(Object.keys(CAMINHOS_DE_CLIENTE).sort());
  });

  test.each(TODAS)('%s leva a marca da aba no cabeçalho, tal qual', async (_nome, chamar) => {
    const { chamadas, dependencias } = espiar(() => json(401, {}));
    await chamar(dependencias);
    expect(chamadas).toHaveLength(1);
    expect(new Headers(chamadas[0]!.init?.headers).get('x-oficina-sessao')).toBe(MARCA);
  });

  test.each(TODAS)(
    '%s sem marca com forma de marca não chega à rede: é defeito, não pedido',
    async (_nome, chamar) => {
      for (const marca of ['', 'undefined', 'M'.repeat(42), `${MARCA} `]) {
        const { chamadas, dependencias } = espiar(() => json(200, ficha));
        await expect(chamar({ ...dependencias, marca })).rejects.toThrow();
        expect(chamadas).toEqual([]);
      }
    },
  );

  test('a recusa da marca é 401 com código: para a tela é sessão encerrada, como todo 401', async () => {
    const resultado = await criarCliente(
      { nome: 'a', telefone: '', observacao: '' },
      com(() => json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE', correlacao: CORRELACAO })),
    );
    expect(resultado).toStrictEqual({ situacao: 'SESSAO_ENCERRADA' });
  });
});
