import { useEffect, useState } from "react";
import { ActivityDots } from "@lesomnus/nox";
import { BLIP_MS, useStudio } from "../state/store";

export function useDisconnected() {
  const connected = useStudio((s) => s.edit.connected);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (connected) return setLost(false);
    // A connection that is back at once is not worth a word.
    const timer = setTimeout(() => setLost(true), BLIP_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  return lost && !connected;
}

/** Over the canvas, which shows the last version until Studio is connected again. */
export function OfflineNotice() {
  const waiting = useStudio((s) => s.edit.unsent);
  return (
    <div className="offline">
      <div role="status" className="offline-notice">
        <ActivityDots className="working-dots" />
        <div>
          <strong>Waiting for Studio…</strong>
          <p>
            Studio is disconnected. Values that you type in Properties are saved
            once it is back. Everything else has to wait, also values under
            Style sheet. It tries to connect again by itself. If this takes
            long, look at the terminal that runs Studio.
          </p>
          {waiting > 0 && (
            <p className="offline-waiting">
              {waiting === 1
                ? "1 change is not saved yet."
                : `${waiting} changes are not saved yet.`}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
