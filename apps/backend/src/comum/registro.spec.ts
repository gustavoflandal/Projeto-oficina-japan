import { Logger } from '@nestjs/common';
import { RegistroMascarado } from './registro';

const RESUMO = '$argon2id$v=19$m=65536,t=3,p=4$c2FsZGV0ZXN0ZQ$aGFzaGRldGVzdGVkZXRlc3Rl';

describe('Registro de execução mascarado (RG-015)', () => {
  let escrito: string[];

  beforeEach(() => {
    escrito = [];
    const guardar = (trecho: unknown): boolean => {
      escrito.push(String(trecho));
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(guardar);
    vi.spyOn(process.stderr, 'write').mockImplementation(guardar);
  });
  afterEach(() => vi.restoreAllMocks());

  const tudo = (): string => escrito.join('');

  it.each(['log', 'error', 'warn', 'debug', 'verbose', 'fatal'] as const)(
    'nível %s: mensagem com credencial sai mascarada',
    (nivel) => {
      const registro = new RegistroMascarado(['segredo-literal-do-processo']);
      registro[nivel](
        `falhou postgres://app:S3nhaDoBanco@db:5432/x com ${RESUMO} e segredo-literal-do-processo`,
        'Contexto',
      );
      expect(tudo()).toContain('falhou');
      expect(tudo()).not.toContain('S3nhaDoBanco');
      expect(tudo()).not.toContain('$argon2');
      expect(tudo()).not.toContain('segredo-literal-do-processo');
    },
  );

  it('a pilha passada ao erro também sai mascarada', () => {
    const excecao = new Error('connect postgres://app:S3nhaDoBanco@db:5432/x');
    new RegistroMascarado([]).error('quebrou', excecao.stack, 'Contexto');
    expect(tudo()).toContain('quebrou');
    expect(tudo()).not.toContain('S3nhaDoBanco');
  });

  it('Error e objeto passados direto ao registro também saem mascarados', () => {
    const registro = new RegistroMascarado([]);
    registro.error(new Error('senha=Segredo123'));
    registro.log({ senha: 'Segredo456', connectionString: 'postgres://u:Segredo789@h/b' });
    expect(tudo()).not.toContain('Segredo123');
    expect(tudo()).not.toContain('Segredo456');
    expect(tudo()).not.toContain('Segredo789');
  });

  it('instalado como registro da aplicação, mascara o que qualquer Logger do Nest escreve', () => {
    Logger.overrideLogger(new RegistroMascarado([]));
    try {
      new Logger('Banco').warn('Conexão ociosa perdida: postgres://app:S3nhaDoBanco@db:5432/x');
    } finally {
      Logger.overrideLogger(false);
    }
    expect(tudo()).toContain('Conexão ociosa perdida');
    expect(tudo()).not.toContain('S3nhaDoBanco');
  });
});
