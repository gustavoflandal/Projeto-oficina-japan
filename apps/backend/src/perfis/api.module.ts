/**
 * Perfil de API: as rotas REST. Os módulos de negócio entram aqui a partir da FND-2.
 */
import { Module } from '@nestjs/common';
import { SaudeModule } from '../saude/saude.module';

@Module({ imports: [SaudeModule] })
export class ApiModule {}
