import { useRef } from "react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@lesomnus/nox";
import { setState, useStudio } from "../state/store";
import { shortcuts } from "./shortcuts";

export function HelpDialog() {
  const open = useStudio((s) => s.dialog === "help");
  const close = () => setState({ dialog: undefined });
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onClose={close} initialFocus={button} className="help">
      <DialogHeader>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <div className="help-groups">
          {shortcuts.map(({ group, keys }) => (
            <section key={group}>
              <h3>{group}</h3>
              <dl>
                {keys.map(([combo, action]) => (
                  <div key={combo.join() + action}>
                    <dt>{action}</dt>
                    <dd>
                      {combo.map((key) => (
                        <kbd key={key}>{key}</kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button ref={button} type="button" onClick={close}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
