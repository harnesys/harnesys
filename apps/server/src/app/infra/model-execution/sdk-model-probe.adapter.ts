import { Injectable } from '@harnesys/brix';
import { embedMany } from 'ai';
import { buildEmbeddingModel, evaluateDecision, type ModelBinding, type ModelKind } from 'harnesys';
import { ImagePort } from '../../domain/model-execution/image.port.ts';
import {
  type ModelProbeOutcome,
  ModelProbePort,
} from '../../domain/model-execution/model-probe.port.ts';
import { SpeechPort } from '../../domain/model-execution/speech.port.ts';
import { TextGenerationPort } from '../../domain/model-execution/text.port.ts';
import { TranscriptionPort } from '../../domain/model-execution/transcription.port.ts';

const CHAT_PROMPT = 'Reply with the single word OK.';
const EMBED_PROBE_VALUE = 'harnesys model probe';
const IMAGE_PROMPT = 'A single small black dot centered on a white background.';
const SPEECH_TEXT = 'Harnesys model check.';
const WAV_SAMPLE_RATE = 16000;
const WAV_CHANNELS = 1;
const WAV_BITS_PER_SAMPLE = 16;
const WAV_SECONDS = 1;

@Injectable()
export class SdkModelProbeAdapter extends ModelProbePort {
  constructor(
    private readonly text: TextGenerationPort,
    private readonly image: ImagePort,
    private readonly speech: SpeechPort,
    private readonly transcription: TranscriptionPort,
  ) {
    super();
  }

  async probe(binding: ModelBinding, kind: ModelKind): Promise<ModelProbeOutcome> {
    switch (kind) {
      case 'chat':
        return this.probeChat(binding);
      case 'embed':
        return this.probeEmbed(binding);
      case 'decision':
        return this.probeDecision(binding);
      case 'image':
        return this.probeImage(binding);
      case 'speech':
        return this.probeSpeech(binding);
      case 'transcription':
        return this.probeTranscription(binding);
      default:
        throw new Error(`model kind "${kind}" cannot be probed`);
    }
  }

  private async probeChat(binding: ModelBinding): Promise<ModelProbeOutcome> {
    const result = await this.text.generate(binding, {
      prompt: CHAT_PROMPT,
      maxOutputTokens: 64,
    });
    const reply = result.text.trim().slice(0, 80);
    const summary = reply ? `Chat replied: "${reply}"` : 'Chat completed with empty text';
    return { summary, ...(result.usage === undefined ? {} : { usage: result.usage }) };
  }

  private async probeEmbed(binding: ModelBinding): Promise<ModelProbeOutcome> {
    const { embeddings, usage } = await embedMany({
      model: buildEmbeddingModel(binding) as never,
      values: [EMBED_PROBE_VALUE],
    });
    const dims = embeddings[0]?.length ?? 0;
    return {
      summary: `Embeddings OK: ${embeddings.length} vector x ${dims} dims`,
      usage: { inputTokens: usage.tokens },
    };
  }

  private async probeDecision(binding: ModelBinding): Promise<ModelProbeOutcome> {
    const result = await evaluateDecision(binding, {
      state: 'harnesys model health check',
      questions: {
        probe: {
          type: 'boolean',
          instructions: 'Is this state a model health check?',
        },
      },
    });
    const answer = result.answers.probe;
    const summary =
      answer?.type === 'boolean'
        ? `Decision OK: P(true) = ${answer.probability.toFixed(3)}`
        : 'Decision completed without an answer';
    return { summary, usage: result.usage };
  }

  private async probeImage(binding: ModelBinding): Promise<ModelProbeOutcome> {
    const result = await this.image.generate(binding, { prompt: IMAGE_PROMPT });
    const kb = kilobytes((result.base64.length * 3) / 4);
    return {
      summary: `Image OK: ${result.mimeType}, ${kb} KB`,
      ...(result.usage === undefined ? {} : { usage: result.usage }),
    };
  }

  private async probeSpeech(binding: ModelBinding): Promise<ModelProbeOutcome> {
    const result = await this.speech.synthesize(binding, { text: SPEECH_TEXT });
    return {
      summary: `Speech OK: ${result.mimeType}, ${kilobytes(result.audio.byteLength)} KB`,
      ...(result.usage === undefined ? {} : { usage: result.usage }),
    };
  }

  private async probeTranscription(binding: ModelBinding): Promise<ModelProbeOutcome> {
    const result = await this.transcription.transcribe(binding, {
      audioBase64: silentWavBase64(),
      mimeType: 'audio/wav',
    });
    return {
      summary: `Transcription OK: ${result.text.trim().length} chars from ${WAV_SECONDS} s of silence`,
      ...(result.usage === undefined ? {} : { usage: result.usage }),
    };
  }
}

function kilobytes(bytes: number): string {
  return (bytes / 1024).toFixed(1);
}

function silentWavBase64(): string {
  const byteRate = (WAV_SAMPLE_RATE * WAV_CHANNELS * WAV_BITS_PER_SAMPLE) / 8;
  const blockAlign = (WAV_CHANNELS * WAV_BITS_PER_SAMPLE) / 8;
  const dataSize = byteRate * WAV_SECONDS;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(WAV_CHANNELS, 22);
  buffer.writeUInt32LE(WAV_SAMPLE_RATE, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(WAV_BITS_PER_SAMPLE, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  return buffer.toString('base64');
}
