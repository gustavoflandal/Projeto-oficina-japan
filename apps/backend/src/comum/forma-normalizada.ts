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

const SEPARADORES_DE_TELEFONE = /[-()]/g;

const HIFEN = /-/g;
/** O prolongador `ー` só é hífen quando separa dígitos; dentro de palavra ele é letra. */
const PROLONGADOR_ENTRE_DIGITOS = /(?<=\d)ー+(?=\d)/g;

/**
 * O que a leitura de um nome aceita: hiragana, katakana de meia e de largura total, `ー`, `・` e
 * espaço. As faixas incluem as marcas de repetição (`ゝ`, `ヽ`) e os sinais de sonoridade.
 */
const SO_KANA = /^[\u3041-\u3096\u3099-\u309E\u30A1-\u30FE\uFF65-\uFF9F\s]+$/;

/**
 * Região (kanji ou hiragana), classificação, um hiragana que não seja `お`, `し`, `へ` ou `ん`, e
 * de um a quatro algarismos. Fonte no DOC-03 §4.
 */
const PLACA_JAPONESA =
  /^[\p{Script=Han}\p{Script=Hiragana}]+\d[\dACFHKLMPXY]{0,2}(?![おしへん])\p{Script=Hiragana}\d{1,4}$/u;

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
  return normalizarTexto(texto).replace(SEPARADORES_DE_TELEFONE, '');
}

/** Na placa o kana é identificador: hiragana e katakana continuam diferentes. */
export function normalizarPlaca(texto: string): string {
  return semEspacoEmMaiusculas(texto).replace(HIFEN, '').replace(PROLONGADOR_ENTRE_DIGITOS, '');
}

export function pareceLeitura(texto: string): boolean {
  return texto.trim() !== '' && SO_KANA.test(texto.normalize('NFC'));
}

/** Serve para avisar, nunca para recusar a placa (RN-03-005). */
export function parecePlacaJaponesa(texto: string): boolean {
  return PLACA_JAPONESA.test(normalizarPlaca(texto));
}
