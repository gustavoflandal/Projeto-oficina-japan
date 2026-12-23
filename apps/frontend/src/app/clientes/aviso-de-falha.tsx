/**
 * Uma falha, em texto (RG-008, RG-011): a frase do dicionário e, quando há, o código que o dono
 * informa ao suporte. O código de erro da API nunca chega aqui — só a chave do texto dele.
 */
import type { ReactElement } from 'react';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import { ALERTA } from './estilos';

export function AvisoDeFalha({
  textos,
  falha,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly falha: FalhaDaTela;
}): ReactElement {
  return (
    <div role="alert" className={ALERTA}>
      <p>{textos(falha.chave)}</p>
      {falha.correlacao === undefined ? null : (
        <p className="mt-2 text-sm font-normal text-tinta">
          {textos('erro.codigo-para-o-suporte')}{' '}
          <span className="select-all break-all font-mono">{falha.correlacao}</span>
        </p>
      )}
    </div>
  );
}
