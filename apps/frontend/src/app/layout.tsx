import type { Metadata, Viewport } from 'next';
import type { ReactElement, ReactNode } from 'react';
import { ETIQUETA_DO_IDIOMA } from '../i18n/idioma';
import { IDIOMA_COM_TODAS_AS_TELAS, t } from '../i18n/textos';
import './globals.css';

export const metadata: Metadata = { title: t('aplicacao.titulo') };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function Moldura({ children }: { children: ReactNode }): ReactElement {
  return (
    <html lang={ETIQUETA_DO_IDIOMA[IDIOMA_COM_TODAS_AS_TELAS]}>
      <body className="font-sans text-tinta antialiased">{children}</body>
    </html>
  );
}
