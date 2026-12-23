/** O cadastro de veículo pelo controle do balcão, com a rede na mão do teste. */
import { describe, expect, test } from 'vitest';
import { criarControleDoPainel } from '../clientes/controle-do-painel';
import { temRascunho, type Tela } from '../clientes/estado-do-painel';
import { corolla, fichaDoCorolla, ID_DA_DONA } from './apoio-de-teste';

const SESSAO = '/api/autenticacao/sessao';
const RENOVAR = '/api/autenticacao/renovar';
const CLIENTES = '/api/clientes/listar';
const ABRIR_CLIENTE = '/api/clientes/abrir';
const LISTAR = '/api/veiculos/listar';
const ABRIR = '/api/veiculos/abrir';
const CRIAR = '/api/veiculos/criar';
const EDITAR = '/api/veiculos/editar';
const ARQUIVAR = '/api/veiculos/arquivar';

const MARCA = 'A'.repeat(43);
const T0 = Date.parse('2027-04-01T08:00:00+09:00');

const json = (status: number, corpo: unknown): Response =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
const lista = (veiculos: unknown[] = [corolla]) => json(200, { veiculos, cortada: false });
const yamada = { id: ID_DA_DONA, nome: '山田太郎', telefone: null, veiculos: 1, arquivado: false };
const antigo = {
  id: '0c000000-0000-4000-8000-0000000000ff',
  nome: 'Cliente Arquivado',
  telefone: null,
  veiculos: 1,
  arquivado: true,
};

interface NoAr {
  readonly url: string;
  readonly corpo: Record<string, unknown>;
  readonly marca: string | null;
  respondido: boolean;
  responder(resposta: Response): Promise<void>;
}

const assentar = async (): Promise<void> => {
  for (let volta = 0; volta < 20; volta += 1) await Promise.resolve();
  await new Promise<void>((pronto) => setTimeout(pronto, 0));
  for (let volta = 0; volta < 20; volta += 1) await Promise.resolve();
};

async function aberta(tela: Tela = 'VEICULOS', papel: 'dono' | 'mecanico' = 'dono') {
  const pedidos: NoAr[] = [];
  const controle = criarControleDoPainel({
    tela,
    agora: () => T0,
    irPara: () => undefined,
    buscar: (url, init) =>
      new Promise<Response>((resolver) => {
        const pedido: NoAr = {
          url: String(url),
          corpo: typeof init?.body === 'string' ? (JSON.parse(init.body) as never) : {},
          marca: new Headers(init?.headers).get('x-oficina-sessao'),
          respondido: false,
          async responder(resposta) {
            pedido.respondido = true;
            resolver(resposta);
            await assentar();
          },
        };
        pedidos.push(pedido);
      }),
  });
  const noAr = (url: string): NoAr => {
    const achado = pedidos.find((p) => p.url === url && !p.respondido);
    if (achado === undefined) {
      throw new Error(`nada no ar para ${url}: ${pendentes().join(', ')}`);
    }
    return achado;
  };
  const pendentes = () => pedidos.filter((p) => !p.respondido).map((p) => p.url);
  controle.iniciar();
  await assentar();
  await noAr(SESSAO).responder(
    json(200, { idioma: 'pt-BR', papel, terminaEmSegundos: 43_200, marca: MARCA }),
  );
  await noAr(RENOVAR).responder(json(200, { expiraEmSegundos: 900 }));
  return {
    controle,
    pedidos,
    noAr,
    pendentes,
    estado: () => controle.ler().estado,
    v: () => controle.ler().estado.veiculos,
  };
}

async function naFicha(papel: 'dono' | 'mecanico' = 'dono') {
  const e = await aberta('VEICULOS', papel);
  await e.noAr(LISTAR).responder(lista());
  e.controle.veiculos.abrir(corolla);
  await e.noAr(ABRIR).responder(json(200, fichaDoCorolla));
  return e;
}

async function naEdicao() {
  const e = await naFicha();
  e.controle.veiculos.editar();
  return e;
}

describe('a página de veículos', () => {
  test('pede a lista de veículos, com a marca, e NÃO a de clientes', async () => {
    const e = await aberta();
    expect(e.pendentes()).toEqual([LISTAR]);
    expect(e.noAr(LISTAR).marca).toBe(MARCA);
    await e.noAr(LISTAR).responder(lista());
    expect(e.v().lista?.veiculos).toEqual([corolla]);
  });

  test('a lista que falha pode ser pedida de novo, e não entra em laço', async () => {
    const e = await aberta();
    await e.noAr(LISTAR).responder(json(502, {}));
    expect(e.estado().falha).not.toBeNull();
    expect(e.pendentes()).toEqual([]);
    e.controle.veiculos.tentarListaDeNovo();
    await e.noAr(LISTAR).responder(lista());
    expect(e.v().lista).not.toBeNull();
  });

  test('só o dono liga a busca por nome de cliente arquivado (RN-02-013)', async () => {
    const dono = await aberta();
    dono.controle.veiculos.mudarClienteArquivado(true);
    expect(dono.pedidos.at(-1)?.corpo.clienteArquivado).toBe(true);
    const mecanico = await aberta('VEICULOS', 'mecanico');
    mecanico.controle.veiculos.mudarClienteArquivado(true);
    expect(mecanico.pedidos.at(-1)?.corpo.clienteArquivado).toBe(false);
  });

  test('o mecânico recebe o cliente arquivado sem nome, e a tela o aceita (ADR-0027)', async () => {
    const e = await aberta('VEICULOS', 'mecanico');
    const oculto = { ...corolla, cliente: { id: null, nome: null, arquivado: true } };
    await e.noAr(LISTAR).responder(lista([oculto]));
    expect(e.v().lista?.veiculos).toEqual([oculto]);
  });
});

describe('veículos arquivados na lista (ADR-0028)', () => {
  test('o dono liga, o pedido leva, e continua ligado ao procurar de novo', async () => {
    const e = await aberta();
    e.controle.veiculos.mudarArquivados(true);
    expect(e.pedidos.at(-1)?.corpo.arquivados).toBe(true);
    e.controle.veiculos.mudarBuscaDeCliente('');
    e.controle.veiculos.mudarBusca('fit');
    e.controle.veiculos.procurar();
    expect(e.pedidos.at(-1)?.corpo).toMatchObject({ busca: 'fit', arquivados: true });
    e.controle.veiculos.mudarArquivados(false);
    expect(e.pedidos.at(-1)?.corpo.arquivados).toBe(false);
  });

  test('o mecânico não liga', async () => {
    const e = await aberta('VEICULOS', 'mecanico');
    e.controle.veiculos.mudarArquivados(true);
    expect(e.pedidos.at(-1)?.corpo.arquivados).toBe(false);
  });

  test('desarquivar a partir da lista filtrada e voltar pede a lista de novo, com o filtro', async () => {
    const e = await aberta();
    await e.noAr(LISTAR).responder(lista());
    e.controle.veiculos.mudarArquivados(true);
    const guardado = { ...corolla, arquivado: true };
    await e.noAr(LISTAR).responder(lista([guardado]));
    e.controle.veiculos.abrir(guardado);
    await e.noAr(ABRIR).responder(json(200, { ...fichaDoCorolla, arquivado: true }));
    e.controle.veiculos.mudarArquivado(false);
    await e.noAr('/api/veiculos/desarquivar').responder(json(200, fichaDoCorolla));
    e.controle.veiculos.voltar();
    expect(e.noAr(LISTAR).corpo.arquivados).toBe(true);
  });
});

describe('Q-M1: o dono vira mecânico com um pedido no ar', () => {
  const comNome = {
    ...corolla,
    cliente: { id: ID_DA_DONA, nome: 'Zulmira Arquivada', arquivado: true },
  };

  /** Uma gravação recusada por permissão faz a tela reler o papel. */
  async function rebaixar(e: Awaited<ReturnType<typeof aberta>>): Promise<void> {
    await e.noAr(EDITAR).responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
    await e
      .noAr(SESSAO)
      .responder(
        json(200, { idioma: 'pt-BR', papel: 'mecanico', terminaEmSegundos: 43_200, marca: MARCA }),
      );
    await e.noAr(RENOVAR).responder(json(200, { expiraEmSegundos: 900 }));
    expect(e.estado().sessao?.papel).toBe('mecanico');
  }

  test.each([
    ['sem filtro', false],
    ['com os arquivados ligados', true],
  ])('a lista pedida como dono não entra (%s)', async (_caso, filtro) => {
    const e = await aberta();
    if (filtro) e.controle.veiculos.mudarArquivados(true);
    const atrasadas = e.pedidos.filter((p) => p.url === LISTAR && !p.respondido);
    e.controle.veiculos.abrir(corolla);
    await e.noAr(ABRIR).responder(json(200, fichaDoCorolla));
    e.controle.veiculos.editar();
    e.controle.veiculos.digitar('modelo', 'outro');
    e.controle.veiculos.enviar();
    await rebaixar(e);
    e.controle.veiculos.voltar();
    e.controle.veiculos.voltar();
    for (const atrasada of atrasadas) await atrasada.responder(lista([comNome]));
    expect(JSON.stringify(e.estado())).not.toContain('Zulmira');
    // E a lista é pedida de novo, já como mecânico.
    expect(e.noAr(LISTAR).corpo).toMatchObject({ arquivados: false, clienteArquivado: false });
  });

  test('os veículos do cliente pedidos como dono também não entram', async () => {
    const e = await aberta('CLIENTES');
    await e.noAr(CLIENTES).responder(json(200, { clientes: [yamada], cortada: false }));
    e.controle.abrirFicha(yamada);
    await e.noAr(ABRIR_CLIENTE).responder(json(200, { ...yamada, observacao: null }));
    const atrasada = e.noAr(LISTAR);
    e.controle.editar();
    e.controle.enviar();
    await e.noAr('/api/clientes/editar').responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
    await e
      .noAr(SESSAO)
      .responder(
        json(200, { idioma: 'pt-BR', papel: 'mecanico', terminaEmSegundos: 43_200, marca: MARCA }),
      );
    await e.noAr(RENOVAR).responder(json(200, { expiraEmSegundos: 900 }));
    e.controle.voltar();
    await atrasada.responder(lista([comNome]));
    expect(JSON.stringify(e.estado())).not.toContain('Zulmira');
  });
});

describe('o seletor de cliente não oferece arquivado', () => {
  test('pede SEM arquivados, mesmo com o dono tendo ligado arquivados em outro lugar', async () => {
    const e = await aberta('CLIENTES');
    await e.noAr(CLIENTES).responder(json(200, { clientes: [yamada], cortada: false }));
    e.controle.mudarArquivados(true);
    await e.noAr(CLIENTES).responder(json(200, { clientes: [antigo], cortada: false }));
    e.controle.veiculos.cadastrar();
    expect(e.noAr(CLIENTES).corpo).toEqual({ busca: '', arquivados: false });
    e.controle.veiculos.mudarBuscaDeCliente('yama');
    e.controle.veiculos.procurarCliente();
    expect(e.pedidos.at(-1)?.corpo).toEqual({ busca: 'yama', arquivados: false });
  });

  test('e, se vier arquivado assim mesmo, ele não entra nas opções', async () => {
    const e = await aberta();
    await e.noAr(LISTAR).responder(lista());
    e.controle.veiculos.cadastrar();
    await e.noAr(CLIENTES).responder(json(200, { clientes: [antigo, yamada], cortada: false }));
    expect(e.v().seletor.opcoes).toEqual([yamada]);
  });

  test('um arquivado não pode ser escolhido nem chegando pela porta dos fundos', async () => {
    const e = await aberta();
    await e.noAr(LISTAR).responder(lista());
    e.controle.veiculos.cadastrar();
    e.controle.veiculos.escolherCliente(antigo);
    expect(e.v().rascunho.cliente).toBeNull();
  });
});

describe('gravar', () => {
  test.each(['82000,5', '82.000,5', '', '   ', 'abc'])(
    'quilometragem "%s": NENHUM pedido sai, e o campo diz por quê',
    async (texto) => {
      const e = await naEdicao();
      e.controle.veiculos.digitar('quilometragem', texto);
      e.controle.veiculos.enviar();
      await assentar();
      expect(e.pendentes()).toEqual([]);
      expect(e.estado().falha?.campo).toBe('quilometragem');
      expect(e.v().visao.tipo).toBe('EDICAO');
      expect(e.v().rascunho.quilometragem).toBe(texto);
    },
  );

  test('deixar sem quilometragem, marcado, manda nulo', async () => {
    const e = await naEdicao();
    e.controle.veiculos.marcarLimpar('quilometragem', true);
    e.controle.veiculos.enviar();
    expect(e.noAr(EDITAR).corpo).toEqual({ id: fichaDoCorolla.id, quilometragem: null });
    expect(e.noAr(EDITAR).marca).toBe(MARCA);
  });

  test('o aviso que a API manda chega à ficha, e o veículo está gravado', async () => {
    const e = await aberta();
    await e.noAr(LISTAR).responder(lista());
    e.controle.veiculos.cadastrar();
    await e.noAr(CLIENTES).responder(json(200, { clientes: [yamada], cortada: false }));
    e.controle.veiculos.escolherCliente(yamada);
    e.controle.veiculos.digitar('placa', '仮 12345');
    e.controle.veiculos.digitar('modelo', 'Corolla');
    e.controle.veiculos.enviar();
    await e
      .noAr(CRIAR)
      .responder(json(201, { ...fichaDoCorolla, avisos: ['VEI_PLACA_NAO_PARECE_JAPONESA'] }));
    expect(e.v().visao).toMatchObject({
      tipo: 'FICHA',
      avisos: ['VEI_PLACA_NAO_PARECE_JAPONESA'],
    });
  });

  test('a recusa da API vai para o campo, e o digitado fica', async () => {
    const e = await naEdicao();
    e.controle.veiculos.digitar('placa', '品川 1');
    e.controle.veiculos.enviar();
    await e.noAr(EDITAR).responder(json(409, { codigo: 'VEI_PLACA_REPETIDA', campo: 'placa' }));
    expect(e.estado().falha).toEqual({ chave: 'erro.veiculo.placa-repetida', campo: 'placa' });
    expect(e.v().rascunho.placa).toBe('品川 1');
    expect(e.estado().ocupada).toBe(false);
  });

  test('dois cliques, um pedido', async () => {
    const e = await naFicha();
    e.controle.veiculos.mudarArquivado(true);
    e.controle.veiculos.mudarArquivado(true);
    expect(e.pendentes()).toEqual([ARQUIVAR]);
  });
});

describe('a sessão vale para o veículo como para o cliente', () => {
  test('cai no meio: o digitado fica à vista, e nada de veículo vindo da API sobra', async () => {
    const e = await naEdicao();
    e.controle.veiculos.digitar('modelo', 'Digitado às 20h');
    e.controle.veiculos.enviar();
    await e.noAr(EDITAR).responder(json(401, {}));
    expect(e.estado().fase).toBe('ENCERRADA');
    expect(temRascunho(e.estado())).toBe(true);
    expect(e.v().rascunho.modelo).toBe('Digitado às 20h');
    expect(e.v().lista).toBeNull();
    expect(e.v().seletor.opcoes).toBeNull();
  });

  test('sessão nova começa limpa, na mesma página', async () => {
    const e = await naEdicao();
    e.controle.veiculos.digitar('modelo', 'Rascunho de A');
    e.controle.veiculos.enviar();
    await e.noAr(EDITAR).responder(json(401, {}));
    e.controle.entrouDeNovo();
    await assentar();
    await e.noAr(SESSAO).responder(
      json(200, {
        idioma: 'pt-BR',
        papel: 'dono',
        terminaEmSegundos: 43_200,
        marca: 'B'.repeat(43),
      }),
    );
    await e.noAr(RENOVAR).responder(json(200, { expiraEmSegundos: 900 }));
    expect(e.estado().tela).toBe('VEICULOS');
    expect(e.v().visao).toEqual({ tipo: 'LISTA' });
    expect(JSON.stringify(e.estado())).not.toContain('Rascunho de A');
    expect(e.noAr(LISTAR).marca).toBe('B'.repeat(43));
  });

  test('lista que volta depois de a sessão cair não entra', async () => {
    const e = await aberta();
    const atrasada = e.noAr(LISTAR);
    e.controle.veiculos.cadastrar();
    await e.noAr(CLIENTES).responder(json(401, {}));
    await atrasada.responder(lista());
    expect(e.v().lista).toBeNull();
  });

  test('abrir que volta depois de começar um cadastro não apaga o que se está digitando', async () => {
    const e = await aberta();
    await e.noAr(LISTAR).responder(lista());
    e.controle.veiculos.abrir(corolla);
    e.controle.veiculos.cadastrar();
    e.controle.veiculos.digitar('placa', 'nova');
    await e.noAr(ABRIR).responder(json(200, fichaDoCorolla));
    expect(e.v().visao.tipo).toBe('CADASTRO');
    expect(e.v().rascunho.placa).toBe('nova');
  });
});

describe('os veículos do cliente (DOC-02 §6)', () => {
  const ficha = { ...yamada, observacao: null };
  async function naFichaDoCliente() {
    const e = await aberta('CLIENTES');
    await e.noAr(CLIENTES).responder(json(200, { clientes: [yamada], cortada: false }));
    e.controle.abrirFicha(yamada);
    await e.noAr(ABRIR_CLIENTE).responder(json(200, ficha));
    return e;
  }

  test('pedidos pelo identificador do cliente, nunca pelo nome', async () => {
    const e = await naFichaDoCliente();
    expect(e.noAr(LISTAR).corpo).toEqual({
      busca: '',
      cliente: ID_DA_DONA,
      clienteArquivado: false,
      arquivados: false,
    });
    await e.noAr(LISTAR).responder(lista());
    expect(e.v().doCliente?.lista?.veiculos).toEqual([corolla]);
    expect(e.pendentes()).toEqual([]);
  });

  test('a falha fica na parte dos veículos, sem laço, e tem como tentar de novo', async () => {
    const e = await naFichaDoCliente();
    await e.noAr(LISTAR).responder(json(502, {}));
    expect(e.v().doCliente).toEqual({ clienteId: ID_DA_DONA, lista: null });
    expect(e.estado().falha).toBeNull();
    expect(e.pendentes()).toEqual([]);
    e.controle.veiculos.tentarDoClienteDeNovo();
    expect(e.pendentes()).toEqual([LISTAR]);
  });

  test('abrir um deles e voltar traz a ficha do cliente, relida', async () => {
    const e = await naFichaDoCliente();
    await e.noAr(LISTAR).responder(lista());
    e.controle.veiculos.abrirDoCliente(corolla);
    await e.noAr(ABRIR).responder(json(200, fichaDoCorolla));
    expect(e.estado().tela).toBe('VEICULOS');
    e.controle.veiculos.voltar();
    expect(e.estado().tela).toBe('CLIENTES');
    await e.noAr(ABRIR_CLIENTE).responder(json(200, { ...ficha, veiculos: 2 }));
    expect(e.estado().visao).toMatchObject({ tipo: 'FICHA', ficha: { veiculos: 2 } });
    expect(e.pendentes()).toEqual([LISTAR]);
  });

  test('cadastrar pela ficha já vem com o cliente, e cancelar volta para ela', async () => {
    const e = await naFichaDoCliente();
    await e.noAr(LISTAR).responder(lista([]));
    e.controle.veiculos.cadastrarParaCliente();
    expect(e.v().rascunho.cliente?.id).toBe(ID_DA_DONA);
    e.controle.veiculos.voltar();
    expect(e.estado().tela).toBe('CLIENTES');
  });

  test('cliente arquivado não recebe veículo pela ficha', async () => {
    const e = await aberta('CLIENTES');
    await e.noAr(CLIENTES).responder(json(200, { clientes: [antigo], cortada: false }));
    e.controle.abrirFicha(antigo);
    await e.noAr(ABRIR_CLIENTE).responder(json(200, { ...antigo, observacao: null }));
    e.controle.veiculos.cadastrarParaCliente();
    expect(e.estado().tela).toBe('CLIENTES');
  });
});
