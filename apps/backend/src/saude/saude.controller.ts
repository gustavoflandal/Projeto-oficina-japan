/**
 * Rotas de saúde, públicas: não exigem token.
 *
 * A resposta leva só códigos. O motivo de uma falha pode citar papel, host ou banco, então vai
 * para o registro de execução e nunca para quem consulta (RG-010).
 */
import { Controller, Get, HttpStatus, Inject, Logger, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Publica } from '../seguranca/declaracoes';
import { SaudeService, type SituacaoComponente } from './saude.service';

@Controller('health')
export class SaudeController {
  private readonly registro = new Logger('Saude');

  constructor(@Inject(SaudeService) private readonly saude: SaudeService) {}

  /** O processo está de pé. Não consulta dependências. */
  @Get('live')
  @Publica('Sonda de vida do contêiner: não lê dado nenhum')
  vivo() {
    return { situacao: 'VIVO' };
  }

  /** O processo consegue atender: 200 se tudo responde, 503 se algum componente falha. */
  @Get('ready')
  @Publica('Sonda de prontidão do contêiner: devolve só códigos de situação')
  async pronto(@Res({ passthrough: true }) resposta: Response) {
    const relatorio = await this.saude.prontidao();
    resposta.status(
      relatorio.situacao === 'PRONTO' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE,
    );
    const componentes: Record<string, { situacao: SituacaoComponente; tempoMs: number }> = {};
    for (const [nome, { situacao, tempoMs, motivo }] of Object.entries(relatorio.componentes)) {
      if (motivo !== undefined) this.registro.warn(`${nome} indisponível: ${motivo}`);
      componentes[nome] = { situacao, tempoMs };
    }
    return { situacao: relatorio.situacao, componentes };
  }
}
