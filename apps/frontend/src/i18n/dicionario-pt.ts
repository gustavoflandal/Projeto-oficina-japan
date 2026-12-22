/**
 * Todo texto da interface em português (RG-008). É este arquivo que define as chaves: o
 * dicionário japonês, quando existir, será obrigado pelo tipo a ter exatamente as mesmas.
 */
export const dicionarioPt = {
  // [PREMISSA: o produto ainda não tem nome (LACUNA-010); o título da aba descreve o que ele é]
  'aplicacao.titulo': 'Gestão da oficina',

  'entrar.titulo': 'Entrar',
  'entrar.email': 'Email',
  'entrar.senha': 'Senha',
  'entrar.enviar': 'Entrar',
  'entrar.enviando': 'Entrando…',
  'entrar.entrou': 'Você entrou.',
  'entrar.erro.preencher': 'Informe o email e a senha.',
  // Uma só frase para email que não existe e para senha errada: a tela não revela qual foi.
  'entrar.erro.recusada': 'Email ou senha incorretos.',
  'entrar.erro.indisponivel': 'Não foi possível entrar agora. Tente de novo em instantes.',
  // Vem antes do código de correlação, que não identifica oficina nem pessoa (RG-010).
  'entrar.erro.codigo-para-o-suporte': 'Se continuar, informe este código ao suporte:',

  'falha.titulo': 'Algo deu errado.',
  'falha.tentar-de-novo': 'Tentar de novo',
  'nao-encontrada.titulo': 'Página não encontrada.',
  'nao-encontrada.ir-para-a-entrada': 'Ir para a entrada',
} as const;

export type ChaveDeTexto = keyof typeof dicionarioPt;
export type Dicionario = Readonly<Record<ChaveDeTexto, string>>;
