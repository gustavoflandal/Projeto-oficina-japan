/**
 * Idioma da interface. É por usuário, não por oficina (ADR-0007): dono brasileiro e funcionário
 * japonês usam a mesma oficina, cada um no seu idioma.
 */
export const IDIOMAS = ['pt', 'ja'] as const;
export type Idioma = (typeof IDIOMAS)[number];

/** Como cada idioma se escreve fora daqui: no atributo `lang` da página e no corpo da API. */
export const ETIQUETA_DO_IDIOMA: Readonly<Record<Idioma, string>> = { pt: 'pt-BR', ja: 'ja' };

/**
 * Falha com idioma fora da lista, mesmo que o tipo tenha sido burlado. Escolher um idioma em
 * silêncio trocaria o separador de milhar de um valor em dinheiro.
 */
export function exigirIdioma(idioma: Idioma): Idioma {
  if (!IDIOMAS.includes(idioma)) throw new Error(`Idioma desconhecido: ${String(idioma)}`);
  return idioma;
}

/** O idioma que a API devolve na entrada (`pt-BR` ou `ja`), ou null se ela mandou outra coisa. */
export function idiomaDaApi(valor: unknown): Idioma | null {
  return IDIOMAS.find((idioma) => ETIQUETA_DO_IDIOMA[idioma] === valor) ?? null;
}
