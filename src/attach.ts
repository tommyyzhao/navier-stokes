/** What every effect gives back: call it with an element to start; it returns the function that stops it. Works as a React or Vue `ref` and a Svelte `{@attach}`. */
export interface Attach<O> {
	(element: HTMLElement): () => void;
	/** As a `ref`: frameworks pass null when the element goes away. */
	(element: unknown): (() => void) | undefined;
	/** Changes options in place. The picture carries over. */
	set(options: Partial<O>): void;
	/** Advances by `seconds` and draws, for `paused` effects and tests. */
	step(seconds?: number): void;
	/** Resolves true on first successful draw, false if unavailable or initialisation fails. */
	readonly ready: Promise<boolean>;
}
