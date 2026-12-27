import { Body, Controller, Param, Post, UseGuards } from '@harnesys/brix';
import type { z } from 'zod';
import { TranscribeAudioUseCase } from '../../application/model-execution/transcribe-audio.use-case.ts';
import { DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { transcriptionBody } from './model-transcription.schema.ts';

@UseGuards(OrgAccessGuard, DeskWriteGuard)
@Controller('orgs/:orgId/model-execution')
export class ModelTranscriptionController {
  constructor(private readonly transcribeAudio: TranscribeAudioUseCase) {}

  @Post('transcription')
  async transcribe(
    @Param('orgId') orgId: string,
    @Body(transcriptionBody) body: z.infer<typeof transcriptionBody>,
  ): Promise<{ text: string; durationInSeconds?: number }> {
    const result = await this.transcribeAudio.execute({
      orgId,
      provider: body.provider,
      model: body.model,
      audioBase64: body.audioBase64,
      mimeType: body.mimeType,
      language: body.language,
      prompt: body.prompt,
    });
    return { text: result.text, durationInSeconds: result.durationInSeconds };
  }
}
