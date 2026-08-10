const BOTTOM_THRESHOLD = 24;

export function isAwayFromBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): boolean {
  return scrollHeight - (scrollTop + clientHeight) > BOTTOM_THRESHOLD;
}
