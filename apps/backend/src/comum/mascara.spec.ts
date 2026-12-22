import { mascararCredenciais } from './mascara';

describe('Máscara de credenciais para o registro de execução (RG-015)', () => {
  it('tira usuário e senha de endereço de conexão', () => {
    const texto =
      'connect ECONNREFUSED postgres://oficina_app:S3nhaDoBanco@db.interno:5432/oficina';
    const mascarado = mascararCredenciais(texto);
    expect(mascarado).not.toContain('S3nhaDoBanco');
    expect(mascarado).not.toContain('oficina_app:');
    expect(mascarado).toContain('ECONNREFUSED');
    expect(mascarado).toContain('db.interno:5432/oficina');
  });

  it('tira a senha mesmo quando ela tem arroba', () => {
    const mascarado = mascararCredenciais('falhou em postgresql://u:p@ss@host/banco agora');
    expect(mascarado).not.toContain('p@ss');
    expect(mascarado).toContain('host/banco agora');
  });

  it('não come caminho de arquivo com arroba: a pilha continua legível', () => {
    const linha = '    at executar (file:///app/node_modules/.pnpm/@nestjs+core/dist/x.js:302:11)';
    expect(mascararCredenciais(linha)).toBe(linha);
  });

  it('tira resumo argon2', () => {
    const resumo = '$argon2id$v=19$m=65536,t=3,p=4$c2FsZGV0ZXN0ZQ$aGFzaGRldGVzdGVkZXRlc3Rl';
    const mascarado = mascararCredenciais(`linha com (${resumo}) viola a restrição`);
    expect(mascarado).not.toContain('$argon2');
    expect(mascarado).not.toContain('aGFzaGRldGVzdGVkZXRlc3Rl');
    expect(mascarado).toContain('viola a restrição');
  });

  it('tira token JWT', () => {
    const token =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJlbXAiOiJhIiwic3ViIjoiYiJ9.c2lnbmF0dXJlLWRlLXRlc3Rl';
    const mascarado = mascararCredenciais(`Authorization: Bearer ${token}`);
    expect(mascarado).not.toContain('eyJ');
    expect(mascarado).not.toContain('c2lnbmF0dXJlLWRlLXRlc3Rl');
  });

  it('tira o valor de campo com nome de credencial, em chave=valor e em JSON', () => {
    for (const texto of [
      'password=Segredo123 host=db',
      'senha: Segredo123',
      '{"senha":"Segredo123","email":"a@b.jp"}',
      "{ senha: 'Segredo123' }",
      'PGPASSWORD=Segredo123',
      'SEGREDO_DO_TOKEN=Segredo123',
      'token=Segredo123',
    ]) {
      expect(mascararCredenciais(texto), texto).not.toContain('Segredo123');
    }
  });

  it('tira o valor literal de cada segredo conhecido, em claro e codificado para URL', () => {
    const mascarado = mascararCredenciais('o valor p@ss/w0rd e também p%40ss%2Fw0rd vazaram', [
      'p@ss/w0rd',
    ]);
    expect(mascarado).not.toContain('p@ss/w0rd');
    expect(mascarado).not.toContain('p%40ss%2Fw0rd');
    expect(mascarado).toContain('vazaram');
  });

  it('segredo vazio na lista não transforma o texto inteiro em máscara', () => {
    expect(mascararCredenciais('texto comum', [''])).toBe('texto comum');
  });

  it('não mexe em texto sem credencial', () => {
    const texto = 'status=500 codigo=API_ERRO_INTERNO correlacao=abcdef12: division by zero';
    expect(mascararCredenciais(texto)).toBe(texto);
  });

  describe('formatos de borda: a última barreira não pode falhar neles', () => {
    it('valor sem aspas com espaço: mascara até o fim da linha, e só dela', () => {
      const mascarado = mascararCredenciais('senha: minha frase secreta\nlinha seguinte intacta');
      expect(mascarado).not.toContain('minha');
      expect(mascarado).not.toContain('frase secreta');
      expect(mascarado).toContain('linha seguinte intacta');
    });

    it('aspas escapadas dentro do valor em JSON', () => {
      const mascarado = mascararCredenciais('{"senha":"abc\\"Resto9Secreto","email":"a@b.jp"}');
      expect(mascarado).not.toContain('abc');
      expect(mascarado).not.toContain('Resto9Secreto');
    });

    it('valor entre crases, como o inspect escreve texto que tem os dois tipos de aspas', () => {
      const mascarado = mascararCredenciais('{ senha: `Seg\'redo"789`, outro: 1 }');
      expect(mascarado).not.toContain('Seg');
      expect(mascarado).not.toContain('redo');
      expect(mascarado).not.toContain('789');
    });

    it('aspas que não fecham: mascara até o fim da linha', () => {
      expect(mascararCredenciais('{"senha":"Segredo sem fim')).not.toContain('Segredo');
    });

    it('Authorization: Basic', () => {
      const mascarado = mascararCredenciais('Authorization: Basic ZG9ubzpTZWdyZWRvMTIz');
      expect(mascarado).not.toContain('ZG9ubzpTZWdyZWRvMTIz');
      const solto = mascararCredenciais('cabecalho recebido Basic ZG9ubzpTZWdyZWRvMTIz aqui');
      expect(solto).not.toContain('ZG9ubzpTZWdyZWRvMTIz');
    });

    it('JWT de duas partes, sem assinatura', () => {
      const mascarado = mascararCredenciais(
        'veio eyJhbGciOiJIUzI1NiJ9.eyJlbXAiOiJhIiwic3ViIjoiYiJ9 e parou',
      );
      expect(mascarado).not.toContain('eyJ');
      expect(mascarado).toContain('e parou');
    });

    it('endereço com barra crua na senha, mesmo sem ser segredo conhecido do processo', () => {
      const mascarado = mascararCredenciais('falhou em postgres://app:p4ss/w0rd@db:5432/x agora');
      expect(mascarado).not.toContain('p4ss');
      expect(mascarado).not.toContain('w0rd');
      expect(mascarado).toContain('agora');
    });

    it('caminho de arquivo com arroba e dois-pontos continua inteiro', () => {
      for (const linha of [
        '    at f (file:///C:/app/node_modules/@nestjs/core/x.js:302:11)',
        '    at f (file:///app/node_modules/.pnpm/@vitest+runner@4.1.12/dist/x.js:1903:26)',
      ]) {
        expect(mascararCredenciais(linha)).toBe(linha);
      }
    });
  });
});
