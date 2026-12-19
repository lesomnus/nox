import {
  useState,
  type ComponentPropsWithRef,
  type CSSProperties,
} from "react";
import styles from "./avatar.module.css";

export type AvatarProps = Omit<ComponentPropsWithRef<"span">, "children"> & {
  /** Used for the initial and accessible name. Hide decorative avatars with aria-hidden. */
  name: string;
  src?: string;
  size?: number;
};

export function Avatar({
  name,
  src,
  size = 32,
  className = "",
  style,
  ...props
}: AvatarProps) {
  const [failed, setFailed] = useState<string>();
  const initial = Array.from(name.trim())[0]?.toUpperCase() || "?";
  return (
    <span
      role="img"
      aria-label={name}
      {...props}
      className={`${styles.avatar} ${className}`.trim()}
      style={{ "--avatar-size": `${size}px`, ...style } as CSSProperties}
    >
      {src && failed !== src ? (
        <img src={src} alt="" onError={() => setFailed(src)} />
      ) : (
        <span className={styles.initial}>{initial}</span>
      )}
    </span>
  );
}
