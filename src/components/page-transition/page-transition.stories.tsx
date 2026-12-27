import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, PageTransition, startPageTransition } from "@lesomnus/nox";
import guide from "../../../docs/page-transition.md?raw";

const meta = {
  title: "Components/PageTransition",
  component: PageTransition,
  parameters: { docs: { description: { component: guide } } },
} satisfies Meta<typeof PageTransition>;
export default meta;

function Example() {
  const [detail, setDetail] = useState(false);
  return (
    <section style={{ width: 320 }}>
      <Button
        onClick={() =>
          void startPageTransition(detail ? "back" : "forward", () =>
            setDetail(!detail),
          )
        }
      >
        {detail ? "Back to projects" : "Open Atlas"}
      </Button>
      <PageTransition name="projects">
        <h2>{detail ? "Atlas" : "Projects"}</h2>
        <p>
          {detail
            ? "Three members · Updated today"
            : "Atlas · Lighthouse · Meadow"}
        </p>
      </PageTransition>
    </section>
  );
}

export const StateNavigation: StoryObj<typeof meta> = {
  render: () => <Example />,
};
