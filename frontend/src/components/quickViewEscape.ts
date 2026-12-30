import { createContext, useContext, useEffect } from "react";

/** Adds one to (or takes one from) the dialogs open over the quick view. */
export const QuickViewDialogs = createContext<((by: 1 | -1) => void) | null>(null);

/**
 * For a dialog that can open over the quick view: while it's there, Escape is the dialog's own.
 * Mantine gives the key to every open layer, so without this one press closes the quick view too.
 */
export function useKeepsEscape() {
  const count = useContext(QuickViewDialogs);
  useEffect(() => {
    count?.(1);
    return () => count?.(-1);
  }, [count]);
}
