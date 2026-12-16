import * as React from "react";
import { cn } from "@/lib/utils";

export function AppFooter({ className }: { className?: string }) {
  return (
    <footer
      className={cn(
        "no-print border-t border-border/70 py-4 px-4 text-center text-xs text-muted-foreground",
        className
      )}
    >
      <p>
        Created by <span className="font-semibold text-foreground">Kowshik Jallipalli</span> · ©{" "}
        {new Date().getFullYear()}{" "}
        <span className="font-semibold text-foreground">Kowshik Digital Solutions</span>. All rights reserved.
      </p>
    </footer>
  );
}

