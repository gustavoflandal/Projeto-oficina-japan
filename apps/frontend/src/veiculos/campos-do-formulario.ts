/**
 * Os campos de digitar do formulário de veículo: o nome de cada um e o texto dele. Mora fora da
 * tela porque nome de campo não é texto de interface (`sem-texto-fixo.spec.ts`).
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import type { CampoDeTexto } from './rascunho';
import type { CampoDoVeiculo } from './veiculos';

/** Em caracteres, os mesmos de `LIMITES` em backend/src/cadastro/veiculo.service.ts. */
export const LIMITES_DO_VEICULO = { placa: 50, modelo: 200, observacao: 2000 } as const;
/** Folga para ponto de milhar e espaço; a faixa é da API. */
const TAMANHO_DA_MEDIDA = 20;

export interface DescricaoDeCampo {
  readonly nome: CampoDeTexto;
  readonly rotulo: ChaveDeTexto;
  readonly ajuda?: ChaveDeTexto;
  readonly maximo: number;
  /** Só escolhe o teclado do celular. O campo é de TEXTO, sempre. */
  readonly teclado?: 'numeric';
}

export const PLACA: DescricaoDeCampo = {
  nome: 'placa',
  rotulo: 'veiculo.placa',
  ajuda: 'veiculo.placa.ajuda',
  maximo: LIMITES_DO_VEICULO.placa,
};
export const MODELO: DescricaoDeCampo = {
  nome: 'modelo',
  rotulo: 'veiculo.modelo',
  maximo: LIMITES_DO_VEICULO.modelo,
};
export const ANO: DescricaoDeCampo = {
  nome: 'ano',
  rotulo: 'veiculo.ano',
  maximo: TAMANHO_DA_MEDIDA,
  teclado: 'numeric',
};
export const QUILOMETRAGEM: DescricaoDeCampo = {
  nome: 'quilometragem',
  rotulo: 'veiculo.quilometragem',
  ajuda: 'veiculo.quilometragem.ajuda',
  maximo: TAMANHO_DA_MEDIDA,
  teclado: 'numeric',
};
export const VENCIMENTO: DescricaoDeCampo = {
  nome: 'vencimentoShaken',
  rotulo: 'veiculo.vencimento',
  ajuda: 'veiculo.vencimento.ajuda',
  maximo: TAMANHO_DA_MEDIDA,
};

/** Os campos cuja recusa não é um campo de `campo()`. */
export const CAMPO_DO_CLIENTE: CampoDoVeiculo = 'clienteId';
export const CAMPO_DA_OBSERVACAO = 'observacao' satisfies CampoDoVeiculo;
