/**
 * O desenho do cadastro e da edição de cliente (DOC-02 §6). Não guarda estado nem fala com a API:
 * o que está digitado mora em quem chama, e é por isso que sobrevive à queda da sessão.
 *
 * Campos: nome, leitura, telefone e observação. Não há endereço, situação de crédito nem campo de
 * idioma.
 *
 * Os campos limitam o tamanho. Acima do teto a API responde 400 genérico, sem dizer qual campo;
 * quem digitasse 300 caracteres no nome não descobriria por quê. Os números são os do backend —
 * o teste confere um contra o outro.
 *
 * RN-02-011: o aviso de duplicata é TEXTO e não bloqueia. Só no cadastro: na edição o cliente
 * seria parecido com ele mesmo. O aviso não mostra identificador de ninguém (RG-010).
 *
 * A recusa da API chega como chave de dicionário, nunca como código (RG-008). Quando a API diz o
 * campo, a mensagem vai junto dele e ele é marcado como inválido; senão, vai no alto.
 *
 * RN-02-007 [INVIOLÁVEL]: não há botão de apagar, e não se acrescenta um.
 */
import type { FormEvent, ReactElement } from 'react';
import type { CampoDoCliente, Cliente } from '../../clientes/clientes';
import type { FalhaDaTela, Parecidos, Rascunho } from '../../clientes/estado-do-painel';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import { AvisoDeFalha } from './aviso-de-falha';
import {
  AJUDA,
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
} from './estilos';

/** Em caracteres, os mesmos de `LIMITES` em backend/src/cadastro/cliente.service.ts. */
export const LIMITES_DOS_CAMPOS = {
  nome: 200,
  leitura: 200,
  telefone: 50,
  observacao: 2000,
} as const satisfies Record<CampoDoCliente, number>;

export interface PropriedadesDoFormulario {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly modo: 'CADASTRO' | 'EDICAO';
  readonly rascunho: Rascunho;
  /** O cliente em edição está arquivado (RN-02-014): a tela diz isso em texto. */
  readonly arquivado: boolean;
  readonly parecidos: Parecidos;
  readonly falha: FalhaDaTela | null;
  readonly enviando: boolean;
  readonly aoMudar: (campo: CampoDoCliente, valor: string) => void;
  /** O usuário saiu de um campo: hora de conferir se já existe alguém parecido. */
  readonly aoSairDoCampo: () => void;
  readonly aoEnviar: (evento: FormEvent<HTMLFormElement>) => void;
  readonly aoCancelar: () => void;
}

/** Nome, leitura e telefone de quem já existe, numa linha, sem "null" onde não há valor. */
function linhaDoParecido(cliente: Cliente): string {
  return [cliente.nome, cliente.leitura, cliente.telefone]
    .filter((parte): parte is string => parte !== null)
    .join(' · ');
}

export function FormularioDeCliente({
  textos,
  modo,
  rascunho,
  arquivado,
  parecidos,
  falha,
  enviando,
  aoMudar,
  aoSairDoCampo,
  aoEnviar,
  aoCancelar,
}: PropriedadesDoFormulario): ReactElement {
  const cadastro = modo === 'CADASTRO';
  const culpado = falha?.campo;
  // A mensagem do campo culpado, montada uma vez; cada campo a mostra se o culpado for ele.
  const erroDoCampo =
    falha === null || culpado === undefined ? null : (
      <p id={`erro-${culpado}`} role="alert" className={ERRO_DO_CAMPO}>
        {textos(falha.chave)}
      </p>
    );
  const classeDo = (campo: CampoDoCliente): string => (culpado === campo ? CAMPO_COM_ERRO : CAMPO);
  return (
    <div>
      <h1 className={TITULO}>
        {textos(cadastro ? 'cliente.cadastro.titulo' : 'cliente.edicao.titulo')}
      </h1>
      <div className="mt-6 space-y-4">
        {arquivado ? <p className={AVISO}>{textos('cliente.arquivado.aviso')}</p> : null}
        {falha === null || culpado !== undefined ? null : (
          <AvisoDeFalha textos={textos} falha={falha} />
        )}
        <form className={CARTAO} noValidate onSubmit={aoEnviar}>
          <label htmlFor="nome" className={ROTULO}>
            {textos('cliente.nome')}
          </label>
          <input
            id="nome"
            name="nome"
            type="text"
            maxLength={LIMITES_DOS_CAMPOS.nome}
            value={rascunho.nome}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={culpado === 'nome' ? true : undefined}
            aria-describedby={culpado === 'nome' ? 'erro-nome' : undefined}
            className={classeDo('nome')}
            onChange={(evento) => aoMudar('nome', evento.target.value)}
            onBlur={aoSairDoCampo}
          />
          {culpado === 'nome' ? erroDoCampo : null}

          <label htmlFor="leitura" className={`${ROTULO} mt-5`}>
            {textos('cliente.leitura')}
          </label>
          <input
            id="leitura"
            name="leitura"
            type="text"
            maxLength={LIMITES_DOS_CAMPOS.leitura}
            value={rascunho.leitura}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={culpado === 'leitura' ? true : undefined}
            aria-describedby={culpado === 'leitura' ? 'ajuda-leitura erro-leitura' : 'ajuda-leitura'}
            className={classeDo('leitura')}
            onChange={(evento) => aoMudar('leitura', evento.target.value)}
            onBlur={aoSairDoCampo}
          />
          <p id="ajuda-leitura" className={AJUDA}>
            {textos('cliente.leitura.ajuda')}
          </p>
          {culpado === 'leitura' ? erroDoCampo : null}

          <label htmlFor="telefone" className={`${ROTULO} mt-5`}>
            {textos('cliente.telefone')}
          </label>
          <input
            id="telefone"
            name="telefone"
            type="tel"
            inputMode="tel"
            maxLength={LIMITES_DOS_CAMPOS.telefone}
            value={rascunho.telefone}
            autoComplete="off"
            aria-invalid={culpado === 'telefone' ? true : undefined}
            aria-describedby={culpado === 'telefone' ? 'erro-telefone' : undefined}
            className={classeDo('telefone')}
            onChange={(evento) => aoMudar('telefone', evento.target.value)}
            onBlur={aoSairDoCampo}
          />
          {culpado === 'telefone' ? erroDoCampo : null}

          <label htmlFor="observacao" className={`${ROTULO} mt-5`}>
            {textos('cliente.observacao')}
          </label>
          <textarea
            id="observacao"
            name="observacao"
            rows={4}
            maxLength={LIMITES_DOS_CAMPOS.observacao}
            value={rascunho.observacao}
            aria-invalid={culpado === 'observacao' ? true : undefined}
            aria-describedby={culpado === 'observacao' ? 'erro-observacao' : undefined}
            className={`${classeDo('observacao')} ${AREA_DE_TEXTO}`}
            onChange={(evento) => aoMudar('observacao', evento.target.value)}
          />
          {culpado === 'observacao' ? erroDoCampo : null}

          {cadastro && parecidos.clientes.length > 0 ? (
            <div role="status" className={`${AVISO} mt-5`}>
              <p className="font-semibold">{textos('cliente.parecidos.titulo')}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {parecidos.clientes.map((cliente) => (
                  <li key={cliente.id} className="break-words">
                    {linhaDoParecido(cliente)}
                  </li>
                ))}
              </ul>
              {parecidos.cortada ? (
                <p className="mt-2">{textos('cliente.parecidos.cortada')}</p>
              ) : null}
              <p className="mt-2">{textos('cliente.parecidos.pode-gravar')}</p>
            </div>
          ) : null}

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button type="submit" className={BOTAO_PRINCIPAL} disabled={enviando}>
              {textos(enviando ? 'cliente.gravando' : 'cliente.gravar')}
            </button>
            <button type="button" className={BOTAO_SECUNDARIO} onClick={aoCancelar}>
              {textos('cliente.cancelar')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
