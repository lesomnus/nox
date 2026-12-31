import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, FileField, FormField, Stack } from "@lesomnus/nox";
import { useState } from "react";
import { Frame } from "../../stories/primitives/story-frame";

const meta = {
  title: "Components/FileField",
  args: { width: 480 },
  argTypes: { width: { control: { type: "range", min: 240, max: 1200 } } },
} satisfies Meta<{ width: number }>;
export default meta;
type Story = StoryObj<{ width: number }>;

const file = (name: string) => new File(["text"], name, { type: "text/csv" });

export const Default: Story = {
  render: function Default({ width }) {
    const [files, setFiles] = useState<File[]>([]);
    return (
      <Frame width={width}>
        <form onSubmit={(event) => event.preventDefault()}>
          <Stack gap="md">
            <FormField label="Name">
              <input defaultValue="Receipt" />
            </FormField>
            <FileField
              label="Sheet"
              hint="A CSV file with one row for each asset"
              accept=".csv,text/csv"
              name="sheet"
              required
              onFilesChange={setFiles}
            />
            <output>
              Chosen: {files.map((f) => f.name).join(", ") || "–"}
            </output>
            <Button type="reset">Reset</Button>
          </Stack>
        </form>
      </Frame>
    );
  },
};

export const Parts: Story = {
  render: function Parts({ width }) {
    const [files, setFiles] = useState([
      file("members.csv"),
      file("a-long-name-of-a-file-from-the-accounting-department-2026.csv"),
    ]);
    return (
      <Frame width={width}>
        <Stack gap="md">
          <FileField label="Photos" multiple dropArea accept="image/*" />
          <FileField
            label="Sheets"
            multiple
            files={files}
            onFilesChange={setFiles}
          />
          <FileField label="Contract" error="Choose the signed contract." />
          <FileField label="Backup" disabled chooseLabel="Open backup" />
        </Stack>
      </Frame>
    );
  },
};
