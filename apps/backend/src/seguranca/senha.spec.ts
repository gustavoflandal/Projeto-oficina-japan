import { gerarResumoDaSenha, senhaConfere } from './senha';

describe('Resumo de senha (argon2id)', () => {
  it('gera resumo argon2id que não contém a senha e confere com ela', async () => {
    const senha = 'chave-inglesa-de-19mm';
    const resumo = await gerarResumoDaSenha(senha);
    expect(resumo.startsWith('$argon2id$')).toBe(true);
    expect(resumo).not.toContain(senha);
    expect(await senhaConfere(resumo, senha)).toBe(true);
  });

  it('a mesma senha gera resumos diferentes: o sal é sorteado', async () => {
    const senha = 'chave-inglesa-de-19mm';
    expect(await gerarResumoDaSenha(senha)).not.toBe(await gerarResumoDaSenha(senha));
  });

  it('recusa senha errada', async () => {
    const resumo = await gerarResumoDaSenha('chave-inglesa-de-19mm');
    expect(await senhaConfere(resumo, 'chave-inglesa-de-17mm')).toBe(false);
    expect(await senhaConfere(resumo, '')).toBe(false);
  });

  it('resumo malformado é recusa, não exceção', async () => {
    expect(await senhaConfere('isto-nao-e-um-resumo', 'qualquer')).toBe(false);
    expect(await senhaConfere('', 'qualquer')).toBe(false);
  });
});
