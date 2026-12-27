import { Body, Controller, Param, Post, UseGuards } from '@harnesys/brix';
import type { z } from 'zod';
import { SynthesizeSpeechUseCase } from '../../application/model-execution/synthesize-speech.use-case.ts';
import { DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { speechBody } from './model-speech.schema.ts';

@UseGuards(OrgAccessGuard, DeskWriteGuard)
@Controller('orgs/:orgId/model-execution')
export class ModelSpeechController {
  constructor(private readonly synthesizeSpeech: SynthesizeSpeechUseCase) {}

  @Post('speech')
  async synthesize(
    @Param('orgId') orgId: string,
    @Body(speechBody) body: z.infer<typeof speechBody>,
  ): Promise<Response> {
    const result = await this.synthesizeSpeech.execute({
      orgId,
      provider: body.provider,
      model: body.model,
      text: body.text,
      voice: body.voice,
    });
    return new Response(result.audio, {
      headers: { 'content-type': result.mimeType },
    });
  }
}
