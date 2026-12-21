"use client";

import { createContext, useContext, useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "./primitives";

/** Field errors from the most recent Server Action result, keyed by input name. */
export const FieldErrorsContext = createContext<Record<string, string>>({});

const control =
  "block w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-4 " +
  "shadow-[inset_0_1px_1px_rgb(17_19_21/0.03)] transition-colors focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/25 " +
  "disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-3 aria-[invalid=true]:border-[var(--tone-danger)]";

export function Field({
  label,
  name,
  hint,
  required,
  children,
  className,
  error: errorProp,
}: {
  label: ReactNode;
  name?: string;
  hint?: ReactNode;
  required?: boolean;
  children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode;
  className?: string;
  error?: string;
}) {
  const id = useId();
  const errors = useContext(FieldErrorsContext);
  const error = errorProp ?? (name ? errors[name] : undefined);
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-ink-2">
        {label}
        {required && <span className="ml-0.5 text-[var(--tone-danger)]" aria-hidden>*</span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-xs font-medium text-[var(--tone-danger)]">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, "h-10", className)} {...props} />;
}

export function Textarea({ className, rows = 3, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(control, "py-2 leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        control,
        "h-10 appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9",
        "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236f747b' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")]",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Checkbox({ label, hint, className, ...props }: ComponentProps<"input"> & { label: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong accent-[#111315] dark:accent-[#c9ab75]"
        {...props}
      />
      <label htmlFor={id} className="text-sm text-ink-2">
        <span className="font-medium text-ink">{label}</span>
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      </label>
    </div>
  );
}

/** Convenience: labelled input bound to a form name. */
export function TextField({
  label,
  name,
  hint,
  required,
  className,
  ...props
}: Omit<ComponentProps<"input">, "name"> & { label: ReactNode; name: string; hint?: ReactNode }) {
  return (
    <Field label={label} name={name} hint={hint} required={required} className={className}>
      {(a) => <Input name={name} required={required} {...a} {...props} />}
    </Field>
  );
}

export function SelectField({
  label,
  name,
  hint,
  required,
  className,
  options,
  placeholder,
  ...props
}: Omit<ComponentProps<"select">, "name"> & {
  label: ReactNode;
  name: string;
  hint?: ReactNode;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <Field label={label} name={name} hint={hint} required={required} className={className}>
      {(a) => (
        <Select name={name} required={required} {...a} {...props}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function TextareaField({
  label,
  name,
  hint,
  required,
  className,
  ...props
}: Omit<ComponentProps<"textarea">, "name"> & { label: ReactNode; name: string; hint?: ReactNode }) {
  return (
    <Field label={label} name={name} hint={hint} required={required} className={className}>
      {(a) => <Textarea name={name} required={required} {...a} {...props} />}
    </Field>
  );
}
