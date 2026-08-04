import type { ToastType } from "@ui/organisms/feedback/ToastProvider";

/**
 * Two small shared wrappers for the "run a mutation, toast the outcome"
 * pattern GovernanceTemplate repeats for commit/create/save/retire/delete —
 * pulled out so the template's own function body stays small (its own header
 * comment warns it sits near the CRAP ceiling) and so the try/catch/finally
 * branching is unit-testable without React or a DOM.
 */
type Toast = (type: ToastType, message: string) => void;

/** Runs `action`; on success runs `onSuccess` and toasts it, on failure only
 * toasts the error (nothing closes — the steward can retry in place). */
export async function commitAndToast(
  action: () => Promise<void>,
  onSuccess: () => void,
  toast: Toast,
  successMessage: string,
): Promise<void> {
  try {
    await action();
    onSuccess();
    toast("success", successMessage);
  } catch (e) {
    toast("error", e instanceof Error ? e.message : String(e));
  }
}

/** Runs `action`; always runs `cleanup` after (success or failure) — the
 * confirm-modal pattern, where the modal closes either way. */
export async function confirmAndToast(
  action: () => Promise<void>,
  cleanup: () => void,
  toast: Toast,
  successMessage: string,
): Promise<void> {
  try {
    await action();
    toast("info", successMessage);
  } catch (e) {
    toast("error", e instanceof Error ? e.message : String(e));
  } finally {
    cleanup();
  }
}
