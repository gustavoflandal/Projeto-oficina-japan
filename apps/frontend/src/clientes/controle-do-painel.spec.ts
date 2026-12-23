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

const RENOVADA = (): Response => json(200, { expiraEmSegundos: 900 });
const DE_DONO = (): Response =>
  json(200, { idioma: 'pt-BR', papel: 'dono', terminaEmSegundos: 43_200 });
const DE_MECANICO = (): Response =>
  json(200, { idioma: 'pt-BR', papel: 'mecanico', terminaEmSegundos: 43_200 });
const LISTA = (clientes: readonly Cliente[] = [cliente]): Response =>
  json(200, { clientes, cortada: false });

interface NoAr {
  readonly url: string;
  readonly corpo: unknown;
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
  await e.noAr(RENOVAR).responder(RENOVADA());
  await e.noAr(SESSAO).responder(sessao());
  await e.noAr(LISTAR).responder(lista());
  expect(e.estado().fase).toBe('ABERTA');
  expect(e.pendentes()).toEqual([]);
  return e;
}

/** Leva o relógio para dentro da janela de renovação e dá o passo: a renovação fica no ar. */
async function comRenovacaoNoAr(e: Awaited<ReturnType<typeof aberta>>): Promise<NoAr> {
  e.avancar(11 * MIN);
  e.controle.passo();
  await assentar();
  return e.noAr(RENOVAR);
}

describe('abrir a tela', () => {
  test('renova, lê a sessão e pede a lista; a tela abre com o papel de quem entrou', async () => {
    const e = await aberta(DE_MECANICO);
    expect(e.pedidos.map((pedido) => pedido.url)).toEqual([RENOVAR, SESSAO, LISTAR]);
    expect(e.estado().sessao?.papel).toBe('mecanico');
    expect(e.estado().lista?.clientes).toEqual([cliente]);
    expect(e.controle.ler().agora).toBe(T0);
  });

  test('sem sessão: vai para a entrada, e nada é pedido além da renovação', async () => {
    const e = ensaio();
    e.controle.iniciar();
    await assentar();
    await e.noAr(RENOVAR).responder(vazia(401));
    expect(e.idas).toEqual(['/entrar']);
    expect(e.feitos(SESSAO)).toBe(0);
    expect(e.feitos(LISTAR)).toBe(0);
  });

  test('iniciar duas vezes — o React em modo estrito faz isso — abre uma vez só', async () => {
    const e = ensaio();
    e.controle.iniciar();
    e.controle.iniciar();
    await assentar();
    expect(e.feitos(RENOVAR)).toBe(1);
  });

  test('indisponível, e tentar de novo', async () => {
    const e = ensaio();
    e.controle.iniciar();
    await assentar();
    await e.noAr(RENOVAR).responder(vazia(502));
    expect(e.estado().fase).toBe('INDISPONIVEL');
    e.controle.tentarAbrirDeNovo();
    await assentar();
    await e.noAr(RENOVAR).responder(RENOVADA());
    await e.noAr(SESSAO).responder(DE_DONO());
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
    // A recusa por permissão fez a tela reler a sessão: há uma renovação no ar.
    const releitura = e.noAr(RENOVAR);

    e.controle.sair();
    await assentar();
    expect(e.feitos(SAIR)).toBe(0);

    await releitura.responder(RENOVADA());
    await e.noAr(SESSAO).responder(DE_DONO());
    expect(e.feitos(SAIR)).toBe(1);
  });

  test('com a saída pedida, recusa por permissão NÃO dispara releitura', async () => {
    const e = await aberta();
    e.controle.abrirFicha(cliente);
    await assentar();
    e.controle.sair();
    await assentar();
    const renovacoesAntes = e.feitos(RENOVAR);
    await e.noAr(ABRIR).responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
    expect(e.feitos(RENOVAR)).toBe(renovacoesAntes);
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
    await e.noAr(RENOVAR).responder(RENOVADA());
    await e.noAr(SESSAO).responder(DE_MECANICO());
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
    const novas = e.pedidos.filter((pedido) => pedido.url === RENOVAR && !pedido.respondido);
    await novas.at(-1)!.responder(RENOVADA());
    await e.noAr(SESSAO).responder(DE_MECANICO());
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
    const novas = e.pedidos.filter((pedido) => pedido.url === RENOVAR && !pedido.respondido);
    await novas.at(-1)!.responder(RENOVADA());
    await e.noAr(SESSAO).responder(DE_MECANICO());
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

    // Recusa por permissão faria a tela reler a sessão — e reler RENOVA o cookie de quem estiver
    // no navegador, com a entrada na tela e ninguém tendo entrado.
    await atrasada.responder(json(403, { codigo: 'SEG_SEM_PERMISSAO' }));
    expect(e.feitos(RENOVAR)).toBe(renovacoes);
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
    await e.noAr(RENOVAR).responder(RENOVADA());
    await e.noAr(SESSAO).responder(DE_MECANICO());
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
