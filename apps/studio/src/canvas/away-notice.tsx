import { Button } from "@lesomnus/nox";
import { CloseIcon } from "@lesomnus/nox/icons/semantic";
import { Glyph } from "../icons";
import { routeFor, useRoutes } from "../state/routes";
import { goToPlace } from "../state/screens";
import { nameOf, setState, useStudio } from "../state/store";

/** Tells where the app wanted to go, since following it would end the preview. */
export function AwayNotice() {
  const away = useStudio((s) => s.away);
  const file = useStudio((s) => s.model.file);
  const routes = useRoutes(!!away);
  if (!away) return null;
  const { url, newTab } = away;
  const route = routeFor(routes ?? [], url);
  const outside = /^https?:\/\//.test(url);
  return (
    <div className="away-notice" role="status">
      <Glyph name="LinkButton" />
      <div>
        <strong>
          {newTab ? "The app opens a new tab" : "The app goes to another page"}
        </strong>
        <p>
          <code>{url}</code>
        </p>
        {route && (
          <Button
            type="button"
            variant="outline"
            title={route.file}
            onClick={() => void goToPlace(route.file, url)}
          >
            {route.file === file
              ? "Show it here"
              : `Open ${nameOf(route.file).replace(/\.tsx$/, "")}`}
          </Button>
        )}
        {outside && (
          <a href={url} target="_blank" rel="noopener noreferrer">
            Open in a new tab
          </a>
        )}
      </div>
      <Button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        onClick={() => setState({ away: undefined })}
      >
        <CloseIcon size={14} />
      </Button>
    </div>
  );
}
