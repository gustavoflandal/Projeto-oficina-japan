import { BadRequestException, Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { AutenticacaoService, SessaoAberta } from './autenticacao.service';
import { Publica } from './declaracoes';

/**
 * Os limites dependem só do que veio, nunca do que existe no banco. O teto da senha impede que
 * um corpo enorme vire trabalho de argon2.
 */
const entrada = z.strictObject({
  // Sem caractere de controle: o byte nulo faria o PostgreSQL recusar o parâmetro e a rota
  // pública responderia 500.
  email: z
    .string()
    .min(3)
    .max(200)
    .regex(/^[^\u0000-\u001f\u007f]+$/),
  senha: z.string().min(1).max(200),
});

@Controller('autenticacao')
export class AutenticacaoController {
  constructor(@Inject(AutenticacaoService) private readonly autenticacao: AutenticacaoService) {}

  @Post('entrar')
  @HttpCode(200)
  @Publica('Entrada no sistema com email e senha: é aqui que o token nasce')
  entrar(@Body() corpo: unknown): Promise<SessaoAberta> {
    const lido = entrada.safeParse(corpo);
    // Sem detalhe do zod na exceção: ele repete o valor recebido, e o valor pode ser a senha.
    if (!lido.success) throw new BadRequestException();
    return this.autenticacao.entrar(lido.data);
  }
}
