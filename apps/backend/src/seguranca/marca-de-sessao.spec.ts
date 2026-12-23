import { randomBytes } from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { describe, expect, test } from 'vitest';
import {
  CABECALHO_DA_MARCA_DE_SESSAO,
  exigeMarcaDeSessao,
  marcaConfere,
  marcaDaSessao,
  type SessaoDoToken,
} from './marca-de-sessao';
import { emitirTokenDeAcesso, lerSessaoDoToken, renovarTokenDeAcesso } from './token';

/** Sorteado a cada execução: nenhuma credencial fixa no repositório (RG-015). */
const SEGREDO = randomBytes(32).toString('hex');
const OFICINA_A = '0a000000-0000-4000-8000-00000000000a';
const OFICINA_B = '0b000000-0000-4000-8000-00000000000b';
const DONO = '11111111-1111-4111-8111-111111111111';
const MECANICO = '22222222-2222-4222-8222-222222222222';

const sessao = (parte: Partial<SessaoDoToken['acesso']> = {}, iniciadaEm = 1_800_000_000) => ({
  acesso: { empresaId: OFICINA_A, usuarioId: DONO, ...parte },
  iniciadaEm,
});

describe('a marca é derivada da sessão: usuário, oficina e início (ADR-0026)', () => {
  test('a mesma sessão dá sempre a mesma marca, com a forma combinada', () => {
    const marca = marcaDaSessao(sessao(), SEGREDO);
    expect(marca).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(marcaDaSessao(sessao(), SEGREDO)).toBe(marca);
  });

  test('muda com a oficina, com o usuário, com o início e com o segredo — cada um sozinho', () => {
    const marcas = [
      marcaDaSessao(sessao(), SEGREDO),
      marcaDaSessao(sessao({ empresaId: OFICINA_B }), SEGREDO),
      marcaDaSessao(sessao({ usuarioId: MECANICO }), SEGREDO),
      marcaDaSessao(sessao({}, 1_800_000_001), SEGREDO),
      marcaDaSessao(sessao(), randomBytes(32).toString('hex')),
    ];
    expect(new Set(marcas).size).toBe(marcas.length);
  });

  test('trocar usuário e oficina de lugar não dá a mesma marca: os campos não se confundem', () => {
    expect(marcaDaSessao(sessao({ empresaId: DONO, usuarioId: OFICINA_A }), SEGREDO)).not.toBe(
      marcaDaSessao(sessao(), SEGREDO),
    );
  });

  test('não carrega identificador nenhum (RG-010)', () => {
    const bytes = Buffer.from(marcaDaSessao(sessao(), SEGREDO), 'base64url');
    expect(bytes).toHaveLength(32);
    for (const interno of [OFICINA_A, DONO, '1800000000']) {
      expect(bytes.toString('latin1')).not.toContain(interno);
    }
  });

  test('a marca não serve de assinatura de token, nem o segredo assina um token igual a ela', () => {
    const marca = marcaDaSessao(sessao(), SEGREDO);
    const token = emitirTokenDeAcesso(sessao().acesso, SEGREDO);
    const [cabecalho, corpo, assinatura] = token.split('.');
    expect(assinatura).not.toBe(marca);
    expect(jwt.decode(`${cabecalho!}.${corpo!}.${marca}`)).not.toBeNull();
    expect(() => jwt.verify(`${cabecalho!}.${corpo!}.${marca}`, SEGREDO)).toThrow();
  });

  test('a renovação guarda o início da sessão, e por isso a marca atravessa a renovação', () => {
    const entrada = emitirTokenDeAcesso(sessao().acesso, SEGREDO);
    const daEntrada = lerSessaoDoToken(entrada, SEGREDO)!;
    const agora = daEntrada.iniciadaEm + 600;
    const renovado = renovarTokenDeAcesso(entrada, SEGREDO, 12 * 3600, agora)!.token;
    expect(renovado).not.toBe(entrada);
    // O token renovado foi emitido "no futuro" do relógio de verdade; lê-se o conteúdo dele.
    const { sub, emp, ini } = jwt.verify(renovado, SEGREDO, { clockTimestamp: agora }) as {
      sub: string;
      emp: string;
      ini: number;
    };
    expect(
      marcaDaSessao({ acesso: { empresaId: emp, usuarioId: sub }, iniciadaEm: ini }, SEGREDO),
    ).toBe(marcaDaSessao(daEntrada, SEGREDO));
  });

  test('`lerSessaoDoToken` devolve o acesso e o início do MESMO token, ou nada', () => {
    const token = emitirTokenDeAcesso(sessao().acesso, SEGREDO);
    const lida = lerSessaoDoToken(token, SEGREDO)!;
    expect(lida.acesso).toEqual(sessao().acesso);
    expect(lida.iniciadaEm).toBe((jwt.decode(token) as { ini: number }).ini);
    expect(lerSessaoDoToken(token, randomBytes(32).toString('hex'))).toBeNull();
    expect(lerSessaoDoToken('', SEGREDO)).toBeNull();
    expect(lerSessaoDoToken('nao.e.token', SEGREDO)).toBeNull();
  });

  test('não deriva marca de sessão sem segredo ou sem início: lança, em vez de nascer fraca', () => {
    expect(() => marcaDaSessao(sessao(), '')).toThrow();
    for (const inicio of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => marcaDaSessao(sessao({}, inicio), SEGREDO), String(inicio)).toThrow();
    }
  });
});

describe('a conferência nega por omissão', () => {
  const certa = marcaDaSessao(sessao(), SEGREDO);

  test('a marca certa confere', () => {
    expect(marcaConfere(certa, certa)).toBe(true);
  });

  test.each<[string, unknown]>([
    ['cabeçalho ausente', undefined],
    ['nulo', null],
    ['vazio', ''],
    ['lista com a marca certa (cabeçalho repetido)', [certa]],
    ['lista com a marca certa duas vezes', [certa, certa]],
    ['a marca certa duas vezes, juntas por vírgula', `${certa}, ${certa}`],
    ['com espaço em volta', ` ${certa} `],
    ['com uma letra a menos', certa.slice(1)],
    ['com uma letra a mais', `${certa}A`],
    [
      'com a caixa trocada',
      certa.toUpperCase() === certa ? certa.toLowerCase() : certa.toUpperCase(),
    ],
    ['a de outra oficina', marcaDaSessao(sessao({ empresaId: OFICINA_B }), SEGREDO)],
    [
      'a de outro usuário da mesma oficina',
      marcaDaSessao(sessao({ usuarioId: MECANICO }), SEGREDO),
    ],
    ['a de outra entrada do mesmo usuário', marcaDaSessao(sessao({}, 1_800_000_005), SEGREDO)],
    ['verdadeiro', true],
    ['número', 1],
    ['objeto', { marca: certa }],
    ['com letra de fora do alfabeto e o tamanho certo', `${certa.slice(0, 42)}é`],
  ])('%s não confere', (_caso, recebida) => {
    expect(marcaConfere(recebida, certa)).toBe(false);
  });

  test('marca esperada sem forma de marca é defeito de quem chamou: lança, e não confere "por vazio"', () => {
    for (const esperada of ['', 'undefined', certa.slice(1)]) {
      expect(() => marcaConfere(esperada, esperada), esperada).toThrow();
      expect(() => marcaConfere(undefined, esperada), esperada).toThrow();
    }
  });
});

describe('que pedido tem de trazer a marca', () => {
  test('só a leitura fica de fora: GET, e HEAD, que o Express atende com a rota de GET', () => {
    expect(exigeMarcaDeSessao('GET')).toBe(false);
    expect(exigeMarcaDeSessao('HEAD')).toBe(false);
  });

  test.each([
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS',
    'TRACE',
    'CONNECT',
    'QUALQUER',
    'get',
    'Get',
    ' GET',
    '',
    undefined,
    null,
  ])('todo o resto exige, inclusive o que ninguém previu: %s', (metodo) => {
    expect(exigeMarcaDeSessao(metodo)).toBe(true);
  });

  test('o cabeçalho é minúsculo, como o Node entrega', () => {
    expect(CABECALHO_DA_MARCA_DE_SESSAO).toBe('x-oficina-sessao');
  });
});
