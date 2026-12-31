import type { Meta, StoryObj } from "@storybook/react-vite";
import * as shapes from "@lesomnus/nox/icons";
import * as actions from "@lesomnus/nox/icons/semantic";

const meta = {
  title: "Icons",
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;

function Catalog({ semantic }: { semantic: boolean }) {
  const path = semantic
    ? "@lesomnus/nox/icons/semantic"
    : "@lesomnus/nox/icons";
  const { IconFrame: _, ...icons } = {
    IconFrame: null,
    ...(semantic ? actions : shapes),
  };
  return (
    <section>
      <h2>{semantic ? "Semantic icons" : "Shapes"}</h2>
      <code>{`import { ${semantic ? "AddIcon" : "PlusIcon"} } from "${path}"`}</code>
      <ul
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))",
          gap: 8,
          padding: 0,
          listStyle: "none",
        }}
      >
        {Object.entries(icons).map(([name, Glyph]) => (
          <li
            key={name}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: 16,
              background: "var(--ui-section-background)",
              borderRadius: "var(--ui-section-radius)",
            }}
          >
            <Glyph size={22} />
            <div>
              <code>{name}</code>
              {semantic && (
                <div style={{ color: "var(--ui-muted)" }}>
                  <small>
                    {
                      Object.entries(shapes).find(
                        ([, icon]) => icon === Glyph,
                      )?.[0]
                    }
                  </small>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
export const Semantic: StoryObj<typeof meta> = {
  render: () => <Catalog semantic />,
};
export const Shapes: StoryObj<typeof meta> = {
  render: () => <Catalog semantic={false} />,
};
