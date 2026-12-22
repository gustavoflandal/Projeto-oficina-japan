import { carregarConfiguracaoDoServidor } from '../../../../servidor/configuracao';
import { repassarEntrada } from '../../../../servidor/repassar-entrada';

export const dynamic = 'force-dynamic';

export function POST(requisicao: Request): Promise<Response> {
  const { apiUrl } = carregarConfiguracaoDoServidor(process.env);
  return repassarEntrada(requisicao, { apiUrl, buscar: fetch });
}
