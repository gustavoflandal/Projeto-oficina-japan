/**
 * O desenho da ficha do veículo (DOC-03 §6). Não guarda estado nem fala com a API.
 *
 * RN-02-014: aqui o nome do cliente arquivado aparece, marcado, para os dois papéis.
 * RN-03-011 [INVIOLÁVEL]: arquivar e desarquivar são só do dono.
 * RN-03-010 [INVIOLÁVEL]: não há botão de apagar.
 * O histórico de ordens de serviço e qualquer valor são do DOC-05, que não existe ainda.
 */
import type { ReactElement, ReactNode } from 'react';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import { chaveDoCodigo } from '../../clientes/texto-do-codigo';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import type { Papel } from '../../sessao/ler-sessao';
import { textoDeQuilometragem, textoDeVencimento } from '../../veiculos/textos-de-veiculo';
import type { AvisoDoVeiculo, FichaDoVeiculo as Ficha } from '../../veiculos/veiculos';
import { AvisoDeFalha } from '../clientes/aviso-de-falha';
import {
  AVISO,
  BOTAO_PRINCIPAL,
  BOTAO_SECUNDARIO,
  CARTAO,
  MARCA,
  TITULO,
} from '../clientes/estilos';
import { NomeDoCliente } from './cliente-do-veiculo';

export interface PropriedadesDaFichaDoVeiculo {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly papel: Papel;
  readonly ficha: Ficha;
  /** O que a gravação avisou. Não bloqueia: já está gravado. */
  readonly avisos: readonly AvisoDoVeiculo[];
  readonly ocupada: boolean;
  readonly falha: FalhaDaTela | null;
  readonly aoEditar: () => void;
  readonly aoArquivar: () => void;
  readonly aoDesarquivar: () => void;
  readonly aoVoltar: () => void;
}

function Linha({
  rotulo,
  children,
}: {
  readonly rotulo: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="border-t border-tinta/15 py-4 first:border-t-0 md:grid md:grid-cols-[14rem_minmax(0,1fr)] md:gap-6">
      <dt className="text-base font-medium text-tinta/70">{rotulo}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-lg text-tinta md:mt-0">
        {children}
      </dd>
    </div>
  );
}

export function FichaDoVeiculo({
  textos,
  papel,
  ficha,
  avisos,
  ocupada,
  falha,
  aoEditar,
  aoArquivar,
  aoDesarquivar,
  aoVoltar,
}: PropriedadesDaFichaDoVeiculo): ReactElement {
  const dono = papel === 'dono';
  const semValor = <span className="text-tinta/60">{textos('veiculo.sem-valor')}</span>;
  return (
    <div className="max-w-3xl">
      <h1 className={`${TITULO} break-words`}>{ficha.placa}</h1>
      <div className="mt-6 space-y-4">
        {ficha.arquivado ? <p className={AVISO}>{textos('veiculo.arquivado.aviso')}</p> : null}
        {avisos.map((aviso) => (
          <p key={aviso} role="status" className={AVISO}>
            {textos(chaveDoCodigo(aviso))}
          </p>
        ))}
        {falha === null ? null : <AvisoDeFalha textos={textos} falha={falha} />}
        <section className={CARTAO}>
          <dl>
            <Linha rotulo={textos('veiculo.modelo')}>{ficha.modelo}</Linha>
            <Linha rotulo={textos('veiculo.cliente')}>
              <NomeDoCliente textos={textos} cliente={ficha.cliente} />
            </Linha>
            <Linha rotulo={textos('veiculo.ano')}>{ficha.ano ?? semValor}</Linha>
            <Linha rotulo={textos('veiculo.quilometragem')}>
              {ficha.quilometragem === null
                ? semValor
                : textoDeQuilometragem(textos, ficha.quilometragem)}
            </Linha>
            <Linha rotulo={textos('veiculo.vencimento')}>
              {textoDeVencimento(textos, ficha.vencimentoShaken)}{' '}
              {ficha.vencido ? <span className={MARCA}>{textos('veiculos.vencido')}</span> : null}
            </Linha>
            <Linha rotulo={textos('veiculo.observacao')}>{ficha.observacao ?? semValor}</Linha>
          </dl>
        </section>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button type="button" className={BOTAO_PRINCIPAL} disabled={ocupada} onClick={aoEditar}>
            {textos('veiculo.editar')}
          </button>
          {dono && !ficha.arquivado ? (
            <button
              type="button"
              className={BOTAO_SECUNDARIO}
              disabled={ocupada}
              onClick={aoArquivar}
            >
              {textos('veiculo.arquivar')}
            </button>
          ) : null}
          {dono && ficha.arquivado ? (
            <button
              type="button"
              className={BOTAO_SECUNDARIO}
              disabled={ocupada}
              onClick={aoDesarquivar}
            >
              {textos('veiculo.desarquivar')}
            </button>
          ) : null}
          <button type="button" className={BOTAO_SECUNDARIO} onClick={aoVoltar}>
            {textos('veiculo.voltar')}
          </button>
        </div>
      </div>
    </div>
  );
}
