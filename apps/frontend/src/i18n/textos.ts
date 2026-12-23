/**
 * Texto da interface por chave (RG-008).
 *
 * Chave que não existe lança. Devolver a própria chave a deixaria aparecer na tela, na frente do
 * cliente da oficina; o erro aparece no teste.
 */
import { dicionarioPt, type ChaveDeTexto, type Dicionario } from './dicionario-pt';
import { exigirIdioma, type Idioma } from './idioma';

/**
 * ADR-0022: a interface em japonês saiu, e só o português fica. Um idioma novo é um dicionário do
 * tipo `Dicionario` — o tipo recusa chave a menos — e uma linha aqui. O tipo desta tabela não
 * aceita idioma sem dicionário: não existe tela metade em cada idioma.
 */
const DICIONARIOS: Readonly<Record<Idioma, Dicionario>> = { pt: dicionarioPt };

/** O idioma de quem ainda não entrou, e o do atributo `lang` da página. */
export const IDIOMA_DA_INTERFACE: Idioma = 'pt';

export function textosEm(idioma: Idioma): (chave: ChaveDeTexto) => string {
  const dicionario = DICIONARIOS[exigirIdioma(idioma)];
  return (chave) => {
    // hasOwn: `toString` e `constructor` existem em todo objeto e não são texto de tela.
    if (!Object.hasOwn(dicionario, chave)) {
      throw new Error(`Texto de interface sem chave no dicionário: ${String(chave)}`);
    }
    return dicionario[chave];
  };
}

/** Texto para quem ainda não entrou: sem usuário, não há idioma de usuário. */
export const t = textosEm(IDIOMA_DA_INTERFACE);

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
