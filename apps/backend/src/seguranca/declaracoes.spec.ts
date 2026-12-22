import { Reflector } from '@nestjs/core';
import {
  Autenticada,
  DeclaracaoDeAcesso,
  ehPapel,
  papelSatisfaz,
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

  /**
   * RG-016: toda rota declara exatamente UMA. Com duas, vale a que o decorador de cima gravou por
   * último — @Publica sobre @Autenticada('dono') seria rota aberta com cara de protegida.
   */
  describe('duas declarações no mesmo método derrubam a carga do controlador', () => {
    const declaracoes: [string, () => MethodDecorator][] = [
      ['@Publica', () => Publica('motivo')],
      ['@Autenticada()', () => Autenticada()],
      ["@Autenticada('dono')", () => Autenticada('dono')],
      ["@Autenticada('mecanico')", () => Autenticada('mecanico')],
    ];
    const pares = declaracoes.flatMap(([de, primeira]) =>
      declaracoes.map(([sobre, segunda]) => [sobre, de, primeira, segunda] as const),
    );

    test.each(pares)('%s sobre %s', (_sobre, _de, primeira, segunda) => {
      class Controlador {
        rota(): void {}
      }
      const descritor = Object.getOwnPropertyDescriptor(Controlador.prototype, 'rota')!;
      // Decorador roda de baixo para cima: o de baixo declara, o de cima encontra a declaração.
      primeira()(Controlador.prototype, 'rota', descritor);
      const antes = new Reflector().get<DeclaracaoDeAcesso>(
        META_ACESSO,
        Controlador.prototype.rota,
      );
      expect(() => segunda()(Controlador.prototype, 'rota', descritor)).toThrow(
        /Controlador\.rota já tem declaração de acesso/,
      );
      // E a primeira fica como estava: a segunda não chegou a gravar.
      expect(new Reflector().get(META_ACESSO, Controlador.prototype.rota)).toEqual(antes);
    });

    test('pela sintaxe de decorador, como num controlador de verdade', () => {
      expect(() => {
        class Controlador {
          @Publica('aberta por engano')
          @Autenticada('dono')
          arquivar(): void {}
        }
        return Controlador;
      }).toThrow(/Controlador\.arquivar já tem declaração de acesso/);
    });

    test('métodos diferentes da mesma classe declaram cada um a sua', () => {
      class Controlador {
        @Publica('sonda')
        aberta(): void {}

        @Autenticada('dono')
        fechada(): void {}
      }
      const ler = (metodo: () => void) => new Reflector().get(META_ACESSO, metodo);
      expect(ler(Controlador.prototype.aberta)).toEqual({ tipo: 'PUBLICA', motivo: 'sonda' });
      expect(ler(Controlador.prototype.fechada)).toEqual({
        tipo: 'AUTENTICADA',
        exigePapel: 'dono',
      });
    });
  });

  test.each([
    ['@Publica', () => Publica('motivo')],
    ['@Autenticada', () => Autenticada('dono')],
  ] as [string, () => MethodDecorator][])(
    '%s na classe, e não no método, derruba a carga: a guarda só lê declaração de método',
    (_, declaracao) => {
      class Controlador {}
      expect(() => (declaracao() as unknown as ClassDecorator)(Controlador)).toThrow(
        /só vale em método/,
      );
    },
  );

  /** ADR-0020: o dono faz tudo. O papel declarado na rota é o mínimo. */
  test('papel exigido é papel mínimo: o dono satisfaz qualquer exigência', () => {
    expect(papelSatisfaz('dono', 'dono')).toBe(true);
    expect(papelSatisfaz('dono', 'mecanico')).toBe(true);
    expect(papelSatisfaz('mecanico', 'mecanico')).toBe(true);
    expect(papelSatisfaz('mecanico', 'dono')).toBe(false);
  });

  test('valor que não é papel não satisfaz nada, nem é exigência que alguém satisfaça', () => {
    for (const estranho of ['gerente', 'DONO', '', null, undefined]) {
      for (const papel of PAPEIS) {
        expect(papelSatisfaz(estranho as never, papel)).toBe(false);
        expect(papelSatisfaz(papel, estranho as never)).toBe(false);
      }
    }
  });

  test('os papéis são exatamente os dois da restrição do banco', () => {
    expect([...PAPEIS]).toEqual(['dono', 'mecanico']);
    expect(ehPapel('dono')).toBe(true);
    expect(ehPapel('mecanico')).toBe(true);
    for (const invalido of ['gerente', 'DONO', ' dono', 'mecânico', '', null, undefined, 1, []]) {
      expect(ehPapel(invalido), JSON.stringify(invalido)).toBe(false);
    }
  });
});
