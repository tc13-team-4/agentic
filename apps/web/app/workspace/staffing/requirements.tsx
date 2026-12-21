import { Suggestions } from "./suggestions";
import { ChevronDown, Plus, X } from "lucide-react";
import { useFormContext, useWatch } from "react-hook-form";
import { useState } from "react";
import { Textarea, Input } from "@doxa/ui";
import {
  categories,
  skillHints,
  categoryOf,
  type Category,
  type StaffingRequest,
} from "./schema";

const labels = {
  essential: "Essential skills",
  preferred: "Preferred skills",
  trainable: "Trainable skills",
};
const hints = {
  essential: "Required on day one",
  preferred: "Useful but optional",
  trainable: "Can be taught after hiring",
};

function Entry({
  label,
  placeholder,
  add,
}: {
  label: string;
  placeholder: string;
  add: (text: string) => void;
}) {
  const [value, setValue] = useState("");
  function commit() {
    if (value.trim()) add(value.trim());
    setValue("");
  }
  return (
    <div className="flex items-center gap-2">
      <Input
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
      />
      <button
        type="button"
        className="secondary"
        aria-label={"Add " + label.toLowerCase()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={commit}
      >
        <Plus size={16} />
      </button>
    </div>
  );
}
export function Requirements() {
  const {
    control,
    setValue,
    register,
    formState: { errors },
  } = useFormContext<StaffingRequest>();
  const r = useWatch({ control }) as StaffingRequest;
  const [duplicate, setDuplicate] = useState<Category | null>(null);
  function update(field: Category | "responsibilities", items: string[]) {
    setValue(field, items, { shouldDirty: true, shouldValidate: true });
  }
  return (
    <>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Responsibilities</h3>
        {r.responsibilities.map((_, i) => (
          <div key={i} className="flex items-center gap-2">
            <Textarea
              rows={1}
              aria-label={"Responsibility " + (i + 1)}
              {...register(`responsibilities.${i}`)}
            />
            <button
              type="button"
              className="quiet size-10"
              aria-label={"Remove responsibility " + (i + 1)}
              onClick={() =>
                update(
                  "responsibilities",
                  r.responsibilities.filter((_, j) => i !== j),
                )
              }
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <Entry
          label="New responsibility"
          placeholder="Add a responsibility"
          add={(text) =>
            update("responsibilities", [...r.responsibilities, text])
          }
        />
        <Suggestions field="responsibilities" />
        {errors.responsibilities && (
          <p role="alert" className="text-sm">
            Describe the responsibilities.
          </p>
        )}
      </section>
      {skillHints(r).map((hint) => (
        <p className="notice" key={hint}>
          {hint}
        </p>
      ))}
      {categories.map((category) => (
        <section key={category} className="space-y-2">
          <h3 className="text-sm font-medium">{labels[category]}</h3>
          {r[category].length > 0 && (
            <div className="flex flex-wrap gap-2">
              {r[category].map((skill) => (
                <span
                  key={skill}
                  className="inline-flex max-w-full items-center rounded-md bg-(--badge) pl-2.5 text-sm text-(--on-badge)"
                >
                  <span className="wrap-anywhere">{skill}</span>
                  <span className="relative grid size-8 shrink-0 place-items-center rounded focus-within:ring-2">
                    <ChevronDown size={14} />
                    <select
                      aria-label={"Move " + skill}
                      className="absolute inset-0 w-full cursor-pointer opacity-0"
                      value={category}
                      onChange={(e) => {
                        const dest = e.target.value as Category;
                        update(
                          category,
                          r[category].filter((s) => s !== skill),
                        );
                        update(dest, [...r[dest], skill]);
                        setDuplicate(null);
                      }}
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {labels[c]}
                        </option>
                      ))}
                    </select>
                  </span>
                  <button
                    type="button"
                    aria-label={"Remove " + skill}
                    className="grid size-8 shrink-0 place-items-center rounded hover:bg-(--badge-hover)"
                    onClick={() => {
                      update(
                        category,
                        r[category].filter((s) => s !== skill),
                      );
                      setDuplicate(null);
                    }}
                  >
                    <X size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <Entry
            label={labels[category]}
            placeholder={hints[category]}
            add={(text) => {
              const list = [...r[category]];
              setDuplicate(null);
              for (const part of text
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)) {
                if (categoryOf({ ...r, [category]: list }, part))
                  setDuplicate(category);
                else list.push(part);
              }
              update(category, list);
            }}
          />
          <Suggestions field={category} />
          {category === duplicate && (
            <p role="alert" className="text-sm">
              Skill already listed. Use its menu to change category.
            </p>
          )}
          {category === "essential" && errors.essential && (
            <p role="alert" className="text-sm">
              Enter the skills needed on day one.
            </p>
          )}
        </section>
      ))}
    </>
  );
}
