import { createContext, useContext, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';

/** True once the form has been submitted, so untouched fields show their errors too. */
export const FormTried = createContext(false);

interface TextProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
  /** Return the message to show, or undefined when the value is fine. */
  validate?: (v: string) => string | undefined;
}

export function TextField({ label, value, onChange, hint, validate, ...input }: TextProps) {
  const id = useId();
  const [touched, setTouched] = useState(false);
  const tried = useContext(FormTried);
  const problem = validate?.(value);
  const show = (touched || tried) && problem;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off"
        {...input}
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setTouched(true)}
        data-invalid={problem ? 'true' : undefined}
        aria-invalid={show ? true : undefined}
        aria-describedby={show ? `${id}-e` : hint ? `${id}-h` : undefined}
      />
      {show ? <span className="error" id={`${id}-e`}>{problem}</span> : hint ? <span className="hint" id={`${id}-h`}>{hint}</span> : null}
    </div>
  );
}

interface SelectProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: (string | [value: string, label: string])[];
}

export function SelectField({ label, value, onChange, options }: SelectProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => {
          const [v, l] = typeof o === 'string' ? [o, o] : o;
          return <option key={v} value={v}>{l}</option>;
        })}
      </select>
    </div>
  );
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
