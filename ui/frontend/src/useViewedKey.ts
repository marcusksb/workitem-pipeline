import { useSyncExternalStore } from "react";

/**
 * Focus that sits in an iframe (the Files tab's preview) leaves and returns with the browser window without a `focus` or `blur` here, so the
 * document is also asked on a timer.
 */
function subscribe(changed: () => void) {
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);
  const timer = setInterval(changed, 1000);
  return () => {
    window.removeEventListener("focus", changed);
    window.removeEventListener("blur", changed);
    clearInterval(timer);
  };
}

/**
 * `openKey` while the page has focus, else undefined: the item whose content the user is looking at. The focus is read from the document, on
 * every render too, so a poll that arrives while the user is away never counts as viewed.
 */
export function useViewedKey(openKey: string | undefined) {
  const focused = useSyncExternalStore(subscribe, () => document.hasFocus());
  return focused ? openKey : undefined;
}
