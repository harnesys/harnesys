import { createRoot } from 'react-dom/client';
import { Providers } from '@/app/providers';
import { AppRouter } from '@/app/router';
import { startPwaRuntime } from '@/features/pwa';
import './styles/index.css';

startPwaRuntime();

const root = document.getElementById('root');
if (!root) {
  throw new Error('root element missing');
}
createRoot(root).render(
  <Providers>
    <AppRouter />
  </Providers>,
);
