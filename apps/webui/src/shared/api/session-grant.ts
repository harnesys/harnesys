type CommitAccessGrant = (token: string, broadcast: boolean) => void;

let commitAccessGrantImpl: CommitAccessGrant | null = null;

export function registerAccessGrant(commit: CommitAccessGrant): void {
  commitAccessGrantImpl = commit;
}

export function commitAccessGrant(token: string, broadcast: boolean): void {
  const commit = commitAccessGrantImpl;
  if (commit === null) {
    throw new Error('Access grant handler is not installed');
  }
  commit(token, broadcast);
}
