/**
 * O desenho do cadastro e da edição de veículo (DOC-03 §6). Não guarda estado nem fala com a API.
 *
 * RG-002 [INVIOLÁVEL]: ano, quilometragem e data são campos de TEXTO. `type="number"` e
 * `type="date"` entregam vazio quando não entendem o que foi digitado — `82000,5` viraria "sem
 * quilometragem". Quem lê o texto é `veiculos/digitado.ts`. Deixar sem valor o que estava gravado
 * é uma caixa marcada de propósito, e só aparece quando há o que deixar sem.
 *
 * O seletor de cliente só mostra o que recebe, e o que recebe não tem arquivado
 * (`veiculos/estado-de-veiculos.ts`). Não há botão de apagar (RN-03-010 [INVIOLÁVEL]).
 */
import type { FormEvent, ReactElement } from 'react';
import type { Cliente } from '../../clientes/clientes';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import {
  ANO,
  CAMPO_DA_OBSERVACAO,
  CAMPO_DO_CLIENTE,
  LIMITES_DO_VEICULO,
  MODELO,
  PLACA,
  QUILOMETRAGEM,
  VENCIMENTO,
  type DescricaoDeCampo,
} from '../../veiculos/campos-do-formulario';
import type { SeletorDeCliente } from '../../veiculos/estado-de-veiculos';
import type { CampoDeTexto, CampoLimpavel, RascunhoDeVeiculo } from '../../veiculos/rascunho';
import type { CampoDoVeiculo, FichaDoVeiculo } from '../../veiculos/veiculos';
import { AvisoDeFalha } from '../clientes/aviso-de-falha';
import {
  AREA_DE_TEXTO,
  AVISO,
  BOTAO_PRINCIPAL,
  BOTAO_SECUNDARIO,
  CAMPO,
  CAMPO_COM_ERRO,
  CARTAO,
  ERRO_DO_CAMPO,
  ROTULO,
  TITULO,
} from '../clientes/estilos';
import { NomeDoCliente } from './cliente-do-veiculo';

export interface PropriedadesDoFormularioDeVeiculo {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly modo: 'CADASTRO' | 'EDICAO';
  readonly rascunho: RascunhoDeVeiculo;
  /** Na edição, o que está gravado: diz o que há para "deixar sem". */
  readonly original: FichaDoVeiculo | null;
  readonly seletor: SeletorDeCliente;
  readonly falha: FalhaDaTela | null;
  readonly enviando: boolean;
  readonly aoMudar: (campo: CampoDeTexto, valor: string) => void;
  readonly aoMarcarLimpar: (campo: CampoLimpavel, limpar: boolean) => void;
  readonly aoMudarBuscaDeCliente: (texto: string) => void;
  readonly aoProcurarCliente: () => void;
  readonly aoEscolherCliente: (cliente: Cliente) => void;
  readonly aoTrocarCliente: () => void;
  readonly aoEnviar: (evento: FormEvent<HTMLFormElement>) => void;
  readonly aoCancelar: () => void;
}

const CAIXA_DE_LIMPAR = {
  ano: 'veiculo.limpar.ano',
  quilometragem: 'veiculo.limpar.quilometragem',
  vencimentoShaken: 'veiculo.limpar.vencimento',
} as const satisfies Record<CampoLimpavel, ChaveDeTexto>;

export function FormularioDeVeiculo({
  textos,
  modo,
  rascunho,
  original,
  seletor,
  falha,
  enviando,
  aoMudar,
  aoMarcarLimpar,
  aoMudarBuscaDeCliente,
  aoProcurarCliente,
  aoEscolherCliente,
  aoTrocarCliente,
  aoEnviar,
  aoCancelar,
}: PropriedadesDoFormularioDeVeiculo): ReactElement {
  const culpado = falha?.campo;
  const erroDe = (campo: CampoDoVeiculo): ReactElement | null =>
    falha === null || culpado !== campo ? null : (
      <p id={`erro-${campo}`} role="alert" className={ERRO_DO_CAMPO}>
        {textos(falha.chave)}
      </p>
    );

  const campo = ({ nome, rotulo, ajuda, maximo, teclado }: DescricaoDeCampo): ReactElement => {
    const limpando =
      nome === 'ano' || nome === 'quilometragem' || nome === 'vencimentoShaken'
        ? rascunho.limpar[nome]
        : false;
    const limpavel =
      (nome === 'ano' || nome === 'quilometragem' || nome === 'vencimentoShaken') &&
      original !== null &&
      original[nome] !== null
        ? nome
        : null;
    return (
      <div>
        <label htmlFor={nome} className={ROTULO}>
          {textos(rotulo)}
        </label>
        <input
          id={nome}
          name={nome}
          type="text"
          inputMode={teclado}
          maxLength={maximo}
          value={rascunho[nome]}
          disabled={limpando}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={culpado === nome ? true : undefined}
          aria-describedby={culpado === nome ? `erro-${nome}` : undefined}
          className={culpado === nome ? CAMPO_COM_ERRO : CAMPO}
          onChange={(evento) => aoMudar(nome, evento.target.value)}
        />
        {ajuda === undefined ? null : <p className="mt-1 text-sm text-tinta/70">{textos(ajuda)}</p>}
        {limpavel === null ? null : (
          <label className="mt-2 flex min-h-12 w-fit items-center gap-3 text-base text-tinta">
            <input
              type="checkbox"
              name={`limpar-${limpavel}`}
              className="h-6 w-6 accent-petroleo"
              checked={limpando}
              onChange={(evento) => aoMarcarLimpar(limpavel, evento.target.checked)}
            />
            <span>{textos(CAIXA_DE_LIMPAR[limpavel])}</span>
          </label>
        )}
        {erroDe(nome)}
      </div>
    );
  };

  const { cliente } = rascunho;
  return (
    <div className="max-w-3xl">
      <h1 className={TITULO}>
        {textos(modo === 'CADASTRO' ? 'veiculo.cadastro.titulo' : 'veiculo.edicao.titulo')}
      </h1>
      <div className="mt-6 space-y-4">
        {original?.arquivado === true ? (
          <p className={AVISO}>{textos('veiculo.arquivado.aviso')}</p>
        ) : null}
        {falha === null || culpado !== undefined ? null : (
          <AvisoDeFalha textos={textos} falha={falha} />
        )}
        <form className={`${CARTAO} space-y-5`} noValidate onSubmit={aoEnviar}>
          {campo(PLACA)}

          <fieldset>
            <legend className={ROTULO}>{textos('veiculo.cliente')}</legend>
            {cliente !== null ? (
              <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
                <p className="text-lg text-tinta">
                  <NomeDoCliente textos={textos} cliente={cliente} />
                </p>
                <button type="button" className={BOTAO_SECUNDARIO} onClick={aoTrocarCliente}>
                  {textos('veiculo.seletor.trocar')}
                </button>
              </div>
            ) : (
              <div>
                <label htmlFor="busca-de-cliente" className="mt-2 block text-sm text-tinta/70">
                  {textos('veiculo.seletor.rotulo')}
                </label>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <input
                    id="busca-de-cliente"
                    type="search"
                    maxLength={LIMITES_DO_VEICULO.modelo}
                    value={seletor.busca}
                    autoComplete="off"
                    spellCheck={false}
                    className={`${CAMPO} sm:flex-1`}
                    onChange={(evento) => aoMudarBuscaDeCliente(evento.target.value)}
                    onKeyDown={(evento) => {
                      // Enter aqui procura o cliente; não grava o veículo.
                      if (evento.key !== 'Enter') return;
                      evento.preventDefault();
                      aoProcurarCliente();
                    }}
                  />
                  <button type="button" className={BOTAO_SECUNDARIO} onClick={aoProcurarCliente}>
                    {textos('veiculo.seletor.procurar')}
                  </button>
                </div>
                {seletor.procurando ? (
                  <p role="status" className="mt-2 text-base text-tinta/80">
                    {textos('veiculo.seletor.procurando')}
                  </p>
                ) : null}
                {seletor.opcoes !== null && seletor.opcoes.length === 0 ? (
                  <p role="status" className="mt-2 text-base text-tinta/80">
                    {textos('veiculo.seletor.vazio')}
                  </p>
                ) : null}
                {seletor.opcoes !== null && seletor.opcoes.length > 0 ? (
                  <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg border-2 border-tinta/20">
                    {seletor.opcoes.map((opcao) => (
                      <li key={opcao.id} className="border-t border-tinta/15 first:border-t-0">
                        <button
                          type="button"
                          className="min-h-12 w-full break-words px-4 py-2 text-left text-lg text-tinta hover:bg-nevoa focus:outline-none focus:ring-4 focus:ring-ambar"
                          onClick={() => aoEscolherCliente(opcao)}
                        >
                          {[opcao.nome, opcao.telefone]
                            .filter((parte): parte is string => parte !== null)
                            .join(' · ')}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {seletor.opcoes !== null && seletor.cortada ? (
                  <p className="mt-2 text-base text-tinta/80">
                    {textos('veiculo.seletor.cortada')}
                  </p>
                ) : null}
              </div>
            )}
            {erroDe(CAMPO_DO_CLIENTE)}
          </fieldset>

          {campo(MODELO)}
          <div className="space-y-5 md:grid md:grid-cols-3 md:gap-6 md:space-y-0">
            {campo(ANO)}
            {campo(QUILOMETRAGEM)}
            {campo(VENCIMENTO)}
          </div>

          <div>
            <label htmlFor="observacao" className={ROTULO}>
              {textos('veiculo.observacao')}
            </label>
            <textarea
              id="observacao"
              name="observacao"
              rows={4}
              maxLength={LIMITES_DO_VEICULO.observacao}
              value={rascunho.observacao}
              aria-invalid={culpado === 'observacao' ? true : undefined}
              aria-describedby={culpado === 'observacao' ? 'erro-observacao' : undefined}
              className={`${culpado === 'observacao' ? CAMPO_COM_ERRO : CAMPO} ${AREA_DE_TEXTO}`}
              onChange={(evento) => aoMudar('observacao', evento.target.value)}
            />
            {erroDe(CAMPO_DA_OBSERVACAO)}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <button type="submit" className={BOTAO_PRINCIPAL} disabled={enviando}>
              {textos(enviando ? 'veiculo.gravando' : 'veiculo.gravar')}
            </button>
            <button type="button" className={BOTAO_SECUNDARIO} onClick={aoCancelar}>
              {textos('veiculo.cancelar')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
