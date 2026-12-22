import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { executarComCorrelacao } from './correlacao';
import { ehRequisito, ErroDeNegocio, FiltroDeErro, montarErro } from './erro';

describe('Formato de erro da API', () => {
  it('converte erro de negócio em código estável', () => {
    const erro = new ErroDeNegocio('IMP_LINHA_INVALIDA', 'RG-012', {
      campo: 'placa',
      detalhes: { linha: '7' },
    });
    expect(montarErro(erro, '6f1c2a9e')).toEqual({
      status: 422,
      corpo: {
        codigo: 'IMP_LINHA_INVALIDA',
        campo: 'placa',
        detalhes: { linha: '7' },
        correlacao: '6f1c2a9e',
      },
    });
  });

  it('respeita a situação HTTP pedida pelo erro de negócio', () => {
    const erro = new ErroDeNegocio('IMP_ARQUIVO_NAO_ENCONTRADO', 'RG-012', { status: 404 });
    expect(montarErro(erro, 'abcdef12').status).toBe(404);
  });

  it('recusa código fora do padrão e requisito fora do formato', () => {
    expect(() => new ErroDeNegocio('linha invalida', 'RG-012')).toThrow('Código de erro');
    expect(() => new ErroDeNegocio('IMP_X', 'regra 11')).toThrow('Requisito');
  });

  /**
   * As regras de módulo são RN-<número do módulo>-NNN (RN-02-009, RN-03-011); as gerais, RG-NNN.
   * A mesma conferência vale para o erro de negócio e para a auditoria.
   */
  describe('formato do ID de requisito', () => {
    it.each(['RG-001', 'RG-016', 'RN-02-009', 'RN-03-011', 'RN-02-004', 'RF-OS-001', 'RNF-007'])(
      'aceita %s',
      (requisito) => {
        expect(ehRequisito(requisito)).toBe(true);
        expect(() => new ErroDeNegocio('IMP_X', requisito)).not.toThrow();
      },
    );

    it.each([
      'RN--009',
      'XX-02-009',
      'RN-02-9',
      'RN-02-0099',
      'RN-2-009',
      'RN-002-009',
      'RN-0A-009',
      'RN-02-03-009',
      'RN-02-',
      'RN-02',
      'rn-02-009',
      ' RN-02-009',
      'RN-02-009 ',
      'RN-02-009\n',
      'RN-０２-009',
      'regra 11',
      '',
    ])('recusa %j', (requisito) => {
      expect(ehRequisito(requisito)).toBe(false);
      expect(() => new ErroDeNegocio('IMP_X', requisito)).toThrow('Requisito');
    });
  });

  it('mapeia situação HTTP para código estável', () => {
    expect(montarErro(new NotFoundException(), 'abcdef12')).toEqual({
      status: 404,
      corpo: { codigo: 'API_NAO_ENCONTRADO', correlacao: 'abcdef12' },
    });
    expect(montarErro(new BadRequestException(), 'abcdef12').corpo.codigo).toBe(
      'API_DADO_INVALIDO',
    );
    expect(montarErro(new HttpException('x', 418), 'abcdef12').corpo.codigo).toBe(
      'API_REQUISICAO_RECUSADA',
    );
  });

  it.each([
    ['corpo acima do teto', 'entity.too.large', 413, 'API_CORPO_GRANDE_DEMAIS'],
    ['parâmetros demais', 'parameters.too.many', 413, 'API_CORPO_GRANDE_DEMAIS'],
    ['codificação não aceita', 'encoding.unsupported', 415, 'API_TIPO_NAO_ACEITO'],
    ['conjunto de caracteres não aceito', 'charset.unsupported', 415, 'API_TIPO_NAO_ACEITO'],
    ['pedido interrompido', 'request.aborted', 400, 'API_DADO_INVALIDO'],
    ['tamanho declarado diferente do enviado', 'request.size.invalid', 400, 'API_DADO_INVALIDO'],
  ])(
    'erro do leitor de corpo (%s) é recusa ao cliente, não erro interno',
    (_caso, type, status, codigo) => {
      // O leitor de corpo do Express não lança HttpException: lança Error com `type`.
      const erro = Object.assign(new Error('request entity too large'), { type, status: 599 });
      expect(montarErro(erro, 'abcdef12')).toEqual({
        status,
        corpo: { codigo, correlacao: 'abcdef12' },
      });
    },
  );

  it('erro qualquer que traga `status` ou `type` desconhecido continua sendo erro interno', () => {
    // A situação não é lida do erro: um erro do driver com status=200 não vira resposta 200.
    const comStatus = Object.assign(new Error('x'), { status: 200, expose: true });
    const comTipo = Object.assign(new Error('x'), { type: 'entity.verify.failed', status: 403 });
    expect(montarErro(comStatus, 'abcdef12').status).toBe(500);
    expect(montarErro(comTipo, 'abcdef12').status).toBe(500);
    expect(montarErro({ type: 'entity.too.large' }, 'abcdef12').status).toBe(500);
  });

  it('RG-008: o corpo não leva texto de interface, só código para o i18n traduzir', () => {
    const corpos = [
      montarErro(new NotFoundException('Texto fixo em português'), 'abcdef12').corpo,
      montarErro(new ErroDeNegocio('IMP_X', 'RG-012'), 'abcdef12').corpo,
      montarErro(new Error('qualquer'), 'abcdef12').corpo,
    ];
    for (const corpo of corpos) {
      expect(corpo).not.toHaveProperty('mensagem');
      expect(JSON.stringify(corpo)).not.toContain('Texto fixo');
    }
  });

  it('não vaza a mensagem interna de erro inesperado', () => {
    const { status, corpo } = montarErro(new Error('senha do banco: xyz'), 'abcdef12');
    expect(status).toBe(500);
    expect(corpo.codigo).toBe('API_ERRO_INTERNO');
    expect(JSON.stringify(corpo)).not.toContain('xyz');
    expect(montarErro(new HttpException('x', 503), 'abcdef12').corpo.codigo).toBe(
      'API_ERRO_INTERNO',
    );
  });
});

/** Passa a exceção pelo filtro, dentro de uma correlação, e devolve o que saiu. */
function filtrar(excecao: unknown, correlacao = 'abcdef12', segredos: readonly string[] = []) {
  const enviado: { status?: number; corpo?: unknown } = {};
  const resposta = {
    status(status: number) {
      enviado.status = status;
      return { json: (corpo: unknown) => (enviado.corpo = corpo) };
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => resposta }) };
  executarComCorrelacao(correlacao, () =>
    new FiltroDeErro(segredos).catch(excecao, host as unknown as ArgumentsHost),
  );
  return enviado;
}

describe('Registro dos erros', () => {
  let registrado: ReturnType<typeof vi.spyOn>;
  let falhas: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    registrado = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    falhas = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('RG-010: o ID de requisito vai para o log, com a correlação, e não para o cliente', () => {
    const { corpo } = filtrar(new ErroDeNegocio('IMP_X', 'RG-012'));
    expect(JSON.stringify(corpo)).not.toContain('RG-012');
    expect(registrado).toHaveBeenCalledWith(
      'status=422 codigo=IMP_X correlacao=abcdef12 requisito=RG-012',
    );
    expect(falhas).not.toHaveBeenCalled();
  });

  it('registra o 4xx com código e correlação, sem a mensagem da exceção', () => {
    filtrar(new NotFoundException('cliente fulano não existe'));
    expect(registrado.mock.calls).toEqual([
      ['status=404 codigo=API_NAO_ENCONTRADO correlacao=abcdef12'],
    ]);
  });

  it('registra o 500 como erro, com a correlação e a pilha', () => {
    const excecao = new Error('quebrou');
    const { status, corpo } = filtrar(excecao);
    expect(status).toBe(500);
    expect(corpo).toEqual({ codigo: 'API_ERRO_INTERNO', correlacao: 'abcdef12' });
    expect(falhas).toHaveBeenCalledWith(
      'status=500 codigo=API_ERRO_INTERNO correlacao=abcdef12: quebrou',
      excecao.stack,
    );
  });

  describe('RG-015: credencial nunca chega ao log, nem em erro não tratado', () => {
    const RESUMO = '$argon2id$v=19$m=65536,t=3,p=4$c2FsZGV0ZXN0ZQ$aGFzaGRldGVzdGVkZXRlc3Rl';
    const TOKEN =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJlbXAiOiJhIiwic3ViIjoiYiJ9.c2lnbmF0dXJlLWRlLXRlc3Rl';

    /** Tudo o que o filtro mandou ao registro, mensagem e pilha, num texto só. */
    const registradoComoErro = (): string => falhas.mock.calls.flat().map(String).join('\n');

    it('falha de conexão do banco: o endereço com a senha não vai para a mensagem nem para a pilha', () => {
      const excecao = new Error(
        'connect ECONNREFUSED postgres://oficina_app:S3nhaDoBanco@db.interno:5432/oficina',
      );
      expect(excecao.stack).toContain('S3nhaDoBanco');
      const { corpo } = filtrar(excecao);
      expect(JSON.stringify(corpo)).not.toContain('S3nhaDoBanco');
      expect(registradoComoErro()).not.toContain('S3nhaDoBanco');
      expect(registradoComoErro()).toContain('ECONNREFUSED');
      expect(registradoComoErro()).toContain('correlacao=abcdef12');
    });

    it('resumo de senha e token na mensagem de erro não vão para o log', () => {
      filtrar(new Error(`linha (${RESUMO}) recusada; cabecalho Bearer ${TOKEN}`));
      expect(registradoComoErro()).not.toContain('$argon2');
      expect(registradoComoErro()).not.toContain('aGFzaGRldGVzdGVkZXRlc3Rl');
      expect(registradoComoErro()).not.toContain('eyJ');
    });

    it('segredo conhecido do processo some mesmo sem formato reconhecível', () => {
      filtrar(new Error('algo citou 9f8e7d6c5b4a39281706 no meio'), 'abcdef12', [
        '9f8e7d6c5b4a39281706',
      ]);
      expect(registradoComoErro()).not.toContain('9f8e7d6c5b4a39281706');
      expect(registradoComoErro()).toContain('algo citou');
    });

    it('valor lançado que não é Error também passa pela máscara', () => {
      filtrar('senha=Segredo123');
      expect(registradoComoErro()).not.toContain('Segredo123');
    });
  });
});
