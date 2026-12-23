/**
 * Os veículos de um cliente, dentro da ficha dele (DOC-02 §6): abrir um e cadastrar outro.
 *
 * RN-02-008: cliente arquivado não recebe veículo, então o botão de cadastrar não aparece.
 */
import type { ReactElement } from 'react';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import type { ListaCarregada } from '../../veiculos/estado-de-veiculos';
import type { VeiculoDaLista } from '../../veiculos/veiculos';
import { AVISO, BOTAO_SECUNDARIO } from '../clientes/estilos';
import { LinhasDeVeiculo } from './lista-de-veiculos';

export function VeiculosDoCliente({
  textos,
  clienteArquivado,
  carregado,
  aoAbrir,
  aoCadastrar,
  aoTentarDeNovo,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly clienteArquivado: boolean;
  /** Nulo: ainda não chegou. `lista` nula: o pedido falhou. */
  readonly carregado: { readonly lista: ListaCarregada | null } | null;
  readonly aoAbrir: (veiculo: VeiculoDaLista) => void;
  readonly aoCadastrar: () => void;
  readonly aoTentarDeNovo: () => void;
}): ReactElement {
  const lista = carregado?.lista ?? null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold text-petroleo">
        {textos('veiculos.do-cliente.titulo')}
      </h2>
      {carregado === null ? (
        <p className="text-base text-tinta/80">{textos('veiculos.carregando')}</p>
      ) : null}
      {carregado !== null && lista === null ? (
        <div className="space-y-3">
          <p role="alert" className={AVISO}>
            {textos('veiculos.do-cliente.falha')}
          </p>
          <button type="button" className={BOTAO_SECUNDARIO} onClick={aoTentarDeNovo}>
            {textos('falha.tentar-de-novo')}
          </button>
        </div>
      ) : null}
      {lista !== null && lista.veiculos.length > 0 ? (
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          <LinhasDeVeiculo
            textos={textos}
            veiculos={lista.veiculos}
            comCliente={false}
            aoAbrir={aoAbrir}
          />
        </div>
      ) : null}
      {lista !== null && lista.cortada ? (
        <p className={AVISO}>{textos('veiculos.cortada')}</p>
      ) : null}
      {clienteArquivado ? null : (
        <button type="button" className={BOTAO_SECUNDARIO} onClick={aoCadastrar}>
          {textos('veiculos.cadastrar')}
        </button>
      )}
    </section>
  );
}
