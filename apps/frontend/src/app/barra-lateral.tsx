/**
 * A barra lateral do balcão (ADR-0023): fixa à esquerda na tela grande. No celular vira uma faixa
 * no alto, com as mesmas entradas — funciona, sem ter sido otimizada para ele.
 *
 * A tela atual é marcada com `aria-current`, com peso de letra e com uma barra ao lado: não só
 * por cor (RG-011).
 *
 * Não há botão de sair: a rota não existe na API (ver o DEBITO em `painel-de-clientes.tsx`).
 */
import type { ReactElement } from 'react';
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import { ENTRADAS_DA_BARRA } from './navegacao';

const BARRA =
  'bg-petroleo text-white lg:fixed lg:inset-y-0 lg:left-0 lg:w-60 lg:overflow-y-auto ' +
  'px-4 py-3 lg:px-0 lg:py-6';
const ENTRADA =
  'flex min-h-12 items-center border-l-4 border-transparent px-4 text-lg text-white/85 ' +
  'hover:bg-white/10 focus:outline-none focus:ring-4 focus:ring-ambar';
const ENTRADA_ATUAL =
  'flex min-h-12 items-center border-l-4 border-ambar bg-white/15 px-4 text-lg font-semibold ' +
  'text-white underline underline-offset-4 focus:outline-none focus:ring-4 focus:ring-ambar';

export function BarraLateral({
  textos,
  atual,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  /** O endereço da tela em que se está. */
  readonly atual: string;
}): ReactElement {
  return (
    <nav aria-label={textos('navegacao.rotulo')} className={BARRA}>
      <p className="px-0 text-base font-semibold tracking-wide text-white/90 lg:px-5">
        {textos('aplicacao.titulo')}
      </p>
      <ul className="mt-2 flex flex-wrap gap-1 lg:mt-6 lg:block">
        {ENTRADAS_DA_BARRA.map((entrada) => (
          <li key={entrada.destino}>
            <a
              href={entrada.destino}
              aria-current={entrada.destino === atual ? 'page' : undefined}
              className={entrada.destino === atual ? ENTRADA_ATUAL : ENTRADA}
            >
              {textos(entrada.chave)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
