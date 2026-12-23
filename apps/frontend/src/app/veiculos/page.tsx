import type { ReactElement } from 'react';
import { TELAS } from '../../clientes/estado-do-painel';
import { PainelDoBalcao } from '../clientes/painel-de-clientes';

export default function PaginaDeVeiculos(): ReactElement {
  return <PainelDoBalcao telaInicial={TELAS.veiculos} />;
}
