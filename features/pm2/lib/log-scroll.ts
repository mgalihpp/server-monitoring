const BOTTOM_THRESHOLD = 24;

export function getBottomScrollTop(scrollHeight: number, clientHeight: number) {
  return Math.max(0, scrollHeight - clientHeight);
}

export function isAwayFromBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): boolean {
  return scrollHeight - (scrollTop + clientHeight) > BOTTOM_THRESHOLD;
}
