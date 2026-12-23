/**
 * Idioma da interface.
 *
 * ADR-0022 (substitui o ADR-0007): a interface em japonês saiu — as oficinas atendem 99% de
 * brasileiros —, e só o português fica. A MÁQUINA de i18n fica inteira: lista de idiomas,
 * dicionário por chave, texto fixo reprovado em teste. Se a necessidade aparecer, o idioma volta
 * como uma entrada a mais nesta lista e um dicionário do tipo `Dicionario`.
 */
export const IDIOMAS = ['pt'] as const;
export type Idioma = (typeof IDIOMAS)[number];

/** Como cada idioma se escreve fora daqui: no atributo `lang` da página e no corpo da API. */
export const ETIQUETA_DO_IDIOMA: Readonly<Record<Idioma, string>> = { pt: 'pt-BR' };

/**
 * Valor que a API ainda devolve e que a interface não tem mais. As colunas de idioma ficaram no
 * banco, sem uso (ADR-0022), e a restrição delas continua aceitando `ja`; usuário ou oficina que o
 * tenha gravado recebe `ja` na entrada e na leitura da sessão. Isso NÃO é idioma desconhecido:
 * tratá-lo como tal responderia "indisponível" para sempre a essa pessoa. Ela lê em português.
 *
 * Some daqui no dia em que a coluna sair do banco ou a API parar de devolvê-la.
 */
const DA_API_SEM_INTERFACE: Readonly<Record<string, Idioma>> = { ja: 'pt' };

/**
 * Falha com idioma fora da lista, mesmo que o tipo tenha sido burlado. Escolher um idioma em
 * silêncio trocaria o separador de milhar de um valor em dinheiro.
 */
export function exigirIdioma(idioma: Idioma): Idioma {
  if (!IDIOMAS.includes(idioma)) throw new Error(`Idioma desconhecido: ${String(idioma)}`);
  return idioma;
}

/**
 * O idioma em que a tela sai para o que a API devolveu, ou null se ela mandou outra coisa. Só os
 * valores que a API de fato tem: `pt-BR`, e o `ja` que sobrou no banco. Qualquer outro é nulo.
 */
export function idiomaDaApi(valor: unknown): Idioma | null {
  const daInterface = IDIOMAS.find((idioma) => ETIQUETA_DO_IDIOMA[idioma] === valor);
  if (daInterface !== undefined) return daInterface;
  return typeof valor === 'string' && Object.hasOwn(DA_API_SEM_INTERFACE, valor)
    ? DA_API_SEM_INTERFACE[valor]!
    : null;
}
