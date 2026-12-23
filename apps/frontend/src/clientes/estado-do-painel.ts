/**
 * O estado da tela de clientes e o que cada acontecimento faz com ele. Função pura: os pedidos e
 * os temporizadores ficam em `app/clientes/painel-de-clientes.tsx`.
 *
 * Quatro coisas são garantidas AQUI, e não na boa vontade de quem desenha a tela:
 *
 * 1. A sessão cai no meio do trabalho (ADR-0021, teto de 12 horas) e o que foi digitado NÃO SOME
 *    DA VISTA. `SESSAO_ENCERRADA` troca a fase e mais nada do que é do usuário: o rascunho fica no
 *    estado, e a tela o mostra junto da entrada, como texto, para copiar.
 * 2. SESSÃO NOVA COMEÇA LIMPA. `SESSAO_ABERTA` depois de uma sessão encerrada devolve o estado
 *    inicial: sem rascunho, sem ficha, sem busca, sem lista. Quem entra pode ser outra pessoa, de
 *    outra oficina — balcão com aparelho compartilhado é onde isso acontece —, e formulário que
 *    voltasse preenchido deixaria o cliente de uma oficina a um toque de ser gravado na outra. É
 *    troca deliberada: perde-se a comodidade de continuar de onde parou para fechar esse caminho.
 *    A tela não tem como saber se quem entrou é a mesma pessoa, e por isso não tenta.
 * 3. RN-02-013 [INVIOLÁVEL]: quem não é dono nunca fica com `incluirArquivados` ligado, venha o
 *    pedido de onde vier. A API já recusa; isto é para a tela não mentir sobre o que o usuário
 *    pode fazer.
 *
 * 4. SAIR DE PROPÓSITO leva tudo, inclusive o rascunho (`SAIU`), e resposta de pedido que chega
 *    com a sessão fechada é descartada.
 *
 * 5. A MARCA DA SESSÃO ABERTA NUNCA É TROCADA (ADR-0026). A sessão que a aba relê tem de ser a
 *    mesma em que ela abriu; `SESSAO_ABERTA` com outra marca, numa aba que já tem sessão, NÃO é
 *    adotada: é a sessão desta aba que acabou — alguém entrou por fora dela —, e vale o item 1. É
 *    por isso que um rascunho nunca fica, dentro de um formulário, debaixo de uma sessão que não é
 *    a em que foi digitado: ou a marca é a mesma, ou o estado recomeça do zero (item 2).
 *
 * O estado é o do BALCÃO inteiro: a parte de veículo é o campo `veiculos`
 * (`veiculos/estado-de-veiculos.ts`), e `tela` diz qual dos dois cadastros está à vista. Um estado
 * só para que as cinco regras acima valham para o veículo sem serem escritas de novo.
 *
 * O rascunho vive só na memória da aba — nunca em armazenamento do navegador, que guardaria nome e
 * telefone de cliente no aparelho do balcão.
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import type { SessaoDaTela } from '../sessao/ler-sessao';
import {
  reduzirVeiculos,
  temRascunhoDeVeiculo,
  VEICULOS_INICIAL,
  type EstadoDeVeiculos,
  type EventoDeVeiculo,
} from '../veiculos/estado-de-veiculos';
import type { CampoDoVeiculo } from '../veiculos/veiculos';
import type { CampoDoCliente, Cliente, Falha, FichaDoCliente } from './clientes';
import { chaveDoCodigo } from './texto-do-codigo';

/** O que está sendo digitado no cadastro ou na edição, campo a campo, como está na tela. */
export type Rascunho = Readonly<Record<CampoDoCliente, string>>;

export const RASCUNHO_VAZIO: Rascunho = Object.freeze({
  nome: '',
  telefone: '',
  observacao: '',
});

/** Qual cadastro está à vista. */
export type Tela = 'CLIENTES' | 'VEICULOS';
export const TELAS = { clientes: 'CLIENTES', veiculos: 'VEICULOS' } as const satisfies Record<
  string,
  Tela
>;

export type Visao =
  | { readonly tipo: 'LISTA' }
  | { readonly tipo: 'FICHA'; readonly ficha: FichaDoCliente }
  | { readonly tipo: 'CADASTRO' }
  | { readonly tipo: 'EDICAO'; readonly ficha: FichaDoCliente };

/** O que a tela mostra de uma falha: uma chave do dicionário, nunca código nem texto da API. */
export interface FalhaDaTela {
  readonly chave: ChaveDeTexto;
  readonly campo?: CampoDoCliente | CampoDoVeiculo;
  /** O código que o dono informa ao suporte (RG-010). Não identifica oficina nem pessoa. */
  readonly correlacao?: string;
}

export interface Parecidos {
  readonly clientes: readonly Cliente[];
  readonly cortada: boolean;
}

const SEM_PARECIDOS: Parecidos = Object.freeze({ clientes: [], cortada: false });

export interface EstadoDoPainel {
  readonly fase: 'ABRINDO' | 'ABERTA' | 'ENCERRADA' | 'INDISPONIVEL';
  readonly sessao: SessaoDaTela | null;
  /** A tela da página aberta: é nela que uma sessão nova começa. */
  readonly telaDaPagina: Tela;
  readonly tela: Tela;
  readonly veiculos: EstadoDeVeiculos;
  readonly visao: Visao;
  /** O que está no campo de busca. */
  readonly busca: string;
  /** A busca com que a lista atual foi pedida. */
  readonly buscaAplicada: string;
  readonly incluirArquivados: boolean;
  /** Nulo: ainda não chegou, ou precisa ser pedida de novo. */
  readonly lista: { readonly clientes: readonly Cliente[]; readonly cortada: boolean } | null;
  readonly rascunho: Rascunho;
  readonly parecidos: Parecidos;
  readonly falha: FalhaDaTela | null;
  /** Há um pedido que grava em andamento. */
  readonly ocupada: boolean;
}

export const ESTADO_INICIAL: EstadoDoPainel = Object.freeze<EstadoDoPainel>({
  fase: 'ABRINDO',
  sessao: null,
  telaDaPagina: 'CLIENTES',
  tela: 'CLIENTES',
  veiculos: VEICULOS_INICIAL,
  visao: { tipo: 'LISTA' },
  busca: '',
  buscaAplicada: '',
  incluirArquivados: false,
  lista: null,
  rascunho: RASCUNHO_VAZIO,
  parecidos: SEM_PARECIDOS,
  falha: null,
  ocupada: false,
});

/** O estado limpo de uma página. */
export function estadoInicial(tela: Tela): EstadoDoPainel {
  return { ...ESTADO_INICIAL, telaDaPagina: tela, tela };
}

export type Evento =
  | { readonly tipo: 'VEICULOS'; readonly evento: EventoDeVeiculo }
  | { readonly tipo: 'SESSAO_ABERTA'; readonly sessao: SessaoDaTela }
  | { readonly tipo: 'SESSAO_INDISPONIVEL' }
  | { readonly tipo: 'SESSAO_ENCERRADA' }
  /** O usuário saiu de propósito, e a saída foi conferida. */
  | { readonly tipo: 'SAIU' }
  | { readonly tipo: 'ABRINDO_DE_NOVO' }
  | { readonly tipo: 'PRAZO_RENOVADO'; readonly expiraEm: number }
  | { readonly tipo: 'BUSCA_DIGITADA'; readonly texto: string }
  | { readonly tipo: 'LISTA_PEDIDA'; readonly busca: string; readonly incluirArquivados: boolean }
  | {
      readonly tipo: 'LISTA_CHEGOU';
      readonly clientes: readonly Cliente[];
      readonly cortada: boolean;
    }
  | { readonly tipo: 'CADASTRO_ABERTO' }
  | { readonly tipo: 'EDICAO_ABERTA' }
  | { readonly tipo: 'CAMPO_DIGITADO'; readonly campo: CampoDoCliente; readonly valor: string }
  | {
      readonly tipo: 'PARECIDOS_CHEGARAM';
      readonly clientes: readonly Cliente[];
      readonly cortada: boolean;
    }
  | { readonly tipo: 'OCUPOU' }
  /** A ficha foi só aberta: nada mudou, e a lista em memória continua valendo. */
  | { readonly tipo: 'FICHA_ABERTA'; readonly ficha: FichaDoCliente }
  /** A ficha voltou de uma gravação — cadastro, edição, arquivar, desarquivar. */
  | { readonly tipo: 'FICHA_CHEGOU'; readonly ficha: FichaDoCliente }
  | { readonly tipo: 'FALHOU'; readonly falha: FalhaDaTela }
  | { readonly tipo: 'VOLTOU' };

const ehDono = (sessao: SessaoDaTela | null): boolean => sessao !== null && sessao.papel === 'dono';

/** Respostas de pedido. Só valem com sessão aberta: a que chega depois não é de ninguém. */
const RESPOSTAS: ReadonlySet<Evento['tipo']> = new Set([
  'PRAZO_RENOVADO',
  'LISTA_CHEGOU',
  'PARECIDOS_CHEGARAM',
  'FICHA_ABERTA',
  'FICHA_CHEGOU',
]);

/** O rascunho fica como está, para a tela mostrá-lo junto da entrada: item 1 do cabeçalho. */
function encerrada(estado: EstadoDoPainel): EstadoDoPainel {
  const { veiculos } = estado;
  return {
    ...estado,
    fase: 'ENCERRADA',
    sessao: null,
    lista: null,
    ocupada: false,
    // Nada do que a API mandou de veículo sobra; o rascunho e a tela ficam (item 1).
    veiculos: {
      ...veiculos,
      lista: null,
      doCliente: null,
      seletor: { ...veiculos.seletor, opcoes: null, procurando: false },
    },
  };
}

export function reduzir(estado: EstadoDoPainel, evento: Evento): EstadoDoPainel {
  // Resposta que chega depois de a sessão cair, ou de o usuário sair, não ressuscita lista, ficha
  // nem prazo: é dado da sessão que acabou.
  if (estado.fase !== 'ABERTA' && RESPOSTAS.has(evento.tipo)) return estado;
  switch (evento.tipo) {
    case 'SESSAO_ABERTA': {
      // Sessão nova na aba: começa do zero (item 2 do cabeçalho). Só a sessão que já estava
      // aberta e foi relida — o papel mudou — mantém o que está na tela.
      if (estado.fase !== 'ABERTA') {
        return { ...estadoInicial(estado.telaDaPagina), fase: 'ABERTA', sessao: evento.sessao };
      }
      // Item 5 do cabeçalho: outra marca é outra sessão. Não se adota: a desta aba acabou.
      if (estado.sessao === null || estado.sessao.marca !== evento.sessao.marca) {
        return encerrada(estado);
      }
      // Quem deixou de ser dono — outro usuário entrou, ou o papel mudou — perde a marca, e a
      // lista que veio com arquivados sai da tela (RN-02-013).
      const perdeArquivados = estado.incluirArquivados && !ehDono(evento.sessao);
      return {
        ...estado,
        fase: 'ABERTA',
        sessao: evento.sessao,
        incluirArquivados: perdeArquivados ? false : estado.incluirArquivados,
        lista: perdeArquivados ? null : estado.lista,
        // Quem deixou de ser dono também perde a lista de veículos, que trazia o nome de cliente
        // arquivado (ADR-0027), e a busca por ele.
        veiculos:
          estado.sessao.papel === 'dono' && !ehDono(evento.sessao)
            ? {
                ...estado.veiculos,
                incluirClienteArquivado: false,
                incluirArquivados: false,
                lista: null,
                doCliente: null,
              }
            : estado.veiculos,
      };
    }
    case 'SESSAO_INDISPONIVEL':
      // Só a abertura falha assim. Sessão já aberta não cai por uma leitura que não respondeu.
      return estado.fase === 'ABRINDO' ? { ...estado, fase: 'INDISPONIVEL' } : estado;
    case 'ABRINDO_DE_NOVO':
      return estado.fase === 'INDISPONIVEL' ? { ...estado, fase: 'ABRINDO' } : estado;
    case 'SESSAO_ENCERRADA':
      return encerrada(estado);
    case 'SAIU':
      // Sair de propósito leva tudo: sessão, lista, ficha, busca e rascunho. Diferente da sessão
      // que caiu, aqui o rascunho não fica à vista — quem saiu escolheu sair.
      return { ...estadoInicial(estado.telaDaPagina), fase: 'ENCERRADA' };
    case 'VEICULOS':
      return reduzirVeiculos(estado, evento.evento);
    case 'PRAZO_RENOVADO':
      return estado.sessao === null
        ? estado
        : { ...estado, sessao: { ...estado.sessao, expiraEm: evento.expiraEm } };
    case 'BUSCA_DIGITADA':
      return { ...estado, busca: evento.texto };
    case 'LISTA_PEDIDA':
      return {
        ...estado,
        buscaAplicada: evento.busca,
        // Negar por omissão: só com sessão de dono.
        incluirArquivados: evento.incluirArquivados && ehDono(estado.sessao),
        lista: null,
        falha: null,
      };
    case 'LISTA_CHEGOU':
      return { ...estado, lista: { clientes: evento.clientes, cortada: evento.cortada } };
    case 'CADASTRO_ABERTO':
      return {
        ...estado,
        visao: { tipo: 'CADASTRO' },
        rascunho: RASCUNHO_VAZIO,
        parecidos: SEM_PARECIDOS,
        falha: null,
      };
    case 'EDICAO_ABERTA': {
      if (estado.visao.tipo !== 'FICHA') return estado;
      const { ficha } = estado.visao;
      return {
        ...estado,
        visao: { tipo: 'EDICAO', ficha },
        rascunho: {
          nome: ficha.nome,
          telefone: ficha.telefone ?? '',
          observacao: ficha.observacao ?? '',
        },
        parecidos: SEM_PARECIDOS,
        falha: null,
      };
    }
    case 'CAMPO_DIGITADO':
      return {
        ...estado,
        rascunho: { ...estado.rascunho, [evento.campo]: evento.valor },
        // A mensagem do campo some quando ele é corrigido; a de outro campo, e a geral, ficam.
        falha: estado.falha?.campo === evento.campo ? null : estado.falha,
      };
    case 'PARECIDOS_CHEGARAM':
      // Resposta que chega depois de o cadastro fechar não é de formulário nenhum.
      return estado.visao.tipo === 'CADASTRO'
        ? { ...estado, parecidos: { clientes: evento.clientes, cortada: evento.cortada } }
        : estado;
    case 'OCUPOU':
      return { ...estado, ocupada: true, falha: null };
    case 'FICHA_ABERTA':
      return {
        ...estado,
        visao: { tipo: 'FICHA', ficha: evento.ficha },
        falha: null,
        veiculos: { ...estado.veiculos, doCliente: null },
      };
    case 'FICHA_CHEGOU':
      return {
        ...estado,
        visao: { tipo: 'FICHA', ficha: evento.ficha },
        rascunho: RASCUNHO_VAZIO,
        parecidos: SEM_PARECIDOS,
        falha: null,
        ocupada: false,
        // A lista em memória pode estar velha: o cliente é novo, mudou, ou foi arquivado.
        lista: null,
        veiculos: { ...estado.veiculos, lista: null, doCliente: null },
      };
    case 'FALHOU':
      // O rascunho não é tocado: falha não apaga o que foi digitado.
      return { ...estado, falha: evento.falha, ocupada: false };
    case 'VOLTOU': {
      const visao: Visao =
        estado.visao.tipo === 'EDICAO'
          ? { tipo: 'FICHA', ficha: estado.visao.ficha }
          : { tipo: 'LISTA' };
      return { ...estado, visao, rascunho: RASCUNHO_VAZIO, parecidos: SEM_PARECIDOS, falha: null };
    }
  }
}

/** Se há algo digitado num formulário aberto: é o que a tela mostra junto da entrada. */
export function temRascunho(estado: EstadoDoPainel): boolean {
  if (estado.tela === 'VEICULOS') return temRascunhoDeVeiculo(estado.veiculos);
  if (estado.visao.tipo !== 'CADASTRO' && estado.visao.tipo !== 'EDICAO') return false;
  return Object.values(estado.rascunho).some((valor) => valor !== '');
}

/** A falha de um pedido, pronta para a tela. Sessão encerrada não passa por aqui: é fase. */
export function falhaDe(
  falha: Exclude<Falha<CampoDoCliente | CampoDoVeiculo>, { situacao: 'SESSAO_ENCERRADA' }>,
): FalhaDaTela {
  if (falha.situacao === 'RECUSADO') {
    const chave = chaveDoCodigo(falha.codigo);
    return falha.campo === undefined ? { chave } : { chave, campo: falha.campo };
  }
  return falha.correlacao === undefined
    ? { chave: 'erro.indisponivel' }
    : { chave: 'erro.indisponivel', correlacao: falha.correlacao };
}

/** Os códigos com que a API diz "seu papel não alcança isto". */
const RECUSAS_DE_PERMISSAO: readonly string[] = ['SEG_SEM_PERMISSAO', 'API_SEM_PERMISSAO'];

/**
 * Recusa por permissão diz que o papel que a tela conhece pode estar velho — o dono virou
 * mecânico com a aba aberta. A tela lê a sessão de novo e para de oferecer o que não pode.
 */
export function ehRecusaDePermissao(falha: Falha<string>): boolean {
  return falha.situacao === 'RECUSADO' && RECUSAS_DE_PERMISSAO.includes(falha.codigo);
}
