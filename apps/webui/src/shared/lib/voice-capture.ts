import { encodeWavBase64 } from './audio-encode.ts';
import { VoiceActivityDetector } from './voice-activity.ts';

export interface VoiceCaptureRecording {
  audioBase64: string;
  mimeType: string;
}

export interface VoiceCaptureCallbacks {
  onLevel(level: number): void;
  onSegment(recording: VoiceCaptureRecording): void;
}

export interface VoiceCapture {
  stop(): Promise<void>;
  cancel(): Promise<void>;
}

const FRAME_SAMPLES = 2048;
const PRE_ROLL_MS = 300;
const MIN_SEGMENT_MS = 250;

export async function startVoiceCapture(callbacks: VoiceCaptureCallbacks): Promise<VoiceCapture> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone is not available');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  let context: AudioContext;
  try {
    context = new AudioContext();
    if (context.state === 'suspended') {
      await context.resume();
    }
  } catch {
    releaseStream(stream);
    throw new Error('Audio context unavailable');
  }
  const sampleRate = context.sampleRate;
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(FRAME_SAMPLES, 1, 1);
  const sink = context.createGain();
  sink.gain.value = 0;
  source.connect(processor);
  processor.connect(sink);
  sink.connect(context.destination);
  const detector = new VoiceActivityDetector();
  const maxPreRollSamples = Math.floor((sampleRate * PRE_ROLL_MS) / 1000);
  let preRoll: Float32Array[] = [];
  let preRollSamples = 0;
  let active: Float32Array[] = [];
  let capturing = false;
  let cleaned = false;
  const handleAudio = (event: AudioProcessingEvent) => {
    const frame = new Float32Array(event.inputBuffer.length);
    frame.set(event.inputBuffer.getChannelData(0));
    const rms = rootMeanSquare(frame);
    const update = detector.push(rms, (frame.length / sampleRate) * 1000);
    callbacks.onLevel(update.level);
    if (update.signal === 'speech-start' && !capturing) {
      capturing = true;
      active = preRoll;
      preRoll = [];
      preRollSamples = 0;
    }
    if (capturing) {
      active.push(frame);
    } else {
      preRoll.push(frame);
      preRollSamples += frame.length;
      while (preRollSamples > maxPreRollSamples && preRoll.length > 0) {
        const dropped = preRoll.shift();
        if (dropped) {
          preRollSamples -= dropped.length;
        }
      }
    }
    if (update.signal === 'segment-end') {
      emit(active);
      active = [];
      if (!update.speaking) {
        capturing = false;
      }
    }
  };
  processor.addEventListener('audioprocess', handleAudio);
  return { stop, cancel };

  function emit(frames: Float32Array[]): void {
    if (frames.length === 0) {
      return;
    }
    let total = 0;
    for (const frame of frames) {
      total += frame.length;
    }
    if ((total / sampleRate) * 1000 < MIN_SEGMENT_MS) {
      return;
    }
    const samples = new Float32Array(total);
    let offset = 0;
    for (const frame of frames) {
      samples.set(frame, offset);
      offset += frame.length;
    }
    callbacks.onSegment({
      audioBase64: encodeWavBase64(samples, sampleRate),
      mimeType: 'audio/wav',
    });
  }

  async function cleanup(): Promise<void> {
    if (cleaned) {
      return;
    }
    cleaned = true;
    processor.removeEventListener('audioprocess', handleAudio);
    source.disconnect();
    processor.disconnect();
    sink.disconnect();
    releaseStream(stream);
    callbacks.onLevel(0);
    await context.close();
  }

  async function stop(): Promise<void> {
    const pending = capturing ? active : [];
    active = [];
    capturing = false;
    await cleanup();
    emit(pending);
  }

  async function cancel(): Promise<void> {
    active = [];
    capturing = false;
    await cleanup();
  }
}

function rootMeanSquare(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}

function releaseStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}
