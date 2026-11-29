import { cn } from "@/lib/utils";

/**
 * PLACEHOLDER vector approximation of the ShikkhaDesk mark (cap + split shield).
 * Replace with the official SVG at public/brand/shikkhadesk-mark.svg when available.
 * Uses currentColor-free fixed brand colours, with a dark-mode variant where
 * Deep Navy would fall below 3:1 against dark surfaces.
 */
export function LogoMark({ className, title = "ShikkhaDesk" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 64 72" role="img" aria-label={title} className={cn("shrink-0", className)}>
      {/* Mortarboard */}
      <path d="M32 2 L52 14 L44 19 C40 16.5 36 15.5 32 15.5 C28 15.5 24 16.5 20 19 L12 14 Z" className="fill-[#005A9C] dark:fill-[#93C7F8]" />
      <path d="M21 21.5 C24.5 19.5 28 18.5 32 18.5 C36 18.5 39.5 19.5 43 21.5 V27.5 C39.5 25.5 36 24.7 32 24.7 C28 24.7 24.5 25.5 21 27.5 Z" className="fill-[#005A9C] dark:fill-[#93C7F8]" />
      {/* Shield — left (navy) */}
      <path d="M29.5 33 L31.5 36 L28 50 L30.5 55 C27.5 59.5 24.5 63 21.5 65.5 C15 60 11 52 11 41 V38.5 Z" className="fill-[#005A9C] dark:fill-[#2B8AE0]" />
      {/* Shield — right (sky), sweeping to bottom-left */}
      <path d="M34.5 33 L53 38.5 V41 C53 55 46 66 36 69.5 C30 71.5 23.5 70.5 18 67.5 C26 64.5 32 58 35.5 50 L32.5 36 Z" fill="#54A8F5" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-semibold tracking-tight text-foreground", className)}>
      Shikkha<span className="text-primary">Desk</span>
    </span>
  );
}
