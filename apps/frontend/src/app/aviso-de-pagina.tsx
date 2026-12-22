/** Página de uma frase e uma saída: endereço que não existe e falha que ninguém tratou. */
import type { ReactElement, ReactNode } from 'react';

export function AvisoDePagina({
  titulo,
  children,
}: {
  titulo: string;
  children: ReactNode;
}): ReactElement {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-nevoa px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-semibold text-petroleo">{titulo}</h1>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}

export const SAIDA_DO_AVISO =
  'flex min-h-14 w-full items-center justify-center rounded-lg bg-petroleo px-4 text-lg ' +
  'font-semibold text-white focus:outline-none focus:ring-4 focus:ring-ambar';
