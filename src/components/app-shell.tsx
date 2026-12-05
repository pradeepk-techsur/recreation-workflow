"use client";

import {
  Button,
  Header,
  HeaderGlobalBar,
  HeaderMenuItem,
  HeaderName,
  HeaderNavigation,
  SkipToContent,
  Theme,
} from "@carbon/react";
import type { DemoSession } from "@/lib/domain";
import { signOutAction } from "@/app/actions";

export function AppShell({ session }: { session: DemoSession | null }) {
  const operational = session?.kind === "operational";
  return (
    <Theme theme="g100">
      <Header aria-label="Visitor Reservation Management">
        <SkipToContent />
        <HeaderName href="/" prefix="">
          VRM
          <span className="vrm-header-product">
            Visitor Reservation Management
          </span>
        </HeaderName>
        <HeaderNavigation aria-label="Primary navigation">
          <HeaderMenuItem href="/">Visitor lookup</HeaderMenuItem>
          <HeaderMenuItem href="/availability">
            Available inventory
          </HeaderMenuItem>
          {operational && (
            <>
              <HeaderMenuItem href="/staff">Operations</HeaderMenuItem>
              <HeaderMenuItem href="/staff/exceptions">
                Exceptions
              </HeaderMenuItem>
              <HeaderMenuItem href="/audit">Audit</HeaderMenuItem>
            </>
          )}
          {session?.kind === "operational" &&
            session.role === "demo_presenter" && (
              <HeaderMenuItem href="/presenter">Administration</HeaderMenuItem>
            )}
        </HeaderNavigation>
        <HeaderGlobalBar>
          {session ? (
            <form action={signOutAction} className="vrm-header-session">
              <span>{session.displayName}</span>
              <Button type="submit" kind="ghost" size="sm">
                Sign out
              </Button>
            </form>
          ) : (
            <Button href="/sign-in" kind="ghost" size="sm">
              Staff sign in
            </Button>
          )}
        </HeaderGlobalBar>
      </Header>
    </Theme>
  );
}
