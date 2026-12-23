/** Textos de tela que dependem de um valor: quilometragem e vencimento. */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import { formatarDia, formatarInteiro } from '../i18n/formato';

type Textos = (chave: ChaveDeTexto) => string;

export function textoDeQuilometragem(textos: Textos, quilometragem: number): string {
  return textos('veiculo.quilometragem.valor').replace('{n}', formatarInteiro(quilometragem, 'pt'));
}

export function textoDeVencimento(textos: Textos, vencimento: string | null): string {
  return vencimento === null ? textos('veiculo.sem-valor') : formatarDia(vencimento, 'pt');
}
