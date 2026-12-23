/**
 * O cadastro de cliente visto da página: fala com as rotas deste servidor e reduz cada resposta a
 * poucas situações. Nada do que a API manda chega à tela sem ter a forma esperada.
 *
 * Todo pedido é POST com tudo NO CORPO — a busca, o que está sendo digitado, o identificador.
 * Nada vai no endereço: nome e telefone em endereço ficam em registro de proxy (DOC-02 §6,
 * LACUNA-001), e o identificador interno não aparece para o usuário (RG-010).
 *
 * Todo pedido leva a MARCA da sessão em que a aba abriu (ADR-0026, `sessao/marca-da-sessao.ts`).
 * Ela é parte das dependências, obrigatória: não há como chamar daqui sem dizer de que sessão a
 * aba é. A API recusa com 401 o pedido que grava com marca que não é a do cookie — e 401, aqui, é
 * sessão encerrada: o que foi digitado NÃO foi gravado, e a tela o mostra junto da entrada.
 *
 * RN-02-007 [INVIOLÁVEL]: não existe função de remover cliente, e não se acrescenta uma.
 */
import { CABECALHO_DE_CORRELACAO, lerCorrelacao } from '../entrada/correlacao';
import { cabecalhoDaMarca } from '../sessao/marca-da-sessao';

export const CAMINHOS_DE_CLIENTE = {
  listar: '/api/clientes/listar',
  parecidos: '/api/clientes/parecidos',
  criar: '/api/clientes/criar',
  abrir: '/api/clientes/abrir',
  editar: '/api/clientes/editar',
  arquivar: '/api/clientes/arquivar',
  desarquivar: '/api/clientes/desarquivar',
} as const;

/** ADR-0022: sem leitura em kana. O nome aceita qualquer escrita. */
export const CAMPOS_DO_CLIENTE = ['nome', 'telefone', 'observacao'] as const;
export type CampoDoCliente = (typeof CAMPOS_DO_CLIENTE)[number];

/** O que a lista mostra. O identificador serve para abrir a ficha e nunca vai para a marcação. */
export interface Cliente {
  readonly id: string;
  readonly nome: string;
  readonly telefone: string | null;
  /** Inteiro (RG-002). */
  readonly veiculos: number;
  /** RN-02-013: é com este campo que a tela escreve "arquivado", em texto (RG-011). */
  readonly arquivado: boolean;
}

export interface FichaDoCliente extends Cliente {
  readonly observacao: string | null;
}

/** O que o formulário manda: os três campos como estão na tela. Vazio é "sem valor". */
export interface DadosDoCliente {
  readonly nome: string;
  readonly telefone: string;
  readonly observacao: string;
}

export interface Digitado {
  readonly nome: string;
  readonly telefone: string;
}

export interface PedidoDeLista {
  readonly busca: string;
  /** Pede os arquivados. A tela só manda `true` para o dono; a API decide de novo, pelo banco. */
  readonly arquivados: boolean;
}

export type Falha<Campo extends string = CampoDoCliente> =
  /**
   * Só o 401: a sessão acabou — venceu, ou a do navegador já não é a desta aba (ADR-0026). A tela
   * pede entrada sem perder da vista o que foi digitado.
   */
  | { readonly situacao: 'SESSAO_ENCERRADA' }
  /** A API recusou, com um código que a tela traduz (`texto-do-codigo.ts`). */
  | { readonly situacao: 'RECUSADO'; readonly codigo: string; readonly campo?: Campo }
  /** Falha do caminho ou resposta que não se entende. `correlacao` é o código para o suporte. */
  | { readonly situacao: 'INDISPONIVEL'; readonly correlacao?: string };

export type ResultadoDaLista =
  { readonly situacao: 'OK'; readonly clientes: Cliente[]; readonly cortada: boolean } | Falha;

export type ResultadoDaFicha = { readonly situacao: 'OK'; readonly ficha: FichaDoCliente } | Falha;

export interface DependenciasDeCliente {
  readonly buscar: typeof fetch;
  /** A marca da sessão em que a aba abriu. Vai em todo pedido, sem valor padrão. */
  readonly marca: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** O formato de código da API: MODULO_FATO. O que não tem essa cara não é tratado como código. */
const CODIGO = /^[A-Z]{2,4}_[A-Z0-9_]+$/;

const SESSAO_ENCERRADA: Falha<never> = Object.freeze({ situacao: 'SESSAO_ENCERRADA' });

const textoOuNulo = (valor: unknown): valor is string | null =>
  valor === null || typeof valor === 'string';

/** Um cliente com exatamente os campos da lista, ou null. Campo a mais não passa adiante. */
function lerCliente(valor: unknown): Cliente | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const { id, nome, telefone, veiculos, arquivado } = valor as Record<string, unknown>;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  if (typeof nome !== 'string') return null;
  if (!textoOuNulo(telefone)) return null;
  if (typeof veiculos !== 'number' || !Number.isSafeInteger(veiculos) || veiculos < 0) return null;
  // Sem "arquivado" não se presume ativo: a marca em texto depende deste campo.
  if (typeof arquivado !== 'boolean') return null;
  return { id, nome, telefone, veiculos, arquivado };
}

function lerFicha(valor: unknown): FichaDoCliente | null {
  const cliente = lerCliente(valor);
  if (cliente === null) return null;
  const { observacao } = valor as Record<string, unknown>;
  if (!textoOuNulo(observacao)) return null;
  return { ...cliente, observacao };
}

function lerLista(valor: unknown): { clientes: Cliente[]; cortada: boolean } | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const { clientes, cortada } = valor as Record<string, unknown>;
  // Sem a notícia de corte não se presume lista inteira (RN-02-012).
  if (!Array.isArray(clientes) || typeof cortada !== 'boolean') return null;
  const lidos: Cliente[] = [];
  for (const item of clientes as unknown[]) {
    const cliente = lerCliente(item);
    if (cliente === null) return null;
    lidos.push(cliente);
  }
  return { clientes: lidos, cortada };
}

export function indisponivel<Campo extends string = CampoDoCliente>(
  resposta: Response | null,
): Falha<Campo> {
  const correlacao =
    resposta === null ? undefined : lerCorrelacao(resposta.headers.get(CABECALHO_DE_CORRELACAO));
  return correlacao === undefined
    ? { situacao: 'INDISPONIVEL' }
    : { situacao: 'INDISPONIVEL', correlacao };
}

/**
 * Pede e devolve o corpo de uma resposta aceita, ou a falha. O cadastro de veículo usa o mesmo,
 * com os campos dele: a marca, o 401 e a leitura da recusa são um só.
 */
export async function pedir<Campo extends string>(
  caminho: string,
  corpo: unknown,
  { buscar, marca }: DependenciasDeCliente,
  campos: readonly Campo[],
): Promise<{ readonly aceito: unknown; readonly resposta: Response } | Falha<Campo>> {
  // Fora do `try`: marca sem forma de marca é defeito de quem chamou, não falta de rede.
  const comMarca = cabecalhoDaMarca(marca);
  let resposta: Response;
  try {
    resposta = await buscar(caminho, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...comMarca },
      body: JSON.stringify(corpo),
      cache: 'no-store',
      // Mesma origem, dito e não suposto: é assim que o cookie de sessão vai junto.
      credentials: 'same-origin',
    });
  } catch {
    // Sem rede. O motivo não vai para a tela.
    return indisponivel(null);
  }
  if (resposta.status === 401) return SESSAO_ENCERRADA;
  const lido: unknown = await resposta.json().catch(() => null);
  if (resposta.status === 200 || resposta.status === 201) return { aceito: lido, resposta };
  if (
    resposta.status >= 400 &&
    resposta.status < 500 &&
    typeof lido === 'object' &&
    lido !== null
  ) {
    const { codigo, campo } = lido as Record<string, unknown>;
    if (typeof codigo === 'string' && CODIGO.test(codigo)) {
      const doCadastro = campos.find((nome) => nome === campo);
      return doCadastro === undefined
        ? { situacao: 'RECUSADO', codigo }
        : { situacao: 'RECUSADO', codigo, campo: doCadastro };
    }
  }
  return indisponivel(resposta);
}

async function pedirLista(
  caminho: string,
  corpo: unknown,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaLista> {
  const resultado = await pedir(caminho, corpo, dependencias, CAMPOS_DO_CLIENTE);
  if ('situacao' in resultado) return resultado;
  const lista = lerLista(resultado.aceito);
  return lista === null ? indisponivel(resultado.resposta) : { situacao: 'OK', ...lista };
}

async function pedirFicha(
  caminho: string,
  corpo: unknown,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaFicha> {
  const resultado = await pedir(caminho, corpo, dependencias, CAMPOS_DO_CLIENTE);
  if ('situacao' in resultado) return resultado;
  const ficha = lerFicha(resultado.aceito);
  return ficha === null ? indisponivel(resultado.resposta) : { situacao: 'OK', ficha };
}

/** A lista do balcão, com busca ou sem. A resposta diz se foi cortada (RN-02-012). */
export function listarClientes(
  { busca, arquivados }: PedidoDeLista,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaLista> {
  return pedirLista(CAMINHOS_DE_CLIENTE.listar, { busca, arquivados }, dependencias);
}

/** RN-02-011: quem já existe e parece ser a mesma pessoa. É aviso; não impede cadastro. */
export function clientesParecidos(
  { nome, telefone }: Digitado,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaLista> {
  return pedirLista(CAMINHOS_DE_CLIENTE.parecidos, { nome, telefone }, dependencias);
}

export function criarCliente(
  { nome, telefone, observacao }: DadosDoCliente,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaFicha> {
  return pedirFicha(CAMINHOS_DE_CLIENTE.criar, { nome, telefone, observacao }, dependencias);
}

export function abrirCliente(
  id: string,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaFicha> {
  return pedirFicha(CAMINHOS_DE_CLIENTE.abrir, { id }, dependencias);
}

export function editarCliente(
  id: string,
  { nome, telefone, observacao }: DadosDoCliente,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaFicha> {
  return pedirFicha(CAMINHOS_DE_CLIENTE.editar, { id, nome, telefone, observacao }, dependencias);
}

/** RN-02-009 [INVIOLÁVEL]: só o dono. A tela não mostra o botão ao mecânico, e a API recusa. */
export function arquivarCliente(
  id: string,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaFicha> {
  return pedirFicha(CAMINHOS_DE_CLIENTE.arquivar, { id }, dependencias);
}

export function desarquivarCliente(
  id: string,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaFicha> {
  return pedirFicha(CAMINHOS_DE_CLIENTE.desarquivar, { id }, dependencias);
}
