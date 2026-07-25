"use client";

import { useState } from "react";

import { TextInput } from "@ui/atoms/TextInput";

import { AuthScreen, emailLooksValid } from "./AuthScreen";

/**
 * SignUpTemplate — the mock's `#auth-signup` view: name / work email /
 * company with inline validation. On success the container routes to the
 * check-your-email state carrying the address. Mock only — nothing is stored.
 */
export interface SignUpTemplateProps {
  /** Valid form submitted — route to check-email with this address. */
  onSubmit: (email: string) => void;
  onSignIn: () => void;
}

export function SignUpTemplate({ onSubmit, onSignIn }: Readonly<SignUpTemplateProps>) {
  const [values, setValues] = useState({ name: "", email: "", company: "" });
  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    company?: string;
  }>({});

  const set = (field: "name" | "email" | "company") => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const emailIssue = (email: string): string | undefined => {
    if (emailLooksValid(email)) return undefined;
    if (email.trim() === "") return "Enter your work email.";
    return "That doesn’t look like an email address.";
  };

  const submit = () => {
    const next = {
      name: values.name.trim() === "" ? "Tell us your name." : undefined,
      email: emailIssue(values.email),
      company: values.company.trim() === "" ? "What’s the company called?" : undefined,
    };
    setErrors(next);
    if (next.name === undefined && next.email === undefined && next.company === undefined)
      onSubmit(values.email.trim());
  };

  return (
    <AuthScreen>
      <h2 className="mt-[18px] mb-1 text-center text-[22px] font-bold tracking-[-0.01em]">
        Create your account
      </h2>
      <p className="mb-4 text-center text-[13.5px] leading-[1.6] text-text-muted">
        Weave keeps how your business works — written down, versioned, checkable.
      </p>
      <TextInput
        label="Full name"
        placeholder="e.g. Gareth Williams"
        value={values.name}
        error={errors.name}
        onChange={(e) => set("name")(e.target.value)}
      />
      <TextInput
        label="Work email"
        type="email"
        placeholder="you@company.com"
        className="mt-3"
        value={values.email}
        error={errors.email}
        onChange={(e) => set("email")(e.target.value)}
      />
      <TextInput
        label="Company"
        placeholder="e.g. Bellbird Coffee"
        className="mt-3"
        value={values.company}
        error={errors.company}
        onChange={(e) => set("company")(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
        }}
      />
      <button
        type="button"
        className="mt-5 w-full rounded-[8px] bg-accent-gradient px-[22px] py-2.5 text-[14.5px] font-semibold text-on-accent transition-[filter] hover:brightness-110"
        onClick={submit}
      >
        Create account
      </button>
      <p className="mt-5 text-center text-[13px] text-text-muted">
        Already have an account?{" "}
        <button
          type="button"
          className="cursor-pointer font-semibold text-accent hover:underline"
          onClick={onSignIn}
        >
          Sign in
        </button>
      </p>
    </AuthScreen>
  );
}
