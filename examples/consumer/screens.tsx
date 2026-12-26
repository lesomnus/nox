import { createRoot } from "react-dom/client";
import "@lesomnus/nox/styles.css";
import "./screens.css";
import Detail from "../../apps/studio/fixtures/detail";
import Gallery from "../../apps/studio/fixtures/gallery";
import Profile from "../../apps/studio/fixtures/profile";
import SearchList from "../../apps/studio/fixtures/search-list";
import Settings from "../../apps/studio/fixtures/settings";

// The screens Studio edits, rendered by an ordinary React app.
const screens = {
  profile: Profile,
  "search-list": SearchList,
  detail: Detail,
  settings: Settings,
  gallery: Gallery,
};
const name = new URLSearchParams(location.search).get("screen") ?? "profile";
const Screen = screens[name as keyof typeof screens] ?? Profile;

createRoot(document.getElementById("root")!).render(
  <div data-frame="">
    <Screen />
  </div>,
);
