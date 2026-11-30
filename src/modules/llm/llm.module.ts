import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LlmCall } from './entities/llm-call.entity';
import { LlmProvider } from './llm-provider';
import { LlmService } from './llm.service';
import { GeminiProvider } from './providers/gemini.provider';

@Module({
  imports: [TypeOrmModule.forFeature([LlmCall])],
  providers: [
    // To switch providers, change useClass. Nothing else in the app knows about Gemini.
    { provide: LlmProvider, useClass: GeminiProvider },
    LlmService,
  ],
  exports: [LlmService],
})
export class LlmModule {}
