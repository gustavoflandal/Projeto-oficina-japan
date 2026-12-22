import { comFusoDaOperacao } from './fuso-da-sessao';

describe('fuso no endereço de conexão (RG-004)', () => {
  const opcoesDe = (endereco: string): string | null =>
    new URL(endereco).searchParams.get('options');

  it('acrescenta o fuso quando o endereço não traz options', () => {
    expect(opcoesDe(comFusoDaOperacao('postgres://app@banco:5432/oficina'))).toBe(
      '-c timezone=Asia/Tokyo',
    );
  });

  it('mantém o options que veio e põe o fuso por último, que é o que vale', () => {
    const endereco = new URL('postgres://app@banco:5432/oficina');
    endereco.searchParams.set('options', '-c role=outro -c timezone=UTC');
    expect(opcoesDe(comFusoDaOperacao(endereco.toString()))).toBe(
      '-c role=outro -c timezone=UTC -c timezone=Asia/Tokyo',
    );
  });

  it('não mexe em usuário, senha, servidor, porta, banco nem nos outros parâmetros', () => {
    const antes = new URL(
      'postgres://oficina_app:s3nh%40%2Fcom%3Asinais@banco.interno:6543/oficina_dev?sslmode=require',
    );
    const depois = new URL(comFusoDaOperacao(antes.toString()));
    expect(depois.username).toBe(antes.username);
    expect(depois.password).toBe(antes.password);
    expect(decodeURIComponent(depois.password)).toBe('s3nh@/com:sinais');
    expect(depois.host).toBe(antes.host);
    expect(depois.pathname).toBe(antes.pathname);
    expect(depois.searchParams.get('sslmode')).toBe('require');
  });

  it('endereço que não é URL falha aqui, sem repetir o valor', () => {
    let mensagem = '';
    try {
      comFusoDaOperacao('isto não é um endereço com senha-secreta');
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).not.toBe('');
    expect(mensagem).not.toContain('senha-secreta');
  });
});
