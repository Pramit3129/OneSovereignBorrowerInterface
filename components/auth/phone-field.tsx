"use client";

import { useId } from "react";
import PhoneInput, { getCountryCallingCode } from "react-phone-number-input";
import type { Country } from "react-phone-number-input";
import flags from "react-phone-number-input/flags";
import labels from "react-phone-number-input/locale/en.json";

type CountryOption = { value?: Country; label: string; divider?: boolean };

// The plain input inside the phone field. Same look as the other text fields.
function PhoneTextInput({ ref, ...props }: React.ComponentPropsWithRef<"input">) {
  return <input ref={ref} {...props} className="input input-lg" style={{ paddingLeft: 76 }} />;
}

// The country picker: flag + chevron on the left, with a real <select> laid invisibly on top.
function CountryPicker({
  value,
  onChange,
  options,
  disabled,
}: {
  value?: Country;
  onChange: (country?: Country) => void;
  options: CountryOption[];
  disabled?: boolean;
}) {
  const Flag = value ? flags[value] : undefined;

  function labelFor(option: CountryOption) {
    if (!option.value) return option.label;
    return option.label + " +" + getCountryCallingCode(option.value);
  }

  return (
    <div className="absolute top-0 bottom-0 left-0 z-10 flex w-[68px] items-center justify-center gap-1.5 text-[var(--color-muted)]">
      <span className="flex h-4 w-6 items-center overflow-hidden rounded-[3px]" aria-hidden="true">
        {Flag ? <Flag title={value ?? ""} /> : null}
      </span>
      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true">
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <select
        aria-label="Country"
        value={value ?? ""}
        disabled={disabled}
        onChange={(event) => onChange((event.target.value || undefined) as Country | undefined)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        {options.map((option) => (
          <option key={option.value ?? "none"} value={option.value ?? ""}>
            {labelFor(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PhoneField({
  ref,
  label,
  value,
  onChange,
  error,
  disabled,
  onInput,
}: {
  ref?: React.Ref<HTMLInputElement>;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  onInput?: () => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {/* The library joins this ref with its own and hands it to the <input> (it needs its own to refocus
          after a country change). Its types describe a class component, hence the cast. */}
      <PhoneInput
        ref={ref as React.Ref<never>}
        id={id}
        defaultCountry="CA"
        international={false}
        flags={flags}
        labels={labels}
        value={value || undefined}
        onChange={(next) => onChange(next ?? "")}
        inputComponent={PhoneTextInput}
        countrySelectComponent={CountryPicker}
        className="relative"
        autoComplete="tel"
        placeholder="(604) 555-0134"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + "-error" : undefined}
        disabled={disabled}
        onInput={onInput}
      />
      <div className="fold" data-open={Boolean(error)}>
        <div className="fold-inner">
          <p id={id + "-error"} className="flex items-center gap-1.5 text-[13px] text-[#c4321e]">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className="shrink-0">
              <circle cx="8" cy="8" r="6.3" stroke="currentColor" strokeWidth="1.4" />
              <path d="M8 4.8v3.6M8 10.8v.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            {error}
          </p>
        </div>
      </div>
    </div>
  );
}
