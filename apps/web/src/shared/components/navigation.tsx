'use client';

import { DesktopTopNav, MobileBottomNav } from './navigation-sections';
export const Navigation = (): React.ReactElement => (
  <>
    <DesktopTopNav />
    <MobileBottomNav />
  </>
);

type MainLayoutProps = {
  readonly children: React.ReactNode;
};

export const MainLayout = ({
  children,
}: MainLayoutProps): React.ReactElement => (
  <div className="bg-paper text-ink min-h-screen">
    <Navigation />
    <main className="min-h-screen pb-16 md:pt-16 md:pb-0">{children}</main>
  </div>
);
