import { describe, expect, test } from 'vitest';
import { carregarConfiguracaoDoServidor } from './configuracao';

const OFICINA_ORIGEM_PUBLICA = 'http://localhost:3101';
const OFICINA_API_URL = 'http://127.0.0.1:3100';

describe('configuração do servidor do frontend', () => {
  test('lê o endereço da API', () => {
    const configuracao = carregarConfiguracaoDoServidor({
      OFICINA_API_URL: 'http://127.0.0.1:3100',
      OFICINA_ORIGEM_PUBLICA,
    });
    expect(configuracao.apiUrl).toBe('http://127.0.0.1:3100');
  });

  test('barra final não muda o endereço', () => {
    expect(
      carregarConfiguracaoDoServidor({
        OFICINA_API_URL: 'http://api:3100/',
        OFICINA_ORIGEM_PUBLICA,
      }).apiUrl,
    ).toBe('http://api:3100');
  });

  test.each([undefined, '', '   '])('variável ausente ou vazia (%j) derruba a subida', (valor) => {
    expect(() =>
      carregarConfiguracaoDoServidor({ OFICINA_API_URL: valor, OFICINA_ORIGEM_PUBLICA }),
    ).toThrow(/OFICINA_API_URL ausente/);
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
    expect(() =>
      carregarConfiguracaoDoServidor({ OFICINA_API_URL: valor, OFICINA_ORIGEM_PUBLICA }),
    ).toThrow(/OFICINA_API_URL/);
  });

  test('endereço com usuário e senha é recusado, e a senha não vai para a mensagem', () => {
    let mensagem = '';
    try {
      carregarConfiguracaoDoServidor({
        OFICINA_API_URL: 'http://usuario:segredo-de-ensaio@api:3100',
        OFICINA_ORIGEM_PUBLICA,
      });
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).toMatch(/OFICINA_API_URL/);
    expect(mensagem).not.toContain('segredo-de-ensaio');
  });

  describe('origem pública: o endereço em que o navegador vê o sistema', () => {
    const origemDe = (valor: string | undefined) =>
      carregarConfiguracaoDoServidor({ OFICINA_API_URL, OFICINA_ORIGEM_PUBLICA: valor })
        .origemPublica;

    test('é guardada como o navegador a escreve no cabeçalho Origin', () => {
      expect(origemDe('http://localhost:3101')).toBe('http://localhost:3101');
      expect(origemDe('https://Balcao.Oficina.example/')).toBe('https://balcao.oficina.example');
      expect(origemDe('https://balcao.oficina.example:443')).toBe('https://balcao.oficina.example');
    });

    test.each([undefined, '', '   '])('ausente ou vazia (%j) derruba a subida', (valor) => {
      expect(() => origemDe(valor)).toThrow(/OFICINA_ORIGEM_PUBLICA ausente/);
    });

    test.each([
      'balcao.oficina.example',
      'ftp://balcao.oficina.example',
      'https://balcao.oficina.example/entrar',
      'https://balcao.oficina.example/?x=1',
      'https://balcao.oficina.example/#x',
      'https://a.example, https://b.example',
      '*',
      'null',
    ])('valor que não é só uma origem (%s) derruba a subida e nomeia a variável', (valor) => {
      expect(() => origemDe(valor)).toThrow(/OFICINA_ORIGEM_PUBLICA/);
    });

    test('origem com usuário e senha é recusada, e a senha não vai para a mensagem', () => {
      let mensagem = '';
      try {
        origemDe('https://usuario:segredo-de-ensaio@balcao.oficina.example');
      } catch (erro) {
        mensagem = (erro as Error).message;
      }
      expect(mensagem).toMatch(/OFICINA_ORIGEM_PUBLICA/);
      expect(mensagem).not.toContain('segredo-de-ensaio');
    });

    test('a falta do endereço da API é dita primeiro, como antes', () => {
      expect(() => carregarConfiguracaoDoServidor({})).toThrow(/OFICINA_API_URL ausente/);
    });
  });
});
