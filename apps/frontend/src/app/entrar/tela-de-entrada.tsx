/**
 * O desenho da tela de entrada. Não guarda estado nem fala com a API: recebe a situação e mostra.
 *
 * A tela é usada no balcão e no celular, com um cliente esperando: dois campos grandes e um
 * botão. Todo texto vem do dicionário (RG-008). A recusa é uma situação só — a tela não tem como
 * saber, nem como mostrar, se o que falhou foi o email ou a senha.
 */
import type { FormEvent, ReactElement, ReactNode } from 'react';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';

export const SITUACOES_DA_TELA = [
  'PARADA',
  'ENVIANDO',
  'FALTA_PREENCHER',
  'RECUSADA',
  'INDISPONIVEL',
  'ENTROU',
] as const;
export type SituacaoDaTela = (typeof SITUACOES_DA_TELA)[number];

const AVISO_DE_FALHA: Partial<Record<SituacaoDaTela, ChaveDeTexto>> = {
  FALTA_PREENCHER: 'entrar.erro.preencher',
  RECUSADA: 'entrar.erro.recusada',
  INDISPONIVEL: 'entrar.erro.indisponivel',
};

export interface PropriedadesDaTelaDeEntrada {
  readonly situacao: SituacaoDaTela;
  /**
   * Código de correlação da tentativa que falhou. Só aparece na indisponibilidade: é o que o dono
   * da oficina informa ao suporte (RG-010). Na recusa não há código, por construção.
   * [PREMISSA: a correlação não é "identificador interno" para a RG-010 — não identifica oficina
   *  nem pessoa, e existe para ser dita ao suporte. O DOC-00 não diz isso com todas as letras]
   */
  readonly correlacao?: string | undefined;
  /**
   * Uma frase acima do formulário, para quem chegou aqui sem ter pedido: a sessão terminou no meio
   * do trabalho (ADR-0021). Texto já traduzido; a tela só mostra.
   */
  readonly aviso?: string | undefined;
  /**
   * O que vai abaixo do formulário, dentro do mesmo cartão: o que estava digitado quando a sessão
   * caiu, para copiar (`clientes/rascunho-guardado.tsx`).
   */
  readonly abaixo?: ReactNode;
  readonly email: string;
  readonly senha: string;
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly aoMudarEmail: (email: string) => void;
  readonly aoMudarSenha: (senha: string) => void;
  readonly aoEnviar: (evento: FormEvent<HTMLFormElement>) => void;
}

const CAMPO =
  'mt-2 block min-h-14 w-full rounded-lg border-2 border-tinta/30 bg-white px-4 text-lg ' +
  'text-tinta focus:border-petroleo focus:outline-none focus:ring-2 focus:ring-petroleo/40';

export function TelaDeEntrada({
  situacao,
  correlacao,
  aviso,
  abaixo,
  email,
  senha,
  textos,
  aoMudarEmail,
  aoMudarSenha,
  aoEnviar,
}: PropriedadesDaTelaDeEntrada): ReactElement {
  const avisoDeFalha = AVISO_DE_FALHA[situacao];
  const enviando = situacao === 'ENVIANDO';
  return (
    <main className="flex min-h-dvh items-center justify-center bg-nevoa px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-3xl font-semibold text-petroleo">{textos('entrar.titulo')}</h1>
        {situacao === 'ENTROU' ? (
          <p role="status" className="mt-6 text-lg text-tinta">
            {textos('entrar.entrou')}
          </p>
        ) : (
          <form className="mt-6" noValidate onSubmit={aoEnviar}>
            {aviso === undefined ? null : (
              <p
                role="status"
                className="mb-5 rounded-lg border-l-4 border-ambar bg-ambar/15 px-4 py-3 text-base text-tinta"
              >
                {aviso}
              </p>
            )}
            <label htmlFor="email" className="block text-base font-medium text-tinta">
              {textos('entrar.email')}
            </label>
            <input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={200}
              className={CAMPO}
              value={email}
              onChange={(evento) => aoMudarEmail(evento.target.value)}
            />
            <label htmlFor="senha" className="mt-5 block text-base font-medium text-tinta">
              {textos('entrar.senha')}
            </label>
            <input
              id="senha"
              name="senha"
              type="password"
              autoComplete="current-password"
              maxLength={200}
              className={CAMPO}
              value={senha}
              onChange={(evento) => aoMudarSenha(evento.target.value)}
            />
            {avisoDeFalha === undefined ? null : (
              <div
                role="alert"
                className="mt-5 rounded-lg border-l-4 border-alerta bg-alerta/10 px-4 py-3 text-base font-medium text-alerta"
              >
                <p>{textos(avisoDeFalha)}</p>
                {situacao !== 'INDISPONIVEL' || correlacao === undefined ? null : (
                  <p className="mt-2 text-sm font-normal text-tinta">
                    {textos('entrar.erro.codigo-para-o-suporte')}{' '}
                    <span className="select-all break-all font-mono">{correlacao}</span>
                  </p>
                )}
              </div>
            )}
            <button
              type="submit"
              disabled={enviando}
              className="mt-6 min-h-14 w-full rounded-lg bg-petroleo px-4 text-lg font-semibold text-white focus:outline-none focus:ring-4 focus:ring-ambar disabled:opacity-70"
            >
              {textos(enviando ? 'entrar.enviando' : 'entrar.enviar')}
            </button>
          </form>
        )}
        {situacao === 'ENTROU' ? null : abaixo}
      </div>
    </main>
  );
}
