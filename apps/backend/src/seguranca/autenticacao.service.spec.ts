import type { LeituraDeAutenticacao } from '../banco/leitura-de-autenticacao';
import { ErroDeNegocio } from '../comum/erro';
import type { Configuracao } from '../config/configuracao';
import { AutenticacaoService } from './autenticacao.service';

const config: Configuracao = {
  bancoUrl: 'postgres://app@db:5432/x',
  porta: 3100,
  segredoDoToken: 's'.repeat(32),
  ambiente: 'local',
  origemPublica: 'http://localhost:3101',
  cookieSeguro: false,
  tetoDaSessaoSegundos: 43200,
};
/** Dublê da leitura: este teste é do serviço, sem banco. Email nenhum existe. */
const semUsuario = { porEmail: async () => null } as unknown as LeituraDeAutenticacao;

describe('Resumo de fachada do login', () => {
  it('sem o resumo de fachada o login falha fechado, em vez de recusar rápido', async () => {
    // onModuleInit não rodou. Recusar com 401 aqui pularia o argon2 e o tempo de resposta
    // voltaria a dizer quais emails existem, sem ninguém perceber.
    const servico = new AutenticacaoService(semUsuario, config);
    const falha = await servico
      .entrar({ email: 'ninguem@oficina.jp', senha: 'qualquer-senha' })
      .catch((erro: unknown) => erro);
    expect(falha).toBeInstanceOf(Error);
    expect(falha).not.toBeInstanceOf(ErroDeNegocio);
  });

  it('com o resumo de fachada pronto, email inexistente é recusado como credencial inválida', async () => {
    const servico = new AutenticacaoService(semUsuario, config);
    await servico.onModuleInit();
    const falha = await servico
      .entrar({ email: 'ninguem@oficina.jp', senha: 'qualquer-senha' })
      .catch((erro: unknown) => erro);
    expect(falha).toBeInstanceOf(ErroDeNegocio);
    expect((falha as ErroDeNegocio).codigo).toBe('SEG_CREDENCIAIS_INVALIDAS');
  });
});
