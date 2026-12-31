import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Layer } from "../../primitives/layer/layer";
import { AspectRatio, Image } from "../../primitives/media/media";
import { useUI } from "../../providers/ui-provider";
import {
  pressable,
  PressTarget,
  type PressTargetProps,
} from "../press-target/press-target";
import { filled } from "../tone/tone";
import styles from "./media-card.module.css";

export type MediaCardProps = Omit<
  ComponentPropsWithRef<"article">,
  "title" | "children" | "onClick"
> &
  PressTargetProps & {
    /** The name of the card, and of its link or button. */
    title: ReactNode;
    titleAs?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
    /** The picture. A sign that it is missing takes its place if it cannot be loaded. */
    src?: string;
    /** Describe the picture. It is decorative without this, because the title says what it is. */
    alt?: string;
    /** Something else instead of the picture, such as a video. It fills the area. */
    media?: ReactNode;
    /** The shape of the area, which is the same while the picture loads. */
    ratio?: NonNullable<CSSProperties["aspectRatio"]>;
    /** Over the media at the start of the top, such as a Badge. */
    topStart?: ReactNode;
    /** Over the media at the end of the top. */
    topEnd?: ReactNode;
    /** Over the middle of the media, such as a button that plays it. */
    center?: ReactNode;
    description?: ReactNode;
    /** Short facts below the text. */
    metadata?: ReactNode;
    /** Buttons below everything. They work on their own if the card is a link. */
    actions?: ReactNode;
  };

/** A picture or a video with a title. The whole card can be a link or a button. */
export function MediaCard({
  title,
  titleAs: Title = "h3",
  src,
  alt = "",
  media,
  ratio = "16 / 9",
  topStart,
  topEnd,
  center,
  description,
  metadata,
  actions,
  href,
  target,
  rel,
  onClick,
  disabled,
  className = "",
  ...props
}: MediaCardProps) {
  const press = { href, target, rel, onClick, disabled };
  return (
    <article
      {...props}
      className={`${styles.card} ${className}`}
      data-press={pressable(press) || undefined}
      data-disabled={disabled || undefined}
    >
      <Layer className={styles.media}>
        {filled(media) ? (
          <AspectRatio ratio={ratio} className={styles.frame}>
            {media}
          </AspectRatio>
        ) : (
          <Picture key={src} src={src} alt={alt} ratio={ratio} />
        )}
        {filled(topStart) && (
          <div className={`${styles.over} ${styles.topStart}`}>{topStart}</div>
        )}
        {filled(topEnd) && (
          <div className={`${styles.over} ${styles.topEnd}`}>{topEnd}</div>
        )}
        {filled(center) && (
          <div className={`${styles.over} ${styles.center}`}>{center}</div>
        )}
      </Layer>
      <div className={styles.body} data-press-surface="">
        <Title className={styles.title}>
          <PressTarget {...press}>{title}</PressTarget>
        </Title>
        {filled(description) && (
          <div className={styles.description}>{description}</div>
        )}
        {filled(metadata) && <div className={styles.metadata}>{metadata}</div>}
        {filled(actions) && <div className={styles.actions}>{actions}</div>}
      </div>
    </article>
  );
}

function Picture({
  src,
  alt,
  ratio,
}: {
  src?: string;
  alt: string;
  ratio: NonNullable<CSSProperties["aspectRatio"]>;
}) {
  const { t } = useUI();
  const image = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    // An image of a page from the server can fail before React attaches.
    const { current } = image;
    if (current?.complete && !current.naturalWidth) setFailed(true);
  }, []);
  if (src && !failed)
    return (
      <Image
        ref={image}
        src={src}
        alt={alt}
        ratio={ratio}
        width="fill"
        placeholder="raised"
        onError={() => setFailed(true)}
      />
    );
  const message = failed
    ? [alt, t("The image could not be loaded.")].filter(Boolean).join(". ")
    : alt;
  return (
    <AspectRatio
      ratio={ratio}
      className={styles.missing}
      role={message ? "img" : undefined}
      aria-label={message || undefined}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 5h16v14H4zm0 11 4.5-4.5 4 4 3-3L20 17M15 9.2h0" />
        {failed && <path d="M3 3l18 18" />}
      </svg>
    </AspectRatio>
  );
}
