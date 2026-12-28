/** Tells two texts apart without sending them. */
export function sumOf(text: string) {
  let sum = 0;
  for (let i = 0; i < text.length; i++)
    sum = (Math.imul(sum, 31) + text.charCodeAt(i)) | 0;
  return `${text.length}.${sum >>> 0}`;
}
