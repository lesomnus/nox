import type { ReactNode } from "react";
import styles from "./tone.module.css";

/** What something means. Say it in words as well, because a color alone is not read out. */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

/** Sets the colors that a component reads as `--nox-tone` and `--nox-tone-text`. */
export const toneClass = (tone: Tone) => styles[tone];

/** Whether a slot shows something. Zero does, and the result of a condition does not. */
export const filled = (node: ReactNode) =>
  node != null && typeof node !== "boolean" && node !== "";
