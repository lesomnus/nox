import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Alert, Button, Stack } from "@lesomnus/nox";
import type { Call, Input, Session } from "./protocol";

const Backend = createContext<{ call: Call; session: Session } | undefined>(
  undefined,
);
export function useBackend() {
  const backend = useContext(Backend);
  if (!backend) throw new Error("This needs a BackendProvider around it.");
  return backend;
}

/** What a method answers, and what a page shows until then. */
export function useAnswer<T>(method: string, input?: Input) {
  const { call } = useBackend();
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  const key = JSON.stringify(input ?? {});
  useEffect(() => {
    let active = true;
    setState({});
    call<T>(method, JSON.parse(key)).then(
      (value) => active && setState({ value }),
      (e: Error) => active && setState({ error: e.message }),
    );
    return () => void (active = false);
  }, [call, method, key]);
  return state;
}

/** Waits for the session, and offers to begin one. */
export function BackendProvider({
  call,
  children,
}: {
  call: Call;
  children: ReactNode;
}) {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState("");
  const ask = () =>
    call<Session>("session").then(setSession, (e: Error) =>
      setError(e.message),
    );
  useEffect(() => void ask(), [call]);
  if (session) return <Backend value={{ call, session }}>{children}</Backend>;
  if (!error) return <p>Starting…</p>;
  return (
    <Stack padding="lg" gap="md">
      <Alert tone="danger">{error}</Alert>
      <Button onClick={() => void call("sign-in").then(ask)}>Sign in</Button>
    </Stack>
  );
}
