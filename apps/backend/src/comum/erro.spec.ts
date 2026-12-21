import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { ErroDeNegocio, montarErro } from './erro';

describe('Formato de erro da API', () => {
  it('converte erro de negócio em código estável, citando o requisito', () => {
    const erro = new ErroDeNegocio('IMP_LINHA_INVALIDA', 'RG-012', {
      campo: 'placa',
      detalhes: { linha: '7' },
    });
    expect(montarErro(erro, '6f1c2a9e')).toEqual({
      status: 422,
      corpo: {
        codigo: 'IMP_LINHA_INVALIDA',
        campo: 'placa',
        requisito: 'RG-012',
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
