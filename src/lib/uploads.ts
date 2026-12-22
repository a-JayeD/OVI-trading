/** Direct browser → Blob uploads (STORAGE_DRIVER=vercel-blob), shared by client and server. */

/** A form field "file" arrives as "file__staged" holding a JSON reference to the staged upload. */
export const STAGED_SUFFIX = "__staged";

/** Largest file any form accepts; each form applies its own, lower limit too. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const stagedPrefix = (userId: string) => `staging/${userId}/`;
