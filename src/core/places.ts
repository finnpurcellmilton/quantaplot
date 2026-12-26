/** Things with a place, kept in square cells, so that only neighbours need comparing. */
export class Places<T> {
  private cells = new Map<number, T[]>();
  private cell: number;

  /** `cell` is as far as anything looked for can be. */
  constructor(cell: number) {
    this.cell = cell;
  }

  private key = (i: number, j: number): number => (i + 1) * 1e6 + j;

  add(x: number, y: number, what: T): void {
    const k = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell));
    const had = this.cells.get(k);
    if (had) had.push(what);
    else this.cells.set(k, [what]);
  }

  /** All that can be within a cell's width of this place, and some that are farther away. */
  near(x: number, y: number): T[] {
    const [i, j] = [Math.floor(x / this.cell), Math.floor(y / this.cell)];
    const out: T[] = [];
    for (let v = j - 1; v <= j + 1; v++) for (let u = i - 1; u <= i + 1; u++) for (const t of this.cells.get(this.key(u, v)) ?? []) out.push(t);
    return out;
  }
}
