/** Result of a Server Action, shared by server and client code. */
export type ActionResult =
  /** `sticky` keeps the message on screen until dismissed (e.g. a one-time password). */
  | { ok: true; message?: string; id?: string; redirectTo?: string; sticky?: boolean }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export type ServerAction = (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
