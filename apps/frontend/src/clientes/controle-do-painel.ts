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
 * Sessão (ADR-0021): a aba abre do zero — renova e lê idioma, papel e fim da sessão; sem sessão,
 * vai para a entrada. Falha do caminho na renovação não desloga ninguém. Quando a sessão cai, o
 * estado guarda o rascunho para a tela mostrá-lo junto da entrada, e a sessão nova começa limpa.
 *
 * Sair tira o cookie deste navegador e não invalida o token: a sessão não tem registro no servidor
 * (LACUNA-017). Outras abas não são avisadas.
 */
import { renovarSessao } from '../entrada/renovar';
import { abrirSessao, type DependenciasDaSessao } from '../sessao/ler-sessao';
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
  type Falha,
  type ResultadoDaFicha,
} from './clientes';
import {
  ehRecusaDePermissao,
  ESTADO_INICIAL,
  falhaDe,
  reduzir,
  type EstadoDoPainel,
  type Evento,
} from './estado-do-painel';

/** Para onde a tela vai quando não há sessão, e depois de sair. */
export const ENTRADA = '/entrar';

export interface DependenciasDoControle extends DependenciasDaSessao {
  /**
   * Troca a página por outra, no lugar desta — carga inteira, sem deixar esta no histórico. Nada
   * do que estava na memória da aba sobra, e "voltar" não traz a lista de volta.
   */
  readonly irPara: (destino: string) => void;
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
  /** Um passo do relógio da sessão: avisa do teto, renova o token, percebe quando acabou. */
  passo(): void;
  /** A entrada foi aceita depois de a sessão cair: é sessão nova. */
  entrouDeNovo(): void;
  sair(): void;
  mudarBusca(texto: string): void;
  procurar(): void;
  verTodos(): void;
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
}

export function criarControleDoPainel(dependencias: DependenciasDoControle): ControleDoPainel {
  let visao: VisaoDoControle = {
    estado: ESTADO_INICIAL,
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
    mudar({ estado });
    pedirListaSeFaltar(evento.tipo === 'LISTA_PEDIDA');
  }

  /** Devolve um teste: "a sessão em que este pedido saiu ainda é a da tela?" (corrida 3). */
  function nestaSessao(): () => boolean {
    const doPedido = geracao;
    return () => doPedido === geracao;
  }

  /** A lista é pedida quando a tela está nela, com sessão, sem lista em memória e sem falha. */
  function pedirListaSeFaltar(pedidaAgora: boolean): void {
    const { estado } = visao;
    const falta =
      estado.fase === 'ABERTA' &&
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
    void listarClientes({ busca: buscaAplicada, arquivados: incluirArquivados }, dependencias).then(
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
  function tratar(falha: Falha): void {
    if (falha.situacao === 'SESSAO_ENCERRADA') {
      despachar({ tipo: 'SESSAO_ENCERRADA' });
      return;
    }
    despachar({ tipo: 'FALHOU', falha: falhaDe(falha) });
    // Recusa por permissão diz que o papel que a tela conhece pode estar velho: lê de novo, para
    // parar de oferecer o que o usuário não pode mais fazer. Reler RENOVA o cookie: não começa
    // com a saída pedida, e a saída espera por ela (corrida 1).
    if (!ehRecusaDePermissao(falha) || saindoAgora || renovando !== null) return;
    renovando = abrirSessao(dependencias)
      .then((aberta) => {
        if (aberta.situacao === 'ABERTA') {
          despachar({ tipo: 'SESSAO_ABERTA', sessao: aberta.sessao });
        }
        if (aberta.situacao === 'ENCERRADA') despachar({ tipo: 'SESSAO_ENCERRADA' });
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
    void abrirSessao(dependencias)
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

  return {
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
      // Corrida 1: com a saída pedida, ou com uma renovação no ar, nenhuma renovação começa.
      if (saindoAgora || renovando !== null) return;
      if (!precisaRenovar(estado.sessao, instante)) return;
      const aindaVale = nestaSessao();
      renovando = renovarSessao(dependencias)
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
      void abrirSessao(dependencias)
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
     */
    sair() {
      if (saindoAgora) return;
      saindoAgora = true;
      mudar({ saindo: true });
      // `renovando` nunca rejeita: as funções de sessão devolvem situação, não lançam.
      void (renovando ?? Promise.resolve())
        .then(() => sairEConferir(dependencias))
        .then((resultado) => {
          if (resultado === 'SAIU') {
            despachar({ tipo: 'SAIU' });
            mudar({ saiu: true });
            dependencias.irPara(ENTRADA);
            return;
          }
          saindoAgora = false;
          mudar({ saindo: false });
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

    mudarArquivados(incluir) {
      despachar({
        tipo: 'LISTA_PEDIDA',
        busca: visao.estado.buscaAplicada,
        incluirArquivados: incluir,
      });
    },

    abrirFicha(cliente) {
      const aindaVale = nestaSessao();
      void abrirCliente(cliente.id, dependencias).then((resultado) => {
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
      const aindaVale = nestaSessao();
      void clientesParecidos({ nome, telefone }, dependencias).then((resultado) => {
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
      const receber = receberFicha();
      despachar({ tipo: 'OCUPOU' });
      const gravacao =
        tela.tipo === 'CADASTRO'
          ? criarCliente(rascunho, dependencias)
          : editarCliente(tela.ficha.id, rascunho, dependencias);
      void gravacao.then(receber);
    },

    mudarArquivado(arquivar) {
      const { ocupada, visao: tela } = visao.estado;
      if (ocupada || tela.tipo !== 'FICHA') return;
      const receber = receberFicha();
      despachar({ tipo: 'OCUPOU' });
      const gravacao = arquivar
        ? arquivarCliente(tela.ficha.id, dependencias)
        : desarquivarCliente(tela.ficha.id, dependencias);
      void gravacao.then(receber);
    },

    voltar() {
      despachar({ tipo: 'VOLTOU' });
    },
  };
}
