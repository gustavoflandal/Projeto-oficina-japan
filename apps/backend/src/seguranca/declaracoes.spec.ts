import { SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  Autenticada,
  DeclaracaoDeAcesso,
  declaracaoDeAcesso,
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

  /**
   * Decorador que embrulha o método devolve uma função nova, sem o metadado da antiga. Procurar a
   * declaração anterior no metadado não a acharia; o registro é por classe e nome do método.
   */
  describe('decorador que embrulha o método, no meio de duas declarações', () => {
    const Embrulhado = (): MethodDecorator => (_alvo, _nome, descritor) => {
      const original = descritor.value as unknown as (...argumentos: unknown[]) => unknown;
      (descritor as PropertyDescriptor).value = function (this: unknown, ...a: unknown[]) {
        return original.apply(this, a);
      };
      return descritor;
    };

    test("@Publica sobre embrulho sobre @Autenticada('dono') derruba a carga", () => {
      expect(() => {
        class Controlador {
          @Publica('aberta por engano')
          @Embrulhado()
          @Autenticada('dono')
          arquivar(): void {}
        }
        return Controlador;
      }).toThrow(/Controlador\.arquivar já tem declaração de acesso/);
    });

    test("@Autenticada('dono') sobre embrulho sobre @Publica também", () => {
      expect(() => {
        class Controlador {
          @Autenticada('dono')
          @Embrulhado()
          @Embrulhado()
          @Publica('sonda')
          arquivar(): void {}
        }
        return Controlador;
      }).toThrow(/Controlador\.arquivar já tem declaração de acesso/);
    });

    test('embrulho por cima da declaração: a função que sobra não tem declaração que valha', () => {
      class Controlador {
        @Embrulhado()
        @Autenticada('dono')
        arquivar(): void {}
      }
      expect(declaracaoDeAcesso(Controlador.prototype.arquivar)).toBeUndefined();
    });

    test('método de mesmo nome em outra classe, e na subclasse, declara a sua', () => {
      class Base {
        @Autenticada('dono')
        arquivar(): void {}
      }
      class Outra {
        @Publica('sonda')
        arquivar(): void {}
      }
      class Filha extends Base {
        @Autenticada()
        override arquivar(): void {}
      }
      expect(declaracaoDeAcesso(Base.prototype.arquivar)).toEqual({
        tipo: 'AUTENTICADA',
        exigePapel: 'dono',
      });
      expect(declaracaoDeAcesso(Outra.prototype.arquivar)).toMatchObject({ tipo: 'PUBLICA' });
      expect(declaracaoDeAcesso(Filha.prototype.arquivar)).toEqual({ tipo: 'AUTENTICADA' });
    });
  });

  /**
   * META_ACESSO é exportado, e SetMetadata cru grava com ele sem passar por @Autenticada nem por
   * @Publica. `declaracaoDeAcesso` é a leitura da guarda: só devolve o que nasceu nos dois.
   */
  describe('procedência da declaração', () => {
    test('declaração feita por @Autenticada e por @Publica é lida', () => {
      class Controlador {
        @Autenticada('dono')
        fechada(): void {}

        @Publica('sonda')
        aberta(): void {}
      }
      expect(declaracaoDeAcesso(Controlador.prototype.fechada)).toEqual({
        tipo: 'AUTENTICADA',
        exigePapel: 'dono',
      });
      expect(declaracaoDeAcesso(Controlador.prototype.aberta)).toEqual({
        tipo: 'PUBLICA',
        motivo: 'sonda',
      });
    });

    test('método sem declaração, e o que não é função, não têm declaração', () => {
      class Controlador {
        rota(): void {}
      }
      expect(declaracaoDeAcesso(Controlador.prototype.rota)).toBeUndefined();
      for (const estranho of [undefined, null, 'rota', {}, 1]) {
        expect(declaracaoDeAcesso(estranho)).toBeUndefined();
      }
    });

    test.each<[string, DeclaracaoDeAcesso]>([
      ['PUBLICA', { tipo: 'PUBLICA', motivo: 'forjada' }],
      ['AUTENTICADA sem papel', { tipo: 'AUTENTICADA' }],
      ['AUTENTICADA de mecânico', { tipo: 'AUTENTICADA', exigePapel: 'mecanico' }],
    ])(
      "SetMetadata cru (%s) sobre @Autenticada('dono') não vale: a rota fica sem declaração",
      (_, forjada) => {
        class Controlador {
          @SetMetadata(META_ACESSO, forjada)
          @Autenticada('dono')
          arquivar(): void {}
        }
        // O metadado cru está lá, com a forma certa...
        expect(new Reflector().get(META_ACESSO, Controlador.prototype.arquivar)).toEqual(forjada);
        // ...e não é declaração. Nem a forjada vale, nem a de baixo volta: fecha.
        expect(declaracaoDeAcesso(Controlador.prototype.arquivar)).toBeUndefined();
      },
    );

    test('SetMetadata cru sozinho, e cópia campo a campo de uma declaração de verdade, não valem', () => {
      class Controlador {
        @Publica('sonda')
        aberta(): void {}

        @SetMetadata(META_ACESSO, { tipo: 'PUBLICA', motivo: 'sonda' })
        copia(): void {}
      }
      const verdadeira = declaracaoDeAcesso(Controlador.prototype.aberta)!;
      expect(declaracaoDeAcesso(Controlador.prototype.copia)).toBeUndefined();
      class Outro {
        @SetMetadata(META_ACESSO, { ...verdadeira })
        copia(): void {}
      }
      expect(declaracaoDeAcesso(Outro.prototype.copia)).toBeUndefined();
    });

    test('a declaração não pode ser alterada depois de feita', () => {
      class Controlador {
        @Autenticada('dono')
        arquivar(): void {}
      }
      const declaracao = declaracaoDeAcesso(Controlador.prototype.arquivar)!;
      expect(Object.isFrozen(declaracao)).toBe(true);
      expect(() => {
        (declaracao as { tipo: string }).tipo = 'PUBLICA';
      }).toThrow(TypeError);
    });
  });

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
