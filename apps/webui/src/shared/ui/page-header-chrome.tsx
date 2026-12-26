import { createContext, type ReactNode, useContext } from 'react';

export interface PageHeaderMobileChrome {
  leading?: ReactNode;
  onTitleClick?: () => void;
  trailing?: ReactNode;
}

const PageHeaderChromeContext = createContext<PageHeaderMobileChrome | null>(null);

export const PageHeaderChromeProvider = PageHeaderChromeContext.Provider;

export function usePageHeaderChrome(): PageHeaderMobileChrome | null {
  return useContext(PageHeaderChromeContext);
}
