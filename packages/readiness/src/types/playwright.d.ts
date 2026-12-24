/**
 * Minimal ambient declaration for the optional Playwright import.
 *
 * The rendering check is the only thing that needs a browser and it degrades to
 * "inconclusive" when one is absent, so Playwright is not a hard dependency of
 * this package. Declaring just the surface we use keeps the optional import
 * type-safe without making every consumer install a browser.
 */
declare module "playwright" {
  export interface WeRankPage {
    goto(url: string, options?: { waitUntil?: string; timeout?: number }): Promise<unknown>;
    content(): Promise<string>;
  }
  export interface WeRankBrowser {
    newPage(options?: { userAgent?: string }): Promise<WeRankPage>;
    close(): Promise<void>;
  }
  export const chromium: {
    launch(options?: { args?: string[] }): Promise<WeRankBrowser>;
  };
}
