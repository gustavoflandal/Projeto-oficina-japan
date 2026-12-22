import * as jwt from 'jsonwebtoken';
import { emitirTokenDeAcesso, lerTokenDeAcesso, VALIDADE_DO_ACESSO_SEGUNDOS } from './token';

const SEGREDO = 'segredo-de-teste-com-32-caracteres!!';
const acesso = {
  empresaId: '0a000000-0000-4000-8000-00000000000a',
  usuarioId: '0a000000-0000-4000-8000-0000000000a1',
};

describe('Token de acesso', () => {
  it('emite e lê os identificadores, sem levar permissão nem dado pessoal', () => {
    const token = emitirTokenDeAcesso(acesso, SEGREDO);
    expect(lerTokenDeAcesso(token, SEGREDO)).toEqual(acesso);
    const conteudo = jwt.decode(token) as Record<string, unknown>;
    expect(Object.keys(conteudo).sort()).toEqual(['emp', 'exp', 'iat', 'iss', 'sub']);
    expect((conteudo.exp as number) - (conteudo.iat as number)).toBe(VALIDADE_DO_ACESSO_SEGUNDOS);
  });

  it('recusa token com outro segredo', () => {
    const deOutro = emitirTokenDeAcesso(acesso, 'outro-segredo-com-32-caracteres!!!!');
    expect(lerTokenDeAcesso(deOutro, SEGREDO)).toBeNull();
  });

  it('recusa token vencido', () => {
    const vencido = jwt.sign({ emp: acesso.empresaId }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: -1,
    });
    expect(lerTokenDeAcesso(vencido, SEGREDO)).toBeNull();
  });

  it('recusa token sem assinatura (alg none) e token assinado com outro algoritmo', () => {
    const semAssinatura = jwt.sign(
      { emp: acesso.empresaId, sub: acesso.usuarioId, iss: 'oficina' },
      '',
      { algorithm: 'none' },
    );
    expect(lerTokenDeAcesso(semAssinatura, SEGREDO)).toBeNull();
    const outroAlgoritmo = jwt.sign({ emp: acesso.empresaId }, SEGREDO, {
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
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString('base64url');
    expect(lerTokenDeAcesso(`${cabecalho}.${adulterado}.${assinatura}`, SEGREDO)).toBeNull();
  });

  it('recusa token de outro emissor, sem validade, e lixo', () => {
    const outroEmissor = jwt.sign({ emp: acesso.empresaId }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'outro',
      expiresIn: 60,
    });
    expect(lerTokenDeAcesso(outroEmissor, SEGREDO)).toBeNull();
    const semValidade = jwt.sign({ emp: acesso.empresaId }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
    });
    expect(lerTokenDeAcesso(semValidade, SEGREDO)).toBeNull();
    expect(lerTokenDeAcesso('lixo', SEGREDO)).toBeNull();
    expect(lerTokenDeAcesso('', SEGREDO)).toBeNull();
  });

  it('recusa token cujos identificadores não são UUID: o contexto de oficina nunca nasce torto', () => {
    const torto = jwt.sign({ emp: 'qualquer' }, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: 60,
    });
    expect(lerTokenDeAcesso(torto, SEGREDO)).toBeNull();
    const semEmpresa = jwt.sign({}, SEGREDO, {
      subject: acesso.usuarioId,
      issuer: 'oficina',
      expiresIn: 60,
    });
    expect(lerTokenDeAcesso(semEmpresa, SEGREDO)).toBeNull();
  });
});
