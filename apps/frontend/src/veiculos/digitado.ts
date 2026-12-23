/**
 * Do texto digitado ao valor (RG-002 e RG-004 [INVIOLÁVEL]).
 *
 * São TRÊS respostas, e não duas: vazio, valor, ou inválido. "Inválido" nunca vira vazio: para a
 * API, vazio mandado como nulo APAGA o que estava gravado, e responde 200. `Number('82000,5')` é
 * `NaN`, que o JSON grava como `null` — por isso nada aqui usa `Number` em texto não conferido.
 * Nada é arredondado.
 */
export type Lido<T> =
  | { readonly tipo: 'VAZIO' }
  | { readonly tipo: 'VALOR'; readonly valor: T }
  | { readonly tipo: 'INVALIDO' };

const VAZIO = Object.freeze({ tipo: 'VAZIO' } as const);
const INVALIDO = Object.freeze({ tipo: 'INVALIDO' } as const);

/** Algarismos e ponto de largura total, do teclado japonês, para os de meia largura. */
const meiaLargura = (texto: string): string =>
  texto.replace(/[０-９．／－]/g, (letra) => String.fromCharCode(letra.charCodeAt(0) - 0xfee0));

/** Só algarismos, ou algarismos com ponto de milhar no lugar certo (`82.000`, `1.082.000`). */
const INTEIRO = /^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)$/;

/**
 * Inteiro não negativo. `82.000` é oitenta e dois mil: a interface é em português, e o ponto é o
 * separador de milhar dela. Vírgula é sempre recusada — `82000,5` é fração, e `82,000` é ambíguo.
 */
export function lerInteiro(texto: string): Lido<number> {
  const limpo = meiaLargura(texto.trim());
  if (limpo === '') return VAZIO;
  if (!INTEIRO.test(limpo)) return INVALIDO;
  const valor = Number(limpo.replaceAll('.', ''));
  // Acima da faixa exata o número já perdeu unidades. A faixa de cada campo é da API.
  return Number.isSafeInteger(valor) ? { tipo: 'VALOR', valor } : INVALIDO;
}

const DIA_MES_ANO = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const ANO_MES_DIA = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/;

/**
 * `dd/mm/aaaa`, como se escreve em português, ou `aaaa-mm-dd` e `aaaa/mm/dd`, como está no
 * documento japonês. Devolve `AAAA-MM-DD`, sem passar por data com hora nem fuso. Ano de dois
 * algarismos e dia que não existe são inválidos.
 */
export function lerData(texto: string): Lido<string> {
  const limpo = meiaLargura(texto.trim());
  if (limpo === '') return VAZIO;
  const brasileira = DIA_MES_ANO.exec(limpo);
  const japonesa = ANO_MES_DIA.exec(limpo);
  const partes =
    brasileira !== null
      ? [brasileira[3]!, brasileira[2]!, brasileira[1]!]
      : japonesa !== null
        ? [japonesa[1]!, japonesa[3]!, japonesa[4]!]
        : null;
  if (partes === null || partes[0] === '0000') return INVALIDO;
  const [ano, mes, dia] = partes as [string, string, string];
  const iso = `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
  const conferida = new Date(0);
  conferida.setUTCFullYear(Number(ano), Number(mes) - 1, Number(dia));
  return conferida.toISOString().slice(0, 10) === iso ? { tipo: 'VALOR', valor: iso } : INVALIDO;
}
