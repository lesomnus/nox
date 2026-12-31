import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Stack,
  ToastProvider,
  useToast,
  type ToastProviderProps,
} from "@lesomnus/nox";
import { useEffect, useState } from "react";

const meta = {
  title: "Components/Toast",
  component: ToastProvider,
  args: { placement: "bottom-end", limit: 4 },
} satisfies Meta<typeof ToastProvider>;
export default meta;
type Story = StoryObj<typeof meta>;

function Buttons() {
  const toast = useToast();
  const [undone, setUndone] = useState(0);
  return (
    <Stack gap="sm" align="start">
      <Button onClick={() => toast("The link is copied.")}>Copy link</Button>
      <Button
        onClick={() => toast("Your changes are saved.", { tone: "success" })}
      >
        Save
      </Button>
      <Button
        onClick={() =>
          toast("The payment was rejected by the bank.", {
            tone: "danger",
            title: "Could not pay",
          })
        }
      >
        Pay
      </Button>
      <Button
        onClick={() =>
          toast("Invoice 42 is in the archive.", {
            action: { label: "Undo", onClick: () => setUndone(undone + 1) },
          })
        }
      >
        Archive
      </Button>
      <Button
        onClick={() => {
          const id = toast("Uploading…", { duration: Infinity });
          setTimeout(
            () => toast("The file is uploaded.", { id, tone: "success" }),
            1500,
          );
        }}
      >
        Upload
      </Button>
      <Button onClick={() => toast("Gone soon.", { duration: 1000 })}>
        Short
      </Button>
      <Button onClick={() => toast.dismiss()}>Close all</Button>
      <output>Undone: {undone}</output>
    </Stack>
  );
}

export const Default: Story = {
  render: (args) => (
    <ToastProvider {...args}>
      <Buttons />
    </ToastProvider>
  ),
};

function InDialog() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>New project</Button>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
        </DialogHeader>
        <DialogBody>The dialog stays if the server refuses.</DialogBody>
        <DialogFooter>
          <Button
            onClick={() =>
              toast("The name is taken.", {
                tone: "danger",
                duration: Infinity,
              })
            }
          >
            Create taken
          </Button>
          <Button
            variant="solid"
            onClick={() => {
              setOpen(false);
              toast("The project is there.", {
                tone: "success",
                duration: Infinity,
              });
            }}
          >
            Create
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}

/** Messages can be read and closed while a modal dialog is open. */
export const WithDialog: Story = {
  render: (args) => (
    <ToastProvider {...args}>
      <InDialog />
    </ToastProvider>
  ),
};

function Shown() {
  const toast = useToast();
  useEffect(() => {
    const stay = { duration: Infinity };
    toast("The link is copied.", { ...stay, id: "a" });
    toast("Your changes are saved.", { ...stay, id: "b", tone: "success" });
    toast("Invoice 42 is in the archive.", {
      ...stay,
      id: "c",
      tone: "info",
      action: { label: "Undo", onClick: () => {} },
    });
    toast("The payment was rejected by the bank.", {
      ...stay,
      id: "d",
      tone: "danger",
      title: "Could not pay",
    });
  }, [toast]);
  return <div style={{ blockSize: 360 }} />;
}

export const Tones: Story = {
  render: (args: ToastProviderProps) => (
    <ToastProvider {...args}>
      <Shown />
    </ToastProvider>
  ),
};
