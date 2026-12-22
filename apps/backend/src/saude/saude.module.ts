import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { POOL_BANCO } from '../infra/infra.module';
import { SaudeController } from './saude.controller';
import { SaudeService } from './saude.service';
import { VerificadorBanco } from './verificadores';

/** Menor que o tempo limite do healthcheck do contêiner (5 s), para o 503 chegar a sair. */
const TEMPO_LIMITE_DA_SONDAGEM_MS = 3_000;

@Module({
  controllers: [SaudeController],
  providers: [
    {
      provide: SaudeService,
      inject: [POOL_BANCO],
      useFactory: (pool: Pool) =>
        new SaudeService([new VerificadorBanco(pool)], TEMPO_LIMITE_DA_SONDAGEM_MS),
    },
  ],
})
export class SaudeModule {}
