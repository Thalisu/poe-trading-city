import type { Page } from "@playwright/test";

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Serves every item artwork `page` requests from poe.ninja as a 1x1 PNG, so a flow never depends on poe.ninja's host being
 * reachable. An artwork that loaded reads `naturalWidth` 1.
 */
export async function servePoeNinjaArtwork(page: Page): Promise<void> {
  await page.route("https://poe.ninja/gen/image/**", (route) =>
    route.fulfill({ contentType: "image/png", body: onePixelPng }),
  );
}
