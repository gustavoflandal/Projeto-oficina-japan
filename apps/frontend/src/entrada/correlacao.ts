/**
 * O código de correlação que a API devolve em toda resposta, e que o dono da oficina informa ao
 * suporte quando algo falha (RG-010). Não identifica oficina nem pessoa.
 *
 * É o único cabeçalho da API que o servidor do frontend deixa atravessar, e só neste formato: o
 * valor é mostrado na tela, e nada que não pareça um código pode chegar lá.
 */
export const CABECALHO_DE_CORRELACAO = 'x-correlacao';

const FORMATO = /^[A-Za-z0-9-]{8,64}$/;

/** O código, se tiver o formato de código; senão, nada. */
export function lerCorrelacao(valor: string | null | undefined): string | undefined {
  return typeof valor === 'string' && FORMATO.test(valor) ? valor : undefined;
}
