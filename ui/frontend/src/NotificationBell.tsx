import { Button } from "@/components/ui/button";
import { IconBell } from "./icons";

/** The top bar's bell: opens the notification inbox; a badge counts the unread entries. */
export function NotificationBell({ unread, onOpen }: { unread: number; onOpen: () => void }) {
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  return (
    <Button variant="secondary" className="notification-bell relative size-[30px] p-0 text-muted-foreground" aria-label={label} title={label} onClick={onOpen}>
      <IconBell />
      {unread > 0 && (
        <span className="notification-badge absolute -top-1.5 -right-1.5 min-w-[18px] rounded-full bg-blocked px-1 text-center text-[11px] leading-[18px] font-semibold text-white" aria-hidden>
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Button>
  );
}
