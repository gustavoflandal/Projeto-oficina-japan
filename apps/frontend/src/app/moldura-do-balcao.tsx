/**
 * A moldura das telas de trabalho (ADR-0023): barra lateral e a área da tela, desenhadas para o
 * balcão — tela grande e teclado. Abaixo da largura de balcão a barra vai para o alto e o
 * conteúdo ocupa a largura toda.
 */
import type { ReactElement, ReactNode } from 'react';
import type { ChaveDeTexto } from '../i18n/dicionario-pt';
import { BarraLateral } from './barra-lateral';

export function MolduraDoBalcao({
  textos,
  atual,
  saindo,
  aoSair,
  children,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly atual: string;
  readonly saindo: boolean;
  readonly aoSair: () => void;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="min-h-dvh bg-nevoa">
      <BarraLateral textos={textos} atual={atual} saindo={saindo} aoSair={aoSair} />
      <main className="px-4 py-6 lg:ml-60 lg:px-10 lg:py-8">
        <div className="mx-auto w-full max-w-5xl space-y-6">{children}</div>
      </main>
    </div>
  );
}
