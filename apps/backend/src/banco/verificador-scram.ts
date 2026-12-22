/**
 * Verificador SCRAM-SHA-256 de uma senha de papel, calculado no cliente.
 *
 * RG-015 [INVIOLÁVEL]: `ALTER ROLE ... PASSWORD 'senha'` leva a senha em claro até o servidor, e
 * o servidor grava o comando inteiro no log quando ele falha — com a configuração padrão
 * (`log_min_error_statement = error`). Em serviço gerenciado esse log vai para o painel do
 * provedor. Com o verificador pronto, o que trafega e o que pode cair no log é o mesmo valor que
 * o PostgreSQL guarda em pg_authid: não abre conexão e não revela a senha.
 *
 * O formato é o de pg_authid.rolpassword (RFC 5802 e RFC 7677):
 *
 *     SCRAM-SHA-256$<iterações>:<sal>$<chave guardada>:<chave do servidor>
 *
 * O verificador ainda permite tentar senhas fora do banco. Senha de papel é longa e sorteada.
 */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

/** As mesmas iterações que o PostgreSQL 16 usa por padrão (scram_iterations só existe no 16). */
const ITERACOES = 4096;
const TAMANHO_DO_SAL = 16;
const ASCII_VISIVEL = /^[\x20-\x7e]+$/;

export class SenhaForaDoAscii extends Error {
  constructor() {
    // A senha não é repetida na mensagem.
    super(
      'a senha de papel só pode ter caracteres ASCII visíveis (letras sem acento, números e ' +
        'pontuação): fora disso cada cliente normaliza a senha de um jeito antes de autenticar',
    );
    this.name = 'SenhaForaDoAscii';
  }
}

export function verificadorScram(senha: string, sal: Buffer = randomBytes(TAMANHO_DO_SAL)): string {
  // No ASCII visível a normalização SASLprep não muda nada: o resultado vale para qualquer cliente.
  if (!ASCII_VISIVEL.test(senha)) throw new SenhaForaDoAscii();
  const senhaSalgada = pbkdf2Sync(senha, sal, ITERACOES, 32, 'sha256');
  const chaveDoCliente = createHmac('sha256', senhaSalgada).update('Client Key').digest();
  const chaveGuardada = createHash('sha256').update(chaveDoCliente).digest();
  const chaveDoServidor = createHmac('sha256', senhaSalgada).update('Server Key').digest();
  return (
    `SCRAM-SHA-256$${ITERACOES}:${sal.toString('base64')}$` +
    `${chaveGuardada.toString('base64')}:${chaveDoServidor.toString('base64')}`
  );
}
