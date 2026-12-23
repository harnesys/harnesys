import type { ProviderPublic } from '@harnesys/studio-shared';

export type OnboardingWizardStepId = 'provider' | 'models' | 'agents';

export interface OnboardingWizardState {
  provider: boolean;
  models: boolean;
  agents: boolean;
}

export interface OnboardingSignals {
  providers: readonly ProviderPublic[];
  agentCount: number;
}

export const WIZARD_STEP_ORDER: readonly OnboardingWizardStepId[] = [
  'provider',
  'models',
  'agents',
];

export function wizardStateFrom(signals: OnboardingSignals): OnboardingWizardState {
  return {
    provider: signals.providers.length > 0,
    models: signals.providers.some((provider) => provider.models.length > 0),
    agents: signals.agentCount > 0,
  };
}

export function remainingWizardSteps(state: OnboardingWizardState): OnboardingWizardStepId[] {
  return WIZARD_STEP_ORDER.filter((step) => !state[step]);
}

export function nextWizardStep(
  state: OnboardingWizardState,
  after?: OnboardingWizardStepId,
): OnboardingWizardStepId | null {
  const remaining = remainingWizardSteps(state);
  if (!after) {
    return remaining[0] ?? null;
  }
  const afterIndex = WIZARD_STEP_ORDER.indexOf(after);
  return remaining.find((step) => WIZARD_STEP_ORDER.indexOf(step) > afterIndex) ?? null;
}
