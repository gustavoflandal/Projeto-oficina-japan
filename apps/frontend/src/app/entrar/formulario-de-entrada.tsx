'use client';

/**
 * O estado da tela de entrada: o que foi digitado e em que situação a tentativa está.
 *
 * A senha sai da memória da tela assim que a tentativa termina, aceita ou recusada. O token não
 * passa pela tela: fica no cookie `HttpOnly`. O que a tela guarda é só o prazo e o idioma.
 *
 * [DEBITO: depois de entrar, a tela só confirma; falta levar à tela Início, que ainda não existe —
 *  sessão-alvo: a primeira sessão que entregar tela depois da entrada (CAD-1)]
 */
import { useState, type FormEvent, type ReactElement } from 'react';
import { entrar } from '../../entrada/entrar';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import { t, textosEm } from '../../i18n/textos';
import { guardarSessao } from '../../sessao/sessao-em-memoria';
import { TelaDeEntrada, type SituacaoDaTela } from './tela-de-entrada';

export function FormularioDeEntrada(): ReactElement {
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
      guardarSessao(resultado.sessao);
      definirEmail('');
      const doUsuario = textosEm(resultado.sessao.idioma);
      definirTextos(() => doUsuario);
    }
    // O código vale só para a tentativa que falhou agora; o de uma tentativa anterior some.
    definirCorrelacao(resultado.situacao === 'INDISPONIVEL' ? resultado.correlacao : undefined);
    definirSituacao(resultado.situacao);
  }

  return (
    <TelaDeEntrada
      situacao={situacao}
      correlacao={correlacao}
      email={email}
      senha={senha}
      textos={textos}
      aoMudarEmail={definirEmail}
      aoMudarSenha={definirSenha}
      aoEnviar={(evento) => void aoEnviar(evento)}
    />
  );
}
