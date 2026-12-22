/**
 * Forma normalizada de texto, usada só para comparar, procurar, ordenar e garantir unicidade —
 * nunca para exibir (RN-02-004, RN-03-004).
 *
 * Toda normalização parte da forma Unicode NFKC, que converte dígito e letra de largura total
 * para meia largura e kana de meia largura para largura total.
 */

const ESPACOS = /\s+/g;

/** Hiragana de `ぁ` a `ゖ`; o katakana correspondente está 0x60 adiante. */
const HIRAGANA = /[\u3041-\u3096]/g;
const DISTANCIA_ATE_O_KATAKANA = 0x60;

/**
 * Separador é classe, não lista (DOC-03 §4): todo traço de pontuação (`Pd`), mais o sinal de menos
 * `−`, o `・` e o `ー`. As formas de meia largura chegam aqui já convertidas pelo NFKC.
 */
const SEPARADORES = /[\p{Pd}\u2212\u30FB\u30FC]/gu;
const PARENTESES = /[()]/g;

/** `袖ヶ浦` e `袖ケ浦` são a mesma região, e as duas grafias circulam. */
const KE_PEQUENO = /\u30F6/g;
const KE_GRANDE = '\u30B1';

/**
 * O que a leitura de um nome aceita: hiragana, katakana de meia e de largura total, `ー`, `・` e
 * espaço. As faixas incluem as marcas de repetição (`ゝ`, `ヽ`) e os sinais de sonoridade.
 */
const SO_KANA = /^[\u3041-\u3096\u3099-\u309E\u30A1-\u30FE\uFF65-\uFF9F\s]+$/;

/**
 * Região (qualquer coisa que não seja algarismo nem letra latina), classificação, a posição do uso
 * (letra latina, ou hiragana que não seja `お`, `し`, `へ` ou `ん`) e de um a quatro algarismos.
 * Erra para o lado de aceitar. Fonte no DOC-03 §4.
 */
const PLACA_JAPONESA =
  /^[^\d\p{Script=Latin}]+\d[\dACFHKLMPXY]{0,2}(?:[A-Z]|(?![おしへん])\p{Script=Hiragana})\d{1,4}$/u;

/** A parte comum às formas de texto e de placa. */
function normalizarBase(texto: string): string {
  return texto.normalize('NFKC').replace(ESPACOS, '').replace(SEPARADORES, '').toUpperCase();
}

/** Nome e leitura: hiragana e katakana são igualados. */
export function normalizarTexto(texto: string): string {
  return normalizarBase(texto)
    .replace(HIRAGANA, (kana) => String.fromCharCode(kana.charCodeAt(0) + DISTANCIA_ATE_O_KATAKANA))
    .replace(KE_PEQUENO, KE_GRANDE);
}

export function normalizarTelefone(texto: string): string {
  return normalizarTexto(texto).replace(PARENTESES, '');
}

/** Na placa o kana é identificador: hiragana e katakana continuam diferentes. */
export function normalizarPlaca(texto: string): string {
  return normalizarBase(texto).replace(KE_PEQUENO, KE_GRANDE);
}

/**
 * RN-02-003: só kana, e com forma normalizada não vazia. Leitura só de separadores (`ー`, `・・`)
 * passa na classe de caracteres e não é leitura de nada: não tem o que procurar nem por onde
 * ordenar (RN-02-005). A recusa mora aqui para o chamador não precisar de uma segunda conferência;
 * leitura aceita por esta função tem forma normalizada para gravar.
 */
export function pareceLeitura(texto: string): boolean {
  return SO_KANA.test(texto.normalize('NFC')) && normalizarTexto(texto) !== '';
}

/** Serve para avisar, nunca para recusar a placa (RN-03-005). */
export function parecePlacaJaponesa(texto: string): boolean {
  return PLACA_JAPONESA.test(normalizarPlaca(texto));
}
