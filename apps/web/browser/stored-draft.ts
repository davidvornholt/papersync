import type * as playwright from '@playwright/test';

// What Scan has committed to IndexedDB, read the way Scan reads it after a
// reload. Call these only once Scan has opened its database.

type StoredReview = {
  jobId: string | null;
  tasks: Array<string>;
};
export const readStoredReview = (page: playwright.Page) =>
  page.evaluate(
    () =>
      new Promise<StoredReview>((resolve, reject) => {
        const open = indexedDB.open('papersync');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result
            .transaction('scan-draft')
            .objectStore('scan-draft')
            .get('review');
          request.onsuccess = () => {
            const stored = request.result as
              | { jobId: string | null; entries: Array<{ content: string }> }
              | undefined;
            open.result.close();
            resolve({
              jobId: stored?.jobId ?? null,
              tasks: stored?.entries.map(({ content }) => content) ?? [],
            });
          };
        };
      }),
  );

// The sheet is mostly blank paper, so most stored pixels should be light.
type StoredPage = {
  type: string;
  width: number;
  height: number;
  mostlyLight: boolean;
};
export const readStoredPages = (page: playwright.Page) =>
  page.evaluate(
    () =>
      new Promise<Array<StoredPage>>((resolve, reject) => {
        const open = indexedDB.open('papersync');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result
            .transaction('scan-draft')
            .objectStore('scan-draft')
            .get('pages');
          request.onsuccess = async () => {
            const stored = (request.result ?? []) as Array<{ image: Blob }>;
            const pages = await Promise.all(
              stored.map(async ({ image }) => {
                const bitmap = await createImageBitmap(image);
                const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                const drawing = canvas.getContext('2d');
                drawing?.drawImage(bitmap, 0, 0);
                const pixels =
                  drawing?.getImageData(0, 0, bitmap.width, bitmap.height)
                    .data ?? new Uint8ClampedArray();
                let light = 0;
                for (let index = 0; index < pixels.length; index += 4) {
                  light += Number((pixels[index] ?? 0) > 200);
                }
                return {
                  type: image.type,
                  width: bitmap.width,
                  height: bitmap.height,
                  mostlyLight: light * 4 > pixels.length / 2,
                };
              }),
            );
            open.result.close();
            resolve(pages);
          };
        };
      }),
  );
