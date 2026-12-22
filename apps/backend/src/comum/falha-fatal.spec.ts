import { EventEmitter } from 'node:events';
import { instalarBarreiraDeFalhas } from './falha-fatal';

describe('Falha sem tratamento no processo (RG-015)', () => {
  it.each(['uncaughtException', 'unhandledRejection'])(
    '%s: registra mascarado e encerra, em vez de o Node imprimir a pilha crua',
    (evento) => {
      const processo = new EventEmitter();
      const registrado: string[] = [];
      const saidas: number[] = [];
      instalarBarreiraDeFalhas(
        processo,
        (linha) => registrado.push(linha),
        (codigo) => saidas.push(codigo),
      );
      processo.emit(evento, new Error('connect postgres://app:S3nhaDoBanco@db:5432/x'));
      expect(saidas).toEqual([1]);
      expect(registrado.join('\n')).toContain('connect');
      expect(registrado.join('\n')).not.toContain('S3nhaDoBanco');
    },
  );

  it('motivo de rejeição que não é Error também passa pela máscara', () => {
    const processo = new EventEmitter();
    const registrado: string[] = [];
    instalarBarreiraDeFalhas(
      processo,
      (linha) => registrado.push(linha),
      () => undefined,
    );
    processo.emit('unhandledRejection', 'senha=Segredo123');
    expect(registrado.join('\n')).not.toContain('Segredo123');
  });
});
