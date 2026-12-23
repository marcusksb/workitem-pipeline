import { useEffect, useState } from "react";

/** `openKey` while the page has focus, else undefined: the item whose content the user is looking at. */
export function useViewedKey(openKey: string | undefined) {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    // Read from the document: focus moving into an iframe blurs the window while the page keeps focus.
    const read = () => setFocused(document.hasFocus());
    read();
    window.addEventListener("focus", read);
    window.addEventListener("blur", read);
    return () => {
      window.removeEventListener("focus", read);
      window.removeEventListener("blur", read);
    };
  }, []);
  return focused ? openKey : undefined;
}
