/** Apoio dos testes das telas de veículo. Só os testes importam. */
import type { FichaDoVeiculo, VeiculoDaLista } from './veiculos';

export const ID_DO_COROLLA = '0e000000-0000-4000-8000-0000000000c1';
export const ID_DA_DONA = '0c000000-0000-4000-8000-0000000000a1';

export const corolla: VeiculoDaLista = {
  id: ID_DO_COROLLA,
  placa: '品川 300 あ 12-34',
  modelo: 'Toyota Corolla',
  cliente: { id: ID_DA_DONA, nome: '山田太郎', arquivado: false },
  vencimentoShaken: '2027-03-31',
  vencido: false,
};

export const fichaDoCorolla: FichaDoVeiculo = {
  ...corolla,
  cliente: { id: ID_DA_DONA, nome: '山田太郎', arquivado: false },
  ano: 2018,
  quilometragem: 82000,
  observacao: 'Pneu dianteiro gasto',
  arquivado: false,
};
