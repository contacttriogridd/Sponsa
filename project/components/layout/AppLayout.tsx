'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard, Users, Calendar, Bell, HandHeart, Gift,
  BarChart3, Settings, Menu, Search, Plus, LogOut, ChevronLeft, Star, Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';
import { ROLE_LABELS } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import {
  Sheet, SheetContent, SheetTrigger, SheetTitle, SheetHeader,
} from '@/components/ui/sheet';
import { NotificationBell } from '@/components/shared/NotificationBell';
import { runReminderEngineOncePerDay } from '@/lib/reminder-engine';
import { DrawerHost } from '@/components/shared/DrawerHost';
import { MessageConfirmHost } from '@/components/shared/MessageConfirmHost';
import { loadReminderData, useLiveRefresh } from '@/lib/today-reminders-store';
import { useNumbersToFixCount } from '@/lib/numbers-to-fix-store';
import { PhoneOff } from 'lucide-react';
import { useMonthlyRequestCounts } from '@/lib/monthly-requests-store';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard, Users, Calendar, Bell, HandHeart, Gift, BarChart3, Settings, Star, Sparkles,
};

const NAV_ITEMS = [
  { label: 'Dashboard', href: '/dashboard', icon: 'LayoutDashboard' },
  { label: 'Sponsors', href: '/sponsors', icon: 'Users' },
  { label: 'Monthly Sponsors', href: '/monthly-sponsors', icon: 'Star' },
  { label: 'Festival Wishes', href: '/festival-wishes', icon: 'Sparkles' },
  { label: 'Calendar', href: '/calendar', icon: 'Calendar' },
  { label: 'Reminders', href: '/reminders', icon: 'Bell' },
  { label: 'Sponsorships', href: '/sponsorships', icon: 'HandHeart' },
  { label: 'Donations', href: '/donations', icon: 'Gift' },
  { label: 'Reports', href: '/reports', icon: 'BarChart3' },
  { label: 'Notifications', href: '/notifications', icon: 'Bell' },
  { label: 'Settings', href: '/settings', icon: 'Settings' },
];

const MOBILE_NAV = [
  { label: 'Home', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Sponsors', href: '/sponsors', icon: Users },
  { label: 'Calendar', href: '/calendar', icon: Calendar },
  { label: 'Reminders', href: '/reminders', icon: Bell },
  { label: 'More', href: '/settings', icon: Menu },
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { appUser, signOut, loading } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !appUser) {
      router.replace('/login');
    }
  }, [loading, appUser, router]);

  useEffect(() => {
    if (appUser) runReminderEngineOncePerDay(appUser.id);
  }, [appUser]);

  // Red badge on Dashboard: today's reminders not yet marked done.
  const [todayCount, setTodayCount] = useState(0);
  const refreshTodayCount = useCallback(() => {
    if (!appUser) return;
    loadReminderData()
      .then((d) => setTodayCount(d.items.filter((i) => i.group === 'today' && !d.done.has(i.key)).length))
      .catch(() => {});
  }, [appUser]);
  useEffect(() => { refreshTodayCount(); }, [refreshTodayCount]);
  useLiveRefresh(refreshTodayCount);
  // Admins: invalid saved phone numbers, until all are fixed.
  const numbersToFix = useNumbersToFixCount(appUser?.role === 'admin');
  // 1st–3rd of the month: this month's sponsorship requests, on the Monthly Sponsors item.
  const { counts: requestCounts } = useMonthlyRequestCounts(!!appUser);

  if (loading || !appUser) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  const initials = (appUser.full_name || appUser.email || '?')
    .split(' ')
    .map((s) => s[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-6 py-5 border-b border-border">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/vp-trust-mark.png" alt="VP Trust" className="h-11 w-11 object-contain shrink-0" />
        <div>
          <div className="font-semibold text-sm">VP Trust</div>
          <div className="text-xs text-muted-foreground">Sponsor Management</div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto scrollbar-thin">
        {NAV_ITEMS.map((item) => {
          const Icon = ICON_MAP[item.icon] || LayoutDashboard;
          const active = pathname === item.href || pathname.startsWith(item.href + '/');
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                active
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
              {item.href === '/monthly-sponsors' && requestCounts && (
                <span className={cn('ml-auto px-1.5 h-5 rounded-full text-[10px] flex items-center whitespace-nowrap', active ? 'bg-primary-foreground/20' : requestCounts.pending ? 'bg-warning/20 text-warning-foreground' : 'bg-success/15 text-success')}
                  title="This month's sponsorship requests">
                  Pending: {requestCounts.pending} · Sent: {requestCounts.sent}
                </span>
              )}
              {item.href === '/dashboard' && todayCount > 0 && (
                <span className="ml-auto min-w-5 h-5 px-1 rounded-full bg-destructive text-white text-xs flex items-center justify-center">{todayCount}</span>
              )}
            </Link>
          );
        })}
        {appUser.role === 'admin' && numbersToFix > 0 && (
          <Link
            href="/settings/numbers"
            onClick={() => setMobileOpen(false)}
            className={cn('flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
              pathname === '/settings/numbers' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
          >
            <PhoneOff className="h-4 w-4 shrink-0" />
            Numbers to fix
            <span className="ml-auto min-w-5 h-5 px-1 rounded-full bg-destructive text-white text-xs flex items-center justify-center">{numbersToFix}</span>
          </Link>
        )}
      </nav>

      <div className="border-t border-border p-4">
        <div className="flex items-center gap-3 mb-3">
          <Avatar className="h-9 w-9">
            <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium truncate">{appUser.full_name || appUser.email}</div>
            <div className="text-xs text-muted-foreground">{ROLE_LABELS[appUser.role] || appUser.role}</div>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start text-muted-foreground"
          onClick={() => signOut()}
        >
          <LogOut className="h-4 w-4 mr-2" />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    // Pinned to the window (not h-screen), so the page itself never scrolls past the app into a blank band.
    // <main> is the only scroll container; the sidebar and header stay put.
    <div className="fixed inset-0 flex bg-background">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 min-h-0 bg-card border-r border-border">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation Menu</SheetTitle>
          </SheetHeader>
          {SidebarContent}
        </SheetContent>
      </Sheet>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Topbar */}
        <header className="h-16 border-b border-border bg-card/80 backdrop-blur-sm flex items-center justify-between px-4 lg:px-6 shrink-0">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <Link href="/sponsors/new" className="hidden sm:block">
              <Button size="sm">
                <Plus className="h-4 w-4 mr-1.5" />
                Add Sponsor
              </Button>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative hidden md:block">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search everything…"
                aria-label="Search sponsors, family members and donations"
                className="pl-9 w-64"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const value = (e.target as HTMLInputElement).value;
                    router.push(`/search?q=${encodeURIComponent(value)}`);
                  }
                }}
              />
            </div>
            <Link href="/search" className="md:hidden" aria-label="Search">
              <Button size="icon" variant="ghost"><Search className="h-5 w-5" /></Button>
            </Link>
            <NotificationBell />
            <Link href="/sponsors/new" className="sm:hidden">
              <Button size="icon" variant="ghost">
                <Plus className="h-5 w-5" />
              </Button>
            </Link>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 min-h-0 overflow-y-auto scrollbar-thin pb-[calc(5rem_+_env(safe-area-inset-bottom))] lg:pb-0">
          <div className="p-4 lg:p-6 max-w-7xl mx-auto animate-fade-in">
            {children}
          </div>
        </main>
        <DrawerHost />
        <MessageConfirmHost />

        {/* Mobile Bottom Nav */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 h-[calc(4rem_+_env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-card border-t border-border flex items-center justify-around px-2 z-50">
          {MOBILE_NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + '/');
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-lg transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground'
                )}
              >
                <span className="relative">
                  <item.icon className="h-5 w-5" />
                  {item.href === '/dashboard' && todayCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-4 h-4 px-0.5 rounded-full bg-destructive text-white text-[10px] flex items-center justify-center">{todayCount}</span>
                  )}
                </span>
                <span className="text-xs font-medium">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
