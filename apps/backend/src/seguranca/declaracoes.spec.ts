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

  /**
   * A declaração vale para a FUNÇÃO em que nasceu, e só para ela. Objeto verdadeiro levado para
   * outra função — por SetMetadata, por cópia de metadado, pela cadeia de protótipos — não é
   * declaração dessa outra função. Todos fecham: a rota fica sem declaração.
   */
  describe('a declaração é presa à função em que nasceu', () => {
    /** Objeto de declaração verdadeiro, de uma rota pública verdadeira. */
    function declaracaoPublicaVerdadeira(): DeclaracaoDeAcesso {
      class Sonda {
        @Publica('sonda')
        viva(): void {}
      }
      const verdadeira = declaracaoDeAcesso(Sonda.prototype.viva)!;
      expect(verdadeira).toEqual({ tipo: 'PUBLICA', motivo: 'sonda' });
      return verdadeira;
    }

    test('objeto verdadeiro de outra rota, gravado por SetMetadata em rota sem declaração', () => {
      const verdadeira = declaracaoPublicaVerdadeira();
      class Controlador {
        @SetMetadata(META_ACESSO, verdadeira)
        arquivar(): void {}
      }
      expect(Reflect.getOwnMetadata(META_ACESSO, Controlador.prototype.arquivar)).toBe(verdadeira);
      expect(declaracaoDeAcesso(Controlador.prototype.arquivar)).toBeUndefined();
    });

    test("objeto verdadeiro de outra rota por cima de @Autenticada('dono'): fecha, não abre", () => {
      const verdadeira = declaracaoPublicaVerdadeira();
      class Controlador {
        @SetMetadata(META_ACESSO, verdadeira)
        @Autenticada('dono')
        arquivar(): void {}
      }
      expect(declaracaoDeAcesso(Controlador.prototype.arquivar)).toBeUndefined();
    });

    test('troca em execução: metadado de rota já declarada substituído depois da carga', () => {
      const verdadeira = declaracaoPublicaVerdadeira();
      class Controlador {
        @Autenticada('dono')
        arquivar(): void {}
      }
      const funcao = Controlador.prototype.arquivar;
      expect(declaracaoDeAcesso(funcao)).toEqual({ tipo: 'AUTENTICADA', exigePapel: 'dono' });
      Reflect.defineMetadata(META_ACESSO, verdadeira, funcao);
      expect(declaracaoDeAcesso(funcao)).toBeUndefined();
      // Apagar o metadado também não devolve nada: sem o gravado, não há declaração.
      Reflect.deleteMetadata(META_ACESSO, funcao);
      expect(declaracaoDeAcesso(funcao)).toBeUndefined();
    });

    test('embrulho que copia o metadado para a função nova não leva a declaração junto', () => {
      const EmbrulhoQueCopia = (): MethodDecorator => (_alvo, _nome, descritor) => {
        const original = descritor.value as unknown as (...argumentos: unknown[]) => unknown;
        const novo = function (this: unknown, ...argumentos: unknown[]): unknown {
          return original.apply(this, argumentos);
        };
        for (const chave of Reflect.getMetadataKeys(original)) {
          Reflect.defineMetadata(chave, Reflect.getMetadata(chave, original), novo);
        }
        (descritor as PropertyDescriptor).value = novo;
        return descritor;
      };
      class Controlador {
        @EmbrulhoQueCopia()
        @Publica('sonda')
        aberta(): void {}

        // A ordem que funciona: a declaração por cima do embrulho.
        @Autenticada('dono')
        @EmbrulhoQueCopia()
        fechada(): void {}
      }
      expect(Reflect.getOwnMetadata(META_ACESSO, Controlador.prototype.aberta)).toMatchObject({
        tipo: 'PUBLICA',
      });
      expect(declaracaoDeAcesso(Controlador.prototype.aberta)).toBeUndefined();
      expect(declaracaoDeAcesso(Controlador.prototype.fechada)).toEqual({
        tipo: 'AUTENTICADA',
        exigePapel: 'dono',
      });
    });

    /**
     * Reflect.getMetadata sobe a cadeia de protótipos, e toda função herda de Function.prototype.
     * Uma declaração pública ali valeria para TODA rota sem declaração do sistema.
     */
    test('objeto verdadeiro em Function.prototype não vira declaração de função nenhuma', () => {
      const verdadeira = declaracaoPublicaVerdadeira();
      class Controlador {
        semDeclaracao(): void {}

        @Autenticada('dono')
        arquivar(): void {}
      }
      Reflect.defineMetadata(META_ACESSO, verdadeira, Function.prototype);
      try {
        // A premissa: pela leitura que sobe a cadeia, a rota sem declaração "tem" a pública.
        expect(Reflect.getMetadata(META_ACESSO, Controlador.prototype.semDeclaracao)).toBe(
          verdadeira,
        );
        expect(declaracaoDeAcesso(Controlador.prototype.semDeclaracao)).toBeUndefined();
        expect(declaracaoDeAcesso(() => undefined)).toBeUndefined();
        expect(declaracaoDeAcesso(Function.prototype)).toBeUndefined();
        // E quem tem a sua continua com a sua.
        expect(declaracaoDeAcesso(Controlador.prototype.arquivar)).toEqual({
          tipo: 'AUTENTICADA',
          exigePapel: 'dono',
        });
      } finally {
        Reflect.deleteMetadata(META_ACESSO, Function.prototype);
      }
      expect(Reflect.getMetadata(META_ACESSO, Controlador.prototype.semDeclaracao)).toBeUndefined();
    });

    test('a leitura é do metadado próprio: o herdado não repõe o que foi apagado da função', () => {
      class Controlador {
        @Autenticada('dono')
        arquivar(): void {}
      }
      const funcao = Controlador.prototype.arquivar;
      const propria = declaracaoDeAcesso(funcao)!;
      Reflect.deleteMetadata(META_ACESSO, funcao);
      // A própria declaração da função, agora só alcançável subindo a cadeia de protótipos.
      Reflect.defineMetadata(META_ACESSO, propria, Function.prototype);
      try {
        expect(Reflect.getMetadata(META_ACESSO, funcao)).toBe(propria);
        expect(Reflect.getOwnMetadata(META_ACESSO, funcao)).toBeUndefined();
        expect(declaracaoDeAcesso(funcao)).toBeUndefined();
      } finally {
        Reflect.deleteMetadata(META_ACESSO, Function.prototype);
      }
    });

    test('metadado na classe ou no protótipo não vira declaração do método', () => {
      const verdadeira = declaracaoPublicaVerdadeira();
      class Controlador {
        rota(): void {}
      }
      Reflect.defineMetadata(META_ACESSO, verdadeira, Controlador);
      Reflect.defineMetadata(META_ACESSO, verdadeira, Controlador.prototype);
      expect(declaracaoDeAcesso(Controlador.prototype.rota)).toBeUndefined();
    });

    test('a mesma função declarada de novo com outro alvo ou outro nome derruba a carga', () => {
      class Controlador {
        @Autenticada('dono')
        arquivar(): void {}
      }
      const descritor = Object.getOwnPropertyDescriptor(Controlador.prototype, 'arquivar')!;
      class OutroAlvo {}
      expect(() => Publica('forjada')(OutroAlvo.prototype, 'arquivar', descritor)).toThrow(
        /já tem declaração de acesso/,
      );
      expect(() => Publica('forjada')(Controlador.prototype, 'outroNome', descritor)).toThrow(
        /já tem declaração de acesso/,
      );
      expect(declaracaoDeAcesso(Controlador.prototype.arquivar)).toEqual({
        tipo: 'AUTENTICADA',
        exigePapel: 'dono',
      });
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
