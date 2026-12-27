import { useEffect, useState } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { dismiss, nameOf, undoChanged, useStudio } from "../state/store";

/** Undo of a new component whose file was changed since. None of that may get lost unnoticed. */
export function ChangedFileDialog() {
  const changed = useStudio((s) => s.edit.error?.changed);
  // It stays readable until it has faded out.
  const [shown, setShown] = useState(changed);
  useEffect(() => {
    if (changed) setShown(changed);
  }, [changed]);
  const { path, fits } = changed ?? shown ?? { path: "", fits: false };
  const file = nameOf(path);
  return (
    <Dialog open={!!changed} onClose={dismiss} className="changed-file">
      <DialogHeader>
        <DialogTitle>{file} was changed after it was created</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <p>
          {fits
            ? `Undo anyway? The content of ${file} goes back into the screen as it is now, with the changes.`
            : `Its content has something by now that the screen has no place for, such as a property or a state of its own. Undo brings the screen back as it was, and ${file} stays with the changes.`}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={dismiss}>
          Cancel
        </Button>
        {fits && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void undoChanged("keep")}
          >
            Undo and keep {file}
          </Button>
        )}
        <Button
          type="button"
          variant="solid"
          onClick={() => void undoChanged(fits ? "bring_back" : "keep")}
        >
          {fits ? "Put it back into the screen" : `Undo and keep ${file}`}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
