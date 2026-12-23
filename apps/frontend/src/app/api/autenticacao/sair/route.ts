import { carregarConfiguracaoDoServidor } from '../../../../servidor/configuracao';
import { repassarSaida } from '../../../../servidor/repassar-saida';

export const dynamic = 'force-dynamic';

export function POST(requisicao: Request): Promise<Response> {
  const { apiUrl, origemPublica } = carregarConfiguracaoDoServidor(process.env);
  return repassarSaida(requisicao, {
    apiUrl,
    origemPublica,
    buscar: (endereco, opcoes) => fetch(endereco, opcoes),
  });
}
