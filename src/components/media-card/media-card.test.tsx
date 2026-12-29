import { renderToStaticMarkup as html } from "react-dom/server";
import { expect, it } from "vitest";
import { MediaCard } from "./media-card";

it("is an article with a heading and a decorative picture", () => {
  const output = html(
    <MediaCard title="Harbor" src="/a.png" className="host" id="card" />,
  );
  expect(output).toMatch(/<article id="card" class="[^"]* host">/);
  expect(output).toMatch(/<img src="\/a.png" alt=""/);
  expect(output).toMatch(/<h3 class="[^"]*">Harbor<\/h3>/);
});
it("puts the link into the heading, so that buttons can be beside it", () => {
  const output = html(
    <MediaCard
      title="Harbor"
      titleAs="h2"
      href="/harbor"
      actions={<button>Share</button>}
      center={<button>Play</button>}
    />,
  );
  expect(output).toMatch(/<h2[^>]*><a [^>]*href="\/harbor">Harbor<\/a><\/h2>/);
  expect(output).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<button/);
  expect(html(<MediaCard title="Harbor" onClick={() => {}} />)).toMatch(
    /<h3[^>]*><button [^>]*type="button">Harbor<\/button><\/h3>/,
  );
});
it("keeps the area without a picture and with other media", () => {
  const none = html(<MediaCard title="Harbor" ratio={2} />);
  expect(none).not.toContain("<img");
  expect(none).toContain("--nox-ratio:2");
  const video = html(
    <MediaCard title="Harbor" src="/a.png" media={<video src="/a.mp4" />} />,
  );
  expect(video).toContain("<video");
  expect(video).not.toContain("<img");
});
