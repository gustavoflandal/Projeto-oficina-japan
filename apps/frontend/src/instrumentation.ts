/**
 * Roda uma vez, quando o servidor do frontend sobe. Sem o endereço da API a subida cai aqui, com
 * o nome da variável, em vez de a primeira tentativa de entrada falhar no balcão.
 *
 * O Next registra o erro lançado aqui e continua de pé, sem atender direito. Por isso o processo
 * é encerrado à mão.
 */
import { carregarConfiguracaoDoServidor } from './servidor/configuracao';

export function register(): void {
  try {
    carregarConfiguracaoDoServidor(process.env);
  } catch (erro) {
    // A mensagem nomeia a variável e nunca repete o valor dela.
    console.error(`O frontend não sobe. ${(erro as Error).message}`);
    process.exit(1);
  }
}
