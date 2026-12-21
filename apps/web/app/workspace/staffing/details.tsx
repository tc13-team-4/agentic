import { Suggestions } from "./suggestions";
import { Vacancies } from "./vacancies";
import { useFormContext, type FieldPath } from "react-hook-form";
import { Field, Input, Textarea } from "@doxa/ui";
import type { StaffingRequest } from "./schema";

export function RequestField({
  name,
  label,
  placeholder,
  rows,
  type,
  numeric,
  hideLabel,
  optional,
}: {
  name: FieldPath<StaffingRequest>;
  label: string;
  placeholder?: string;
  rows?: number;
  type?: string;
  numeric?: boolean;
  hideLabel?: boolean;
  optional?: boolean;
}) {
  const { register, getFieldState, formState } =
    useFormContext<StaffingRequest>();
  const { error } = getFieldState(name, formState);
  const props = {
    ...register(name),
    id: name,
    placeholder,
    required: !optional,
    "aria-invalid": !!error,
    "aria-describedby": error ? name + "-error" : undefined,
  };
  return (
    <Field
      id={name}
      label={label}
      hideLabel={hideLabel}
      error={error?.message}
      optional={optional}
    >
      {rows ? (
        <Textarea {...props} rows={rows} />
      ) : (
        <Input
          {...props}
          type={type}
          inputMode={numeric ? "numeric" : undefined}
        />
      )}
      <Suggestions field={name} />
    </Field>
  );
}

export function HiringNeed() {
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <RequestField
          name="jobTitle"
          label="Job title"
          placeholder="e.g. Account Manager"
        />
        <RequestField name="department" label="Department" />
      </div>
      <RequestField
        name="justification"
        label="Hiring justification"
        rows={4}
        placeholder="What has changed, and why does your team need more people?"
      />
      <div className="sm:w-[calc(50%-10px)]">
        <RequestField name="targetDate" type="date" label="Target date" />
      </div>
      <div className="border-t border-(--line) pt-5">
        <h3 className="font-semibold">Vacancies by location</h3>
        <p className="mb-4 text-sm">
          One target date and one set of requirements apply to all sites.
        </p>
        <Vacancies />
        <Suggestions field="vacancies" />
      </div>
    </>
  );
}
