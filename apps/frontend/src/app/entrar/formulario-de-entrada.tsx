'use client';

/**
 * O estado da tela de entrada: o que foi digitado e em que situação a tentativa está.
 *
 * A senha sai da memória da tela assim que a tentativa termina, aceita ou recusada. O token não
 * passa pela tela: fica no cookie `HttpOnly`. A tela não guarda a sessão: entrega o prazo e o idioma
 * a quem a usa (`aoEntrar`), e quem precisa da sessão depois a lê de novo (`sessao/ler-sessao.ts`).
 *
 * O que acontece depois de entrar é de quem usa este formulário (`aoEntrar`): a página de entrada
 * leva à lista de clientes (DOC-02 §6); a tela de clientes, quando a sessão cai no meio do
 * trabalho, mostra junto da entrada o que estava digitado e abre a sessão nova do zero.
 */
import { useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { entrar, type Sessao } from '../../entrada/entrar';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import { t, textosEm } from '../../i18n/textos';
import { TelaDeEntrada, type SituacaoDaTela } from './tela-de-entrada';

export interface PropriedadesDoFormularioDeEntrada {
  /** Chamado uma vez, quando a entrada é aceita e a sessão já está no navegador. */
  readonly aoEntrar: (sessao: Sessao) => void;
  /** Frase acima do formulário, já traduzida. Ver `TelaDeEntrada`. */
  readonly aviso?: string | undefined;
  /** O que vai abaixo do formulário. Ver `TelaDeEntrada`. */
  readonly abaixo?: ReactNode;
}

export function FormularioDeEntrada({
  aoEntrar,
  aviso,
  abaixo,
}: PropriedadesDoFormularioDeEntrada): ReactElement {
  const [situacao, definirSituacao] = useState<SituacaoDaTela>('PARADA');
  const [email, definirEmail] = useState('');
  const [senha, definirSenha] = useState('');
  const [correlacao, definirCorrelacao] = useState<string | undefined>(undefined);
  // Antes da entrada não há usuário, logo não há idioma de usuário. Depois, vale o dele.
  const [textos, definirTextos] = useState<(chave: ChaveDeTexto) => string>(() => t);

  async function aoEnviar(evento: FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    if (situacao === 'ENVIANDO') return;
    definirSituacao('ENVIANDO');
    const resultado = await entrar(
      { email, senha },
      { buscar: (endereco, opcoes) => fetch(endereco, opcoes), agora: () => Date.now() },
    );
    if (resultado.situacao !== 'FALTA_PREENCHER') definirSenha('');
    if (resultado.situacao === 'ENTROU') {
      definirEmail('');
      const doUsuario = textosEm(resultado.sessao.idioma);
      definirTextos(() => doUsuario);
    }
    // O código vale só para a tentativa que falhou agora; o de uma tentativa anterior some.
    definirCorrelacao(resultado.situacao === 'INDISPONIVEL' ? resultado.correlacao : undefined);
    definirSituacao(resultado.situacao);
    if (resultado.situacao === 'ENTROU') aoEntrar(resultado.sessao);
  }

  return (
    <TelaDeEntrada
      situacao={situacao}
      correlacao={correlacao}
      aviso={aviso}
      abaixo={abaixo}
      email={email}
      senha={senha}
      textos={textos}
      aoMudarEmail={definirEmail}
      aoMudarSenha={definirSenha}
      aoEnviar={(evento) => void aoEnviar(evento)}
    />
  );
}
