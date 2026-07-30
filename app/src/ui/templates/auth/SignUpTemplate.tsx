"use client";

import { useState } from "react";

import { Icon } from "@ui/atoms/Icon";
import { TextInput } from "@ui/atoms/TextInput";

import { AuthScreen, emailLooksValid } from "./AuthScreen";

/**
 * SignUpTemplate — the mock's `#auth-signup` view: name / work email /
 * password / company with inline validation. On success the container calls
 * Better Auth and routes to the check-your-email state.
 */
export interface SignUpValues {
  name: string;
  email: string;
  password: string;
}

export interface SignUpTemplateProps {
  /** Valid form submitted — the container creates the account. */
  onSubmit: (values: SignUpValues) => void;
  /** Server-side failure to show — e.g. the address is already registered. */
  error?: string;
  /** A sign-up call is in flight: the submit button locks. */
  pending?: boolean;
  onSignIn: () => void;
}

/** Better Auth's own default minimum, restated here so the check is local. */
const MIN_PASSWORD = 8;

type Field = "name" | "email" | "password" | "company";

export function SignUpTemplate({
  onSubmit,
  error,
  pending = false,
  onSignIn,
}: Readonly<SignUpTemplateProps>) {
  const [values, setValues] = useState({
    name: "",
    email: "",
    password: "",
    company: "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});

  const set = (field: Field) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const emailIssue = (email: string): string | undefined => {
    if (emailLooksValid(email)) return undefined;
    if (email.trim() === "") return "Enter your work email.";
    return "That doesn’t look like an email address.";
  };

  const submit = () => {
    const next: Partial<Record<Field, string>> = {
      name: values.name.trim() === "" ? "Tell us your name." : undefined,
      email: emailIssue(values.email),
      password:
        values.password.length < MIN_PASSWORD
          ? `Use at least ${String(MIN_PASSWORD)} characters.`
          : undefined,
      company: values.company.trim() === "" ? "What’s the company called?" : undefined,
    };
    setErrors(next);
    if (!Object.values(next).some((issue) => typeof issue === "string"))
      onSubmit({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
      });
  };

  return (
    <AuthScreen>
      {/* A way back that reads as one. The footer "Sign in" link below covers the
          same route, but someone who opened sign-up by mistake looks top-left. */}
      <button
        type="button"
        className="mt-4 -ml-1 flex cursor-pointer items-center gap-1 text-[13px] font-semibold text-text-muted hover:text-text"
        onClick={onSignIn}
      >
        <Icon name="chevron-left" size={15} />
        Back to sign in
      </button>
      <h2 className="mt-[18px] mb-1 text-center text-[22px] font-bold tracking-[-0.01em]">
        Create your account
      </h2>
      <p className="mb-4 text-center text-[13.5px] leading-[1.6] text-text-muted">
        Weave keeps how your business works — written down, versioned, checkable.
      </p>
      {error !== undefined && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-danger bg-raised px-3 py-2 text-[12.5px] text-danger"
        >
          {error}
        </p>
      )}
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
        label="Password"
        type="password"
        autoComplete="new-password"
        placeholder="••••••••••••"
        className="mt-3"
        value={values.password}
        error={errors.password}
        onChange={(e) => set("password")(e.target.value)}
      />
      {/* ponytail: "Company" is collected and validated but not yet used — the
          organization plugin is configured server-side and there is no
          accept-invitation route, so creating an org here would strand the only
          member in a team nobody else can join. Ceiling: the field is decorative.
          Upgrade path: authClient.organization.create() in the container once
          invitations land (see the sendInvitationEmail note in @/lib/auth). */}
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
        className="mt-5 w-full rounded-[8px] bg-accent-gradient px-[22px] py-2.5 text-[14.5px] font-semibold text-on-accent transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={pending}
        onClick={submit}
      >
        {pending ? "Creating account…" : "Create account"}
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
