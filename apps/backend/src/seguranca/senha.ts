/**
 * Resumo e conferência de senha com argon2id. A senha nunca é registrada nem devolvida
 * (RG-015 [INVIOLÁVEL]). Copiado do chassi (ADR-0012).
 */
import * as argon2 from 'argon2';

/** [PREMISSA: tamanho mínimo herdado do chassi; a política de senha não está no DOC-00] */
export const TAMANHO_MINIMO_DA_SENHA = 10;

export function gerarResumoDaSenha(senha: string): Promise<string> {
  return argon2.hash(senha, { type: argon2.argon2id });
}

/** Resumo malformado ou vazio é recusa, não exceção: a exceção poderia carregar o resumo. */
export async function senhaConfere(resumo: string, senha: string): Promise<boolean> {
  try {
    return await argon2.verify(resumo, senha);
  } catch {
    return false;
  }
}
