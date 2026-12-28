import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { sanitizeReturnTo } from '@/app/session-redirect';
import { OnboardingSignInPanel } from '@/features/onboarding';
import { getAccess } from '@/shared/api/session';

export function SignInPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const destination = sanitizeReturnTo(searchParams.get('returnTo')) ?? '/';
  if (getAccess()) {
    return <Navigate to={destination} replace />;
  }
  return (
    <OnboardingSignInPanel
      onReady={() => {
        void navigate(destination, { replace: true });
      }}
    />
  );
}
