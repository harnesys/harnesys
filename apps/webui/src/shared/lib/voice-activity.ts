export interface VoiceActivityOptions {
  minThreshold?: number;
  maxThreshold?: number;
  noiseFactor?: number;
  silenceMs?: number;
  maxSegmentMs?: number;
  calibrationMs?: number;
}

export type VoiceActivitySignal = 'speech-start' | 'segment-end' | null;

export interface VoiceActivityUpdate {
  signal: VoiceActivitySignal;
  speaking: boolean;
  level: number;
}

const LEVEL_CEILING = 0.12;
const ATTACK_FRAMES = 2;
const RELEASE_RATIO = 0.65;
const MIN_THRESHOLD = 0.015;
const MAX_THRESHOLD = 0.09;
const NOISE_FACTOR = 2.2;
const SILENCE_MS = 600;
const MAX_SEGMENT_MS = 12000;
const CALIBRATION_MS = 250;
const CALIBRATION_LOUD_RMS = 0.04;
const NOISE_DECAY = 0.97;

export class VoiceActivityDetector {
  private readonly minThreshold: number;
  private readonly maxThreshold: number;
  private readonly noiseFactor: number;
  private readonly silenceLimit: number;
  private readonly maxSegment: number;
  private readonly calibrationLimit: number;
  private noiseFloor = 0;
  private calibrating = true;
  private calibrationMs = 0;
  private calibrationSum = 0;
  private calibrationFrames = 0;
  private attackFrames = 0;
  private speaking = false;
  private silenceElapsed = 0;
  private speechElapsed = 0;

  constructor(options: VoiceActivityOptions = {}) {
    this.minThreshold = options.minThreshold ?? MIN_THRESHOLD;
    this.maxThreshold = options.maxThreshold ?? MAX_THRESHOLD;
    this.noiseFactor = options.noiseFactor ?? NOISE_FACTOR;
    this.silenceLimit = options.silenceMs ?? SILENCE_MS;
    this.maxSegment = options.maxSegmentMs ?? MAX_SEGMENT_MS;
    this.calibrationLimit = options.calibrationMs ?? CALIBRATION_MS;
  }

  push(rms: number, frameMs: number): VoiceActivityUpdate {
    const level = Math.min(1, Math.max(0, rms / LEVEL_CEILING));
    if (this.calibrating) {
      if (this.calibrationMs + frameMs <= this.calibrationLimit && rms <= CALIBRATION_LOUD_RMS) {
        this.calibrationMs += frameMs;
        this.calibrationSum += rms;
        this.calibrationFrames += 1;
        this.noiseFloor = this.calibrationSum / this.calibrationFrames;
        return { signal: null, speaking: this.speaking, level };
      }
      this.calibrating = false;
    }
    const threshold = this.threshold();
    const loud = rms >= threshold;
    let signal: VoiceActivitySignal = null;
    if (!this.speaking) {
      this.attackFrames = loud ? this.attackFrames + 1 : 0;
      if (this.attackFrames >= ATTACK_FRAMES) {
        this.speaking = true;
        this.speechElapsed = 0;
        this.silenceElapsed = 0;
        this.attackFrames = 0;
        signal = 'speech-start';
      }
    } else {
      this.speechElapsed += frameMs;
      this.silenceElapsed = rms < threshold * RELEASE_RATIO ? this.silenceElapsed + frameMs : 0;
      const silenceReached = this.silenceElapsed >= this.silenceLimit;
      const lengthReached = this.speechElapsed >= this.maxSegment;
      if (silenceReached || lengthReached) {
        signal = 'segment-end';
        this.speaking = !silenceReached;
        this.silenceElapsed = 0;
        this.speechElapsed = 0;
        this.attackFrames = 0;
      }
    }
    if (!this.speaking) {
      this.noiseFloor = this.noiseFloor * NOISE_DECAY + rms * (1 - NOISE_DECAY);
    }
    return { signal, speaking: this.speaking, level };
  }

  reset(): void {
    this.noiseFloor = 0;
    this.calibrating = true;
    this.calibrationMs = 0;
    this.calibrationSum = 0;
    this.calibrationFrames = 0;
    this.attackFrames = 0;
    this.speaking = false;
    this.silenceElapsed = 0;
    this.speechElapsed = 0;
  }

  private threshold(): number {
    const adaptive = this.noiseFloor * this.noiseFactor;
    return Math.max(this.minThreshold, Math.min(this.maxThreshold, adaptive));
  }
}
