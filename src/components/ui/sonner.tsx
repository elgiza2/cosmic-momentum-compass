import { Toaster as Sonner } from "sonner";
import { CheckCircle2, Info, TriangleAlert, XCircle } from "lucide-react";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Clean top pill (Hamza, Dec 12): top-center below the header buttons,
 * compact, icon + text, max 2 stacked, auto-dismiss, swipe to dismiss —
 * no close button, pink accent (never blue). Look lives in
 * src/styles/toasts.css. Dedupe: callers pass a stable `id` (sonner
 * replaces instead of stacking duplicates).
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      position="top-center"
      duration={3200}
      visibleToasts={2}
      gap={8}
      icons={{
        success: <CheckCircle2 size={18} strokeWidth={2.2} />,
        error: <XCircle size={18} strokeWidth={2.2} />,
        warning: <TriangleAlert size={18} strokeWidth={2.2} />,
        info: <Info size={18} strokeWidth={2.2} />,
      }}
      toastOptions={{
        classNames: {
          toast: "ceyo-toast",
          description: "ceyo-toast__description",
          actionButton: "ceyo-toast__action",
          cancelButton: "ceyo-toast__cancel",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
