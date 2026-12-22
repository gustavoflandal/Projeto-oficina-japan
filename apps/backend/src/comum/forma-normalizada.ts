/**
 * Forma normalizada de texto, usada só para comparar, procurar, ordenar e garantir unicidade —
 * nunca para exibir (RN-02-004, RN-03-004).
 *
 * Toda normalização parte da forma Unicode NFKC, que converte dígito e letra de largura total
 * para meia largura e kana de meia largura para largura total. O NFKC não remove caractere
 * invisível; a remoção é explícita (ver INVISIVEIS).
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

/**
 * Invisível (DOC-03 §4), em duas famílias, cada uma do seu jeito:
 * - `\p{Cf}`, a categoria de formato INTEIRA, por classe: espaço de largura zero, juntor e
 *   não-juntor, marca de ordem de byte, hífen suave, juntor de palavra, marcas de direção.
 * - os seletores de variação, por FAIXA fechada: U+FE00–U+FE0F e U+E0100–U+E01EF. Não por classe,
 *   e não troque: eles são categoria `Mn`, a mesma do dakuten combinante (U+3099), e o dakuten
 *   carrega significado — `か` e `が` são sons diferentes. Tirar `Mn` por classe apagaria isso.
 *
 * Limite conhecido, registrado no DOC-03 §4: há invisível classificado como LETRA (U+3164, o
 * preenchimento hangul). Letra não sai por classe, e lista é o que esta especificação já viu
 * falhar. Nome com um deles no meio não é achado pelo texto visível.
 */
const INVISIVEIS = /[\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;

/**
 * A parte comum às formas de texto e de placa.
 *
 * O invisível sai duas vezes. A primeira, antes do NFKC, é necessária e tem teste que cai sem
 * ela: invisível entre a base e a marca impede a composição, e `か` + largura zero + dakuten tem de
 * dar `が`, não `か` com uma marca solta. A segunda, depois, é PRECAUÇÃO, e não defeito medido: no
 * Unicode do Node em que isto foi escrito nenhuma decomposição de compatibilidade traz invisível,
 * e tirá-la não derruba teste nenhum. Fica porque o NFKC não promete isso para o Unicode que vier;
 * o teste que varre todos os pontos de código afirma o resultado — nenhum invisível na saída.
 */
function normalizarBase(texto: string): string {
  return texto
    .replace(INVISIVEIS, '')
    .normalize('NFKC')
    .replace(INVISIVEIS, '')
    .replace(ESPACOS, '')
    .replace(SEPARADORES, '')
    .toUpperCase();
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
 * RN-02-003: só kana, e com forma normalizada não vazia.
 *
 * A escrita é conferida DEPOIS de removido o invisível, pela mesma definição da forma normalizada
 * (DOC-03 §4): leitura colada de uma página traz largura zero junto, e a busca já a acha sem ele.
 * A remoção só tira; o que sobra tem de ser kana — invisível não faz kanji passar.
 *
 * Leitura só de separadores (`ー`, `・・`) ou só de invisíveis passa na classe de caracteres, ou
 * nem tem caractere, e não é leitura de nada: não tem o que procurar nem por onde ordenar
 * (RN-02-005). A recusa mora aqui para o chamador não precisar de uma segunda conferência; leitura
 * aceita por esta função tem forma normalizada para gravar. Quem recusa e quer dizer o porquê
 * olha a forma normalizada: vazia é "só separador"; não vazia é "só kana".
 */
export function pareceLeitura(texto: string): boolean {
  const semInvisivel = texto.replace(INVISIVEIS, '');
  return SO_KANA.test(semInvisivel.normalize('NFC')) && normalizarTexto(texto) !== '';
}

/** Serve para avisar, nunca para recusar a placa (RN-03-005). */
export function parecePlacaJaponesa(texto: string): boolean {
  return PLACA_JAPONESA.test(normalizarPlaca(texto));
}
