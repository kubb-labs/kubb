/**
 * What a host puts between a spec and the files and hosts it names. Pass one to `createKubb` when someone else picks
 * the spec. Without one, Kubb reads what the spec points at.
 */
export type Harness = {
  /**
   * Reads a `$ref` file as UTF-8 text. Rejects with `KUBB_ACCESS_REFUSED` for a file the run may not read.
   */
  read(file: string): Promise<string>
  /**
   * Requests a URL input or a `$ref` URL, redirects included. Rejects with `KUBB_ACCESS_REFUSED` for a host the run may not reach.
   */
  fetch(url: string | URL, options?: { signal?: AbortSignal }): Promise<Response>
  /**
   * Whether the run may reach the host of `url`. For code that connects on its own, such as `git`.
   */
  allows(url: string | URL): boolean
  /**
   * A copy that may also read `folder`, such as the checkout of a git input.
   */
  withFolder(folder: string): Harness
}
