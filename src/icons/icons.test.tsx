import { expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import * as shapes from "./index";
import * as actions from "./semantic";

test("semantic names reuse their shape components", () => {
  expect(actions).toMatchObject({
    AddIcon: shapes.PlusIcon,
    EraseIcon: shapes.TrashIcon,
    EditIcon: shapes.PencilIcon,
    CloseIcon: shapes.XIcon,
    CancelIcon: shapes.XIcon,
    ConfirmIcon: shapes.CheckIcon,
    BackIcon: shapes.ArrowLeftIcon,
    MoreIcon: shapes.EllipsisIcon,
    MenuIcon: shapes.HamburgerIcon,
    FilterIcon: shapes.FunnelIcon,
    SearchIcon: shapes.MagnifyingGlassIcon,
    RevokeIcon: shapes.BanIcon,
    SuspendIcon: shapes.PauseIcon,
    EnableIcon: shapes.PlayIcon,
  });
});
test("decorative icons use the surrounding control's label", () => {
  const svg = renderToStaticMarkup(<actions.AddIcon />);
  expect(svg).toContain('aria-hidden="true"');
  expect(svg).toContain('width="16"');
  expect(svg).toContain('stroke="currentColor"');
});
test("a named standalone icon is exposed as an image and accepts SVG props", () => {
  const svg = renderToStaticMarkup(
    <shapes.CheckIcon size={20} aria-label="Ready" className="status" />,
  );
  expect(svg).not.toContain("aria-hidden");
  for (const attr of [
    'width="20"',
    'height="20"',
    'class="status"',
    'role="img"',
    'aria-label="Ready"',
  ])
    expect(svg).toContain(attr);
});
