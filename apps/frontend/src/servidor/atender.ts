/**
 * O que toda rota de dado deste servidor faz: carrega a configuração e entrega o pedido ao
 * repasse, que confere a origem e a sessão. A rota em si só diz qual é a operação.
 */
import { carregarConfiguracaoDoServidor } from './configuracao';
import { repassarDados, type Operacao } from './repassar-dados';

export function atender(requisicao: Request, operacao: Operacao): Promise<Response> {
  const { apiUrl, origemPublica } = carregarConfiguracaoDoServidor(process.env);
  // `fetch` é lido a cada pedido, e não guardado na carga do módulo.
  return repassarDados(requisicao, operacao, {
    apiUrl,
    origemPublica,
    buscar: (endereco, opcoes) => fetch(endereco, opcoes),
  });
}
