import { describe, expect, test } from 'vitest';
import { CAMINHO_DA_ENTRADA, entrar, type ResultadoDaEntrada } from './entrar';

const AGORA = Date.parse('2027-04-01T00:00:00Z');
const credenciais = { email: 'dono@oficina.example', senha: 'senha-de-ensaio' };

function json(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function entrarCom(
  resposta: () => Response | Promise<Response>,
): Promise<ResultadoDaEntrada> {
  return entrar(credenciais, { buscar: async () => resposta(), agora: () => AGORA });
}

describe('entrar', () => {
  test('manda email e senha para a rota de entrada, em JSON, sem guardar em cache', async () => {
    const chamadas: Array<{ url: unknown; init: RequestInit | undefined }> = [];
    await entrar(credenciais, {
      buscar: async (url, init) => {
        chamadas.push({ url, init });
        return json(401, {});
      },
      agora: () => AGORA,
    });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]?.url).toBe(CAMINHO_DA_ENTRADA);
    expect(CAMINHO_DA_ENTRADA).toBe('/api/autenticacao/entrar');
    expect(chamadas[0]?.init?.method).toBe('POST');
    expect(chamadas[0]?.init?.cache).toBe('no-store');
    // O cookie de sessão volta na resposta: o pedido vai à própria origem, com credencial.
    expect(chamadas[0]?.init?.credentials).toBe('same-origin');
    expect(new Headers(chamadas[0]?.init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(chamadas[0]?.init?.body))).toEqual(credenciais);
  });

  test.each([
    ['email vazio', { email: '', senha: 'x' }],
    ['email só com espaços', { email: '   ', senha: 'x' }],
    ['senha vazia', { email: 'dono@oficina.example', senha: '' }],
    ['os dois vazios', { email: '', senha: '' }],
  ])('%s: pede o preenchimento sem chamar a API', async (_nome, incompletas) => {
    let chamou = false;
    const resultado = await entrar(incompletas, {
      buscar: async () => {
        chamou = true;
        return json(200, {});
      },
      agora: () => AGORA,
    });
    expect(resultado).toStrictEqual({ situacao: 'FALTA_PREENCHER' });
    expect(chamou).toBe(false);
  });

  test('senha só com espaços é senha: vai para a API como foi digitada', async () => {
    let corpo = '';
    await entrar(
      { email: ' Dono@Oficina.example ', senha: '   ' },
      {
        buscar: async (_url, init) => {
          corpo = String(init?.body);
          return json(401, {});
        },
        agora: () => AGORA,
      },
    );
    expect(JSON.parse(corpo)).toEqual({ email: ' Dono@Oficina.example ', senha: '   ' });
  });

  test('entrada aceita vira sessão com o instante de vencimento e o idioma do usuário', async () => {
    const resultado = await entrarCom(() => json(200, { expiraEmSegundos: 900, idioma: 'pt-BR' }));
    expect(resultado).toStrictEqual({
      situacao: 'ENTROU',
      sessao: { expiraEm: AGORA + 900_000, idioma: 'pt' },
    });
  });

  test('usuário com japonês gravado no banco ENTRA, e lê em português (ADR-0022)', async () => {
    // A interface em japonês saiu, mas a coluna de idioma ficou e a API ainda devolve `ja` para
    // quem o tem gravado. Tratar isso como idioma desconhecido deixaria essa pessoa do lado de fora.
    const resultado = await entrarCom(() => json(200, { expiraEmSegundos: 900, idioma: 'ja' }));
    expect(resultado).toStrictEqual({
      situacao: 'ENTROU',
      sessao: { expiraEm: AGORA + 900_000, idioma: 'pt' },
    });
  });

  test.each([
    ['token em texto', 'token-de-ensaio'],
    ['token vazio', ''],
    ['token que não é texto', 7],
  ])(
    'o token não chega à página: se o corpo ainda trouxer um (%s), ele não entra na sessão',
    async (_caso, tokenDeAcesso) => {
      // A sessão mora no cookie HttpOnly. O campo antigo não é lido, nem para validar: com ele ou
      // sem ele, o resultado é o mesmo, e o valor não aparece em lugar nenhum do que a tela recebe.
      const resultado = await entrarCom(() =>
        json(200, { tokenDeAcesso, expiraEmSegundos: 900, idioma: 'pt-BR' }),
      );
      expect(resultado).toStrictEqual({
        situacao: 'ENTROU',
        sessao: { expiraEm: AGORA + 900_000, idioma: 'pt' },
      });
      expect(JSON.stringify(resultado)).not.toContain('token');
    },
  );

  test('email inexistente e senha errada dão o mesmo resultado, sem nada além da situação', async () => {
    // A API responde igual nos dois casos; o que muda de um pedido para outro é a correlação.
    const emailInexistente = await entrarCom(() =>
      json(401, { codigo: 'SEG_CREDENCIAIS_INVALIDAS', correlacao: 'aaaa' }),
    );
    const senhaErrada = await entrarCom(() =>
      json(401, { codigo: 'SEG_CREDENCIAIS_INVALIDAS', correlacao: 'bbbb' }),
    );
    expect(emailInexistente).toStrictEqual({ situacao: 'RECUSADA' });
    expect(senhaErrada).toStrictEqual(emailInexistente);
  });

  test('nada do corpo de uma recusa chega à tela, venha o que vier nele', async () => {
    const corpos = [
      { codigo: 'SEG_USUARIO_INEXISTENTE', correlacao: 'x', campo: 'email' },
      { codigo: 'SEG_SENHA_ERRADA', detalhes: { motivo: 'senha' } },
      'texto que não é JSON',
      null,
    ];
    for (const corpo of corpos) {
      expect(await entrarCom(() => json(401, corpo))).toStrictEqual({ situacao: 'RECUSADA' });
    }
    expect(await entrarCom(() => new Response('<html>', { status: 401 }))).toStrictEqual({
      situacao: 'RECUSADA',
    });
  });

  test('dado recusado pelo formato (400) é a mesma recusa: não vira um terceiro estado', async () => {
    expect(await entrarCom(() => json(400, { codigo: 'API_DADO_INVALIDO' }))).toStrictEqual({
      situacao: 'RECUSADA',
    });
  });

  test.each([403, 404, 429, 500, 502, 503])('situação %i é indisponibilidade', async (status) => {
    expect(await entrarCom(() => json(status, { codigo: 'API_ERRO_INTERNO' }))).toStrictEqual({
      situacao: 'INDISPONIVEL',
    });
  });

  describe('código de correlação para o suporte (RG-010)', () => {
    const CODIGO = '0f6f1c2a-9e4b-4c1d-8a77-5d2e9b3c1a10';
    const comCabecalho = (status: number, correlacao: string, corpo: unknown = {}): Response =>
      new Response(JSON.stringify(corpo), {
        status,
        headers: { 'content-type': 'application/json', 'x-correlacao': correlacao },
      });

    test.each([403, 404, 429, 500, 503])(
      'indisponibilidade %i leva o código que a API devolveu no cabeçalho',
      async (status) => {
        expect(await entrarCom(() => comCabecalho(status, CODIGO))).toStrictEqual({
          situacao: 'INDISPONIVEL',
          correlacao: CODIGO,
        });
      },
    );

    test('resposta 200 malformada também leva o código: é falha que o suporte precisa achar', async () => {
      expect(
        await entrarCom(() => comCabecalho(200, CODIGO, { expiraEmSegundos: 0 })),
      ).toStrictEqual({ situacao: 'INDISPONIVEL', correlacao: CODIGO });
    });

    test.each([401, 400, 413])(
      'recusa %i não leva código nenhum: continua sendo só a situação',
      async (status) => {
        expect(await entrarCom(() => comCabecalho(status, CODIGO))).toStrictEqual({
          situacao: 'RECUSADA',
        });
      },
    );

    test('o código vem do cabeçalho; o que estiver no corpo do erro não chega à tela', async () => {
      const resultado = await entrarCom(() =>
        json(500, { codigo: 'API_ERRO_INTERNO', correlacao: CODIGO, mensagem: 'texto da API' }),
      );
      expect(resultado).toStrictEqual({ situacao: 'INDISPONIVEL' });
    });

    test.each([
      ['curto demais', 'abc'],
      ['longo demais', 'a'.repeat(65)],
      ['com marcação', '<b>abcdefgh</b>'],
      ['com espaço', 'ligue para 0120 000 000'],
      ['com letra fora do ASCII', 'código-do-suporte'],
    ])('código %s é descartado: só o formato de código vai para a tela', async (_caso, valor) => {
      const resposta = new Response('{}', { status: 500 });
      // O construtor de Headers recusa parte destes valores; um intermediário não recusaria.
      Object.defineProperty(resposta, 'headers', {
        value: { get: (nome: string) => (nome === 'x-correlacao' ? valor : null) },
      });
      expect(await entrarCom(() => resposta)).toStrictEqual({ situacao: 'INDISPONIVEL' });
    });
  });

  test('rede fora do ar é indisponibilidade, não erro solto na tela', async () => {
    const resultado = await entrarCom(() => {
      throw new TypeError('fetch failed');
    });
    expect(resultado).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test.each([
    ['sem validade', { idioma: 'pt-BR' }],
    ['só o token, como a API antiga mandava', { tokenDeAcesso: 't' }],
    ['validade quebrada', { expiraEmSegundos: 900.5, idioma: 'pt-BR' }],
    ['validade zero', { expiraEmSegundos: 0, idioma: 'pt-BR' }],
    ['validade negativa', { expiraEmSegundos: -900, idioma: 'pt-BR' }],
    ['validade em texto', { expiraEmSegundos: '900', idioma: 'pt-BR' }],
    ['idioma desconhecido', { expiraEmSegundos: 900, idioma: 'en' }],
    ['sem idioma', { expiraEmSegundos: 900 }],
    ['corpo nulo', null],
    ['lista', []],
  ])('resposta 200 malformada (%s) não abre sessão', async (_nome, corpo) => {
    expect(await entrarCom(() => json(200, corpo))).toStrictEqual({ situacao: 'INDISPONIVEL' });
  });

  test('resposta 200 que não é JSON não abre sessão', async () => {
    expect(await entrarCom(() => new Response('<html>', { status: 200 }))).toStrictEqual({
      situacao: 'INDISPONIVEL',
    });
  });
});
