export function oldestFirst<T>(pages: T[][]): T[] {
  return pages.flat().reverse();
}
