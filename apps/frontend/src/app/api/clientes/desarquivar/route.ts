import { atender } from '../../../../servidor/atender';
import { OPERACOES_DE_CLIENTE } from '../../../../servidor/operacoes-de-cliente';

export const dynamic = 'force-dynamic';

export function POST(requisicao: Request): Promise<Response> {
  return atender(requisicao, OPERACOES_DE_CLIENTE.desarquivar);
}
