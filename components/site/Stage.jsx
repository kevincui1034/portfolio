"use client";

import { useEffect } from "react";

/*
  The only client component. The film section is server-rendered as nine stills with their labels; when the page
  is live (a class set before first paint, see app/layout.jsx), this turns it into the film. Renders nothing.
*/
export default function Stage() {
  useEffect(() => {
    const root = document.querySelector("[data-film]");
    if (!root || !document.documentElement.classList.contains("live")) return;
    window.__film = true;
    let stage = null, gone = false;
    import("@/lib/film/stage").then(({ createStage }) => {
      if (!gone) stage = createStage(root);
    });
    return () => {
      gone = true;
      stage?.destroy();
    };
  }, []);
  return null;
}
