/**
 * As operações do cadastro de cliente que o navegador pode pedir, e como cada uma vira pedido à
 * API (rotas do DOC-02, entregues pelo backend).
 *
 * O corpo que vem do navegador é conferido aqui pela FORMA, e só por ela: campo que a operação
 * não conhece é recusado, e não ignorado; tipo errado é recusado. Obrigatoriedade, tamanho e
 * escrita são da API, que responde com o código de cada regra.
 *
 * O identificador vira trecho do endereço da API. Só passa o que é UUID, inteiro: sem isso,
 * `../autenticacao/entrar` ou `x/arquivar` escolheriam outra rota com a sessão de quem pediu.
 *
 * RN-02-007 [INVIOLÁVEL]: não há operação de remover cliente, e não se acrescenta uma.
 */
import type { Operacao, PedidoParaApi } from './repassar-dados';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O mesmo teto do nome na API: termo maior que isso não é nome nem telefone. */
const TAMANHO_MAXIMO_DA_BUSCA = 200;

/** ADR-0022: a leitura em kana saiu do cadastro. Quem a mandar recebe 400 aqui, como na API. */
const CAMPOS_DO_CADASTRO = ['nome', 'telefone', 'observacao'] as const;
const CAMPOS_DO_AVISO = ['nome', 'telefone'] as const;

type Objeto = Readonly<Record<string, unknown>>;

/** Objeto simples cujas chaves estão todas em `aceitas`, ou null. */
function objetoCom(corpo: unknown, aceitas: readonly string[]): Objeto | null {
  if (typeof corpo !== 'object' || corpo === null || Array.isArray(corpo)) return null;
  const objeto = corpo as Objeto;
  return Object.keys(objeto).every((chave) => aceitas.includes(chave)) ? objeto : null;
}

const ehId = (valor: unknown): valor is string => typeof valor === 'string' && UUID.test(valor);

/**
 * Copia os campos de texto presentes. Texto ou nulo passam — nulo é "sem valor", como na API —,
 * menos no nome, que não tem como ser nulo. Devolve null se algum campo tem outro tipo.
 */
function camposDeTexto(objeto: Objeto, campos: readonly string[]): Record<string, unknown> | null {
  const copia: Record<string, unknown> = {};
  for (const campo of campos) {
    if (!Object.hasOwn(objeto, campo)) continue;
    const valor = objeto[campo];
    const aceito = typeof valor === 'string' || (valor === null && campo !== 'nome');
    if (!aceito) return null;
    copia[campo] = valor;
  }
  return copia;
}

function comCorpo(montar: (corpo: unknown) => PedidoParaApi | null): Operacao {
  return { leCorpo: true, montar };
}

/** Operação que só leva o identificador: abrir, arquivar e desarquivar. */
function peloId(metodo: 'GET' | 'POST', sufixo: '' | '/arquivar' | '/desarquivar'): Operacao {
  return comCorpo((corpo) => {
    const objeto = objetoCom(corpo, ['id']);
    if (objeto === null || !ehId(objeto.id)) return null;
    return { metodo, caminho: `/clientes/${objeto.id}${sufixo}` };
  });
}

export const OPERACOES_DE_CLIENTE = {
  /**
   * `arquivados: true` PEDE os arquivados (RN-02-013 [INVIOLÁVEL]). É pedido, não permissão: quem
   * decide é a API, pelo papel lido no banco. Este servidor não sabe o papel de ninguém.
   */
  listar: comCorpo((corpo) => {
    const objeto = objetoCom(corpo, ['busca', 'arquivados']);
    if (objeto === null) return null;
    const { busca, arquivados } = objeto;
    if (busca !== undefined && typeof busca !== 'string') return null;
    if (busca !== undefined && busca.length > TAMANHO_MAXIMO_DA_BUSCA) return null;
    if (arquivados !== undefined && typeof arquivados !== 'boolean') return null;
    const consulta = new URLSearchParams();
    if (busca !== undefined && busca !== '') consulta.set('busca', busca);
    if (arquivados === true) consulta.set('arquivados', 'incluir');
    const texto = consulta.toString();
    return { metodo: 'GET', caminho: texto === '' ? '/clientes' : `/clientes?${texto}` };
  }),

  /** RN-02-011: o que está sendo digitado vai no corpo, também daqui para a API (DOC-02 §6). */
  parecidos: comCorpo((corpo) => {
    const objeto = objetoCom(corpo, CAMPOS_DO_AVISO);
    if (objeto === null) return null;
    // No aviso o nome pode faltar, mas se vier é texto ou nulo, como os outros.
    for (const campo of CAMPOS_DO_AVISO) {
      const valor = objeto[campo];
      if (valor !== undefined && valor !== null && typeof valor !== 'string') return null;
    }
    return { metodo: 'POST', caminho: '/clientes/parecidos', corpo: { ...objeto } };
  }),

  criar: comCorpo((corpo) => {
    const objeto = objetoCom(corpo, CAMPOS_DO_CADASTRO);
    const campos = objeto === null ? null : camposDeTexto(objeto, CAMPOS_DO_CADASTRO);
    return campos === null ? null : { metodo: 'POST', caminho: '/clientes', corpo: campos };
  }),

  abrir: peloId('GET', ''),

  editar: comCorpo((corpo) => {
    const objeto = objetoCom(corpo, ['id', ...CAMPOS_DO_CADASTRO]);
    if (objeto === null || !ehId(objeto.id)) return null;
    const campos = camposDeTexto(objeto, CAMPOS_DO_CADASTRO);
    if (campos === null) return null;
    return { metodo: 'PATCH', caminho: `/clientes/${objeto.id}`, corpo: campos };
  }),

  /** RN-02-009 [INVIOLÁVEL]: só o dono. Quem cobra é a guarda da API. */
  arquivar: peloId('POST', '/arquivar'),
  desarquivar: peloId('POST', '/desarquivar'),
} as const satisfies Record<string, Operacao>;

export type NomeDeOperacaoDeCliente = keyof typeof OPERACOES_DE_CLIENTE;
