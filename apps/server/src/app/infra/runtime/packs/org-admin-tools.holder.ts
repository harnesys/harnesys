import type { OrgAdminPort } from 'harnesys';

let current: OrgAdminPort | undefined;

export function setOrgAdminToolsDeps(deps: OrgAdminPort): void {
  current = deps;
}

export function orgAdminToolsDeps(): OrgAdminPort | undefined {
  return current;
}
