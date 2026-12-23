import {
  lerCookieDeSessao,
  montarCookieDeSaida,
  montarCookieDeSessao,
  NOME_DO_COOKIE_DE_SESSAO,
} from './cookie-de-sessao';

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJlbXAiOiJ4In0.c2lnLV8';

describe('Cookie de sessão', () => {
  test('o nome é oficina_sessao', () => {
    expect(NOME_DO_COOKIE_DE_SESSAO).toBe('oficina_sessao');
  });

  describe('escrita', () => {
    test('sai HttpOnly, SameSite=Strict, Path=/, com o prazo do token, e Secure', () => {
      expect(montarCookieDeSessao(TOKEN, 900, true)).toBe(
        `oficina_sessao=${TOKEN}; Max-Age=900; Path=/; HttpOnly; SameSite=Strict; Secure`,
      );
    });

    test('sem Secure só quando quem chama diz que o ambiente é local', () => {
      expect(montarCookieDeSessao(TOKEN, 900, false)).toBe(
        `oficina_sessao=${TOKEN}; Max-Age=900; Path=/; HttpOnly; SameSite=Strict`,
      );
    });

    test('nunca leva Domain: o cookie vale só para o endereço que o recebeu', () => {
      expect(montarCookieDeSessao(TOKEN, 900, true)).not.toMatch(/domain/i);
    });

    test.each([
      ['com ponto e vírgula', 'a.b.c; Domain=oficina.example'],
      ['com espaço', 'a.b c'],
      ['com quebra de linha', 'a.b.c\r\nSet-Cookie: x=1'],
      ['vazio', ''],
    ])('valor que não tem forma de token (%s) não vira cookie', (_caso, valor) => {
      expect(() => montarCookieDeSessao(valor, 900, true)).toThrow();
    });

    test.each([0, -1, 1.5, Number.NaN, Infinity])(
      'prazo inválido (%s) não vira cookie',
      (prazo) => {
        expect(() => montarCookieDeSessao(TOKEN, prazo, true)).toThrow();
      },
    );

    test('a falha de escrita não repete o valor recebido', () => {
      let mensagem = '';
      try {
        montarCookieDeSessao('segredo vazado', 900, true);
      } catch (erro) {
        mensagem = (erro as Error).message;
      }
      expect(mensagem).not.toBe('');
      expect(mensagem).not.toContain('vazado');
    });
  });

  describe('saída', () => {
    test('valor vazio e prazo zero, com os mesmos atributos do cookie de sessão', () => {
      expect(montarCookieDeSaida(false)).toBe(
        'oficina_sessao=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict',
      );
      expect(montarCookieDeSaida(true)).toBe(
        'oficina_sessao=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict; Secure',
      );
    });

    test('tirado o valor e o prazo, é o cookie da entrada: mesmo nome, mesmo Path, nenhum Domain', () => {
      const semValor = (cookie: string): string[] =>
        cookie
          .split('; ')
          .slice(1)
          .filter((atributo) => !atributo.startsWith('Max-Age='));
      for (const seguro of [true, false]) {
        expect(semValor(montarCookieDeSaida(seguro))).toEqual(
          semValor(montarCookieDeSessao(TOKEN, 900, seguro)),
        );
      }
      expect(montarCookieDeSaida(true)).not.toMatch(/domain/i);
    });

    test('o cookie de saída não é lido como sessão', () => {
      expect(lerCookieDeSessao('oficina_sessao=')).toBeNull();
    });
  });

  describe('leitura', () => {
    test('acha o cookie sozinho ou no meio dos outros', () => {
      expect(lerCookieDeSessao(`oficina_sessao=${TOKEN}`)).toBe(TOKEN);
      expect(lerCookieDeSessao(`tema=escuro; oficina_sessao=${TOKEN}; outro=1`)).toBe(TOKEN);
      expect(lerCookieDeSessao(`tema=escuro;oficina_sessao=${TOKEN}`)).toBe(TOKEN);
    });

    test.each([
      ['sem cabeçalho', undefined],
      ['cabeçalho vazio', ''],
      ['só outros cookies', 'tema=escuro; outro=1'],
      ['valor vazio', 'oficina_sessao='],
      ['nome parecido, com sufixo', `oficina_sessao2=${TOKEN}`],
      ['nome parecido, com prefixo', `x_oficina_sessao=${TOKEN}`],
      ['nome com outra caixa', `Oficina_Sessao=${TOKEN}`],
      ['valor entre aspas', `oficina_sessao="${TOKEN}"`],
      ['valor que não tem forma de token', 'oficina_sessao=a b'],
    ])('%s: não há sessão', (_caso, cabecalho) => {
      expect(lerCookieDeSessao(cabecalho)).toBeNull();
    });

    test('espaço e tabulação em volta do par são do formato do cabeçalho, e só eles', () => {
      expect(lerCookieDeSessao(`tema=escuro;  oficina_sessao=${TOKEN}`)).toBe(TOKEN);
      expect(lerCookieDeSessao(`tema=escuro;\toficina_sessao=${TOKEN} `)).toBe(TOKEN);
    });

    test.each([
      ['espaço não separável (NBSP)', '\u00a0'],
      ['tabulação vertical', '\u000b'],
      ['avanço de página', '\u000c'],
      ['próxima linha (NEL)', '\u0085'],
      ['espaço de largura total', '\u3000'],
      ['marca de ordem de bytes', '\ufeff'],
    ])('nome com %s na frente ou atrás é OUTRO cookie: não é a sessão', (_caso, caractere) => {
      // Para o navegador, `\u00a0oficina_sessao` é um nome diferente: um endereço vizinho consegue
      // gravá-lo sem esbarrar no cookie verdadeiro, nem num futuro prefixo `__Host-`. Aparar esses
      // caracteres faria o cookie plantado valer como sessão.
      expect(lerCookieDeSessao(`${caractere}oficina_sessao=${TOKEN}`)).toBeNull();
      expect(lerCookieDeSessao(`oficina_sessao${caractere}=${TOKEN}`)).toBeNull();
      expect(lerCookieDeSessao(`tema=escuro; ${caractere}oficina_sessao=${TOKEN}`)).toBeNull();
      // Nem em volta do valor: o valor é o token, inteiro, ou não é nada.
      expect(lerCookieDeSessao(`oficina_sessao=${caractere}${TOKEN}`)).toBeNull();
      expect(lerCookieDeSessao(`oficina_sessao=${TOKEN}${caractere}`)).toBeNull();
    });

    test('o cookie plantado com nome parecido não derruba nem substitui o verdadeiro', () => {
      expect(lerCookieDeSessao(`\u00a0oficina_sessao=plantado.x.y; oficina_sessao=${TOKEN}`)).toBe(
        TOKEN,
      );
    });

    test('cookie de sessão repetido não vale nenhum: não há como saber qual é o do servidor', () => {
      // Um endereço vizinho no mesmo domínio consegue plantar um cookie com o mesmo nome. Escolher
      // "o primeiro" seria deixar quem plantou escolher a sessão.
      expect(lerCookieDeSessao(`oficina_sessao=${TOKEN}; oficina_sessao=${TOKEN}`)).toBeNull();
      expect(lerCookieDeSessao(`oficina_sessao=outro.token.x; oficina_sessao=${TOKEN}`)).toBeNull();
      expect(lerCookieDeSessao(`oficina_sessao=; oficina_sessao=${TOKEN}`)).toBeNull();
    });
  });
});
