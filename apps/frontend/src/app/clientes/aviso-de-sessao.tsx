/**
 * O aviso de que a sessão vai terminar (ADR-0021: teto de 12 horas contado da entrada). Aparece
 * ANTES, com os minutos em texto, e oferece entrar de novo já — o que estiver digitado continua na
 * tela, antes e depois (`clientes/estado-do-painel.ts`).
 */
import type { ReactElement } from 'react';
import { textoDeSessaoTerminando } from '../../clientes/textos-de-contagem';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import { AVISO, BOTAO_SECUNDARIO } from './estilos';

export function AvisoDeSessao({
  textos,
  minutos,
  aoEntrarDeNovo,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  /** Inteiro, de 1 para cima. */
  readonly minutos: number;
  readonly aoEntrarDeNovo: () => void;
}): ReactElement {
  return (
    <div role="status" className={AVISO}>
      <p className="text-lg font-semibold">{textoDeSessaoTerminando(textos, minutos)}</p>
      <p className="mt-1">{textos('sessao.terminando.o-que-fazer')}</p>
      <div className="mt-3">
        <button type="button" className={BOTAO_SECUNDARIO} onClick={aoEntrarDeNovo}>
          {textos('sessao.entrar-de-novo')}
        </button>
      </div>
    </div>
  );
}
