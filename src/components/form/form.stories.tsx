import { useId, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  Avatar,
  Card,
  Checkbox,
  Dialog,
  Section,
  Stack,
  CardActions,
  Form,
  FormField,
  ValueMenu,
  type FormProps,
} from "@lesomnus/nox";

const meta = {
  title: "Components/Form",
  component: Form,
  tags: ["autodocs"],
  args: { columns: 2 },
  decorators: [
    (Story) => (
      <div style={{ width: "min(480px, 85vw)" }}>
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "Always-editable fields sharing DescriptionList's typography and column layout. Controls use the cxz creation forms' 12px padding, 10px radius, shade-17 background and borderless resting surface. Labels remain inset by the corner radius, independently of input text padding. ValueMenu keeps the same height and text inset as native inputs. Native validation, submission, refs and as=fieldset grouping stay intact. FormField labels a native control that is its only child by itself, htmlFor associates any other, fullWidth spans the grid and width=fill shares a row. Form owns no data schema or request lifecycle.",
      },
    },
  },
} satisfies Meta<typeof Form>;
export default meta;
type Story = StoryObj<Pick<FormProps, "columns">>;

export const Default: Story = {
  render: function Example(args) {
    const id = useId();
    return (
      <Form {...args} aria-label="Workspace form">
        <FormField label="Name" htmlFor={`${id}-name`}>
          <input id={`${id}-name`} name="name" defaultValue="My workspace" />
        </FormField>
        <FormField label="State" htmlFor={`${id}-state`}>
          <input id={`${id}-state`} name="state" defaultValue="Ready" />
        </FormField>
      </Form>
    );
  },
};

export const UnsavedChanges: Story = {
  render: function Example(args) {
    const id = useId();
    const initial = {
      name: "My workspace",
      description: "Shared project work",
      priority: "normal",
    };
    const [saved, setSaved] = useState(initial);
    const [draft, setDraft] = useState(initial);
    return (
      <Form
        {...args}
        onSubmit={(event) => {
          event.preventDefault();
          setSaved(draft);
        }}
      >
        <FormField
          label="Name"
          htmlFor={`${id}-name`}
          dirty={draft.name !== saved.name}
        >
          <input
            id={`${id}-name`}
            value={draft.name}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
        </FormField>
        <FormField label="Priority">
          <ValueMenu
            label="Priority"
            value={draft.priority}
            dirty={draft.priority !== saved.priority}
            options={[
              { value: "normal", label: "Normal" },
              { value: "high", label: "High" },
            ]}
            choose={(priority) => setDraft({ ...draft, priority })}
          />
        </FormField>
        <FormField
          label="Description"
          htmlFor={`${id}-description`}
          fullWidth
          dirty={draft.description !== saved.description}
        >
          <textarea
            id={`${id}-description`}
            value={draft.description}
            onChange={(event) =>
              setDraft({ ...draft, description: event.target.value })
            }
          />
        </FormField>
        <CardActions>
          <Button type="submit">Save</Button>
          <Button type="button" onClick={() => setDraft(saved)}>
            Discard changes
          </Button>
        </CardActions>
      </Form>
    );
  },
  parameters: {
    docs: {
      description: {
        story:
          "Compare each draft with its saved value and pass dirty to FormField or ValueMenu. A one-pixel inset border uses --ui-color-input-dirty-border, a muted mix of the brand accent and a neutral tone. Saving, discarding or restoring the original text removes the highlight without changing control geometry. EditableValue tracks its own draft automatically.",
      },
    },
  },
};

export const InCard: Story = {
  render: function Example(args) {
    const id = useId();
    const [priority, setPriority] = useState("normal");
    const [status, setStatus] = useState("todo");
    const [saved, setSaved] = useState("");
    return (
      <>
        <Card
          title="Edit item"
          footer={
            <CardActions>
              <Button type="submit" form={id}>
                Save
              </Button>
              <Button type="reset" form={id}>
                Reset
              </Button>
            </CardActions>
          }
        >
          <Form
            {...args}
            id={id}
            aria-label="Item form"
            onSubmit={(event) => {
              event.preventDefault();
              const values = Object.fromEntries(
                new FormData(event.currentTarget),
              );
              setSaved(JSON.stringify({ ...values, priority, status }));
            }}
            onReset={() => {
              setPriority("normal");
              setStatus("todo");
            }}
          >
            <FormField label="Priority">
              <ValueMenu
                label="Priority"
                alignItemWithTrigger
                value={priority}
                choose={setPriority}
                options={[
                  { value: "high", label: "High" },
                  { value: "normal", label: "Normal" },
                  { value: "low", label: "Low" },
                ]}
              />
            </FormField>
            <FormField label="Status">
              <ValueMenu
                label="Status"
                alignItemWithTrigger
                value={status}
                choose={setStatus}
                options={[
                  { value: "todo", label: "Todo" },
                  { value: "working", label: "In progress" },
                  { value: "done", label: "Done" },
                ]}
              />
            </FormField>
            <FormField label="Name" htmlFor={`${id}-name`} fullWidth required>
              <input
                id={`${id}-name`}
                name="name"
                defaultValue="My workspace"
                required
              />
            </FormField>
            <FormField label="Alias" htmlFor={`${id}-alias`} fullWidth>
              <input id={`${id}-alias`} name="alias" defaultValue="workspace" />
            </FormField>
            <FormField
              label="Description"
              htmlFor={`${id}-description`}
              fullWidth
            >
              <textarea
                id={`${id}-description`}
                name="description"
                rows={4}
                defaultValue="Describe this item."
              />
            </FormField>
          </Form>
        </Card>
        <output aria-label="Saved values">{saved}</output>
      </>
    );
  },
};

const roles = ["Admin", "Member"].map((name) => ({ value: name, label: name }));
/** Every kind of control, with the texts below it. */
export const Messages: Story = {
  render: function Messages() {
    const [role, setRole] = useState("Admin");
    const [sent, setSent] = useState("");
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSent(
            new URLSearchParams(
              [...new FormData(event.currentTarget)].map(([key, value]) => [
                key,
                String(value),
              ]),
            ).toString(),
          );
        }}
      >
        <Stack gap="sm">
          <FormField label="Name" hint="Shown to the team.">
            <input name="name" defaultValue="Lin" />
          </FormField>
          <FormField label="Email" hint="Hidden" error="Enter a full address.">
            <input name="email" defaultValue="lin" />
          </FormField>
          <FormField label="Role" hint="Decides what Lin can do.">
            <ValueMenu
              label="Role"
              name="role"
              value={role}
              options={roles}
              choose={setRole}
            />
          </FormField>
          <FormField label="Team" error="Choose a team.">
            <ValueMenu
              label="Team"
              name="team"
              disabled
              value="Member"
              options={roles}
              choose={() => {}}
            />
          </FormField>
          <FormField label="Terms" error="Accept the terms.">
            <Checkbox name="terms" />
          </FormField>
          <Button type="submit">Send</Button>
          <output>{sent}</output>
        </Stack>
      </form>
    );
  },
};
export const Sizes: Story = {
  render: () => (
    <Stack gap="lg">
      <Stack direction="row" wrap gap="sm" width={300} data-case="wrap">
        <FormField label="Search" width="fill" minWidth={220}>
          <input />
        </FormField>
        <FormField label="Role" width="fill" minWidth={220}>
          <input />
        </FormField>
      </Stack>
      <Stack width={300} data-case="column">
        <FormField label="Fixed" width={200}>
          <input />
        </FormField>
        <FormField label="Fill" width="fill">
          <input />
        </FormField>
      </Stack>
    </Stack>
  ),
};
const field = (
  <Stack gap="sm">
    <FormField label="Name">
      <input defaultValue="Lin" />
    </FormField>
    <FormField label="Role">
      <ValueMenu label="Role" value="Admin" options={roles} choose={() => {}} />
    </FormField>
    <Avatar name="Lin" />
  </Stack>
);
/** Controls have an outline on the page and none on a surface. */
export const OnSurfaces: Story = {
  render: () => (
    <Stack gap="lg">
      <div data-case="page">{field}</div>
      <Section data-case="section">{field}</Section>
      <Card title="Card" data-case="card">
        {field}
      </Card>
      <Stack background="surface" padding="md" data-case="surface">
        {field}
        <Stack background="canvas" padding="md" data-case="canvas">
          {field}
        </Stack>
      </Stack>
    </Stack>
  ),
};
export const OnDialog: Story = {
  render: () => (
    <Dialog open onClose={() => {}} aria-label="Dialog">
      <Card title="Dialog">{field}</Card>
    </Dialog>
  ),
};
