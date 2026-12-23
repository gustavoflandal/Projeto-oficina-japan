/**
 * O dono do carro, em texto. ADR-0027: a forma sem nome já vem da API para quem não é dono, e a
 * tela só a diz em palavras — não há máscara aqui. RG-011: "arquivado" é texto com borda.
 */
import type { ReactElement } from 'react';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import type { ClienteDoVeiculo, ClienteOculto } from '../../veiculos/veiculos';
import { MARCA } from '../clientes/estilos';

export function NomeDoCliente({
  textos,
  cliente,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly cliente: ClienteDoVeiculo | ClienteOculto;
}): ReactElement {
  if (cliente.nome === null) {
    return <span className={MARCA}>{textos('veiculos.cliente-arquivado')}</span>;
  }
  return (
    <span className="break-words">
      {cliente.nome}{' '}
      {cliente.arquivado ? <span className={MARCA}>{textos('clientes.arquivado')}</span> : null}
    </span>
  );
}
