import { PICTURES_MAX, type PictureDraft } from "./state";

/** The longest side that models look at. More only takes longer. */
const SIDE = 1568;
const LIMIT = 40 * 1024 * 1024;

/** Turns files into pictures of a sensible size. Their names and other data stay here. */
export async function readPictures(
  files: Iterable<File>,
  already: number,
): Promise<{ pictures: PictureDraft[]; problem?: string }> {
  const images = [...files].filter((f) => f.type.startsWith("image/"));
  const pictures: PictureDraft[] = [];
  let problem: string | undefined;
  for (const file of images) {
    if (already + pictures.length >= PICTURES_MAX) {
      problem = `A message can have ${PICTURES_MAX} pictures.`;
      break;
    }
    try {
      if (file.size > LIMIT) throw new Error();
      const url = await shrink(file);
      pictures.push({ source: { data: url.split(",")[1] }, url });
    } catch {
      problem = `${file.name || "This picture"} cannot be read.`;
    }
  }
  if (!images.length) problem = "Only pictures can be attached.";
  return { pictures, problem };
}

async function shrink(file: File) {
  const url = URL.createObjectURL(file);
  try {
    // An image element also reads SVG files, which `createImageBitmap` does not.
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const scale = Math.min(1, SIDE / Math.max(width, height, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((width || 300) * scale));
    canvas.height = Math.max(1, Math.round((height || 150) * scale));
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    // Photos are much larger as PNG files.
    return png.length < 1_500_000 ? png : canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}
