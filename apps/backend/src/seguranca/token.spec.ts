import * as jwt from 'jsonwebtoken';
import {
  emitirTokenDeAcesso,
  lerTokenDeAcesso,
  renovarTokenDeAcesso,
  restanteDaSessao,
  VALIDADE_DO_ACESSO_SEGUNDOS,
} from './token';

const SEGREDO = 'segredo-de-teste-com-32-caracteres!!';
const acesso = {
  empresaId: '0a000000-0000-4000-8000-00000000000a',
  usuarioId: '0a000000-0000-4000-8000-0000000000a1',
};
const agora = (): number => Math.floor(Date.now() / 1000);
const DOZE_HORAS = 12 * 60 * 60;

describe('Token de acesso', () => {
  it('token assinado à mão com tudo certo é aceito: cada recusa abaixo é pelo motivo que diz', () => {
    const certo = jwt.sign({ emp: acesso.empresaId, ini: agora() }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: 60,
    });
    expect(lerTokenDeAcesso(certo, SEGREDO)).toEqual(acesso);
  });

  it('emite e lê os identificadores, sem levar permissão nem dado pessoal', () => {
    const token = emitirTokenDeAcesso(acesso, SEGREDO);
    expect(lerTokenDeAcesso(token, SEGREDO)).toEqual(acesso);
    const conteudo = jwt.decode(token) as Record<string, unknown>;
    // `ini` é o instante em que a sessão começou: na entrada, o mesmo da emissão.
    expect(Object.keys(conteudo).sort()).toEqual(['emp', 'exp', 'iat', 'ini', 'iss', 'sub']);
    expect((conteudo.exp as number) - (conteudo.iat as number)).toBe(VALIDADE_DO_ACESSO_SEGUNDOS);
    expect(conteudo.ini).toBe(conteudo.iat);
  });

  it('recusa token com outro segredo', () => {
    const deOutro = emitirTokenDeAcesso(acesso, 'outro-segredo-com-32-caracteres!!!!');
    expect(lerTokenDeAcesso(deOutro, SEGREDO)).toBeNull();
  });

  it('recusa token vencido', () => {
    const vencido = jwt.sign({ emp: acesso.empresaId, ini: agora() }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: -1,
    });
    expect(lerTokenDeAcesso(vencido, SEGREDO)).toBeNull();
  });

  it('recusa token sem assinatura (alg none) e token assinado com outro algoritmo', () => {
    const semAssinatura = jwt.sign(
      { emp: acesso.empresaId, ini: agora(), sub: acesso.usuarioId, iss: 'oficina' },
      '',
      { algorithm: 'none' },
    );
    expect(lerTokenDeAcesso(semAssinatura, SEGREDO)).toBeNull();
    const outroAlgoritmo = jwt.sign({ emp: acesso.empresaId, ini: agora() }, SEGREDO, {
      algorithm: 'HS512',
      subject: acesso.usuarioId,
      issuer: 'oficina',
    });
    expect(lerTokenDeAcesso(outroAlgoritmo, SEGREDO)).toBeNull();
  });

  it('recusa token com o conteúdo adulterado', () => {
    const [cabecalho, , assinatura] = emitirTokenDeAcesso(acesso, SEGREDO).split('.');
    const adulterado = Buffer.from(
      JSON.stringify({
        emp: '0b000000-0000-4000-8000-00000000000b',
        sub: acesso.usuarioId,
        iss: 'oficina',
        ini: agora(),
        iat: agora(),
        exp: agora() + 600,
      }),
    ).toString('base64url');
    expect(lerTokenDeAcesso(`${cabecalho}.${adulterado}.${assinatura}`, SEGREDO)).toBeNull();
  });

  it('recusa token de outro emissor, sem validade, e lixo', () => {
    const outroEmissor = jwt.sign({ emp: acesso.empresaId, ini: agora() }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'outro',
      expiresIn: 60,
    });
    expect(lerTokenDeAcesso(outroEmissor, SEGREDO)).toBeNull();
    const semValidade = jwt.sign({ emp: acesso.empresaId, ini: agora() }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
    });
    expect(lerTokenDeAcesso(semValidade, SEGREDO)).toBeNull();
    expect(lerTokenDeAcesso('lixo', SEGREDO)).toBeNull();
    expect(lerTokenDeAcesso('', SEGREDO)).toBeNull();
  });

  it('recusa token cujos identificadores não são UUID: o contexto de oficina nunca nasce torto', () => {
    const torto = jwt.sign({ emp: 'qualquer', ini: agora() }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: 60,
    });
    expect(lerTokenDeAcesso(torto, SEGREDO)).toBeNull();
    const semEmpresa = jwt.sign({ ini: agora() }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: 60,
    });
    expect(lerTokenDeAcesso(semEmpresa, SEGREDO)).toBeNull();
  });

  describe('início da sessão dentro do token', () => {
    const comInicio = (ini: unknown): string =>
      jwt.sign({ emp: acesso.empresaId, ini }, SEGREDO, {
        subject: acesso.usuarioId,
        issuer: 'oficina',
        expiresIn: 60,
      });

    it('token sem o início da sessão não vale: sem ele não há teto que o alcance', () => {
      const semInicio = jwt.sign({ emp: acesso.empresaId }, SEGREDO, {
        subject: acesso.usuarioId,
        issuer: 'oficina',
        expiresIn: 60,
      });
      expect(lerTokenDeAcesso(semInicio, SEGREDO)).toBeNull();
    });

    it.each([
      ['em texto', String(agora())],
      ['quebrado', agora() - 0.5],
      ['negativo', -1],
      ['nulo', null],
      ['no futuro, depois da emissão', agora() + 3600],
    ])('início da sessão %s não vale', (_caso, ini) => {
      expect(lerTokenDeAcesso(comInicio(ini), SEGREDO)).toBeNull();
    });

    it('início no passado vale: é o token de uma sessão renovada', () => {
      expect(lerTokenDeAcesso(comInicio(agora() - 3600), SEGREDO)).toEqual(acesso);
    });
  });
});

describe('Quanto falta para o teto da sessão (ADR-0021)', () => {
  const comInicioHa = (iniciadaHa: number, instante: number): string =>
    jwt.sign(
      {
        emp: acesso.empresaId,
        ini: instante - iniciadaHa,
        iat: instante - 60,
        exp: instante + 300,
      },
      SEGREDO,
      { subject: acesso.usuarioId, issuer: 'oficina' },
    );

  it('é contado do início da sessão, com o relógio que se passar', () => {
    const instante = agora();
    expect(restanteDaSessao(comInicioHa(3600, instante), SEGREDO, DOZE_HORAS, instante)).toBe(
      DOZE_HORAS - 3600,
    );
    expect(restanteDaSessao(comInicioHa(60, instante), SEGREDO, DOZE_HORAS, instante)).toBe(
      DOZE_HORAS - 60,
    );
    expect(
      restanteDaSessao(comInicioHa(DOZE_HORAS - 1, instante), SEGREDO, DOZE_HORAS, instante),
    ).toBe(1);
  });

  it('nunca é negativo: sessão que passou do teto com o token ainda no prazo tem zero', () => {
    const instante = agora();
    expect(
      restanteDaSessao(comInicioHa(DOZE_HORAS + 30, instante), SEGREDO, DOZE_HORAS, instante),
    ).toBe(0);
  });

  it('token que não vale não tem sessão: null, sem lançar', () => {
    const instante = agora();
    expect(restanteDaSessao('', SEGREDO, DOZE_HORAS)).toBeNull();
    expect(restanteDaSessao('a.b.c', SEGREDO, DOZE_HORAS)).toBeNull();
    expect(
      restanteDaSessao(
        comInicioHa(60, instante),
        'outro-segredo-com-32-caracteres!!!!',
        DOZE_HORAS,
      ),
    ).toBeNull();
    // Vencido: o instante da leitura é depois do vencimento.
    expect(
      restanteDaSessao(comInicioHa(60, instante), SEGREDO, DOZE_HORAS, instante + 301),
    ).toBeNull();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'teto que não é inteiro positivo (%s) lança, em vez de virar conta errada',
    (teto) => {
      expect(() => restanteDaSessao(emitirTokenDeAcesso(acesso, SEGREDO), SEGREDO, teto)).toThrow();
    },
  );
});

describe('Renovação com teto absoluto da sessão (ADR-0021)', () => {
  const conteudoDe = (token: string) =>
    jwt.decode(token) as { ini: number; iat: number; exp: number; emp: string; sub: string };

  /** Token válido agora, de uma sessão que começou há `iniciadaHa` segundos. */
  const daSessaoIniciadaHa = (iniciadaHa: number, venceEm = 300): string =>
    jwt.sign({ emp: acesso.empresaId, ini: agora() - iniciadaHa }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: venceEm,
    });

  it('dentro da janela: token novo, de prazo cheio, para o mesmo usuário, com o mesmo início', () => {
    const antigo = daSessaoIniciadaHa(3600);
    const renovado = renovarTokenDeAcesso(antigo, SEGREDO, DOZE_HORAS);
    expect(renovado).not.toBeNull();
    expect(renovado!.expiraEmSegundos).toBe(VALIDADE_DO_ACESSO_SEGUNDOS);
    expect(lerTokenDeAcesso(renovado!.token, SEGREDO)).toEqual(acesso);
    const novo = conteudoDe(renovado!.token);
    expect(Object.keys(novo).sort()).toEqual(['emp', 'exp', 'iat', 'ini', 'iss', 'sub']);
    // O início não reinicia: é o da sessão, não o da emissão.
    expect(novo.ini).toBe(conteudoDe(antigo).ini);
    expect(novo.iat).toBeGreaterThan(novo.ini);
    expect(novo.exp - novo.iat).toBe(VALIDADE_DO_ACESSO_SEGUNDOS);
  });

  it('depois do teto a renovação é recusada, mesmo com o token ainda dentro do prazo', () => {
    // A única coisa errada é a idade da sessão: o token em si vale por mais cinco minutos.
    const velho = daSessaoIniciadaHa(DOZE_HORAS + 1);
    expect(lerTokenDeAcesso(velho, SEGREDO)).toEqual(acesso);
    expect(renovarTokenDeAcesso(velho, SEGREDO, DOZE_HORAS)).toBeNull();
    // No segundo exato do teto também: o teto é o primeiro instante fora.
    expect(renovarTokenDeAcesso(daSessaoIniciadaHa(DOZE_HORAS), SEGREDO, DOZE_HORAS)).toBeNull();
    // Um segundo antes, renova — por um segundo. O relógio é o do teste, parado: com o relógio de
    // verdade, a virada do segundo entre assinar e renovar decidiria o resultado.
    const instante = agora();
    const noUltimoSegundo = jwt.sign(
      {
        emp: acesso.empresaId,
        ini: instante - (DOZE_HORAS - 1),
        iat: instante - 60,
        exp: instante + 300,
      },
      SEGREDO,
      { subject: acesso.usuarioId, issuer: 'oficina' },
    );
    const noFim = renovarTokenDeAcesso(noUltimoSegundo, SEGREDO, DOZE_HORAS, instante);
    expect(noFim).not.toBeNull();
    expect(noFim!.expiraEmSegundos).toBe(1);
    expect(renovarTokenDeAcesso(noUltimoSegundo, SEGREDO, DOZE_HORAS, instante + 1)).toBeNull();
  });

  it('perto do teto o token renovado vence NO teto, não quinze minutos depois', () => {
    const antigo = daSessaoIniciadaHa(DOZE_HORAS - 120);
    const renovado = renovarTokenDeAcesso(antigo, SEGREDO, DOZE_HORAS)!;
    const novo = conteudoDe(renovado.token);
    expect(novo.exp).toBe(novo.ini + DOZE_HORAS);
    expect(renovado.expiraEmSegundos).toBe(novo.exp - novo.iat);
    expect(renovado.expiraEmSegundos).toBeLessThanOrEqual(120);
  });

  it('a cadeia de renovações não empurra o teto: ele continua contado do início', () => {
    // Uma sessão inteira com o relógio na mão: entra em t0 e renova a cada dez minutos, sempre
    // com o token da renovação anterior, até ser recusada.
    let token = emitirTokenDeAcesso(acesso, SEGREDO);
    const inicio = conteudoDe(token).ini;
    const t0 = inicio;
    const DEZ_MINUTOS = 600;
    let renovacoes = 0;
    let recusadaEm: number | null = null;
    for (let passo = 1; passo <= 200; passo += 1) {
      const instante = t0 + passo * DEZ_MINUTOS;
      const renovado = renovarTokenDeAcesso(token, SEGREDO, DOZE_HORAS, instante);
      if (renovado === null) {
        recusadaEm = instante;
        break;
      }
      renovacoes += 1;
      token = renovado.token;
      const novo = conteudoDe(token);
      // Em toda volta: o início é o da entrada, e o vencimento nunca passa do teto.
      expect(novo.ini).toBe(inicio);
      expect(novo.iat).toBe(instante);
      expect(novo.exp).toBeLessThanOrEqual(inicio + DOZE_HORAS);
      expect(novo.exp).toBe(Math.min(instante + VALIDADE_DO_ACESSO_SEGUNDOS, inicio + DOZE_HORAS));
    }
    // 71 renovações de dez em dez minutos cabem em doze horas; a 72ª cai no teto e é recusada.
    expect(renovacoes).toBe(71);
    expect(recusadaEm).toBe(inicio + DOZE_HORAS);
    expect(conteudoDe(token).exp).toBe(inicio + DOZE_HORAS);
  });

  it('o teto vem de quem chama: com teto de uma hora a mesma sessão já não renova', () => {
    const token = daSessaoIniciadaHa(2 * 3600);
    expect(renovarTokenDeAcesso(token, SEGREDO, DOZE_HORAS)).not.toBeNull();
    expect(renovarTokenDeAcesso(token, SEGREDO, 3600)).toBeNull();
  });

  it.each([0, -1, 1.5, Number.NaN, Infinity])(
    'teto inválido (%s) falha, em vez de renovar',
    (teto) => {
      expect(() => renovarTokenDeAcesso(daSessaoIniciadaHa(60), SEGREDO, teto)).toThrow();
    },
  );

  it('token que não vale não renova: vencido, de outro segredo, sem início, lixo', () => {
    expect(renovarTokenDeAcesso(daSessaoIniciadaHa(60, -1), SEGREDO, DOZE_HORAS)).toBeNull();
    const deOutro = emitirTokenDeAcesso(acesso, 'outro-segredo-com-32-caracteres!!!!');
    expect(renovarTokenDeAcesso(deOutro, SEGREDO, DOZE_HORAS)).toBeNull();
    const semInicio = jwt.sign({ emp: acesso.empresaId }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: 60,
    });
    expect(renovarTokenDeAcesso(semInicio, SEGREDO, DOZE_HORAS)).toBeNull();
    expect(renovarTokenDeAcesso('lixo', SEGREDO, DOZE_HORAS)).toBeNull();
  });
});
