/**
 * A orquestração da tela de clientes: liga o estado (`estado-do-painel.ts`) aos pedidos, ao
 * relógio e à navegação. Não é React: é um objeto comum, com a rede, o relógio e a navegação
 * injetados, para que a ORDEM das coisas tenha teste (`controle-do-painel.spec.ts`). O componente
 * (`app/clientes/painel-de-clientes.tsx`) só assina, desenha e repassa cliques.
 *
 * Mora aqui, e não no componente, porque três remédios desta tela são sobre ordem, e remédio de
 * ordem sem teste some na primeira arrumação sem que nada reclame:
 *
 * CORRIDA 1 — a renovação que desfaz a saída. A tela renova o token sozinha. Uma renovação pedida
 *   um instante antes de sair e respondida depois grava um cookie novo por cima do que a saída
 *   apagou: a tela diria "saiu" com a sessão aberta na máquina do balcão. Por isso `sair`:
 *   (a) marca `saindoAgora`, e com ela nenhuma renovação nova começa — nem a do relógio, nem a
 *       releitura de papel, que também renova;
 *   (b) ESPERA a renovação que estiver no ar (`renovando`) antes de pedir a saída;
 *   (c) confere, lendo a sessão, que não sobrou nenhuma (`sessao/sair.ts`).
 *
 * CORRIDA 3 — a resposta de uma sessão na tela da seguinte. Pedido feito pelo dono e respondido
 *   depois de a sessão cair e o mecânico entrar pintaria na tela dele o que foi pedido como dono.
 *   Todo pedido guarda a `geracao` em que saiu (`nestaSessao`), e a resposta só entra se a geração
 *   ainda for a mesma. A geração muda toda vez que a sessão deixa de estar aberta.
 *
 * A ABA ESQUECIDA (ADR-0026) — a sessão do navegador trocada por fora da aba. Alguém sai e outra
 *   pessoa entra em OUTRA aba; esta não lê o cookie, que é `HttpOnly`, e não fica sabendo. O
 *   navegador mandaria o cookie novo com o que foi digitado aqui: o cadastro de uma oficina gravado
 *   na outra. A aba guarda a MARCA da sessão em que abriu (`sessao.marca`), e:
 *   (a) TODO pedido daqui leva a marca (`daAba`). Quem decide é a API, no próprio pedido que
 *       grava: marca que não é a do cookie é 401, que aqui é sessão encerrada — a entrada no lugar
 *       da tela, com o digitado à vista como texto. NÃO há "conferir e depois gravar": entre os
 *       dois caberia a troca, e a conferência abaixo nunca libera nem segura gravação nenhuma;
 *   (b) a cada passo do relógio, e ao voltar o foco (o componente chama `passo`), a aba LÊ a
 *       sessão e compara a marca (`conferir`). É só para parar de MOSTRAR lista, ficha e papel
 *       antes de alguém tocar nela;
 *   (c) a marca de uma sessão aberta nunca é trocada: reler a sessão (recusa por permissão) com
 *       outra marca não a adota, e não renova a sessão do outro (`abrirSessao` com a marca da aba,
 *       e o item 5 de `estado-do-painel.ts`).
 *
 * Sessão (ADR-0021): a aba abre do zero — lê idioma, papel, fim e marca da sessão, e renova; sem
 * sessão, vai para a entrada. Falha do caminho na renovação não desloga ninguém. Quando a sessão cai, o
 * estado guarda o rascunho para a tela mostrá-lo junto da entrada, e a sessão nova começa limpa.
 *
 * O VEÍCULO tem os pedidos dele em `veiculos/controle-de-veiculos.ts`, que recebe daqui o que é de
 * sessão — a marca, a geração, o tratamento da falha — e não tem nenhum dos três próprio.
 *
 * Sair tira o cookie deste navegador e não invalida o token: a sessão não tem registro no servidor
 * (LACUNA-017). Outras abas não são avisadas na hora: descobrem ao conferir (item b acima).
 */
import { criarControleDeVeiculos, type ControleDeVeiculos } from '../veiculos/controle-de-veiculos';
import type { CampoDoVeiculo } from '../veiculos/veiculos';
import { renovarSessao } from '../entrada/renovar';
import { abrirSessao, lerSessao, type DependenciasDaSessao } from '../sessao/ler-sessao';
import { sairEConferir } from '../sessao/sair';
import { estadoDaSessao, precisaRenovar } from '../sessao/vigia-da-sessao';
import {
  abrirCliente,
  arquivarCliente,
  clientesParecidos,
  criarCliente,
  desarquivarCliente,
  editarCliente,
  listarClientes,
  type CampoDoCliente,
  type Cliente,
  type DependenciasDeCliente,
  type Falha,
  type ResultadoDaFicha,
} from './clientes';
import {
  ehRecusaDePermissao,
  estadoInicial,
  falhaDe,
  reduzir,
  type EstadoDoPainel,
  type Evento,
  type Tela,
} from './estado-do-painel';

/** Para onde a tela vai quando não há sessão, e depois de sair. */
export const ENTRADA = '/entrar';

export interface DependenciasDoControle extends DependenciasDaSessao {
  /**
   * Troca a página por outra, no lugar desta — carga inteira, sem deixar esta no histórico. Nada
   * do que estava na memória da aba sobra, e "voltar" não traz a lista de volta.
   */
  readonly irPara: (destino: string) => void;
  /** A tela da página. Sem valor padrão. */
  readonly tela: Tela;
}

/** O que o componente desenha. Um objeto novo a cada mudança, o mesmo enquanto nada muda. */
export interface VisaoDoControle {
  readonly estado: EstadoDoPainel;
  /** O instante do último passo do relógio. Nulo até a sessão abrir. */
  readonly agora: number | null;
  /** A entrada foi aceita depois de a sessão cair, e a sessão nova está sendo lida. */
  readonly reabrindo: boolean;
  /** O pedido de sair está em andamento. */
  readonly saindo: boolean;
  /** A saída foi conferida, e a página está a caminho da entrada. */
  readonly saiu: boolean;
}

export interface ControleDoPainel {
  ler(): VisaoDoControle;
  assinar(ouvinte: () => void): () => void;
  /** Abre a sessão. Chamar de novo com a abertura no ar não faz nada. */
  iniciar(): void;
  tentarAbrirDeNovo(): void;
  /**
   * Um passo do relógio da sessão: avisa do teto, renova o token, percebe quando acabou — e
   * confere se a sessão do navegador ainda é a desta aba (ADR-0026). O componente o chama no
   * temporizador e toda vez que a aba volta a ser vista ou ganha o foco.
   */
  passo(): void;
  /** A entrada foi aceita depois de a sessão cair: é sessão nova. */
  entrouDeNovo(): void;
  sair(): void;
  mudarBusca(texto: string): void;
  procurar(): void;
  verTodos(): void;
  /** A lista não veio: pede de novo a mesma — a busca aplicada, não a que está no campo. */
  tentarListaDeNovo(): void;
  mudarArquivados(incluir: boolean): void;
  abrirFicha(cliente: Cliente): void;
  cadastrar(): void;
  editar(): void;
  digitar(campo: CampoDoCliente, valor: string): void;
  /** RN-02-011: confere quem já existe com o que está digitado. Aviso; nunca impede gravar. */
  sairDoCampo(): void;
  enviar(): void;
  mudarArquivado(arquivar: boolean): void;
  voltar(): void;
  /** As ações do cadastro de veículo. */
  readonly veiculos: ControleDeVeiculos;
}

export function criarControleDoPainel(dependencias: DependenciasDoControle): ControleDoPainel {
  let visao: VisaoDoControle = {
    estado: estadoInicial(dependencias.tela),
    agora: null,
    reabrindo: false,
    saindo: false,
    saiu: false,
  };
  const ouvintes = new Set<() => void>();

  /** A renovação no ar, se houver — a do relógio ou a releitura de papel. Sair espera por ela. */
  let renovando: Promise<void> | null = null;
  /** O usuário pediu para sair: nenhuma renovação nova começa. */
  let saindoAgora = false;
  /** A abertura da sessão está no ar. */
  let abrindo = false;
  /** Uma conferência da marca está no ar (ADR-0026): não se empilha outra. */
  let conferindo = false;
  /**
   * Muda toda vez que a sessão deixa de estar aberta. Resposta de pedido feito numa sessão não
   * entra na tela da seguinte, ainda que a seguinte já esteja aberta quando ela chega.
   */
  let geracao = 0;
  let pedidoDaLista = 0;
  /** Para que lista há um pedido no ar: geração, busca e arquivados. Nulo: nenhum. */
  let listaNoAr: string | null = null;
  let pedidoDeParecidos = 0;

  function mudar(parte: Partial<VisaoDoControle>): void {
    visao = { ...visao, ...parte };
    for (const ouvinte of [...ouvintes]) ouvinte();
  }

  function despachar(evento: Evento): void {
    const antes = visao.estado;
    const estado = reduzir(antes, evento);
    if (antes.fase === 'ABERTA' && estado.fase !== 'ABERTA') geracao += 1;
    // Uma gravação voltou: a lista que estiver no ar foi pedida ANTES dela, e mostraria o cliente
    // como era — sem o cadastrado, com o nome antigo, ativo depois de arquivado. Ela deixa de ser
    // a lista da tela: a resposta é descartada, e a volta à lista pede outra.
    // Gravação de veículo muda a contagem de veículos da lista de clientes: vale o mesmo.
    if (
      evento.tipo === 'FICHA_CHEGOU' ||
      (evento.tipo === 'VEICULOS' && evento.evento.tipo === 'FICHA_CHEGOU')
    ) {
      pedidoDaLista += 1;
      listaNoAr = null;
    }
    // Q-M1: o papel mudou com a sessão aberta. O que foi pedido antes pode voltar na forma do
    // papel antigo — com nome de cliente arquivado (ADR-0027) — e não entra.
    if (
      antes.sessao !== null &&
      estado.sessao !== null &&
      antes.sessao.papel !== estado.sessao.papel
    ) {
      veiculos.descartarPedidos();
    }
    mudar({ estado });
    pedirListaSeFaltar(evento.tipo === 'LISTA_PEDIDA');
    veiculos.pedirSeFaltar(evento);
  }

  /** Devolve um teste: "a sessão em que este pedido saiu ainda é a da tela?" (corrida 3). */
  function nestaSessao(): () => boolean {
    const doPedido = geracao;
    return () => doPedido === geracao;
  }

  /**
   * Com o que um pedido de dado desta aba sai: a rede e a MARCA da sessão em que a aba abriu
   * (ADR-0026). Nulo sem sessão aberta: aba sem sessão não pede nada. A marca é lida do estado na
   * hora do pedido, e o estado nunca a troca numa sessão aberta.
   */
  function daAba(): DependenciasDeCliente | null {
    const { fase, sessao } = visao.estado;
    if (fase !== 'ABERTA' || sessao === null) return null;
    return { buscar: dependencias.buscar, marca: sessao.marca };
  }

  /**
   * ADR-0026, item (b) do cabeçalho: lê a sessão do navegador e compara com a da aba. Marca
   * diferente — outra pessoa entrou por fora — ou sessão nenhuma: a desta aba acabou, e a tela
   * para de mostrar o que é dela. Leitura que não respondeu não derruba ninguém.
   *
   * Ler não renova cookie, então não entra na corrida 1. E NÃO é guarda de gravação: nenhuma
   * gravação espera por isto nem é liberada por isto. Quem recusa a gravação é a API.
   */
  function conferir(): void {
    const { estado } = visao;
    if (estado.fase !== 'ABERTA' || estado.sessao === null) return;
    // Com a saída pedida, quem lê a sessão e decide é a própria saída.
    if (conferindo || saindoAgora) return;
    const { marca } = estado.sessao;
    const aindaVale = nestaSessao();
    conferindo = true;
    void lerSessao(dependencias)
      .then((lida) => {
        if (!aindaVale() || saindoAgora) return;
        const outra = lida.situacao === 'LIDA' && lida.marca !== marca;
        if (outra || lida.situacao === 'ENCERRADA') despachar({ tipo: 'SESSAO_ENCERRADA' });
      })
      .finally(() => {
        conferindo = false;
      });
  }

  /** A lista é pedida quando a tela está nela, com sessão, sem lista em memória e sem falha. */
  function pedirListaSeFaltar(pedidaAgora: boolean): void {
    const { estado } = visao;
    const aba = daAba();
    const falta =
      aba !== null &&
      estado.tela === 'CLIENTES' &&
      estado.visao.tipo === 'LISTA' &&
      estado.lista === null &&
      estado.falha === null;
    if (!falta) return;
    const { buscaAplicada, incluirArquivados } = estado;
    const chave = JSON.stringify([geracao, buscaAplicada, incluirArquivados]);
    // Já há um pedido no ar para exatamente esta lista, e ninguém pediu de novo.
    if (listaNoAr === chave && !pedidaAgora) return;
    pedidoDaLista += 1;
    const pedido = pedidoDaLista;
    listaNoAr = chave;
    const aindaVale = nestaSessao();
    void listarClientes({ busca: buscaAplicada, arquivados: incluirArquivados }, aba).then(
      (resultado) => {
        // Resposta de um pedido que já foi trocado por outro não é a lista da tela.
        if (pedido !== pedidoDaLista) return;
        listaNoAr = null;
        if (!aindaVale()) return;
        if (resultado.situacao === 'OK') {
          despachar({
            tipo: 'LISTA_CHEGOU',
            clientes: resultado.clientes,
            cortada: resultado.cortada,
          });
        } else {
          tratar(resultado);
        }
      },
    );
  }

  /** O que fazer com um pedido que não deu certo. Só o 401 encerra a sessão. */
  function tratar(falha: Falha<CampoDoCliente | CampoDoVeiculo>): void {
    if (falha.situacao === 'SESSAO_ENCERRADA') {
      despachar({ tipo: 'SESSAO_ENCERRADA' });
      return;
    }
    despachar({ tipo: 'FALHOU', falha: falhaDe(falha) });
    // Recusa por permissão diz que o papel que a tela conhece pode estar velho: lê de novo, para
    // parar de oferecer o que o usuário não pode mais fazer. Reler RENOVA o cookie: não começa
    // com a saída pedida, e a saída espera por ela (corrida 1).
    if (!ehRecusaDePermissao(falha) || saindoAgora || renovando !== null) return;
    const { sessao } = visao.estado;
    if (visao.estado.fase !== 'ABERTA' || sessao === null) return;
    // Relê COM a marca da aba (ADR-0026): se a sessão do navegador for outra, a releitura não a
    // adota nem a renova — a desta aba acabou. E a resposta só entra na sessão em que foi pedida.
    const aindaVale = nestaSessao();
    renovando = abrirSessao(dependencias, sessao.marca)
      .then((aberta) => {
        if (!aindaVale()) return;
        if (aberta.situacao === 'ABERTA') {
          despachar({ tipo: 'SESSAO_ABERTA', sessao: aberta.sessao });
        }
        if (aberta.situacao === 'ENCERRADA' || aberta.situacao === 'TROCADA') {
          despachar({ tipo: 'SESSAO_ENCERRADA' });
        }
      })
      .finally(() => {
        renovando = null;
      });
  }

  /** Para a resposta de uma gravação. Chame ANTES de pedir: guarda de que sessão o pedido saiu. */
  function receberFicha(): (resultado: ResultadoDaFicha) => void {
    const aindaVale = nestaSessao();
    return (resultado) => {
      if (!aindaVale()) return;
      if (resultado.situacao === 'OK') despachar({ tipo: 'FICHA_CHEGOU', ficha: resultado.ficha });
      else tratar(resultado);
    };
  }

  function iniciar(): void {
    if (abrindo || visao.estado.fase !== 'ABRINDO') return;
    abrindo = true;
    // Aba que não tem sessão: aceita a que o navegador tiver, e guarda a marca dela.
    void abrirSessao(dependencias, null)
      .then((aberta) => {
        if (aberta.situacao === 'ABERTA') {
          mudar({ agora: dependencias.agora() });
          despachar({ tipo: 'SESSAO_ABERTA', sessao: aberta.sessao });
        } else if (aberta.situacao === 'ENCERRADA') {
          // Nada foi digitado ainda nesta aba: não há rascunho a mostrar.
          dependencias.irPara(ENTRADA);
        } else {
          despachar({ tipo: 'SESSAO_INDISPONIVEL' });
        }
      })
      .finally(() => {
        abrindo = false;
      });
  }

  const veiculos = criarControleDeVeiculos({
    ler: () => visao.estado,
    despachar,
    daAba,
    nestaSessao,
    tratar,
    reabrirCliente,
  });

  /** A ficha do cliente pode ter ficado velha enquanto se estava num veículo dele. */
  function reabrirCliente(): void {
    const aba = daAba();
    const { visao: tela } = visao.estado;
    if (aba === null || tela.tipo !== 'FICHA') return;
    const aindaVale = nestaSessao();
    void abrirCliente(tela.ficha.id, aba).then((resultado) => {
      // Só se a tela continua na mesma ficha.
      if (!aindaVale() || visao.estado.tela !== 'CLIENTES' || visao.estado.visao !== tela) return;
      if (resultado.situacao === 'OK') despachar({ tipo: 'FICHA_ABERTA', ficha: resultado.ficha });
      else tratar(resultado);
    });
  }

  return {
    veiculos,

    ler: () => visao,

    assinar(ouvinte) {
      ouvintes.add(ouvinte);
      return () => void ouvintes.delete(ouvinte);
    },

    iniciar,

    tentarAbrirDeNovo() {
      despachar({ tipo: 'ABRINDO_DE_NOVO' });
      iniciar();
    },

    passo() {
      const { estado } = visao;
      if (estado.fase !== 'ABERTA' || estado.sessao === null) return;
      const instante = dependencias.agora();
      mudar({ agora: instante });
      if (estadoDaSessao(estado.sessao, instante).tipo === 'ENCERRADA') {
        despachar({ tipo: 'SESSAO_ENCERRADA' });
        return;
      }
      // ADR-0026: a sessão do navegador ainda é a desta aba? Antes dos retornos abaixo, para
      // acontecer em TODO passo, haja ou não o que renovar.
      conferir();
      // Corrida 1: com a saída pedida, ou com uma renovação no ar, nenhuma renovação começa.
      if (saindoAgora || renovando !== null) return;
      if (!precisaRenovar(estado.sessao, instante)) return;
      const aindaVale = nestaSessao();
      renovando = renovarSessao(dependencias, estado.sessao.marca)
        .then((renovada) => {
          if (!aindaVale()) return;
          if (renovada.situacao === 'RENOVADA') {
            despachar({ tipo: 'PRAZO_RENOVADO', expiraEm: renovada.expiraEm });
          } else if (renovada.situacao === 'ENCERRADA') {
            despachar({ tipo: 'SESSAO_ENCERRADA' });
          }
          // Indisponível: não desloga. O próximo passo tenta de novo, enquanto o prazo valer.
        })
        .finally(() => {
          renovando = null;
        });
    },

    entrouDeNovo() {
      mudar({ reabrindo: true });
      // Sessão nova nesta aba, com a marca dela. A anterior já tinha acabado.
      void abrirSessao(dependencias, null)
        .then((aberta) => {
          if (aberta.situacao !== 'ABERTA') return;
          mudar({ agora: dependencias.agora() });
          despachar({ tipo: 'SESSAO_ABERTA', sessao: aberta.sessao });
        })
        .finally(() => mudar({ reabrindo: false }));
    },

    /**
     * Sair. Para de renovar, espera a renovação no ar, sai e confere. Só com a saída conferida o
     * estado é limpo e a página vai para a entrada; senão, a tela diz que NÃO saiu.
     *
     * A aba só sai da sessão que é a DELA (ADR-0026). Se a do navegador já é outra, a API recusa
     * a saída, ninguém é deslogado, e a sessão desta aba acabou: a entrada aparece no lugar da
     * tela. Sem rascunho à vista — quem tocou em Sair escolheu largar o que digitava (ADR-0025) —
     * e sem ir para a página de entrada dizendo que saiu: neste navegador há uma sessão, de outro.
     */
    sair() {
      if (saindoAgora) return;
      const { sessao } = visao.estado;
      if (visao.estado.fase !== 'ABERTA' || sessao === null) return;
      const { marca } = sessao;
      saindoAgora = true;
      mudar({ saindo: true });
      // `renovando` nunca rejeita: as funções de sessão devolvem situação, não lançam.
      void (renovando ?? Promise.resolve())
        .then(() => sairEConferir(dependencias, marca))
        .then((resultado) => {
          if (resultado === 'SAIU') {
            despachar({ tipo: 'SAIU' });
            mudar({ saiu: true });
            dependencias.irPara(ENTRADA);
            return;
          }
          saindoAgora = false;
          mudar({ saindo: false });
          if (resultado === 'TROCADA') {
            // Leva tudo, como a saída, mas fica na página: a entrada aparece no lugar da tela.
            despachar({ tipo: 'SAIU' });
            return;
          }
          despachar({ tipo: 'FALHOU', falha: { chave: 'erro.sair' } });
        });
    },

    mudarBusca(texto) {
      despachar({ tipo: 'BUSCA_DIGITADA', texto });
    },

    procurar() {
      const { busca, incluirArquivados } = visao.estado;
      despachar({ tipo: 'LISTA_PEDIDA', busca, incluirArquivados });
    },

    verTodos() {
      despachar({ tipo: 'BUSCA_DIGITADA', texto: '' });
      despachar({
        tipo: 'LISTA_PEDIDA',
        busca: '',
        incluirArquivados: visao.estado.incluirArquivados,
      });
    },

    tentarListaDeNovo() {
      const { fase, visao: tela, lista, falha, buscaAplicada, incluirArquivados } = visao.estado;
      // Só quando há lista que falhou: sem isso, com a falha na tela, nada mais a pediria.
      if (fase !== 'ABERTA' || tela.tipo !== 'LISTA' || lista !== null || falha === null) return;
      despachar({ tipo: 'LISTA_PEDIDA', busca: buscaAplicada, incluirArquivados });
    },

    mudarArquivados(incluir) {
      despachar({
        tipo: 'LISTA_PEDIDA',
        busca: visao.estado.buscaAplicada,
        incluirArquivados: incluir,
      });
    },

    abrirFicha(cliente) {
      const aba = daAba();
      if (aba === null) return;
      const aindaVale = nestaSessao();
      void abrirCliente(cliente.id, aba).then((resultado) => {
        if (!aindaVale()) return;
        if (resultado.situacao === 'OK') {
          despachar({ tipo: 'FICHA_ABERTA', ficha: resultado.ficha });
        } else {
          tratar(resultado);
        }
      });
    },

    cadastrar() {
      despachar({ tipo: 'CADASTRO_ABERTO' });
    },

    editar() {
      despachar({ tipo: 'EDICAO_ABERTA' });
    },

    digitar(campo, valor) {
      despachar({ tipo: 'CAMPO_DIGITADO', campo, valor });
    },

    sairDoCampo() {
      if (visao.estado.visao.tipo !== 'CADASTRO') return;
      const { nome, telefone } = visao.estado.rascunho;
      pedidoDeParecidos += 1;
      const pedido = pedidoDeParecidos;
      if (nome === '' && telefone === '') {
        despachar({ tipo: 'PARECIDOS_CHEGARAM', clientes: [], cortada: false });
        return;
      }
      const aba = daAba();
      if (aba === null) return;
      const aindaVale = nestaSessao();
      void clientesParecidos({ nome, telefone }, aba).then((resultado) => {
        if (pedido !== pedidoDeParecidos || !aindaVale()) return;
        if (resultado.situacao === 'OK') {
          despachar({
            tipo: 'PARECIDOS_CHEGARAM',
            clientes: resultado.clientes,
            cortada: resultado.cortada,
          });
        } else if (resultado.situacao === 'SESSAO_ENCERRADA') {
          despachar({ tipo: 'SESSAO_ENCERRADA' });
        }
        // Outra falha do aviso não vai para a tela: ele é ajuda, e o cadastro segue sem ele.
      });
    },

    enviar() {
      const { ocupada, visao: tela, rascunho } = visao.estado;
      if (ocupada) return;
      if (tela.tipo !== 'CADASTRO' && tela.tipo !== 'EDICAO') return;
      // A gravação sai com a marca da sessão em que a aba abriu, e é a API que decide (ADR-0026).
      const aba = daAba();
      if (aba === null) return;
      const receber = receberFicha();
      despachar({ tipo: 'OCUPOU' });
      const gravacao =
        tela.tipo === 'CADASTRO'
          ? criarCliente(rascunho, aba)
          : editarCliente(tela.ficha.id, rascunho, aba);
      void gravacao.then(receber);
    },

    mudarArquivado(arquivar) {
      const { ocupada, visao: tela } = visao.estado;
      if (ocupada || tela.tipo !== 'FICHA') return;
      const aba = daAba();
      if (aba === null) return;
      const receber = receberFicha();
      despachar({ tipo: 'OCUPOU' });
      const gravacao = arquivar
        ? arquivarCliente(tela.ficha.id, aba)
        : desarquivarCliente(tela.ficha.id, aba);
      void gravacao.then(receber);
    },

    voltar() {
      despachar({ tipo: 'VOLTOU' });
    },
  };
}
