import { defineConfig } from "@playwright/test";
import studio from "../playwright.config";

/** Takes the pictures of the guide. It is not part of the tests. */
export default defineConfig({ ...studio, testDir: "." });
