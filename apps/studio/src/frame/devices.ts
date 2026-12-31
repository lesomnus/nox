/** What a screen only gets if the project names it, by what a browser calls it in a request. */
const KINDS = { video: "camera", audio: "microphone" } as const;
export type Device = (typeof KINDS)[keyof typeof KINDS];

/** A picture that says what would be there. */
function pictured() {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: 640, height: 480 });
  const context = canvas.getContext("2d")!;
  const draw = () => {
    context.fillStyle = "#2b2b2b";
    context.fillRect(0, 0, 640, 480);
    context.fillStyle = "#c8c8c8";
    context.textAlign = "center";
    context.font = "600 32px system-ui, sans-serif";
    context.fillText("Camera", 320, 236);
    context.font = "20px system-ui, sans-serif";
    context.fillText("Studio keeps it off", 320, 272);
  };
  draw();
  const stream = canvas.captureStream();
  const [track] = stream.getVideoTracks();
  // A video element that starts later would wait for the next picture.
  const timer = setInterval(
    () => (track.readyState === "ended" ? clearInterval(timer) : draw()),
    500,
  );
  return stream;
}
const silent = () =>
  new AudioContext().createMediaStreamDestination().stream as MediaStream;

/**
 * Gives a screen something in the place of a camera or a microphone that the project does not name
 * in `devices`. A refusal would be all that a designer sees of the page then, and a real one would
 * go on for every screen that somebody only looks at.
 */
export function holdDevices(allowed: () => readonly string[]) {
  const media = navigator.mediaDevices;
  // Only a page with https or on this machine has any.
  if (!media?.getUserMedia) return;
  const real = media.getUserMedia.bind(media);
  media.getUserMedia = async (wanted = {}) => {
    const held = (["video", "audio"] as const).filter(
      (kind) => wanted[kind] && !allowed().includes(KINDS[kind]),
    );
    if (!held.length) return real(wanted);
    const rest = { ...wanted };
    for (const kind of held) delete rest[kind];
    const stream =
      rest.video || rest.audio ? await real(rest) : new MediaStream();
    for (const kind of held)
      for (const track of (kind === "video"
        ? pictured()
        : silent()
      ).getTracks())
        stream.addTrack(track);
    return stream;
  };
}
