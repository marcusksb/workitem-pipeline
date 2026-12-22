import { ReactNode } from "react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { IconBell } from "./icons";

type Props = {
  unread: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The inbox panel shown under the bell while it is open. */
  children: ReactNode;
};

/**
 * The top bar's bell: a badge counts the unread entries, and a click opens the inbox as a panel anchored under it, right-aligned
 * (decision 124). A click outside, Esc or a second click on the bell closes it.
 */
export function NotificationBell({ unread, open, onOpenChange, children }: Props) {
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <Button variant="secondary" className="notification-bell relative size-[30px] p-0 text-muted-foreground" aria-label={label} title={label}>
          <IconBell />
          {unread > 0 && (
            <span className="notification-badge absolute -top-1.5 -right-1.5 min-w-[18px] rounded-full bg-blocked px-1 text-center text-[11px] leading-[18px] font-semibold text-white" aria-hidden>
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={16}
          aria-label="Notifications"
          className="notification-inbox z-[60] flex max-h-[min(70vh,var(--radix-popover-content-available-height))] w-[400px] max-w-[calc(100vw-32px)] flex-col rounded-lg border border-border bg-popover text-popover-foreground shadow-lg outline-none"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
