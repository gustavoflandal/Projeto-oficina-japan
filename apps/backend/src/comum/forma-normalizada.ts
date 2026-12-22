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
 * Traços e pontos que separam partes de placa e de telefone: `-`, `−`, `‐`, `–`, `—`, `ー` e `・`.
 * As formas de largura total e de meia largura já chegam aqui convertidas pelo NFKC. O `ー` é o que
 * sai do teclado japonês quando se digita hífen, e o `・` preenche na chapa o número curto.
 */
const SEPARADORES = /[-\u2212\u2010\u2013\u2014\u30FC\u30FB]/g;
const PARENTESES = /[()]/g;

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

function semEspacoEmMaiusculas(texto: string): string {
  return texto.normalize('NFKC').replace(ESPACOS, '').toUpperCase();
}

/** Nome e leitura: hiragana e katakana são igualados. */
export function normalizarTexto(texto: string): string {
  return semEspacoEmMaiusculas(texto).replace(HIRAGANA, (kana) =>
    String.fromCharCode(kana.charCodeAt(0) + DISTANCIA_ATE_O_KATAKANA),
  );
}

export function normalizarTelefone(texto: string): string {
  return normalizarTexto(texto).replace(SEPARADORES, '').replace(PARENTESES, '');
}

/** Na placa o kana é identificador: hiragana e katakana continuam diferentes. */
export function normalizarPlaca(texto: string): string {
  return semEspacoEmMaiusculas(texto).replace(SEPARADORES, '');
}

export function pareceLeitura(texto: string): boolean {
  return texto.trim() !== '' && SO_KANA.test(texto.normalize('NFC'));
}

/** Serve para avisar, nunca para recusar a placa (RN-03-005). */
export function parecePlacaJaponesa(texto: string): boolean {
  return PLACA_JAPONESA.test(normalizarPlaca(texto));
}
