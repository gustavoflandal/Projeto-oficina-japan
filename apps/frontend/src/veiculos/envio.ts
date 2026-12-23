/**
 * Do formulário ao corpo do pedido. É o único lugar que monta uma gravação de veículo.
 *
 * RG-002 [INVIOLÁVEL] e a armadilha da Task 8: nulo APAGA. Daqui só sai nulo quando a pessoa
 * marcou "deixar sem". Campo esvaziado sem marcar, num veículo que tinha valor, é recusado com a
 * explicação; texto que não é número ou data é recusado. Nenhum dos dois vira nulo nem some.
 *
 * Na edição só vai o que MUDOU: ausente mantém. Assim uma ficha aberta há uma hora não regrava o
 * que outro balcão alterou nos campos em que ninguém mexeu aqui.
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import { lerData, lerInteiro, type Lido } from './digitado';
import { rascunhoDaFicha, type CampoLimpavel, type RascunhoDeVeiculo } from './rascunho';
import type { CampoDoVeiculo, CorpoDoVeiculo, FichaDoVeiculo } from './veiculos';

export type Envio =
  | { readonly ok: true; readonly corpo: CorpoDoVeiculo }
  | { readonly ok: false; readonly campo: CampoDoVeiculo; readonly chave: ChaveDeTexto };

const INVALIDO = {
  ano: 'erro.veiculo.ano-invalido',
  quilometragem: 'erro.veiculo.quilometragem-invalida',
  vencimentoShaken: 'erro.veiculo.vencimento-invalido',
} as const satisfies Record<CampoLimpavel, ChaveDeTexto>;

const ESVAZIADO = {
  ano: 'erro.veiculo.ano-esvaziado',
  quilometragem: 'erro.veiculo.quilometragem-esvaziada',
  vencimentoShaken: 'erro.veiculo.vencimento-esvaziado',
} as const satisfies Record<CampoLimpavel, ChaveDeTexto>;

/** `original` nulo é cadastro. */
export function montarEnvio(rascunho: RascunhoDeVeiculo, original: FichaDoVeiculo | null): Envio {
  const antes = original === null ? null : rascunhoDaFicha(original);
  const corpo: Record<string, unknown> = {};

  const texto = (campo: 'placa' | 'modelo' | 'observacao'): void => {
    if (antes === null || rascunho[campo] !== antes[campo]) corpo[campo] = rascunho[campo];
  };

  let recusa: Envio | null = null;
  const medida = <T>(campo: CampoLimpavel, ler: (texto: string) => Lido<T>): void => {
    if (recusa !== null) return;
    const gravado = original === null ? null : original[campo];
    if (rascunho.limpar[campo]) {
      if (gravado !== null) corpo[campo] = null;
      return;
    }
    // Ninguém mexeu: não se relê nem se regrava.
    if (antes !== null && rascunho[campo] === antes[campo]) return;
    const lido = ler(rascunho[campo]);
    if (lido.tipo === 'INVALIDO') {
      recusa = { ok: false, campo, chave: INVALIDO[campo] };
    } else if (lido.tipo === 'VAZIO') {
      if (gravado !== null) recusa = { ok: false, campo, chave: ESVAZIADO[campo] };
    } else if (lido.valor !== gravado) {
      corpo[campo] = lido.valor;
    }
  };

  texto('placa');
  const { cliente } = rascunho;
  if (cliente === null) {
    return { ok: false, campo: 'clienteId', chave: 'erro.veiculo.cliente-obrigatorio' };
  }
  if (original === null || cliente.id !== original.cliente.id) corpo.clienteId = cliente.id;
  texto('modelo');
  medida('ano', lerInteiro);
  medida('quilometragem', lerInteiro);
  medida('vencimentoShaken', lerData);
  texto('observacao');
  return recusa ?? { ok: true, corpo: corpo as CorpoDoVeiculo };
}
