/**
 * A parte de veículo do estado do balcão, e o que cada acontecimento faz com ela. Função pura.
 *
 * NÃO é um segundo estado: é um pedaço de `clientes/estado-do-painel.ts`, que continua dono da
 * sessão. Por isso valem aqui, sem reescrever, as regras de lá: a sessão que cai deixa o digitado
 * à vista, a sessão nova começa limpa, a marca não é trocada (ADR-0026), e acontecimento com a
 * sessão fechada é descartado.
 *
 * RN-02-013 [INVIOLÁVEL]: só o dono liga a busca por nome de cliente arquivado, e o seletor de
 * cliente NUNCA oferece arquivado, para papel nenhum.
 */
import type { Cliente } from '../clientes/clientes';
import type { EstadoDoPainel } from '../clientes/estado-do-painel';
import {
  rascunhoDaFicha,
  RASCUNHO_DE_VEICULO_VAZIO,
  type CampoDeTexto,
  type CampoLimpavel,
  type RascunhoDeVeiculo,
} from './rascunho';
import type {
  AvisoDoVeiculo,
  CampoDoVeiculo,
  ClienteDoVeiculo,
  FichaDoVeiculo,
  VeiculoDaLista,
} from './veiculos';

export type VisaoDeVeiculos =
  | { readonly tipo: 'LISTA' }
  | {
      readonly tipo: 'FICHA';
      readonly ficha: FichaDoVeiculo;
      readonly avisos: readonly AvisoDoVeiculo[];
    }
  | { readonly tipo: 'CADASTRO' }
  | { readonly tipo: 'EDICAO'; readonly ficha: FichaDoVeiculo };

export interface ListaCarregada {
  readonly veiculos: readonly VeiculoDaLista[];
  readonly cortada: boolean;
}

export interface SeletorDeCliente {
  readonly busca: string;
  /** Nulo: nada pedido, ou pedido no ar. */
  readonly opcoes: readonly Cliente[] | null;
  readonly cortada: boolean;
  /** O pedido está no ar. */
  readonly procurando: boolean;
}

export interface EstadoDeVeiculos {
  readonly visao: VisaoDeVeiculos;
  readonly busca: string;
  readonly buscaAplicada: string;
  readonly incluirClienteArquivado: boolean;
  /** Mostrar também os veículos arquivados (ADR-0028). Só o dono liga. */
  readonly incluirArquivados: boolean;
  readonly lista: ListaCarregada | null;
  readonly rascunho: RascunhoDeVeiculo;
  readonly seletor: SeletorDeCliente;
  /** Os veículos do cliente da ficha aberta (DOC-02 §6). */
  readonly doCliente: {
    readonly clienteId: string;
    /** Nulo: o pedido falhou. */
    readonly lista: ListaCarregada | null;
  } | null;
  /** A tela de veículo foi aberta a partir da ficha de um cliente: voltar é para lá. */
  readonly veioDoCliente: boolean;
}

const SELETOR_VAZIO: SeletorDeCliente = Object.freeze({
  busca: '',
  opcoes: null,
  cortada: false,
  procurando: false,
});

export const VEICULOS_INICIAL: EstadoDeVeiculos = Object.freeze<EstadoDeVeiculos>({
  visao: { tipo: 'LISTA' },
  busca: '',
  buscaAplicada: '',
  incluirClienteArquivado: false,
  incluirArquivados: false,
  lista: null,
  rascunho: RASCUNHO_DE_VEICULO_VAZIO,
  seletor: SELETOR_VAZIO,
  doCliente: null,
  veioDoCliente: false,
});

export type EventoDeVeiculo =
  | { readonly tipo: 'BUSCA_DIGITADA'; readonly texto: string }
  | {
      readonly tipo: 'LISTA_PEDIDA';
      readonly busca: string;
      readonly incluir: boolean;
      readonly arquivados: boolean;
    }
  | ({ readonly tipo: 'LISTA_CHEGOU' } & ListaCarregada)
  | {
      readonly tipo: 'DO_CLIENTE_CHEGOU';
      readonly clienteId: string;
      readonly lista: ListaCarregada | null;
    }
  | { readonly tipo: 'DO_CLIENTE_PEDIDO' }
  /** `cliente`: o da ficha de onde se veio, já escolhido. */
  | { readonly tipo: 'CADASTRO_ABERTO'; readonly cliente: ClienteDoVeiculo | null }
  | { readonly tipo: 'EDICAO_ABERTA' }
  | { readonly tipo: 'CAMPO_DIGITADO'; readonly campo: CampoDeTexto; readonly valor: string }
  | { readonly tipo: 'LIMPAR_MARCADO'; readonly campo: CampoLimpavel; readonly limpar: boolean }
  | { readonly tipo: 'SELETOR_DIGITADO'; readonly texto: string }
  | { readonly tipo: 'SELETOR_PEDIDO' }
  | {
      readonly tipo: 'SELETOR_CHEGOU';
      readonly clientes: readonly Cliente[];
      readonly cortada: boolean;
    }
  | { readonly tipo: 'SELETOR_FALHOU' }
  | { readonly tipo: 'CLIENTE_ESCOLHIDO'; readonly cliente: ClienteDoVeiculo | null }
  | {
      readonly tipo: 'FICHA_ABERTA';
      readonly ficha: FichaDoVeiculo;
      readonly doCliente: boolean;
    }
  /** A ficha voltou de uma gravação. */
  | {
      readonly tipo: 'FICHA_CHEGOU';
      readonly ficha: FichaDoVeiculo;
      readonly avisos: readonly AvisoDoVeiculo[];
    }
  | { readonly tipo: 'VOLTOU' };

/** A mensagem do campo some quando ele é corrigido. */
const semFalhaDe = (estado: EstadoDoPainel, campo: CampoDoVeiculo): EstadoDoPainel['falha'] =>
  estado.falha?.campo === campo ? null : estado.falha;

export function reduzirVeiculos(estado: EstadoDoPainel, evento: EventoDeVeiculo): EstadoDoPainel {
  // Nada entra com a sessão fechada: nem resposta atrasada, nem tecla.
  if (estado.fase !== 'ABERTA') return estado;
  const atual = estado.veiculos;
  const com = (
    parte: Partial<EstadoDeVeiculos>,
    resto: Partial<EstadoDoPainel> = {},
  ): EstadoDoPainel => ({ ...estado, ...resto, veiculos: { ...atual, ...parte } });
  const limpo = { rascunho: RASCUNHO_DE_VEICULO_VAZIO, seletor: SELETOR_VAZIO };

  switch (evento.tipo) {
    case 'BUSCA_DIGITADA':
      return com({ busca: evento.texto });
    case 'LISTA_PEDIDA':
      return com(
        {
          buscaAplicada: evento.busca,
          // Negar por omissão: só com sessão de dono.
          incluirClienteArquivado: evento.incluir && estado.sessao?.papel === 'dono',
          incluirArquivados: evento.arquivados && estado.sessao?.papel === 'dono',
          lista: null,
        },
        { falha: null },
      );
    case 'LISTA_CHEGOU':
      return com({ lista: { veiculos: evento.veiculos, cortada: evento.cortada } });
    case 'DO_CLIENTE_CHEGOU':
      return com({ doCliente: { clienteId: evento.clienteId, lista: evento.lista } });
    case 'DO_CLIENTE_PEDIDO':
      return com({ doCliente: null });
    case 'CADASTRO_ABERTO':
      return com(
        {
          ...limpo,
          visao: { tipo: 'CADASTRO' },
          // Cliente arquivado não recebe veículo, venha de onde vier.
          rascunho: {
            ...RASCUNHO_DE_VEICULO_VAZIO,
            cliente: evento.cliente?.arquivado === false ? evento.cliente : null,
          },
          veioDoCliente: evento.cliente !== null,
        },
        { tela: 'VEICULOS', falha: null },
      );
    case 'EDICAO_ABERTA': {
      if (atual.visao.tipo !== 'FICHA') return estado;
      const { ficha } = atual.visao;
      return com(
        { ...limpo, visao: { tipo: 'EDICAO', ficha }, rascunho: rascunhoDaFicha(ficha) },
        { falha: null },
      );
    }
    case 'CAMPO_DIGITADO':
      return com(
        { rascunho: { ...atual.rascunho, [evento.campo]: evento.valor } },
        { falha: semFalhaDe(estado, evento.campo) },
      );
    case 'LIMPAR_MARCADO':
      return com(
        {
          rascunho: {
            ...atual.rascunho,
            limpar: { ...atual.rascunho.limpar, [evento.campo]: evento.limpar },
          },
        },
        { falha: semFalhaDe(estado, evento.campo) },
      );
    case 'SELETOR_DIGITADO':
      return com({ seletor: { ...atual.seletor, busca: evento.texto } });
    case 'SELETOR_PEDIDO':
      return com({ seletor: { ...atual.seletor, opcoes: null, procurando: true } });
    case 'SELETOR_CHEGOU':
      return com({
        seletor: {
          ...atual.seletor,
          // O seletor não oferece arquivado, mande a API o que mandar (RN-02-008).
          opcoes: evento.clientes.filter((cliente) => cliente.arquivado === false),
          cortada: evento.cortada,
          procurando: false,
        },
      });
    case 'SELETOR_FALHOU':
      return com({ seletor: { ...atual.seletor, procurando: false } });
    case 'CLIENTE_ESCOLHIDO':
      return com(
        { rascunho: { ...atual.rascunho, cliente: evento.cliente } },
        { falha: semFalhaDe(estado, 'clienteId') },
      );
    case 'FICHA_ABERTA':
      return com(
        {
          ...limpo,
          visao: { tipo: 'FICHA', ficha: evento.ficha, avisos: [] },
          veioDoCliente: evento.doCliente,
        },
        { tela: 'VEICULOS', falha: null },
      );
    case 'FICHA_CHEGOU':
      return com(
        {
          ...limpo,
          visao: { tipo: 'FICHA', ficha: evento.ficha, avisos: evento.avisos },
          // O veículo é novo, mudou ou foi arquivado: as listas e as contagens estão velhas.
          lista: null,
          doCliente: null,
        },
        { falha: null, ocupada: false, lista: null },
      );
    case 'VOLTOU': {
      if (atual.visao.tipo === 'EDICAO') {
        const { ficha } = atual.visao;
        return com({ ...limpo, visao: { tipo: 'FICHA', ficha, avisos: [] } }, { falha: null });
      }
      return com(
        { ...limpo, visao: { tipo: 'LISTA' }, veioDoCliente: false, doCliente: null },
        { falha: null, tela: atual.veioDoCliente ? 'CLIENTES' : estado.tela },
      );
    }
  }
}

/** Se há algo digitado num formulário de veículo aberto. */
export function temRascunhoDeVeiculo({ visao, rascunho }: EstadoDeVeiculos): boolean {
  if (visao.tipo !== 'CADASTRO' && visao.tipo !== 'EDICAO') return false;
  const { cliente, limpar, ...textos } = rascunho;
  return cliente !== null || Object.values(textos).some((valor) => valor !== '');
}
