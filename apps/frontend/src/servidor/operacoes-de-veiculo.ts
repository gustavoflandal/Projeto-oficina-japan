/**
 * As operações do cadastro de veículo que o navegador pode pedir (DOC-03). O mesmo desenho de
 * `operacoes-de-cliente.ts`: aqui se confere só a FORMA; regra é da API.
 *
 * RG-002 [INVIOLÁVEL]: ano e quilometragem só passam como inteiro ou nulo. Nulo é "limpar" para a
 * API, e este servidor NÃO tem como saber se o nulo foi pedido ou se é um `NaN` que o JSON da
 * página converteu: quem garante isso é a página (`veiculos/envio.ts`).
 *
 * `arquivados: true` PEDE os veículos arquivados (ADR-0028). Quem decide é a API, pelo banco.
 *
 * RN-03-010 [INVIOLÁVEL]: não há operação de remover veículo, e não se acrescenta uma.
 */
import type { Operacao, PedidoParaApi } from './repassar-dados';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** O teto da busca, o mesmo do modelo na API. */
const TAMANHO_MAXIMO_DA_BUSCA = 200;

const CAMPOS = [
  'placa',
  'clienteId',
  'modelo',
  'ano',
  'quilometragem',
  'vencimentoShaken',
  'observacao',
] as const;

type Objeto = Readonly<Record<string, unknown>>;

function objetoCom(corpo: unknown, aceitas: readonly string[]): Objeto | null {
  if (typeof corpo !== 'object' || corpo === null || Array.isArray(corpo)) return null;
  const objeto = corpo as Objeto;
  return Object.keys(objeto).every((chave) => aceitas.includes(chave)) ? objeto : null;
}

const ehId = (valor: unknown): valor is string => typeof valor === 'string' && UUID.test(valor);
const ehTexto = (valor: unknown): boolean => typeof valor === 'string';
const ehTextoOuNulo = (valor: unknown): boolean => valor === null || typeof valor === 'string';
const ehInteiroOuNulo = (valor: unknown): boolean => valor === null || Number.isSafeInteger(valor);

/** A forma de cada campo. Placa, modelo e cliente são obrigatórios na API: nulo não é deles. */
const FORMA: Readonly<Record<(typeof CAMPOS)[number], (valor: unknown) => boolean>> = {
  placa: ehTexto,
  clienteId: ehId,
  modelo: ehTexto,
  ano: ehInteiroOuNulo,
  quilometragem: ehInteiroOuNulo,
  vencimentoShaken: ehTextoOuNulo,
  observacao: ehTextoOuNulo,
};

/** Os campos presentes, todos na forma, ou null. */
function campos(objeto: Objeto): Record<string, unknown> | null {
  const copia: Record<string, unknown> = {};
  for (const campo of CAMPOS) {
    if (!Object.hasOwn(objeto, campo)) continue;
    if (!FORMA[campo](objeto[campo])) return null;
    copia[campo] = objeto[campo];
  }
  return copia;
}

function comCorpo(montar: (corpo: unknown) => PedidoParaApi | null): Operacao {
  return { leCorpo: true, montar };
}

function peloId(metodo: 'GET' | 'POST', sufixo: '' | '/arquivar' | '/desarquivar'): Operacao {
  return comCorpo((corpo) => {
    const objeto = objetoCom(corpo, ['id']);
    if (objeto === null || !ehId(objeto.id)) return null;
    return { metodo, caminho: `/veiculos/${objeto.id}${sufixo}` };
  });
}

export const OPERACOES_DE_VEICULO = {
  /**
   * `clienteArquivado: true` PEDE que a busca case também o nome de cliente arquivado
   * (RN-02-013 [INVIOLÁVEL], ADR-0027). Quem decide é a API, pelo papel lido no banco.
   */
  listar: comCorpo((corpo) => {
    const objeto = objetoCom(corpo, ['busca', 'cliente', 'clienteArquivado', 'arquivados']);
    if (objeto === null) return null;
    const { busca, cliente, clienteArquivado, arquivados } = objeto;
    if (arquivados !== undefined && typeof arquivados !== 'boolean') return null;
    if (busca !== undefined && typeof busca !== 'string') return null;
    if (busca !== undefined && busca.length > TAMANHO_MAXIMO_DA_BUSCA) return null;
    if (cliente !== undefined && !ehId(cliente)) return null;
    if (clienteArquivado !== undefined && typeof clienteArquivado !== 'boolean') return null;
    const consulta = new URLSearchParams();
    if (busca !== undefined && busca !== '') consulta.set('busca', busca);
    if (cliente !== undefined) consulta.set('cliente', cliente);
    if (clienteArquivado === true) consulta.set('cliente_arquivado', 'incluir');
    if (arquivados === true) consulta.set('arquivados', 'incluir');
    const texto = consulta.toString();
    return { metodo: 'GET', caminho: texto === '' ? '/veiculos' : `/veiculos?${texto}` };
  }),

  criar: comCorpo((corpo) => {
    const objeto = objetoCom(corpo, CAMPOS);
    const copia = objeto === null ? null : campos(objeto);
    return copia === null ? null : { metodo: 'POST', caminho: '/veiculos', corpo: copia };
  }),

  abrir: peloId('GET', ''),

  editar: comCorpo((corpo) => {
    const objeto = objetoCom(corpo, ['id', ...CAMPOS]);
    if (objeto === null || !ehId(objeto.id)) return null;
    const copia = campos(objeto);
    if (copia === null) return null;
    return { metodo: 'PATCH', caminho: `/veiculos/${objeto.id}`, corpo: copia };
  }),

  /** RN-03-011 [INVIOLÁVEL]: só o dono. Quem cobra é a guarda da API. */
  arquivar: peloId('POST', '/arquivar'),
  desarquivar: peloId('POST', '/desarquivar'),
} as const satisfies Record<string, Operacao>;
