import { describe, expect, test } from 'vitest';
import { carregarConfiguracaoDoServidor } from './configuracao';

describe('configuração do servidor do frontend', () => {
  test('lê o endereço da API', () => {
    const configuracao = carregarConfiguracaoDoServidor({
      OFICINA_API_URL: 'http://127.0.0.1:3100',
    });
    expect(configuracao.apiUrl).toBe('http://127.0.0.1:3100');
  });

  test('barra final não muda o endereço', () => {
    expect(carregarConfiguracaoDoServidor({ OFICINA_API_URL: 'http://api:3100/' }).apiUrl).toBe(
      'http://api:3100',
    );
  });

  test.each([undefined, '', '   '])('variável ausente ou vazia (%j) derruba a subida', (valor) => {
    expect(() => carregarConfiguracaoDoServidor({ OFICINA_API_URL: valor })).toThrow(
      /OFICINA_API_URL ausente/,
    );
  });

  test.each([
    'api:3100',
    '127.0.0.1:3100',
    'ftp://api:3100',
    'http://api:3100/v1',
    'http://api:3100/?x=1',
    'http://api:3100/#x',
    'isto não é endereço',
  ])('endereço inválido (%s) derruba a subida e nomeia a variável', (valor) => {
    expect(() => carregarConfiguracaoDoServidor({ OFICINA_API_URL: valor })).toThrow(
      /OFICINA_API_URL/,
    );
  });

  test('endereço com usuário e senha é recusado, e a senha não vai para a mensagem', () => {
    let mensagem = '';
    try {
      carregarConfiguracaoDoServidor({
        OFICINA_API_URL: 'http://usuario:segredo-de-ensaio@api:3100',
      });
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).toMatch(/OFICINA_API_URL/);
    expect(mensagem).not.toContain('segredo-de-ensaio');
  });
});
