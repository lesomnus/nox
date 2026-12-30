import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Attachment } from "../src/client/chat";
import { StudioError } from "../src/client/protocol";

export type Picture = { type: string; data: string };

/** The formats models take, by the first bytes of a file. SVG is not one, and can hold code. */
const formats = [
  { type: "image/png", ending: "png", start: /^\x89PNG\r\n\x1a\n/ },
  { type: "image/jpeg", ending: "jpg", start: /^\xff\xd8\xff/ },
  { type: "image/gif", ending: "gif", start: /^GIF8[79]a/ },
  { type: "image/webp", ending: "webp", start: /^RIFF[\s\S]{4}WEBP/ },
];
export const PICTURES_MAX = 4;
const BYTES_MAX = 3_700_000;
const NAME = /^[\w-]+\.(png|jpg|gif|webp)$/;

const wrong = (message: string) => new StudioError("invalid_request", message);

/** Keeps a picture in the directory of a chat and returns its name there. */
export function keepPicture(folder: string, { data }: { data: string }) {
  if (data.length > (BYTES_MAX * 4) / 3 + 4)
    throw wrong("This picture is too large.");
  const bytes = Buffer.from(data, "base64");
  const head = bytes.subarray(0, 16).toString("latin1");
  const format = formats.find(({ start }) => start.test(head));
  if (!format) throw wrong("Attach a PNG, JPEG, GIF or WebP picture.");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const name = `${randomUUID()}.${format.ending}`;
  writeFileSync(join(folder, name), bytes, { mode: 0o600 });
  return name;
}

export function readPicture(folder: string, name: string) {
  const ending = NAME.exec(name)?.[1];
  const format = formats.find((f) => f.ending === ending);
  if (!format) return undefined;
  try {
    return { type: format.type, bytes: readFileSync(join(folder, name)) };
  } catch {
    return undefined;
  }
}

/** Checks what a page sent, before anything is stored. */
export function readAttachments(given: unknown): Attachment[] {
  if (given === undefined) return [];
  if (!Array.isArray(given) || given.length > PICTURES_MAX)
    throw wrong(`Attach at most ${PICTURES_MAX} pictures.`);
  return given.map((item) => {
    if (typeof item?.data === "string") return { data: item.data };
    if (typeof item?.name === "string") return { name: item.name };
    throw wrong("An attachment needs data, or the name of an earlier one.");
  });
}
