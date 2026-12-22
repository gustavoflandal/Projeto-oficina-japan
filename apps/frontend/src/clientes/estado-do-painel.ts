/**
 * O estado da tela de clientes e o que cada acontecimento faz com ele. Função pura: os pedidos e
 * os temporizadores ficam em `app/clientes/painel-de-clientes.tsx`.
 *
 * Duas coisas são garantidas AQUI, e não na boa vontade de quem desenha a tela:
 *
 * 1. A sessão cai no meio do trabalho (ADR-0021, teto de 12 horas) e o que foi digitado FICA.
 *    `SESSAO_ENCERRADA` troca a fase e mais nada do que é do usuário: a visão, o rascunho, a
 *    busca. Entrando de novo (`SESSAO_ABERTA`), a tela volta ao mesmo formulário. O rascunho vive
 *    só na memória da aba — nunca em armazenamento do navegador, que guardaria nome e telefone de
 *    cliente no aparelho do balcão.
 * 2. RN-02-013 [INVIOLÁVEL]: quem não é dono nunca fica com `incluirArquivados` ligado, venha o
 *    pedido de onde vier. A API já recusa; isto é para a tela não mentir sobre o que o usuário
 *    pode fazer.
 *
 * O que NÃO fica quando a sessão cai: a lista. Quem entrar depois recebe a lista da própria
 * oficina, pedida de novo.
 * [PREMISSA: o rascunho fica mesmo que quem entre depois seja outra pessoa. Ele já estava na tela
 *  antes de a sessão cair, à vista de quem estivesse no balcão; apagar por via das dúvidas é
 *  justamente perder o cadastro pela metade. Gravar continua sendo decisão de quem está na tela]
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import type { SessaoDaTela } from '../sessao/ler-sessao';
import type { CampoDoCliente, Cliente, Falha, FichaDoCliente } from './clientes';
import { chaveDoCodigo } from './texto-do-codigo';

/** O que está sendo digitado no cadastro ou na edição, campo a campo, como está na tela. */
export type Rascunho = Readonly<Record<CampoDoCliente, string>>;

export const RASCUNHO_VAZIO: Rascunho = Object.freeze({
  nome: '',
  leitura: '',
  telefone: '',
  observacao: '',
});

export type Visao =
  | { readonly tipo: 'LISTA' }
  | { readonly tipo: 'FICHA'; readonly ficha: FichaDoCliente }
  | { readonly tipo: 'CADASTRO' }
  | { readonly tipo: 'EDICAO'; readonly ficha: FichaDoCliente };

/** O que a tela mostra de uma falha: uma chave do dicionário, nunca código nem texto da API. */
export interface FalhaDaTela {
  readonly chave: ChaveDeTexto;
  readonly campo?: CampoDoCliente;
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

export type Evento =
  | { readonly tipo: 'SESSAO_ABERTA'; readonly sessao: SessaoDaTela }
  | { readonly tipo: 'SESSAO_INDISPONIVEL' }
  | { readonly tipo: 'SESSAO_ENCERRADA' }
  | { readonly tipo: 'ABRINDO_DE_NOVO' }
  | { readonly tipo: 'PRAZO_RENOVADO'; readonly expiraEm: number }
  | { readonly tipo: 'BUSCA_DIGITADA'; readonly texto: string }
  | { readonly tipo: 'LISTA_PEDIDA'; readonly busca: string; readonly incluirArquivados: boolean }
  | { readonly tipo: 'LISTA_CHEGOU'; readonly clientes: readonly Cliente[]; readonly cortada: boolean }
  | { readonly tipo: 'CADASTRO_ABERTO' }
  | { readonly tipo: 'EDICAO_ABERTA' }
  | { readonly tipo: 'CAMPO_DIGITADO'; readonly campo: CampoDoCliente; readonly valor: string }
  | { readonly tipo: 'PARECIDOS_CHEGARAM'; readonly clientes: readonly Cliente[]; readonly cortada: boolean }
  | { readonly tipo: 'OCUPOU' }
  /** A ficha foi só aberta: nada mudou, e a lista em memória continua valendo. */
  | { readonly tipo: 'FICHA_ABERTA'; readonly ficha: FichaDoCliente }
  /** A ficha voltou de uma gravação — cadastro, edição, arquivar, desarquivar. */
  | { readonly tipo: 'FICHA_CHEGOU'; readonly ficha: FichaDoCliente }
  | { readonly tipo: 'FALHOU'; readonly falha: FalhaDaTela }
  | { readonly tipo: 'VOLTOU' };

const ehDono = (sessao: SessaoDaTela | null): boolean => sessao !== null && sessao.papel === 'dono';

export function reduzir(estado: EstadoDoPainel, evento: Evento): EstadoDoPainel {
  switch (evento.tipo) {
    case 'SESSAO_ABERTA': {
      // Quem deixou de ser dono — outro usuário entrou, ou o papel mudou — perde a marca, e a
      // lista que veio com arquivados sai da tela (RN-02-013).
      const perdeArquivados = estado.incluirArquivados && !ehDono(evento.sessao);
      return {
        ...estado,
        fase: 'ABERTA',
        sessao: evento.sessao,
        incluirArquivados: perdeArquivados ? false : estado.incluirArquivados,
        lista: perdeArquivados ? null : estado.lista,
      };
    }
    case 'SESSAO_INDISPONIVEL':
      // Só a abertura falha assim. Sessão já aberta não cai por uma leitura que não respondeu.
      return estado.fase === 'ABRINDO' ? { ...estado, fase: 'INDISPONIVEL' } : estado;
    case 'ABRINDO_DE_NOVO':
      return estado.fase === 'INDISPONIVEL' ? { ...estado, fase: 'ABRINDO' } : estado;
    case 'SESSAO_ENCERRADA':
      // A visão, o rascunho, os parecidos e a busca ficam como estão: é o item 1 do cabeçalho.
      return { ...estado, fase: 'ENCERRADA', sessao: null, lista: null, ocupada: false };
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
          leitura: ficha.leitura ?? '',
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
      return { ...estado, visao: { tipo: 'FICHA', ficha: evento.ficha }, falha: null };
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

/** Se há algo digitado num formulário aberto: é o que a tela promete guardar. */
export function temRascunho(estado: EstadoDoPainel): boolean {
  if (estado.visao.tipo !== 'CADASTRO' && estado.visao.tipo !== 'EDICAO') return false;
  return Object.values(estado.rascunho).some((valor) => valor !== '');
}

/** A falha de um pedido, pronta para a tela. Sessão encerrada não passa por aqui: é fase. */
export function falhaDe(falha: Exclude<Falha, { situacao: 'SESSAO_ENCERRADA' }>): FalhaDaTela {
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
export function ehRecusaDePermissao(falha: Falha): boolean {
  return falha.situacao === 'RECUSADO' && RECUSAS_DE_PERMISSAO.includes(falha.codigo);
}
