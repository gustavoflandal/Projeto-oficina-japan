import { atender } from '../../../../servidor/atender';
import { LEITURA_DA_SESSAO } from '../../../../servidor/repassar-dados';

export const dynamic = 'force-dynamic';

export function POST(requisicao: Request): Promise<Response> {
  return atender(requisicao, LEITURA_DA_SESSAO);
}
