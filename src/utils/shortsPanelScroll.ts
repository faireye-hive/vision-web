// Both Shorts panels can briefly overlap during a handoff. The last panel
// to close must restore the previous value, not blindly unlock the document.
let locks = 0;
let previousOverflow = '';

export function lockShortsPanelScroll(): () => void {
  const style = document.body.style;
  if (locks++ === 0) {
    previousOverflow = style.overflow;
    style.overflow = 'hidden';
  }
  return () => {
    if (--locks === 0 && style.overflow === 'hidden') style.overflow = previousOverflow;
  };
}
