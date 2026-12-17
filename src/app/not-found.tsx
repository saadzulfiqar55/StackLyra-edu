import Link from "next/link";
import { Card } from "@/components/ui/m3";

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-md-surface text-md-on-surface flex items-center justify-center p-4">
      <Card className="w-full max-w-md text-center space-y-4">
        <div className="font-mono text-xs font-bold uppercase tracking-widest text-md-primary">
          404 · Page Not Found
        </div>
        <h1 className="font-display text-2xl font-extrabold">We couldn&apos;t find that page</h1>
        <p className="text-sm text-md-on-surface-variant">
          The link may have moved, or this school workspace URL is not active.
        </p>
        <div className="pt-1 flex items-center justify-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center justify-center h-10 px-5 rounded-full bg-md-primary text-md-on-primary text-sm font-semibold hover:bg-md-primary-strong transition-colors"
          >
            Back to Workspace
          </Link>
        </div>
      </Card>
    </div>
  );
}
