/**
 * Máscara de credenciais para tudo o que vai ao registro de execução (RG-015 [INVIOLÁVEL]).
 *
 * Mensagem de erro que vem de fora — do banco, do driver, de uma biblioteca — pode carregar o
 * endereço de conexão com a senha, um resumo de senha ou um token. Nada disso pode chegar ao log.
 * A máscara erra para o lado de esconder: perder um pedaço de mensagem custa menos que vazar.
 */
export const MASCARA = '***';

/** Nome de campo que guarda credencial, com qualquer prefixo ou sufixo (PGPASSWORD, senha_hash). */
const CAMPO_DE_CREDENCIAL =
  /([\w-]*(?:password|passwd|pwd|senha|secret|segredo|token|authorization)[\w-]*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&})\]]+)/gi;

const PADROES: readonly (readonly [RegExp, string])[] = [
  // Endereço com credencial: tudo entre :// e a última arroba antes da primeira barra, senha com
  // arroba inclusive. Para na barra para não comer caminho de arquivo com arroba (node_modules/@x)
  // na pilha. Senha com barra sem codificar cai na lista de segredos conhecidos.
  [/([a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, `$1${MASCARA}@`],
  [/\$argon2[a-z]*\$[^\s"'`)]*/gi, MASCARA],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, MASCARA],
  [/\b(Bearer\s+)\S+/gi, `$1${MASCARA}`],
  [CAMPO_DE_CREDENCIAL, `$1${MASCARA}`],
];

function todasAsOcorrencias(texto: string, trecho: string): string {
  return trecho === '' ? texto : texto.split(trecho).join(MASCARA);
}

/**
 * Devolve o texto sem credencial. `segredos` são valores conhecidos do processo (o segredo do
 * token, a senha do banco): somem em claro e na forma codificada para URL.
 */
export function mascararCredenciais(texto: string, segredos: readonly string[] = []): string {
  let limpo = texto;
  for (const segredo of segredos) {
    limpo = todasAsOcorrencias(limpo, segredo);
    limpo = todasAsOcorrencias(limpo, encodeURIComponent(segredo));
  }
  for (const [padrao, troca] of PADROES) limpo = limpo.replace(padrao, troca);
  return limpo;
}
