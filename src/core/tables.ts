/** A table as it stands on the page. Its cells can hold `_{}` and `^{}`, and brackets in them are no gaps. */
export interface Table {
  /** What it is, for the line above it. */
  title?: string;
  head: string[];
  rows: string[][];
  /** What there is to check about all of it, and about each of its rows. */
  doubts?: string[];
  remarks?: string[];
}
