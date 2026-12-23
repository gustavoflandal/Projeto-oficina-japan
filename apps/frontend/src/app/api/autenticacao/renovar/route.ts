import { carregarConfiguracaoDoServidor } from '../../../../servidor/configuracao';
import { repassarRenovacao } from '../../../../servidor/repassar-entrada';

export const dynamic = 'force-dynamic';

export function POST(requisicao: Request): Promise<Response> {
  const { apiUrl, origemPublica } = carregarConfiguracaoDoServidor(process.env);
  return repassarRenovacao(requisicao, { apiUrl, origemPublica, buscar: fetch });
}
