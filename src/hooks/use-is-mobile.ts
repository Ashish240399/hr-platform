"use client";

import * as React from "react";

/** Matches the `lg` Tailwind breakpoint: below it the phone UI is used. */
export const MOBILE_QUERY = "(max-width: 1023.98px)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

const getSnapshot = () => window.matchMedia(MOBILE_QUERY).matches;
const getServerSnapshot = () => false;

/** True on phone-sized screens; re-renders when the viewport crosses the breakpoint. */
export function useIsMobile() {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
