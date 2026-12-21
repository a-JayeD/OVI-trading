"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";

export async function decideApproval(requestId: string, approve: boolean, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ notes: zf.text(1000) }).parse(formObject(fd));
    if (!approve && !d.notes) return { ok: false, error: "Please give a reason for rejecting.", fieldErrors: { notes: "Reason required" } };
    await ctx.db((sql) => sql`select app.decide_approval(${requestId}, ${approve}, ${d.notes ?? null})`);
    revalidatePath("/approvals");
    revalidatePath("/", "layout");
    return { ok: true, message: approve ? "Approved" : "Rejected" };
  });
}
