/** A shared lease keeps nested panels from unlocking the page underneath them. */
let locks = 0;
let restore: (() => void) | null = null;

export function lockDocumentScroll(): () => void {
  if (locks++ === 0) {
    const body = document.body, html = document.documentElement;
    const x = window.scrollX, y = window.scrollY;
    const previous = { position: body.style.position, top: body.style.top, left: body.style.left, width: body.style.width, overflow: body.style.overflow };
    const overflow = html.style.overflow;
    Object.assign(body.style, { position: "fixed", top: `${-y}px`, left: `${-x}px`, width: "100%", overflow: "hidden" });
    html.style.overflow = "hidden";
    restore = () => {
      Object.assign(body.style, previous);
      html.style.overflow = overflow;
      // The site's smooth page scrolling must not animate restoration.
      const behavior = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
      html.style.scrollBehavior = behavior;
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--locks === 0) { restore?.(); restore = null; }
  };
}
