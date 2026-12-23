/**
 * Todo texto da interface em português (RG-008). É este arquivo que define as chaves: outro
 * dicionário, se um idioma voltar (ADR-0022), é obrigado pelo tipo a ter exatamente as mesmas.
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

  // Sessão (ADR-0021). O teto chega no meio do trabalho: a tela avisa antes, em texto.
  'sessao.abrindo': 'Abrindo…',
  'sessao.indisponivel': 'Não foi possível abrir agora. Tente de novo em instantes.',
  // `{n}` é o lugar do número (`comNumero`). Um por texto.
  'sessao.terminando.um': 'Sua sessão termina em 1 minuto.',
  'sessao.terminando.varios': 'Sua sessão termina em {n} minutos.',
  'sessao.terminando.o-que-fazer':
    'Grave o que estiver fazendo antes disso. Depois será preciso entrar de novo, e o formulário vem limpo.',
  'sessao.encerrada': 'Sua sessão terminou. Entre de novo para continuar.',
  // A sessão nova começa limpa: quem entra não herda o que o anterior digitou.
  'sessao.encerrada.com-rascunho':
    'Sua sessão terminou. O que estava digitado aparece logo abaixo, para copiar: ao entrar de novo, o formulário vem limpo.',
  'sessao.rascunho.titulo': 'O que estava digitado',

  // Barra lateral do balcão (ADR-0023). Só entra o que tem tela.
  'navegacao.rotulo': 'Navegação principal',
  'navegacao.clientes': 'Clientes',
  'navegacao.sair': 'Sair',
  'navegacao.saindo': 'Saindo…',

  // Lista de clientes (DOC-02 §6).
  'clientes.titulo': 'Clientes',
  'clientes.cadastrar': 'Cadastrar cliente',
  'clientes.busca.rotulo': 'Procurar por nome ou telefone',
  'clientes.busca.procurar': 'Procurar',
  'clientes.busca.ver-todos': 'Ver todos',
  'clientes.arquivados.incluir': 'Mostrar também os arquivados',
  'clientes.carregando': 'Carregando…',
  'clientes.vazia': 'Nenhum cliente cadastrado ainda.',
  'clientes.vazia.busca': 'Nenhum cliente encontrado nessa busca.',
  // RN-02-012: sem isto o balcão conclui que aqueles são todos os clientes da oficina.
  'clientes.cortada':
    'Esta lista não mostra todos os clientes: há mais do que cabe aqui. Para achar os outros, procure pelo nome ou pelo telefone.',
  'clientes.sem-telefone': 'Sem telefone',
  'clientes.veiculos.nenhum': 'Nenhum veículo',
  'clientes.veiculos.um': '1 veículo',
  'clientes.veiculos.varios': '{n} veículos',
  // RG-011: o estado sai em texto, nunca só em cor.
  'clientes.arquivado': 'Arquivado',

  // Ficha, cadastro e edição de cliente (DOC-02 §6).
  'cliente.nome': 'Nome',
  'cliente.telefone': 'Telefone',
  'cliente.observacao': 'Observação',
  'cliente.veiculos': 'Veículos',
  'cliente.sem-valor': 'Não informado',
  'cliente.editar': 'Editar',
  'cliente.arquivar': 'Arquivar',
  'cliente.desarquivar': 'Desarquivar',
  'cliente.voltar': 'Voltar para a lista',
  'cliente.arquivado.aviso':
    'Este cliente está arquivado: não aparece na lista nem na busca do balcão.',
  'cliente.cadastro.titulo': 'Cadastrar cliente',
  'cliente.edicao.titulo': 'Editar cliente',
  'cliente.gravar': 'Gravar',
  'cliente.gravando': 'Gravando…',
  'cliente.cancelar': 'Cancelar',
  // RN-02-011: é aviso, não bloqueio.
  'cliente.parecidos.titulo': 'Já existe cliente parecido com este:',
  'cliente.parecidos.pode-gravar': 'Se não for a mesma pessoa, pode gravar assim mesmo.',
  'cliente.parecidos.cortada': 'Há outros parecidos além destes.',

  // Erros. A API manda código; a tela mostra texto (`clientes/texto-do-codigo.ts`).
  'erro.indisponivel': 'Não foi possível concluir agora. Tente de novo em instantes.',
  'erro.codigo-para-o-suporte': 'Se continuar, informe este código ao suporte:',
  // Não fingir que saiu: se não deu para conferir, a sessão pode continuar aberta.
  'erro.sair':
    'Não foi possível sair agora. A sessão continua aberta neste aparelho: tente sair de novo.',
  'erro.desconhecido': 'O pedido foi recusado. Tente de novo; se continuar, fale com o suporte.',
  'erro.cliente.nome-obrigatorio': 'Informe o nome do cliente.',
  'erro.cliente.nome-so-separador':
    'O nome precisa ter letras ou números. Só traço ou ponto não identifica ninguém.',
  'erro.cliente.telefone-so-separador': 'O telefone precisa ter números.',
  'erro.cliente.nao-encontrado': 'Cliente não encontrado. Volte para a lista e procure de novo.',
  'erro.dado-invalido':
    'Algum campo não foi aceito. Confira o que foi digitado, em especial o tamanho dos textos, e tente de novo.',
  'erro.sem-permissao': 'Seu usuário não tem permissão para isso. Só o dono da oficina pode fazer.',
  'erro.sessao-encerrada': 'Sua sessão terminou. Entre de novo para continuar.',
  'erro.papel-invalido': 'O papel do usuário não é válido. Escolha dono ou mecânico.',
  'erro.origem-recusada':
    'O pedido não veio da página do sistema e foi recusado. Recarregue a página e tente de novo.',
  'erro.senha-curta': 'A senha é curta demais. Escolha uma senha mais longa.',
  'erro.cadastro-recusado': 'Não foi possível cadastrar com esses dados.',
  'erro.nao-encontrado': 'Não encontrado. Volte e tente de novo.',
  'erro.conflito': 'Outra pessoa alterou isto ao mesmo tempo. Abra de novo e repita a alteração.',
  'erro.grande-demais': 'O que foi enviado é grande demais. Reduza os textos e tente de novo.',
  'erro.muitos-pedidos': 'Muitos pedidos em pouco tempo. Espere um instante e tente de novo.',
  'erro.requisicao-recusada':
    'O pedido foi recusado. Recarregue a página e tente de novo; se continuar, fale com o suporte.',
} as const;

export type ChaveDeTexto = keyof typeof dicionarioPt;
export type Dicionario = Readonly<Record<ChaveDeTexto, string>>;
