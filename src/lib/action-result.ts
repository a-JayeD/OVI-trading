/** Result of a Server Action, shared by server and client code. */
export type ActionResult =
  | { ok: true; message?: string; id?: string; redirectTo?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export type ServerAction = (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
