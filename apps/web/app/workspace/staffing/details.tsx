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
    </>
  );
}

export function Requirements() {
  return (
    <>
      <RequestField
        name="responsibilities"
        label="Responsibilities"
        rows={3}
        placeholder="What will this person own and deliver?"
      />
      <RequestField
        name="essential"
        rows={1}
        label="Essential skills"
        placeholder="Skills needed on day one"
      />
      <RequestField
        name="preferred"
        rows={1}
        label="Preferred skills"
        optional
        placeholder="Helpful experience that isn’t required"
      />
      <RequestField
        name="trainable"
        rows={1}
        label="Trainable skills"
        optional
        placeholder="Skills your team can teach after hiring"
      />
    </>
  );
}
