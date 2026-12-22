'use client';

/**
 * Última barreira: falha que nenhuma tela tratou. Substitui a página padrão do Next, que vem com
 * texto fixo em inglês (RG-008). A mensagem do erro não vai para a tela: ela é interna e pode
 * citar chave de dicionário, requisito ou identificador (RG-010).
 */
import type { ReactElement } from 'react';
import { ETIQUETA_DO_IDIOMA } from '../i18n/idioma';
import { IDIOMA_COM_TODAS_AS_TELAS, t } from '../i18n/textos';
import { AvisoDePagina, SAIDA_DO_AVISO } from './aviso-de-pagina';
import './globals.css';

export default function FalhaNaoTratada({ reset }: { reset: () => void }): ReactElement {
  return (
    <html lang={ETIQUETA_DO_IDIOMA[IDIOMA_COM_TODAS_AS_TELAS]}>
      <body className="font-sans text-tinta antialiased">
        <AvisoDePagina titulo={t('falha.titulo')}>
          <button type="button" className={SAIDA_DO_AVISO} onClick={reset}>
            {t('falha.tentar-de-novo')}
          </button>
        </AvisoDePagina>
      </body>
    </html>
  );
}
