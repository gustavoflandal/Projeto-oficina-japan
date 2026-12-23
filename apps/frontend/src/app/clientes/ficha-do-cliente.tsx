/**
 * O desenho da ficha do cliente (DOC-02 §6). Não guarda estado nem fala com a API.
 *
 * ADR-0023: no balcão, rótulo à esquerda e valor à direita, com as ações em linha. ADR-0022: sem
 * leitura — a ficha tem telefone, observação e veículos.
 *
 * RN-02-009 [INVIOLÁVEL]: arquivar e desarquivar são só do dono. O mecânico não vê os botões — a
 * API já recusa, e botão que só serve para ser recusado é a tela mentindo.
 * RN-02-014: a ficha arquivada abre para qualquer papel, marcada em texto (RG-011), e o mecânico
 * a edita.
 * RN-02-007 [INVIOLÁVEL]: não há botão de apagar, e não se acrescenta um. A única remoção é
 * arquivar.
 *
 * Não aparece: identificador interno (RG-010), valor, faturamento e qualquer dinheiro (DOC-05).
 * A lista dos veículos e o cadastro de veículo (DOC-02 §6) chegam prontos em `veiculos`, de
 * `app/veiculos/veiculos-do-cliente.tsx`.
 */
import type { ReactElement, ReactNode } from 'react';
import type { FichaDoCliente as Ficha } from '../../clientes/clientes';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import { textoDeVeiculos } from '../../clientes/textos-de-contagem';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import type { Papel } from '../../sessao/ler-sessao';
import { AvisoDeFalha } from './aviso-de-falha';
import { AVISO, BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, CARTAO, TITULO } from './estilos';

export interface PropriedadesDaFicha {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly papel: Papel;
  readonly ficha: Ficha;
  /** Há um pedido que grava em andamento. */
  readonly ocupada: boolean;
  readonly falha: FalhaDaTela | null;
  readonly aoEditar: () => void;
  readonly aoArquivar: () => void;
  readonly aoDesarquivar: () => void;
  readonly aoVoltar: () => void;
  /** Os veículos do cliente. */
  readonly veiculos?: ReactNode;
}

function Linha({
  rotulo,
  valor,
  semValor,
}: {
  readonly rotulo: string;
  readonly valor: string | null;
  readonly semValor: string;
}): ReactElement {
  return (
    <div className="border-t border-tinta/15 py-4 first:border-t-0 md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:gap-6">
      <dt className="text-base font-medium text-tinta/70">{rotulo}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-lg text-tinta md:mt-0">
        {valor ?? <span className="text-tinta/60">{semValor}</span>}
      </dd>
    </div>
  );
}

export function FichaDoCliente({
  textos,
  papel,
  ficha,
  ocupada,
  falha,
  aoEditar,
  aoArquivar,
  aoDesarquivar,
  aoVoltar,
  veiculos,
}: PropriedadesDaFicha): ReactElement {
  // Só o dono. Papel que não seja exatamente dono não vê os botões.
  const podeArquivar = papel === 'dono';
  const semValor = textos('cliente.sem-valor');
  return (
    <div className="max-w-3xl">
      <h1 className={`${TITULO} break-words`}>{ficha.nome}</h1>
      <div className="mt-6 space-y-4">
        {ficha.arquivado ? <p className={AVISO}>{textos('cliente.arquivado.aviso')}</p> : null}
        {falha === null ? null : <AvisoDeFalha textos={textos} falha={falha} />}
        <section className={CARTAO}>
          <dl>
            <Linha rotulo={textos('cliente.telefone')} valor={ficha.telefone} semValor={semValor} />
            <Linha
              rotulo={textos('cliente.observacao')}
              valor={ficha.observacao}
              semValor={semValor}
            />
            <Linha
              rotulo={textos('cliente.veiculos')}
              valor={textoDeVeiculos(textos, ficha.veiculos)}
              semValor={semValor}
            />
          </dl>
        </section>
        {veiculos}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button type="button" className={BOTAO_PRINCIPAL} disabled={ocupada} onClick={aoEditar}>
            {textos('cliente.editar')}
          </button>
          {podeArquivar && !ficha.arquivado ? (
            <button
              type="button"
              className={BOTAO_SECUNDARIO}
              disabled={ocupada}
              onClick={aoArquivar}
            >
              {textos('cliente.arquivar')}
            </button>
          ) : null}
          {podeArquivar && ficha.arquivado ? (
            <button
              type="button"
              className={BOTAO_SECUNDARIO}
              disabled={ocupada}
              onClick={aoDesarquivar}
            >
              {textos('cliente.desarquivar')}
            </button>
          ) : null}
          <button type="button" className={BOTAO_SECUNDARIO} onClick={aoVoltar}>
            {textos('cliente.voltar')}
          </button>
        </div>
      </div>
    </div>
  );
}
