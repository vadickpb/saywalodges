"use client";

import { setNonce } from "get-nonce";

// Next stamps its scripts with the document's request nonce. Read the DOM property:
// browsers deliberately hide nonce values from getAttribute(). Initialize before
// Radix mounts, so react-style-singleton can nonce every scroll-lock stylesheet.
// Keep this document's nonce across client navigation (RSC requests get new ones).
// setNonce is bundler-independent, unlike assigning __webpack_nonce__.
if (typeof document !== "undefined") {
  const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
  if (nonce) setNonce(nonce);
}
