import { Notice } from "../components/notice";

export default function Welcome() {
  return (
    <main>
      <h1>Welcome</h1>
      <p>Everything in the shop.</p>
      <Notice>Free delivery today.</Notice>
      <input aria-label="Search" />
      <button type="button">Search</button>
      <a href="#help">Help</a>
    </main>
  );
}
