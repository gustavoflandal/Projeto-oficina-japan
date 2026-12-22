import { correlacaoAtual, executarComCorrelacao, resolverCorrelacao } from './correlacao';

describe('Correlação', () => {
  it('a correlação recebida de fora nunca é gravada como veio: leva o prefixo ext-', () => {
    expect(resolverCorrelacao('6f1c2a9e')).toBe('ext-6f1c2a9e');
  });

  it('quem escolhe o código não consegue igualar um código gerado pelo servidor', () => {
    const gerada = resolverCorrelacao(undefined);
    // O cliente manda exatamente o código de outra requisição: o que fica gravado é outro.
    const forjada = resolverCorrelacao(gerada);
    expect(forjada).not.toBe(gerada);
    expect(forjada).toBe(`ext-${gerada}`);
    // E código gerado nunca começa pelo prefixo: os dois conjuntos não se tocam.
    expect(gerada.startsWith('ext-')).toBe(false);
  });

  it('nem mandando o próprio prefixo: ele é acrescentado de novo', () => {
    expect(resolverCorrelacao('ext-6f1c2a9e')).toBe('ext-ext-6f1c2a9e');
  });

  it('com o prefixo, a correlação continua cabendo no formato que a tela aceita mostrar', () => {
    expect(resolverCorrelacao('a'.repeat(60))).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(resolverCorrelacao('a'.repeat(61))).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ['ausente', undefined],
    ['curta demais', 'abc'],
    ['com caracteres de injeção', '6f1c2a9e\nX-Admin: 1'],
    ['repetida em lista', ['6f1c2a9e', 'outro123']],
  ])('gera uma nova quando a recebida está %s', (_caso, recebida) => {
    const gerada = resolverCorrelacao(recebida);
    expect(gerada).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('expõe a correlação só dentro do contexto da requisição', () => {
    expect(correlacaoAtual()).toBeUndefined();
    const dentro = executarComCorrelacao('abcdef12', () => correlacaoAtual());
    expect(dentro).toBe('abcdef12');
    expect(correlacaoAtual()).toBeUndefined();
  });
});
