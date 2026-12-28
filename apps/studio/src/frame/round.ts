/**
 * Gives everything in a list a turn, in as many pieces as it takes. A round that begins before the
 * last one ended goes on from there, so that the end of the list gets its turn too on a page that
 * changes all the time. The list can be another one by then.
 */
export class Round {
  private at = 0;
  private left = 0;

  begin(length: number) {
    this.left = length;
  }

  /** Where the next turn is, or nothing if all of the `length` had one. */
  next(length: number): number | undefined {
    if (!length || this.left <= 0) return undefined;
    this.left--;
    const at = this.at % length;
    this.at = at + 1;
    return at;
  }

  get done() {
    return this.left <= 0;
  }
}
