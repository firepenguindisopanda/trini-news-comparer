import { Button } from "./Button";

/** One choice at a time, each with how many items it shows. */
export default function FilterButtons({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string; count: number }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <Button
          key={option.value}
          variant="outline"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className="px-3.5 aria-pressed:bg-ink aria-pressed:text-paper"
        >
          {option.label} {option.count}
        </Button>
      ))}
    </div>
  );
}
