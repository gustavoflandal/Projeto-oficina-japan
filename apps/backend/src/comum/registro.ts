/**
 * Registro de execução da aplicação: o do Nest, com tudo passando pela máscara de credenciais
 * (RG-015 [INVIOLÁVEL]).
 *
 * É a última barreira. Quem escreve no log já não deve passar credencial; se passar — numa
 * mensagem de erro do banco, numa pilha, num objeto — ela some aqui, para qualquer Logger do
 * processo, inclusive os do próprio Nest.
 */
import { inspect } from 'node:util';
import { ConsoleLogger } from '@nestjs/common';
import { mascararCredenciais } from './mascara';

export class RegistroMascarado extends ConsoleLogger {
  /** `segredos`: valores do processo que não podem aparecer no log em hipótese alguma. */
  constructor(private readonly segredos: readonly string[]) {
    super();
  }

  override log(mensagem: unknown, ...extras: unknown[]): void {
    super.log(this.limpar(mensagem), ...extras.map((extra) => this.limpar(extra)));
  }
  override error(mensagem: unknown, ...extras: unknown[]): void {
    super.error(this.limpar(mensagem), ...extras.map((extra) => this.limpar(extra)));
  }
  override warn(mensagem: unknown, ...extras: unknown[]): void {
    super.warn(this.limpar(mensagem), ...extras.map((extra) => this.limpar(extra)));
  }
  override debug(mensagem: unknown, ...extras: unknown[]): void {
    super.debug(this.limpar(mensagem), ...extras.map((extra) => this.limpar(extra)));
  }
  override verbose(mensagem: unknown, ...extras: unknown[]): void {
    super.verbose(this.limpar(mensagem), ...extras.map((extra) => this.limpar(extra)));
  }
  override fatal(mensagem: unknown, ...extras: unknown[]): void {
    super.fatal(this.limpar(mensagem), ...extras.map((extra) => this.limpar(extra)));
  }

  /** Texto, erro ou objeto: tudo vira texto mascarado. Ausente continua ausente. */
  private limpar(valor: unknown): unknown {
    if (valor === undefined || valor === null) return valor;
    const texto =
      typeof valor === 'string'
        ? valor
        : valor instanceof Error
          ? (valor.stack ?? valor.message)
          : inspect(valor, { depth: 4, breakLength: Infinity });
    return mascararCredenciais(texto, this.segredos);
  }
}
