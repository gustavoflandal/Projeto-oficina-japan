/**
 * O cadastro de veículo visto da página. O mesmo desenho de `clientes/clientes.ts`, e o mesmo
 * pedido: POST com tudo no corpo, com a marca da sessão (ADR-0026). Nada do que a API manda chega
 * à tela sem ter a forma esperada.
 *
 * RN-03-010 [INVIOLÁVEL]: não existe função de remover veículo, e não se acrescenta uma.
 */
import { indisponivel, pedir, type DependenciasDeCliente, type Falha } from '../clientes/clientes';

export const CAMINHOS_DE_VEICULO = {
  listar: '/api/veiculos/listar',
  criar: '/api/veiculos/criar',
  abrir: '/api/veiculos/abrir',
  editar: '/api/veiculos/editar',
  arquivar: '/api/veiculos/arquivar',
  desarquivar: '/api/veiculos/desarquivar',
} as const;

/** Os nomes dos campos como a API os diz numa recusa. */
export const CAMPOS_DO_VEICULO = [
  'placa',
  'clienteId',
  'modelo',
  'ano',
  'quilometragem',
  'vencimentoShaken',
  'observacao',
] as const;
export type CampoDoVeiculo = (typeof CAMPOS_DO_VEICULO)[number];

/** RN-03-005 e RN-03-009: avisos que nunca bloqueiam. */
export const AVISOS_DO_VEICULO = [
  'VEI_PLACA_NAO_PARECE_JAPONESA',
  'VEI_QUILOMETRAGEM_MENOR',
] as const;
export type AvisoDoVeiculo = (typeof AVISOS_DO_VEICULO)[number];

export interface ClienteDoVeiculo {
  readonly id: string;
  readonly nome: string;
  readonly arquivado: boolean;
}

/** ADR-0027: o que a API manda na lista, no lugar do cliente arquivado, a quem não é dono. */
export interface ClienteOculto {
  readonly id: null;
  readonly nome: null;
  readonly arquivado: true;
}

export interface VeiculoDaLista {
  readonly id: string;
  readonly placa: string;
  readonly modelo: string;
  readonly cliente: ClienteDoVeiculo | ClienteOculto;
  /** `AAAA-MM-DD` (RG-004), ou nulo. */
  readonly vencimentoShaken: string | null;
  /** RN-03-008: quem apura é a API, em JST. A tela não compara datas. */
  readonly vencido: boolean;
  /** ADR-0028: só vem `true` para o dono que pediu os arquivados. */
  readonly arquivado: boolean;
}

export interface FichaDoVeiculo extends VeiculoDaLista {
  readonly cliente: ClienteDoVeiculo;
  readonly ano: number | null;
  readonly quilometragem: number | null;
  readonly observacao: string | null;
}

/**
 * O corpo de uma gravação: campo ausente fica como está, nulo limpa. Quem o monta é `envio.ts`, e
 * só ele: é lá que se garante que nenhum nulo nasce de texto mal digitado (RG-002).
 */
export interface CorpoDoVeiculo {
  readonly placa?: string;
  readonly clienteId?: string;
  readonly modelo?: string;
  readonly ano?: number | null;
  readonly quilometragem?: number | null;
  readonly vencimentoShaken?: string | null;
  readonly observacao?: string;
}

export interface PedidoDeVeiculos {
  readonly busca: string;
  /** Só os veículos deste cliente (DOC-02 §6). */
  readonly cliente?: string;
  /** Pede a busca também pelo nome de cliente arquivado. A API decide, pelo banco. */
  readonly clienteArquivado: boolean;
  /** Pede os veículos arquivados junto. A API decide, pelo banco. */
  readonly arquivados: boolean;
}

export type FalhaDoVeiculo = Falha<CampoDoVeiculo>;

export type ResultadoDaListaDeVeiculos =
  | { readonly situacao: 'OK'; readonly veiculos: VeiculoDaLista[]; readonly cortada: boolean }
  | FalhaDoVeiculo;

export type ResultadoDoVeiculo =
  | {
      readonly situacao: 'OK';
      readonly ficha: FichaDoVeiculo;
      readonly avisos: readonly AvisoDoVeiculo[];
    }
  | FalhaDoVeiculo;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

type Objeto = Readonly<Record<string, unknown>>;
const ehObjeto = (valor: unknown): valor is Objeto => typeof valor === 'object' && valor !== null;
const ehId = (valor: unknown): valor is string => typeof valor === 'string' && UUID.test(valor);
const ehInteiroOuNulo = (valor: unknown): valor is number | null =>
  valor === null || (typeof valor === 'number' && Number.isSafeInteger(valor));

function lerCliente(valor: unknown): ClienteDoVeiculo | ClienteOculto | null {
  if (!ehObjeto(valor)) return null;
  const { id, nome, arquivado } = valor;
  // A forma oculta é uma só (ADR-0027): sem identificador, sem nome, e arquivado.
  if (id === null && nome === null && arquivado === true) return { id, nome, arquivado };
  if (!ehId(id) || typeof nome !== 'string' || typeof arquivado !== 'boolean') return null;
  return { id, nome, arquivado };
}

function lerVeiculo(valor: unknown): VeiculoDaLista | null {
  if (!ehObjeto(valor)) return null;
  const { id, placa, modelo, vencimentoShaken, vencido, arquivado } = valor;
  const cliente = lerCliente(valor.cliente);
  if (!ehId(id) || typeof placa !== 'string' || typeof modelo !== 'string') return null;
  if (cliente === null || typeof vencido !== 'boolean') return null;
  // Sem "arquivado" não se presume ativo: a marca em texto depende deste campo.
  if (typeof arquivado !== 'boolean') return null;
  if (
    vencimentoShaken !== null &&
    !(typeof vencimentoShaken === 'string' && DATA.test(vencimentoShaken))
  ) {
    return null;
  }
  return { id, placa, modelo, cliente, vencimentoShaken, vencido, arquivado };
}

function lerFicha(valor: unknown): FichaDoVeiculo | null {
  const veiculo = lerVeiculo(valor);
  if (veiculo === null || veiculo.cliente.id === null) return null;
  const { ano, quilometragem, observacao } = valor as Objeto;
  if (!ehInteiroOuNulo(ano) || !ehInteiroOuNulo(quilometragem)) return null;
  if (observacao !== null && typeof observacao !== 'string') return null;
  return { ...veiculo, cliente: veiculo.cliente, ano, quilometragem, observacao };
}

export async function listarVeiculos(
  { busca, cliente, clienteArquivado, arquivados }: PedidoDeVeiculos,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDaListaDeVeiculos> {
  const resultado = await pedir(
    CAMINHOS_DE_VEICULO.listar,
    { busca, cliente, clienteArquivado, arquivados },
    dependencias,
    CAMPOS_DO_VEICULO,
  );
  if ('situacao' in resultado) return resultado;
  const { aceito, resposta } = resultado;
  if (!ehObjeto(aceito) || !Array.isArray(aceito.veiculos) || typeof aceito.cortada !== 'boolean') {
    return indisponivel(resposta);
  }
  const veiculos: VeiculoDaLista[] = [];
  for (const item of aceito.veiculos as unknown[]) {
    const veiculo = lerVeiculo(item);
    if (veiculo === null) return indisponivel(resposta);
    veiculos.push(veiculo);
  }
  return { situacao: 'OK', veiculos, cortada: aceito.cortada };
}

async function pedirFicha(
  caminho: string,
  corpo: unknown,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDoVeiculo> {
  const resultado = await pedir(caminho, corpo, dependencias, CAMPOS_DO_VEICULO);
  if ('situacao' in resultado) return resultado;
  const ficha = lerFicha(resultado.aceito);
  if (ficha === null) return indisponivel(resultado.resposta);
  // Só a gravação manda avisos. Código que a tela não conhece não vira frase inventada.
  const { avisos } = resultado.aceito as Objeto;
  const conhecidos = Array.isArray(avisos)
    ? AVISOS_DO_VEICULO.filter((aviso) => (avisos as unknown[]).includes(aviso))
    : [];
  return { situacao: 'OK', ficha, avisos: conhecidos };
}

export function criarVeiculo(
  corpo: CorpoDoVeiculo,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDoVeiculo> {
  return pedirFicha(CAMINHOS_DE_VEICULO.criar, corpo, dependencias);
}

export function abrirVeiculo(
  id: string,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDoVeiculo> {
  return pedirFicha(CAMINHOS_DE_VEICULO.abrir, { id }, dependencias);
}

export function editarVeiculo(
  id: string,
  corpo: CorpoDoVeiculo,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDoVeiculo> {
  return pedirFicha(CAMINHOS_DE_VEICULO.editar, { ...corpo, id }, dependencias);
}

/** RN-03-011 [INVIOLÁVEL]: só o dono. A tela não mostra o botão ao mecânico, e a API recusa. */
export function arquivarVeiculo(
  id: string,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDoVeiculo> {
  return pedirFicha(CAMINHOS_DE_VEICULO.arquivar, { id }, dependencias);
}

export function desarquivarVeiculo(
  id: string,
  dependencias: DependenciasDeCliente,
): Promise<ResultadoDoVeiculo> {
  return pedirFicha(CAMINHOS_DE_VEICULO.desarquivar, { id }, dependencias);
}
