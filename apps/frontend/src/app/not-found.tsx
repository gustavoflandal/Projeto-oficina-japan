import Link from 'next/link';
import type { ReactElement } from 'react';
import { t } from '../i18n/textos';
import { AvisoDePagina, SAIDA_DO_AVISO } from './aviso-de-pagina';

/** Substitui a página padrão do Next, que vem com texto fixo em inglês (RG-008). */
export default function PaginaNaoEncontrada(): ReactElement {
  return (
    <AvisoDePagina titulo={t('nao-encontrada.titulo')}>
      <Link href="/entrar" className={SAIDA_DO_AVISO}>
        {t('nao-encontrada.ir-para-a-entrada')}
      </Link>
    </AvisoDePagina>
  );
}
