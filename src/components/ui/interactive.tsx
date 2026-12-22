"use client";

import { AlertTriangle, CheckCircle2, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog as RDialog, DropdownMenu as RMenu } from "radix-ui";
import {
  useActionState,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import { StagingContext, stageFiles } from "./direct-upload";
import { FieldErrorsContext } from "./fields";
import { Button, cn, Notice, type ButtonSize, type ButtonVariant } from "./primitives";

import type { ActionResult, ServerAction } from "@/lib/action-result";

/* ------------------------------------------------------------------ Toast */
type ToastItem = { id: number; message: string; tone: "success" | "danger"; sticky: boolean };
let toasts: ToastItem[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function toast(message: string, tone: ToastItem["tone"] = "success", sticky = false) {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, message, tone, sticky }];
  emit();
  if (!sticky) setTimeout(() => dismiss(id), 4200);
}

export function Toaster() {
  const items = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => toasts,
    () => toasts,
  );
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6">
      {items.map((t) => (
        <div
          key={t.id}
          className="animate-fade-up pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink shadow-[var(--shadow-pop)]"
        >
          {t.tone === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--tone-success)]" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--tone-danger)]" />
          )}
          <span className={cn(t.sticky && "min-w-0 break-words select-text")}>{t.message}</span>
          {t.sticky && (
            <button type="button" onClick={() => dismiss(t.id)} className="rounded-md p-0.5 text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label="Dismiss message">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ ActionForm */
export function ActionForm({
  action,
  children,
  className,
  onSuccess,
  resetOnSuccess = false,
  successMessage,
  id,
}: {
  action: ServerAction;
  children: ReactNode;
  className?: string;
  onSuccess?: (result: Extract<ActionResult, { ok: true }>) => void;
  resetOnSuccess?: boolean;
  successMessage?: string;
  id?: string;
}) {
  const router = useRouter();
  const stagingPrefix = useContext(StagingContext);
  // Feedback and navigation happen in the action wrapper, not in an effect:
  // a successful action often removes this form's own row on refresh (e.g. an
  // approved request), unmounting the component before any effect could run.
  const wrapped = useCallback(
    async (prev: ActionResult, fd: FormData): Promise<ActionResult> => {
      const staged = await stageFiles(fd, stagingPrefix);
      const result = staged.ok ? await action(prev, staged.formData) : staged;
      if (result.ok) {
        const msg = result.message ?? successMessage;
        if (msg) toast(msg, "success", result.sticky);
        if (result.redirectTo) router.push(result.redirectTo);
      } else {
        toast(result.error, "danger");
      }
      return result;
    },
    [action, successMessage, router, stagingPrefix],
  );
  const [state, formAction] = useActionState(wrapped, { ok: true } as ActionResult);
  const handled = useRef<ActionResult | null>(state);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (handled.current === state) return;
    handled.current = state;
    if (state.ok) {
      if (resetOnSuccess) formRef.current?.reset();
      onSuccess?.(state);
    }
  }, [state, onSuccess, resetOnSuccess]);

  const fieldErrors = state.ok ? {} : (state.fieldErrors ?? {});
  return (
    <form ref={formRef} id={id} action={formAction} className={className} noValidate>
      <FieldErrorsContext value={fieldErrors}>
        {!state.ok && (
          <Notice tone="danger" className="mb-4" icon={<AlertTriangle className="h-4 w-4" />}>
            {state.error}
          </Notice>
        )}
        {children}
      </FieldErrorsContext>
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  className,
  pendingText,
  name,
  value,
  disabled,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  pendingText?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} className={className} disabled={pending || disabled} name={name} value={value}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {pending && pendingText ? pendingText : children}
    </Button>
  );
}

/* ------------------------------------------------------------------ Modal */
export function Modal({
  trigger,
  title,
  description,
  children,
  size = "md",
  open: openProp,
  onOpenChange,
}: {
  trigger?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  size?: "sm" | "md" | "lg" | "xl";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [inner, setInner] = useState(false);
  const open = openProp ?? inner;
  const setOpen = onOpenChange ?? setInner;
  const close = () => setOpen(false);
  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      {trigger && <RDialog.Trigger asChild>{trigger}</RDialog.Trigger>}
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-[#111315]/45 backdrop-blur-[2px] data-[state=open]:animate-[fade-up_150ms_ease-out]" />
        <RDialog.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl border border-line bg-surface shadow-[var(--shadow-pop)] focus:outline-none",
            "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl",
            { "sm:max-w-md": size === "sm", "sm:max-w-lg": size === "md", "sm:max-w-2xl": size === "lg", "sm:max-w-4xl": size === "xl" },
          )}
        >
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface px-5 py-4">
            <div>
              <RDialog.Title className="text-base font-bold text-ink">{title}</RDialog.Title>
              {description ? (
                <RDialog.Description className="mt-0.5 text-[13px] text-ink-3">{description}</RDialog.Description>
              ) : (
                <RDialog.Description className="sr-only">{typeof title === "string" ? title : "Dialog"}</RDialog.Description>
              )}
            </div>
            <RDialog.Close className="rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label="Close">
              <X className="h-4 w-4" />
            </RDialog.Close>
          </div>
          <div className="px-5 py-5">{typeof children === "function" ? children(close) : children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

/** A modal containing a server-action form that closes itself on success. */
export function ActionModal({
  trigger,
  title,
  description,
  action,
  children,
  submitLabel = "Save",
  submitVariant = "primary",
  size = "md",
  successMessage,
}: {
  trigger: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action: ServerAction;
  children: ReactNode;
  submitLabel?: string;
  submitVariant?: ButtonVariant;
  size?: "sm" | "md" | "lg" | "xl";
  successMessage?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Modal trigger={trigger} title={title} description={description} size={size} open={open} onOpenChange={setOpen}>
      <ActionForm action={action} onSuccess={() => setOpen(false)} successMessage={successMessage}>
        <div className="space-y-4">{children}</div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <SubmitButton variant={submitVariant}>{submitLabel}</SubmitButton>
        </div>
      </ActionForm>
    </Modal>
  );
}

/* ---------------------------------------------------------------- Menu */
export function Menu({ trigger, children, align = "end" }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end" }) {
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content
          align={align}
          sideOffset={6}
          className="z-50 min-w-[200px] rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-pop)] animate-fade-up"
        >
          {children}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

export function MenuItem({ children, onSelect, danger }: { children: ReactNode; onSelect?: () => void; danger?: boolean }) {
  return (
    <RMenu.Item
      onSelect={onSelect}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-surface-3",
        danger ? "text-[var(--tone-danger)]" : "text-ink-2 data-[highlighted]:text-ink",
      )}
    >
      {children}
    </RMenu.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <RMenu.Label className="px-2.5 pt-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-ink-4">{children}</RMenu.Label>;
}

export function MenuSeparator() {
  return <RMenu.Separator className="my-1 h-px bg-line" />;
}

/** Inline button that runs a server action with a confirmation step. */
export function ConfirmAction({
  action,
  label,
  title,
  description,
  confirmLabel = "Confirm",
  variant = "secondary",
  confirmVariant = "primary",
  size = "sm",
  fields,
  successMessage,
}: {
  action: ServerAction;
  label: ReactNode;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  variant?: ButtonVariant;
  confirmVariant?: ButtonVariant;
  size?: ButtonSize;
  fields?: ReactNode;
  successMessage?: string;
}) {
  return (
    <ActionModal
      trigger={<Button variant={variant} size={size}>{label}</Button>}
      title={title}
      description={description}
      action={action}
      submitLabel={confirmLabel}
      submitVariant={confirmVariant}
      size="sm"
      successMessage={successMessage}
    >
      {fields ?? <p className="text-sm text-ink-2">This action is recorded in the audit history.</p>}
    </ActionModal>
  );
}
