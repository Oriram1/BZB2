/**
 * Whether the router has an earlier entry of this app to go back to. React
 * Router keeps its own entry index in history.state (0 on the first screen of
 * the visit; a redirect with replace keeps it). window.history.length also
 * counts pages from other sites, so it cannot tell.
 */
export const hasPreviousAppScreen = (state: unknown = window.history.state) => {
  const idx = (state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" && idx > 0;
};
