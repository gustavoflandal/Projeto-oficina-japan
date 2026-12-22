/**
 * Máscara de credenciais para tudo o que vai ao registro de execução (RG-015 [INVIOLÁVEL]).
 *
 * Mensagem de erro que vem de fora — do banco, do driver, de uma biblioteca — pode carregar o
 * endereço de conexão com a senha, um resumo de senha ou um token. Nada disso pode chegar ao log.
 * A máscara erra para o lado de esconder: perder um pedaço de mensagem custa menos que vazar.
 */
export const MASCARA = '***';

/**
 * Nome de campo que guarda credencial, com qualquer prefixo ou sufixo (PGPASSWORD, senha_hash),
 * seguido do valor. O valor entre aspas simples, duplas ou crases vai até a aspa que fecha, com
 * aspa escapada no meio. Sem aspas — ou com aspa que não fecha — vai até o fim da linha: a senha
 * pode ter espaço, e esconder o resto da linha custa menos que mostrar meia senha.
 */
const CAMPO_DE_CREDENCIAL =
  /([\w-]*(?:password|passwd|pwd|senha|secret|segredo|token|authorization)[\w-]*["'`]?\s*[:=]\s*)(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|[^\n]*)/gi;

const PADROES: readonly (readonly [RegExp, string])[] = [
  // Endereço com usuário e senha: tudo entre :// e a última arroba do trecho, senha com arroba ou
  // barra crua inclusive. Exige os dois-pontos de usuário:senha logo depois de ://, sem barra
  // antes — é o que distingue de caminho de arquivo com arroba (file:///…/node_modules/@x).
  [/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]*:\S*@/gi, `$1${MASCARA}@`],
  // Endereço só com usuário, ou com senha sem barra: até a última arroba antes da primeira barra.
  [/([a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, `$1${MASCARA}@`],
  [/\$argon2[a-z]*\$[^\s"'`)]*/gi, MASCARA],
  // JWT, com ou sem a terceira parte (a assinatura).
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, MASCARA],
  [/\b((?:Bearer|Basic)\s+)\S+/gi, `$1${MASCARA}`],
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
