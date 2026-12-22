import { createHash, createHmac } from 'node:crypto';
import { verificadorScram } from './verificador-scram';

/** Exemplo da RFC 7677 §3: usuário "user", senha "pencil". */
const RFC = {
  senha: 'pencil',
  sal: Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64'),
  mensagemDeAutenticacao:
    'n=user,r=rOprNGfwEbeRWgbNEkqO,' +
    'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096,' +
    'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0',
  provaDoCliente: 'dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=',
  assinaturaDoServidor: '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=',
};

function partes(verificador: string): { chaveGuardada: Buffer; chaveDoServidor: Buffer } {
  const [, , chaves] = verificador.split('$');
  const [guardada, servidor] = chaves.split(':');
  return {
    chaveGuardada: Buffer.from(guardada, 'base64'),
    chaveDoServidor: Buffer.from(servidor, 'base64'),
  };
}

describe('verificador SCRAM-SHA-256 calculado no cliente', () => {
  it('tem o formato que o PostgreSQL grava em pg_authid', () => {
    expect(verificadorScram(RFC.senha, RFC.sal)).toMatch(
      /^SCRAM-SHA-256\$4096:W22ZaJ0SNY7soEsUEjb6gQ==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$/,
    );
  });

  it('a chave do servidor produz a assinatura do exemplo da RFC 7677', () => {
    const { chaveDoServidor } = partes(verificadorScram(RFC.senha, RFC.sal));
    const assinatura = createHmac('sha256', chaveDoServidor)
      .update(RFC.mensagemDeAutenticacao)
      .digest('base64');
    expect(assinatura).toBe(RFC.assinaturaDoServidor);
  });

  it('a chave guardada confere a prova do cliente do exemplo da RFC 7677', () => {
    const { chaveGuardada } = partes(verificadorScram(RFC.senha, RFC.sal));
    const assinaturaDoCliente = createHmac('sha256', chaveGuardada)
      .update(RFC.mensagemDeAutenticacao)
      .digest();
    const prova = Buffer.from(RFC.provaDoCliente, 'base64');
    const chaveDoCliente = Buffer.from(prova.map((byte, i) => byte ^ assinaturaDoCliente[i]));
    // É a conta que o servidor faz para aceitar a senha.
    expect(createHash('sha256').update(chaveDoCliente).digest()).toEqual(chaveGuardada);
  });

  it('sorteia o sal: a mesma senha dá verificadores diferentes', () => {
    expect(verificadorScram('senha-de-ensaio-1')).not.toBe(verificadorScram('senha-de-ensaio-1'));
  });

  it('não carrega a senha', () => {
    expect(verificadorScram('senha-de-ensaio-1')).not.toContain('senha-de-ensaio-1');
  });

  it.each([
    ['acento', 'senha-com-acentuação'],
    ['caractere japonês', 'パスワード-de-ensaio'],
    ['quebra de linha', 'senha-de\n-ensaio-1'],
    ['espaço inseparável', 'senha\u00a0de-ensaio-1'],
  ])('recusa senha com %s sem repetir o valor', (_caso, senha) => {
    // Fora do ASCII visível, cada cliente normaliza a senha de um jeito (SASLprep) antes de
    // derivar a chave, e o verificador calculado aqui poderia não abrir a porta para outro.
    let mensagem = '';
    try {
      verificadorScram(senha);
    } catch (erro) {
      mensagem = (erro as Error).message;
    }
    expect(mensagem).toContain('ASCII');
    expect(mensagem).not.toContain(senha);
  });
});
