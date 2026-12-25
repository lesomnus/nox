/**
 * The agent without its chat, as in "Claude" for "Claude: Make this blue". Where the request is
 * shown as well, or a sentence has little space, that is enough to tell who it is.
 */
export const speakerOf = (label: string) => label.split(": ")[0];
