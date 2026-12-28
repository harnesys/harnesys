import { createOpenAI } from '@ai-sdk/openai';
import { Injectable } from '@harnesys/brix';
import { transcribe } from 'ai';
import type { ModelBinding } from 'harnesys';
import {
  composeTimeoutSignal,
  driverMechanism,
  getExternalTimeouts,
  resolveApiBaseUrl,
} from 'harnesys';
import { UnsupportedCapabilityException } from '../../domain/model-execution/model-execution.error.ts';
import type {
  TranscriptionInput,
  TranscriptionResult,
} from '../../domain/model-execution/transcription.port.ts';
import { TranscriptionPort } from '../../domain/model-execution/transcription.port.ts';

@Injectable()
export class SdkTranscriptionAdapter extends TranscriptionPort {
  async transcribe(binding: ModelBinding, input: TranscriptionInput): Promise<TranscriptionResult> {
    const mechanism = driverMechanism(binding.driver, 'transcription');
    const baseURL = resolveApiBaseUrl(binding.driver, binding.apiUrl);
    if (mechanism === 'none' || (mechanism !== 'sdk' && !baseURL)) {
      throw new UnsupportedCapabilityException('transcription', binding.driver);
    }
    const openai = createOpenAI({
      apiKey: binding.apiKey,
      baseURL,
      headers: binding.headers,
    });
    const options: { language?: string; prompt?: string } = {};
    if (input.language) {
      options.language = input.language.split('-')[0];
    }
    if (input.prompt) {
      options.prompt = input.prompt;
    }
    const abortSignal = composeTimeoutSignal(
      input.signal,
      input.timeoutMs ?? getExternalTimeouts().mediaMs,
    );
    const result = await transcribe({
      model: openai.transcription(binding.model.name),
      audio: input.audioBase64,
      abortSignal,
      ...(Object.keys(options).length > 0 ? { providerOptions: { openai: options } } : {}),
    });
    return {
      text: result.text,
      durationInSeconds: result.durationInSeconds,
      usage: {
        requests: 1,
        ...(result.durationInSeconds === undefined
          ? {}
          : { durationSeconds: result.durationInSeconds }),
      },
    };
  }
}
