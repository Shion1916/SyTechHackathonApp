import { cn } from "@/lib/utils";

export function PageContainer({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("flex-1 w-full max-w-[1600px] mx-auto px-6 py-6 space-y-6", className)}>{children}</div>;
}