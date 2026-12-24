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
  'navegacao.veiculos': 'Veículos',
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

  // Lista de veículos (DOC-03 §6). A janela de 90, 60 e 30 dias é do DOC-06.
  'veiculos.titulo': 'Veículos',
  'veiculos.cadastrar': 'Cadastrar veículo',
  'veiculos.busca.rotulo': 'Procurar por placa, modelo ou cliente',
  'veiculos.cliente-arquivado.incluir': 'Procurar também pelo nome de cliente arquivado',
  'veiculos.arquivados.incluir': 'Mostrar também os veículos arquivados',
  'veiculos.arquivado': 'Veículo arquivado',
  'veiculos.carregando': 'Carregando…',
  'veiculos.vazia': 'Nenhum veículo cadastrado ainda.',
  'veiculos.vazia.busca': 'Nenhum veículo encontrado nessa busca.',
  'veiculos.cortada':
    'Esta lista não mostra todos os veículos: há mais do que cabe aqui. Para achar os outros, procure pela placa, pelo modelo ou pelo cliente.',
  'veiculos.do-cliente.titulo': 'Veículos deste cliente',
  'veiculos.do-cliente.falha': 'Não foi possível carregar os veículos deste cliente.',
  // RG-011: os estados saem em texto, nunca só em cor.
  'veiculos.vencido': 'Vencido',
  // ADR-0027: o mecânico não recebe o nome na lista.
  'veiculos.cliente-arquivado': 'Cliente arquivado',

  // Ficha, cadastro e edição de veículo (DOC-03 §6).
  'veiculo.placa': 'Placa',
  'veiculo.placa.ajuda': 'Escreva como está na chapa, com o kana. Exemplo: 品川 300 あ 12-34',
  'veiculo.cliente': 'Cliente',
  'veiculo.modelo': 'Modelo',
  'veiculo.ano': 'Ano',
  'veiculo.quilometragem': 'Quilometragem',
  'veiculo.quilometragem.ajuda': 'Só o número inteiro de quilômetros. Exemplo: 82000 ou 82.000',
  // `{n}` é o lugar do número.
  'veiculo.quilometragem.valor': '{n} km',
  'veiculo.vencimento': 'Vencimento do shaken',
  'veiculo.vencimento.ajuda': 'Dia, mês e ano. Exemplo: 31/03/2027',
  'veiculo.observacao': 'Observação',
  'veiculo.limpar.ano': 'Deixar o veículo sem ano',
  'veiculo.limpar.quilometragem': 'Deixar o veículo sem quilometragem',
  'veiculo.limpar.vencimento': 'Deixar o veículo sem data de shaken',
  'veiculo.sem-valor': 'Não informado',
  'veiculo.editar': 'Editar',
  'veiculo.arquivar': 'Arquivar',
  'veiculo.desarquivar': 'Desarquivar',
  'veiculo.voltar': 'Voltar',
  'veiculo.arquivado.aviso':
    'Este veículo está arquivado: não aparece na lista nem na busca do balcão.',
  'veiculo.cadastro.titulo': 'Cadastrar veículo',
  'veiculo.edicao.titulo': 'Editar veículo',
  'veiculo.gravar': 'Gravar',
  'veiculo.gravando': 'Gravando…',
  'veiculo.cancelar': 'Cancelar',
  'veiculo.seletor.rotulo': 'Procurar o cliente por nome ou telefone',
  'veiculo.seletor.procurar': 'Procurar cliente',
  'veiculo.seletor.procurando': 'Procurando…',
  'veiculo.seletor.vazio': 'Nenhum cliente encontrado.',
  'veiculo.seletor.cortada': 'Há mais clientes do que cabe aqui. Procure pelo nome ou telefone.',
  'veiculo.seletor.trocar': 'Trocar de cliente',

  'aviso.veiculo.placa-nao-parece-japonesa':
    'Gravado. Esta placa não parece uma placa japonesa: confira se foi digitada certa.',
  'aviso.veiculo.quilometragem-menor':
    'Gravado. A quilometragem ficou menor que a anterior: confira se foi digitada certa.',
  // ADR-0035: renomear marca ou modelo avisa, e não impede. O texto diz que gravou.
  'aviso.catalogo.nome-antigo-na-base':
    'Gravado. O nome antigo faz parte da lista de marcas e modelos que vem com o sistema, e por isso volta a ser sugerido no balcão: quem o escolher cria outro cadastro, separado deste. Se for uma marca, os modelos que vêm com o sistema deixam de ser sugeridos dentro dela.',
  'aviso.catalogo.nome-novo-na-base':
    'Gravado. Este nome faz parte da lista de marcas que vem com o sistema: os modelos dela passam a ser sugeridos dentro desta marca. O nome fica escrito como você digitou.',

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
  'erro.veiculo.placa-obrigatoria': 'Informe a placa.',
  'erro.veiculo.placa-so-separador':
    'A placa precisa ter letras ou números. Só traço ou ponto não identifica um carro.',
  'erro.veiculo.placa-repetida': 'Já existe um veículo com esta placa nesta oficina.',
  'erro.veiculo.placa-de-arquivado':
    'Já existe um veículo arquivado com esta placa nesta oficina. Não cadastre de novo: o dono pode mostrar os arquivados na lista de veículos e desarquivar.',
  'erro.veiculo.modelo-obrigatorio': 'Informe o modelo.',
  'erro.veiculo.cliente-obrigatorio': 'Escolha o cliente do veículo.',
  'erro.veiculo.cliente-nao-encontrado': 'Cliente não encontrado. Escolha outro.',
  'erro.veiculo.cliente-arquivado':
    'Este cliente está arquivado e não recebe veículo. Escolha outro.',
  'erro.veiculo.ano-invalido': 'O ano não foi aceito. Escreva só o número, como 2018.',
  'erro.veiculo.ano-esvaziado':
    'O ano está vazio. Escreva o ano, ou marque a opção de deixar o veículo sem ano.',
  'erro.veiculo.quilometragem-invalida':
    'A quilometragem não foi aceita. Escreva um número inteiro, sem vírgula, como 82000.',
  'erro.veiculo.quilometragem-esvaziada':
    'A quilometragem está vazia. Escreva o número, ou marque a opção de deixar o veículo sem quilometragem.',
  'erro.veiculo.vencimento-invalido': 'A data não foi aceita. Escreva como 31/03/2027.',
  'erro.veiculo.vencimento-esvaziado':
    'A data do shaken está vazia. Escreva a data, ou marque a opção de deixar o veículo sem ela.',
  'erro.veiculo.nao-encontrado': 'Veículo não encontrado. Volte para a lista e procure de novo.',
  // Marcas, modelos e motorizações (DOC-10).
  'erro.catalogo.marca-obrigatoria': 'Informe a marca.',
  'erro.catalogo.modelo-obrigatorio': 'Informe o modelo.',
  'erro.catalogo.nome-obrigatorio': 'Informe o nome.',
  'erro.catalogo.nome-so-separador':
    'O nome precisa ter letras ou números. Só traço ou ponto não identifica nada.',
  'erro.catalogo.nao-encontrado':
    'Não encontrado. Volte para a lista de marcas e modelos e procure de novo.',
  'erro.catalogo.nome-repetido':
    'Esse nome já existe aqui. Letras maiúsculas, espaços e traços não fazem um nome diferente.',
  'erro.catalogo.nome-de-arquivado':
    'Esse nome já existe aqui, em um cadastro que está arquivado — por isso ele não aparece na lista. Mostre os arquivados para achá-lo e desarquivar.',
  'erro.catalogo.linha-arquivada':
    'O que está arquivado não muda de nome. Desarquive, corrija o nome e arquive de novo.',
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
