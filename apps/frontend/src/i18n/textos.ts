/**
 * Texto da interface por chave (RG-008).
 *
 * Chave que não existe lança. Devolver a própria chave a deixaria aparecer na tela, na frente do
 * cliente da oficina; o erro aparece no teste.
 */
import { dicionarioPt, type ChaveDeTexto, type Dicionario } from './dicionario-pt';
import { exigirIdioma, type Idioma } from './idioma';

/**
 * ADR-0007: o português entra inteiro na v1 e o japonês das telas vem na fase seguinte. Quando
 * vier, é um arquivo `dicionario-ja.ts` do tipo `Dicionario` — o tipo recusa chave a menos — e
 * uma linha aqui. Até lá não há texto japonês nenhum: nada de tradução automática.
 */
const DICIONARIOS: Readonly<Record<Idioma, Dicionario | null>> = { pt: dicionarioPt, ja: null };

/** O único idioma com todas as telas na v1, e o de quem ainda não entrou. */
export const IDIOMA_COM_TODAS_AS_TELAS: Idioma = 'pt';

/**
 * O idioma em que as telas saem para um usuário. Quem escolheu um idioma ainda sem dicionário
 * vê a tela inteira em português; nunca metade em cada idioma, nunca chave a chave.
 */
export function idiomaDasTelas(idioma: Idioma): Idioma {
  return DICIONARIOS[exigirIdioma(idioma)] === null ? IDIOMA_COM_TODAS_AS_TELAS : idioma;
}

export function textosEm(idioma: Idioma): (chave: ChaveDeTexto) => string {
  const dicionario = DICIONARIOS[idiomaDasTelas(idioma)];
  if (dicionario === null) throw new Error('Não há dicionário completo para nenhuma tela');
  return (chave) => {
    // hasOwn: `toString` e `constructor` existem em todo objeto e não são texto de tela.
    if (!Object.hasOwn(dicionario, chave)) {
      throw new Error(`Texto de interface sem chave no dicionário: ${String(chave)}`);
    }
    return dicionario[chave];
  };
}

/** Texto para quem ainda não entrou: sem usuário, não há idioma de usuário. */
export const t = textosEm(IDIOMA_COM_TODAS_AS_TELAS);

/** O lugar do número num texto do dicionário. Um por texto. */
const LUGAR_DO_NUMERO = '{n}';

/**
 * Põe um número dentro de um texto do dicionário: `{n} veículos`. Contagem é inteiro não negativo
 * (RG-002). Texto sem o lugar do número lança: o número sumiria da tela sem ninguém perceber.
 */
export function comNumero(texto: string, numero: number): string {
  if (!Number.isSafeInteger(numero) || numero < 0) {
    throw new Error(`Número de tela precisa ser inteiro não negativo; veio ${String(numero)}`);
  }
  if (!texto.includes(LUGAR_DO_NUMERO)) {
    throw new Error('Texto de interface sem o lugar do número');
  }
  return texto.replace(LUGAR_DO_NUMERO, String(numero));
}
