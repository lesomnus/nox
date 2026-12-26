import { useEffect, useState } from "react";
import { ActivityDots } from "@lesomnus/nox";
import { useStudio } from "../state/store";

/** A connection that is back at once is not worth a word. */
const DELAY_MS = 600;
export function useDisconnected() {
  const connected = useStudio((s) => s.edit.connected);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (connected) return setLost(false);
    const timer = setTimeout(() => setLost(true), DELAY_MS);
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
          <strong>Studio is disconnected</strong>
          <p>
            Values that you type in Properties are saved once it is back.
            Everything else has to wait. It tries to connect again by itself. If
            this takes long, look at the terminal that runs Studio.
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
