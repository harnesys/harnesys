import { useQuery } from '@tanstack/react-query';
import { toClientDepartment } from '@/entities/department';
import { orgDepartmentsQuery } from '@/shared/api';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { EscalationPoliciesPane } from './ui/escalation-policies-pane';

export function EscalationPoliciesPage({ orgId }: { orgId: string }) {
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));
  if (departmentsQuery.isPending) {
    return <RowListSkeleton rows={5} testId="escalation-policies-page-loading" />;
  }
  if (departmentsQuery.isError) {
    return (
      <SettingsErrorBanner
        message={
          departmentsQuery.error instanceof Error
            ? departmentsQuery.error.message
            : 'Could not load the organization structure'
        }
        onRetry={() => void departmentsQuery.refetch()}
        testId="escalation-policies-structure-error"
      />
    );
  }
  const departments = (departmentsQuery.data?.items ?? []).map(toClientDepartment);
  return <EscalationPoliciesPane orgId={orgId} departments={departments} />;
}
