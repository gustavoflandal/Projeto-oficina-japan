/**
 * Perfil de API: as rotas REST. Os módulos de negócio entram aqui a partir da FND-2.
 */
import { Module } from '@nestjs/common';
import { SaudeModule } from '../saude/saude.module';
import { SegurancaModule } from '../seguranca/seguranca.module';

@Module({ imports: [SegurancaModule, SaudeModule] })
export class ApiModule {}
