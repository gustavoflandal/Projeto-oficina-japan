/**
 * A orquestração da tela de clientes, com a rede na mão do teste: cada pedido fica no ar até o
 * teste responder. É assim que se prova ordem — o que NÃO pode sair enquanto outra coisa não
 * voltou, e o que não pode entrar na tela quando volta tarde.
 */
import { describe, expect, test } from 'vitest';
import type { Cliente, FichaDoCliente } from './clientes';
import { criarControleDoPainel, type ControleDoPainel } from './controle-do-painel';
import { ESTADO_INICIAL } from './estado-do-painel';

const T0 = Date.parse('2027-04-01T08:00:00+09:00');
const MIN = 60_000;

const RENOVAR = '/api/autenticacao/renovar';
const SESSAO = '/api/autenticacao/sessao';
const SAIR = '/api/autenticacao/sair';
const LISTAR = '/api/clientes/listar';
const ABRIR = '/api/clientes/abrir';
const CRIAR = '/api/clientes/criar';
const EDITAR = '/api/clientes/editar';
const ARQUIVAR = '/api/clientes/arquivar';
const PARECIDOS = '/api/clientes/parecidos';

const cliente: Cliente = {
  id: '0c000000-0000-4000-8000-00000000000a',
  nome: 'Yamada Taro',
  telefone: '090-1234-5678',
  veiculos: 1,
  arquivado: false,
};
const ficha: FichaDoCliente = { ...cliente, observacao: null };
const daOutraOficina: Cliente = {
  id: '0c000000-0000-4000-8000-00000000000b',
  nome: 'Cliente da Oficina B',
  telefone: null,
  veiculos: 0,
  arquivado: false,
};

const json = (status: number, corpo: unknown): Response =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
const vazia = (status: number): Response => new Response(null, { status });

/** A marca da sessão em que a aba dos ensaios abre, e a de quem entra depois (ADR-0026). */
const MARCA_DA_ABA = 'A'.repeat(43);
const MARCA_DE_QUEM_ENTROU = 'B'.repeat(43);
const CABECALHO_DA_MARCA = 'x-oficina-sessao';

const RENOVADA = (): Response => json(200, { expiraEmSegundos: 900 });
const sessaoDe = (papel: 'dono' | 'mecanico', marca: string): Response =>
  json(200, { idioma: 'pt-BR', papel, terminaEmSegundos: 43_200, marca });
const DE_DONO = (): Response => sessaoDe('dono', MARCA_DA_ABA);
const DE_MECANICO = (): Response => sessaoDe('mecanico', MARCA_DA_ABA);
/** A sessão de quem entrou DEPOIS, em outra aba ou nesta: outra marca. */
const DE_QUEM_ENTROU = (): Response => sessaoDe('mecanico', MARCA_DE_QUEM_ENTROU);
const LISTA = (clientes: readonly Cliente[] = [cliente]): Response =>
  json(200, { clientes, cortada: false });

interface NoAr {
  readonly url: string;
  readonly corpo: unknown;
  /** A marca de sessão que o pedido levou no cabeçalho, ou null. */
  readonly marca: string | null;
  respondido: boolean;
  responder(resposta: Response): Promise<void>;
  falhar(): Promise<void>;
}

/** Deixa as promessas encadeadas andarem até onde podem. */
const assentar = async (): Promise<void> => {
  for (let volta = 0; volta < 20; volta += 1) await Promise.resolve();
  await new Promise<void>((pronto) => setTimeout(pronto, 0));
  for (let volta = 0; volta < 20; volta += 1) await Promise.resolve();
};

function ensaio() {
  const pedidos: NoAr[] = [];
  const idas: string[] = [];
  let relogio = T0;
  const controle: ControleDoPainel = criarControleDoPainel({
    buscar: (url, init) =>
      new Promise<Response>((resolver, rejeitar) => {
        const pedido: NoAr = {
          url: String(url),
          corpo: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
          marca: new Headers(init?.headers).get(CABECALHO_DA_MARCA),
          respondido: false,
          async responder(resposta) {
            pedido.respondido = true;
            resolver(resposta);
            await assentar();
          },
          async falhar() {
            pedido.respondido = true;
            rejeitar(new TypeError('Failed to fetch'));
            await assentar();
          },
        };
        pedidos.push(pedido);
      }),
    agora: () => relogio,
    irPara: (destino) => void idas.push(destino),
    tela: 'CLIENTES',
  });
  /** O pedido mais antigo ainda no ar para este endereço. Falha se não houver. */
  const noAr = (url: string): NoAr => {
    const achado = pedidos.find((pedido) => pedido.url === url && !pedido.respondido);
    if (achado === undefined) {
      throw new Error(`nenhum pedido no ar para ${url}; no ar: ${pendentes().join(', ')}`);
    }
    return achado;
  };
  const pendentes = (): string[] =>
    pedidos.filter((pedido) => !pedido.respondido).map((pedido) => pedido.url);
  const feitos = (url: string): number => pedidos.filter((pedido) => pedido.url === url).length;
  return {
    controle,
    pedidos,
    idas,
    noAr,
    pendentes,
    feitos,
    estado: () => controle.ler().estado,
    avancar: (ms: number) => {
      relogio += ms;
    },
  };
}

/** Uma tela aberta, com sessão e lista, e nenhum pedido no ar. */
async function aberta(sessao: () => Response = DE_DONO, lista: () => Response = LISTA) {
  const e = ensaio();
  e.controle.iniciar();
  await assentar();
  await e.noAr(SESSAO).responder(sessao());
  await e.noAr(RENOVAR).responder(RENOVADA());
  await e.noAr(LISTAR).responder(lista());
  expect(e.estado().fase).toBe('ABERTA');
  expect(e.pendentes()).toEqual([]);
  return e;
}

/**
 * Leva o relógio para dentro da janela de renovação e dá o passo: a renovação fica no ar. O passo
 * também confere a sessão (ADR-0026); a conferência é respondida aqui — a sessão é a mesma.
 */
async function comRenovacaoNoAr(e: Awaited<ReturnType<typeof aberta>>): Promise<NoAr> {
  e.avancar(11 * MIN);
  e.controle.passo();
  await assentar();
  await e.noAr(SESSAO).responder(DE_DONO());
  return e.noAr(RENOVAR);
}

describe('abrir a tela', () => {
  test('lê a sessão, renova e pede a lista; a tela abre com o papel de quem entrou', async () => {
    const e = await aberta(DE_MECANICO);
    // Ler ANTES de renovar: renovar grava cookie, e a API só aceita com a marca (ADR-0026).
    expect(e.pedidos.map((pedido) => pedido.url)).toEqual([SESSAO, RENOVAR, LISTAR]);
    expect(e.estado().sessao?.papel).toBe('mecanico');
    expect(e.estado().lista?.clientes).toEqual([cliente]);
    expect(e.controle.ler().agora).toBe(T0);
  });

  test('sem sessão: vai para a entrada, e nada é pedido além da leitura', async () => {
    const e = ensaio();
    e.controle.iniciar();
    await assentar();
    await e.noAr(SESSAO).responder(vazia(401));
    expect(e.idas).toEqual(['/entrar']);
    expect(e.feitos(RENOVAR)).toBe(0);
    expect(e.feitos(LISTAR)).toBe(0);
  });

  test('iniciar duas vezes — o React em modo estrito faz isso — abre uma vez só', async () => {
    const e = ensaio();
    e.controle.iniciar();
    e.controle.iniciar();
    await assentar();
    expect(e.feitos(SESSAO)).toBe(1);
  });

  test('indisponível, e tentar de novo', async () => {
    const e = ensaio();
    e.controle.iniciar();
    await assentar();
    await e.noAr(SESSAO).responder(vazia(502));
    expect(e.estado().fase).toBe('INDISPONIVEL');
    e.controle.tentarAbrirDeNovo();
    await assentar();
    await e.noAr(SESSAO).responder(DE_DONO());
    await e.noAr(RENOVAR).responder(RENOVADA());
    expect(e.estado().fase).toBe('ABERTA');
  });

  test('quem ouve é avisado a cada mudança, e para de ser quando desassina', async () => {
    const e = ensaio();
    let avisos = 0;
    const desassinar = e.controle.assinar(() => {
      avisos += 1;
    });
    e.controle.mudarBusca('a');
    expect(avisos).toBe(1);
    expect(e.controle.ler().estado.busca).toBe('a');
    desassinar();
    e.controle.mudarBusca('ab');
    expect(avisos).toBe(1);
  });
});

describe('o relógio da sessão', () => {
  test('longe do vencimento do token não renova; perto, renova uma vez só', async () => {
    const e = await aberta();
    e.controle.passo();
    await assentar();
    expect(e.feitos(RENOVAR)).toBe(1);
    const renovacao = await comRenovacaoNoAr(e);
    e.controle.passo();
    e.controle.passo();
    await assentar();
    // Uma no ar: os passos seguintes não empilham outra.
    expect(e.feitos(RENOVAR)).toBe(2);
    await renovacao.responder(RENOVADA());
    expect(e.estado().sessao?.expiraEm).toBe(T0 + 11 * MIN + 900_000);
  });

  test('renovação que volta 401 encerra a sessão; a que falha no caminho, não', async () => {
    const e = await aberta();
    await (await comRenovacaoNoAr(e)).falhar();
    expect(e.estado().fase).toBe('ABERTA');
    e.controle.passo();
    await assentar();
    await e.noAr(RENOVAR).responder(vazia(401));
    expect(e.estado().fase).toBe('ENCERRADA');
  });

  test('o teto chegou: a sessão é encerrada pelo relógio, sem pedir nada', async () => {
    const e = await aberta();
    e.avancar(16 * MIN);
    e.controle.passo();
    await assentar();
    expect(e.estado().fase).toBe('ENCERRADA');
    expect(e.feitos(RENOVAR)).toBe(1);
  });
});

describe('CORRIDA 1 — a renovação não pode desfazer a saída', () => {
  test('com uma renovação NO AR, o pedido de sair NÃO SAI até ela voltar', async () => {
    const e = await aberta();
    const renovacao = await comRenovacaoNoAr(e);

    e.controle.sair();
    await assentar();
    // A resposta da renovação gravaria um cookie novo por cima do que a saída apagasse.
    expect(e.feitos(SAIR)).toBe(0);
    expect(e.controle.ler().saindo).toBe(true);

    await renovacao.responder(RENOVADA());
    expect(e.feitos(SAIR)).toBe(1);
    // E a ordem em que a rede viu: renovar respondido ANTES de sair ser pedido.
    const ordem = e.pedidos.map((pedido) => pedido.url);
    expect(ordem.lastIndexOf(RENOVAR)).toBeLessThan(ordem.indexOf(SAIR));
  });

  test('depois de pedir para sair, NENHUMA renovação nova começa — nem com o token vencendo', async () => {
    const e = await aberta();
    e.controle.sair();
    await assentar();
    expect(e.feitos(SAIR)).toBe(1);
    // O relógio entra na janela de renovação com a saída ainda no ar.
    e.avancar(11 * MIN);
    e.controle.passo();
    e.controle.passo();
    await assentar();
    expect(e.feitos(RENOVAR)).toBe(1);
  });

  test('a releitura de papel também renova: com ela NO AR, sair espera', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    await e.noAr(ABRIR).responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
    // A recusa por permissão fez a tela reler a sessão: lê, e depois renova. Sair espera as duas.
    const releitura = e.noAr(SESSAO);

    e.controle.sair();
    await assentar();
    expect(e.feitos(SAIR)).toBe(0);

    await releitura.responder(DE_DONO());
    expect(e.feitos(SAIR)).toBe(0);
    await e.noAr(RENOVAR).responder(RENOVADA());
    expect(e.feitos(SAIR)).toBe(1);
  });

  test('com a saída pedida, recusa por permissão NÃO dispara releitura', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    e.controle.sair();
    await assentar();
    const renovacoesAntes = e.feitos(RENOVAR);
    const leiturasAntes = e.feitos(SESSAO);
    await e.noAr(ABRIR).responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
    expect(e.feitos(RENOVAR)).toBe(renovacoesAntes);
    expect(e.feitos(SESSAO)).toBe(leiturasAntes);
  });

  test('saiu e conferiu: só então o estado é limpo e a página vai para a entrada', async () => {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'Rascunho do Dono');
    e.controle.sair();
    await assentar();
    await e.noAr(SAIR).responder(vazia(204));
    // Ainda não: falta conferir.
    expect(e.idas).toEqual([]);
    expect(e.estado().fase).toBe('ABERTA');
    await e.noAr(SESSAO).responder(vazia(401));
    expect(e.idas).toEqual(['/entrar']);
    expect(e.estado()).toEqual({ ...ESTADO_INICIAL, fase: 'ENCERRADA' });
    expect(e.controle.ler().saiu).toBe(true);
  });

  test('a API disse 204 mas a sessão CONTINUA lá: a tela não sai, diz que não saiu, e volta a renovar', async () => {
    const e = await aberta();
    e.controle.sair();
    await assentar();
    await e.noAr(SAIR).responder(vazia(204));
    await e.noAr(SESSAO).responder(DE_DONO());
    expect(e.idas).toEqual([]);
    expect(e.estado().fase).toBe('ABERTA');
    expect(e.estado().falha).toEqual({ chave: 'erro.sair' });
    expect(e.controle.ler().saindo).toBe(false);
    expect(e.controle.ler().saiu).toBe(false);
    // A sessão continua: o relógio volta a cuidar dela.
    await comRenovacaoNoAr(e);
    expect(e.feitos(RENOVAR)).toBe(2);
  });

  test('saída que falha no caminho: não sai, e o botão volta', async () => {
    const e = await aberta();
    e.controle.sair();
    await assentar();
    await e.noAr(SAIR).falhar();
    expect(e.idas).toEqual([]);
    expect(e.estado().falha).toEqual({ chave: 'erro.sair' });
    expect(e.controle.ler().saindo).toBe(false);
    e.controle.sair();
    await assentar();
    expect(e.feitos(SAIR)).toBe(2);
  });

  test('dois toques em Sair fazem um pedido só', async () => {
    const e = await aberta();
    e.controle.sair();
    e.controle.sair();
    await assentar();
    expect(e.feitos(SAIR)).toBe(1);
  });
});

describe('CORRIDA 3 — resposta de uma sessão não entra na tela da seguinte', () => {
  /** A sessão cai e outra pessoa entra, com a lista dela já na tela. */
  async function trocarDeSessao(e: Awaited<ReturnType<typeof aberta>>): Promise<void> {
    e.avancar(16 * MIN);
    e.controle.passo();
    await assentar();
    expect(e.estado().fase).toBe('ENCERRADA');
    e.controle.entrouDeNovo();
    await assentar();
    await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
    await e.noAr(RENOVAR).responder(RENOVADA());
    // A lista pedida pela sessão NOVA é o último pedido de lista no ar.
    const listas = e.pedidos.filter((pedido) => pedido.url === LISTAR && !pedido.respondido);
    await listas.at(-1)!.responder(LISTA([daOutraOficina]));
    expect(e.estado().fase).toBe('ABERTA');
    expect(e.estado().sessao?.papel).toBe('mecanico');
  }

  const naTelaDaSeguinte = (e: Awaited<ReturnType<typeof aberta>>): void => {
    expect(e.estado().visao).toEqual({ tipo: 'LISTA' });
    expect(e.estado().lista?.clientes).toEqual([daOutraOficina]);
    expect(e.estado().falha).toBeNull();
    expect(e.estado().ocupada).toBe(false);
    expect(JSON.stringify(e.estado())).not.toContain('Yamada');
  };

  test('FICHA pedida na sessão anterior e respondida na seguinte não abre', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    const atrasada = e.noAr(ABRIR);
    await trocarDeSessao(e);
    await atrasada.responder(json(200, ficha));
    naTelaDaSeguinte(e);
  });

  test('GRAVAÇÃO pedida na sessão anterior e respondida na seguinte não abre ficha nem acusa falha', async () => {
    for (const resposta of [
      () => json(201, ficha),
      () => json(422, { codigo: 'CLI_NOME_OBRIGATORIO', campo: 'nome' }),
      () => vazia(401),
    ]) {
      const e = await aberta();
      e.controle.cadastrar();
      e.controle.digitar('nome', 'Yamada Jiro');
      e.controle.enviar();
      await assentar();
      const atrasada = e.noAr(CRIAR);
      await trocarDeSessao(e);
      await atrasada.responder(resposta());
      naTelaDaSeguinte(e);
    }
  });

  test('ARQUIVAR pedido na sessão anterior e respondido na seguinte não entra', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    await e.noAr(ABRIR).responder(json(200, ficha));
    e.controle.mudarArquivado(true);
    await assentar();
    const atrasada = e.noAr(ARQUIVAR);
    await trocarDeSessao(e);
    await atrasada.responder(json(200, { ...ficha, arquivado: true }));
    naTelaDaSeguinte(e);
  });

  test('LISTA pedida na sessão anterior e respondida na seguinte não substitui a lista de quem entrou', async () => {
    const e = await aberta();
    e.controle.mudarBusca('yamada');
    e.controle.procurar();
    await assentar();
    const atrasada = e.noAr(LISTAR);
    await trocarDeSessao(e);
    await atrasada.responder(LISTA([cliente]));
    naTelaDaSeguinte(e);
  });

  test('PARECIDOS pedidos na sessão anterior não aparecem no cadastro de quem entrou', async () => {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'Yamada Taro');
    e.controle.sairDoCampo();
    await assentar();
    const atrasada = e.noAr(PARECIDOS);
    await trocarDeSessao(e);
    e.controle.cadastrar();
    await atrasada.responder(LISTA([cliente]));
    expect(e.estado().parecidos).toEqual({ clientes: [], cortada: false });
  });

  test('401 atrasado da sessão anterior não derruba a sessão de quem entrou', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    const atrasada = e.noAr(ABRIR);
    await trocarDeSessao(e);
    await atrasada.responder(vazia(401));
    expect(e.estado().fase).toBe('ABERTA');
    naTelaDaSeguinte(e);
  });

  test('RENOVAÇÃO pedida na sessão anterior e recusada depois não derruba a sessão de quem entrou', async () => {
    const e = await aberta();
    const atrasada = await comRenovacaoNoAr(e);
    // A sessão cai por outro pedido, com a renovação ainda no ar.
    e.controle.abrirFicha(cliente);
    await assentar();
    await e.noAr(ABRIR).responder(vazia(401));
    expect(e.estado().fase).toBe('ENCERRADA');
    e.controle.entrouDeNovo();
    await assentar();
    await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
    const novas = e.pedidos.filter((pedido) => pedido.url === RENOVAR && !pedido.respondido);
    expect(novas).toHaveLength(2);
    await novas.at(-1)!.responder(RENOVADA());
    await e.noAr(LISTAR).responder(LISTA([daOutraOficina]));
    const prazoDaNova = e.estado().sessao?.expiraEm;

    await atrasada.responder(vazia(401));
    expect(e.estado().fase).toBe('ABERTA');
    expect(e.estado().sessao?.papel).toBe('mecanico');
    expect(e.estado().sessao?.expiraEm).toBe(prazoDaNova);
  });

  test('RENOVAÇÃO da sessão anterior aceita depois não mexe no prazo da sessão de quem entrou', async () => {
    const e = await aberta();
    const atrasada = await comRenovacaoNoAr(e);
    e.controle.abrirFicha(cliente);
    await assentar();
    await e.noAr(ABRIR).responder(vazia(401));
    e.avancar(5 * MIN);
    e.controle.entrouDeNovo();
    await assentar();
    await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
    const novas = e.pedidos.filter((pedido) => pedido.url === RENOVAR && !pedido.respondido);
    expect(novas).toHaveLength(2);
    await novas.at(-1)!.responder(RENOVADA());
    const prazoDaNova = e.estado().sessao?.expiraEm;
    expect(prazoDaNova).toBe(T0 + 16 * MIN + 900_000);

    await atrasada.responder(RENOVADA());
    // O prazo da resposta velha é contado de quando ELA foi pedida: cinco minutos antes.
    expect(e.estado().sessao?.expiraEm).toBe(prazoDaNova);
  });

  test('LISTA da sessão anterior recusada com a sessão já caída não faz a tela reler sessão nenhuma', async () => {
    const e = await aberta();
    e.controle.mudarBusca('yamada');
    e.controle.procurar();
    await assentar();
    const atrasada = e.noAr(LISTAR);
    e.avancar(16 * MIN);
    e.controle.passo();
    await assentar();
    expect(e.estado().fase).toBe('ENCERRADA');
    const renovacoes = e.feitos(RENOVAR);
    const leituras = e.feitos(SESSAO);

    // Recusa por permissão faria a tela reler a sessão — e reler RENOVA o cookie de quem estiver
    // no navegador, com a entrada na tela e ninguém tendo entrado.
    await atrasada.responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
    expect(e.feitos(RENOVAR)).toBe(renovacoes);
    expect(e.feitos(SESSAO)).toBe(leituras);
    expect(e.estado().fase).toBe('ENCERRADA');
    expect(e.estado().falha).toBeNull();
  });

  test('dentro da MESMA sessão a resposta entra normalmente: o remédio não engole o caso comum', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    await e.noAr(ABRIR).responder(json(200, ficha));
    expect(e.estado().visao).toEqual({ tipo: 'FICHA', ficha });
  });
});

describe('o trabalho do balcão', () => {
  test('cadastrar: manda os três campos, abre a ficha, e a lista é pedida de novo ao voltar', async () => {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'Yamada Jiro');
    e.controle.digitar('telefone', '090-5555-6666');
    e.controle.enviar();
    expect(e.estado().ocupada).toBe(true);
    await assentar();
    expect(e.noAr(CRIAR).corpo).toEqual({
      nome: 'Yamada Jiro',
      telefone: '090-5555-6666',
      observacao: '',
    });
    await e.noAr(CRIAR).responder(json(201, { ...ficha, nome: 'Yamada Jiro' }));
    expect(e.estado().visao.tipo).toBe('FICHA');
    e.controle.voltar();
    await assentar();
    expect(e.feitos(LISTAR)).toBe(2);
  });

  describe('a lista de antes de uma gravação não volta para a tela depois dela', () => {
    const JIRO: Cliente = {
      ...cliente,
      id: '0c000000-0000-4000-8000-0000000000c3',
      nome: 'Yamada Jiro',
    };

    /** Uma lista pedida e ainda no ar, e um cadastro gravado por cima dela. */
    async function gravarComListaNoAr() {
      const e = await aberta();
      e.controle.mudarBusca('yamada');
      e.controle.procurar();
      await assentar();
      const deAntes = e.noAr(LISTAR);
      e.controle.cadastrar();
      e.controle.digitar('nome', 'Yamada Jiro');
      e.controle.enviar();
      await assentar();
      await e.noAr(CRIAR).responder(json(201, { ...JIRO, observacao: null }));
      expect(e.estado().visao.tipo).toBe('FICHA');
      return { e, deAntes };
    }

    test('lista de antes ainda NO AR ao voltar: a tela pede outra, e a velha não entra', async () => {
      const { e, deAntes } = await gravarComListaNoAr();
      const pedidas = e.feitos(LISTAR);
      e.controle.voltar();
      await assentar();
      // Outra lista é pedida: a que está no ar saiu antes de o cliente existir.
      expect(e.feitos(LISTAR)).toBe(pedidas + 1);
      await deAntes.responder(LISTA([cliente]));
      expect(e.estado().lista).toBeNull();
      const nova = e.pedidos.filter((p) => p.url === LISTAR && !p.respondido).at(-1)!;
      await nova.responder(LISTA([JIRO, cliente]));
      expect(e.estado().lista?.clientes).toEqual([JIRO, cliente]);
    });

    test('lista de antes respondida COM A FICHA ABERTA: não fica guardada para aparecer ao voltar', async () => {
      const { e, deAntes } = await gravarComListaNoAr();
      await deAntes.responder(LISTA([cliente]));
      expect(e.estado().lista).toBeNull();
      const pedidas = e.feitos(LISTAR);
      e.controle.voltar();
      await assentar();
      expect(e.feitos(LISTAR)).toBe(pedidas + 1);
      expect(e.estado().lista).toBeNull();
    });

    test('o mesmo depois de arquivar: a lista de antes mostraria o cliente como ativo', async () => {
      const e = await aberta();
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(json(200, ficha));
      // Uma lista fica no ar: pedida pela volta à lista, e a ficha aberta de novo antes da resposta.
      e.controle.voltar();
      e.controle.mudarBusca('yamada');
      e.controle.procurar();
      await assentar();
      const deAntes = e.noAr(LISTAR);
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(json(200, ficha));
      e.controle.mudarArquivado(true);
      await assentar();
      await e.noAr(ARQUIVAR).responder(json(200, { ...ficha, arquivado: true }));
      await deAntes.responder(LISTA([cliente]));
      expect(e.estado().lista).toBeNull();
    });

    test('só abrir uma ficha, sem gravar, não joga fora a lista que está chegando', async () => {
      const e = await aberta();
      e.controle.mudarBusca('yamada');
      e.controle.procurar();
      await assentar();
      const noAr = e.noAr(LISTAR);
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(json(200, ficha));
      await noAr.responder(LISTA([cliente]));
      expect(e.estado().lista?.clientes).toEqual([cliente]);
    });
  });

  describe('a lista que falhou tem como ser pedida de novo', () => {
    test('falha ao carregar: a tela fica com a falha, sem lista, e tentar de novo pede a mesma lista', async () => {
      const e = await aberta();
      e.controle.mudarBusca('yamada');
      e.controle.procurar();
      await assentar();
      await e.noAr(LISTAR).responder(vazia(502));
      expect(e.estado().lista).toBeNull();
      expect(e.estado().falha).toEqual({ chave: 'erro.indisponivel' });
      // A busca no campo mudou depois: tentar de novo repete a lista que falhou, não a digitada.
      e.controle.mudarBusca('outra coisa');
      const pedidas = e.feitos(LISTAR);
      e.controle.tentarListaDeNovo();
      await assentar();
      expect(e.feitos(LISTAR)).toBe(pedidas + 1);
      expect(e.noAr(LISTAR).corpo).toEqual({ busca: 'yamada', arquivados: false });
      expect(e.estado().falha).toBeNull();
      await e.noAr(LISTAR).responder(LISTA());
      expect(e.estado().lista?.clientes).toEqual([cliente]);
    });

    test('sem falha de lista, tentar de novo não pede nada', async () => {
      const e = await aberta();
      const pedidas = e.feitos(LISTAR);
      e.controle.tentarListaDeNovo();
      await assentar();
      expect(e.feitos(LISTAR)).toBe(pedidas);
    });
  });

  test('gravar duas vezes seguidas manda um pedido só', async () => {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'Yamada Jiro');
    e.controle.enviar();
    e.controle.enviar();
    await assentar();
    expect(e.feitos(CRIAR)).toBe(1);
  });

  test('editar manda o identificador da ficha aberta', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    await e.noAr(ABRIR).responder(json(200, ficha));
    e.controle.editar();
    e.controle.digitar('telefone', '080-0000-1111');
    e.controle.enviar();
    await assentar();
    expect(e.noAr(EDITAR).corpo).toEqual({
      id: cliente.id,
      nome: 'Yamada Taro',
      telefone: '080-0000-1111',
      observacao: '',
    });
  });

  test('a sessão cai na gravação: a tela pede entrada e o rascunho continua lá, para copiar', async () => {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'Cadastro Pela Metade');
    e.controle.enviar();
    await assentar();
    await e.noAr(CRIAR).responder(vazia(401));
    expect(e.estado().fase).toBe('ENCERRADA');
    expect(e.estado().rascunho.nome).toBe('Cadastro Pela Metade');
    expect(e.idas).toEqual([]);
  });

  test('entrar de novo é sessão nova: o rascunho some, e a lista é pedida para quem entrou', async () => {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'Cadastro Pela Metade');
    e.controle.enviar();
    await assentar();
    await e.noAr(CRIAR).responder(vazia(401));
    e.controle.entrouDeNovo();
    expect(e.controle.ler().reabrindo).toBe(true);
    await assentar();
    await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
    await e.noAr(RENOVAR).responder(RENOVADA());
    expect(e.controle.ler().reabrindo).toBe(false);
    expect(e.estado().rascunho.nome).toBe('');
    expect(e.estado().visao).toEqual({ tipo: 'LISTA' });
    await assentar();
    expect(e.feitos(LISTAR)).toBe(2);
  });

  test('o mecânico marcando arquivados não pede arquivados', async () => {
    const e = await aberta(DE_MECANICO);
    e.controle.mudarArquivados(true);
    await assentar();
    expect(e.noAr(LISTAR).corpo).toEqual({ busca: '', arquivados: false });
  });

  test('busca trocada antes de a anterior voltar: vale a última', async () => {
    const e = await aberta();
    e.controle.mudarBusca('a');
    e.controle.procurar();
    await assentar();
    const primeira = e.noAr(LISTAR);
    e.controle.mudarBusca('ab');
    e.controle.procurar();
    await assentar();
    const segunda = e.pedidos.filter((p) => p.url === LISTAR && !p.respondido).at(-1)!;
    await segunda.responder(LISTA([daOutraOficina]));
    await primeira.responder(LISTA([cliente]));
    expect(e.estado().lista?.clientes).toEqual([daOutraOficina]);
  });

  test('falha do aviso de duplicata não vai para a tela; o 401 dele encerra a sessão', async () => {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'a');
    e.controle.sairDoCampo();
    await assentar();
    await e.noAr(PARECIDOS).responder(vazia(500));
    expect(e.estado().falha).toBeNull();
    e.controle.sairDoCampo();
    await assentar();
    await e.noAr(PARECIDOS).responder(vazia(401));
    expect(e.estado().fase).toBe('ENCERRADA');
  });
});

describe('A ABA ESQUECIDA (ADR-0026) — a sessão do navegador trocada por fora desta aba', () => {
  type Ensaio = Awaited<ReturnType<typeof aberta>>;

  /** A aba com um cadastro pela metade. */
  async function comCadastroPelaMetade(): Promise<Ensaio> {
    const e = await aberta();
    e.controle.cadastrar();
    e.controle.digitar('nome', 'Digitado na Oficina A');
    e.controle.digitar('telefone', '090-1111-2222');
    return e;
  }

  /** A entrada no lugar da tela, com o digitado guardado para aparecer como texto, e mais nada. */
  const caiuComORascunho = (e: Ensaio): void => {
    const estado = e.estado();
    expect(estado.fase).toBe('ENCERRADA');
    expect(estado.sessao).toBeNull();
    expect(estado.lista).toBeNull();
    expect(estado.ocupada).toBe(false);
    expect(estado.visao).toEqual({ tipo: 'CADASTRO' });
    expect(estado.rascunho).toEqual({
      nome: 'Digitado na Oficina A',
      telefone: '090-1111-2222',
      observacao: '',
    });
    // Ficou na página: a entrada aparece no lugar da tela, não se vai para outra.
    expect(e.idas).toEqual([]);
    expect(e.controle.ler().saiu).toBe(false);
  };

  describe('todo pedido leva a marca da sessão em que a aba abriu', () => {
    test('a renovação da abertura já vai com a marca que a leitura acabou de trazer', async () => {
      const e = await aberta();
      expect(e.pedidos.map((pedido) => [pedido.url, pedido.marca])).toEqual([
        [SESSAO, null],
        [RENOVAR, MARCA_DA_ABA],
        [LISTAR, MARCA_DA_ABA],
      ]);
      expect(e.estado().sessao?.marca).toBe(MARCA_DA_ABA);
    });

    test('ficha, cadastro, edição, arquivar, desarquivar, aviso de duplicata, busca, renovação e sair: todos, sem exceção', async () => {
      const e = await aberta();
      e.controle.mudarBusca('yamada');
      e.controle.procurar();
      await assentar();
      await e.noAr(LISTAR).responder(LISTA());
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(json(200, ficha));
      e.controle.mudarArquivado(true);
      await assentar();
      await e.noAr(ARQUIVAR).responder(json(200, { ...ficha, arquivado: true }));
      e.controle.mudarArquivado(false);
      await assentar();
      await e.noAr('/api/clientes/desarquivar').responder(json(200, ficha));
      e.controle.editar();
      e.controle.digitar('telefone', '080-0000-1111');
      e.controle.enviar();
      await assentar();
      await e.noAr(EDITAR).responder(json(200, ficha));
      e.controle.voltar();
      await assentar();
      await e.noAr(LISTAR).responder(LISTA());
      e.controle.cadastrar();
      e.controle.digitar('nome', 'Yamada Jiro');
      e.controle.sairDoCampo();
      await assentar();
      await e.noAr(PARECIDOS).responder(LISTA([]));
      e.controle.enviar();
      await assentar();
      await e.noAr(CRIAR).responder(json(201, ficha));
      await (await comRenovacaoNoAr(e)).responder(RENOVADA());
      e.controle.sair();
      await assentar();
      expect(e.feitos(SAIR)).toBe(1);

      const usados = new Set(e.pedidos.map((pedido) => pedido.url));
      for (const url of [
        LISTAR,
        ABRIR,
        ARQUIVAR,
        '/api/clientes/desarquivar',
        EDITAR,
        PARECIDOS,
        CRIAR,
        RENOVAR,
        SAIR,
      ]) {
        expect(usados, url).toContain(url);
      }
      // Só a leitura da sessão não leva marca: é por ela que a aba aprende a sua.
      for (const pedido of e.pedidos) {
        expect(pedido.marca, pedido.url).toBe(pedido.url === SESSAO ? null : MARCA_DA_ABA);
      }
    });

    test('aba sem sessão não pede nada: nem gravação, nem ficha, nem aviso', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.enviar();
      await assentar();
      await e.noAr(CRIAR).responder(vazia(401));
      caiuComORascunho(e);
      const antes = e.pedidos.length;
      e.controle.enviar();
      e.controle.sairDoCampo();
      e.controle.abrirFicha(cliente);
      e.controle.mudarArquivado(true);
      e.controle.procurar();
      e.controle.sair();
      e.controle.passo();
      await assentar();
      expect(e.pedidos).toHaveLength(antes);
    });
  });

  describe('a gravação recusada', () => {
    test('a API recusa a gravação da aba esquecida: a entrada no lugar da tela, com o digitado guardado para copiar', async () => {
      const e = await comCadastroPelaMetade();
      // Por fora desta aba a sessão do navegador mudou. A aba não sabe: nada aqui a avisou.
      e.controle.enviar();
      await assentar();
      const gravacao = e.noAr(CRIAR);
      // Ela manda a marca DELA — é isso que deixa a API ver que o cookie já é de outro.
      expect(gravacao.marca).toBe(MARCA_DA_ABA);
      await gravacao.responder(json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE', correlacao: 'c-1' }));
      caiuComORascunho(e);
    });

    test('recusada, a aba não tenta de novo, não relê a sessão e não adota a de quem entrou', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.enviar();
      await assentar();
      const antes = e.pedidos.length;
      await e.noAr(CRIAR).responder(json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }));
      await assentar();
      expect(e.pedidos).toHaveLength(antes);
      expect(e.pendentes()).toEqual([]);
      caiuComORascunho(e);
    });

    test('a edição e o arquivar da aba esquecida caem do mesmo jeito', async () => {
      const e = await aberta();
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(json(200, ficha));
      e.controle.mudarArquivado(true);
      await assentar();
      expect(e.noAr(ARQUIVAR).marca).toBe(MARCA_DA_ABA);
      await e.noAr(ARQUIVAR).responder(json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }));
      expect(e.estado().fase).toBe('ENCERRADA');
      expect(e.estado().sessao).toBeNull();
    });

    test('quem entra por esta aba depois é sessão NOVA: formulário limpo, e os pedidos passam a levar a marca nova', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.enviar();
      await assentar();
      await e.noAr(CRIAR).responder(json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }));
      e.controle.entrouDeNovo();
      await assentar();
      await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
      const renovacao = e.noAr(RENOVAR);
      expect(renovacao.marca).toBe(MARCA_DE_QUEM_ENTROU);
      await renovacao.responder(RENOVADA());
      // Decidido no ADR-0026: o rascunho da aba esquecida se perde. A tela não sabe quem entrou.
      expect(e.estado().rascunho).toEqual({ nome: '', telefone: '', observacao: '' });
      expect(e.estado().visao).toEqual({ tipo: 'LISTA' });
      expect(e.noAr(LISTAR).marca).toBe(MARCA_DE_QUEM_ENTROU);
      await e.noAr(LISTAR).responder(LISTA([daOutraOficina]));
      e.controle.cadastrar();
      e.controle.digitar('nome', 'Cliente da B');
      e.controle.enviar();
      await assentar();
      expect(e.noAr(CRIAR).marca).toBe(MARCA_DE_QUEM_ENTROU);
      expect(e.noAr(CRIAR).corpo).toEqual({ nome: 'Cliente da B', telefone: '', observacao: '' });
    });
  });

  describe('a conferência: ao voltar o foco e a cada passo do relógio', () => {
    test('TODO passo lê a sessão, longe ou perto de renovar — e não empilha leitura sobre leitura', async () => {
      const e = await aberta();
      const leituras = e.feitos(SESSAO);
      e.controle.passo();
      await assentar();
      expect(e.feitos(SESSAO)).toBe(leituras + 1);
      expect(e.feitos(RENOVAR)).toBe(1);
      // Com uma no ar, os passos seguintes não pedem outra.
      e.controle.passo();
      e.controle.passo();
      await assentar();
      expect(e.feitos(SESSAO)).toBe(leituras + 1);
      await e.noAr(SESSAO).responder(DE_DONO());
      e.controle.passo();
      await assentar();
      expect(e.feitos(SESSAO)).toBe(leituras + 2);
    });

    test('a sessão do navegador é OUTRA: a aba para de mostrar lista, ficha e papel, sem ninguém tocar nela', async () => {
      const e = await aberta();
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(json(200, ficha));
      // A ficha pede os veículos do cliente (DOC-02 §6).
      await e.noAr('/api/veiculos/listar').responder(json(200, { veiculos: [], cortada: false }));
      expect(JSON.stringify(e.estado())).toContain('Yamada');

      e.controle.passo();
      await assentar();
      await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
      expect(e.estado().fase).toBe('ENCERRADA');
      expect(e.estado().sessao).toBeNull();
      expect(e.estado().lista).toBeNull();
      expect(e.idas).toEqual([]);
      // O papel de quem entrou não entrou na aba: nada da sessão dele foi adotado.
      expect(e.pendentes()).toEqual([]);
    });

    test('com um cadastro pela metade, a conferência derruba a sessão e o digitado fica guardado para copiar', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.passo();
      await assentar();
      await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
      caiuComORascunho(e);
    });

    test('a mesma sessão: nada muda — nem a tela, nem o rascunho, nem o papel', async () => {
      const e = await comCadastroPelaMetade();
      const antes = e.estado();
      e.controle.passo();
      await assentar();
      // A conferência não é releitura de papel: o que ela traz além da marca não entra na tela.
      await e.noAr(SESSAO).responder(sessaoDe('mecanico', MARCA_DA_ABA));
      expect(e.estado()).toBe(antes);
    });

    test('ninguém no navegador (saíram em outra aba): a aba também cai, com o digitado guardado', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.passo();
      await assentar();
      await e.noAr(SESSAO).responder(vazia(401));
      caiuComORascunho(e);
    });

    test('leitura que não respondeu, ou que veio torta, não derruba ninguém', async () => {
      const e = await comCadastroPelaMetade();
      for (const responder of [
        (pedido: NoAr) => pedido.falhar(),
        (pedido: NoAr) => pedido.responder(vazia(502)),
        (pedido: NoAr) => pedido.responder(json(200, { idioma: 'pt-BR', papel: 'dono' })),
      ]) {
        e.controle.passo();
        await assentar();
        await responder(e.noAr(SESSAO));
        expect(e.estado().fase).toBe('ABERTA');
        expect(e.estado().rascunho.nome).toBe('Digitado na Oficina A');
      }
    });

    test('a conferência acontece mesmo com uma renovação no ar, e a renovação velha não ressuscita a sessão', async () => {
      const e = await aberta();
      e.avancar(11 * MIN);
      e.controle.passo();
      await assentar();
      const conferencia = e.noAr(SESSAO);
      const renovacao = e.noAr(RENOVAR);
      await conferencia.responder(DE_QUEM_ENTROU());
      expect(e.estado().fase).toBe('ENCERRADA');
      await renovacao.responder(RENOVADA());
      expect(e.estado().fase).toBe('ENCERRADA');
      expect(e.estado().sessao).toBeNull();
    });

    test('conferência pedida numa sessão e respondida na seguinte não derruba a de quem entrou por esta aba', async () => {
      const e = await aberta();
      e.controle.passo();
      await assentar();
      const atrasada = e.noAr(SESSAO);
      // A sessão cai por outro pedido e alguém entra por esta aba, com a conferência ainda no ar.
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(vazia(401));
      e.controle.entrouDeNovo();
      await assentar();
      const leituras = e.pedidos.filter((pedido) => pedido.url === SESSAO && !pedido.respondido);
      expect(leituras).toHaveLength(2);
      await leituras.at(-1)!.responder(DE_QUEM_ENTROU());
      await e.noAr(RENOVAR).responder(RENOVADA());
      expect(e.estado().sessao?.marca).toBe(MARCA_DE_QUEM_ENTROU);

      // A resposta velha diz que NÃO HÁ sessão — era verdade quando foi pedida, para a sessão
      // de antes. Não é por ela que a sessão de quem entrou cai.
      await atrasada.responder(vazia(401));
      expect(e.estado().fase).toBe('ABERTA');
      expect(e.estado().sessao?.marca).toBe(MARCA_DE_QUEM_ENTROU);
    });

    test('conferência velha que traz a marca de quem entrou também não derruba: para ela, "outra" era essa', async () => {
      const e = await aberta();
      e.controle.passo();
      await assentar();
      const atrasada = e.noAr(SESSAO);
      e.controle.abrirFicha(cliente);
      await assentar();
      await e.noAr(ABRIR).responder(vazia(401));
      e.controle.entrouDeNovo();
      await assentar();
      const leituras = e.pedidos.filter((pedido) => pedido.url === SESSAO && !pedido.respondido);
      await leituras.at(-1)!.responder(DE_QUEM_ENTROU());
      await e.noAr(RENOVAR).responder(RENOVADA());

      // Comparada com a marca da sessão ANTIGA, a de quem entrou é "outra". A comparação não
      // pode valer para a sessão nova.
      await atrasada.responder(DE_QUEM_ENTROU());
      expect(e.estado().fase).toBe('ABERTA');
      expect(e.estado().sessao?.marca).toBe(MARCA_DE_QUEM_ENTROU);
    });
  });

  describe('NENHUMA JANELA: quem decide a gravação é o pedido, nunca a conferência', () => {
    test('a conferência acabou de dizer que a sessão é a mesma — e a API recusa a gravação: vale a recusa', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.passo();
      await assentar();
      await e.noAr(SESSAO).responder(DE_DONO());
      expect(e.estado().fase).toBe('ABERTA');
      // Entre a conferência e o toque em Gravar, a sessão do navegador foi trocada.
      e.controle.enviar();
      await assentar();
      const gravacao = e.noAr(CRIAR);
      expect(gravacao.marca).toBe(MARCA_DA_ABA);
      await gravacao.responder(json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }));
      caiuComORascunho(e);
    });

    test('a gravação NÃO espera a conferência: sai na hora, com a conferência ainda no ar, e nenhuma leitura é feita antes dela', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.passo();
      await assentar();
      const conferencia = e.noAr(SESSAO);
      const leituras = e.feitos(SESSAO);
      e.controle.enviar();
      await assentar();
      // O pedido de gravar já está na rede, e não houve leitura nova "para conferir antes".
      expect(e.feitos(CRIAR)).toBe(1);
      expect(e.feitos(SESSAO)).toBe(leituras);
      expect(e.noAr(CRIAR).marca).toBe(MARCA_DA_ABA);
      // A API aceitou — o cookie daquele pedido era o da aba —, e a ficha abre.
      await e.noAr(CRIAR).responder(json(201, ficha));
      expect(e.estado().visao).toEqual({ tipo: 'FICHA', ficha });
      await conferencia.responder(DE_DONO());
      expect(e.estado().fase).toBe('ABERTA');
    });

    test('sem conferência nenhuma antes, a gravação sai do mesmo jeito: enviar faz UM pedido, o de gravar', async () => {
      const e = await comCadastroPelaMetade();
      const antes = e.pedidos.length;
      e.controle.enviar();
      await assentar();
      expect(e.pedidos.slice(antes).map((pedido) => pedido.url)).toEqual([CRIAR]);
    });

    test('a conferência diz "trocada" com a gravação no ar: a aba cai, e a resposta da gravação, venha qual vier, não reabre nada', async () => {
      for (const resposta of [
        () => json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }),
        () => json(201, ficha),
      ]) {
        const e = await comCadastroPelaMetade();
        e.controle.enviar();
        await assentar();
        e.controle.passo();
        await assentar();
        await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
        caiuComORascunho(e);
        await e.noAr(CRIAR).responder(resposta());
        caiuComORascunho(e);
      }
    });
  });

  describe('reler a sessão nunca adota a de quem entrou depois', () => {
    /** O dono da A, na aba esquecida, toca em arquivar; o cookie já é do mecânico da B. */
    async function recusaPorPermissao(): Promise<Ensaio> {
      const e = await comCadastroPelaMetade();
      e.controle.sairDoCampo();
      await assentar();
      await e.noAr(PARECIDOS).responder(LISTA([]));
      e.controle.enviar();
      await assentar();
      // Recusa por permissão faz a tela reler a sessão, para atualizar o papel.
      await e.noAr(CRIAR).responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
      return e;
    }

    test('a releitura de papel acha OUTRA sessão: a aba cai com o digitado guardado, e NÃO renova a sessão do outro', async () => {
      const e = await recusaPorPermissao();
      const renovacoes = e.feitos(RENOVAR);
      await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());
      caiuComORascunho(e);
      // Nenhuma renovação: a aba não mexe no cookie de quem entrou, nem com a marca dele.
      expect(e.feitos(RENOVAR)).toBe(renovacoes);
      expect(e.pedidos.filter((pedido) => pedido.marca === MARCA_DE_QUEM_ENTROU)).toEqual([]);
    });

    test('a releitura acha a MESMA sessão com outro papel: atualiza o papel e mantém a tela — o caso para que ela existe', async () => {
      const e = await recusaPorPermissao();
      await e.noAr(SESSAO).responder(sessaoDe('mecanico', MARCA_DA_ABA));
      const renovacao = e.noAr(RENOVAR);
      expect(renovacao.marca).toBe(MARCA_DA_ABA);
      await renovacao.responder(RENOVADA());
      expect(e.estado().fase).toBe('ABERTA');
      expect(e.estado().sessao?.papel).toBe('mecanico');
      expect(e.estado().sessao?.marca).toBe(MARCA_DA_ABA);
      expect(e.estado().rascunho.nome).toBe('Digitado na Oficina A');
    });

    test('releitura pedida numa sessão e respondida na seguinte não entra', async () => {
      const e = await recusaPorPermissao();
      const atrasada = e.noAr(SESSAO);
      // A sessão cai pelo relógio e alguém entra por esta aba.
      e.avancar(16 * MIN);
      e.controle.passo();
      await assentar();
      expect(e.estado().fase).toBe('ENCERRADA');
      e.controle.entrouDeNovo();
      await assentar();
      const leituras = e.pedidos.filter((pedido) => pedido.url === SESSAO && !pedido.respondido);
      await leituras.at(-1)!.responder(DE_QUEM_ENTROU());
      const renovacoes = e.pedidos.filter((p) => p.url === RENOVAR && !p.respondido);
      await renovacoes.at(-1)!.responder(RENOVADA());
      expect(e.estado().sessao?.marca).toBe(MARCA_DE_QUEM_ENTROU);

      // A releitura velha esperava a marca da sessão ANTIGA: para ela, a de quem entrou é
      // "trocada". Não é por isso que a sessão nova cai.
      await atrasada.responder(DE_QUEM_ENTROU());
      await assentar();
      expect(e.estado().fase).toBe('ABERTA');
      expect(e.estado().sessao?.marca).toBe(MARCA_DE_QUEM_ENTROU);
      expect(e.estado().sessao?.papel).toBe('mecanico');
      // E a releitura velha não renovou nada: só a lista de quem entrou continua no ar.
      expect(e.pendentes()).toEqual([LISTAR]);
    });

    test('releitura velha que ainda acha a sessão antiga, e a renova, também não entra na seguinte', async () => {
      const e = await recusaPorPermissao();
      const atrasada = e.noAr(SESSAO);
      e.avancar(16 * MIN);
      e.controle.passo();
      await assentar();
      e.controle.entrouDeNovo();
      await assentar();
      const leituras = e.pedidos.filter((pedido) => pedido.url === SESSAO && !pedido.respondido);
      await leituras.at(-1)!.responder(DE_QUEM_ENTROU());
      await e.noAr(RENOVAR).responder(RENOVADA());
      await e.noAr(LISTAR).responder(LISTA([daOutraOficina]));
      const daNova = e.estado();

      await atrasada.responder(DE_DONO());
      // A releitura velha segue até renovar, com a marca DELA — que a API recusaria. Mesmo que
      // respondesse aceitando, a sessão que ela montou não é a desta tela.
      const renovacaoVelha = e.noAr(RENOVAR);
      expect(renovacaoVelha.marca).toBe(MARCA_DA_ABA);
      await renovacaoVelha.responder(RENOVADA());
      expect(e.estado()).toBe(daNova);
    });
  });

  describe('sair, na aba esquecida', () => {
    test('a API recusa a saída e a sessão do navegador é de outro: ninguém é deslogado, a aba fica sem nada na tela e NÃO vai para a página de entrada dizendo que saiu', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.sair();
      await assentar();
      const saida = e.noAr(SAIR);
      expect(saida.marca).toBe(MARCA_DA_ABA);
      await saida.responder(json(401, { codigo: 'SEG_SESSAO_NAO_CONFERE' }));
      await e.noAr(SESSAO).responder(DE_QUEM_ENTROU());

      // Quem tocou em Sair escolheu largar o que digitava (ADR-0025): nada fica à vista.
      expect(e.estado()).toEqual({ ...ESTADO_INICIAL, fase: 'ENCERRADA' });
      expect(e.idas).toEqual([]);
      expect(e.controle.ler().saiu).toBe(false);
      expect(e.controle.ler().saindo).toBe(false);
      expect(e.feitos(SAIR)).toBe(1);
      expect(e.pendentes()).toEqual([]);
    });

    test('a conferência no ar quando se toca em Sair não põe o rascunho na tela no meio da saída', async () => {
      const e = await comCadastroPelaMetade();
      e.controle.passo();
      await assentar();
      const conferencia = e.noAr(SESSAO);
      e.controle.sair();
      await assentar();
      await e.noAr(SAIR).responder(vazia(204));
      // A conferência velha volta 401 — o cookie acabou de ser apagado pela saída.
      await conferencia.responder(vazia(401));
      expect(e.estado().fase).toBe('ABERTA');
      await e.noAr(SESSAO).responder(vazia(401));
      expect(e.estado()).toEqual({ ...ESTADO_INICIAL, fase: 'ENCERRADA' });
      expect(e.idas).toEqual(['/entrar']);
    });

    test('com a saída pedida, o passo do relógio não começa conferência', async () => {
      const e = await aberta();
      e.controle.sair();
      await assentar();
      const leituras = e.feitos(SESSAO);
      e.controle.passo();
      await assentar();
      expect(e.feitos(SESSAO)).toBe(leituras);
    });
  });
});
