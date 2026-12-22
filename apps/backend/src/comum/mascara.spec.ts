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
});
