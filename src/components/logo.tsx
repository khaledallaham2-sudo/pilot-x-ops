export function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className="relative h-7 w-7 rounded-md bg-gradient-to-br from-primary via-chart-4 to-chart-5 shadow-lg shadow-primary/20">
        <div className="absolute inset-[3px] rounded-[4px] bg-background/90 flex items-center justify-center">
          <div className="h-2 w-2 rounded-full bg-primary" />
        </div>
      </div>
      <span className="font-display text-[17px] font-semibold tracking-tight">OpsPilot</span>
    </div>
  );
}
