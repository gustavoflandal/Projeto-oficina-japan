/**
 * Última barreira do processo (RG-015 [INVIOLÁVEL]): exceção não capturada e promessa rejeitada
 * sem tratamento. Sem isto o Node imprime a pilha crua, por fora do registro e da máscara, e a
 * mensagem de um erro do banco pode carregar o endereço de conexão com a senha.
 */
import { mascararCredenciais } from './mascara';

interface EmissorDeFalhas {
  on(evento: string, ouvinte: (motivo: unknown) => void): unknown;
}

export function instalarBarreiraDeFalhas(
  processo: EmissorDeFalhas,
  registrar: (linha: string) => void,
  sair: (codigo: number) => void,
): void {
  for (const evento of ['uncaughtException', 'unhandledRejection']) {
    processo.on(evento, (motivo) => {
      const texto = motivo instanceof Error ? (motivo.stack ?? motivo.message) : String(motivo);
      registrar(mascararCredenciais(`${evento}: ${texto}`));
      // Estado desconhecido: o processo encerra e o orquestrador sobe outro.
      sair(1);
    });
  }
}
