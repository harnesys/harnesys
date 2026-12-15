import { hasTriggerScripts, type TriggerScripts, TriggerScriptsSchema } from '@harnesys/contracts';

export function validateTriggerScripts(scripts: TriggerScripts, scriptOnly = false): string | null {
  if (scriptOnly) {
    if (scripts.agent !== 'never') {
      return 'Script targets run without an agent.';
    }
    if (scripts.pre === undefined) {
      return 'A main script is required.';
    }
  }
  if (!scriptOnly && !hasTriggerScripts(scripts) && scripts.agent === 'always') {
    return null;
  }
  if (!scripts.acknowledged) {
    return 'Confirm that the scripts run on this host.';
  }
  const commandIssue = commandIssueOf(scripts);
  if (commandIssue !== null) {
    return commandIssue;
  }
  if (scripts.agent !== 'always' && scripts.pre === undefined) {
    return 'A script is required when the agent does not run on every fire.';
  }
  if (scripts.agent === 'conditional' && !hasEscalation(scripts)) {
    return 'Choose when the agent should start.';
  }
  const gateIssue = gateIssueOf(scripts);
  if (gateIssue !== null) {
    return gateIssue;
  }
  const parsed = TriggerScriptsSchema.safeParse(scripts);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? 'The scripts are invalid.');
}

function commandIssueOf(scripts: TriggerScripts): string | null {
  if (scripts.pre !== undefined && scripts.pre.script.command.trim().length === 0) {
    return 'The pre-run command is required.';
  }
  if (scripts.post !== undefined && scripts.post.script.command.trim().length === 0) {
    return 'The post-run command is required.';
  }
  return null;
}

function gateIssueOf(scripts: TriggerScripts): string | null {
  if (scripts.pre?.gate?.on === 'stdout' && scripts.pre.gate.value.trim().length === 0) {
    return 'The pre-run condition needs a value.';
  }
  if (scripts.pre?.gate?.on === 'json' && scripts.pre.gate.path.trim().length === 0) {
    return 'The pre-run condition needs a JSON path.';
  }
  if (scripts.escalate?.gate?.on === 'stdout' && scripts.escalate.gate.value.trim().length === 0) {
    return 'The escalation condition needs a value.';
  }
  if (scripts.escalate?.gate?.on === 'json' && scripts.escalate.gate.path.trim().length === 0) {
    return 'The escalation condition needs a JSON path.';
  }
  return null;
}

function hasEscalation(scripts: TriggerScripts): boolean {
  return (
    scripts.escalate !== undefined &&
    (scripts.escalate.onFailure || scripts.escalate.gate !== undefined)
  );
}
