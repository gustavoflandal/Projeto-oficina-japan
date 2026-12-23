/** O que está sendo digitado no cadastro ou na edição de veículo, como está na tela. */
import { formatarDia } from '../i18n/formato';
import type { ClienteDoVeiculo, FichaDoVeiculo } from './veiculos';

export const CAMPOS_DE_TEXTO = [
  'placa',
  'modelo',
  'ano',
  'quilometragem',
  'vencimentoShaken',
  'observacao',
] as const;
export type CampoDeTexto = (typeof CAMPOS_DE_TEXTO)[number];

/** Os que têm "deixar sem" explícito: campo esvaziado sozinho nunca limpa (RG-002). */
export const CAMPOS_LIMPAVEIS = ['ano', 'quilometragem', 'vencimentoShaken'] as const;
export type CampoLimpavel = (typeof CAMPOS_LIMPAVEIS)[number];

export type RascunhoDeVeiculo = Readonly<Record<CampoDeTexto, string>> & {
  readonly cliente: ClienteDoVeiculo | null;
  readonly limpar: Readonly<Record<CampoLimpavel, boolean>>;
};

const NADA_A_LIMPAR = Object.freeze({ ano: false, quilometragem: false, vencimentoShaken: false });

export const RASCUNHO_DE_VEICULO_VAZIO: RascunhoDeVeiculo = Object.freeze({
  placa: '',
  modelo: '',
  ano: '',
  quilometragem: '',
  vencimentoShaken: '',
  observacao: '',
  cliente: null,
  limpar: NADA_A_LIMPAR,
});

/** A ficha como texto de formulário. */
export function rascunhoDaFicha(ficha: FichaDoVeiculo): RascunhoDeVeiculo {
  return {
    placa: ficha.placa,
    modelo: ficha.modelo,
    ano: ficha.ano === null ? '' : String(ficha.ano),
    quilometragem: ficha.quilometragem === null ? '' : String(ficha.quilometragem),
    vencimentoShaken:
      ficha.vencimentoShaken === null ? '' : formatarDia(ficha.vencimentoShaken, 'pt'),
    observacao: ficha.observacao ?? '',
    cliente: ficha.cliente,
    limpar: NADA_A_LIMPAR,
  };
}
