/**
 * Textos que dependem de uma contagem: zero, um ou vários. A escolha da chave mora aqui, fora das
 * telas, para que nenhuma tela monte frase com número à mão (RG-008).
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import { comNumero } from '../i18n/textos';

type Textos = (chave: ChaveDeTexto) => string;

/** "Nenhum veículo", "1 veículo", "7 veículos". Inteiro (RG-002). */
export function textoDeVeiculos(textos: Textos, quantidade: number): string {
  if (!Number.isSafeInteger(quantidade) || quantidade < 0) {
    throw new Error(`Contagem de veículos inválida: ${String(quantidade)}`);
  }
  if (quantidade === 0) return textos('clientes.veiculos.nenhum');
  if (quantidade === 1) return textos('clientes.veiculos.um');
  return comNumero(textos('clientes.veiculos.varios'), quantidade);
}

/** "Sua sessão termina em 1 minuto." ou "…em 12 minutos." */
export function textoDeSessaoTerminando(textos: Textos, minutos: number): string {
  if (!Number.isSafeInteger(minutos) || minutos < 1) {
    throw new Error(`Minutos restantes inválidos: ${String(minutos)}`);
  }
  if (minutos === 1) return textos('sessao.terminando.um');
  return comNumero(textos('sessao.terminando.varios'), minutos);
}
