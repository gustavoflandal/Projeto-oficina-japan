import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { executarComCorrelacao } from './correlacao';
import { ErroDeNegocio, FiltroDeErro, montarErro } from './erro';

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
function filtrar(excecao: unknown, correlacao = 'abcdef12') {
  const enviado: { status?: number; corpo?: unknown } = {};
  const resposta = {
    status(status: number) {
      enviado.status = status;
      return { json: (corpo: unknown) => (enviado.corpo = corpo) };
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => resposta }) };
  executarComCorrelacao(correlacao, () =>
    new FiltroDeErro().catch(excecao, host as unknown as ArgumentsHost),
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
});
