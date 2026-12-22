import { Reflector } from '@nestjs/core';
import {
  Autenticada,
  DeclaracaoDeAcesso,
  ehPapel,
  META_ACESSO,
  PAPEIS,
  Publica,
} from './declaracoes';

/** A declaração como a guarda a lê: metadado no método. */
function declaracaoDe(decorador: MethodDecorator): DeclaracaoDeAcesso | undefined {
  class Controlador {
    rota(): void {}
  }
  const descritor = Object.getOwnPropertyDescriptor(Controlador.prototype, 'rota')!;
  decorador(Controlador.prototype, 'rota', descritor);
  return new Reflector().get<DeclaracaoDeAcesso | undefined>(
    META_ACESSO,
    Controlador.prototype.rota,
  );
}

describe('Declaração de acesso', () => {
  test('@Autenticada() declara a rota sem exigir papel', () => {
    const declaracao = declaracaoDe(Autenticada());
    expect(declaracao).toEqual({ tipo: 'AUTENTICADA' });
    expect(Object.keys(declaracao!)).toEqual(['tipo']);
  });

  test("@Autenticada('dono') e @Autenticada('mecanico') gravam o papel exigido", () => {
    expect(declaracaoDe(Autenticada('dono'))).toEqual({ tipo: 'AUTENTICADA', exigePapel: 'dono' });
    expect(declaracaoDe(Autenticada('mecanico'))).toEqual({
      tipo: 'AUTENTICADA',
      exigePapel: 'mecanico',
    });
  });

  test('@Publica guarda o motivo e nenhum papel', () => {
    expect(declaracaoDe(Publica('sonda'))).toEqual({ tipo: 'PUBLICA', motivo: 'sonda' });
  });

  test.each(['gerente', 'DONO', 'Dono', ' dono', 'dono ', 'mecânico', '', null, 0, false, {}])(
    '@Autenticada(%j) derruba a carga do controlador: papel que não existe não vira rota',
    (invalido) => {
      expect(() => Autenticada(invalido as never)).toThrow(/papel que não existe/);
    },
  );

  test('os papéis são exatamente os dois da restrição do banco', () => {
    expect([...PAPEIS]).toEqual(['dono', 'mecanico']);
    expect(ehPapel('dono')).toBe(true);
    expect(ehPapel('mecanico')).toBe(true);
    for (const invalido of ['gerente', 'DONO', ' dono', 'mecânico', '', null, undefined, 1, []]) {
      expect(ehPapel(invalido), JSON.stringify(invalido)).toBe(false);
    }
  });
});
