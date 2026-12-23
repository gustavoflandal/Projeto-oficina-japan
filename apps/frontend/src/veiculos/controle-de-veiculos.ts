/**
 * Os pedidos do cadastro de veículo, na ordem certa. Não é React, e não tem sessão própria: a
 * marca (ADR-0026), a geração e o que fazer com uma falha vêm de `clientes/controle-do-painel.ts`,
 * que é quem cria isto. Tem teste em `controle-de-veiculos.spec.ts`.
 */
import { listarClientes, type DependenciasDeCliente, type Falha } from '../clientes/clientes';
import type { EstadoDoPainel, Evento } from '../clientes/estado-do-painel';
import { montarEnvio } from './envio';
import type { EventoDeVeiculo } from './estado-de-veiculos';
import type { CampoDeTexto, CampoLimpavel } from './rascunho';
import {
  abrirVeiculo,
  arquivarVeiculo,
  criarVeiculo,
  desarquivarVeiculo,
  editarVeiculo,
  listarVeiculos,
  type CampoDoVeiculo,
  type ClienteDoVeiculo,
  type ResultadoDoVeiculo,
  type VeiculoDaLista,
} from './veiculos';

/** O que o controle do balcão empresta. */
export interface NucleoDoControle {
  readonly ler: () => EstadoDoPainel;
  readonly despachar: (evento: Evento) => void;
  readonly daAba: () => DependenciasDeCliente | null;
  /** Devolve um teste: "a sessão em que este pedido saiu ainda é a da tela?". */
  readonly nestaSessao: () => () => boolean;
  readonly tratar: (falha: Falha<CampoDoVeiculo>) => void;
  /** Voltou à ficha do cliente: relê a ficha, que conta os veículos. */
  readonly reabrirCliente: () => void;
}

export interface ControleDeVeiculos {
  /** Chamado pelo controle do balcão depois de cada acontecimento. */
  pedirSeFaltar(evento: Evento): void;
  /** O que está no ar deixa de valer: a resposta será ignorada e pedida de novo. */
  descartarPedidos(): void;
  mudarBusca(texto: string): void;
  procurar(): void;
  verTodos(): void;
  tentarListaDeNovo(): void;
  mudarClienteArquivado(incluir: boolean): void;
  mudarArquivados(incluir: boolean): void;
  abrir(veiculo: VeiculoDaLista): void;
  /** A partir da ficha do cliente: voltar é para ela. */
  abrirDoCliente(veiculo: VeiculoDaLista): void;
  cadastrar(): void;
  cadastrarParaCliente(): void;
  tentarDoClienteDeNovo(): void;
  editar(): void;
  digitar(campo: CampoDeTexto, valor: string): void;
  marcarLimpar(campo: CampoLimpavel, limpar: boolean): void;
  mudarBuscaDeCliente(texto: string): void;
  procurarCliente(): void;
  escolherCliente(cliente: ClienteDoVeiculo): void;
  trocarCliente(): void;
  enviar(): void;
  mudarArquivado(arquivar: boolean): void;
  voltar(): void;
}

export function criarControleDeVeiculos(nucleo: NucleoDoControle): ControleDeVeiculos {
  const { ler, daAba, nestaSessao, tratar } = nucleo;
  const despachar = (evento: EventoDeVeiculo): void =>
    nucleo.despachar({ tipo: 'VEICULOS', evento });

  let pedidoDaLista = 0;
  /** Para que lista há um pedido no ar. Nulo: nenhum. */
  let listaNoAr: string | null = null;
  let pedidoDoCliente = 0;
  let doClienteNoAr: string | null = null;
  let pedidoDoSeletor = 0;

  function pedirLista(pedidaAgora: boolean): void {
    const estado = ler();
    const aba = daAba();
    const { visao, lista, buscaAplicada, incluirClienteArquivado, incluirArquivados } =
      estado.veiculos;
    if (aba === null || estado.tela !== 'VEICULOS' || visao.tipo !== 'LISTA') return;
    if (lista !== null || estado.falha !== null) return;
    const aindaVale = nestaSessao();
    const chave = JSON.stringify([
      aba.marca,
      buscaAplicada,
      incluirClienteArquivado,
      incluirArquivados,
    ]);
    if (listaNoAr === chave && !pedidaAgora) return;
    pedidoDaLista += 1;
    const pedido = pedidoDaLista;
    listaNoAr = chave;
    void listarVeiculos(
      {
        busca: buscaAplicada,
        clienteArquivado: incluirClienteArquivado,
        arquivados: incluirArquivados,
      },
      aba,
    ).then((resultado) => {
      if (pedido !== pedidoDaLista) return;
      listaNoAr = null;
      if (!aindaVale()) return;
      if (resultado.situacao === 'OK') {
        const { veiculos, cortada } = resultado;
        despachar({ tipo: 'LISTA_CHEGOU', veiculos, cortada });
      } else {
        tratar(resultado);
      }
    });
  }

  /** Os veículos do cliente, pela ficha dele (DOC-02 §6): pelo identificador, nunca pelo nome. */
  function pedirDoCliente(): void {
    const estado = ler();
    const aba = daAba();
    if (aba === null || estado.tela !== 'CLIENTES' || estado.visao.tipo !== 'FICHA') return;
    const clienteId = estado.visao.ficha.id;
    if (estado.veiculos.doCliente?.clienteId === clienteId) return;
    const chave = JSON.stringify([aba.marca, clienteId]);
    if (doClienteNoAr === chave) return;
    pedidoDoCliente += 1;
    const pedido = pedidoDoCliente;
    doClienteNoAr = chave;
    const aindaVale = nestaSessao();
    const pedidoAoServidor = {
      busca: '',
      cliente: clienteId,
      clienteArquivado: false,
      arquivados: false,
    };
    void listarVeiculos(pedidoAoServidor, aba).then((resultado) => {
      if (pedido !== pedidoDoCliente) return;
      doClienteNoAr = null;
      if (!aindaVale()) return;
      if (resultado.situacao === 'OK') {
        const { veiculos, cortada } = resultado;
        despachar({ tipo: 'DO_CLIENTE_CHEGOU', clienteId, lista: { veiculos, cortada } });
      } else if (resultado.situacao === 'SESSAO_ENCERRADA') {
        tratar(resultado);
      } else {
        // A falha fica na parte dos veículos: a ficha do cliente continua valendo.
        despachar({ tipo: 'DO_CLIENTE_CHEGOU', clienteId, lista: null });
      }
    });
  }

  function procurarCliente(): void {
    const aba = daAba();
    const { visao, seletor } = ler().veiculos;
    if (aba === null || (visao.tipo !== 'CADASTRO' && visao.tipo !== 'EDICAO')) return;
    pedidoDoSeletor += 1;
    const pedido = pedidoDoSeletor;
    const aindaVale = nestaSessao();
    despachar({ tipo: 'SELETOR_PEDIDO' });
    // `arquivados: false` SEMPRE, seja qual for o papel e o que a lista de clientes mostrava.
    void listarClientes({ busca: seletor.busca, arquivados: false }, aba).then((resultado) => {
      if (pedido !== pedidoDoSeletor || !aindaVale()) return;
      if (resultado.situacao === 'OK') {
        const { clientes, cortada } = resultado;
        despachar({ tipo: 'SELETOR_CHEGOU', clientes, cortada });
      } else if (resultado.situacao === 'SESSAO_ENCERRADA') {
        nucleo.despachar({ tipo: 'SESSAO_ENCERRADA' });
      } else {
        despachar({ tipo: 'SELETOR_FALHOU' });
        nucleo.despachar({ tipo: 'FALHOU', falha: { chave: 'erro.indisponivel' } });
      }
    });
  }

  /** Para a resposta de uma gravação. Chame ANTES de pedir: guarda de que sessão o pedido saiu. */
  function receber(): (resultado: ResultadoDoVeiculo) => void {
    const aindaVale = nestaSessao();
    return (resultado) => {
      if (!aindaVale()) return;
      if (resultado.situacao === 'OK') {
        const { ficha, avisos } = resultado;
        despachar({ tipo: 'FICHA_CHEGOU', ficha, avisos });
      } else {
        tratar(resultado);
      }
    };
  }

  function abrirPorId(id: string, doCliente: boolean): void {
    const aba = daAba();
    if (aba === null) return;
    const aindaVale = nestaSessao();
    const { tela, veiculos } = ler();
    void abrirVeiculo(id, aba).then((resultado) => {
      if (!aindaVale()) return;
      // Quem saiu dali enquanto o pedido ia não é arrancado de onde está: um formulário aberto
      // nesse meio-tempo perderia o que foi digitado.
      if (ler().tela !== tela || ler().veiculos.visao !== veiculos.visao) return;
      if (resultado.situacao === 'OK') {
        despachar({ tipo: 'FICHA_ABERTA', ficha: resultado.ficha, doCliente });
      } else {
        tratar(resultado);
      }
    });
  }

  function descartarPedidos(): void {
    pedidoDaLista += 1;
    listaNoAr = null;
    pedidoDoCliente += 1;
    doClienteNoAr = null;
  }

  /** A lista como está na tela, pedida de novo com o que mudar. */
  function pedirDeNovo(parte: {
    readonly busca?: string;
    readonly incluir?: boolean;
    readonly arquivados?: boolean;
  }): void {
    const { buscaAplicada, incluirClienteArquivado, incluirArquivados } = ler().veiculos;
    despachar({
      tipo: 'LISTA_PEDIDA',
      busca: buscaAplicada,
      incluir: incluirClienteArquivado,
      arquivados: incluirArquivados,
      ...parte,
    });
  }

  return {
    descartarPedidos,

    pedirSeFaltar(evento) {
      const lista = evento.tipo === 'VEICULOS' ? evento.evento.tipo : null;
      // Uma gravação voltou: lista pedida antes dela não é mais a da tela.
      if (lista === 'FICHA_CHEGOU' || evento.tipo === 'FICHA_CHEGOU') descartarPedidos();
      pedirLista(lista === 'LISTA_PEDIDA');
      pedirDoCliente();
    },

    mudarBusca(texto) {
      despachar({ tipo: 'BUSCA_DIGITADA', texto });
    },

    procurar() {
      pedirDeNovo({ busca: ler().veiculos.busca });
    },

    verTodos() {
      despachar({ tipo: 'BUSCA_DIGITADA', texto: '' });
      pedirDeNovo({ busca: '' });
    },

    tentarListaDeNovo() {
      const { fase, falha, veiculos } = ler();
      if (fase !== 'ABERTA' || veiculos.lista !== null || falha === null) return;
      pedirDeNovo({});
    },

    mudarClienteArquivado(incluir) {
      pedirDeNovo({ incluir });
    },

    mudarArquivados(incluir) {
      pedirDeNovo({ arquivados: incluir });
    },

    abrir(veiculo) {
      abrirPorId(veiculo.id, false);
    },

    abrirDoCliente(veiculo) {
      abrirPorId(veiculo.id, true);
    },

    cadastrar() {
      despachar({ tipo: 'CADASTRO_ABERTO', cliente: null });
      procurarCliente();
    },

    cadastrarParaCliente() {
      const { tela, visao } = ler();
      if (tela !== 'CLIENTES' || visao.tipo !== 'FICHA') return;
      const { id, nome, arquivado } = visao.ficha;
      // Cliente arquivado não recebe veículo (RN-02-008).
      if (arquivado) return;
      despachar({ tipo: 'CADASTRO_ABERTO', cliente: { id, nome, arquivado } });
    },

    tentarDoClienteDeNovo() {
      despachar({ tipo: 'DO_CLIENTE_PEDIDO' });
    },

    editar() {
      despachar({ tipo: 'EDICAO_ABERTA' });
    },

    digitar(campo, valor) {
      despachar({ tipo: 'CAMPO_DIGITADO', campo, valor });
    },

    marcarLimpar(campo, limpar) {
      despachar({ tipo: 'LIMPAR_MARCADO', campo, limpar });
    },

    mudarBuscaDeCliente(texto) {
      despachar({ tipo: 'SELETOR_DIGITADO', texto });
    },

    procurarCliente,

    escolherCliente(cliente) {
      // O que se escolhe é uma das opções oferecidas, e nenhuma delas é arquivada.
      if (cliente.arquivado) return;
      const { id, nome, arquivado } = cliente;
      despachar({ tipo: 'CLIENTE_ESCOLHIDO', cliente: { id, nome, arquivado } });
    },

    trocarCliente() {
      despachar({ tipo: 'CLIENTE_ESCOLHIDO', cliente: null });
      procurarCliente();
    },

    enviar() {
      const { ocupada, veiculos } = ler();
      const { visao, rascunho } = veiculos;
      if (ocupada || (visao.tipo !== 'CADASTRO' && visao.tipo !== 'EDICAO')) return;
      const aba = daAba();
      if (aba === null) return;
      const envio = montarEnvio(rascunho, visao.tipo === 'EDICAO' ? visao.ficha : null);
      if (!envio.ok) {
        // Nada sai: o que a tela não soube ler não é mandado, nem como vazio.
        nucleo.despachar({ tipo: 'FALHOU', falha: { chave: envio.chave, campo: envio.campo } });
        return;
      }
      const receberFicha = receber();
      nucleo.despachar({ tipo: 'OCUPOU' });
      const gravacao =
        visao.tipo === 'CADASTRO'
          ? criarVeiculo(envio.corpo, aba)
          : editarVeiculo(visao.ficha.id, envio.corpo, aba);
      void gravacao.then(receberFicha);
    },

    mudarArquivado(arquivar) {
      const { ocupada, veiculos } = ler();
      if (ocupada || veiculos.visao.tipo !== 'FICHA') return;
      const aba = daAba();
      if (aba === null) return;
      const { id } = veiculos.visao.ficha;
      const receberFicha = receber();
      nucleo.despachar({ tipo: 'OCUPOU' });
      void (arquivar ? arquivarVeiculo(id, aba) : desarquivarVeiculo(id, aba)).then(receberFicha);
    },

    voltar() {
      const antes = ler().tela;
      despachar({ tipo: 'VOLTOU' });
      if (antes === 'VEICULOS' && ler().tela === 'CLIENTES') nucleo.reabrirCliente();
    },
  };
}
