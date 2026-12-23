import { atender } from '../../../../servidor/atender';
import { OPERACOES_DE_VEICULO } from '../../../../servidor/operacoes-de-veiculo';

export const dynamic = 'force-dynamic';

export function POST(requisicao: Request): Promise<Response> {
  return atender(requisicao, OPERACOES_DE_VEICULO.desarquivar);
}
